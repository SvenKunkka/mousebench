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
		fail("无法创建窗口类。")
		return
	}
	// Large enough to move naturally; in-window capture has no global hook.
	hwnd, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(ws("MouseBench"))), 0x00cf0000, 0x80000000, 0x80000000, 880, 590, 0, 0, instance, 0)
	if hwnd == 0 {
		fail("无法创建 MouseBench 窗口。")
		return
	}

	target := rawDevice{Page: 1, Usage: 2, Flags: 0x2000, Target: hwnd} // RIDEV_DEVNOTIFY; foreground only
	ok, _, _ := registerRaw.Call(uintptr(unsafe.Pointer(&target)), 1, unsafe.Sizeof(target))
	engineReady = ok != 0
	if !engineReady {
		state = "error"
		notice = "无法读取鼠标输入，请重新打开程序"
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

type saved struct {
	path, reason string
	err          error
}

var ready = make(chan saved, 1)

func start(h handle) {
	if !engineReady || state == "run" || state == "saving" {
		return
	}
	record = newSession(time.Now())
	liveHz, progress, elapsed = 0, 0, 0
	prompt = "预热，请连续画圈"
	state = "run"
	capture.Call(h)
	if id, _, _ := setTimer.Call(h, 1, 100, 0); id == 0 {
		finish(h, "计时器不可用")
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
		s.advance(time.Since(s.start))
		s.reason = reason
	}
	dirty(h)
	// Ownership transfers once. Encoding and disk I/O never run in WM_INPUT.
	go func() {
		dir, err := reportDir()
		var path string
		if err == nil {
			path, err = saveReport(dir, s)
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
	notice = r.reason
	if r.err != nil {
		notice = "报告保存失败，请检查下载目录的写入权限"
	} else if r.reason == complete || r.reason == timeout {
		code, _, _ := shellExecute.Call(h, uintptr(unsafe.Pointer(ws("open"))), uintptr(unsafe.Pointer(ws(r.path))), 0, 0, 1)
		if code <= 32 {
			notice = "请在下载文件夹的 MouseBench 中打开 HTML"
		}
	} else {
		notice += "，记录已保存至下载文件夹的 MouseBench"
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
		noteRaw(time.Since(record.start), &sample, 1, false)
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
		d := time.Since(record.start)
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
	if record.advance(time.Since(record.start)) {
		finish(h, "")
		return
	}
	n := record.closed
	if n > 0 {
		b := record.bins[n-1]
		liveHz = b.reports * 5
		switch {
		case record.elapsed < warmup:
			prompt = "预热，请连续画圈"
		case record.elapsed-record.lastMotion >= longGap:
			prompt = "计时暂停，继续画圈补足运动"
		case !b.enough():
			prompt = "运动量不足，请加快并画大圈"
		default:
			prompt = "保持速度，连续画圈"
		}
	}
	progress = record.active
	elapsed = int(record.elapsed / time.Second)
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
		start(h)
		return 0
	case wmKeyDown:
		if w == 27 {
			finish(h, "已取消")
			return 0
		}
	case wmKillFocus:
		finish(h, "窗口失焦")
	case wmInputDeviceChange:
		if w == 2 && state == "run" && l != 0 && l == record.selected {
			finish(h, "鼠标已断开，请重连")
		}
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

	line := func(str string, offset, size int32, color uintptr) {
		area := r
		area.Top += offset
		area.Bottom += offset
		text(dc, str, area, center, size, 550, color)
	}
	unit := max(10, min(24, min(r.Bottom/12, r.Right/24)))
	switch state {
	case "run":
		line(fmt.Sprintf("%d Hz", liveHz), -unit, unit*3, green)
		line(prompt, 2*unit, unit, ink)
		line(fmt.Sprintf("有效运动 %.1f / 8 秒    ·    用时 %d / 15 秒", float64(progress)/5, elapsed), 4*unit, unit*3/4, quiet)
	case "saving":
		line("正在生成离线报告…", 0, unit, ink)
	case "error":
		line(notice, 0, unit, ink)
	case "done":
		line(notice, -unit, min(unit, max(10, r.Right/30)), ink)
		line("单击此窗口复测", unit, unit, green)
	default:
		line("单击开始，连续画圈", -unit, unit*3/2, green)
		line("保持窗口在前台，约 10 秒后自动打开报告", unit*2, unit*3/4, quiet)
	}
}
