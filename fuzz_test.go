package main

import (
	"testing"
)

// Fuzzing (go test -fuzz) : aucune entrée ne doit provoquer de panique ni être acceptée à tort.

func FuzzCheckAuditUpdate(f *testing.F) {
	f.Add([]byte(`{"audit":[]}`))
	f.Add(raw(mkChain(3)))
	f.Add([]byte(`{"audit":[{"n":1,"prev":"x"}]}`))
	old := []string{mkChain(2)[0].Hash, mkChain(2)[1].Hash}
	f.Fuzz(func(t *testing.T, b []byte) {
		h, err := checkAuditUpdate(old, b)
		if err == nil && (len(h) < 2 || h[0] != old[0] || h[1] != old[1]) {
			t.Fatalf("historique réécrit accepté")
		}
	})
}

func FuzzPortableToLocal(f *testing.F) {
	f.Add([]byte("ELBK1"), "x")
	f.Add(append([]byte("ELBK1"), make([]byte, 60)...), "Mot-De-Passe-Archive_2026")
	f.Fuzz(func(t *testing.T, b []byte, pw string) {
		if len(b) > 1<<16 {
			return
		}
		if _, err := portableToLocal(b, pw); err == nil {
			t.Fatalf("archive aléatoire acceptée")
		}
	})
}

func FuzzRestore(f *testing.F) {
	st, err := openStore(f.TempDir())
	if err != nil {
		f.Fatal(err)
	}
	f.Add([]byte("PK\x03\x04"))
	f.Fuzz(func(t *testing.T, b []byte) {
		if len(b) > 1<<16 {
			return
		}
		_ = st.restoreArchive(b, "")
	})
}
