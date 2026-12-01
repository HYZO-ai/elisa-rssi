package main

import (
	"archive/zip"
	"bytes"
	"crypto/pbkdf2"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"io"
)

// Archive portable : même contenu que la sauvegarde complète, mais la clé maître est fournie en clair À L'INTÉRIEUR
// d'une enveloppe AES-256-GCM dérivée d'un mot de passe (PBKDF2-SHA256, 600 000 itérations). Elle se restaure sur
// n'importe quel PC Windows : la clé est ré-enveloppée avec la DPAPI du compte local lors de l'import.
//
// Format : "ELBK1" | sel (16) | itérations (4, big-endian) | seal(clé, ZIP interne)

const magicPortable = "ELBK1"

func isPortable(raw []byte) bool {
	return len(raw) > len(magicPortable)+20 && string(raw[:len(magicPortable)]) == magicPortable
}

func portableKey(pw string, salt []byte, iter int) ([]byte, error) {
	return pbkdf2.Key(sha256.New, pw, salt, iter, 32)
}

func (s *Store) buildPortable(full bool, pw string) ([]byte, error) {
	if !validPassword(pw) {
		return nil, errWeakArchivePw
	}
	plain, err := s.buildBackup(full)
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(plain), int64(len(plain)))
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	rawKey := append([]byte(nil), s.key...)
	s.mu.Unlock()
	if len(rawKey) != 32 {
		return nil, errStoreLocked
	}
	var inner bytes.Buffer
	zw := zip.NewWriter(&inner)
	for _, f := range zr.File {
		if f.Name == "master.key" { // enveloppe DPAPI : inutilisable ailleurs, remplacée par la clé brute
			continue
		}
		if err := zw.Copy(f); err != nil {
			return nil, err
		}
	}
	w, err := zw.Create("master.raw")
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(rawKey); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	salt := randomBytes(16)
	key, err := portableKey(pw, salt, pbkdf2Iter)
	if err != nil {
		return nil, err
	}
	blob, err := seal(key, inner.Bytes())
	if err != nil {
		return nil, err
	}
	hdr := make([]byte, 0, len(magicPortable)+20)
	hdr = append(hdr, magicPortable...)
	hdr = append(hdr, salt...)
	hdr = binary.BigEndian.AppendUint32(hdr, uint32(pbkdf2Iter))
	return append(hdr, blob...), nil
}

// portableToLocal déchiffre une archive portable et la convertit en archive « locale » (clé maître liée à ce compte Windows).
func portableToLocal(raw []byte, pw string) ([]byte, error) {
	if !isPortable(raw) {
		return nil, errors.New("archive portable invalide")
	}
	salt := raw[len(magicPortable) : len(magicPortable)+16]
	iter := int(binary.BigEndian.Uint32(raw[len(magicPortable)+16 : len(magicPortable)+20]))
	if iter < 100000 || iter > 5000000 {
		return nil, errors.New("archive portable invalide")
	}
	key, err := portableKey(pw, salt, iter)
	if err != nil {
		return nil, err
	}
	inner, err := open(key, raw[len(magicPortable)+20:])
	if err != nil {
		return nil, errors.New("mot de passe incorrect ou archive altérée")
	}
	zr, err := zip.NewReader(bytes.NewReader(inner), int64(len(inner)))
	if err != nil {
		return nil, errors.New("archive invalide")
	}
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	var rawKey []byte
	for _, f := range zr.File {
		if f.Name == "master.raw" {
			rc, err := f.Open()
			if err != nil {
				return nil, err
			}
			rawKey, err = io.ReadAll(io.LimitReader(rc, 1024))
			rc.Close()
			if err != nil {
				return nil, err
			}
			continue
		}
		if err := zw.Copy(f); err != nil {
			return nil, err
		}
	}
	if len(rawKey) != 32 {
		return nil, errors.New("l'archive ne contient pas de clé valide")
	}
	wrapped, err := protectKey(rawKey)
	if err != nil {
		return nil, err
	}
	w, err := zw.Create("master.key")
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(wrapped); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// restoreArchive restaure une archive locale (.zip) ou portable (.elbk, mot de passe requis).
func (s *Store) restoreArchive(raw []byte, pw string) error {
	if isPortable(raw) {
		if pw == "" {
			return errNeedPassword
		}
		local, err := portableToLocal(raw, pw)
		if err != nil {
			return err
		}
		return s.restore(local, "")
	}
	return s.restore(raw, pw)
}

var errNeedPassword = errors.New("cette archive est protégée par mot de passe : saisis-le pour l'importer")

var errWeakArchivePw = errors.New("mot de passe d'archive trop faible : 12 caractères minimum, une majuscule, un chiffre, un caractère spécial")
