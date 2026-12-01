package main

import (
	"bytes"
	"testing"
	"time"
)

func TestPortableRoundTrip(t *testing.T) {
	a := openUnlocked(t, t.TempDir())
	if _, err := a.putDB([]byte(`{"clients":[{"id":1,"nom":"ACME"}],"audit":[]}`), a.rev); err != nil {
		t.Fatal(err)
	}
	name, sum, err := a.addProof([]byte("preuve confidentielle"))
	if err != nil {
		t.Fatal(err)
	}
	const pw = "Mot-De-Passe-Archive_2026"
	blob, err := a.buildPortable(true, pw)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(blob, []byte("ACME")) || bytes.Contains(blob, a.key) {
		t.Fatal("contenu ou clé en clair dans l'archive")
	}
	// autre PC : nouveau store avec une autre clé maître
	b := openUnlocked(t, t.TempDir())
	if bytes.Equal(a.key, b.key) {
		t.Fatal("clés identiques")
	}
	if err := b.restoreArchive(blob, ""); err != errNeedPassword {
		t.Fatalf("mot de passe requis non signalé : %v", err)
	}
	if err := b.restoreArchive(blob, "Mauvais-Mot2Passe!"); err == nil {
		t.Fatal("mauvais mot de passe accepté")
	}
	tam := append([]byte(nil), blob...)
	tam[len(tam)-5] ^= 1
	if err := b.restoreArchive(tam, pw); err == nil {
		t.Fatal("archive altérée acceptée")
	}
	if err := b.restoreArchive(blob, pw); err != nil {
		t.Fatalf("restauration : %v", err)
	}
	raw, _ := b.getDB()
	if !bytes.Contains(raw, []byte("ACME")) {
		t.Fatalf("base non restaurée : %s", raw)
	}
	got, err := b.readProof(name, sum)
	if err != nil || string(got) != "preuve confidentielle" {
		t.Fatalf("preuve : %q %v", got, err)
	}
	if !bytes.Equal(a.key, b.key) {
		t.Fatal("clé maître non restaurée")
	}
	// une archive locale reste restaurable sans mot de passe
	loc, _ := a.buildBackup(true)
	if err := b.restoreArchive(loc, ""); err != errNeedLoginPw {
		t.Fatalf("archive locale sans mot de passe : %v", err)
	}
	if err := b.restoreArchive(loc, "Mauvais-Mot2Passe!"); err != errBadLoginPw {
		t.Fatalf("archive locale, mauvais mot de passe : %v", err)
	}
	if err := b.restoreArchive(loc, "admin"); err != nil {
		t.Fatalf("archive locale : %v", err)
	}
	// mot de passe faible refusé à la création
	if _, err := a.buildPortable(true, "faible"); err == nil {
		t.Fatal("mot de passe faible accepté")
	}
}

func TestAutoPortable(t *testing.T) {
	a := tApp(t)
	dest := t.TempDir()
	now := time.Now()
	c := autoCfg{Enabled: true, Folder: dest, Start: now.Add(time.Hour).Format(startFmt), Every: 1, Unit: "days", Keep: 3, Full: true, Portable: true}
	if err := a.autoSet(c, now); err == nil {
		t.Fatal("portable sans mot de passe accepté")
	}
	c.Password = "faible"
	if err := a.autoSet(c, now); err == nil {
		t.Fatal("mot de passe faible accepté")
	}
	c.Password = "Mot-De-Passe-Archive_2026"
	if err := a.autoSet(c, now); err != nil {
		t.Fatal(err)
	}
	if v := a.autoView()["cfg"].(autoCfg); v.PwEnc != "" || v.Password != "" || !v.Portable {
		t.Fatalf("fuite du mot de passe dans la vue : %+v", v)
	}
	if err := a.autoRun(now); err != nil {
		t.Fatal(err)
	}
	// reconfigurer sans ressaisir le mot de passe conserve l'ancien
	c.Password = ""
	if err := a.autoSet(c, now); err != nil {
		t.Fatalf("conservation du mot de passe : %v", err)
	}
	if err := a.autoRun(now.Add(2 * time.Minute)); err != nil {
		t.Fatal(err)
	}
}
