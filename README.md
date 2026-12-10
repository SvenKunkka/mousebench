# MouseBench

鼠标报告测试台。Mac 在 IOHID 回调里用 `mach_absolute_time` 记下报告到达的时间。Windows 10/11 x64 在单独线程收到 Raw Input 时用 QPC 记时间。零位移、只有按键、只有滚轮的报告都会留下。不需要管理员，也不使用 ETW。

跑分口径是 **mb-2**。测到的回报率只显示，不因为数字更高就得分更高。有线和 2.4G 分开计分，蓝牙单独成组。传感器、按键、滚轮、空包率和短间隔抬高只显示。这些标签描述的是电脑收到的报告形状，不能单独证明无线丢包、USB 断连或某一颗主控的固件缺陷。本程序不测量点击到画面的延迟。

公开排行只放成绩卡：<https://svenkunkka.github.io/mousebench-leaderboard/>。软件里的提交把成绩卡留在本机，公开页不会因此自动多出一条。

测量想法参考了若干公开鼠标测试工具，并按行为重新实现。本仓库没有复制 GPL / AGPL 源码。对照说明见 [COMPARISON.md](COMPARISON.md)。

## 许可

[MIT](LICENSE)

## 下载安装

### Windows 10/11 x64

从 [Releases](https://github.com/SvenKunkka/mousebench/releases) 下载 `MouseBench.exe`，直接运行。不需要安装，不需要管理员权限。

**重要：** Windows 程序尚未在真实 Windows 系统和真实鼠标上验证。交付说明见 [WINDOWS_DELIVERY.md](WINDOWS_DELIVERY.md)。

### macOS 15+

从 [Releases](https://github.com/SvenKunkka/mousebench/releases) 下载 `MouseBench.dmg`，打开后拖入应用程序文件夹。

## 从源码构建

### Mac 测试和安装

需要 macOS 15 和命令行开发工具。这台开发机上的 SwiftPM 清单链接不上，所以测试和安装走脚本：

```sh
bash scripts/test.sh
bash scripts/build-app.sh
```

`scripts/test.sh` 编译分析核心并运行单元测试，同时编译 Windows 计分的 C 测试。`scripts/build-app.sh` 会先跑测试，再把 `MouseBench.app` 装到 `~/Applications/MouseBench.app`。

### Mac 交叉编译 Windows 程序

需要 `x86_64-w64-mingw32-gcc` 和 `x86_64-w64-mingw32-windres`。

```sh
bash windows/build-exe.sh
```

生成 `.build/MouseBench.exe`。它是 Windows 10/11 x64 图形程序，清单为 `asInvoker`。
