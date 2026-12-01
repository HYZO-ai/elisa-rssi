package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func (a *App) routes(static fs.FS) http.Handler {
	mux := http.NewServeMux()
	files := http.FileServer(http.FS(static))

	// Fichiers statiques (interface)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		files.ServeHTTP(w, r)
	})

	api := func(path string, needAuth bool, h http.HandlerFunc) {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if needAuth && a.authed(r) && a.store.locked() {
				sess.drop(sessionID(r)) // clé effacée entre-temps : nouvelle connexion obligatoire
			}
			if needAuth && !a.authed(r) {
				jsonOut(w, 401, map[string]any{"error": "Session verrouillée ou expirée.", "locked": true})
				return
			}
			if needAuth && a.mustChangePassword(r.URL.Path) {
				jsonOut(w, 403, map[string]any{"error": "Change d'abord le mot de passe initial.", "mustChange": true})
				return
			}
			h(w, r)
		})
	}

	api("/api/alive", false, func(w http.ResponseWriter, r *http.Request) { jsonOut(w, 200, map[string]any{"ok": true}) })
	api("/api/ping", false, func(w http.ResponseWriter, r *http.Request) { a.ping(); jsonOut(w, 200, map[string]any{"ok": true}) })
	mux.HandleFunc("/api/bye", func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" && o != a.origin() {
			http.Error(w, "forbidden", 403)
			return
		}
		a.requestClose(5 * time.Second)
		w.WriteHeader(204)
	})

	api("/api/status", false, func(w http.ResponseWriter, r *http.Request) {
		a.store.mu.Lock()
		first := a.store.auth.FirstLogin
		wait := int(time.Until(a.store.lockedTo).Seconds())
		a.store.mu.Unlock()
		if wait < 0 {
			wait = 0
		}
		unlocked := a.authed(r) && !a.store.locked()
		out := map[string]any{
			"unlocked": unlocked, "firstLogin": first, "wait": wait,
			"version": appVersion, "released": appDate, "settings": a.readSettings(),
			"policy": passwordPolicy,
		}
		if unlocked {
			out["dataDir"] = a.dir
			out["portable"] = portableMode
		}
		jsonOut(w, 200, out)
	})

	api("/api/login", false, func(w http.ResponseWriter, r *http.Request) {
		var in struct{ User, Password string }
		if !readJSON(w, r, &in, 1<<14) {
			return
		}
		ok, wait, failed := a.store.login(in.User, in.Password)
		if !ok {
			// l'identifiant saisi n'est pas journalisé : un mot de passe tapé dans le mauvais champ y finirait (CWE-532)
			logf("[sécurité] échec de connexion%s", map[bool]string{true: " — verrouillage temporaire", false: ""}[wait > 0])
			time.Sleep(400 * time.Millisecond)
			jsonOut(w, 200, map[string]any{"ok": false, "wait": wait})
			return
		}
		if old := sessionID(r); old != "" {
			sess.drop(old) // fixation de session : nouvel identifiant à chaque connexion
		}
		id := sess.create(time.Now())
		http.SetCookie(w, &http.Cookie{Name: "elisa_u", Value: id, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		a.store.mu.Lock()
		first := a.store.auth.FirstLogin
		a.store.mu.Unlock()
		logf("[sécurité] connexion réussie (%d échec(s) depuis la précédente)", failed)
		jsonOut(w, 200, map[string]any{"ok": true, "firstLogin": first, "failedSince": failed, "alert": a.store.takeAlert()})
	})

	api("/api/lock", false, func(w http.ResponseWriter, r *http.Request) {
		if id := sessionID(r); id != "" {
			sess.drop(id)
		}
		a.lockIfIdle(true) // verrouillage demandé : effacement immédiat s'il ne reste aucune session
		http.SetCookie(w, &http.Cookie{Name: "elisa_u", Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
		jsonOut(w, 200, map[string]any{"ok": true})
	})

	api("/api/password", true, func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Old, New string }
		if !readJSON(w, r, &in, 1<<14) {
			return
		}
		if err := a.store.changePassword(in.Old, in.New); err != nil {
			logf("[sécurité] changement de mot de passe refusé")
			jsonOut(w, 400, map[string]any{"error": err.Error()})
			return
		}
		n := sess.dropOthers(sessionID(r))
		logf("[sécurité] mot de passe changé (%d autre(s) session(s) fermée(s))", n)
		jsonOut(w, 200, map[string]any{"ok": true})
	})

	api("/api/db", true, func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			raw, rev := a.store.getDB()
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Elisa-Rev", strconv.FormatInt(rev, 10))
			if raw == nil {
				w.Write([]byte("null"))
				return
			}
			w.Write(raw)
		case http.MethodPut:
			base, _ := strconv.ParseInt(r.URL.Query().Get("rev"), 10, 64)
			body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<20))
			if err != nil {
				jsonOut(w, 413, map[string]any{"error": "données trop volumineuses"})
				return
			}
			rev, err := a.store.putDB(body, base)
			if errors.Is(err, errConflict) {
				jsonOut(w, 409, map[string]any{"error": "Les données ont été modifiées dans une autre fenêtre. Recharge l'application.", "rev": rev})
				return
			}
			var ae *auditError
			if errors.As(err, &ae) {
				logf("putDB refusé : %v", err)
				jsonOut(w, 422, map[string]any{"error": "Enregistrement refusé : " + ae.Error()})
				return
			}
			if err != nil {
				logf("putDB: %v", err)
				jsonOut(w, 500, map[string]any{"error": "Enregistrement impossible (détail dans ELISA_erreurs.log)."})
				return
			}
			jsonOut(w, 200, map[string]any{"ok": true, "rev": rev})
		default:
			w.WriteHeader(405)
		}
	})

	// Prolonge la session pendant que l'utilisateur est actif (sans enregistrement en cours)
	api("/api/touch", true, func(w http.ResponseWriter, r *http.Request) {
		jsonOut(w, 200, map[string]any{"ok": true})
	})

	api("/api/audit", true, func(w http.ResponseWriter, r *http.Request) {
		jsonOut(w, 200, a.store.verifyAuditNow())
	})

	api("/api/autobackup", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPut {
			var in autoCfg
			if !readJSON(w, r, &in, 1<<14) {
				return
			}
			if err := a.autoSet(in, time.Now()); err != nil {
				jsonOut(w, 400, map[string]any{"error": err.Error()})
				return
			}
		}
		jsonOut(w, 200, a.autoView())
	})
	api("/api/autobackup/run", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.WriteHeader(405)
			return
		}
		if err := a.autoRun(time.Now()); err != nil {
			jsonOut(w, 400, map[string]any{"error": err.Error()})
			return
		}
		jsonOut(w, 200, a.autoView())
	})
	api("/api/autobackup/pick", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.WriteHeader(405)
			return
		}
		p, err := pickFolder()
		if err != nil {
			jsonOut(w, 400, map[string]any{"error": err.Error()})
			return
		}
		jsonOut(w, 200, map[string]any{"path": p})
	})

	api("/api/settings", false, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPut {
			var in map[string]any
			if !readJSON(w, r, &in, 1<<14) {
				return
			}
			a.writeSettings(in)
		}
		jsonOut(w, 200, a.readSettings())
	})

	api("/api/llm", true, func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			URL  string          `json:"url"`
			Key  string          `json:"key"`
			Body json.RawMessage `json:"body"`
		}
		if !readJSON(w, r, &in, 1<<20) {
			return
		}
		u, err := url.Parse(strings.TrimRight(strings.TrimSpace(in.URL), "/"))
		if err != nil || u.Host == "" || u.User != nil || !llmTargetAllowed(u) {
			jsonOut(w, 400, map[string]any{"error": "URL du modèle refusée : https:// obligatoire (http:// seulement vers ce poste, ex. Ollama), adresses internes et de métadonnées interdites"})
			return
		}
		target := u.String()
		req, _ := http.NewRequestWithContext(r.Context(), http.MethodPost, target, strings.NewReader(string(in.Body)))
		req.Header.Set("Content-Type", "application/json")
		if in.Key != "" {
			req.Header.Set("Authorization", "Bearer "+in.Key)
		}
		cl := &http.Client{Timeout: 3 * time.Minute, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		resp, err := cl.Do(req)
		if err != nil {
			logf("llm: %v", err)
			jsonOut(w, 502, map[string]any{"error": "Modèle injoignable."})
			return
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		if resp.StatusCode >= 400 {
			logf("llm: HTTP %d : %s", resp.StatusCode, cleanLog(string(raw)))
			jsonOut(w, 502, map[string]any{"error": "Le modèle a répondu " + strconv.Itoa(resp.StatusCode) + "."})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(raw)
	})

	// Veille sécurité : alertes publiques collectées par le service local (aucune donnée client transmise)
	api("/api/veille", true, func(w http.ResponseWriter, r *http.Request) {
		if a.veille == nil {
			jsonOut(w, 503, map[string]any{"error": "veille indisponible"})
			return
		}
		jsonOut(w, 200, a.veille.state())
	})
	api("/api/veille/refresh", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || a.veille == nil {
			w.WriteHeader(405)
			return
		}
		if !a.veille.enabled() {
			jsonOut(w, 400, map[string]any{"error": "La veille est désactivée."})
			return
		}
		if err := a.veille.requestRefresh(); err != nil {
			jsonOut(w, 429, map[string]any{"error": err.Error()})
			return
		}
		jsonOut(w, 200, map[string]any{"ok": true})
	})
	api("/api/veille/config", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPut || a.veille == nil {
			w.WriteHeader(405)
			return
		}
		var in struct {
			Enabled bool `json:"enabled"`
		}
		if !readJSON(w, r, &in, 1<<10) {
			return
		}
		a.veille.setEnabled(in.Enabled)
		logf("[veille] %s", map[bool]string{true: "activée", false: "désactivée"}[in.Enabled])
		jsonOut(w, 200, map[string]any{"ok": true})
	})

	api("/api/proof", true, func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodPost:
			raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxProof+1024))
			if err != nil {
				jsonOut(w, 413, map[string]any{"error": "Taille supérieure à 20 Mo"})
				return
			}
			name, sum, err := a.store.addProof(raw)
			if err != nil {
				jsonOut(w, 400, map[string]any{"error": err.Error()})
				return
			}
			jsonOut(w, 200, map[string]any{"file": name, "sha256": sum, "size": len(raw)})
		case http.MethodGet:
			raw, err := a.store.readProof(r.URL.Query().Get("file"), r.URL.Query().Get("sha"))
			if err != nil {
				jsonOut(w, 400, map[string]any{"error": err.Error()})
				return
			}
			fn := filepath.Base(r.URL.Query().Get("name"))
			if fn == "" || fn == "." {
				fn = "preuve"
			}
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(fn))
			w.Write(raw)
		case http.MethodDelete:
			if err := a.store.deleteProof(r.URL.Query().Get("file")); err != nil {
				jsonOut(w, 400, map[string]any{"error": err.Error()})
				return
			}
			jsonOut(w, 200, map[string]any{"ok": true})
		}
	})

	api("/api/pdf", true, func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
		if err != nil {
			jsonOut(w, 413, map[string]any{"error": "document trop volumineux"})
			return
		}
		pdf, err := renderPDF(a.dir, body)
		if err != nil {
			logf("pdf: %v", err)
			jsonOut(w, 501, map[string]any{"error": err.Error()})
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Write(pdf)
	})

	api("/api/backup", true, func(w http.ResponseWriter, r *http.Request) {
		full := r.URL.Query().Get("kind") == "full"
		var in struct {
			Password string `json:"password"`
		}
		if r.Body != nil && r.ContentLength != 0 {
			_ = json.NewDecoder(io.LimitReader(r.Body, 1<<12)).Decode(&in)
		}
		var raw []byte
		var err error
		if in.Password != "" {
			raw, err = a.store.buildPortable(full, in.Password)
		} else {
			raw, err = a.store.buildBackup(full)
		}
		if errors.Is(err, errWeakArchivePw) {
			jsonOut(w, 400, map[string]any{"error": err.Error()})
			return
		}
		if err != nil {
			logf("sauvegarde : %v", err)
			jsonOut(w, 500, map[string]any{"error": "Sauvegarde impossible (détail dans ELISA_erreurs.log)."})
			return
		}
		logf("[sécurité] sauvegarde exportée (%s)", map[bool]string{true: "portable, mot de passe", false: "liée au poste"}[in.Password != ""])
		w.Header().Set("Content-Type", "application/zip")
		w.Write(raw)
	})

	api("/api/restore", true, func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256<<20))
		if err != nil {
			jsonOut(w, 413, map[string]any{"error": "archive trop volumineuse"})
			return
		}
		pw, _ := url.QueryUnescape(r.Header.Get("X-Elisa-Archive-Pw"))
		if err := a.store.restoreArchive(body, pw); err != nil {
			logf("[sécurité] restauration refusée : %v", err)
			jsonOut(w, 400, map[string]any{"error": err.Error(), "needLoginPw": errors.Is(err, errNeedLoginPw), "needPassword": errors.Is(err, errNeedPassword)})
			return
		}
		logf("[sécurité] base restaurée depuis une archive")
		n := sess.dropOthers("") // reconnexion obligatoire avec le mot de passe de la sauvegarde
		logf("[sécurité] %d session(s) fermée(s) après restauration", n)
		a.lockIfIdle(true)
		jsonOut(w, 200, map[string]any{"ok": true, "relogin": true})
	})

	// Réinitialisation complète (installation vierge) : mot de passe actuel + phrase de confirmation exigés
	api("/api/reset", true, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.WriteHeader(405)
			return
		}
		var in struct{ Password, Confirm string }
		if !readJSON(w, r, &in, 1<<12) {
			return
		}
		if in.Confirm != "EFFACER" {
			jsonOut(w, 400, map[string]any{"error": "Tape EFFACER pour confirmer."})
			return
		}
		a.store.mu.Lock()
		ok := a.store.checkPassword(in.Password)
		a.store.mu.Unlock()
		if !ok {
			logf("[sécurité] réinitialisation refusée : mot de passe incorrect")
			jsonOut(w, 403, map[string]any{"error": "Mot de passe incorrect."})
			return
		}
		if err := a.store.reset(); err != nil {
			logf("réinitialisation : %v", err)
			jsonOut(w, 500, map[string]any{"error": "Réinitialisation incomplète (détail dans ELISA_erreurs.log)."})
			return
		}
		sess.dropOthers("")
		a.autoLoad()
		if f, err := os.OpenFile(filepath.Join(a.dir, "ELISA_erreurs.log"), os.O_WRONLY|os.O_TRUNC, 0o600); err == nil {
			f.Close()
		}
		logf("[sécurité] réinitialisation complète : installation vierge")
		jsonOut(w, 200, map[string]any{"ok": true})
	})

	api("/api/quit", true, func(w http.ResponseWriter, r *http.Request) {
		jsonOut(w, 200, map[string]any{"ok": true})
		go func() { time.Sleep(250 * time.Millisecond); a.signalDone() }()
	})

	api("/api/log", false, func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(io.LimitReader(r.Body, 8<<10))
		logf("interface : %s", cleanLog(string(b)))
		w.WriteHeader(204)
	})

	return a.guard(mux)
}

