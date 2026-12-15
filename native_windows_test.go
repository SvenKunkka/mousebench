//go:build windows && amd64

package main

import (
	"testing"
	"time"
	"unsafe"
)

func TestWindowsMouseABI(t *testing.T) {
	if unsafe.Sizeof(rawHeader{}) != 24 || unsafe.Sizeof(raw{}) != 48 || unsafe.Offsetof(rawMouse{}.X) != 12 || unsafe.Sizeof(rawDevice{}) != 16 {
		t.Fatal("unexpected x64 Raw Input layout")
	}
	record = newSession(time.Now())
	defer func() { record = nil }()
	record.batch++
	noteRaw(warmup, &raw{H: rawHeader{Size: 48, Device: 123}, Mouse: rawMouse{X: 3, Y: 4}}, 1, false)
	if len(record.events) != 1 || record.events[0].Distance != 5 || record.selected != 123 {
		t.Fatal("input decode")
	}
}

func TestCaptureClock(t *testing.T) {
	s := newSession(time.Now())
	resetClock()
	first := captureTime(s)
	time.Sleep(3 * time.Millisecond)
	if counterHz <= 0 || first < 0 || captureTime(s) <= first {
		t.Fatal("native high resolution timer failed")
	}
}
