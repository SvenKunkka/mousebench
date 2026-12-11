# MouseBench

鼠标报告测试台。Mac 在 IOHID 回调里用 `mach_absolute_time` 记下报告到达的时间。Windows 10/11 x64 在单独线程收到 Raw Input 时用 QPC 记时间。零位移、只有按键、只有滚轮的报告都会留下。不需要管理员，也不使用 ETW。

跑分口径是 **mb-2**。测到的回报率只显示，不因为数字更高就得分更高。有线和 2.4G 分开计分，蓝牙单独成组。传感器、按键、滚轮、空包率和短间隔抬高只显示。这些标签描述的是电脑收到的报告形状，不能单独证明无线丢包、USB 断连或某一颗主控的固件缺陷。本程序不测量点击到画面的延迟。

公开排行只放成绩卡：<https://svenkunkka.github.io/mousebench-leaderboard/>。软件里的提交把成绩卡留在本机，公开页不会因此自动多出一条。

测量想法参考了若干公开鼠标测试工具，并按行为重新实现。本仓库没有复制 GPL / AGPL 源码。对照说明见 [COMPARISON.md](COMPARISON.md)。

## 许可

[MIT](LICENSE)

## 下载安装

GitHub Releases 当前提供 2.0.0 安装包。要使用本仓库的 Fixed R2（2.0.1），请按下方命令构建。

### Windows 10/11 x64

从 [Releases](https://github.com/SvenKunkka/mousebench/releases) 下载已发布的 `MouseBench.exe`，直接运行。不需要安装，不需要管理员权限。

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

`scripts/test.sh` 编译分析核心并运行单元测试，同时编译 Windows 计分的 C 测试。`scripts/build-app.sh` 会先跑测试，再生成 `.build/MouseBench.app`。可用 `MOUSEBENCH_DEST` 指定空的目标路径。

### Mac 交叉编译 Windows 程序

需要 `x86_64-w64-mingw32-gcc` 和 `x86_64-w64-mingw32-windres`。

```sh
bash windows/build-exe.sh
```

生成 `.build/MouseBench.exe`。它是 Windows 10/11 x64 图形程序，清单为 `asInvoker`。

## Fixed R2（2.0.1）

- Windows 采集停止后可查看轨迹和间隔图，并导出原始 CSV。设备身份在单鼠采集时锁定，混合采集保留图表和数据导出。
- macOS 支持回读 MouseBench 原生 CSV 并校验输入时间。间隔图对异常标签做分行处理。
- 评分仍标记 mb-2。R2 修正了微动停顿及长间隔的重复扣分，成绩卡用 2.0.1 区分。R2 的本地成绩与旧版分目录存放，分别位于 macOS 的 `~/Library/Application Support/MouseBench-R2` 和 Windows 的 `%LOCALAPPDATA%\MouseBench-R2`。
- Windows x64 已交叉编译，共享图表与数据逻辑已在 macOS 跑过回归。Windows 窗口和物理设备仍待目标系统测试。
