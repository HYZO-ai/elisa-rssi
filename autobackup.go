package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Sauvegarde récurrente : une archive ZIP chiffrée (même contenu que la sauvegarde manuelle) déposée dans un dossier
// local ou un partage réseau. Elle ne s'exécute que lorsque ELISA est ouvert : une échéance manquée est rattrapée
// au lancement suivant (ou à la fermeture si elle est échue).

const (
	autoPrefix = "ELISA_sauvegarde_auto_"
	startFmt   = "2006-01-02T15:04"
)

type autoCfg struct {
	Enabled bool   `json:"enabled"`
	Folder  string `json:"folder"`
	Start   string `json:"start"` // première échéance, heure locale « 2026-12-01T20:00 »
	Every   int    `json:"every"`
	Unit    string `json:"unit"` // days | weeks | months
	Keep    int    `json:"keep"` // nombre d'archives automatiques conservées
	Full    bool   `json:"full"` // base + preuves (sinon base seule)
	// Archive portable : chiffrée par mot de passe, restaurable sur un autre PC. Le mot de passe n'est stocké
	// qu'enveloppé par la DPAPI du compte (PwEnc) ; il n'est jamais renvoyé à l'interface.
	Portable bool   `json:"portable"`
	Password string `json:"password,omitempty"` // entrée uniquement, jamais enregistré
	PwEnc    string `json:"pwEnc,omitempty"`
	Next     string `json:"next,omitempty"`
	LastRun  string `json:"lastRun,omitempty"`
	LastOK   bool   `json:"lastOk,omitempty"`
	LastMsg  string `json:"lastMsg,omitempty"`
}

type autoBackup struct {
	mu  sync.Mutex
	cfg autoCfg
}

func (a *App) autoPath() string { return filepath.Join(a.dir, "sauvegarde_auto.json") }

func (a *App) autoLoad() {
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	a.ab.cfg = autoCfg{Every: 1, Unit: "weeks", Keep: 10, Full: true}
	if raw, err := os.ReadFile(a.autoPath()); err == nil {
		_ = json.Unmarshal(raw, &a.ab.cfg)
	}
}

func (a *App) autoSaveLocked() error {
	raw, _ := json.MarshalIndent(a.ab.cfg, "", "  ")
	return atomicWrite(a.autoPath(), raw)
}

func addInterval(t time.Time, every int, unit string) time.Time {
	switch unit {
	case "days":
		return t.AddDate(0, 0, every)
	case "weeks":
		return t.AddDate(0, 0, 7*every)
	default:
		return t.AddDate(0, every, 0)
	}
}

// nextAfter : première échéance de la série strictement postérieure à now.
func nextAfter(t time.Time, every int, unit string, now time.Time) time.Time {
	for i := 0; !t.After(now) && i < 100000; i++ {
		t = addInterval(t, every, unit)
	}
	return t
}

func checkFolder(dir string) error {
	if dir == "" || !filepath.IsAbs(dir) {
		return errors.New("indique un chemin complet (ex. D:\\Sauvegardes ou \\\\serveur\\partage\\elisa)")
	}
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		return errors.New("dossier introuvable ou inaccessible : " + dir)
	}
	f, err := os.CreateTemp(dir, ".elisa_test_*")
	if err != nil {
		return errors.New("écriture impossible dans ce dossier : " + err.Error())
	}
	name := f.Name()
	f.Close()
	os.Remove(name)
	return nil
}

// autoSet valide et enregistre la configuration (now injectable pour les tests).
func (a *App) autoSet(in autoCfg, now time.Time) error {
	if in.Every < 1 || in.Every > 365 {
		return errors.New("fréquence invalide (1 à 365)")
	}
	if in.Unit != "days" && in.Unit != "weeks" && in.Unit != "months" {
		return errors.New("unité invalide")
	}
	if in.Keep < 1 || in.Keep > 365 {
		in.Keep = 10
	}
	var start time.Time
	if in.Enabled {
		if err := checkFolder(in.Folder); err != nil {
			return err
		}
		var err error
		if start, err = time.ParseInLocation(startFmt, in.Start, time.Local); err != nil {
			return errors.New("date de première sauvegarde invalide")
		}
	}
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	c := &a.ab.cfg
	pwEnc := ""
	if in.Portable && portableMode {
		return errPortableNoSavedPw
	}
	if in.Portable {
		pwEnc = c.PwEnc
		if in.Password != "" {
			if !validPassword(in.Password) {
				return errors.New("mot de passe d'archive trop faible : 12 caractères minimum, une majuscule, un chiffre, un caractère spécial")
			}
			w, err := protect([]byte(in.Password))
			if err != nil {
				return err
			}
			pwEnc = base64.StdEncoding.EncodeToString(w)
		}
		if pwEnc == "" {
			return errors.New("indique un mot de passe pour l'archive portable")
		}
	}
	c.Portable, c.PwEnc, c.Password = in.Portable, pwEnc, ""
	c.Enabled, c.Folder, c.Start, c.Every, c.Unit, c.Keep, c.Full = in.Enabled, in.Folder, in.Start, in.Every, in.Unit, in.Keep, in.Full
	c.Next = ""
	if in.Enabled {
		// première échéance : la date choisie si elle est à venir, sinon la prochaine de la série
		if start.After(now) {
			c.Next = start.Format(time.RFC3339)
		} else {
			c.Next = nextAfter(start, in.Every, in.Unit, now).Format(time.RFC3339)
		}
	}
	return a.autoSaveLocked()
}

