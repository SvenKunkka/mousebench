package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

// Opt-in local replay. The browser reads the exact ZIP as it would on import.
func TestLocalReplay(t *testing.T) {
	path, out := os.Getenv("MB_REPLAY_ZIP"), os.Getenv("MB_REPLAY_HTML")
	if path == "" || out == "" {
		t.Skip("no local recording selected")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	f, err := z.Open("summary.json")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	d := reportData{Export: b}
	if err = json.NewDecoder(f).Decode(&d.Summary); err != nil {
		t.Fatal(err)
	}
	html, err := reportHTML(d)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(out, []byte(html), 0600); err != nil {
		t.Fatal(err)
	}
}
