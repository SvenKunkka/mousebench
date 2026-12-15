# MouseBench · Windows 运动回报快测

[下载 Windows x64 便携测试版](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1-preview.2)　[中文操作与数据说明](README.zh-CN.md)

参考分和长空档记录分开显示。回报率、等比例轨迹、单次位移、观察间隔四图默认展开，支持联动缩放。

单击开始，连续画圈约 10 秒，自动生成离线报告。直接运行 EXE，也可以下载 ZIP 后全部解压。无需安装依赖。此分支单独试验 MB-MOTION-v2，旧版报告不能直接比较。

## Windows motion preview

Run the portable x64 EXE. Click inside the window once, then draw continuous circles with one mouse. Keep the window focused. The app saves a standalone report in Downloads/MouseBench after a one-second warmup and about eight seconds of active movement, with a 15-second total limit. Open in a recent Edge or Chrome. Select 导出数据包 for a local ZIP of all events, summary and optional metadata. There is no upload.

Gaps of at least 300 ms pause the activity counter. Each timescale independently omits whole overlapping windows from statistics. The full timeline and raw data remain available. Compare the retained-window rate with the full-session mean. Repeated long gaps or insufficient coverage suppress the experimental reference score.

Windows-observed nonzero motion depends on the hand, device settings and host scheduling. This protocol has no whole-mouse score. The optional experimental motion score and quality gates need physical calibration. Compare only like-for-like MB-MOTION-v2 sessions.

## Build from source

Go 1.26, standard library only. POSIX shell commands for tests and Windows cross-build:

```sh
go test ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go vet -buildvcs=false ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Motion-win-x64.exe .
```

[Windows Raw Input overview](https://learn.microsoft.com/windows/win32/inputdev/about-raw-input). The earlier interaction was inspired by [mouse-performance-test](https://github.com/Kevin-Kevin/mouse-performance-test).
