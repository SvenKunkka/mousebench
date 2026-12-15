package main

import (
	"math"
	"slices"
	"time"
)

// Times are relative to the end of warmup. No inference about cause.
type interruption struct{ StartNS, EndNS int64 }
type scale struct {
	MS, Kept                         int
	Rates                            []float64 // All observed windows, even if omitted from the statistics.
	Omit                             []bool
	Mean, Median, P5, MAD, Stability float64
	LongestLowMS                     int
}
type intensity struct {
	Windows, Reports int
	Distance         float64
}
type result struct {
	Application                                                  string
	Protocol, Status, Confidence                                 string
	Replay                                                       bool
	Reasons                                                      []string
	Device, Rows, Active, Motion, Zero, Other, Excluded          int
	ReadErrors, Buffered, Grouped, Gaps, Intervals               int
	ElapsedNS                                                    int64
	Hz, FullHz, Coverage, Stability, P5, Consistency, BatchRatio float64
	MainMS                                                       int
	Interruptions                                                []interruption
	Scales                                                       []scale
	Intensity                                                    [3]intensity
	Preview                                                      *int
}

func quantile(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	p := float64(len(sorted)-1) * q
	i := int(p)
	return sorted[i] + (sorted[min(i+1, len(sorted)-1)]-sorted[i])*(p-float64(i))
}
func (a *scale) summarize(gaps []interruption) {
	// Exclude any positive overlap independently on this grid, including
	// partially affected boundary bins. Do not re-bin or join segments.
	step := int64(a.MS) * int64(time.Millisecond)
	a.Omit = make([]bool, len(a.Rates))
	for _, g := range gaps {
		for i := g.StartNS / step; i < int64(len(a.Rates)) && i*step < g.EndNS; i++ {
			a.Omit[i] = true
		}
	}
	v := make([]float64, 0, len(a.Rates))
	for i, hz := range a.Rates {
		if !a.Omit[i] {
			v = append(v, hz)
			a.Mean += hz
		}
	}
	a.Kept = len(v)
	if a.Kept == 0 {
		return
	}
	a.Mean /= float64(a.Kept)
	slices.Sort(v)
	a.Median = quantile(v, .5)
	a.P5 = quantile(v, .05)
	low := 0
	for i, hz := range a.Rates {
		if a.Omit[i] {
			low = 0
			continue
		}
		if hz > 0 && a.Median > 0 && math.Abs(hz-a.Median) <= max(1000/float64(a.MS), a.Median*.10) {
			a.Stability++
		}
		if hz == 0 || hz < .8*a.Median {
			low += a.MS
		} else {
			low = 0
		}
		a.LongestLowMS = max(low, a.LongestLowMS)
	}
	for i, hz := range v {
		v[i] = math.Abs(hz - a.Median)
	}
	slices.Sort(v)
	a.MAD = quantile(v, .5)
	a.Stability /= float64(a.Kept)
}
func limit(x float64) float64 { return min(1, max(0, x)) }
func preview(hz, stable, floor, consistent float64) int {
	return int(math.Round(400*limit(math.Log2(max(hz, 1)/125)/6) + 300*limit(stable) + 200*limit(floor) + 100*limit(consistent)))
}

