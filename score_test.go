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
		if r.Hz != float64(hz) || r.Status != complete || r.Stability != 1 || r.P5 != r.Hz || r.Motion != 8*hz || r.Rows != 9*hz || r.Preview == nil || r.Confidence != "高" || (r.MainMS == 200) != (hz < 400) {
			t.Fatalf("%d Hz %+v", hz, r)
		}
		for i, a := range r.Scales {
			if len(a.Rates) != []int{800, 160, 40, 8}[i] {
				t.Fatal(a)
			}
		}
	}
}
func TestPauseAndVariation(t *testing.T) {
	s := newSession(time.Time{})
	feed(s, 0, 3*time.Second, 1000)
	feed(s, 4*time.Second, 10*time.Second, 1000)
	s.advance(10 * time.Second)
	d, err := process(s)
	r := d.Summary
	if err != nil || r.Gaps != 1 || r.Scales[1].LongestLowMS != 1000 || r.P5 != 0 || r.Hz >= 900 || s.elapsed != 10*time.Second || r.Active != 40 {
		t.Fatal(err, r)
	}
	s = newSession(time.Time{})
	for i := 0; i < 45; i++ {
		feed(s, time.Duration(i)*window, time.Duration(i+1)*window, []int{500, 1000, 1500}[i%3])
	}
	s.advance(9 * time.Second)
	r = analyze(s)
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
		if err != nil || s.reason != timeout || d.Summary.Preview != nil || d.Summary.Confidence != "低" || len(s.events) != 15*hz {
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
	if r.Confidence != "中" || r.Preview == nil || *r.Preview != 800 {
		t.Fatal("confidence scaled preview")
	}
}
