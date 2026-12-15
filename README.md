# MouseBench

MouseBench measures mouse report rates on macOS and Windows. The [main project](https://github.com/SvenKunkka/mousebench/tree/main) uses mb-2 to score wired and 2.4 GHz modes separately. This branch contains MouseBench Motion 1.0 for Windows, a standalone motion benchmark with an offline report.

MouseBench 是适用于 macOS 和 Windows 的鼠标回报测试工具。[主项目](https://github.com/SvenKunkka/mousebench/tree/main) 使用 mb-2 对有线和 2.4 GHz 模式分别评分。本分支提供独立的 Windows 运动回报测试工具 MouseBench Motion 1.0，支持离线查看报告。

## MouseBench Motion 1.0 for Windows

[Download the portable x64 EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.0/MouseBench-Motion-1.0-win-x64.exe) · [ZIP with instructions](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.0/MouseBench-Motion-1.0-win-x64.zip) · [Release and checksums](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1.0) · [Full guide](MOTION.md)

1. Run the EXE. No installation or additional runtime is required.
2. Click once and draw steady circles with one mouse. Keep the window active. The test collects eight seconds of movement after a one-second warm-up, with a total limit of 15 seconds.
3. Review the four linked charts in the standalone HTML report. Select **Export ZIP** to save all recorded events, statistics and an optional metadata template locally.

The reference score describes continuous motion observed by Windows. Confidence is reported separately. The score has not been calibrated against physical devices. Compare only MB-MOTION-v2 reports under equivalent conditions.

## Build from source

Use Go 1.26 and MinGW-w64 windres for the Windows version resource. The application uses the Go standard library. Run these commands in a POSIX shell with a Windows x64 cross-toolchain.

```sh
x86_64-w64-mingw32-windres -F pe-x86-64 -i version.rc -O coff -o version_windows_amd64.syso
go test ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go vet -buildvcs=false ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Motion-1.0-win-x64.exe .
```

[Windows Raw Input overview](https://learn.microsoft.com/windows/win32/inputdev/about-raw-input). The earlier interaction was inspired by [mouse-performance-test](https://github.com/Kevin-Kevin/mouse-performance-test).
