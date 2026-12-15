package main

import (
	"archive/zip"
	"encoding/csv"
	"encoding/json"
	"io"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Opt-in, local replay. No embedded file names, profiles or captured data.
// The original recording determines the endpoint, even if v2 would run longer.
func TestLocalReplay(t *testing.T) {
	path, out := os.Getenv("MB_REPLAY_ZIP"), os.Getenv("MB_REPLAY_HTML")
	if path == "" || out == "" {
		t.Skip("no local recording selected")
	}
	z, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer z.Close()
	open := func(name string) io.ReadCloser {
		f, err := z.Open(name)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { f.Close() })
		return f
	}
	var prev result
	if err = json.NewDecoder(open("summary.json")).Decode(&prev); err != nil {
		t.Fatal(err)
	}
	if prev.Protocol != "MB-MOTION-v1" || prev.ElapsedNS < 0 || prev.ElapsedNS > int64(deadline) {
		t.Fatal("unexpected source protocol or duration")
	}
	s := newSession(time.Time{})
	s.replay = true
	s.id = prev.Device
	s.errors = prev.ReadErrors
	rd := csv.NewReader(open("raw.csv"))
	header, err := rd.Read()
	if err != nil || strings.Join(header, ",") != columns {
		t.Fatal("invalid columns")
	}
	for {
		row, err := rd.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		num := func(i int) int64 {
			n, err := strconv.ParseInt(strings.TrimPrefix(row[i], "D"), 10, 64)
			if err != nil {
				t.Fatal(err)
			}
			return n
		}
		distance, err := strconv.ParseFloat(row[9], 64)
		if err != nil {
			t.Fatal(err)
		}
		d := time.Duration(num(2))
		if num(0) != int64(len(s.events)+1) || d < s.elapsed || int64(d) >= prev.ElapsedNS {
			t.Fatal("invalid event time or sequence")
		}
		s.advance(d)
		s.appendEvent(event{At: d, Device: int(num(1)), Batch: int(num(3)), Size: int(num(4)), DX: int32(num(5)), DY: int32(num(6)), X: num(7), Y: num(8), Distance: distance, Flags: uint16(num(10)), Buttons: uint32(num(11)), RawButtons: uint32(num(12)), Buffered: row[17] == "buffer"})
	}
	s.advance(time.Duration(prev.ElapsedNS))
	s.reason = prev.Status
	d, err := process(s)
	if err != nil {
		t.Fatal(err)
	}
	r := d.Summary
	if r.Rows != prev.Rows || r.Motion != prev.Motion || r.Intervals != prev.Intervals || r.FullHz != prev.Hz {
		t.Fatal("source counters changed")
	}
	html, err := reportHTML(d)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(out, []byte(html), 0600); err != nil {
		t.Fatal(err)
	}
	t.Logf("rows %d active %d full %.3f retained %.3f coverage %.3f gaps %v short %d confidence %s", r.Rows, r.Active, r.FullHz, r.Hz, r.Coverage, r.Interruptions, r.Gaps, r.Confidence)
	if r.Preview != nil {
		t.Log("reference", *r.Preview)
	}
}