// Replay every event after capture. Short gaps and other low windows stay in the statistics.
func analyze(s *session) result {
	r := result{Application: appTitle, Protocol: protocol, Replay: s.replay, Status: s.reason, Device: s.id, Rows: len(s.events), Active: s.active, ElapsedNS: int64(s.elapsed), ReadErrors: s.errors, Confidence: "High"}
	span := max(0, s.elapsed-warmup)
	for _, ms := range []int{10, 50, 200, 1000} {
		r.Scales = append(r.Scales, scale{MS: ms, Rates: make([]float64, int(span.Milliseconds())/ms)})
	}
	last := warmup
	observeGap := func(end time.Duration) {
		if end-last >= longGap {
			r.Interruptions = append(r.Interruptions, interruption{int64(last - warmup), int64(end - warmup)})
		}
		last = end
	}
	for _, e := range s.events {
		if e.At < warmup {
			continue
		}
		switch {
		case e.Device == 0 || e.Flags&1 != 0:
			r.Excluded++
			continue
		case e.Device != s.id:
			r.Other++
			continue
		case !e.moving():
			r.Zero++
			continue
		}
		observeGap(e.At)
		r.Motion++
		if e.Size > 1 {
			r.Grouped++
		}
		if e.Buffered {
			r.Buffered++
		}
		for _, a := range r.Scales {
			i := int((e.At - warmup).Milliseconds()) / a.MS
			if i < len(a.Rates) {
				a.Rates[i] += 1000 / float64(a.MS)
			}
		}
	}
	if span > 0 {
		observeGap(s.elapsed)
		r.FullHz = float64(r.Motion) / span.Seconds()
	}
	r.BatchRatio = float64(r.Grouped) / float64(max(1, r.Motion))
	for i := range r.Scales {
		r.Scales[i].summarize(r.Interruptions)
	}
	main := r.Scales[1]
	if r.Scales[2].Median < 400 {
		main = r.Scales[2]
	}
	r.MainMS = main.MS
	r.Hz = main.Mean
	r.Coverage = float64(main.Kept) / float64(max(1, len(main.Rates)))
	r.Stability = main.Stability
	r.P5 = main.P5
	r.Consistency = r.Scales[3].Stability
	// Distance terciles among complete 200 ms windows (ties stay together).
	var distances []float64
	for i := int(warmup / window); i < s.closed; i++ {
		if !s.bins[i].paused {
			distances = append(distances, s.bins[i].distance)
		}
	}
	slices.Sort(distances)
	for i := int(warmup / window); i < s.closed; i++ {
		b := s.bins[i]
		if b.paused {
			continue
		}
		k := 0
		if b.distance > quantile(distances, 2./3) {
			k = 2
		} else if b.distance > quantile(distances, 1./3) {
			k = 1
		}
		g := &r.Intensity[k]
		g.Windows++
		g.Reports += b.reports
		g.Distance += b.distance
	}
	return r
}

func (r *result) assess() {
	warn := func(low bool, msg string) {
		r.Reasons = append(r.Reasons, msg)
		if low {
			r.Confidence = "Low"
		} else if r.Confidence == "High" {
			r.Confidence = "Medium"
		}
	}
	if r.Status != complete {
		warn(true, r.Status)
	}
	if r.ReadErrors > 0 {
		warn(true, "Windows reported an input read error.")
	}
	if r.Other > 0 {
		warn(true, "Multiple mice detected. Use one mouse and repeat.")
	}
	if r.Excluded > 0 {
		warn(false, "Some events had no device ID or used absolute coordinates.")
	}
	if r.BatchRatio > .10 {
		warn(r.BatchRatio > .50, "Frequent batches limit short-interval measurements.")
	}
	if r.Buffered > r.Motion/4 {
		warn(r.Buffered > r.Motion*3/4, "Many events were read from the input queue.")
	}
	switch len(r.Interruptions) {
	case 0:
	case 1:
		warn(false, "One long gap of unknown origin. Repeat for confirmation.")
	default:
		warn(true, "Multiple long gaps. Run the test again.")
	}
	if r.Gaps > 0 {
		warn(r.Gaps >= 4, "Short gaps remain in the statistics.")
	}
	if r.Status == complete && (r.Active < targetWindows || r.Coverage < .75 || r.Scales[3].Kept < 6) {
		warn(true, "Insufficient coverage. Repeat with continuous motion.")
	}
	if n := r.Scales[2].Kept; r.Status == complete && r.Active*10 < n*9 {
		warn(r.Active*4 < n*3, "Too little sustained motion. Draw circles faster.")
	}
	if r.Motion > 0 && r.Zero > r.Motion/4 {
		warn(r.Zero > r.Motion, "Many reports contained no movement.")
	}
	if r.Confidence == "High" {
		r.Reasons = append(r.Reasons, "Sufficient motion. No quality warnings.")
	}
	if r.Confidence != "Low" && r.Motion > 0 {
		median := r.Scales[2].Median
		if r.MainMS == 50 {
			median = r.Scales[1].Median
		}
		p := preview(r.Hz, r.Stability, r.P5/max(1, median), r.Consistency)
		r.Preview = &p
	}
}
