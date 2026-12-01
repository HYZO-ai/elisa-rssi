package main

import (
	"net/http"
	"strings"
	"sync"
	"time"
)

// Sessions applicatives (après connexion) — OWASP ASVS V3 :
//   - identifiant aléatoire 192 bits, cookie HttpOnly + SameSite=Strict ;
//   - expiration après inactivité (délai réglable, 15 min par défaut) et durée absolue de 12 h ;
//   - invalidation de toutes les autres sessions au changement de mot de passe.

const sessionAbsolute = 12 * time.Hour

type session struct {
	created time.Time
	last    time.Time
}

type sessions struct {
	mu  sync.Mutex
	ids map[string]*session
}

var sess = &sessions{ids: map[string]*session{}}

func (s *sessions) create(now time.Time) string {
	id := randomHex(24)
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ids[id] = &session{created: now, last: now}
	return id
}

// valid vérifie la session et, si touch, prolonge l'inactivité. idle = 0 : pas d'expiration par inactivité.
func (s *sessions) valid(id string, now time.Time, idle time.Duration, touch bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	x, ok := s.ids[id]
	if !ok {
		return false
	}
	if now.Sub(x.created) > sessionAbsolute || (idle > 0 && now.Sub(x.last) > idle) {
		delete(s.ids, id)
		return false
	}
	if touch {
		x.last = now
	}
	return true
}

func (s *sessions) drop(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.ids, id)
}

// dropOthers ferme toutes les sessions sauf keep (changement de mot de passe).
func (s *sessions) dropOthers(keep string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := 0
	for id := range s.ids {
		if id != keep {
			delete(s.ids, id)
			n++
		}
	}
	return n
}

// count purge les sessions expirées et renvoie le nombre de sessions actives.
func (s *sessions) count(now time.Time, idle time.Duration) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, x := range s.ids {
		if now.Sub(x.created) > sessionAbsolute || (idle > 0 && now.Sub(x.last) > idle) {
			delete(s.ids, id)
		}
	}
	return len(s.ids)
}

// lockIfIdle efface la clé maître de la mémoire quand plus aucune session n'est ouverte.
func (a *App) lockIfIdle(force ...bool) {
	if sess.count(time.Now(), a.idleTimeout()) > 0 {
		return
	}
	a.store.mu.Lock()
	defer a.store.mu.Unlock()
	// une connexion vient de déverrouiller (session en cours de création) : on ne reverrouille pas
	if (len(force) == 0 && time.Since(a.store.unlockedAt) < 20*time.Second) || sess.count(time.Now(), a.idleTimeout()) > 0 {
		return
	}
	if a.store.key != nil {
		a.store.lockKeyLocked()
		logf("[sécurité] base verrouillée : clé effacée de la mémoire (aucune session ouverte)")
	}
}

// keyJanitor vérifie toutes les 30 s s'il reste une session ; sinon la clé est effacée.
func (a *App) keyJanitor() {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for range t.C {
		a.lockIfIdle()
	}
}

// lockMinutes : délai de verrouillage automatique choisi par l'utilisateur (0 = désactivé).
var lockChoices = map[int]bool{0: true, 5: true, 10: true, 15: true, 30: true, 60: true}

func (a *App) idleTimeout() time.Duration {
	m := 15
	if v, ok := a.readSettings()["lockMinutes"].(float64); ok && lockChoices[int(v)] {
		m = int(v)
	}
	if m == 0 {
		return 0
	}
	// marge de 2 min : l'interface se verrouille elle-même avant le serveur (enregistrement compris)
	return time.Duration(m)*time.Minute + 2*time.Minute
}

func sessionID(r *http.Request) string {
	if c, err := r.Cookie("elisa_u"); err == nil {
		return c.Value
	}
	return ""
}

func (a *App) authed(r *http.Request) bool {
	id := sessionID(r)
	if id == "" {
		return false
	}
	// les requêtes de fond (statut, battement) ne prolongent pas la session
	touch := r.URL.Path != "/api/status"
	return sess.valid(id, time.Now(), a.idleTimeout(), touch)
}

// mustChangePassword : tant que le mot de passe initial n'est pas changé, seules ces routes sont ouvertes.
func (a *App) mustChangePassword(path string) bool {
	a.store.mu.Lock()
	first := a.store.auth.FirstLogin
	a.store.mu.Unlock()
	if !first {
		return false
	}
	switch path {
	case "/api/password", "/api/status", "/api/lock", "/api/quit":
		return false
	}
	return strings.HasPrefix(path, "/api/")
}

// cleanLog neutralise les retours à la ligne (injection dans le journal, CWE-117) et borne la taille.
func cleanLog(s string) string {
	s = strings.NewReplacer("\r", " ", "\n", " ", "\t", " ").Replace(s)
	if len(s) > 2000 {
		s = s[:2000] + "…"
	}
	return s
}
