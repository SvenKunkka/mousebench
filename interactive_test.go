package main

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestReportPayloadAndDemo(t *testing.T) {
	r := reading{Score: 763, Hz: 998, Regularity: .94, Floor: .97, Samples: 11573, ActiveWindows: 57, Valid: true, Mature: true, HzSeries: make([]float64, 62)}
	for i := range r.HzSeries {
		r.HzSeries[i] = 1000 + float64((i*79)%65-28)
		if i%15 == 8 {
			r.HzSeries[i] -= 66
		}
		if i >= 23 && i <= 27 {
			r.HzSeries[i] = -1
		}
	}
	points := make([]position, 0, 1150)
	var x0, y0 int64
	for i := 0; i < 1150; i++ {
		j := float64(i) / 1149
		u := 20 * j
		radius := 700 + 700*j
		x := int64(radius*math.Cos(u) + 160*j)
		y := int64(radius * .72 * math.Sin(u))
		points = append(points, position{X: x, Y: y, Move: i == 0, Ms: int64(i * 11), DX: int32(x - x0), DY: int32(y - y0)})
		x0 = x
		y0 = y
	}
	points[0].DX = 0
	points[0].DY = 0
	// Derive demo summary from exactly the same synthetic time series.
	s := newSession(time.Unix(100, 0))
	for _, v := range r.HzSeries {
		w := sampleWindow{}
		if v >= 0 {
			w = sampleWindow{Count: int(math.Round(v * windowSize.Seconds())), Eligible: true}
		}
		s.windows = append(s.windows, w)
	}
	r = s.result(s.start.Add(time.Duration(len(s.windows)) * windowSize))
	model := reportModel(r, points, 1, true)
	tr := tracker{Strokes: []stroke{{Reports: 320, DurationMS: 440, SideDeviation: .022, Backtrack: .015}, {Reports: 410, DurationMS: 520, SideDeviation: .028, Backtrack: .018}, {Reports: 367, DurationMS: 472, SideDeviation: .031, Backtrack: .021}, {Reports: 342, DurationMS: 430, SideDeviation: .025, Backtrack: .012}}}
	b := clicks{Counts: [2]int{clicksPerSide, clicksPerSide}, Clean: [2]int{clicksPerSide, clicksPerSide - 1}, Extra: [2]int{0, 1}}
	// Demo includes a mature polling sample from this same generated trace.
	model.Suite = gradeSuite(r, tr, b)
	if !model.Suite.Valid {
		t.Fatal("demo bundle should include all three modeled tests")
	}
	out, e := reportHTML(model)
	if e != nil || strings.Contains(out, "__MOUSEBENCH_JSON__") || !strings.Contains(out, "重播轨迹") {
		t.Fatal("report was not composed", e)
	}
	if len(model.Path) != 1150 || model.P10 >= model.P90 || model.Seconds <= 0 || !model.Demo {
		t.Fatal("missing derived evidence")
	}
	doc := strings.SplitN(strings.SplitN(out, `<script id="mb-data" type="application/json">`, 2)[1], "</script>", 2)[0]
	var check reportData
	if json.Unmarshal([]byte(doc), &check) != nil || check.Score != model.Score || check.Factor <= 0 {
		t.Fatal("serialized report failed round trip")
	}
	if dest := os.Getenv("MOUSEBENCH_DEMO"); dest != "" {
		if err := os.WriteFile(dest, []byte(out), 0600); err != nil {
			t.Fatal(err)
		}
	}
	path, err := saveInteractive(t.TempDir(), r, points, 1)
	if err != nil || filepath.Ext(path) != ".html" {
		t.Fatal(path, err)
	}
}
func TestEmptyReport(t *testing.T) {
	d := reportModel(reading{}, nil, 0, false)
	s, e := reportHTML(d)
	if e != nil || !strings.Contains(s, "\"Rate\":[]") || !strings.Contains(s, "\"Path\":[]") {
		t.Fatal(e)
	}
}

func TestBreakdownEqualsEngine(t *testing.T) {
	t0 := time.Unix(100, 0)
	s := newSession(t0)
	feed(s, t0, 5*time.Second, time.Millisecond)
	r := s.result(t0.Add(5 * time.Second))
	d := reportModel(r, nil, 0, false)
	if !d.Valid || d.Mature || d.Factor >= 1 {
		t.Fatal("expected a preliminary result")
	}
	total := math.Round((d.FrequencyPoints + d.StabilityPoints + d.FloorPoints) * d.Factor)
	if int(total) != r.Score {
		t.Fatal(total, r.Score)
	}
}
