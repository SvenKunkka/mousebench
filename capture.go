package main

import (
	"math"

	"time"
)

const (
	quick         = "Quick Test"
	multi         = "Multi-Mouse Test"
	benchmark     = "Benchmark"
	protocol      = "MB-MOTION-v3"
	longGap       = 300 * time.Millisecond
	warmup        = time.Second
	window        = 200 * time.Millisecond
	targetWindows = 40
	deadline      = 20 * time.Second
	appTitle      = "MouseBench Motion 1.3 for Windows"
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
	track
	movements int
	tags      string
}
type session struct {
	start             time.Time
	mode              string
	selected          uintptr
	id, batch, errors int
	devices           map[uintptr]*device
	tracks            []*device
	events            []event
	elapsed           time.Duration
	reason            string
	notices           []string
}

func newSession(start time.Time) *session {
	return &session{start: start, mode: quick, devices: make(map[uintptr]*device), events: make([]event, 0, 90000)}
}
func (s *session) register(key uintptr, tags string) *device {
	if dev := s.devices[key]; dev != nil {
		return dev
	}
	dev := &device{id: len(s.tracks) + 1, tags: tags}
	s.devices[key] = dev
	s.tracks = append(s.tracks, dev)
	return dev
}
func (s *session) lock(key uintptr, d *device) {
	if s.id == 0 {
		s.selected = key
		s.id = d.id
	}
}
func (s *session) primary() *device {
	if s.id == 0 {
		return nil
	}
	return s.tracks[s.id-1]
}
func (s *session) advance(d time.Duration) bool {
	if s.reason != "" {
		return true
	}
	d = min(deadline, d)
	// Only revisit clocks at a window edge or on the timer, never once per HID packet.
	if d/window != s.elapsed/window || d >= deadline {
		if s.id == 0 && d >= warmup {
			var best int
			for key, v := range s.devices {
				if v.movements > best {
					best = v.movements
					s.selected = key
					s.id = v.id
				}
			}
		}
		for _, v := range s.tracks {
			v.advance(d)
		}
		ready := s.primary() != nil && s.primary().active >= targetWindows
		if s.mode == multi {
			for _, v := range s.tracks {
				if v.active > 0 && v.active < targetWindows {
					ready = false
				}
			}
		}
		if ready {
			s.elapsed = d / window * window
			s.reason = complete
			return true
		}
	}
	s.elapsed = d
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
		dev := s.register(key, "")
		e.Device = dev.id
		if e.Flags&1 == 0 {
			dev.x += int64(e.DX)
			dev.y += int64(e.DY)
			e.Distance = math.Hypot(float64(e.DX), float64(e.DY))
			if e.moving() {
				dev.movements++
				if dev.movements >= 8 || d >= warmup {
					s.lock(key, dev)
				}
				dev.observe(d, e.Distance)
			}
		}
		e.X, e.Y = dev.x, dev.y
	}
	s.events = append(s.events, e)
}
