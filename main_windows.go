package main

import (
	"fmt"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

const (
	wmDestroy           = 2
	wmSize              = 5
	wmKillFocus         = 8
	wmPaint             = 15
	wmErase             = 20
	wmKeyDown           = 256
	wmInputDeviceChange = 254
	wmInput             = 255
	wmTimer             = 275
	wmReportReady       = 0x8001
	wmLeftDown          = 513

	wmDpiChanged = 0x02e0
)

var (
	state       string
	record      *session
	paper       handle
	sample      raw
	batch       [8192]uint64
	engineReady bool
	notice      string

	liveHz, progress, elapsed int
	prompt                    string
	ink                       = rgb(25, 28, 26)
	quiet                     = rgb(85, 93, 86)
	bg                        = rgb(245, 243, 238)
	green                     = rgb(35, 93, 72)
)

func main() {
	runtime.LockOSThread()
	if setDPI.Find() == nil {
		if v, _, _ := setDPI.Call(^uintptr(3)); v == 0 {
			setLegacyDPI.Call()
		}
	} else {
		setLegacyDPI.Call()
	}
	instance, _, _ := module.Call(0)
	cursor, _, _ := loadCursor.Call(0, 32512)
	paper, _, _ = newBrush.Call(bg)
	class := ws("MouseBenchNativeV1")
	c := wndClass{Proc: syscall.NewCallback(windowProc), Instance: instance, Cursor: cursor, Bk: paper, Class: class}
	cls, _, _ := regClass.Call(uintptr(unsafe.Pointer(&c)))
	if cls == 0 {
		fail("Could not register the application window.")
		return
	}
	// Large enough to move naturally; in-window capture has no global hook.
	hwnd, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(ws(appTitle))), 0x00cf0000, 0x80000000, 0x80000000, 880, 590, 0, 0, instance, 0)
	if hwnd == 0 {
		fail("Could not open MouseBench Motion.")
		return
	}

	target := rawDevice{Page: 1, Usage: 2, Flags: 0x2000, Target: hwnd} // RIDEV_DEVNOTIFY; foreground only
	ok, _, _ := registerRaw.Call(uintptr(unsafe.Pointer(&target)), 1, unsafe.Sizeof(target))
	engineReady = ok != 0
	if !engineReady {
		state = "error"
		notice = "Mouse input unavailable. Restart the app."
	}
	refreshDevices()
	showWindow.Call(hwnd, 5)
	updateWindow.Call(hwnd)
	var m message
	for {
		rc, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(rc) <= 0 {
			break
		}
		translateMessage.Call(uintptr(unsafe.Pointer(&m)))
		dispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	deleteObj.Call(paper)
}
func fail(s string) {
	messageBox.Call(0, uintptr(unsafe.Pointer(ws(s))), uintptr(unsafe.Pointer(ws(appTitle))), 0x10)
}
func dirty(h handle) { invalidate.Call(h, 0, 0) }

type saved struct {
	path, reason string
	err          error
}

var ready = make(chan saved, 1)

// All native capture paths run on the window thread. One QPC read per
// direct message or buffer preserves the host clock without splitting batches.
var (
	counter                             = kernel.NewProc("QueryPerformanceCounter")
	frequency                           = kernel.NewProc("QueryPerformanceFrequency")
	counterStart, counterHz, counterNow int64
)

func resetClock() {
	frequency.Call(uintptr(unsafe.Pointer(&counterHz)))
	counter.Call(uintptr(unsafe.Pointer(&counterStart)))
}

func captureTime(s *session) time.Duration {
	if counterHz <= 0 {
		return time.Since(s.start)
	}
	counter.Call(uintptr(unsafe.Pointer(&counterNow)))
	ticks := counterNow - counterStart
	return time.Duration(float64(ticks) * float64(time.Second) / float64(counterHz))
}

