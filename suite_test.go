package main

import (
	"math"
	"testing"
	"time"
)

func clickRun(c *clicks, epoch time.Time, extra int) {
	for i := 0; i < clicksPerSide*2; i++ {
		tm := epoch.Add(time.Duration(i) * time.Second)
		down := uint16(1)
		if i >= clicksPerSide {
			down = 4
		}
		c.observe(tm, down)
		c.observe(tm.Add(50*time.Millisecond), down*2)
		if i == extra {
			c.observe(tm.Add(100*time.Millisecond), down)
			c.observe(tm.Add(150*time.Millisecond), down*2)
		}
		c.tick(tm.Add(350 * time.Millisecond))
	}
}
func guided(t *testing.T, noisy bool) tracker {
	e := time.Unix(100, 0)
	tr := tracker{}
	if ch, _ := tr.hit(1); ch {
		t.Fatal("wrong initial target accepted")
	}
	tr.hit(0)
	for k := 0; k < sweepCount; k++ {
		var dx int32 = 15
		if k%2 != 0 {
			dx = -15
		}
		for i := 0; i < 80; i++ {
			x, y := dx, int32(0)
			if noisy {
				if i%8 == 3 {
					x = -x
				}
				if i < 40 {
					y = 9
				} else {
					y = -9
				}
			}
			tr.move(e.Add(time.Duration(k*1000+i*5)*time.Millisecond), x, y)
		}
		if c, a := tr.hit((k + 1) % 2); !c || !a {
			t.Fatal("valid sweep rejected", k)
		}
	}
	return tr
}
func TestSuiteGatingAndWeights(t *testing.T) {
	epoch := time.Unix(100, 0)
	tr := guided(t, false)
	b := clicks{}
	r := reading{Mature: true, Score: 800}
	if gradeSuite(r, tr, b).Valid {
		t.Fatal("without button result should not issue a composite")
	}
	clickRun(&b, epoch, -1)
	d := gradeSuite(r, tr, b)
	if !d.Valid || d.Total != 920 || d.PollPoints != 320 || d.TrackingPoints != 350 || d.ButtonPoints != 250 {
		t.Fatalf("%+v", d)
	}
}
func TestPathAndClicksDetectDifferences(t *testing.T) {
	epoch := time.Unix(100, 0)
	dirty := guided(t, true)
	d := dirty.grade()
	if !d.Valid || d.Subscore >= 90 || d.MedianBacktrack < .1 || d.MedianDeviation <= 0 {
		t.Fatalf("%+v", d)
	}
	b := clicks{}
	clickRun(&b, epoch, clicksPerSide+2)
	a := b.grade()
	if !a.Valid || a.Extra[1] != 1 || a.Clean[1] != clicksPerSide-1 || math.Abs(a.Subscore-93.75) > 1e-6 {
		t.Fatalf("%+v", a)
	}
}
func TestQuickPollNeedsStability(t *testing.T) {
	epoch := time.Unix(100, 0)
	s := newSession(epoch)
	feed(s, epoch, 4500*time.Millisecond, time.Millisecond)
	base := s.result(epoch.Add(4500 * time.Millisecond))
	q := quickPoll(base)
	if !q.EarlyStable || !q.Mature || q.Score <= base.Score {
		t.Fatal(q)
	}
	base.HzSeries[len(base.HzSeries)-8] = -1
	if quickPoll(base).Mature {
		t.Fatal("gap treated as stable")
	}
}
func TestNoClicksAndNoMouseNotScored(t *testing.T) {
	c := clicks{}
	epoch := time.Unix(100, 0)
	c.observe(epoch, 4)
	c.observe(epoch.Add(time.Millisecond), 8)
	if c.tick(epoch.Add(time.Second)) || c.grade().Valid {
		t.Fatal("wrong button or no click was counted")
	}
	c.observe(epoch, 1)
	c.tick(epoch.Add(time.Second))
	if c.Incomplete[0] != 1 || c.Clean[0] != 0 {
		t.Fatalf("%+v", c)
	}
	q := tracker{}
	q.hit(0)
	_, accepted := q.hit(1)
	if accepted || q.grade().Valid {
		t.Fatal("raw movement needed")
	}
}
