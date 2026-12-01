package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func mkChain(n int) []auditEntry {
	var a []auditEntry
	prev := auditGenesis
	for i := 1; i <= n; i++ {
		e := auditEntry{N: i, Ts: "2026-01-01T00:00:00Z", User: "admin", Client: "1", Action: "x", Detail: "d" + strings.Repeat("a", i), Prev: prev}
		e.Hash = e.compute()
		a = append(a, e)
		prev = e.Hash
	}
	return a
}

func raw(a []auditEntry) []byte { b, _ := json.Marshal(map[string]any{"audit": a}); return b }

func TestVerifyAudit(t *testing.T) {
	if r := verifyAudit(mkChain(5)); !r.OK || r.Count != 5 {
		t.Fatalf("chaîne saine rejetée : %+v", r)
	}
	a := mkChain(5)
	a[2].Detail = "falsifié"
	if r := verifyAudit(a); r.OK || r.BrokenAt != 3 {
		t.Fatalf("modification non détectée : %+v", r)
	}
	b := mkChain(5)
	b = append(b[:1], b[2:]...)
	if r := verifyAudit(b); r.OK {
		t.Fatal("suppression non détectée")
	}
}

func TestCheckAuditUpdate(t *testing.T) {
	a := mkChain(4)
	old := []string{a[0].Hash, a[1].Hash}
	if _, err := checkAuditUpdate(old, raw(a)); err != nil {
		t.Fatalf("ajout légitime refusé : %v", err)
	}
	if _, err := checkAuditUpdate(old, raw(a[:1])); err == nil {
		t.Fatal("troncature acceptée")
	}
	// réécriture cohérente de l'historique (chaîne valide mais autre contenu)
	c := mkChain(4)
	c[0].Detail = "autre"
	c[0].Hash = c[0].compute()
	for i := 1; i < len(c); i++ {
		c[i].Prev = c[i-1].Hash
		c[i].Hash = c[i].compute()
	}
	if _, err := checkAuditUpdate(old, raw(c)); err == nil {
		t.Fatal("réécriture cohérente de l'historique acceptée")
	}
	if _, err := checkAuditUpdate(nil, []byte(`{"clients":[]}`)); err != nil {
		t.Fatalf("base sans journal refusée : %v", err)
	}
}

func TestStorePutDBAudit(t *testing.T) {
	dir := t.TempDir()
	s := openUnlocked(t, dir)
	a := mkChain(2)
	rev, err := s.putDB(raw(a), s.rev)
	if err != nil {
		t.Fatal(err)
	}
	// falsification : même longueur, contenu changé
	a[0].Detail = "x"
	a[0].Hash = a[0].compute()
	if _, err := s.putDB(raw(a), rev); err == nil {
		t.Fatal("réécriture acceptée par le serveur")
	} else if _, ok := err.(*auditError); !ok {
		t.Fatalf("mauvais type d'erreur : %T", err)
	}
	// ajout légitime
	b := mkChain(3)
	if _, err := s.putDB(raw(b), rev); err != nil {
		t.Fatalf("ajout légitime refusé : %v", err)
	}
	if r := s.verifyAuditNow(); !r.OK || r.Count != 3 {
		t.Fatalf("vérification serveur : %+v", r)
	}
	// conflit de version
	if _, err := s.putDB(raw(b), 1); err != errConflict {
		t.Fatalf("conflit non signalé : %v", err)
	}
	// persistance : réouverture
	s2 := openUnlocked(t, dir)
	if r := s2.verifyAuditNow(); !r.OK || r.Count != 3 {
		t.Fatalf("après réouverture : %+v", r)
	}
}
