package main

import (
	"math"
	"testing"
	"time"
)

func feed(s *session, t time.Time, d, step time.Duration) {
	for x := time.Duration(0); x < d; x += step {
		s.add(t.Add(x), 16, -2)
	}
}
func TestScoreRateAndPlateau(t *testing.T) {
	t0 := time.Unix(100, 0)
	for _, hz := range []int{125, 500, 1000, 4000, 8000} {
		s := newSession(t0)
		step := time.Second / time.Duration(hz)
		feed(s, t0, 4*time.Second, step)
		early := s.result(t0.Add(4 * time.Second))
		feed(s, t0.Add(4*time.Second), 6*time.Second, step)
		late := s.result(t0.Add(10 * time.Second))
		feed(s, t0.Add(10*time.Second), 5*time.Second, step)
		end := s.result(t0.Add(15 * time.Second))
		if !late.Valid || !late.Mature || math.Abs(late.Hz-float64(hz)) > .01 || early.Score >= late.Score || end.Score != late.Score || late.Score > 1000 {
			t.Errorf("%d Hz: %v %v %v", hz, early, late, end)
		}
	}
}
func TestIdleAndZeroMovement(t *testing.T) {
	t0 := time.Unix(100, 0)
	s := newSession(t0)
	for i := 0; i < 2500; i++ {
		s.add(t0.Add(time.Millisecond*time.Duration(i)), 0, 0)
	}
	if s.result(t0.Add(3*time.Second)).Score != 0 {
		t.Fatal("zero movement scored")
	}
	feed(s, t0, 5*time.Second, time.Millisecond)
	a := s.result(t0.Add(5 * time.Second))
	b := s.result(t0.Add(15 * time.Second))
	if a.Score != b.Score || b.Hz != 1000 || b.Mature {
		t.Fatal("idle inflated or penalized a score", a, b)
	}
	feed(s, t0.Add(15*time.Second), 5*time.Second, time.Millisecond)
	c := s.result(t0.Add(20 * time.Second))
	if c.Hz != 1000 || c.Score <= b.Score || s.breaks != 1 {
		t.Fatal("resumed motion was not handled", c)
	}
}
func TestUnstableScoresLower(t *testing.T) {
	t0 := time.Unix(100, 0)
	a := newSession(t0)
	b := newSession(t0)
	feed(a, t0, 12*time.Second, time.Millisecond)
	for i := 0; i < 60; i++ {
		step := time.Millisecond
		if i%4 == 0 {
			step = 2 * time.Millisecond
		}
		feed(b, t0.Add(time.Duration(i)*windowSize), windowSize, step)
	}
	ra, rb := a.result(t0.Add(12*time.Second)), b.result(t0.Add(12*time.Second))
	if rb.Score >= ra.Score || rb.Floor >= ra.Floor {
		t.Fatal("unstable result failed to score lower", ra, rb)
	}
}
func TestInsufficientAndBounds(t *testing.T) {
	t0 := time.Unix(100, 0)
	s := newSession(t0)
	feed(s, t0, time.Second, time.Millisecond)
	if r := s.result(t0.Add(time.Second)); r.Valid || r.Mature {
		t.Fatal("short sample marked valid")
	}
	s.add(t0.Add(time.Hour), 1, 1)
	if len(s.windows) > maxWindows {
		t.Fatal("session storage unbounded")
	}
}
