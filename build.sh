#!/usr/bin/env bash
# Compile ELISA.exe (Windows 64 bits) — nécessite Go 1.24+, aucune autre dépendance.
set -euo pipefail
cd "$(dirname "$0")"
# Chaîne de compilation : Go 1.24.12+ recommandé (correctifs de sécurité de la bibliothèque standard)
gv=$(go env GOVERSION | sed 's/^go//')
if [ "$(printf '%s\n' 1.24.12 "$gv" | sort -V | head -1)" != "1.24.12" ]; then echo "ATTENTION : Go $gv < 1.24.12, recompiler avec une version à jour pour les correctifs de sécurité."; fi
python3 tools/mksyso.py assets/elisa_icon.ico "$(cat VERSION.txt)" > rsrc_windows_amd64.syso
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H windowsgui -s -w" -o ELISA.exe .
echo "ELISA.exe prêt"
