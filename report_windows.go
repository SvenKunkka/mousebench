package main

import (
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

var downloads = guid{0x374de290, 0x123f, 0x4565, [8]byte{0x91, 0x64, 0x39, 0xc4, 0x92, 0x5e, 0x46, 0x7b}}

func reportDir() (string, error) {
	var wide *uint16
	r, _, _ := knownFolder.Call(uintptr(unsafe.Pointer(&downloads)), 0, 0, uintptr(unsafe.Pointer(&wide)))
	if int32(r) >= 0 && wide != nil {
		defer freeTask.Call(uintptr(unsafe.Pointer(wide)))
		for i := 0; i < 32768; i++ {
			if *(*uint16)(unsafe.Add(unsafe.Pointer(wide), 2*i)) == 0 {
				return filepath.Join(syscall.UTF16ToString(unsafe.Slice(wide, i)), "MouseBench"), nil
			}
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, "Downloads", "MouseBench"), nil
}
