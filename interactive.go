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

//go:embed quality.js
var qualityJS string

//go:embed export-names.js
var exportNamesJS string

//go:embed integrity.js
var integrityJS string

//go:embed fleet.js
var fleetJS string

type result struct {
	Application, Protocol, Mode, Status string
	Device, Rows, ReadErrors            int
	ElapsedNS                           int64
	Identifiers                         map[int]string
	Notices                             []string
}
type reportData struct {
	Summary result
	Export  []byte
}

// Keep raw event labels consistent with the offline reader, which also
// classifies older captures from their original numeric fields.
func inputKind(e *event) string {
	flags := uint16(e.Buttons)
	switch {
	case e.Device == 0:
		return "unknown"
	case e.Flags&1 != 0:
		return "absolute"
	case e.moving():
		return "motion"
	case e.Flags&^8 != 0 || flags&^0xfff != 0:
		return "special"
	case flags&0xc00 != 0 && flags&0x3ff != 0:
		return "combined"
	case flags&0xc00 != 0:
		return "wheel"
	case flags&0x3ff != 0:
		return "button"
	case e.Buttons != 0 || e.RawButtons != 0:
		return "special"
	default:
		return "zero"
	}
}

func process(s *session) (reportData, error) {
	r := result{appTitle, protocol, s.mode, s.reason, s.id, len(s.events), s.errors, int64(s.elapsed), map[int]string{}, s.notices}
	for _, dev := range s.tracks {
		r.Identifiers[dev.id] = dev.tags
	}
	var d reportData
	d.Summary = r
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	f, err := z.Create("raw.csv")
	if err != nil {
		return d, err
	}
	out := csv.NewWriter(f)
	// Exclude both endpoints of a tied timestamp from interval measurements.
	tied := make([]bool, len(s.events))
	seen := map[int]int{}
	for i, e := range s.events {
		if j, ok := seen[e.Device]; ok && s.events[j].At == e.At {
			tied[i], tied[j] = true, true
		}
		seen[e.Device] = i
	}
	previous := map[int]*event{}
	moves := map[int]*event{}
	out.UseCRLF = true
	out.Write(strings.Split(columns, ","))

	num := strconv.Itoa
	integer := func(x int64) string { return strconv.FormatInt(x, 10) }
	for i := range s.events {
		e := &s.events[i]
		prev, lastMove := previous[e.Device], moves[e.Device]
		phase, source, quality, delta := "measure", "direct", "", ""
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
		kind := inputKind(e)
		if e.usable(e.Device) && phase == "measure" {
			if lastMove != nil && e.At-lastMove.At >= 50*time.Millisecond {
				if e.At-lastMove.At >= longGap {
					flag("long_gap")
				} else {
					if e.Buffered || lastMove.Buffered || e.Size > 1 || lastMove.Size > 1 {
						flag("possible_backlog")
					} else {
						flag("short_gap")
					}
				}
			}
			if !tied[i] && prev != nil && prev.At >= warmup && prev.usable(e.Device) && prev.Batch != e.Batch && prev.Size == 1 && e.Size == 1 && !prev.Buffered && !e.Buffered && e.At > prev.At {
				interval := int64(e.At - prev.At)
				delta = integer(interval)
			}
			moves[e.Device] = e
		} else {
			flag("excluded")
		}
		if tied[i] {
			previous[e.Device] = nil
		} else {
			previous[e.Device] = e
		}
		out.Write([]string{num(i + 1), "D" + num(e.Device), integer(int64(e.At)), num(e.Batch), num(e.Size), num(int(e.DX)), num(int(e.DY)), integer(e.X), integer(e.Y), strconv.FormatFloat(e.Distance, 'f', -1, 64), num(int(e.Flags)), num(int(e.Buttons)), num(int(e.RawButtons)), kind, quality, delta, phase, source})
	}
	out.Flush()
	if err := out.Error(); err != nil {
		return d, err
	}
	summary, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return d, err
	}
	f, err = z.Create("summary.json")
	if err != nil {
		return d, err
	}
	if _, err = f.Write(summary); err != nil {
		return d, err
	}
	if err = z.Close(); err != nil {
		return d, err
	}
	d.Export = buf.Bytes()
	return d, nil
}

func reportHTML(d ...reportData) (string, error) {
	j, err := json.Marshal(d)
	if err != nil {
		return "", err
	}
	page := strings.NewReplacer("__MOTION_INTEGRITY__", integrityJS, "__MOTION_EXPORT_NAMES__", exportNamesJS, "__MOTION_FLEET__", fleetJS, "__MOTION_QUALITY__", qualityJS, "__MOTION_LAB__", visualsJS, "__MOTION_MEDIA__", mediaJS, "__MOTION_FOCUS__", focusJS).Replace(reportTemplate)
	return strings.Replace(page, "__MOUSEBENCH_JSON__", string(j), 1), nil
}
func saveReport(dir string, runs ...*session) (string, error) {
	var data []reportData
	for _, s := range runs {
		d, err := process(s)
		if err != nil {
			return "", err
		}
		data = append(data, d)
	}
	page, err := reportHTML(data...)
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, fmt.Sprintf("MouseBench-Motion-1.4-%s-%s.html", strings.ReplaceAll(runs[0].mode, " ", "-"), time.Now().Format("20060102-150405.000000000")))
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
