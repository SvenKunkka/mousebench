#!/bin/bash
# 交叉编译 Windows 10/11 x64 的 MouseBench.exe。静态链接，目标机器不必另装运行库。
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
x86_64-w64-mingw32-windres -O coff -i windows/app.rc -o .build/app-manifest.o
x86_64-w64-mingw32-gcc -O2 -std=c11 -static -static-libgcc -mwindows -municode \
  -finput-charset=UTF-8 \
  -o .build/MouseBench.exe \
  windows/win_app.c windows/mb2.c windows/mb_chart.c .build/app-manifest.o \
  -lhid -lole32 -luuid -lsetupapi -lgdi32 -luser32 -lshell32 -lcomctl32 -lcomdlg32
echo "built $(pwd)/.build/MouseBench.exe"