func start(h handle, mode string, key uintptr) {
	if !engineReady || state == "run" || state == "saving" {
		return
	}
	record = newSession(time.Now())
	record.mode = mode
	resetClock()
	if key != 0 {
		record.lock(key, record.register(key, tagsFor(key)))
	}
	if mode == multi {
		record.events = make([]event, 0, 360000)
	}
	liveHz, progress, elapsed = 0, 0, 0
	prompt = "Warm up with steady circles"
	state = "run"
	capture.Call(h)
	if id, _, _ := setTimer.Call(h, 1, 100, 0); id == 0 {
		finish(h, "Timer unavailable.")
	}
	dirty(h)
}
func finish(h handle, reason string) {
	if state != "run" {
		return
	}
	state = "saving"
	killTimer.Call(h, 1)
	if owner, _, _ := getCapture.Call(); owner == h {
		release.Call()
	}
	s := record
	record = nil
	if reason != "" {
		s.advance(captureTime(s))
		s.reason = reason
	}
	for key, d := range s.devices {
		if d.tags == "" {
			d.tags = tagsFor(key)
		}
	}
	rounds = append(rounds, s)
	if s.mode == benchmark && len(rounds) < 3 && (s.reason == complete || s.reason == timeout) && s.selected != 0 {
		start(h, benchmark, s.selected)
		return
	}
	run := rounds
	dirty(h)
	// Ownership transfers once. Encoding and disk I/O never run in WM_INPUT.
	go func() {
		dir, err := reportDir()
		var path string
		if err == nil {
			path, err = saveReport(dir, run...)
		}
		ready <- saved{path, s.reason, err}
		postMessage.Call(h, wmReportReady, 0, 0)
	}()
}
func showResult(h handle) {
	// A posted message alone must never block the UI.
	var r saved
	select {
	case r = <-ready:
	default:
		return
	}
	state = "done"
	rounds = nil
	notice = r.reason
	if r.err != nil {
		notice = "Cannot save the report. Check Downloads permissions."
	} else if r.reason == complete || r.reason == timeout {
		code, _, _ := shellExecute.Call(h, uintptr(unsafe.Pointer(ws("open"))), uintptr(unsafe.Pointer(ws(r.path))), 0, 0, 1)
		if code <= 32 {
			notice = "Open the HTML report in Downloads / MouseBench."
		}
	} else {
		notice += " Saved in Downloads / MouseBench."
	}
	dirty(h)
}
func noteRaw(d time.Duration, r *raw, size int, buffered bool) {
	if r.H.Kind != 0 {
		return
	}
	if r.H.Size < uint32(unsafe.Sizeof(raw{})) {
		record.errors++
		return
	}
	m := r.Mouse
	record.add(d, r.H.Device, event{Batch: record.batch, Size: size, Buffered: buffered, Flags: m.Flags, Buttons: m.Buttons, RawButtons: m.RawButtons, DX: m.X, DY: m.Y})
}
func receive(l uintptr) {
	size := uint32(unsafe.Sizeof(sample))
	n, _, _ := getRaw.Call(l, 0x10000003, uintptr(unsafe.Pointer(&sample)), uintptr(unsafe.Pointer(&size)), unsafe.Sizeof(rawHeader{}))
	if uint32(n) != 0xffffffff && n >= unsafe.Sizeof(sample) {
		record.batch++
		noteRaw(captureTime(record), &sample, 1, false)
	} else {
		record.errors++
	}
	for i := 0; i < 4 && record.reason == ""; i++ {
		size = uint32(unsafe.Sizeof(batch))
		n, _, _ = bufferRaw.Call(uintptr(unsafe.Pointer(&batch[0])), uintptr(unsafe.Pointer(&size)), unsafe.Sizeof(rawHeader{}))
		if n == 0 {
			break
		}
		if uint32(n) == 0xffffffff {
			record.errors++
			break
		}
		d := captureTime(record)
		record.batch++
		data := unsafe.Slice((*byte)(unsafe.Pointer(&batch[0])), int(unsafe.Sizeof(batch)))
		for k, off := uintptr(0), 0; k < n; k++ {
			if len(data)-off < int(unsafe.Sizeof(rawHeader{})) {
				record.errors++
				break
			}
			hdr := (*rawHeader)(unsafe.Pointer(&data[off]))
			length := int(hdr.Size)
			if length < int(unsafe.Sizeof(rawHeader{})) || length > len(data)-off {
				record.errors++
				break
			}
			if hdr.Kind == 0 {
				if length >= int(unsafe.Sizeof(raw{})) {
					noteRaw(d, (*raw)(unsafe.Pointer(&data[off])), int(n), true)
				} else {
					record.errors++
				}
			}
			off += (length + 7) &^ 7
		}
	}
}
func tick(h handle) {
	if record.advance(captureTime(record)) {
		finish(h, "")
		return
	}
	elapsed = int(record.elapsed / time.Second)
	dev := record.primary()
	if dev == nil {
		prompt = "Move your primary mouse to lock it"
		dirty(h)
		return
	}
	n := dev.closed
	if n > 0 {
		b := dev.bins[n-1]
		liveHz = b.reports * 5
		switch {
		case record.elapsed < warmup:
			prompt = "Warm up with steady circles"
		case record.elapsed-dev.lastMotion >= longGap:
			prompt = "Paused. Resume drawing circles."
		case !b.enough():
			prompt = "Draw larger circles a little faster"
		default:
			prompt = fmt.Sprintf("Steady motion   ·   %.0f counts/s", b.distance*5)
			if n >= 2 && dev.bins[n-2].paused {
				prompt = "Motion resumed. Keep circling."
			}
		}
	}
	progress = dev.active
	if record.mode != multi && record.elapsed >= warmup {
		for _, other := range record.tracks {
			if other != dev && other.lastMotion >= warmup && record.elapsed-other.lastMotion < longGap {
				prompt = fmt.Sprintf("D%d also moved. Use D%d alone.", other.id, dev.id)
				break
			}
		}
	}
	if record.mode == multi {
		for _, d := range record.tracks {
			if d.active > 0 && d.active < progress {
				progress = d.active
				prompt = fmt.Sprintf("Keep all mice moving. D%d needs more motion.", d.id)
			}
		}
	}
	dirty(h)
}
func windowProc(h handle, m uint32, w, l uintptr) uintptr {
	switch m {
	case wmDestroy:
		quit.Call(0)
		return 0
	case wmErase:
		return 1
	case wmSize, wmDpiChanged:
		dirty(h)
	case wmPaint:
		paintWindow(h)
		return 0
	case wmLeftDown:
		handleChoice(h, int32(int16(l>>16)))
		return 0
	case wmKeyDown:
		if state != "run" && state != "saving" && engineReady && l&(1<<30) == 0 {
			if w == 'D' {
				nextDevice()
				dirty(h)
				return 0
			}
			if !missing && (w == 13 || w == 'Q' || w == 'M' || w == 'B') {
				rounds = nil
				mode := quick
				if w == 'M' {
					mode = multi
				} else if w == 'B' {
					mode = benchmark
				}
				start(h, mode, chosen)
				return 0
			}
		}
		if w == 27 {
			finish(h, "Canceled.")
			return 0
		}
	case wmKillFocus:
		finish(h, "Window lost focus.")
	case wmInputDeviceChange:
		deviceChange(h, w, l)
	case wmInput:
		if state == "run" {
			receive(l)
			if record.reason != "" {
				finish(h, "")
			}
		}
	case wmTimer:
		if state == "run" && w == 1 {
			tick(h)
		}
		return 0
	case wmReportReady:
		showResult(h)
		return 0
	}
	a, _, _ := defWindow.Call(h, uintptr(m), w, l)
	return a
}
func font(size, weight int32) handle {
	f, _, _ := newFont.Call(i32(-size), 0, 0, 0, i32(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(ws("Segoe UI"))))
	return f
}
func text(h handle, s string, r rect, flags uint32, size, weight int32, col uintptr) {
	f := font(size, weight)
	old, _, _ := selectObj.Call(h, f)
	textColor.Call(h, col)
	bkMode.Call(h, 1)
	drawText.Call(h, uintptr(unsafe.Pointer(ws(s))), ^uintptr(0), uintptr(unsafe.Pointer(&r)), uintptr(flags|0x800))
	if old != 0 {
		selectObj.Call(h, old)
	}
	if f != 0 {
		deleteObj.Call(f)
	}
}
func paintWindow(h handle) {
	var p paint
	dc, _, _ := beginPaint.Call(h, uintptr(unsafe.Pointer(&p)))
	defer endPaint.Call(h, uintptr(unsafe.Pointer(&p)))
	var r rect
	getClient.Call(h, uintptr(unsafe.Pointer(&r)))
	fillRect.Call(dc, uintptr(unsafe.Pointer(&r)), paper)
	const center = 0x25 // SINGLELINE|VCENTER|CENTER

	line := func(str string, offset, size int32, color uintptr) {
		area := r
		area.Top += offset
		area.Bottom += offset
		// Leave room for the longer English prompts when the window is resized.
		fit := (r.Right - 24) * 10 / max(1, int32(len([]rune(str)))*6)
		text(dc, str, area, center, min(size, max(9, fit)), 550, color)
	}
	unit := max(10, min(24, min(r.Bottom/12, r.Right/24)))
	switch state {
	case "run":
		title := record.mode
		if title == benchmark {
			title += fmt.Sprintf("   ·   Round %d / 3", len(rounds)+1)
		}
		title += fmt.Sprintf("   ·   Primary D%d    ·    %d inputs", record.id, len(record.tracks))
		if record.id == 0 {
			title = record.mode + "   ·   Detecting primary"
		}
		line(title, -4*unit, unit, quiet)
		if record.errors > 0 {
			line("Input errors. Reduce load and repeat.", 3*unit, unit*3/4, quiet)
		} else if len(record.notices) > 0 {
			line(record.notices[len(record.notices)-1], 3*unit, unit*3/4, quiet)
		}
		line(fmt.Sprintf("%d Hz", liveHz), -unit, unit*3, green)
		line(prompt, 2*unit, unit, ink)
		line(fmt.Sprintf("Motion %.1f / 8 s     ·     Elapsed %d / 20 s", float64(progress)/5, elapsed), 4*unit, unit*3/4, quiet)
	case "saving":
		line("Saving your offline report…", 0, unit, ink)
	case "error":
		line(notice, 0, unit, ink)
	default:
		title := "Draw steady circles. Stay in this window for up to 20 seconds per round."
		if state == "done" {
			title = notice
		}
		line(title, -5*unit, unit*3/4, quiet)
		line("Quick Test   [Q]", -2*unit, unit*3/2, green)
		line("Multi-Mouse Test   [M]", 0, unit, ink)
		line("Benchmark   ·   3 rounds   [B]", 2*unit, unit, ink)
		line(choiceText(), 4*unit, unit*3/4, quiet)
	}
}
