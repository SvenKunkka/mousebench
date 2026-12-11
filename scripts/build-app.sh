#!/bin/bash
# 构建 MouseBench.app，最低系统 macOS 15。
set -euo pipefail
cd "$(dirname "$0")/.."
"$(dirname "$0")/test.sh"
SDK="$(xcrun --show-sdk-path)"
swiftc -parse-as-library -swift-version 5 -target arm64-apple-macos15.0 -sdk "$SDK" \
  -vfsoverlay /tmp/hide-bridging.yaml \
  -I .build -L .build -lMouseBenchCore \
  -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
  -framework IOKit -framework SwiftUI -framework AppKit -framework Combine \
  -o .build/MouseBench \
  Sources/MouseBenchApp/*.swift

stage_dir="$(mktemp -d)"
trap 'rm -rf "$stage_dir"' EXIT
STAGE="$stage_dir/MouseBench.app"
mkdir -p "$STAGE/Contents/MacOS" "$STAGE/Contents/Frameworks" "$STAGE/Contents/Resources"
cp .build/MouseBench "$STAGE/Contents/MacOS/MouseBench"
cp .build/libMouseBenchCore.dylib "$STAGE/Contents/Frameworks/libMouseBenchCore.dylib"
cp Sources/MouseBenchApp/Info.plist "$STAGE/Contents/Info.plist"
cp Sources/MouseBenchApp/Resources/catalog.json "$STAGE/Contents/Resources/catalog.json"
printf 'APPL????' > "$STAGE/Contents/PkgInfo"
codesign --force --sign - "$STAGE/Contents/Frameworks/libMouseBenchCore.dylib"
codesign --force --sign - "$STAGE"

DEST="${MOUSEBENCH_DEST:-$(pwd)/.build/MouseBench.app}"
if [ -e "$DEST" ]; then echo "Destination exists; refusing to overwrite: $DEST" >&2; exit 1; fi
mkdir -p "$(dirname "$DEST")"
cp -R "$STAGE" "$DEST"
codesign --force --sign - "$DEST"
echo "built $DEST"
vtool -show-build "$DEST/Contents/MacOS/MouseBench"
plutil -extract CFBundleName raw "$DEST/Contents/Info.plist"
