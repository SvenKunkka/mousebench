package main

import (
	"math"
	"sort"
	"time"
)

const (
	windowSize       = 200 * time.Millisecond
	idleGap          = 120 * time.Millisecond
	minActiveWindows = 10
	matureWindows    = 40
	maxWindows       = 3000 // 10 minutes at 200 ms per window
	maxPoints        = 48000
)

type sampleWindow struct {
	Count    int
	Eligible bool
}
type position struct {
	X, Y   int64
	Move   bool
	Ms     int64
	DX, DY int32
}
type session struct {
	start          time.Time
	last           time.Time
	windows        []sampleWindow
	points         []position
	x, y           int64
	events, breaks int
}
type reading struct {
	EarlyStable            bool
	Score                  int
	Hz, Regularity, Floor  float64
	Samples, ActiveWindows int
	Valid, Mature          bool
	HzSeries               []float64
}

func newSession(t time.Time) *session {
	return &session{start: t, windows: make([]sampleWindow, 0, matureWindows+16), points: make([]position, 0, 1024)}
}
func (s *session) add(t time.Time, dx, dy int32) {
	if dx == 0 && dy == 0 {
		return
	}
	d := t.Sub(s.start)
	if d < 0 || (!s.last.IsZero() && t.Before(s.last)) {
		return
	}
	i := int(d / windowSize)
	if i >= maxWindows {
		return
	}
	first := s.last.IsZero()
	gap := first || t.Sub(s.last) > idleGap
	prev := -1
	if !first {
		prev = int(s.last.Sub(s.start) / windowSize)
	}
	if !first && gap {
		s.breaks++
	}
	for len(s.windows) <= i {
		s.windows = append(s.windows, sampleWindow{})
	}
	s.windows[i].Count++
	s.events++
	// Only include complete windows that were bracketed by sustained movement.
	if prev < i && !gap && prev >= 0 {
		for j := prev + 1; j <= i; j++ {
			s.windows[j].Eligible = true
		}
	}
	s.last = t
	s.x += int64(dx)
	s.y += int64(dy)
	if len(s.points) < maxPoints && (s.events%4 == 1 || gap) {
		s.points = append(s.points, position{X: s.x, Y: s.y, Move: gap, Ms: d.Milliseconds(), DX: dx, DY: dy})
	}
}
func (s *session) result(now time.Time) reading {
	n := min(len(s.windows), int(now.Sub(s.start)/windowSize))
	if n < 0 {
		n = 0
	}
	series := make([]float64, n)
	values := make([]float64, 0, n)
	r := reading{HzSeries: series}
	for i, w := range s.windows[:n] {
		series[i] = -1
		if !w.Eligible || w.Count == 0 {
			continue
		}
		v := float64(w.Count) / windowSize.Seconds()
		series[i] = v
		values = append(values, v)
		r.Samples += w.Count
	}
	r.ActiveWindows = len(values)
	if len(values) == 0 {
		return r
	}
	sum := 0.0
	for _, v := range values {
		sum += v
	}
	r.Hz = sum / float64(len(values))
	sort.Float64s(values)
	med := quantile(values, .50)
	for _, v := range values {
		if math.Abs(v-med) <= max(10, med*.10) {
			r.Regularity++
		}
	}
	r.Regularity /= float64(len(values))
	r.Floor = quantile(values, .10) / med
	// Rate carries 65% of the points; every doubling has equal value from 125 to 8,000.
	frequency, regularity, floor, confidence := r.components()
	performance := frequency + regularity + floor
	r.Valid = r.ActiveWindows >= minActiveWindows
	r.Mature = r.ActiveWindows >= matureWindows
	r.Score = int(math.Round(performance * confidence))
	return r
}
func quantile(s []float64, q float64) float64 {
	p := float64(len(s)-1) * q
	i := int(p)
	return s[i] + (s[min(i+1, len(s)-1)]-s[i])*(p-float64(i))
}
func limit(x float64) float64 { return min(1, max(0, x)) }

// components returns the same unrounded raw scores and sample factor that the engine uses.
func (r reading) components() (frequency, regularity, floor, confidence float64) {
	factor := min(1, max(0, float64(r.ActiveWindows)/matureWindows))
	if r.EarlyStable {
		factor = 1
	}
	return 650 * limit(math.Log2(max(r.Hz, 1)/125)/6), 250 * limit(r.Regularity), 100 * limit(r.Floor), factor
}
