# Build MouseBench Motion 1.4 for Windows

For the ready-to-run version, [download the portable Windows x64 EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/MouseBench-Motion-1.4-win-x64.exe). The tools below are only needed to build from source.

Run `node --test integrity.test.cjs quality.test.cjs export-names.test.cjs` with Node 22 or newer to check integrity, scoring, timestamp eligibility and export filenames. Node is only needed for these tests.

Clone the default branch and run the build in the repository root. For the exact 1.4 release source, use the [windows-motion-v1.4 tag](https://github.com/SvenKunkka/mousebench/tree/windows-motion-v1.4).

```sh
git clone https://github.com/SvenKunkka/mousebench.git
cd mousebench
```

## Windows x64 with PowerShell

Install Go 1.26 and the MinGW-w64 x64 toolchain. The Windows CI uses Go 1.26.12. Make sure go, windres and gcc are on PATH. The app uses the Go standard library. Compile the English version resource before building the EXE.

```powershell
windres -F pe-x86-64 -i version.rc -O coff -o version_windows_amd64.syso
go test -v ./...
go vet ./...
$env:CGO_ENABLED = "0"
go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Motion-1.4-win-x64.exe .
Get-FileHash .\MouseBench-Motion-1.4-win-x64.exe -Algorithm SHA256
```

## Cross-build with a POSIX shell

Use Go 1.26 and the MinGW-w64 x64 cross-toolchain. The tests run on the build host. The vet and build commands target Windows x64.

```sh
x86_64-w64-mingw32-windres -F pe-x86-64 -i version.rc -O coff -o version_windows_amd64.syso
go test ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go vet -buildvcs=false ./...
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-H windowsgui -s -w" -o MouseBench-Motion-1.4-win-x64.exe .
```

The Go compiler embeds report.html, quality.js, export-names.js, integrity.js, fleet.js, visuals.js, focus.js and media.js, including the chart rendering, offline comparison and share card exporter. There is no web build step and no browser download at runtime.

## Verify the build

The output is MouseBench-Motion-1.4-win-x64.exe. The release uses the executable tested on the Windows CI runner. Its workflow artifact is retained for one day. For an exact byte comparison, use the [published SHA-256 checksums](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/SHA256SUMS.txt). Toolchain versions and checkout line endings can affect the binary. On Windows, check the file version (1.4.0.0), launch the app and follow the [user guide](MOTION.md).

[Windows Raw Input overview](https://learn.microsoft.com/windows/win32/inputdev/about-raw-input). The earlier interaction was inspired by [mouse-performance-test](https://github.com/Kevin-Kevin/mouse-performance-test).
