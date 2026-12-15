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
	wmMouseMove         = 512
	wmLeftDown          = 513
	wmRightUp           = 517
	wmDpiChanged        = 0x02e0
)

var (
	state       string
	record      *session
	selected    handle
	screenScore int
	paper       handle
	sample      raw
	batch       [8192]uint64
	engineReady bool
	reportErr   string
)
var (
	ink   = rgb(21, 21, 21)
	quiet = rgb(86, 86, 82)
	bg    = rgb(248, 248, 246)
	pale  = rgb(216, 216, 210)
)

var appWindow handle
var tr tracker
var clicksRun clicks
var poll reading
var scoreNotice time.Time
var lastZone int

func isTesting() bool {
	switch state {
	case "run", "pollReady", "track", "buttons", "ready":
		return true
	}
	return false
}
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
		fail("无法创建窗口类。")
		return
	}
	// Large enough to move naturally; in-window capture has no global hook.
	hwnd, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(ws("MouseBench"))), 0x00cf0000, 0x80000000, 0x80000000, 880, 590, 0, 0, instance, 0)
	if hwnd == 0 {
		fail("无法创建 MouseBench 窗口。")
		return
	}
	appWindow = hwnd
	target := rawDevice{Page: 1, Usage: 2, Flags: 0x2000, Target: hwnd} // RIDEV_DEVNOTIFY; foreground only
	ok, _, _ := registerRaw.Call(uintptr(unsafe.Pointer(&target)), 1, unsafe.Sizeof(target))
	engineReady = ok != 0
	if !engineReady {
		state = "error"
		reportErr = "无法读取鼠标输入"
	}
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
	messageBox.Call(0, uintptr(unsafe.Pointer(ws(s))), uintptr(unsafe.Pointer(ws("MouseBench"))), 0x10)
}
func dirty(h handle) { invalidate.Call(h, 0, 0) }
func start(h handle) {
	if !engineReady {
		return
	}
	record = newSession(time.Now())
	tr = tracker{}
	clicksRun = clicks{}
	poll = reading{}
	lastZone = -1
	scoreNotice = time.Time{}
	selected = 0
	screenScore = 0
	state = "run"
	reportErr = ""
	capture.Call(h)
	setTimer.Call(h, 1, 70, 0)
	dirty(h)
}
func finish(h handle, export bool) {
	if !isTesting() || (export && state != "ready") {
		return
	}
	state = ""
	killTimer.Call(h, 1)
	owner, _, _ := getCapture.Call()
	if owner == h {
		release.Call()
	}
	if !export {
		record = nil
		dirty(h)
		return
	}
	combined := gradeSuite(poll, tr, clicksRun)
	if !combined.Valid {
		state = "error"
		reportErr = "测试未完成，点击左键重新测试"
		dirty(h)
		return
	}
	screenScore = combined.Total
	state = "done"
	dirty(h)
	updateWindow.Call(h)
	dir, err := reportDir()
	var path string
	if err == nil {
		path, err = saveSuiteHTML(dir, poll, record.points, record.breaks, combined)
	}
	if err != nil {
		state = "error"
		reportErr = "保存失败，点击左键重试"
		dirty(h)
		return
	}
	code, _, _ := shellExecute.Call(h, uintptr(unsafe.Pointer(ws("open"))), uintptr(unsafe.Pointer(ws(path))), 0, 0, 1)
	if code <= 32 {
		shellExecute.Call(h, uintptr(unsafe.Pointer(ws("open"))), uintptr(unsafe.Pointer(ws("explorer.exe"))), uintptr(unsafe.Pointer(ws("/select,\""+path+"\""))), 0, 1)
	}
}
func noteRaw(t time.Time, r *raw) {
	if r.H.Kind != 0 || r.H.Size < uint32(unsafe.Sizeof(raw{})) || r.H.Device == 0 || r.Mouse.Flags&1 != 0 {
		return
	}
	dx, dy := r.Mouse.X, r.Mouse.Y
	if selected == 0 && state == "run" && (dx != 0 || dy != 0) {
		selected = r.H.Device
	}
	if selected == 0 || selected != r.H.Device {
		return
	}
	switch state {
	case "run":
		record.add(t, dx, dy)
	case "track":
		tr.move(t, dx, dy)
	case "buttons":
		empty := clicksRun.begun.IsZero()
		clicksRun.observe(t, uint16(r.Mouse.Buttons))
		if empty && !clicksRun.begun.IsZero() {
			dirty(appWindow)
		}
	}
}
func receive(l uintptr) {
	now := time.Now()
	size := uint32(unsafe.Sizeof(sample))
	n, _, _ := getRaw.Call(l, 0x10000003, uintptr(unsafe.Pointer(&sample)), uintptr(unsafe.Pointer(&size)), unsafe.Sizeof(rawHeader{}))
	if uint32(n) != 0xffffffff && n >= unsafe.Sizeof(sample) {
		noteRaw(now, &sample)
	}
	// The current handle is read above. Drain separately any buffered messages
	// still in the queue. Each batch shares an observation time; no fake intervals.
	for i := 0; i < 4; i++ {
		size = uint32(unsafe.Sizeof(batch))
		n, _, _ := bufferRaw.Call(uintptr(unsafe.Pointer(&batch[0])), uintptr(unsafe.Pointer(&size)), unsafe.Sizeof(rawHeader{}))
		if n == 0 || uint32(n) == 0xffffffff {
			break
		}
		when := time.Now()
		bytes := unsafe.Slice((*byte)(unsafe.Pointer(&batch[0])), int(unsafe.Sizeof(batch)))
		for k, off := uintptr(0), 0; k < n && off+int(unsafe.Sizeof(rawHeader{})) <= len(bytes); k++ {
			hdr := (*rawHeader)(unsafe.Pointer(&bytes[off]))
			length := int(hdr.Size)
			if length < int(unsafe.Sizeof(rawHeader{})) || length > len(bytes)-off {
				break
			}
			if hdr.Kind == 0 && length >= int(unsafe.Sizeof(raw{})) {
				noteRaw(when, (*raw)(unsafe.Pointer(&bytes[off])))
			}
			off += (length + 7) &^ 7
		}
	}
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
		if !isTesting() {
			start(h)
		}
		return 0
	case wmRightUp:
		switch state {
		case "run":
			scoreNotice = time.Now().Add(1600 * time.Millisecond)
			dirty(h)
		case "ready":
			finish(h, true)
		}
		return 0
	case wmMouseMove:
		if state == "track" {
			var r rect
			getClient.Call(h, uintptr(unsafe.Pointer(&r)))
			x := int32(int16(l & 0xffff))
			y := int32(int16((l >> 16) & 0xffff))
			zone := zoneAt(r, x, y)
			if zone != lastZone {
				lastZone = zone
				if changed, _ := tr.hit(zone); changed {
					if len(tr.Strokes) >= sweepCount {
						state = "buttons"
					}
					dirty(h)
				}
			}
		}
	case wmKeyDown:
		if w == 27 && isTesting() {
			finish(h, false)
			return 0
		}
	case wmKillFocus:
		if isTesting() {
			finish(h, false)
		}
	case wmInputDeviceChange:
		if w == 2 && isTesting() && selected != 0 && selected == l {
			finish(h, false)
			state = "error"
			reportErr = "鼠标已断开，点击左键重试"
			dirty(h)
		}
	case wmInput:
		if state == "run" || state == "track" || state == "buttons" {
			receive(l)
		}
	case wmTimer:
		now := time.Now()
		switch state {
		case "run":
			if now.Sub(record.start) >= windowSize*maxWindows {
				finish(h, false)
				return 0
			}
			next := quickPoll(record.result(now))
			if next.Mature {
				poll = next
				screenScore = next.Score
				state = "track"
				lastZone = -1
				dirty(h)
				return 0
			}
			if next.Score != screenScore {
				screenScore = next.Score
				dirty(h)
			}
			if !scoreNotice.IsZero() && now.After(scoreNotice) {
				scoreNotice = time.Time{}
				dirty(h)
			}
		case "buttons":
			if clicksRun.tick(now) {
				if clicksRun.side() == 2 {
					state = "ready"
				}
				dirty(h)
			}
		}
		return 0
	}
	a, _, _ := defWindow.Call(h, uintptr(m), w, l)
	return a
}
func font(size, weight int32) handle {
	f, _, _ := newFont.Call(i32(-size), 0, 0, 0, i32(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(ws("Microsoft YaHei UI"))))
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
	switch state {
	case "run":
		if !scoreNotice.IsZero() {
			text(dc, "继续匀速移动，样本还不够", r, center, 25, 500, ink)
			break
		}
		text(dc, fmt.Sprintf("%d 回报分", screenScore), r, center, min(110, max(40, min(r.Right/9, r.Bottom/3))), 600, ink)
	case "track":
		g := trackRects(r)
		for i, band := range g {
			fill, fg := rgb(231, 233, 228), ink
			if i == tr.target() {
				fill = rgb(20, 94, 67)
				fg = rgb(255, 255, 255)
			}
			br, _, _ := newBrush.Call(fill)
			fillRect.Call(dc, uintptr(unsafe.Pointer(&band)), br)
			deleteObj.Call(br)
			if i == tr.target() {
				text(dc, "移到这里", band, center, max(13, min(18, r.Right/28)), 550, fg)
			}
		}
		r.Top = r.Bottom / 3
		r.Bottom = r.Bottom * 2 / 3
		r.Left = g[0].Right
		r.Right = g[1].Left
		text(dc, fmt.Sprintf("追踪：左右来回扫  %d/%d", len(tr.Strokes), sweepCount), r, center, max(13, min(22, (r.Right-r.Left)/16)), 500, ink)
	case "buttons":
		side := clicksRun.side()
		if side < 2 {
			key := "左键"
			if side == 1 {
				key = "右键"
			}
			msg := fmt.Sprintf("按键测试 · 单击%s一次 · %d/%d", key, clicksRun.Counts[side]+1, clicksPerSide)
			if !clicksRun.begun.IsZero() {
				msg = "已记录，等下一次提示"
			}
			text(dc, msg, r, center, 25, 500, ink)
		}
	case "ready":
		text(dc, "三项测完，点击右键查看报告", r, center, 25, 500, ink)
	case "done":
		text(dc, fmt.Sprintf("%d 综合分", screenScore), r, center, min(110, max(40, min(r.Right/9, r.Bottom/3))), 600, ink)
	case "error":
		text(dc, reportErr, r, center, 24, 500, ink)
	default:
		text(dc, "点击左键就开始测试", r, center, 25, 500, ink)
	}
}

func trackRects(r rect) [2]rect {
	w, h := r.Right, r.Bottom
	zone := max(20, w/5)
	margin := max(5, w/25)
	return [2]rect{{margin, h / 7, margin + zone, h * 6 / 7}, {w - margin - zone, h / 7, w - margin, h * 6 / 7}}
}
func zoneAt(r rect, x, y int32) int {
	for i, a := range trackRects(r) {
		if x >= a.Left && x < a.Right && y >= a.Top && y < a.Bottom {
			return i
		}
	}
	return -1
}
