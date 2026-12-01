package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"regexp"
)

// ---------- preuves chiffrées ----------

var proofName = regexp.MustCompile(`^[a-f0-9]{32}\.elp$`)

func (s *Store) proofDir() string { return filepath.Join(s.dir, "preuves_chiffrees") }

func (s *Store) addProof(raw []byte) (string, string, error) {
	if len(raw) > maxProof {
		return "", "", errors.New("taille supérieure à 20 Mo")
	}
	s.mu.Lock()
	key := s.key
	s.mu.Unlock()
	blob, err := sealFor(key, purpPrf, raw)
	if err != nil {
		return "", "", err
	}
	if err := os.MkdirAll(s.proofDir(), 0o700); err != nil {
		return "", "", err
	}
	name := randomHex(16) + ".elp"
	if err := atomicWrite(filepath.Join(s.proofDir(), name), blob); err != nil {
		return "", "", err
	}
	sum := sha256.Sum256(raw)
	return name, hex.EncodeToString(sum[:]), nil
}

func (s *Store) readProof(name, wantSHA string) ([]byte, error) {
	if !proofName.MatchString(name) {
		return nil, errors.New("nom de preuve invalide")
	}
	blob, err := os.ReadFile(filepath.Join(s.proofDir(), name))
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	key := s.key
	s.mu.Unlock()
	raw, err := openFor(key, purpPrf, blob)
	if err != nil {
		return nil, err
	}
	if wantSHA != "" {
		sum := sha256.Sum256(raw)
		if hex.EncodeToString(sum[:]) != wantSHA {
			return nil, errors.New("empreinte SHA-256 non conforme")
		}
	}
	return raw, nil
}

func (s *Store) deleteProof(name string) error {
	if !proofName.MatchString(name) {
		return errors.New("nom de preuve invalide")
	}
	err := os.Remove(filepath.Join(s.proofDir(), name))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
