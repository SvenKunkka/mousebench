package main

import (
	"math"
	"slices"
)

type scale struct {
	MS                         int
	Rates                      []float64
	Median, P5, MAD, Stability float64
	LongestLowMS               int
}
type intensity struct {
	Windows, Reports int
	Distance         float64
}
type result struct {
	Protocol, Status, Confidence                                                                        string
	Reasons                                                                                             []string
	Device, Rows, Active, Motion, Zero, Other, Excluded, ReadErrors, Buffered, Grouped, Gaps, Intervals int
	ElapsedNS                                                                                           int64
	Hz, Stability, P5, Consistency, BatchRatio                                                          float64
	MainMS                                                                                              int
	Scales                                                                                              []scale
	Intensity                                                                                           [3]intensity
	Preview                                                                                             *int
}

func quantile(sorted []float64, q float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	p := float64(len(sorted)-1) * q
	i := int(p)
	return sorted[i] + (sorted[min(i+1, len(sorted)-1)]-sorted[i])*(p-float64(i))
}
func (a *scale) summarize() {
	if len(a.Rates) == 0 {
		return
	}
	v := slices.Clone(a.Rates)
	slices.Sort(v)
	a.Median = quantile(v, .5)
	a.P5 = quantile(v, .05)
	low := 0
	for i, hz := range a.Rates {
		v[i] = math.Abs(hz - a.Median)
		if hz > 0 && a.Median > 0 && v[i] <= max(1000/float64(a.MS), a.Median*.10) {
			a.Stability++
		}
		if hz == 0 || hz < .8*a.Median {
			low += a.MS
		} else {
			low = 0
		}
		a.LongestLowMS = max(low, a.LongestLowMS)
	}
	slices.Sort(v)
	a.MAD = quantile(v, .5)
	a.Stability /= float64(len(v))
}
func limit(x float64) float64 { return min(1, max(0, x)) }
func preview(hz, stable, floor, consistent float64) int {
	return int(math.Round(400*limit(math.Log2(max(hz, 1)/125)/6) + 300*limit(stable) + 200*limit(floor) + 100*limit(consistent)))
}

// Reprocess the original stream only after capture stops. Neither median nor
// activity determines whether a low window stays in the distribution.
func analyze(s *session) result {
	r := result{Protocol: protocol, Status: s.reason, Device: s.id, Rows: len(s.events), Active: s.active, ElapsedNS: int64(s.elapsed), ReadErrors: s.errors, Confidence: "高"}
	span := max(0, s.elapsed-warmup)
	for _, ms := range []int{10, 50, 200, 1000} {
		r.Scales = append(r.Scales, scale{MS: ms, Rates: make([]float64, int(span.Milliseconds())/ms)})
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
		r.Hz = float64(r.Motion) / span.Seconds()
	}
	r.BatchRatio = float64(r.Grouped) / float64(max(1, r.Motion))
	for i := range r.Scales {
		r.Scales[i].summarize()
	}
	main := r.Scales[1]
	if r.Scales[2].Median < 400 {
		main = r.Scales[2]
	}
	r.MainMS = main.MS
	r.Stability = main.Stability
	r.P5 = main.P5
	r.Consistency = r.Scales[3].Stability
	// Distance terciles among complete 200 ms windows (ties stay together).
	var distances []float64
	for i := int(warmup / window); i < s.closed; i++ {
		distances = append(distances, s.bins[i].distance)
	}
	slices.Sort(distances)
	for i := int(warmup / window); i < s.closed; i++ {
		b := s.bins[i]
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
			r.Confidence = "低"
		} else if r.Confidence == "高" {
			r.Confidence = "中"
		}
	}
	if r.Status != complete {
		warn(true, r.Status)
	}
	if r.ReadErrors > 0 {
		warn(true, "系统读取异常")
	}
	if r.Other > 0 {
		warn(true, "出现其他鼠标输入，请只用一只鼠标")
	}
	if r.Excluded > 0 {
		warn(false, "含无法归属或绝对坐标输入")
	}
	if r.BatchRatio > .10 {
		warn(r.BatchRatio > .50, "批量读取较多，短间隔不确定")
	}
	if r.Buffered > r.Motion/4 {
		warn(r.Buffered > r.Motion*3/4, "队列中待取的输入较多")
	}
	if r.Gaps > 0 {
		warn(r.Gaps >= 4, "有运动中断，可能停手或系统延迟")
	}
	if n := len(r.Scales[2].Rates); r.Status == complete && r.Active*10 < n*9 {
		warn(r.Active*4 < n*3, "持续运动不足，请加快画圈")
	}
	if r.Motion > 0 && r.Zero > r.Motion/4 {
		warn(r.Zero > r.Motion, "零移动较多")
	}
	if r.Confidence == "高" {
		r.Reasons = append(r.Reasons, "运动充分，未触发质量警告")
	}
	if r.Confidence != "低" && r.Motion > 0 {
		median := r.Scales[2].Median
		if r.MainMS == 50 {
			median = r.Scales[1].Median
		}
		p := preview(r.Hz, r.Stability, r.P5/max(1, median), r.Consistency)
		r.Preview = &p
	}
}
