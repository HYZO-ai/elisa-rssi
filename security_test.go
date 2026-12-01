package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestSessionsExpiry(t *testing.T) {
	s := &sessions{ids: map[string]*session{}}
	t0 := time.Now()
	id := s.create(t0)
	if !s.valid(id, t0.Add(10*time.Minute), 15*time.Minute, true) {
		t.Fatal("session valide refusée")
	}
	if s.valid(id, t0.Add(26*time.Minute), 15*time.Minute, true) {
		t.Fatal("inactivité non appliquée")
	}
	id2 := s.create(t0)
	for i := 1; i <= 13; i++ { // activité continue pendant 13 h
		s.valid(id2, t0.Add(time.Duration(i)*time.Hour-time.Minute), 0, true)
	}
	if s.valid(id2, t0.Add(13*time.Hour), 0, true) {
		t.Fatal("durée absolue non appliquée")
	}
	a, b := s.create(t0), s.create(t0)
	if n := s.dropOthers(a); n < 1 || s.valid(b, t0, 0, false) || !s.valid(a, t0, 0, false) {
		t.Fatal("dropOthers incorrect")
	}
}

func TestLoginLockoutProgressive(t *testing.T) {
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		st.login("admin", "mauvais")
	}
	ok, wait, failed := st.login("admin", "admin")
	if ok || wait < 55 || failed != 5 {
		t.Fatalf("1er verrouillage : ok=%v wait=%d failed=%d", ok, wait, failed)
	}
	st.lockedTo = time.Time{}
	for i := 0; i < 5; i++ {
		st.login("admin", "mauvais")
	}
	if d := time.Until(st.lockedTo); d < 4*time.Minute {
		t.Fatalf("2e verrouillage trop court : %v", d)
	}
	st.lockedTo = time.Time{}
	ok, _, failed = st.login("admin", "admin")
	if !ok || failed != 10 {
		t.Fatalf("connexion : ok=%v failed=%d", ok, failed)
	}
	if ok, _, _ := st.login("Admin", "admin"); ok {
		t.Fatal("identifiant sensible à la casse non respecté")
	}
}

type tsrv struct {
	a   *App
	h   http.Handler
	url string
}

func newTS(t *testing.T) *tsrv {
	t.Helper()
	st, err := openStore(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	a := &App{store: st, dir: st.dir, token: "jeton", port: 4242}
	return &tsrv{a: a, h: a.routes(fstest.MapFS{"index.html": {Data: []byte("ok")}}), url: "http://127.0.0.1:4242"}
}

func (s *tsrv) do(method, path, body string, hdr map[string]string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, s.url+path, strings.NewReader(body))
	r.Host = "127.0.0.1:4242"
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	for _, c := range cookies {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.h.ServeHTTP(w, r)
	return w
}

func TestGuardAndAuth(t *testing.T) {
	s := newTS(t)
	launch := &http.Cookie{Name: "elisa_s", Value: "jeton"}
	api := map[string]string{"X-Elisa": "1"}
	// mauvais Host (DNS rebinding)
	r := httptest.NewRequest("GET", "http://evil.example/api/status", nil)
	r.Host = "evil.example:4242"
	r.AddCookie(launch)
	r.Header.Set("X-Elisa", "1")
	w := httptest.NewRecorder()
	s.h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatalf("Host étranger accepté : %d", w.Code)
	}
	if w := s.do("GET", "/api/status", "", api); w.Code != 403 {
		t.Fatalf("sans jeton de lancement : %d", w.Code)
	}
	if w := s.do("GET", "/api/status", "", nil, launch); w.Code != 403 {
		t.Fatalf("sans en-tête X-Elisa : %d", w.Code)
	}
	if w := s.do("GET", "/?t=faux", "", nil); w.Code != 403 {
		t.Fatalf("mauvais jeton : %d", w.Code)
	}
	// Origine d'un autre port local (CSRF depuis un autre service de la machine)
	if w := s.do("POST", "/api/login", `{"user":"admin","password":"admin"}`, map[string]string{"X-Elisa": "1", "Origin": "http://127.0.0.1:8080"}, launch); w.Code != 403 {
		t.Fatalf("origine étrangère acceptée : %d", w.Code)
	}
	if w := s.do("POST", "/api/bye", "", map[string]string{"Origin": "http://127.0.0.1:8080"}, launch); w.Code != 403 {
		t.Fatalf("bye depuis une origine étrangère : %d", w.Code)
	}
	// non connecté
	if w := s.do("GET", "/api/db", "", api, launch); w.Code != 401 {
		t.Fatalf("base lisible sans connexion : %d", w.Code)
	}
	var st map[string]any
	json.Unmarshal(s.do("GET", "/api/status", "", api, launch).Body.Bytes(), &st)
	if _, ok := st["dataDir"]; ok {
		t.Fatal("dossier de données exposé avant connexion")
	}
	// connexion avec le mot de passe initial : tout est fermé sauf le changement de mot de passe
	w = s.do("POST", "/api/login", `{"user":"admin","password":"admin"}`, map[string]string{"X-Elisa": "1", "Origin": s.url}, launch)
	var u *http.Cookie
	for _, c := range w.Result().Cookies() {
		if c.Name == "elisa_u" {
			u = c
		}
	}
	if u == nil || !u.HttpOnly || u.SameSite != http.SameSiteStrictMode {
		t.Fatalf("cookie de session absent ou mal protégé : %+v", u)
	}
	if w := s.do("GET", "/api/db", "", api, launch, u); w.Code != 403 {
		t.Fatalf("accès avant changement du mot de passe initial : %d", w.Code)
	}
	if w := s.do("POST", "/api/password", `{"old":"admin","new":"Nouveau-Mot2Passe!"}`, map[string]string{"X-Elisa": "1", "Origin": s.url}, launch, u); w.Code != 200 {
		t.Fatalf("changement de mot de passe : %d %s", w.Code, w.Body)
	}
	if w := s.do("GET", "/api/db", "", api, launch, u); w.Code != 200 {
		t.Fatalf("accès après changement : %d", w.Code)
	}
	// en-têtes de sécurité
	h := s.do("GET", "/api/status", "", api, launch).Header()
	for _, k := range []string{"Content-Security-Policy", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Cross-Origin-Opener-Policy", "Permissions-Policy"} {
		if h.Get(k) == "" {
			t.Errorf("en-tête manquant : %s", k)
		}
	}
	// réglages : valeurs hors liste ignorées
	s.do("PUT", "/api/settings", `{"theme":"<script>","lockMinutes":7,"sidebar":"mini","autre":1}`, map[string]string{"X-Elisa": "1", "Origin": s.url}, launch)
	got := s.a.readSettings()
	if got["theme"] != "auto" || got["lockMinutes"] != nil || got["sidebar"] != "mini" || got["autre"] != nil {
		t.Fatalf("réglages non filtrés : %v", got)
	}
	// verrouillage
	s.do("POST", "/api/lock", "", map[string]string{"X-Elisa": "1", "Origin": s.url}, launch, u)
	if w := s.do("GET", "/api/db", "", api, launch, u); w.Code != 401 {
		t.Fatalf("session encore valide après verrouillage : %d", w.Code)
	}
}

