package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
)

var logger *log.Logger

func initLog(dir string) {
	f, err := os.OpenFile(filepath.Join(dir, "ELISA_erreurs.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		logger = log.New(os.Stderr, "", log.LstdFlags)
		return
	}
	if st, err := f.Stat(); err == nil && st.Size() > 2<<20 {
		f.Truncate(0)
	}
	logger = log.New(f, "", log.LstdFlags)
}

func logf(format string, args ...any) {
	if logger != nil {
		logger.Printf(format, args...)
	}
	if os.Getenv("ELISA_DEBUG") != "" {
		fmt.Fprintf(os.Stderr, format+"\n", args...)
	}
}
