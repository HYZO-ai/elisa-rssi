// ELISA — Enterprise Leadership, Intelligence, Security & Assurance
// Application de bureau Windows : serveur local sécurisé + interface web embarquée.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

//go:embed web
var webFS embed.FS

const appVersion = "5.13.1"
const appDate = "2026-12-01" // date de la version : à mettre à jour avec appVersion et VERSION.txt

type instanceInfo struct {
	Port  int    `json:"port"`
	Token string `json:"token"`
	PID   int    `json:"pid"`
}

func main() {
	dir, portable := dataDir()
	portableMode = portable
	if err := os.MkdirAll(dir, 0o700); err != nil {
		fatal("Impossible de créer le dossier de données :\n" + dir + "\n\n" + err.Error())
	}
	initLog(dir)

	// Instance déjà ouverte : on rouvre simplement une fenêtre dessus.
	if inst := readInstance(dir); inst != nil && pingInstance(inst) {
		openAppWindow(dir, fmt.Sprintf("http://127.0.0.1:%d/?t=%s", inst.Port, inst.Token))
		return
	}

	st, err := openStore(dir)
	if err != nil {
		fatal("Impossible d'ouvrir la base chiffrée.\nAucune base vierge ne sera substituée.\n\n" + err.Error())
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fatal("Impossible de démarrer le service local :\n" + err.Error())
	}
	port := ln.Addr().(*net.TCPAddr).Port
	token := randomHex(24)

	app := &App{store: st, dir: dir, token: token, port: port, lastPing: time.Now()}
	sub, _ := fs.Sub(webFS, "web")
	srv := &http.Server{Handler: app.routes(sub), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 5 * time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 64 << 10}
	app.shutdown = func() {
		app.once.Do(func() {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = srv.Shutdown(ctx)
		})
	}

	writeInstance(dir, instanceInfo{Port: port, Token: token, PID: os.Getpid()})
	defer removeInstance(dir)

	url := fmt.Sprintf("http://127.0.0.1:%d/?t=%s", port, token)
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logf("serveur : %v", err)
		}
	}()
	app.autoLoad()
	app.veille = newVeille(dir)
	vctx, vstop := context.WithCancel(context.Background())
	defer vstop()
	go app.veille.loop(vctx)
	go app.autoLoop()
	go app.keyJanitor()
	go app.watchdog()
	go func() {
		started := time.Now()
		cmd := openAppWindow(dir, url)
		if cmd != nil {
			_ = cmd.Wait()
			// Si le navigateur rend la main immédiatement, il a délégué à une instance existante :
			// on s'appuie alors sur la balise de fermeture et le battement de cœur.
			if time.Since(started) > 4*time.Second {
				app.requestClose(4 * time.Second)
			}
		}
	}()

	app.wait()
	app.finalizeClose()
}

// ---------- état applicatif partagé ----------

type App struct {
	store    *Store
	dir      string
	token    string
	port     int
	mu       sync.Mutex
	lastPing time.Time
	seen     bool
	closeAt  time.Time
	done     chan struct{}
	doneOnce sync.Once
	shutdown func()
	once     sync.Once
	ab       autoBackup
	veille   *veille
}

func (a *App) wait() {
	a.mu.Lock()
	if a.done == nil {
		a.done = make(chan struct{})
	}
	ch := a.done
	a.mu.Unlock()
	<-ch
}

func (a *App) signalDone() {
	a.mu.Lock()
	if a.done == nil {
		a.done = make(chan struct{})
	}
	ch := a.done
	a.mu.Unlock()
	a.doneOnce.Do(func() { close(ch) })
}

func (a *App) ping() {
	a.mu.Lock()
	a.lastPing = time.Now()
	a.seen = true
	a.closeAt = time.Time{} // annule une fermeture en attente (rechargement de page)
	a.mu.Unlock()
}

func (a *App) requestClose(grace time.Duration) {
	a.mu.Lock()
	a.closeAt = time.Now().Add(grace)
	a.mu.Unlock()
}

func (a *App) watchdog() {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for range t.C {
		a.mu.Lock()
		closeAt, last, seen := a.closeAt, a.lastPing, a.seen
		a.mu.Unlock()
		if !closeAt.IsZero() && time.Now().After(closeAt) {
			a.signalDone()
			return
		}
		limit := 6 * time.Minute
		if !seen {
			limit = 90 * time.Second
		}
		if time.Since(last) > limit {
			a.signalDone()
			return
		}
	}
}

func (a *App) finalizeClose() {
	if now := time.Now(); a.autoDue(now) && !(a.autoPortable() && a.store.locked()) {
		_ = a.autoRun(now) // échéance échue : on sauvegarde avant de quitter
	}
	if err := a.store.closeBackup(); err != nil {
		logf("sauvegarde de fermeture : %v", err)
	}
	a.shutdown()
}

// ---------- instance unique ----------

func instancePath(dir string) string { return filepath.Join(dir, "instance.json") }

func readInstance(dir string) *instanceInfo {
	raw, err := os.ReadFile(instancePath(dir))
	if err != nil {
		return nil
	}
	var in instanceInfo
	if json.Unmarshal(raw, &in) != nil || in.Port == 0 {
		return nil
	}
	return &in
}

func writeInstance(dir string, in instanceInfo) {
	raw, _ := json.Marshal(in)
	_ = os.WriteFile(instancePath(dir), raw, 0o600)
}

func removeInstance(dir string) { _ = os.Remove(instancePath(dir)) }

func pingInstance(in *instanceInfo) bool {
	req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/api/alive", in.Port), nil)
	req.Header.Set("X-Elisa", "1")
	req.AddCookie(&http.Cookie{Name: "elisa_s", Value: in.Token})
	c := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := c.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == 200
}