// guard : contrôle d'origine (anti DNS-rebinding / CSRF) + jeton de lancement.
func (a *App) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.Host)
		if host != "127.0.0.1" {
			http.Error(w, "forbidden", 403)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=(self), clipboard-write=(self)")

		// Premier chargement : /?t=TOKEN pose le cookie puis redirige.
		if t := r.URL.Query().Get("t"); t != "" && r.URL.Path == "/" {
			if subtle.ConstantTimeCompare([]byte(t), []byte(a.token)) == 1 {
				http.SetCookie(w, &http.Cookie{Name: "elisa_s", Value: a.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
			http.Error(w, "forbidden", 403)
			return
		}
		c, err := r.Cookie("elisa_s")
		if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(a.token)) != 1 {
			http.Error(w, "forbidden", 403)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") && r.URL.Path != "/api/bye" {
			if r.Header.Get("X-Elisa") != "1" {
				http.Error(w, "forbidden", 403)
				return
			}
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				if o := r.Header.Get("Origin"); o != "" && o != a.origin() {
					http.Error(w, "forbidden", 403)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) origin() string { return "http://127.0.0.1:" + strconv.Itoa(a.port) }

// llmTargetAllowed : https vers Internet ; http uniquement vers ce poste (Ollama…) ; jamais d'adresse privée,
// de lien local (métadonnées cloud 169.254.169.254) ni d'adresse non spécifiée (SSRF, CWE-918).
func llmTargetAllowed(u *url.URL) bool {
	host := u.Hostname()
	ip := net.ParseIP(host)
	loop := host == "localhost" || (ip != nil && ip.IsLoopback())
	switch u.Scheme {
	case "http":
		return loop
	case "https":
	default:
		return false
	}
	if loop {
		return true
	}
	if ip == nil {
		ips, err := net.LookupIP(host)
		if err != nil || len(ips) == 0 {
			// résolution impossible ici (réseau d'entreprise passant par un proxy) : nom public uniquement
			h := strings.ToLower(host)
			for _, suf := range []string{".local", ".lan", ".internal", ".intranet", ".corp", ".home", ".localdomain", ".arpa"} {
				if strings.HasSuffix(h, suf) {
					return false
				}
			}
			return strings.Contains(h, ".")
		}
		for _, x := range ips { // toutes les adresses doivent être publiques
			if x.IsPrivate() || x.IsLinkLocalUnicast() || x.IsLinkLocalMulticast() || x.IsUnspecified() || x.IsMulticast() || x.IsLoopback() {
				return false
			}
		}
		ip = ips[0]
	}
	return !(ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() || ip.IsMulticast() || ip.IsLoopback())
}

func jsonOut(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func readJSON(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(v); err != nil {
		jsonOut(w, 400, map[string]any{"error": "requête invalide"})
		return false
	}
	return true
}

func (a *App) readSettings() map[string]any {
	out := map[string]any{"theme": "auto"}
	if raw, err := os.ReadFile(filepath.Join(a.dir, "settings.json")); err == nil {
		_ = json.Unmarshal(raw, &out)
	}
	return out
}

func (a *App) writeSettings(in map[string]any) {
	cur := a.readSettings()
	allowed := map[string]map[any]bool{
		"theme":       {"auto": true, "light": true, "dark": true},
		"sidebar":     {"mini": true, "full": true},
		"lockMinutes": {0.0: true, 5.0: true, 10.0: true, 15.0: true, 30.0: true, 60.0: true},
	}
	for k, set := range allowed {
		if v, ok := in[k]; ok && set[v] {
			cur[k] = v
		}
	}
	raw, _ := json.Marshal(cur)
	_ = atomicWrite(filepath.Join(a.dir, "settings.json"), raw)
}

func init() {
	_ = mime.AddExtensionType(".js", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	_ = mime.AddExtensionType(".css", "text/css; charset=utf-8")
	_ = mime.AddExtensionType(".svg", "image/svg+xml")
}
