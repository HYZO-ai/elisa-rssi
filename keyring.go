package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// Protection de la base (format 3)
//
//  1. Clé maître (256 bits, aléatoire) enveloppée DEUX fois :
//     AES-256-GCM avec une clé dérivée du mot de passe ELISA (PBKDF2-SHA256, 600 000 itérations, sel propre,
//     distinct de celui du hachage de connexion), puis Windows DPAPI (compte Windows + entropie applicative).
//     Sans le mot de passe, les fichiers sont illisibles, même pour un programme lancé sous la même session Windows.
//  2. Séparation des clés : une sous-clé par usage (base, preuves, état), dérivée par HKDF-SHA256.
//  3. Données associées (AAD) liées à l'usage : un fichier chiffré ne peut pas être substitué à un autre.
//  4. Clé effacée de la mémoire quand plus aucune session n'est ouverte (verrouillage).
//  5. Fichier d'état chiffré (anti-retour arrière) : détecte une base remplacée par une version plus ancienne.
//
// Les fichiers des versions précédentes (clé DPAPI seule, format ELSA2) restent lisibles et sont migrés
// automatiquement à la première connexion.

const (
	magicV3  = "ELSA3"
	magicMK  = "EMK1"
	mkAAD    = "ELISA|cle-maitre|v1"
	stateFn  = "etat.enc"
	purpDB   = "base"
	purpPrf  = "preuve"
	purpStat = "etat"
)

var (
	errStoreLocked = errors.New("ELISA est verrouillé : reconnecte-toi")
	errNeedLoginPw = errors.New("cette sauvegarde est protégée par le mot de passe ELISA en vigueur au moment de la sauvegarde : saisis-le pour l'importer")
	errBadLoginPw  = errors.New("mot de passe incorrect pour cette sauvegarde")
)

func gcmSeal(key []byte, aad string, plain []byte, magic string) ([]byte, error) {
	blk, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	nonce := randomBytes(gcm.NonceSize())
	out := append([]byte(magic), nonce...)
	return gcm.Seal(out, nonce, plain, []byte(aad)), nil
}

func gcmOpen(key []byte, aad string, blob []byte, magic string) ([]byte, error) {
	if len(blob) < len(magic)+12+16 || string(blob[:len(magic)]) != magic {
		return nil, errors.New("format de fichier chiffré inconnu")
	}
	blk, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	body := blob[len(magic):]
	ns := gcm.NonceSize()
	return gcm.Open(nil, body[:ns], body[ns:], []byte(aad))
}

func subKey(master []byte, purpose string) []byte {
	k, err := hkdf.Key(sha256.New, master, []byte("ELISA-v3"), "ELISA|"+purpose, 32)
	if err != nil {
		panic(err)
	}
	return k
}

// sealFor chiffre pour un usage donné (format 3).
func sealFor(master []byte, purpose string, plain []byte) ([]byte, error) {
	if master == nil {
		return nil, errStoreLocked
	}
	return gcmSeal(subKey(master, purpose), "ELSA3|"+purpose, plain, magicV3)
}

// openFor déchiffre un fichier du format 3, ou de l'ancien format 2 (base et preuves uniquement).
func openFor(master []byte, purpose string, blob []byte) ([]byte, error) {
	if master == nil {
		return nil, errStoreLocked
	}
	if len(blob) >= len(magicV3) && string(blob[:len(magicV3)]) == magicV3 {
		return gcmOpen(subKey(master, purpose), "ELSA3|"+purpose, blob, magicV3)
	}
	if purpose == purpDB || purpose == purpPrf {
		return open(master, blob)
	}
	return nil, errors.New("format de fichier chiffré inconnu")
}

// wrapMaster : clé maître -> enveloppe mot de passe -> enveloppe DPAPI (contenu du fichier master.key).
func wrapMaster(raw []byte, pw string) ([]byte, error) {
	salt := randomBytes(16)
	kek, err := portableKey(pw, salt, pbkdf2Iter)
	if err != nil {
		return nil, err
	}
	ct, err := gcmSeal(kek, mkAAD, raw, magicMK)
	if err != nil {
		return nil, err
	}
	b := append([]byte(magicMK), salt...)
	b = binary.BigEndian.AppendUint32(b, uint32(pbkdf2Iter))
	return protectKey(append(b, ct...))
}

// unwrapMaster lit le contenu de master.key. legacy = ancienne clé protégée par DPAPI seule (pas de mot de passe).
func unwrapMaster(file []byte, pw string, needPw bool) (key []byte, legacy bool, err error) {
	dp, err := unprotectKey(file)
	if err != nil {
		return nil, false, fmt.Errorf("clé maître illisible (dossier ELISA copié depuis une installation liée à un autre compte Windows, ou fichier endommagé) : %w", err)
	}
	if len(dp) == 32 {
		return dp, true, nil
	}
	if len(dp) < len(magicMK)+20 || string(dp[:len(magicMK)]) != magicMK {
		return nil, false, errors.New("clé maître : format inconnu")
	}
	if !needPw {
		return nil, false, nil
	}
	salt := dp[len(magicMK) : len(magicMK)+16]
	iter := int(binary.BigEndian.Uint32(dp[len(magicMK)+16 : len(magicMK)+20]))
	if iter < 100000 || iter > 5000000 {
		return nil, false, errors.New("clé maître : paramètres invalides")
	}
	kek, err := portableKey(pw, salt, iter)
	if err != nil {
		return nil, false, err
	}
	raw, err := gcmOpen(kek, mkAAD, dp[len(magicMK)+20:], magicMK)
	if err != nil || len(raw) != 32 {
		return nil, false, errBadLoginPw
	}
	return raw, false, nil
}

