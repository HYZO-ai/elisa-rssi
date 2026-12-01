//go:build !windows

package main

// Développement hors Windows uniquement : pas de DPAPI, la clé est stockée telle quelle.
// L'application livrée est compilée pour Windows et utilise toujours DPAPI.
func protect(b []byte) ([]byte, error)   { return append([]byte("DEV0"), b...), nil }
func unprotect(b []byte) ([]byte, error) { return append([]byte(nil), b[4:]...), nil }
