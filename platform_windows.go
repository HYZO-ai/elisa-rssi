//go:build windows

package main

import (
	"errors"
	"net/http"
	"net/url"
	"os/exec"
	"strings"
	"syscall"
	"unsafe"
)

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func fatal(msg string) {
	user32 := syscall.NewLazyDLL("user32.dll")
	mb := user32.NewProc("MessageBoxW")
	t, _ := syscall.UTF16PtrFromString("ELISA")
	m, _ := syscall.UTF16PtrFromString(msg)
	mb.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x10)
	osExit(1)
}

func canPickFolder() bool { return true }

// pickFolder ouvre la boîte de dialogue Windows « Parcourir les dossiers » (via PowerShell, sans dépendance).
func pickFolder() (string, error) {
	script := `[Console]::OutputEncoding=[Text.Encoding]::UTF8;Add-Type -AssemblyName System.Windows.Forms;` +
		`$o=New-Object System.Windows.Forms.Form;$o.TopMost=$true;$o.ShowInTaskbar=$false;$o.Opacity=0;$o.StartPosition='CenterScreen';$o.Show();` +
		`$d=New-Object System.Windows.Forms.FolderBrowserDialog;$d.Description='Dossier de sauvegarde ELISA (local ou lecteur réseau)';$d.ShowNewFolderButton=$true;` +
		`if($d.ShowDialog($o) -eq 'OK'){Write-Output $d.SelectedPath};$o.Close()`
	cmd := exec.Command("powershell.exe", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", script)
	hideWindow(cmd)
	out, err := cmd.Output()
	if err != nil {
		return "", errors.New("boîte de dialogue indisponible : saisis le chemin à la main")
	}
	p := strings.TrimSpace(string(out))
	if p == "" {
		return "", errors.New("aucun dossier choisi")
	}
	return p, nil
}

// veilleProxy : variables d'environnement, sinon proxy système Windows (Options Internet, clé HKCU).
// Les scripts de configuration automatique (PAC) ne sont pas interprétés.
func veilleProxy() func(*http.Request) (*url.URL, error) {
	sys := windowsProxy()
	return func(r *http.Request) (*url.URL, error) {
		if u, err := http.ProxyFromEnvironment(r); u != nil || err != nil {
			return u, err
		}
		return sys, nil
	}
}

func windowsProxy() *url.URL {
	var k syscall.Handle
	path, _ := syscall.UTF16PtrFromString(`Software\Microsoft\Windows\CurrentVersion\Internet Settings`)
	if syscall.RegOpenKeyEx(syscall.HKEY_CURRENT_USER, path, 0, syscall.KEY_READ, &k) != nil {
		return nil
	}
	defer syscall.RegCloseKey(k)
	read := func(name string) ([]byte, uint32) {
		n, _ := syscall.UTF16PtrFromString(name)
		var typ, size uint32
		if syscall.RegQueryValueEx(k, n, nil, &typ, nil, &size) != nil || size == 0 || size > 4096 {
			return nil, 0
		}
		buf := make([]byte, size)
		if syscall.RegQueryValueEx(k, n, nil, &typ, &buf[0], &size) != nil {
			return nil, 0
		}
		return buf[:size], typ
	}
	if b, typ := read("ProxyEnable"); typ != syscall.REG_DWORD || len(b) < 4 || b[0] == 0 {
		return nil
	}
	b, typ := read("ProxyServer")
	if typ != syscall.REG_SZ || len(b) < 2 {
		return nil
	}
	u16 := make([]uint16, len(b)/2)
	for i := range u16 {
		u16[i] = uint16(b[2*i]) | uint16(b[2*i+1])<<8
	}
	srv := strings.TrimSpace(syscall.UTF16ToString(u16))
	if strings.Contains(srv, "=") { // « http=hôte:port;https=hôte:port »
		pick := ""
		for _, part := range strings.Split(srv, ";") {
			kv := strings.SplitN(strings.TrimSpace(part), "=", 2)
			if len(kv) == 2 && (kv[0] == "https" || (kv[0] == "http" && pick == "")) {
				pick = kv[1]
			}
		}
		srv = pick
	}
	if srv == "" {
		return nil
	}
	if !strings.Contains(srv, "://") {
		srv = "http://" + srv
	}
	u, err := url.Parse(srv)
	if err != nil || u.Host == "" {
		return nil
	}
	return u
}
