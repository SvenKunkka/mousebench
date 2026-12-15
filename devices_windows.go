package main

import (
	"fmt"
	"regexp"
	"strings"
	"syscall"
	"unsafe"
)

var (
	listRaw    = user.NewProc("GetRawInputDeviceList")
	infoRaw    = user.NewProc("GetRawInputDeviceInfoW")
	identifier = regexp.MustCompile("(?i)(VID|PID)_[0-9a-f]{4}")
	available  []inputChoice
	chosen     uintptr
	missing    bool
	rounds     []*session
)

type inputChoice struct {
	key  uintptr
	tags string
}
type rawEntry struct {
	key  uintptr
	kind uint32
}

// Never persist an interface name, serial number, handle or machine identifier.
func tagsFor(key uintptr) string {
	var buf [2048]uint16
	n := uint32(len(buf))
	rc, _, _ := infoRaw.Call(key, 0x20000007, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n)))
	if uint32(rc) == 0xffffffff {
		return ""
	}
	return strings.ToUpper(strings.Join(identifier.FindAllString(syscall.UTF16ToString(buf[:]), 2), " "))
}
func refreshDevices() {
	var count uint32
	const size = unsafe.Sizeof(rawEntry{})
	listRaw.Call(0, uintptr(unsafe.Pointer(&count)), size)
	available = nil
	missing = chosen != 0
	if count == 0 || count > 4096 {
		return
	}
	v := make([]rawEntry, count)
	n, _, _ := listRaw.Call(uintptr(unsafe.Pointer(&v[0])), uintptr(unsafe.Pointer(&count)), size)
	if uint32(n) > uint32(len(v)) {
		return
	}
	for _, d := range v[:n] {
		if d.kind == 0 && d.key != 0 {
			available = append(available, inputChoice{d.key, tagsFor(d.key)})
			if d.key == chosen {
				missing = false
			}
		}
	}
}
func nextDevice() {
	for i, v := range available {
		if v.key == chosen {
			if i+1 < len(available) {
				chosen = available[i+1].key
			} else {
				chosen = 0
			}
			missing = false
			return
		}
	}
	chosen = 0
	missing = false
	if len(available) > 0 {
		chosen = available[0].key
	}
}
func choiceText() string {
	if missing {
		return "Selected device disconnected. Click to select again."
	}
	for i, d := range available {
		if d.key == chosen {
			return fmt.Sprintf("Primary %d of %d   %s   ·   Click to change", i+1, len(available), d.tags)
		}
	}
	return fmt.Sprintf("Primary    Auto Detect    ·    %d inputs    ·    Click to change", len(available))
}
func handleChoice(h handle, y int32) {
	if state == "run" || state == "saving" || !engineReady {
		return
	}
	var r rect
	getClient.Call(h, uintptr(unsafe.Pointer(&r)))
	u := max(10, min(24, min(r.Bottom/12, r.Right/24)))
	dy := y - r.Bottom/2
	if dy >= 3*u {
		nextDevice()
		dirty(h)
		return
	}
	mode := quick
	if dy >= u {
		mode = benchmark
	} else if dy >= -u {
		mode = multi
	}
	if missing {
		notice = "Choose a connected mouse first."
		state = "done"
		dirty(h)
		return
	}
	rounds = nil
	start(h, mode, chosen)
}
func deviceChange(h handle, action, key uintptr) {
	if state == "run" && key != 0 {
		msg := "Device connected."
		if action == 2 {
			msg = "Device disconnected."
			if dev := record.devices[key]; dev != nil {
				msg = fmt.Sprintf("D%d disconnected.", dev.id)
				dev.tags = tagsFor(key)
				delete(record.devices, key)
			}
		}
		record.notices = append(record.notices, msg)
		if action == 2 && key == record.selected {
			finish(h, "Primary disconnected. Reconnect and repeat.")
		}
	}
	refreshDevices()
	dirty(h)
}
