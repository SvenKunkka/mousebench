package main

import (
	"math"
	"sort"
	"time"
)

const protocol = "MB-SCREEN-4-8LR-v2"
const clicksPerSide = 8
const settleClick = 300 * time.Millisecond
const pollWeight = 400
const trackingWeight = 350
const buttonWeight = 250

const sweepCount = 4

type stroke struct {
	Reports                  int
	DurationMS               int64
	SideDeviation, Backtrack float64
}
type axisPoint struct{ x, y int64 }
type tracker struct {
	Strokes           []stroke
	active            bool
	first, last       time.Time
	x, y, sumX, backX int64
	n                 int
	trace             []axisPoint
}

func abs64(x int64) int64 {
	if x < 0 {
		return -x
	}
	return x
}
func (t *tracker) target() int {
	start := len(t.Strokes) % 2
	if t.active {
		return 1 - start
	}
	return start
}

// hit is called only on entry into a wide screen target, not on clicks.
func (t *tracker) hit(zone int) (changed, accepted bool) {
	if len(t.Strokes) >= sweepCount || zone != t.target() {
		return false, false
	}
	if !t.active {
		t.begin()
		return true, false
	}
	if !t.stop() {
		return true, false
	}
	if len(t.Strokes) < sweepCount {
		t.begin()
	}
	return true, true
}
func (t *tracker) direction() int64 {
	if len(t.Strokes)%2 != 0 {
		return -1
	}
	return 1
}
func (t *tracker) begin() {
	t.active = true
	t.first = time.Time{}
	t.last = time.Time{}
	t.x = 0
	t.y = 0
	t.sumX = 0
	t.backX = 0
	t.n = 0
	t.trace = append(t.trace[:0], axisPoint{0, 0})
}
func (t *tracker) move(now time.Time, dx, dy int32) {
	if !t.active || (dx == 0 && dy == 0) {
		return
	}
	if t.first.IsZero() {
		t.first = now
	}
	t.last = now
	t.x += int64(dx)
	t.y += int64(dy)
	t.sumX += abs64(int64(dx))
	if int64(dx)*t.direction() < 0 {
		t.backX += abs64(int64(dx))
	}
	t.n++
	if t.n%3 == 1 && len(t.trace) < 12000 {
		t.trace = append(t.trace, axisPoint{t.x, t.y})
	}
}
func (t *tracker) stop() bool {
	t.active = false
	dt := t.last.Sub(t.first)
	if len(t.Strokes) >= sweepCount || t.n < 12 || t.x*t.direction() < 60 || dt < 100*time.Millisecond || dt > 4*time.Second {
		return false
	}
	// Perpendicular deviation from each sweep's own endpoint chord, normalized
	// by chord length. This is an operator+mouse trajectory metric, not DPI.
	x, y := float64(t.x), float64(t.y)
	norm2 := x*x + y*y
	sum := 0.0
	for _, p := range t.trace {
		v := (float64(p.x)*y - float64(p.y)*x) / norm2
		sum += v * v
	}
	t.Strokes = append(t.Strokes, stroke{Reports: t.n, DurationMS: dt.Milliseconds(), SideDeviation: math.Sqrt(sum / float64(len(t.trace))), Backtrack: float64(t.backX) / float64(max(1, t.sumX))})
	return true
}

type trackingFinding struct {
	Valid                                      bool
	Subscore, MedianDeviation, MedianBacktrack float64
	Strokes                                    []stroke
}

