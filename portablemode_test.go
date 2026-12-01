package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func copyDir(t *testing.T, src, dst string) {
	t.Helper()
	filepath.Walk(src, func(p string, info os.FileInfo, err error) error {
		rel, _ := filepath.Rel(src, p)
		if info.IsDir() {
			return os.MkdirAll(filepath.Join(dst, rel), 0o700)
		}
		b, _ := os.ReadFile(p)
		return os.WriteFile(filepath.Join(dst, rel), b, 0o600)
	})
}

// Mode portable : le dossier de données copié ailleurs (autre PC, clé USB) s'ouvre avec le seul mot de passe.
func TestPortableModeFolderCopy(t *testing.T) {
	portableMode = true
	defer func() { portableMode = false }()
	src := t.TempDir()
	s := openUnlocked(t, src)
	if err := s.changePassword("admin", "Nouveau-Mot2Passe!"); err != nil {
		t.Fatal(err)
	}
	if _, err := s.putDB([]byte(`{"clients":[{"nom":"PORTABLE-OK"}],"audit":[]}`), s.rev); err != nil {
		t.Fatal(err)
	}
	mk, _ := os.ReadFile(filepath.Join(src, "master.key"))
	if !bytes.HasPrefix(mk, []byte(magicPortableKey)) {
		t.Fatal("clé non marquée portable")
	}
	dst := filepath.Join(t.TempDir(), "usb", portableDirName)
	copyDir(t, src, dst)
	s2, err := openStore(dst)
	if err != nil {
		t.Fatal(err)
	}
	if ok, _, _ := s2.login("admin", "admin"); ok {
		t.Fatal("ancien mot de passe accepté")
	}
	s2.lockedTo = time.Time{}
	if ok, _, _ := s2.login("admin", "Nouveau-Mot2Passe!"); !ok {
		t.Fatal("dossier copié illisible avec le bon mot de passe")
	}
	if raw, _ := s2.getDB(); !bytes.Contains(raw, []byte("PORTABLE-OK")) {
		t.Fatal("base non lue après copie")
	}
	// sauvegarde standard restaurable dans un autre dossier portable
	z, _ := s2.buildBackup(true)
	s3 := openUnlocked(t, t.TempDir())
	if err := s3.restoreArchive(z, "Nouveau-Mot2Passe!"); err != nil {
		t.Fatalf("restauration d'une sauvegarde portable-mode : %v", err)
	}
	// le mot de passe d'archive ne peut pas être mémorisé en mode portable
	a := &App{store: s3, dir: s3.dir}
	a.autoLoad()
	if err := a.autoSet(autoCfg{Enabled: true, Folder: t.TempDir(), Start: time.Now().Add(time.Hour).Format(startFmt), Every: 1, Unit: "days", Keep: 3, Portable: true, Password: "Archive-Secret_2026"}, time.Now()); err != errPortableNoSavedPw {
		t.Fatalf("mot de passe d'archive mémorisé en mode portable : %v", err)
	}
}

func TestDataDirSelection(t *testing.T) {
	t.Setenv("ELISA_DATA", "/tmp/x")
	t.Setenv("ELISA_PORTABLE", "1")
	if d, p := dataDir(); d != "/tmp/x" || !p {
		t.Fatalf("ELISA_DATA ignoré : %s %v", d, p)
	}
	t.Setenv("ELISA_DATA", "")
	d, p := dataDir()
	exe, _ := os.Executable()
	if p && filepath.Dir(d) != filepath.Dir(exe) {
		t.Fatalf("dossier portable inattendu : %s", d)
	}
	if p && filepath.Base(d) != portableDirName {
		t.Fatalf("nom du dossier portable : %s", d)
	}
}
