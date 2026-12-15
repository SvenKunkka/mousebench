## Build from source

Use Go 1.26 and MinGW-w64 windres for the Windows version resource. The application uses the Go standard library. Run these commands in a POSIX shell with a Windows x64 cross-toolchain.

```sh
x86_64-w64-mingw32-windres -F pe-x86-64 -i version.rc -O coff -o version_windows_amd64.syso
go test ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go vet -buildvcs=false ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Motion-1.0-win-x64.exe .
```

[Windows Raw Input overview](https://learn.microsoft.com/windows/win32/inputdev/about-raw-input). The earlier interaction was inspired by [mouse-performance-test](https://github.com/Kevin-Kevin/mouse-performance-test).
