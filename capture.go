package main

import (
	"math"
	"math/bits"
	"time"
)

const (
	protocol      = "MB-MOTION-v2"
	longGap       = 300 * time.Millisecond
	warmup        = time.Second
	window        = 200 * time.Millisecond
	targetWindows = 40
	deadline      = 15 * time.Second
	appTitle      = "MouseBench Motion 1.1 for Windows"
	complete      = "Complete"
	timeout       = "Time limit reached. Keep moving and try again."
)

type event struct {
	At                  time.Duration
	Device, Batch, Size int
	Flags               uint16
	Buffered            bool
	Buttons, RawButtons uint32
	DX, DY              int32
	X, Y                int64
	Distance            float64
}

func (e event) moving() bool       { return e.DX != 0 || e.DY != 0 }
func (e event) usable(id int) bool { return id != 0 && e.Device == id && e.Flags&1 == 0 && e.moving() }

type device struct {
	id   int
	x, y int64
}
type session struct {
	start               time.Time
	selected            uintptr
	id, batch, errors   int
	devices             map[uintptr]*device
	events              []event
	elapsed, lastMotion time.Duration
	replay              bool
	reason              string
	closed, active      int
	bins                [deadline / window]bin
}

type bin struct {
	paused   bool
	reports  int
	distance float64
	quarters uint8
}

func (b bin) enough() bool {
	return !b.paused && b.reports >= 8 && b.distance >= 16 && bits.OnesCount8(b.quarters) >= 3
}

func newSession(start time.Time) *session {
	return &session{start: start, lastMotion: warmup, devices: make(map[uintptr]*device), events: make([]event, 0, 120000)}
}

// Advance before accepting a batch. All windows are half-open, including
// empty ones. A late gap may invalidate an already credited boundary bin.
// Retract it only once and never compress the observation timeline.
func (s *session) advance(d time.Duration) bool {
	if s.reason != "" {
		return true
	}
	d = min(d, deadline)
	if d-s.lastMotion >= longGap {
		for i := int(s.lastMotion / window); i < int((d+window-1)/window); i++ {
			if i < s.closed && s.bins[i].enough() {
				s.active--
			}
			s.bins[i].paused = true
		}
	}
	for s.closed < int(d/window) {
		i := s.closed
		s.closed++
		if time.Duration(i)*window >= warmup && s.bins[i].enough() {
			s.active++
		}
		if !s.replay && s.active == targetWindows {
			s.elapsed = time.Duration(s.closed) * window
			s.reason = complete
			return true
		}
	}
	s.elapsed = min(d, deadline)
	if d >= deadline {
		s.reason = timeout
	}
	return s.reason != ""
}

func (s *session) add(d time.Duration, key uintptr, e event) {
	if s.advance(d) {
		return
	}
	e.At = d
	if key != 0 {
		dev := s.devices[key]
		if dev == nil {
			dev = &device{id: len(s.devices) + 1}
			s.devices[key] = dev
		}
		e.Device = dev.id
		if e.Flags&1 == 0 {
			dev.x += int64(e.DX)
			dev.y += int64(e.DY)
			e.Distance = math.Hypot(float64(e.DX), float64(e.DY))
			if s.selected == 0 && e.moving() {
				s.selected = key
				s.id = dev.id
			}
		}
		e.X, e.Y = dev.x, dev.y
	}
	s.appendEvent(e)
}

func (s *session) appendEvent(e event) {
	d := e.At
	s.events = append(s.events, e)
	if e.usable(s.id) {
		if d >= warmup {
			s.lastMotion = d
		}
		b := &s.bins[d/window]
		b.reports++
		b.distance += e.Distance
		b.quarters |= 1 << (d % window / (window / 4))
	}
}
