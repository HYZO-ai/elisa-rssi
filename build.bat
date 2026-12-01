@echo off
rem Compile ELISA.exe sous Windows (Go 1.24.12+ recommandé, Python 3 requis)
set /p VER=<VERSION.txt
go version
echo Utiliser Go 1.24.12 ou plus récent (correctifs de sécurité net/http et archive/zip de la bibliothèque standard).
python tools\mksyso.py assets\elisa_icon.ico %VER% > rsrc_windows_amd64.syso
set GOOS=windows
set GOARCH=amd64
set CGO_ENABLED=0
go build -trimpath -ldflags "-H windowsgui -s -w" -o ELISA.exe .
echo ELISA.exe %VER% pret