func (t *tracker) grade() trackingFinding {
	d := trackingFinding{Strokes: append([]stroke{}, t.Strokes...)}
	if len(t.Strokes) != sweepCount {
		return d
	}
	var a, b []float64
	for _, s := range t.Strokes {
		a = append(a, s.SideDeviation)
		b = append(b, s.Backtrack)
	}
	sort.Float64s(a)
	sort.Float64s(b)
	d.MedianDeviation = quantile(a, .5)
	d.MedianBacktrack = quantile(b, .5)
	d.Subscore = 100 * (.65*limit(1-d.MedianDeviation/.12) + .35*limit(1-d.MedianBacktrack/.15))
	d.Valid = true
	return d
}
func quickPoll(r reading) reading {
	if r.Mature || len(r.HzSeries) < 20 || r.Regularity < .85 || r.Floor < .88 {
		return r
	}
	last := r.HzSeries[len(r.HzSeries)-20:]
	totals := [2]float64{}
	for i, v := range last {
		if v <= 0 {
			return r
		}
		totals[i/10] += v
	}
	if math.Abs(totals[0]-totals[1])/max(totals[0], totals[1]) > .04 {
		return r
	}
	r.Mature = true
	r.EarlyStable = true
	a, b, c, f := r.components()
	r.Score = int(math.Round((a + b + c) * f))
	return r
}

type clicks struct {
	Counts     [2]int
	Clean      [2]int
	Extra      [2]int
	Incomplete [2]int
	begun      time.Time
	downs, ups int
}

func (c *clicks) side() int {
	if c.Counts[0] < clicksPerSide {
		return 0
	}
	if c.Counts[1] < clicksPerSide {
		return 1
	}
	return 2
}
func (c *clicks) observe(now time.Time, flags uint16) {
	side := c.side()
	if side >= 2 {
		return
	}
	down := uint16(1) << uint(side*2)
	up := down << 1
	if c.begun.IsZero() && flags&down == 0 {
		return
	}
	if c.begun.IsZero() {
		c.begun = now
		c.downs = 0
		c.ups = 0
	}
	if flags&down != 0 {
		c.downs++
	}
	if flags&up != 0 {
		c.ups++
	}
}
func (c *clicks) tick(now time.Time) bool {
	side := c.side()
	if side >= 2 || c.begun.IsZero() || now.Sub(c.begun) < settleClick {
		return false
	}
	c.Counts[side]++
	if c.downs == 1 && c.ups == 1 {
		c.Clean[side]++
	}
	if c.downs > 1 || c.ups > 1 {
		c.Extra[side]++
	}
	if c.ups == 0 {
		c.Incomplete[side]++
	}
	c.begun = time.Time{}
	return true
}

type buttonFinding struct {
	Valid                            bool
	Subscore                         float64
	Counts, Clean, Extra, Incomplete [2]int
}

func (c *clicks) grade() buttonFinding {
	d := buttonFinding{Counts: c.Counts, Clean: c.Clean, Extra: c.Extra, Incomplete: c.Incomplete, Valid: c.side() >= 2}
	if d.Valid {
		d.Subscore = 100 * float64(c.Clean[0]+c.Clean[1]) / float64(clicksPerSide*2)
	}
	return d
}

type suiteFinding struct {
	Protocol                                 string
	Valid                                    bool
	Total                                    int
	PollScore, TrackingScore, ButtonScore    float64
	PollPoints, TrackingPoints, ButtonPoints float64
	Tracking                                 trackingFinding
	Buttons                                  buttonFinding
}

func gradeSuite(r reading, t tracker, c clicks) suiteFinding {
	d := suiteFinding{Protocol: protocol, Tracking: t.grade(), Buttons: c.grade()}
	if r.Mature {
		d.PollScore = float64(r.Score) / 10
		d.PollPoints = pollWeight * d.PollScore / 100
	}
	if d.Tracking.Valid {
		d.TrackingScore = d.Tracking.Subscore
		d.TrackingPoints = trackingWeight * d.TrackingScore / 100
	}
	if d.Buttons.Valid {
		d.ButtonScore = d.Buttons.Subscore
		d.ButtonPoints = buttonWeight * d.ButtonScore / 100
	}
	d.Valid = r.Mature && d.Tracking.Valid && d.Buttons.Valid
	if d.Valid {
		d.Total = int(math.Round(d.PollPoints + d.TrackingPoints + d.ButtonPoints))
	}
	return d
}
