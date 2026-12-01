package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
)

// Mode portable : les données vivent à côté de l'exécutable, dans « ELISA_donnees ».
// Le dossier peut être copié (clé USB, autre PC) : la clé maître n'est alors protégée que par le mot de passe
// ELISA (PBKDF2-SHA256, 600 000 itérations), sans la couche Windows DPAPI qui la lierait à un seul compte.
//
// Choix du dossier : ELISA_DATA (variable d'environnement) > « ELISA_donnees » à côté de l'exécutable
// si ce dossier existe ou peut être créé > %APPDATA%\ELISA (mode installé, avec DPAPI).

const portableDirName = "ELISA_donnees"
const magicPortableKey = "EPT1"

var portableMode bool

func dataDir() (string, bool) {
	if d := os.Getenv("ELISA_DATA"); d != "" {
		return d, os.Getenv("ELISA_PORTABLE") == "1"
	}
	if exe, err := os.Executable(); err == nil {
		if real, err := filepath.EvalSymlinks(exe); err == nil {
			exe = real
		}
		dir := filepath.Join(filepath.Dir(exe), portableDirName)
		if st, err := os.Stat(dir); err == nil && st.IsDir() {
			return dir, true
		}
		if dirWritable(filepath.Dir(exe)) {
			return dir, true
		}
	}
	base, err := os.UserConfigDir()
	if err != nil || base == "" {
		base, _ = os.UserHomeDir()
	}
	return filepath.Join(base, "ELISA"), false
}

func dirWritable(dir string) bool {
	f, err := os.CreateTemp(dir, ".elisa_test_*")
	if err != nil {
		return false
	}
	name := f.Name()
	f.Close()
	os.Remove(name)
	return true
}

// protectKey / unprotectKey : enveloppe externe de la clé maître (DPAPI en mode installé, aucune en mode portable).
func protectKey(b []byte) ([]byte, error) {
	if portableMode {
		return append([]byte(magicPortableKey), b...), nil
	}
	return protect(b)
}

func unprotectKey(b []byte) ([]byte, error) {
	if bytes.HasPrefix(b, []byte(magicPortableKey)) {
		return append([]byte(nil), b[len(magicPortableKey):]...), nil
	}
	return unprotect(b)
}

var errPortableNoSavedPw = errors.New("en mode portable, le mot de passe d'une sauvegarde récurrente « portable » ne peut pas être mémorisé de façon sûre : les sauvegardes du mode portable sont déjà restaurables sur un autre PC avec le mot de passe ELISA")
