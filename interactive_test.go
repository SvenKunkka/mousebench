package main

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func exported(t *testing.T, d reportData) [][]string {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(d.Export), int64(len(d.Export)))
	if err != nil || len(z.File) != 3 {
		t.Fatal(err)
	}
	read := func(name string) []byte {
		f, err := z.Open(name)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		b, err := io.ReadAll(f)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	var r result
	if json.Unmarshal(read("summary.json"), &r) != nil || r.Protocol != protocol || string(read("metadata.csv")) != metadata {
		t.Fatal("metadata")
	}
	rows, err := csv.NewReader(bytes.NewReader(read("raw.csv"))).ReadAll()
	if err != nil || len(rows) != r.Rows+1 || strings.Join(rows[0], ",") != columns {
		t.Fatal(err, len(rows))
	}
	return rows
}
func TestBatchMixedAndZero(t *testing.T) {
	s := newSession(time.Time{})
	s.add(0, 42, event{Flags: 1, DX: 17, Size: 1, Batch: 1})
	s.add(warmup, 111, event{Size: 1, Batch: 2, DX: 3, DY: 4})
	s.add(warmup+time.Millisecond, 111, event{Size: 1, Batch: 3, DX: 2})
	s.add(warmup+2*time.Millisecond, 111, event{Size: 1, Batch: 4, Buttons: 1})
	s.add(warmup+3*time.Millisecond, 42, event{Size: 1, Batch: 5, DY: 333})
	for i := 0; i < 4; i++ {
		s.add(warmup+60*time.Millisecond, 111, event{Buffered: true, Size: 4, Batch: 6, DX: 2})
	}
	s.advance(deadline)
	d, err := process(s)
	r := d.Summary
	if err != nil || r.Other != 1 || r.Zero != 1 || r.Intervals != 1 || r.Motion != 6 || r.Buffered != 4 || r.Gaps != 1 || r.Device != 2 || r.Preview != nil || r.BatchRatio != 4./6 {
		t.Fatal(err, r)
	}
	rows := exported(t, d)
	if rows[2][1] != "D2" || rows[2][9] != "5" || rows[3][15] != "1000000" || rows[4][13] != "button_or_wheel" || !strings.Contains(rows[6][14], "possible_backlog") || rows[9][7] != "13" {
		t.Fatal(rows)
	}
	for _, row := range rows[6:] {
		if row[15] != "" || row[2] != "1060000000" || row[3] != "6" || row[4] != "4" {
			t.Fatal(row)
		}
	}
}
func TestFullReport(t *testing.T) {
	s := fixed(8000)
	d, err := process(s)
	if err != nil || len(d.Points) != 64000 || len(exported(t, d)) != 72001 {
		t.Fatal(err)
	}
	html, err := reportHTML(d)
	if err != nil || strings.Contains(html, "__MOUSEBENCH_JSON__") || !strings.Contains(html, appTitle) || !strings.Contains(html, `lang="en"`) || !strings.Contains(html, protocol) || strings.Contains(html, "https://") {
		t.Fatal(err)
	}
	for _, want := range []string{"Motion Signature", "Motion Replay", "Speed Map", "Motion Density", "Direction Radar", "3D Motion Helix", "Polling Spectrum", "XY Oscilloscope", "function renderVisual(", "function startViewer(", "function plotImage(", "Clean View", "3840x2160", "2160x3840", "2160x2160", "2160x2880", "Box zoom", "value=\"0.001\"", "function encodeMotion(", "GIF89a", "video/mp4", "value=\"signature\""} {
		if !strings.Contains(html, want) {
			t.Errorf("missing offline feature %q", want)
		}
	}
	if strings.Contains(html, "__MOTION_") {
		t.Fatal("unresolved script placeholder")
	}
	dir := t.TempDir()
	path, err := saveReport(dir, fixed(125))
	if err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(path)
	if err != nil || !bytes.Contains(b, []byte(protocol)) {
		t.Fatal(err)
	}
	// Optional synthetic fixtures for offline browser checks, never in release.
	if out := os.Getenv("MB_FIXTURES"); out != "" {
		if err = os.WriteFile(filepath.Join(out, "fast.html"), []byte(html), 0600); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(out, "slow.html"), b, 0600); err != nil {
			t.Fatal(err)
		}
		empty := newSession(time.Time{})
		empty.advance(deadline)
		name, err := saveReport(out, empty)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.Rename(name, filepath.Join(out, "empty.html")); err != nil {
			t.Fatal(err)
		}
	}
}

func TestReportWithNoMeasurement(t *testing.T) {
	s := newSession(time.Time{})
	s.advance(300 * time.Millisecond)
	s.reason = "Window lost focus."
	d, err := process(s)
	if err != nil || d.Summary.Preview != nil || len(d.Points) != 0 || d.Summary.Confidence != "Low" {
		t.Fatal("early exit must not produce a score", err)
	}
	html, err := reportHTML(d)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{appTitle, `"Preview":null`, `id="share"`, `value="A" checked`, `value="all"`, `No report selected`, `type="file" id="other" accept=".html" hidden`, `Score withheld`} {
		if !strings.Contains(html, want) {
			t.Errorf("report missing %q", want)
		}
	}
	if out := os.Getenv("MB_FIXTURES"); out != "" {
		if err := os.WriteFile(filepath.Join(out, "early.html"), []byte(html), 0600); err != nil {
			t.Fatal(err)
		}
	}
}
