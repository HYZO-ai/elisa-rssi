package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Piste d'audit chaînée : chaque entrée porte le SHA-256 de la précédente.
// Le serveur refuse toute sauvegarde qui casse la chaîne ou qui modifie / tronque l'historique déjà enregistré.

const auditGenesis = "0000000000000000000000000000000000000000000000000000000000000000"

type auditEntry struct {
	N      int    `json:"n"`
	Ts     string `json:"ts"`
	User   string `json:"user"`
	Client string `json:"client"`
	Action string `json:"action"`
	Detail string `json:"detail"`
	Prev   string `json:"prev"`
	Hash   string `json:"hash"`
}

func (e auditEntry) compute() string {
	s := strings.Join([]string{e.Prev, strconv.Itoa(e.N), e.Ts, e.User, e.Client, e.Action, e.Detail}, "|")
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

// auditResult : résultat d'une vérification complète de la chaîne.
type auditResult struct {
	OK       bool   `json:"ok"`
	Count    int    `json:"count"`
	Head     string `json:"head"`
	BrokenAt int    `json:"brokenAt,omitempty"`
	Reason   string `json:"reason,omitempty"`
}

func verifyAudit(a []auditEntry) auditResult {
	prev := auditGenesis
	for i, e := range a {
		switch {
		case e.N != i+1:
			return auditResult{Count: len(a), BrokenAt: i + 1, Reason: "numérotation rompue (entrée supprimée, insérée ou déplacée)"}
		case e.Prev != prev:
			return auditResult{Count: len(a), BrokenAt: i + 1, Reason: "lien avec l'entrée précédente rompu"}
		case e.compute() != e.Hash:
			return auditResult{Count: len(a), BrokenAt: i + 1, Reason: "contenu modifié (empreinte incohérente)"}
		}
		prev = e.Hash
	}
	return auditResult{OK: true, Count: len(a), Head: prev}
}

func parseAudit(raw []byte) ([]auditEntry, error) {
	var d struct {
		Audit []auditEntry `json:"audit"`
	}
	if len(raw) == 0 || string(raw) == "null" {
		return nil, nil
	}
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil, err
	}
	return d.Audit, nil
}

// checkAuditUpdate valide une nouvelle base par rapport à la précédente (hachages déjà enregistrés).
func checkAuditUpdate(oldHashes []string, newRaw []byte) ([]string, error) {
	na, err := parseAudit(newRaw)
	if err != nil {
		return nil, err
	}
	if len(na) < len(oldHashes) {
		return nil, errors.New("journal d'audit tronqué : suppression d'entrées refusée")
	}
	if r := verifyAudit(na); !r.OK {
		return nil, fmt.Errorf("journal d'audit altéré à l'entrée %d : %s", r.BrokenAt, r.Reason)
	}
	for i, h := range oldHashes {
		if na[i].Hash != h {
			return nil, fmt.Errorf("journal d'audit modifié : l'entrée %d a été changée", i+1)
		}
	}
	out := make([]string, len(na))
	for i, e := range na {
		out[i] = e.Hash
	}
	return out, nil
}