func (s *Store) keyPath() string { return filepath.Join(s.dir, "master.key") }

// unlockLocked charge la clé maître avec le mot de passe (appelé sous s.mu après authentification),
// migre une ancienne clé, ouvre la base et vérifie l'état anti-retour arrière.
func (s *Store) unlockLocked(pw string) error {
	if s.key != nil {
		return nil
	}
	file, err := os.ReadFile(s.keyPath())
	if err != nil {
		return err
	}
	key, legacy, err := unwrapMaster(file, pw, true)
	if err != nil {
		return err
	}
	if legacy { // migration : la clé est désormais liée au mot de passe
		w, err := wrapMaster(key, pw)
		if err != nil {
			return err
		}
		if err := atomicWrite(s.keyPath(), w); err != nil {
			return err
		}
		logf("[sécurité] clé maître migrée : désormais protégée par le mot de passe ELISA et par DPAPI")
	}
	s.key = key
	s.unlockedAt = time.Now()
	if err := s.loadDBLocked(); err != nil {
		s.lockKeyLocked()
		return err
	}
	s.checkStateLocked()
	return nil
}

func (s *Store) loadDBLocked() error {
	s.data = nil
	p := filepath.Join(s.dir, "elisa.db.enc")
	blob, err := os.ReadFile(p)
	if err == nil {
		plain, err := openFor(s.key, purpDB, blob)
		if err != nil {
			return fmt.Errorf("base illisible : %w", err)
		}
		s.data = plain
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if st, err := os.Stat(p); err == nil {
		s.rev = st.ModTime().UnixMilli()
	}
	s.loadAuditHashes()
	return nil
}

// lockKeyLocked efface la clé et les données déchiffrées de la mémoire.
func (s *Store) lockKeyLocked() {
	for i := range s.key {
		s.key[i] = 0
	}
	s.key, s.data, s.audit = nil, nil, nil
}

func (s *Store) locked() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.key == nil
}

// rewrapLocked ré-enveloppe la clé maître avec un nouveau mot de passe (changement de mot de passe).
func (s *Store) rewrapLocked(pw string) error {
	if s.key == nil {
		return errStoreLocked
	}
	w, err := wrapMaster(s.key, pw)
	if err != nil {
		return err
	}
	return atomicWrite(s.keyPath(), w)
}

// ---------- anti-retour arrière ----------

type dbState struct {
	N    int    `json:"n"`
	Head string `json:"head"`
	At   string `json:"at"`
}

func (s *Store) writeStateLocked() {
	if s.key == nil {
		return
	}
	st := dbState{N: len(s.audit), At: time.Now().Format(time.RFC3339)}
	if st.N > 0 {
		st.Head = s.audit[st.N-1]
	}
	raw, _ := json.Marshal(st)
	if blob, err := sealFor(s.key, purpStat, raw); err == nil {
		_ = atomicWrite(filepath.Join(s.dir, stateFn), blob)
	}
}

// checkStateLocked compare la base ouverte au dernier état enregistré par ELISA.
func (s *Store) checkStateLocked() {
	blob, err := os.ReadFile(filepath.Join(s.dir, stateFn))
	if errors.Is(err, os.ErrNotExist) {
		s.writeStateLocked()
		return
	}
	var st dbState
	raw, err := openFor(s.key, purpStat, blob)
	if err != nil || json.Unmarshal(raw, &st) != nil {
		s.alert = "Le fichier d'intégrité de la base est illisible ou a été modifié hors d'ELISA."
	} else if st.N > len(s.audit) || (st.N > 0 && s.audit[st.N-1] != st.Head) {
		s.alert = fmt.Sprintf("La base a été remplacée par une version plus ancienne ou modifiée hors d'ELISA : le journal comptait %d entrée(s) au dernier enregistrement, il en contient %d.", st.N, len(s.audit))
	}
	if s.alert != "" {
		logf("[sécurité] ALERTE intégrité : %s", s.alert)
	}
	s.writeStateLocked()
}

// takeAlert renvoie (une seule fois) l'alerte d'intégrité détectée à l'ouverture.
func (s *Store) takeAlert() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	a := s.alert
	s.alert = ""
	return a
}

// reset efface toutes les données (base, preuves, clé, compte, état, sauvegardes locales, réglages)
// et recrée une installation vierge (identifiant admin / mot de passe admin à changer).
func (s *Store) reset() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lockKeyLocked()
	for _, f := range []string{"elisa.db.enc", stateFn, "auth.json", "master.key", "settings.json", "sauvegarde_auto.json"} {
		if err := os.Remove(filepath.Join(s.dir, f)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	for _, d := range []string{"preuves_chiffrees", "sauvegardes_chiffrees"} {
		if err := os.RemoveAll(filepath.Join(s.dir, d)); err != nil {
			return err
		}
	}
	w, err := wrapMaster(randomBytes(32), "admin")
	if err != nil {
		return err
	}
	if err := atomicWrite(s.keyPath(), w); err != nil {
		return err
	}
	s.data, s.audit, s.alert = nil, nil, ""
	s.rev = time.Now().UnixMilli()
	s.fails, s.lockouts, s.failed = 0, 0, 0
	return s.setPassword("admin", true)
}
