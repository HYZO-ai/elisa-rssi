package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode"
)

const (
	pbkdf2Iter = 600000
	magicDB    = "ELSA2"
	maxProof   = 20 << 20
)

type authFile struct {
	Username   string `json:"username"`
	Salt       string `json:"salt"`
	Hash       string `json:"hash"`
	FirstLogin bool   `json:"first_login"`
	Iter       int    `json:"iter"`
}

type Store struct {
	dir string
	mu  sync.Mutex
	key []byte
	rev int64
	// Contenu JSON opaque de la base (gérée côté interface).
	data       json.RawMessage
	audit      []string // hachages de la piste d'audit déjà enregistrée
	auth       authFile
	fails      int
	lockouts   int // verrouillages successifs (délai progressif)
	failed     int // échecs depuis la dernière connexion réussie
	lockedTo   time.Time
	alert      string // alerte d'intégrité détectée à l'ouverture (affichée une fois)
	unlockedAt time.Time
}

func randomBytes(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return b
}

func randomHex(n int) string { return hex.EncodeToString(randomBytes(n)) }

func atomicWrite(path string, raw []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".elisa_*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name)
	if _, err := tmp.Write(raw); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(name, path)
}

func seal(key, plain []byte) ([]byte, error) {
	blk, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	nonce := randomBytes(gcm.NonceSize())
	out := append([]byte(magicDB), nonce...)
	return gcm.Seal(out, nonce, plain, []byte(magicDB)), nil
}