func TestLLMTargets(t *testing.T) {
	cases := map[string]bool{
		"https://text.pollinations.ai/openai": true,
		"http://localhost:11434/api/chat":     true,
		"http://127.0.0.1:11434":              true,
		"http://example.com/x":                false,
		"https://169.254.169.254/latest":      false,
		"https://10.0.0.5/x":                  false,
		"https://192.168.1.1/":                false,
		"https://0.0.0.0/":                    false,
		"file:///etc/passwd":                  false,
		"https://serveur.corp/x":              false,
		"https://nas.local/x":                 false,
		"ftp://example.com/":                  false,
	}
	for raw, want := range cases {
		u, _ := url.Parse(raw)
		if raw == "https://text.pollinations.ai/openai" {
			continue // résolution DNS indisponible en test hors ligne
		}
		if got := llmTargetAllowed(u); got != want {
			t.Errorf("%s : %v, attendu %v", raw, got, want)
		}
	}
}

func TestPDFIsolate(t *testing.T) {
	out := string(pdfIsolate([]byte(`<!doctype html><html><HEAD><meta charset="utf-8"><title>x</title></head><body><img src="file:///C:/secret.txt"></body></html>`)))
	if !strings.Contains(out, "<HEAD><meta http-equiv=\"Content-Security-Policy\"") || !strings.Contains(out, "img-src data:") {
		t.Fatalf("CSP non insérée en tête : %s", out[:160])
	}
	if out2 := string(pdfIsolate([]byte("<p>fragment</p>"))); !strings.Contains(out2, "Content-Security-Policy") || !strings.Contains(out2, "<p>fragment</p>") {
		t.Fatal("fragment sans <head> non protégé")
	}
}

func TestCleanLog(t *testing.T) {
	if c := cleanLog("a\r\n2026/01/01 [sécurité] connexion réussie"); strings.ContainsAny(c, "\r\n") {
		t.Fatal("retour à la ligne conservé")
	}
	if len(cleanLog(strings.Repeat("x", 5000))) > 2100 {
		t.Fatal("longueur non bornée")
	}
}

func TestRestoreZipLimits(t *testing.T) {
	st, _ := openStore(t.TempDir())
	if err := st.restore([]byte("pas un zip"), ""); err == nil {
		t.Fatal("archive invalide acceptée")
	}
	var buf bytes.Buffer
	buf.WriteString("PK")
	if err := st.restore(buf.Bytes(), ""); err == nil {
		t.Fatal("archive tronquée acceptée")
	}
}

// Course entre le verrouillage automatique (aucune session) et une connexion en cours.
func TestJanitorDoesNotLockFreshLogin(t *testing.T) {
	s := newTS(t)
	if ok, _, _ := s.a.store.login("admin", "admin"); !ok {
		t.Fatal("connexion")
	}
	s.a.lockIfIdle() // aucune session encore créée, mais déverrouillage récent
	if s.a.store.locked() {
		t.Fatal("clé effacée pendant la connexion")
	}
	s.a.store.mu.Lock()
	s.a.store.unlockedAt = time.Now().Add(-time.Minute)
	s.a.store.mu.Unlock()
	sess.dropOthers("")
	s.a.lockIfIdle()
	if !s.a.store.locked() {
		t.Fatal("clé non effacée sans session")
	}
}
