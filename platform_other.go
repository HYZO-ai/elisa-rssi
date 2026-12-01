//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
)

func hideWindow(cmd *exec.Cmd) {}

func fatal(msg string) {
	fmt.Fprintln(os.Stderr, msg)
	osExit(1)
}

func canPickFolder() bool { return false }

func pickFolder() (string, error) {
	return "", errors.New("sélecteur de dossier disponible uniquement sous Windows")
}
