package main

import (
	"math"
	"testing"
	"time"
)

func feed(s *session, from, to time.Duration, hz int) {
	for d := from; d < to; d += time.Second / time.Duration(hz) {
		s.batch++
		angle := d.Seconds() * math.Pi * 3
		s.add(d, 17, event{Batch: s.batch, Size: 1, DX: int32(math.Round(4 * math.Cos(angle))), DY: int32(math.Round(4 * math.Sin(angle)))})
	}
}
func fixed(hz int) *session {
	s := newSession(time.Time{})
	feed(s, 0, 9*time.Second, hz)
	s.advance(9 * time.Second)
	return s
}
func TestFixed(t *testing.T) {
	for _, hz := range []int{125, 250, 500, 1000, 2000, 4000, 8000} {
		s := fixed(hz)
		r := analyze(s)
		r.assess()
		if r.Hz != float64(hz) || r.Status != complete || r.Stability != 1 || r.P5 != r.Hz || r.Motion != 8*hz || r.Rows != 9*hz || r.Preview == nil || r.Confidence != "High" || (r.MainMS == 200) != (hz < 400) {
			t.Fatalf("%d Hz %+v", hz, r)
		}
		for i, a := range r.Scales {
			if len(a.Rates) != []int{800, 160, 40, 8}[i] {
				t.Fatal(a)
			}
		}
	}
}
func TestSinglePauseAndMakeup(t *testing.T) {
	for _, hz := range []int{125, 250, 400, 500, 1000, 4000, 8000} {
		s := newSession(time.Time{})
		feed(s, 0, 3*time.Second, hz)
		s.advance(3 * time.Second)
		before := s.active
		s.advance(3400 * time.Millisecond)
		if s.active != before-1 {
			t.Fatal("boundary bin not retracted", s.active, before)
		}
		s.advance(3800 * time.Millisecond)
		if s.active != before-1 {
			t.Fatal("same boundary retracted twice")
		}
		feed(s, 4*time.Second, 11*time.Second, hz)
		d, err := process(s)
		r := d.Summary
		baseline := analyze(fixed(hz))
		baseline.assess()
		if err != nil || len(r.Interruptions) != 1 || r.Gaps != 0 || r.Hz != float64(hz) || r.FullHz >= r.Hz || r.P5 != r.Hz || r.Stability != 1 || r.Consistency != 1 || s.elapsed != 10200*time.Millisecond || r.Active != 40 || r.Confidence != "Medium" || r.Preview == nil || *r.Preview != *baseline.Preview {
			t.Fatalf("makeup hz=%d full=%f mean=%f active=%d duration=%v", hz, r.FullHz, r.Hz, r.Active, s.elapsed)
		}
	}
}
func TestRetainRealVariation(t *testing.T) {
	s := newSession(time.Time{})
	for i := 0; i < 45; i++ {
		feed(s, time.Duration(i)*window, time.Duration(i+1)*window, []int{500, 1000, 1500}[i%3])
	}
	s.advance(9 * time.Second)
	r := analyze(s)
	if r.Stability > .5 || r.Scales[1].MAD != 500 || r.P5 != 500 || r.Intensity[2].Windows == 0 {
		t.Fatal(r)
	}
}
func TestSlowAndTimeout(t *testing.T) {
	for _, hz := range []int{0, 20} {
		s := newSession(time.Time{})
		if hz > 0 {
			feed(s, 0, deadline, hz)
		}
		if s.advance(deadline-time.Nanosecond) || !s.advance(deadline) {
			t.Fatal("deadline")
		}
		d, err := process(s)
		if err != nil || s.reason != timeout || d.Summary.Preview != nil || d.Summary.Confidence != "Low" || len(s.events) != 15*hz {
			t.Fatal(err, d.Summary)
		}
	}
}
func TestScoreBounds(t *testing.T) {
	if preview(125, 0, 0, 0) != 0 || preview(8000, 1, 1, 1) != 1000 || preview(16000, 2, 3, 4) != 1000 || preview(0, -1, -1, -1) != 0 || preview(1000, 1, .5, 0) != 600 {
		t.Fatal("score bounds or weights")
	}
	s := fixed(1000)
	r := analyze(s)
	r.Gaps = 1
	r.assess()
	if r.Confidence != "Medium" || r.Preview == nil || *r.Preview != 800 {
		t.Fatal("confidence scaled preview")
	}
}

func TestThresholdAndPartialBoundaries(t *testing.T) {
	for _, gap := range []time.Duration{62 * time.Millisecond, longGap - 1, longGap, longGap + 1} {
		s := newSession(time.Time{})
		feed(s, 0, 2290*time.Millisecond, 1000)
		feed(s, 2289*time.Millisecond+gap, 11*time.Second, 1000)
		d, err := process(s)
		if err != nil {
			t.Fatal(err)
		}
		r := d.Summary
		if gap < longGap {
			if r.Gaps != 1 || len(r.Interruptions) != 0 || r.Hz >= 1000 || r.Stability == 1 || r.Coverage != 1 {
				t.Fatal("short dip lost", gap)
			}
		} else if len(r.Interruptions) != 1 || r.Hz != 1000 || r.Gaps != 0 {
			t.Fatal("threshold", gap)
		}
	}
	a := scale{MS: 50, Rates: []float64{1000, 0, 11, 0, 0, 0, 15, 0, 1000, 1000, 1000, 1000, 1000}}
	a.summarize([]interruption{{105000000, 349000000}})
	if a.Kept != 8 || !a.Omit[2] || !a.Omit[6] || a.LongestLowMS != 50 || a.Rates[2] != 11 {
		t.Fatal("boundary or segment join", a)
	}
}
func TestInvalidSessions(t *testing.T) {
	for _, kind := range []string{"multiple", "coverage", "read", "timeout", "mixed", "incomplete"} {
		s := newSession(time.Time{})
		feed(s, 0, 2*time.Second, 1000)
		switch kind {
		case "multiple":
			feed(s, 2600*time.Millisecond, 5*time.Second, 1000)
			feed(s, 6*time.Second, deadline, 1000)
		case "coverage":
			feed(s, 6*time.Second, deadline, 1000)
		case "read":
			s.errors = 1
			feed(s, 2*time.Second, deadline, 1000)
		case "timeout":
			s.advance(deadline)
		case "mixed":
			s.add(2*time.Second, 42, event{DX: 2, Size: 1})
			feed(s, 2*time.Second, deadline, 1000)
		case "incomplete":
			s.replay = true
			s.advance(9 * time.Second)
			s.reason = complete
		}
		r := analyze(s)
		r.assess()
		if r.Preview != nil || r.Confidence != "Low" {
			t.Fatal(kind)
		}
		if kind == "multiple" && len(r.Interruptions) != 2 {
			t.Fatal("missing gap")
		}
		if kind == "timeout" && (r.Status != timeout || len(r.Interruptions) != 1 || r.Interruptions[0].EndNS != int64(deadline-warmup)) {
			t.Fatal("open-ended gap")
		}
	}
}
