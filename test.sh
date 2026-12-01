#!/usr/bin/env bash
# Lance tous les tests : Go (serveur, chiffrement, piste d'audit) puis Node (correspondance croisée, chaîne de hachage).
set -euo pipefail
cd "$(dirname "$0")"
go vet ./...
go test ./...
node --test tests/*.test.mjs
