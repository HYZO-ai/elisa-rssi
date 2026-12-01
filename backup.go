package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// ---------- sauvegardes ----------

func (s *Store) buildBackup(full bool) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, path string) error {
		raw, err := os.ReadFile(path)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return nil
			}
			return err
		}
		w, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = w.Write(raw)
		return err
	}
	for _, f := range []string{"elisa.db.enc", "master.key", "auth.json"} {
		if err := add(f, filepath.Join(s.dir, f)); err != nil {
			return nil, err
		}
	}
	if full {
		ents, _ := os.ReadDir(s.proofDir())
		for _, e := range ents {
			if proofName.MatchString(e.Name()) {
				if err := add("preuves_chiffrees/"+e.Name(), filepath.Join(s.proofDir(), e.Name())); err != nil {
					return nil, err
				}
			}
		}
	}
	meta, _ := zw.Create("LISEZ_MOI.txt")
	how := "par le mot de passe ELISA en vigueur lors de la sauvegarde et par Windows DPAPI : restauration sous le même compte Windows, avec ce mot de passe."
	if portableMode {
		how = "par le mot de passe ELISA en vigueur lors de la sauvegarde : restauration sur tout PC avec ELISA, avec ce mot de passe."
	}
	fmt.Fprintf(meta, "Sauvegarde ELISA %s du %s\r\nContenu chiffré (AES-256-GCM). La clé maître est protégée %s\r\n", appVersion, time.Now().Format("02-01-2006 15:04"), how)
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func (s *Store) closeBackup() error {
	if _, err := os.Stat(filepath.Join(s.dir, "elisa.db.enc")); err != nil {
		return nil
	}
	raw, err := s.buildBackup(false)
	if err != nil {
		return err
	}
	dir := filepath.Join(s.dir, "sauvegardes_chiffrees")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	name := "fermeture_" + time.Now().Format("20060102_150405") + ".zip"
	if err := atomicWrite(filepath.Join(dir, name), raw); err != nil {
		return err
	}
	// Conserve les 20 plus récentes.
	ents, _ := os.ReadDir(dir)
	var names []string
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), "fermeture_") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)
	for len(names) > 20 {
		_ = os.Remove(filepath.Join(dir, names[0]))
		names = names[1:]
	}
	return nil
}

// restore remplace l'état courant par celui d'une archive de sauvegarde.
// restore remplace l'état courant par celui d'une archive. pw : mot de passe ELISA de l'époque (archives format 3).
func (s *Store) restore(raw []byte, pw string) error {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return errors.New("archive invalide")
	}
	files := map[string][]byte{}
	if len(zr.File) > 100000 {
		return errors.New("archive invalide (trop de fichiers)")
	}
	var total int64
	for _, f := range zr.File {
		n := f.Name
		ok := n == "elisa.db.enc" || n == "master.key" || n == "auth.json" ||
			(strings.HasPrefix(n, "preuves_chiffrees/") && proofName.MatchString(strings.TrimPrefix(n, "preuves_chiffrees/")))
		if !ok {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		b, err := io.ReadAll(io.LimitReader(rc, 64<<20))
		rc.Close()
		if err != nil {
			return err
		}
		if total += int64(len(b)); total > 2<<30 { // anti « bombe zip »
			return errors.New("archive invalide (contenu décompressé trop volumineux)")
		}
		files[n] = b
	}
	if files["elisa.db.enc"] == nil || files["master.key"] == nil {
		return errors.New("l'archive ne contient pas de base ELISA")
	}
	key, legacy, err := unwrapMaster(files["master.key"], "", false)
	if err != nil {
		return errors.New("clé illisible : cette sauvegarde provient d'un autre compte Windows")
	}
	if !legacy {
		if pw == "" {
			return errNeedLoginPw
		}
		if key, _, err = unwrapMaster(files["master.key"], pw, true); err != nil {
			return err
		}
	}
	if _, err := openFor(key, purpDB, files["elisa.db.enc"]); err != nil {
		return errors.New("base de la sauvegarde illisible")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if cur, err := s.buildBackupLocked(); err == nil {
		dir := filepath.Join(s.dir, "sauvegardes_chiffrees")
		_ = os.MkdirAll(dir, 0o700)
		_ = atomicWrite(filepath.Join(dir, "avant_restauration_"+time.Now().Format("20060102_150405")+".zip"), cur)
	}
	for _, n := range []string{"master.key", "elisa.db.enc", "auth.json"} {
		if b, ok := files[n]; ok {
			if err := atomicWrite(filepath.Join(s.dir, n), b); err != nil {
				return err
			}
		}
	}
	if err := os.MkdirAll(s.proofDir(), 0o700); err == nil {
		for n, b := range files {
			if strings.HasPrefix(n, "preuves_chiffrees/") {
				_ = atomicWrite(filepath.Join(s.proofDir(), strings.TrimPrefix(n, "preuves_chiffrees/")), b)
			}
		}
	}
	s.lockKeyLocked()
	s.key = key
	if err := s.loadDBLocked(); err != nil { // la restauration repart de la piste d'audit de la sauvegarde
		return err
	}
	s.writeStateLocked()
	if raw, err := os.ReadFile(filepath.Join(s.dir, "auth.json")); err == nil {
		_ = json.Unmarshal(raw, &s.auth)
		if s.auth.Iter == 0 {
			s.auth.Iter = pbkdf2Iter
		}
	}
	return nil
}

func (s *Store) buildBackupLocked() ([]byte, error) {
	// Variante sans verrou (déjà tenu) : lecture directe des fichiers.
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, f := range []string{"elisa.db.enc", "master.key", "auth.json"} {
		raw, err := os.ReadFile(filepath.Join(s.dir, f))
		if err != nil {
			continue
		}
		w, _ := zw.Create(f)
		w.Write(raw)
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
