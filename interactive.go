package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

//go:embed report.html
var reportTemplate string

//go:embed visuals.js
var visualsJS string

//go:embed focus.js
var focusJS string

//go:embed media.js
var mediaJS string

const columns = "seq,device,observed_ns,batch,batch_size,dx,dy,x,y,distance_counts,mouse_flags,buttons,raw_buttons,input,quality,interval_ns,phase,source"
const metadata = "model,nominal_hz,dpi,connection,firmware,round\r\n,,,,,\r\n"

type reportData struct {
	Summary result
	// Relative nanoseconds, cumulative X/Y, delta X/Y, observation
	// interval (0 means unavailable), interruption marker.
	Points [][7]int64
	Export []byte
}

func process(s *session) (reportData, error) {
	d := reportData{Summary: analyze(s), Points: make([][7]int64, 0, len(s.events))}
	r := &d.Summary
	var raw bytes.Buffer
	out := csv.NewWriter(&raw)
	out.UseCRLF = true
	out.Write(strings.Split(columns, ","))
	var prev, lastMove *event
	num := strconv.Itoa
	integer := func(x int64) string { return strconv.FormatInt(x, 10) }
	for i := range s.events {
		e := &s.events[i]
		phase, source, kind, quality, delta := "measure", "direct", "motion", "", ""
		flag := func(v string) {
			if quality != "" {
				quality += "|"
			}
			quality += v
		}
		if e.At < warmup {
			phase = "warmup"
		}
		if e.Buffered {
			source = "buffer"
			flag("queued")
		}
		if e.Size > 1 {
			flag("batch")
		}
		if e.Device == 0 {
			flag("unknown_device")
		} else if e.Device != s.id {
			flag("other_device")
		}
		if e.Flags&1 != 0 {
			kind = "absolute"
		} else if !e.moving() {
			kind = "zero"
			if e.Buttons != 0 {
				kind = "button_or_wheel"
			}
		}
		if e.usable(s.id) && phase == "measure" {
			var gap, interval int64
			if lastMove != nil && e.At-lastMove.At >= 50*time.Millisecond {
				gap = 1
				if e.At-lastMove.At >= longGap {
					flag("long_gap")
				} else {
					r.Gaps++
					if e.Buffered || lastMove.Buffered || e.Size > 1 || lastMove.Size > 1 {
						flag("possible_backlog")
					} else {
						flag("short_gap")
					}
				}
			}
			if prev != nil && prev.At >= warmup && prev.usable(s.id) && prev.Batch != e.Batch && prev.Size == 1 && e.Size == 1 && !prev.Buffered && !e.Buffered && e.At > prev.At {
				interval = int64(e.At - prev.At)
				delta = integer(interval)
				r.Intervals++
			}
			lastMove = e
			d.Points = append(d.Points, [7]int64{int64(e.At - warmup), e.X, e.Y, int64(e.DX), int64(e.DY), interval, gap})
		} else {
			flag("excluded")
		}
		prev = e
		out.Write([]string{num(i + 1), "D" + num(e.Device), integer(int64(e.At)), num(e.Batch), num(e.Size), num(int(e.DX)), num(int(e.DY)), integer(e.X), integer(e.Y), strconv.FormatFloat(e.Distance, 'f', -1, 64), num(int(e.Flags)), num(int(e.Buttons)), num(int(e.RawButtons)), kind, quality, delta, phase, source})
	}
	out.Flush()
	if err := out.Error(); err != nil {
		return d, err
	}
	r.assess()
	summary, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return d, err
	}
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for _, file := range []struct {
		name string
		b    []byte
	}{{"raw.csv", raw.Bytes()}, {"summary.json", summary}, {"metadata.csv", []byte(metadata)}} {
		f, err := z.Create(file.name)
		if err != nil {
			return d, err
		}
		if _, err = f.Write(file.b); err != nil {
			return d, err
		}
	}
	if err = z.Close(); err != nil {
		return d, err
	}
	d.Export = buf.Bytes()
	return d, nil
}

func reportHTML(d reportData) (string, error) {
	j, err := json.Marshal(d)
	if err != nil {
		return "", err
	}
	page := strings.NewReplacer("__MOTION_LAB__", visualsJS, "__MOTION_MEDIA__", mediaJS, "__MOTION_FOCUS__", focusJS).Replace(reportTemplate)
	return strings.Replace(page, "__MOUSEBENCH_JSON__", string(j), 1), nil
}
func saveReport(dir string, s *session) (string, error) {
	d, err := process(s)
	if err != nil {
		return "", err
	}
	page, err := reportHTML(d)
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, fmt.Sprintf("MouseBench-Motion-1.2-%s.html", time.Now().Format("20060102-150405.000000000")))
	f, err := os.CreateTemp(dir, ".mousebench-*")
	if err != nil {
		return "", err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(page)
	closeErr := f.Close()
	if err != nil {
		return "", err
	}
	if closeErr != nil {
		return "", closeErr
	}
	return path, os.Rename(f.Name(), path)
}