// autoRun effectue une sauvegarde maintenant dans le dossier configuré.
func (a *App) autoRun(now time.Time) error {
	a.ab.mu.Lock()
	cfg := a.ab.cfg
	a.ab.mu.Unlock()
	file, err := func() (string, error) {
		if err := checkFolder(cfg.Folder); err != nil {
			return "", err
		}
		var raw []byte
		var err error
		ext := ".zip"
		if cfg.Portable {
			w, e := base64.StdEncoding.DecodeString(cfg.PwEnc)
			if e != nil {
				return "", errors.New("mot de passe d'archive illisible : reconfigure la sauvegarde")
			}
			pw, e := unprotect(w)
			if e != nil {
				return "", errors.New("mot de passe d'archive illisible (autre compte Windows ?) : reconfigure la sauvegarde")
			}
			raw, err = a.store.buildPortable(cfg.Full, string(pw))
			ext = ".elbk"
		} else {
			raw, err = a.store.buildBackup(cfg.Full)
		}
		if err != nil {
			return "", err
		}
		name := autoPrefix + now.Format("20060102_1504") + ext
		if err := atomicWrite(filepath.Join(cfg.Folder, name), raw); err != nil {
			return "", err
		}
		pruneAuto(cfg.Folder, cfg.Keep)
		return name, nil
	}()
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	a.ab.cfg.LastRun = now.Format(time.RFC3339)
	a.ab.cfg.LastOK = err == nil
	if err != nil {
		a.ab.cfg.LastMsg = err.Error()
		logf("sauvegarde automatique : %v", err)
	} else {
		a.ab.cfg.LastMsg = file
	}
	if a.ab.cfg.Enabled && a.ab.cfg.Next != "" {
		if t, e := time.Parse(time.RFC3339, a.ab.cfg.Next); e == nil && !t.After(now) {
			a.ab.cfg.Next = nextAfter(t, a.ab.cfg.Every, a.ab.cfg.Unit, now).Format(time.RFC3339)
		}
	}
	_ = a.autoSaveLocked()
	return err
}

// pruneAuto supprime les plus anciennes archives automatiques (uniquement celles qui portent notre préfixe).
func pruneAuto(dir string, keep int) {
	ents, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	var names []string
	for _, e := range ents {
		if !e.IsDir() && strings.HasPrefix(e.Name(), autoPrefix) && (strings.HasSuffix(e.Name(), ".zip") || strings.HasSuffix(e.Name(), ".elbk")) {
			names = append(names, e.Name())
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(names)))
	for i := keep; i < len(names); i++ {
		os.Remove(filepath.Join(dir, names[i]))
	}
}

func (a *App) autoDue(now time.Time) bool {
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	if !a.ab.cfg.Enabled || a.ab.cfg.Next == "" {
		return false
	}
	t, err := time.Parse(time.RFC3339, a.ab.cfg.Next)
	return err == nil && !t.After(now)
}

func (a *App) autoPortable() bool {
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	return a.ab.cfg.Portable
}

func (a *App) autoLoop() {
	time.Sleep(20 * time.Second) // laisse l'application démarrer ; rattrape une échéance manquée
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for ; ; <-t.C {
		if now := time.Now(); a.autoDue(now) && !(a.autoPortable() && a.store.locked()) {
			_ = a.autoRun(now) // archive portable : attend la prochaine connexion (la clé n'est pas en mémoire)
		}
	}
}

func (a *App) autoView() map[string]any {
	a.ab.mu.Lock()
	defer a.ab.mu.Unlock()
	view := a.ab.cfg
	view.PwEnc, view.Password = "", ""
	return map[string]any{"portableMode": portableMode, "cfg": view, "canPick": canPickFolder(), "now": time.Now().Format(startFmt), "example": fmt.Sprintf("%s…zip", autoPrefix)}
}
