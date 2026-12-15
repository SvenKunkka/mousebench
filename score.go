package main

import (
	"math/bits"
	"time"
)

// Independent motion clocks govern completion only. quality.js reads every
// report again, without filtering bins by speed or by this activity test.
type bin struct {
	paused   bool
	reports  int
	distance float64
	quarters uint8
}
type track struct {
	bins           [deadline / window]bin
	closed, active int
	lastMotion     time.Duration
}

func (b bin) enough() bool {
	return !b.paused && b.reports >= 8 && b.distance >= 16 && bits.OnesCount8(b.quarters) >= 3
}
func (t *track) pause(d time.Duration) {
	last := max(warmup, t.lastMotion)
	if d-last < longGap {
		return
	}
	for i := int(last / window); i < int((d+window-1)/window); i++ {
		if i < t.closed && t.bins[i].enough() {
			t.active--
		}
		t.bins[i].paused = true
	}
}
func (t *track) advance(d time.Duration) {
	t.pause(d)
	for t.closed < int(d/window) {
		i := t.closed
		t.closed++
		if time.Duration(i)*window >= warmup && t.bins[i].enough() {
			t.active++
		}
	}
}
func (t *track) observe(d time.Duration, distance float64) {
	if d >= warmup {
		t.pause(d)
		t.lastMotion = d
	}
	b := &t.bins[d/window]
	b.reports++
	b.distance += distance
	b.quarters |= 1 << (d % window / (window / 4))
}
