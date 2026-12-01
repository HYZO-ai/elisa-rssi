//go:build windows

package main

import (
	"errors"
	"syscall"
	"unsafe"
)

type dataBlob struct {
	cbData uint32
	pbData *byte
}

var (
	crypt32          = syscall.NewLazyDLL("crypt32.dll")
	kernel32         = syscall.NewLazyDLL("kernel32.dll")
	procProtect      = crypt32.NewProc("CryptProtectData")
	procUnprotect    = crypt32.NewProc("CryptUnprotectData")
	procLocalFree    = kernel32.NewProc("LocalFree")
	dpapiEntropyText = []byte("ELISA 5 / master key / Windows DPAPI")
)

func newBlob(b []byte) *dataBlob {
	if len(b) == 0 {
		return &dataBlob{}
	}
	return &dataBlob{cbData: uint32(len(b)), pbData: &b[0]}
}

func dpapi(in []byte, decrypt bool) ([]byte, error) {
	var out dataBlob
	inB := newBlob(in)
	entB := newBlob(append([]byte(nil), dpapiEntropyText...))
	var r uintptr
	var e error
	const uiForbidden = 0x1
	if decrypt {
		r, _, e = procUnprotect.Call(uintptr(unsafe.Pointer(inB)), 0, uintptr(unsafe.Pointer(entB)), 0, 0, uiForbidden, uintptr(unsafe.Pointer(&out)))
	} else {
		desc, _ := syscall.UTF16PtrFromString("ELISA")
		r, _, e = procProtect.Call(uintptr(unsafe.Pointer(inB)), uintptr(unsafe.Pointer(desc)), uintptr(unsafe.Pointer(entB)), 0, 0, uiForbidden, uintptr(unsafe.Pointer(&out)))
	}
	if r == 0 {
		return nil, errors.New("échec DPAPI : " + e.Error())
	}
	defer procLocalFree.Call(uintptr(unsafe.Pointer(out.pbData)))
	res := make([]byte, out.cbData)
	copy(res, unsafe.Slice(out.pbData, out.cbData))
	return res, nil
}

func protect(b []byte) ([]byte, error)   { return dpapi(b, false) }
func unprotect(b []byte) ([]byte, error) { return dpapi(b, true) }