func open(key, blob []byte) ([]byte, error) {
	if len(blob) < len(magicDB)+12+16 || string(blob[:len(magicDB)]) != magicDB {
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
	ns := gcm.NonceSize()
	body := blob[len(magicDB):]
	return gcm.Open(nil, body[:ns], body[ns:], []byte(magicDB))
}

func hashPassword(pw string, salt []byte, iter int) string {
	k, _ := pbkdf2.Key(sha256.New, pw, salt, iter, 32)
	return hex.EncodeToString(k)
}

func openStore(dir string) (*Store, error) {
	s := &Store{dir: dir}
	// Clé maître : enveloppée par le mot de passe ELISA puis par Windows DPAPI (voir keyring.go).
	// Elle n'est chargée qu'à la connexion ; une ancienne clé (DPAPI seule) est migrée à ce moment-là.
	kp := filepath.Join(dir, "master.key")
	fresh := false
	if raw, err := os.ReadFile(kp); err == nil {
		if _, _, err := unwrapMaster(raw, "", false); err != nil {
			return nil, err
		}
	} else if errors.Is(err, os.ErrNotExist) {
		if _, e2 := os.Stat(filepath.Join(dir, "elisa.db.enc")); e2 == nil {
			return nil, errors.New("clé maître absente alors qu'une base existe")
		}
		if _, e3 := os.Stat(filepath.Join(dir, "auth.json")); e3 == nil {
			return nil, errors.New("clé maître absente alors qu'un compte existe")
		}
		w, err := wrapMaster(randomBytes(32), "admin") // mot de passe initial, à changer à la première connexion
		if err != nil {
			return nil, err
		}
		if err := atomicWrite(kp, w); err != nil {
			return nil, err
		}
		fresh = true
	} else {
		return nil, err
	}
	if st, err := os.Stat(filepath.Join(dir, "elisa.db.enc")); err == nil {
		s.rev = st.ModTime().UnixMilli()
	}

	// Authentification
	ap := filepath.Join(dir, "auth.json")
	if raw, err := os.ReadFile(ap); err == nil {
		if json.Unmarshal(raw, &s.auth) != nil || s.auth.Hash == "" {
			return nil, errors.New("auth.json corrompu")
		}
		if s.auth.Iter == 0 {
			s.auth.Iter = pbkdf2Iter
		}
	} else {
		if !fresh {
			return nil, errors.New("auth.json absent alors qu'une clé existe")
		}
		if err := s.setPassword("admin", true); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Store) setPassword(pw string, first bool) error {
	salt := randomBytes(24)
	s.auth = authFile{Username: "admin", Salt: hex.EncodeToString(salt), Hash: hashPassword(pw, salt, pbkdf2Iter), FirstLogin: first, Iter: pbkdf2Iter}
	raw, _ := json.Marshal(s.auth)
	return atomicWrite(filepath.Join(s.dir, "auth.json"), raw)
}

func (s *Store) checkPassword(pw string) bool {
	salt, err := hex.DecodeString(s.auth.Salt)
	if err != nil {
		return false
	}
	got := hashPassword(pw, salt, s.auth.Iter)
	return hmac.Equal([]byte(got), []byte(s.auth.Hash))
}

var errLocked = errors.New("trop de tentatives")

// login renvoie (ok, secondes avant nouvel essai, échecs depuis la dernière connexion réussie).
// Anti force brute (ASVS 2.2.1) : après 5 échecs, verrouillage de 1 min, puis 5 min, 15 min, 60 min.
func (s *Store) login(user, pw string) (bool, int, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if d := time.Until(s.lockedTo); d > 0 {
		return false, int(d.Seconds()) + 1, s.failed
	}
	userOK := subtle.ConstantTimeCompare([]byte(strings.TrimSpace(user)), []byte("admin")) == 1
	hashOK := s.checkPassword(pw)
	if !hashOK && userOK && s.key == nil {
		// auto-réparation : changement de mot de passe interrompu entre l'écriture de la clé et celle du hachage
		if f, err := os.ReadFile(s.keyPath()); err == nil {
			if _, legacy, err := unwrapMaster(f, pw, true); err == nil && !legacy {
				logf("[sécurité] hachage de connexion resynchronisé avec la clé maître")
				_ = s.setPassword(pw, s.auth.FirstLogin)
				hashOK = true
			}
		}
	}
	if hashOK && userOK {
		if err := s.unlockLocked(pw); err != nil {
			logf("[sécurité] ouverture de la base impossible : %v", err)
			return false, 0, s.failed
		}
		// hachage d'une ancienne version (moins d'itérations, sel court) : recalculé au format actuel
		if salt, _ := hex.DecodeString(s.auth.Salt); s.auth.Iter < pbkdf2Iter || len(salt) < 16 {
			_ = s.setPassword(pw, s.auth.FirstLogin)
			logf("[sécurité] hachage du mot de passe mis à niveau (%d itérations)", pbkdf2Iter)
		}
		f := s.failed
		s.fails, s.lockouts, s.failed = 0, 0, 0
		return true, 0, f
	}
	s.fails++
	s.failed++
	if s.fails >= 5 {
		steps := []time.Duration{time.Minute, 5 * time.Minute, 15 * time.Minute, time.Hour}
		d := steps[min(s.lockouts, len(steps)-1)]
		s.fails = 0
		s.lockouts++
		s.lockedTo = time.Now().Add(d)
		return false, int(d.Seconds()), s.failed
	}
	return false, 0, s.failed
}

var passwordPolicy = "12 caractères minimum, une majuscule, un chiffre et un caractère spécial, sans mot trop courant (admin, elisa, azerty, motdepasse…)."

// Mots et suites interdits (NIST SP 800-63B §5.1.1.2 : refuser les secrets connus ou prévisibles)
var weakParts = []string{"admin", "elisa", "password", "passw0rd", "motdepasse", "azerty", "qwerty", "123456", "654321", "abcdef", "soleil", "bonjour", "changeme", "welcome", "bienvenue"}

func validPassword(p string) bool {
	n := len([]rune(p))
	if n < 12 || n > 256 {
		return false
	}
	low := strings.ToLower(p)
	for _, w := range weakParts {
		if strings.Contains(low, w) {
			return false
		}
	}
	distinct := map[rune]bool{}
	for _, r := range low {
		distinct[r] = true
	}
	if len(distinct) < 6 { // « Aaaaaaaaaa1! » et autres répétitions
		return false
	}
	var up, dg, sp bool
	for _, r := range p {
		switch {
		case unicode.IsUpper(r):
			up = true
		case unicode.IsDigit(r):
			dg = true
		case !unicode.IsLetter(r) && !unicode.IsDigit(r) && !unicode.IsSpace(r):
			sp = true
		}
	}
	return up && dg && sp
}

func (s *Store) changePassword(old, nw string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.checkPassword(old) {
		return errors.New("Mot de passe actuel incorrect.")
	}
	if !validPassword(nw) {
		return errors.New("Mot de passe trop faible : " + passwordPolicy)
	}
	if nw == old {
		return errors.New("Le nouveau mot de passe doit être différent de l'ancien.")
	}
	// ordre : clé d'abord, hachage ensuite (une interruption entre les deux est réparée à la connexion)
	if err := s.rewrapLocked(nw); err != nil {
		return err
	}
	return s.setPassword(nw, false)
}

func (s *Store) getDB() (json.RawMessage, int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data, s.rev
}

var errConflict = errors.New("conflit de version")

func (s *Store) putDB(raw []byte, baseRev int64) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.key == nil {
		return s.rev, errStoreLocked
	}
	if baseRev != s.rev {
		return s.rev, errConflict
	}
	if !json.Valid(raw) {
		return s.rev, errors.New("JSON invalide")
	}
	hashes, err := checkAuditUpdate(s.audit, raw)
	if err != nil {
		return s.rev, &auditError{err}
	}
	blob, err := sealFor(s.key, purpDB, raw)
	if err != nil {
		return s.rev, err
	}
	p := filepath.Join(s.dir, "elisa.db.enc")
	if err := atomicWrite(p, blob); err != nil {
		return s.rev, err
	}
	s.data = append(json.RawMessage(nil), raw...)
	s.audit = hashes
	s.writeStateLocked()
	if st, err := os.Stat(p); err == nil {
		s.rev = st.ModTime().UnixMilli()
	} else {
		s.rev++
	}
	return s.rev, nil
}

type auditError struct{ error }

func (s *Store) loadAuditHashes() {
	s.audit = nil
	if a, err := parseAudit(s.data); err == nil {
		for _, e := range a {
			s.audit = append(s.audit, e.Hash)
		}
	}
}

// verifyAuditNow revérifie intégralement la piste d'audit stockée.
func (s *Store) verifyAuditNow() auditResult {
	s.mu.Lock()
	defer s.mu.Unlock()
	a, err := parseAudit(s.data)
	if err != nil {
		return auditResult{Reason: err.Error()}
	}
	return verifyAudit(a)
}
