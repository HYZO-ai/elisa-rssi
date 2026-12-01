package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

// Vecteur de test officiel PBKDF2-HMAC-SHA256 (RFC 7914 §11) : vérifie l'implémentation du hachage.
func TestPBKDF2Vector(t *testing.T) {
	got := hashPassword("passwd", []byte("salt"), 1)
	want := "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc"
	if got != want {
		t.Fatalf("PBKDF2-SHA256 : %s", got)
	}
}

func TestPasswordHashStorage(t *testing.T) {
	dir := t.TempDir()
	s := openUnlocked(t, dir)
	if err := s.changePassword("admin", "Nouveau-Mot2Passe!"); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "auth.json"))
	if bytes.Contains(raw, []byte("Nouveau-Mot2Passe!")) {
		t.Fatal("mot de passe en clair dans auth.json")
	}
	var a authFile
	json.Unmarshal(raw, &a)
	salt, _ := hex.DecodeString(a.Salt)
	if a.Iter != 600000 || len(salt) < 16 || len(a.Hash) != 64 {
		t.Fatalf("paramètres de hachage : iter=%d sel=%d hash=%d", a.Iter, len(salt), len(a.Hash))
	}
	// deux comptes avec le même mot de passe : hachages différents (sel aléatoire)
	s2 := openUnlocked(t, t.TempDir())
	s2.changePassword("admin", "Nouveau-Mot2Passe!")
	if s2.auth.Hash == s.auth.Hash {
		t.Fatal("sel non aléatoire")
	}
	// ancienne version (itérations réduites) : mise à niveau à la connexion
	s.mu.Lock()
	s.auth.Iter = 10000
	s.auth.Hash = hashPassword("Nouveau-Mot2Passe!", salt, 10000)
	s.lockKeyLocked()
	s.mu.Unlock()
	if ok, _, _ := s.login("admin", "Nouveau-Mot2Passe!"); !ok || s.auth.Iter != 600000 {
		t.Fatalf("mise à niveau du hachage : ok=%v iter=%d", ok, s.auth.Iter)
	}
}

func TestWeakPasswords(t *testing.T) {
	for _, p := range []string{"Admin-2026-Secure!", "Azerty123456!!", "MonElisa-2026!", "Aaaaaaaaaa1!", "Motdepasse-2026!", "court1A!"} {
		if validPassword(p) {
			t.Errorf("mot de passe faible accepté : %s", p)
		}
	}
	for _, p := range []string{"Nouveau-Mot2Passe!", "Tr3s-B0n-Secret#Rssi"} {
		if !validPassword(p) {
			t.Errorf("mot de passe solide refusé : %s", p)
		}
	}
}

// La clé maître dépend du mot de passe : sans lui, la base est illisible même avec la DPAPI du compte.
func TestMasterKeyBoundToPassword(t *testing.T) {
	dir := t.TempDir()
	s := openUnlocked(t, dir)
	if _, err := s.putDB([]byte(`{"clients":[{"nom":"ACME-SECRET"}],"audit":[]}`), s.rev); err != nil {
		t.Fatal(err)
	}
	s.changePassword("admin", "Nouveau-Mot2Passe!")
	db, _ := os.ReadFile(filepath.Join(dir, "elisa.db.enc"))
	if bytes.Contains(db, []byte("ACME-SECRET")) || string(db[:5]) != "ELSA3" {
		t.Fatal("base non chiffrée au format 3")
	}
	mk, _ := os.ReadFile(filepath.Join(dir, "master.key"))
	if k, _, err := unwrapMaster(mk, "admin", true); err == nil || k != nil {
		t.Fatal("clé ouverte avec l'ancien mot de passe")
	}
	k, legacy, err := unwrapMaster(mk, "Nouveau-Mot2Passe!", true)
	if err != nil || legacy || len(k) != 32 {
		t.Fatalf("clé non récupérable avec le bon mot de passe : %v", err)
	}
	// avant connexion : rien en mémoire
	s2, err := openStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if !s2.locked() || s2.data != nil {
		t.Fatal("base déchiffrée avant connexion")
	}
	if ok, _, _ := s2.login("admin", "Nouveau-Mot2Passe!"); !ok {
		t.Fatal("connexion impossible")
	}
	if raw, _ := s2.getDB(); !bytes.Contains(raw, []byte("ACME-SECRET")) {
		t.Fatal("base non rechargée après connexion")
	}
	// verrouillage : clé effacée
	s2.mu.Lock()
	kref := s2.key
	s2.lockKeyLocked()
	s2.mu.Unlock()
	if !bytes.Equal(kref, make([]byte, 32)) || !s2.locked() {
		t.Fatal("clé non effacée au verrouillage")
	}
	if _, err := s2.putDB([]byte(`{}`), s2.rev); err != errStoreLocked {
		t.Fatalf("écriture acceptée base verrouillée : %v", err)
	}
}

