package main

import (
	"syscall"
	"unsafe"
)

type handle = uintptr
type rect struct{ Left, Top, Right, Bottom int32 }
type point struct{ X, Y int32 }
type message struct {
	Hwnd    handle
	Msg     uint32
	W, L    uintptr
	Time    uint32
	Pt      point
	Private uint32
}
type wndClass struct {
	Style                      uint32
	Proc                       uintptr
	ClsExtra, WndExtra         int32
	Instance, Icon, Cursor, Bk handle
	Menu, Class                *uint16
}
type paint struct {
	DC                 handle
	Erase              int32
	Rect               rect
	Restore, IncUpdate int32
	Reserved           [32]byte
}
type rawDevice struct {
	Page, Usage uint16
	Flags       uint32
	Target      handle
}
type rawHeader struct {
	Kind, Size    uint32
	Device, Param handle
}
type rawMouse struct {
	Flags               uint16
	_                   uint16
	Buttons, RawButtons uint32
	X, Y                int32
	Extra               uint32
}
type raw struct {
	H     rawHeader
	Mouse rawMouse
}
type bitmapHeader struct {
	Size                   uint32
	Width, Height          int32
	Planes, Bits           uint16
	Compression, ImageSize uint32
	XPels, YPels           int32
	Used, Important        uint32
}
type guid struct {
	A    uint32
	B, C uint16
	D    [8]byte
}

var user = syscall.NewLazyDLL("user32.dll")
var kernel = syscall.NewLazyDLL("kernel32.dll")
var gdi = syscall.NewLazyDLL("gdi32.dll")
var shell = syscall.NewLazyDLL("shell32.dll")
var ole = syscall.NewLazyDLL("ole32.dll")
var (
	defWindow        = user.NewProc("DefWindowProcW")
	postMessage      = user.NewProc("PostMessageW")
	regClass         = user.NewProc("RegisterClassW")
	createWindow     = user.NewProc("CreateWindowExW")
	showWindow       = user.NewProc("ShowWindow")
	updateWindow     = user.NewProc("UpdateWindow")
	getMessage       = user.NewProc("GetMessageW")
	translateMessage = user.NewProc("TranslateMessage")
	dispatchMessage  = user.NewProc("DispatchMessageW")
	quit             = user.NewProc("PostQuitMessage")
	loadCursor       = user.NewProc("LoadCursorW")
	getClient        = user.NewProc("GetClientRect")
	invalidate       = user.NewProc("InvalidateRect")
	beginPaint       = user.NewProc("BeginPaint")
	endPaint         = user.NewProc("EndPaint")
	fillRect         = user.NewProc("FillRect")
	drawText         = user.NewProc("DrawTextW")
	setTimer         = user.NewProc("SetTimer")
	killTimer        = user.NewProc("KillTimer")
	capture          = user.NewProc("SetCapture")
	release          = user.NewProc("ReleaseCapture")
	getCapture       = user.NewProc("GetCapture")
	getRaw           = user.NewProc("GetRawInputData")
	bufferRaw        = user.NewProc("GetRawInputBuffer")
	registerRaw      = user.NewProc("RegisterRawInputDevices")
	messageBox       = user.NewProc("MessageBoxW")
	setDPI           = user.NewProc("SetProcessDpiAwarenessContext")
	setLegacyDPI     = user.NewProc("SetProcessDPIAware")
	module           = kernel.NewProc("GetModuleHandleW")
	exitProcess      = kernel.NewProc("ExitProcess")
	newBrush         = gdi.NewProc("CreateSolidBrush")
	newPen           = gdi.NewProc("CreatePen")
	newFont          = gdi.NewProc("CreateFontW")
	selectObj        = gdi.NewProc("SelectObject")
	deleteObj        = gdi.NewProc("DeleteObject")
	textColor        = gdi.NewProc("SetTextColor")
	bkMode           = gdi.NewProc("SetBkMode")
	compatibleDC     = gdi.NewProc("CreateCompatibleDC")
	deleteDC         = gdi.NewProc("DeleteDC")
	dibSection       = gdi.NewProc("CreateDIBSection")
	moveTo           = gdi.NewProc("MoveToEx")
	lineTo           = gdi.NewProc("LineTo")
	gdiFlush         = gdi.NewProc("GdiFlush")
	knownFolder      = shell.NewProc("SHGetKnownFolderPath")
	shellExecute     = shell.NewProc("ShellExecuteW")
	freeTask         = ole.NewProc("CoTaskMemFree")
)

func ptr[T any](p *T) uintptr  { return uintptr(unsafe.Pointer(p)) }
func ws(s string) *uint16      { return syscall.StringToUTF16Ptr(s) }
func i32(v int32) uintptr      { return uintptr(v) }
func rgb(r, g, b byte) uintptr { return uintptr(r) | uintptr(g)<<8 | uintptr(b)<<16 }
