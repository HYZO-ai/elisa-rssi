package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

func candidateBrowsers() []string {
	if p := os.Getenv("ELISA_BROWSER"); p != "" {
		return []string{p}
	}
	var out []string
	if runtime.GOOS == "windows" {
		roots := []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")}
		for _, r := range roots {
			if r == "" {
				continue
			}
			out = append(out,
				filepath.Join(r, `Microsoft\Edge\Application\msedge.exe`),
				filepath.Join(r, `Google\Chrome\Application\chrome.exe`),
				filepath.Join(r, `BraveSoftware\Brave-Browser\Application\brave.exe`),
				filepath.Join(r, `Chromium\Application\chrome.exe`),
			)
		}
	} else {
		out = []string{"/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"}
	}
	return out
}

func findBrowser() string {
	for _, p := range candidateBrowsers() {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	for _, n := range []string{"msedge", "chrome", "chromium", "google-chrome"} {
		if p, err := exec.LookPath(n); err == nil {
			return p
		}
	}
	return ""
}

// openAppWindow ouvre l'interface dans une fenêtre d'application (sans barre d'adresse).
func openAppWindow(dir, url string) *exec.Cmd {
	b := findBrowser()
	if b == "" {
		openDefault(url)
		return nil
	}
	profile := filepath.Join(dir, "fenetre")
	_ = os.MkdirAll(profile, 0o700)
	args := []string{
		"--app=" + url,
		"--user-data-dir=" + profile,
		"--window-size=1440,900",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-sync",
		"--disable-features=Translate,msEdgeShoppingUI,msEdgeRewards,EdgeCollections",
		"--disable-extensions",
		"--lang=fr",
	}
	cmd := exec.Command(b, args...)
	if err := cmd.Start(); err != nil {
		logf("lancement navigateur : %v", err)
		openDefault(url)
		return nil
	}
	return cmd
}

func openDefault(url string) {
	switch runtime.GOOS {
	case "windows":
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	case "darwin":
		_ = exec.Command("open", url).Start()
	default:
		_ = exec.Command("xdg-open", url).Start()
	}
}

// renderPDF imprime un document HTML en PDF via le moteur Chromium (Edge/Chrome) en mode headless.
func renderPDF(dir string, html []byte) ([]byte, error) {
	b := findBrowser()
	if b == "" {
		return nil, errors.New("aucun navigateur Edge/Chrome trouvé pour générer le PDF")
	}
	tmp, err := os.MkdirTemp("", "elisa_pdf_")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)
	src := filepath.Join(tmp, "rapport.html")
	out := filepath.Join(tmp, "rapport.pdf")
	if err := os.WriteFile(src, pdfIsolate(html), 0o600); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	args := []string{
		"--headless", "--disable-gpu", // scripts bloqués par la CSP injectée (script-src none)
		"--disable-extensions", "--disable-sync", "--no-first-run", "--disable-background-networking",
		"--proxy-server=127.0.0.1:9", "--proxy-bypass-list=<-loopback>", // aucun accès réseau sortant
		"--user-data-dir=" + filepath.Join(tmp, "profil"),
		"--no-pdf-header-footer", "--print-to-pdf-no-header",
		"--run-all-compositor-stages-before-draw",
		"--virtual-time-budget=4000",
		"--print-to-pdf=" + out,
		fileURL(src),
	}
	if runtime.GOOS != "windows" {
		args = append([]string{"--no-sandbox"}, args...) // conteneurs Linux de développement uniquement ; Windows garde le bac à sable
	}
	cmd := exec.CommandContext(ctx, b, args...)
	hideWindow(cmd)
	if outb, err := cmd.CombinedOutput(); err != nil {
		if _, e2 := os.Stat(out); e2 != nil {
			return nil, errors.New("génération PDF impossible : " + err.Error() + " " + string(outb))
		}
	}
	return os.ReadFile(out)
}

func fileURL(p string) string {
	p = filepath.ToSlash(p)
	if runtime.GOOS == "windows" {
		return "file:///" + p
	}
	return "file://" + p
}

// pdfCSP : le document à imprimer ne peut charger que ses propres images intégrées (data:) et styles en ligne.
// Empêche l'inclusion de fichiers locaux (file://) et toute fuite réseau pendant le rendu (CWE-73, CWE-918).
const pdfCSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">`

// pdfIsolate insère la politique en tête de <head> (avant tout contenu chargeable).
func pdfIsolate(html []byte) []byte {
	low := bytes.ToLower(html)
	if i := bytes.Index(low, []byte("<head")); i >= 0 {
		if j := bytes.IndexByte(html[i:], '>'); j >= 0 {
			k := i + j + 1
			return append(append(append([]byte{}, html[:k]...), pdfCSP...), html[k:]...)
		}
	}
	return append([]byte("<!doctype html><html><head><meta charset=\"utf-8\">"+pdfCSP+"</head><body>"), append(html, []byte("</body></html>")...)...)
}
