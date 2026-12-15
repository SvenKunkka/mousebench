package main

import (
	"math"
	"testing"
	"time"
)

func feed(s *session, from, to time.Duration, hz, n int) {
	for d := from; d < to; d += time.Second / time.Duration(hz) {
		angle := d.Seconds() * math.Pi * 3
		for i := 1; i <= n; i++ {
			s.batch++
			s.add(d, uintptr(i), event{Batch: s.batch, Size: 1, DX: int32(math.Round(4 * math.Cos(angle))), DY: int32(math.Round(4 * math.Sin(angle)))})
		}
	}
}
func fixed(hz, n int) *session {
	s := newSession(time.Time{})
	if n > 1 {
		s.mode = multi
	}
	feed(s, 0, 9*time.Second, hz, n)
	s.advance(9 * time.Second)
	return s
}
func TestFixed(t *testing.T) {
	for _, hz := range []int{125, 250, 500, 1000, 2000, 4000, 8000} {
		s := fixed(hz, 1)
		if s.reason != complete || s.primary().active != 40 || len(s.events) != 9*hz {
			t.Fatal(hz)
		}
	}
}
func TestMakeup(t *testing.T) {
	s := newSession(time.Time{})
	feed(s, 0, 3*time.Second, 1000, 1)
	s.advance(3 * time.Second)
	s.advance(3400 * time.Millisecond)
	s.advance(3800 * time.Millisecond)
	if s.primary().active != 9 {
		t.Fatal("boundary retraction", s.primary().active)
	}
	feed(s, 4*time.Second, 11*time.Second, 1000, 1)
	if s.elapsed != 10200*time.Millisecond || s.primary().active != 40 {
		t.Fatal(s.elapsed)
	}
}
func TestLockAndMakeup(t *testing.T) {
	s := newSession(time.Time{})
	s.mode = multi
	s.add(0, 42, event{DX: 1})
	feed(s, time.Millisecond, 2*time.Second, 1000, 1)
	feed(s, 2*time.Second, 11*time.Second, 1000, 2)
	if s.selected != 1 || s.id != 2 || s.tracks[0].movements != 1 || s.tracks[2].active != 40 || s.elapsed != 10*time.Second {
		t.Fatal(s.id, s.elapsed)
	}
}
func TestTimeout(t *testing.T) {
	s := newSession(time.Time{})
	feed(s, 0, deadline, 20, 1)
	s.advance(deadline)
	if s.reason != timeout || len(s.events) != 400 {
		t.Fatal(s.reason)
	}
}
func TestLoad(t *testing.T) {
	start := time.Now()
	s := fixed(8000, 8)
	if len(s.events) != 576000 || s.reason != complete {
		t.Fatal(len(s.events))
	}
	for _, d := range s.tracks {
		if d.active != 40 || d.movements != 72000 {
			t.Fatal(d.id)
		}
	}
	t.Logf("Synthetic 8 x 8000 Hz, 576000 injected events in %s (capture logic only)", time.Since(start))
}
