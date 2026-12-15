package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

//go:embed report.html
var reportTemplate string

type reportData struct {
	EarlyStable                                           bool
	Suite                                                 suiteFinding
	Score                                                 int
	Hz, Regularity, Floor, P10, P50, P90                  float64
	Samples, Breaks                                       int
	Seconds                                               float64
	Valid, Mature, Demo                                   bool
	FrequencyPoints, StabilityPoints, FloorPoints, Factor float64
	ActiveWindows                                         int
	Rate                                                  []float64
	Path                                                  [][6]int64
}

func reportModel(r reading, pts []position, gaps int, demo bool) reportData {
	d := reportData{Score: r.Score, Hz: r.Hz, Regularity: r.Regularity, Floor: r.Floor, Samples: r.Samples, Breaks: gaps, Seconds: float64(r.ActiveWindows) * windowSize.Seconds(), Valid: r.Valid, Mature: r.Mature, Demo: demo, Rate: append([]float64{}, r.HzSeries...), Path: make([][6]int64, 0, len(pts))}
	d.FrequencyPoints, d.StabilityPoints, d.FloorPoints, d.Factor = r.components()
	d.ActiveWindows = r.ActiveWindows
	d.EarlyStable = r.EarlyStable
	v := make([]float64, 0, len(r.HzSeries))
	for _, h := range r.HzSeries {
		if h >= 0 {
			v = append(v, h)
		}
	}
	if len(v) > 0 {
		sort.Float64s(v)
		d.P10 = quantile(v, .1)
		d.P50 = quantile(v, .5)
		d.P90 = quantile(v, .9)
	}
	for _, p := range pts {
		var gap int64
		if p.Move {
			gap = 1
		}
		d.Path = append(d.Path, [6]int64{p.Ms, p.X, p.Y, int64(p.DX), int64(p.DY), gap})
	}
	return d
}
func reportHTML(d reportData) (string, error) {
	j, e := json.Marshal(d)
	if e != nil {
		return "", e
	}
	return strings.Replace(reportTemplate, "__MOUSEBENCH_JSON__", string(j), 1), nil
}
func saveInteractive(dir string, r reading, pts []position, gaps int) (string, error) {
	return saveSuiteHTML(dir, r, pts, gaps, suiteFinding{})
}
func saveSuiteHTML(dir string, r reading, pts []position, gaps int, outcome suiteFinding) (string, error) {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, fmt.Sprintf("MouseBench-%s.html", time.Now().Format("20060102-150405.000000")))
	model := reportModel(r, pts, gaps, false)
	model.Suite = outcome
	d, e := reportHTML(model)
	if e != nil {
		return "", e
	}
	f, e := os.CreateTemp(filepath.Dir(path), ".mousebench-*.html")
	if e != nil {
		return "", e
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	_, writeErr := f.WriteString(d)
	closeErr := f.Close()
	if writeErr != nil {
		return "", writeErr
	}
	if closeErr != nil {
		return "", closeErr
	}
	if e := os.Rename(tmp, path); e != nil {
		return "", e
	}
	return path, nil
}
