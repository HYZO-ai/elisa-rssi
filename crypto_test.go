package main

import (
	"bytes"
	"testing"
)

func TestSealOpen(t *testing.T) {
	key := randomBytes(32)
	blob, err := seal(key, []byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(blob, []byte("secret")) {
		t.Fatal("texte clair visible")
	}
	got, err := open(key, blob)
	if err != nil || string(got) != "secret" {
		t.Fatalf("round-trip : %q %v", got, err)
	}
	blob[len(blob)-1] ^= 1
	if _, err := open(key, blob); err == nil {
		t.Fatal("altération non détectée")
	}
	if _, err := open(randomBytes(32), blob); err == nil {
		t.Fatal("mauvaise clé acceptée")
	}
}

func TestProofRoundTrip(t *testing.T) {
	s := openUnlocked(t, t.TempDir())
	name, sum, err := s.addProof([]byte("contenu de preuve"))
	if err != nil {
		t.Fatal(err)
	}
	got, err := s.readProof(name, sum)
	if err != nil || string(got) != "contenu de preuve" {
		t.Fatalf("lecture : %q %v", got, err)
	}
	if _, err := s.readProof(name, "00"); err == nil {
		t.Fatal("empreinte erronée acceptée")
	}
	if err := s.deleteProof(name); err != nil {
		t.Fatal(err)
	}
}

func TestValidPassword(t *testing.T) {
	if validPassword("court") {
		t.Fatal("mot de passe trop faible accepté")
	}
	if !validPassword("Un-Tres-Bon_Mot2Passe!") {
		t.Fatal("mot de passe solide refusé")
	}
}
