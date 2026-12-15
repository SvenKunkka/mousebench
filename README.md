# MouseBench — Windows Quick Benchmark

A portable Windows x64 preview for comparing mice using the same short, mouse-only workflow. No ruler, keyboard, driver, administrator access, or network connection is required. This branch is a standalone Go implementation; it does not replace the macOS/Windows project on the default branch.

[简体中文说明](README.zh-CN.md)

1. **Polling (400 points):** Left-click to start and move the mouse. Stable data can finish the step in about four seconds of active sampling; otherwise the preview collects about eight seconds of valid windows. This measures movement reports observed by Windows, not USB bus timing.
2. **Guided motion (350 points):** Sweep between the highlighted screen targets four times. The score reflects normalized path deviation and reverse-direction movement. It includes the user's hand and pointer setup and is not a measurement of sensor accuracy or DPI.
3. **Buttons (250 points):** Single-click the prompted button eight times per side. The check measures down/up event integrity, not click latency or long-term switch reliability.
4. **Report:** Right-click after all three steps. A standalone HTML report opens from the user's `Downloads/MouseBench` folder. Drill into any component and load another report from the same protocol for a local comparison. Full results use protocol `MB-SCREEN-4-8LR-v2`; older ruler-based and polling-only reports are intentionally not comparable.

For comparison, use the same person, machine, mouse pad, pointer settings and connection conditions. The weights and thresholds are preview defaults. Native runtime and repeatability on physical mice have not yet been verified.

## Build and test

This branch uses the Go standard library only. It does not need a network package restore.

```sh
go test ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go vet -buildvcs=false ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Quick-win-x64.exe .
```

The commands above use a POSIX shell and were checked with Go 1.26.12. This source branch does not publish a binary or any actual test data.

Raw Input reference: [Microsoft Learn](https://learn.microsoft.com/windows/win32/inputdev/using-raw-input). The interaction was inspired by [mouse-performance-test](https://github.com/Kevin-Kevin/mouse-performance-test); the implementation is independent.
