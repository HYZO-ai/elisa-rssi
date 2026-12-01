package main

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func tApp(t *testing.T) *App {
	t.Helper()
	dir := t.TempDir()
	st := openUnlocked(t, dir)
	a := &App{store: st, dir: dir}
	a.autoLoad()
	return a
}

func TestNextAfter(t *testing.T) {
	loc := time.UTC
	start := time.Date(2026, 1, 31, 8, 0, 0, 0, loc)
	now := time.Date(2026, 3, 15, 12, 0, 0, 0, loc)
	if got := nextAfter(start, 1, "weeks", now); !got.After(now) || got.Sub(now) > 7*24*time.Hour {
		t.Fatalf("hebdo : %v", got)
	}
	if got := nextAfter(start, 1, "days", now); got.Sub(now) > 24*time.Hour || !got.After(now) {
		t.Fatalf("quotidien : %v", got)
	}
	if got := nextAfter(start, 3, "months", now); !got.After(now) {
		t.Fatalf("trimestriel : %v", got)
	}
	if got := nextAfter(now.Add(time.Hour), 1, "days", now); !got.Equal(now.Add(time.Hour)) {
		t.Fatalf("échéance future conservée : %v", got)
	}
}

func TestAutoSetValidation(t *testing.T) {
	a := tApp(t)
	now := time.Now()
	good := autoCfg{Enabled: true, Folder: t.TempDir(), Start: now.Add(time.Hour).Format(startFmt), Every: 2, Unit: "weeks", Keep: 5, Full: true}
	bad := []autoCfg{good, good, good, good}
	bad[0].Folder = "relatif/chemin"
	bad[1].Folder = filepath.Join(t.TempDir(), "absent")
	bad[2].Every = 0
	bad[3].Unit = "years"
	for i, c := range bad {
		if err := a.autoSet(c, now); err == nil {
			t.Fatalf("config invalide acceptée (cas %d)", i)
		}
	}
	if err := a.autoSet(good, now); err != nil {
		t.Fatal(err)
	}
	if !a.ab.cfg.Enabled || a.ab.cfg.Next == "" {
		t.Fatal("échéance non calculée")
	}
	// persistance
	b := &App{dir: a.dir}
	b.autoLoad()
	if b.ab.cfg.Folder != good.Folder || b.ab.cfg.Every != 2 {
		t.Fatalf("config non relue : %+v", b.ab.cfg)
	}
}

func TestAutoRunAndPrune(t *testing.T) {
	a := tApp(t)
	dest := t.TempDir()
	other := filepath.Join(dest, "perso.zip")
	os.WriteFile(other, []byte("x"), 0o600)
	base := time.Date(2026, 5, 1, 20, 0, 0, 0, time.Local)
	if err := a.autoSet(autoCfg{Enabled: true, Folder: dest, Start: base.Format(startFmt), Every: 1, Unit: "days", Keep: 2, Full: true}, base.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 4; i++ {
		now := base.Add(time.Duration(i) * 24 * time.Hour)
		if !a.autoDue(now) {
			t.Fatalf("jour %d : échéance non détectée", i)
		}
		if err := a.autoRun(now); err != nil {
			t.Fatal(err)
		}
		if a.autoDue(now) {
			t.Fatalf("jour %d : toujours échue après exécution", i)
		}
	}
	m, _ := filepath.Glob(filepath.Join(dest, autoPrefix+"*.zip"))
	if len(m) != 2 {
		t.Fatalf("rétention : %d archives, attendu 2", len(m))
	}
	if _, err := os.Stat(other); err != nil {
		t.Fatal("un fichier étranger a été supprimé")
	}
	raw, _ := os.ReadFile(m[0])
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil || len(zr.File) == 0 {
		t.Fatalf("archive invalide : %v", err)
	}
	if !a.ab.cfg.LastOK {
		t.Fatal("statut non enregistré")
	}
	// dossier disparu : échec enregistré, pas de panique
	os.RemoveAll(dest)
	if err := a.autoRun(base.Add(10 * 24 * time.Hour)); err == nil || a.ab.cfg.LastOK {
		t.Fatal("échec non signalé")
	}
}