// Une base d'une ancienne version (clé DPAPI seule, format 2) est migrée à la première connexion.
func TestLegacyMigration(t *testing.T) {
	dir := t.TempDir()
	key := randomBytes(32)
	w, _ := protect(key)
	os.WriteFile(filepath.Join(dir, "master.key"), w, 0o600)
	db, _ := seal(key, []byte(`{"clients":[{"nom":"ANCIEN"}],"audit":[]}`))
	os.WriteFile(filepath.Join(dir, "elisa.db.enc"), db, 0o600)
	salt := randomBytes(24)
	a, _ := json.Marshal(authFile{Username: "admin", Salt: hex.EncodeToString(salt), Hash: hashPassword("Ancien-Mot2Passe!", salt, 600000), Iter: 600000})
	os.WriteFile(filepath.Join(dir, "auth.json"), a, 0o600)
	s, err := openStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if ok, _, _ := s.login("admin", "Ancien-Mot2Passe!"); !ok {
		t.Fatal("connexion sur base ancienne impossible")
	}
	if raw, _ := s.getDB(); !bytes.Contains(raw, []byte("ANCIEN")) {
		t.Fatal("ancienne base illisible")
	}
	mk, _ := os.ReadFile(filepath.Join(dir, "master.key"))
	if _, legacy, err := unwrapMaster(mk, "Ancien-Mot2Passe!", true); err != nil || legacy {
		t.Fatal("clé non migrée")
	}
	if _, err := s.putDB([]byte(`{"clients":[],"audit":[]}`), s.rev); err != nil {
		t.Fatal(err)
	}
	if db2, _ := os.ReadFile(filepath.Join(dir, "elisa.db.enc")); string(db2[:5]) != "ELSA3" {
		t.Fatal("base non réécrite au format 3")
	}
}

// Substitution de fichiers chiffrés et retour arrière.
func TestSwapAndRollbackDetection(t *testing.T) {
	dir := t.TempDir()
	s := openUnlocked(t, dir)
	name, _, _ := s.addProof([]byte(`{"clients":[],"audit":[]}`))
	// une preuve ne peut pas être présentée comme base (sous-clé et AAD différentes)
	pb, _ := os.ReadFile(filepath.Join(dir, "preuves_chiffrees", name))
	if _, err := openFor(s.key, purpDB, pb); err == nil {
		t.Fatal("preuve acceptée comme base")
	}
	// retour arrière : on garde une copie, on avance, on remet la copie
	rev, _ := s.putDB(raw(mkChain(2)), s.rev)
	old, _ := os.ReadFile(filepath.Join(dir, "elisa.db.enc"))
	if _, err := s.putDB(raw(mkChain(4)), rev); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(dir, "elisa.db.enc"), old, 0o600)
	s2, _ := openStore(dir)
	s2.login("admin", "admin")
	if a := s2.takeAlert(); a == "" {
		t.Fatal("retour arrière non détecté")
	}
	if s2.takeAlert() != "" {
		t.Fatal("alerte répétée")
	}
	// fonctionnement normal : pas d'alerte
	s3, _ := openStore(dir)
	s3.login("admin", "admin")
	if a := s3.takeAlert(); a != "" {
		t.Fatalf("fausse alerte : %s", a)
	}
}

// Changement de mot de passe interrompu entre l'écriture de la clé et celle du hachage : réparé à la connexion.
func TestInterruptedPasswordChange(t *testing.T) {
	dir := t.TempDir()
	s := openUnlocked(t, dir)
	s.mu.Lock()
	s.rewrapLocked("Nouveau-Mot2Passe!") // la clé est réécrite, le hachage non (coupure simulée)
	s.mu.Unlock()
	s2, _ := openStore(dir)
	if ok, _, _ := s2.login("admin", "Nouveau-Mot2Passe!"); !ok {
		t.Fatal("pas de réparation après interruption")
	}
	if !s2.checkPassword("Nouveau-Mot2Passe!") {
		t.Fatal("hachage non resynchronisé")
	}
}
