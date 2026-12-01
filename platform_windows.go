//go:build windows

package main

import (
	"errors"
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
