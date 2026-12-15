package main

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPerDeviceIntervals(t *testing.T) {
	s := newSession(time.Time{})
	for i, k := range []uintptr{11, 22, 11, 22, 0, 22, 22} {
		s.add(warmup+time.Duration(i)*time.Millisecond, k, event{Batch: i, Size: 1, DX: 1, Buffered: i == 5})
	}
	s.advance(deadline)
	d, err := process(s)
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(d.Export), int64(len(d.Export)))
	if err != nil {
		t.Fatal(err)
	}
	f, err := z.Open("raw.csv")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil || len(rows) != 8 || rows[3][15] != "2000000" || rows[4][15] != "2000000" || rows[7][15] != "" || rows[5][1] != "D0" {
		t.Fatal(rows, err)
	}
}
func TestFullReport(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"fast", "slow", "empty", "multi", "bench", "load"} {
		var runs []*session
		switch name {
		case "fast":
			runs = append(runs, fixed(8000, 1))
		case "slow":
			runs = append(runs, fixed(125, 1))
		case "empty":
			s := newSession(time.Time{})
			s.advance(deadline)
			runs = append(runs, s)
		case "multi":
			runs = append(runs, fixed(1000, 4))
		case "bench":
			for i := 0; i < 3; i++ {
				s := fixed(1000, 1)
				s.mode = benchmark
				runs = append(runs, s)
			}
		case "load":
			if os.Getenv("MB_STRESS") == "" {
				continue
			}
			runs = append(runs, fixed(8000, 8))
		}
		path, err := saveReport(dir, runs...)
		if err != nil {
			t.Fatal(err)
		}
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		html := string(b)
		for _, want := range []string{appTitle, protocol, "Polling Quality", "Device Activity Timeline", "Motion Signature", "Motion Replay", "Zero-motion Report Rate", "Integrity 1.4", "zero-reports", "interval-distribution", "Speed Map", "Motion Density", "Direction Radar", "3D Motion Helix", "Polling Spectrum", "XY Oscilloscope", "Clean View", "3840x2160", "2160x3840", "2160x2160", "2160x2880", "Box zoom", "GIF89a", "video/mp4", "No report selected"} {
			if !strings.Contains(html, want) {
				t.Fatal(want)
			}
		}
		if strings.Contains(html, "__MOTION_") || strings.Contains(html, "https://") || strings.Contains(html, "__MOUSEBENCH_JSON__") {
			t.Fatal("incomplete offline report")
		}
		if out := os.Getenv("MB_FIXTURES"); out != "" {
			if err = os.WriteFile(filepath.Join(out, name+".html"), b, 0600); err != nil {
				t.Fatal(err)
			}
		}
	}
}

func TestInputKindsAndTiedClock(t *testing.T) {
	for _, tc := range []struct {
		e    event
		want string
	}{
		{event{}, "unknown"}, {event{Device: 1, Flags: 1, DX: 3}, "absolute"},
		{event{Device: 1, DX: 1, Buttons: 1}, "motion"}, {event{Device: 1, Buttons: 1}, "button"},
		{event{Device: 1, Buttons: 0xff880400}, "wheel"}, {event{Device: 1, Buttons: 0x801}, "combined"},
		{event{Device: 1, RawButtons: 1}, "special"}, {event{Device: 1}, "zero"},
	} {
		if got := inputKind(&tc.e); got != tc.want {
			t.Errorf("%v got %s, want %s", tc.e, got, tc.want)
		}
	}
	s := newSession(time.Time{})
	for i, v := range []int{0, 1, 1, 2, 3} {
		s.add(warmup+time.Duration(v)*time.Millisecond, 1, event{Batch: i, Size: 1, DX: 1})
	}
	s.advance(deadline)
	d, err := process(s)
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(d.Export), int64(len(d.Export)))
	if err != nil {
		t.Fatal(err)
	}
	f, err := z.Open("raw.csv")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil || rows[2][15] != "" || rows[3][15] != "" || rows[4][15] != "" || rows[5][15] != "1000000" {
		t.Fatal(rows, err)
	}
}
