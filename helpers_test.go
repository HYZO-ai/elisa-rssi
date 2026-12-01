package main

import "testing"

// openUnlocked : magasin neuf, connecté avec le mot de passe initial (clé maître chargée).
func openUnlocked(t testing.TB, dir string) *Store {
	t.Helper()
	s, err := openStore(dir)
	if err != nil {
		t.Fatal(err)
	}
	if ok, _, _ := s.login("admin", "admin"); !ok {
		t.Fatal("connexion initiale impossible")
	}
	return s
}
