# MouseBench Motion 1.1 for Windows

[English](#english) · [简体中文](#简体中文)

## English

MouseBench Motion measures mouse polling rate and motion stability on **Windows x64**. One click starts a short run. The interactive report opens locally and works offline.

**[Download the portable EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/MouseBench-Motion-1.1-win-x64.exe)** · [ZIP with English instructions](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/MouseBench-Motion-1.1-win-x64.zip) · [SHA-256 checksums](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/SHA256SUMS.txt) · [Motion 1.1 release](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1.1)

### Run a test

1. Run the EXE directly or extract the ZIP first. No installation or additional runtime is required. The executable is unsigned. Check the SHA-256 digest before opening it.
2. Click once inside the window and draw steady circles with one mouse. Keep the app in focus. After a one-second warm-up, the app collects eight seconds of active motion within a 15-second limit.
3. The HTML report opens automatically. If needed, open the newest report in `Downloads/MouseBench` with Edge or Chrome. To repeat, return to the app and click again.

### Explore the recording

Switch between **A · Orbit** for the path, **B · Circuit** for telemetry and **C · Print** for a poster. Orbit opens first. All four charts open together. Hover to inspect a sample. Select a shorter time range and drag the slider to zoom and pan across all four charts.

| Chart | What it shows |
| --- | --- |
| Motion report rate | Nonzero movement reports per second in 10, 50, 200 or 1000 ms windows |
| Motion Signature | Cumulative movement with equal X and Y scales |
| XY Oscilloscope | Horizontal and vertical movement in device counts |
| Polling Spectrum | Time between eligible, individually read events. Unknown intervals stay blank. |

Use **Motion Replay** to play, pause or scrub at 0.1× to 2×. The path and waveforms follow the original measurement timeline and skip interpolation across gaps. **Motion analysis** switches between Speed Map, Motion Density, Direction Radar and a rotatable 3D Motion Helix. Inspect individual samples, measure time between two cursors and switch between interval density and scatter in **Professional analysis**.

A gap of **300 ms or more** pauses active time. Resume drawing circles to make up the difference. The timeline and full mean retain every gap. The continuous motion score excludes overlapping windows while keeping shorter dips. A gap alone cannot identify its cause.

Confidence is independent of the score. One long gap lowers confidence. Repeated long gaps, insufficient coverage or input errors can withhold the score. Repeat under the same conditions and compare only `MB-MOTION-v2` reports.

### Export and privacy

Choose **Save share card** to preview three full-run designs. Combine six visuals with three designs. The picker always starts on Orbit with Motion Signature, independently of the report theme. Choose a 1440 × 1920 PNG, animated GIF or MP4 video, or select **All three designs** for one ZIP containing three files in the chosen format. MP4 requires browser H.264 encoding support. Cards contain no raw files or device details.

Choose **Export raw ZIP** to save `raw.csv`, `summary.json` and an optional `metadata.csv` template. The app uploads nothing. Both the HTML and raw ZIP contain the recording. Share them privately.

The uncalibrated reference score reflects movement observed by Windows. Hand speed, settings and system scheduling affect the result. It cannot establish hardware latency, packet loss, sensor accuracy or DPI.

### Source and license

Use the [main branch](https://github.com/SvenKunkka/mousebench/tree/main) for the Motion source and the [1.1 tag](https://github.com/SvenKunkka/mousebench/tree/windows-motion-v1.1) for the exact release. See the [build instructions](https://github.com/SvenKunkka/mousebench/blob/main/BUILD.md), [English guide and scoring method](https://github.com/SvenKunkka/mousebench/blob/windows-motion-v1.1/MOTION.md) and [MIT license](https://github.com/SvenKunkka/mousebench/blob/main/LICENSE).

## 简体中文

MouseBench Motion 用于测试 **Windows x64** 电脑上的鼠标回报率和运动稳定性。单击即可开始，交互式报告在本机打开，支持离线查看。

**[下载便携版 EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/MouseBench-Motion-1.1-win-x64.exe)** · [下载含英文说明的 ZIP](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/MouseBench-Motion-1.1-win-x64.zip) · [SHA-256 校验文件](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.1/SHA256SUMS.txt) · [Motion 1.1 正式发布页](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1.1)

### 快速测试

1. 直接运行 EXE，或将 ZIP 全部解压后运行。无需安装程序或额外运行库。程序未签名，打开前请核对 SHA-256。
2. 在窗口内单击一次，只用一只鼠标连续平稳画圈，保持窗口在前台。预热 1 秒后累计 8 秒有效运动，全程最长 15 秒。
3. HTML 报告会自动打开。如未打开，请用 Edge 或 Chrome 打开“下载”文件夹下 `MouseBench` 中最新的报告。切回程序再单击一次即可复测。

### 交互分析与回放

顶部可切换 **A · Orbit** 黑白轨迹、**B · Circuit** 赛车遥测和 **C · Print** 朱红海报。默认打开 Orbit，四张图全部展开。悬停可查看样本，选择较短的时间范围并拖动滑块，可联动缩放和平移四张图。

| 图表 | 显示内容 |
| --- | --- |
| 回报率波形 | 按 10、50、200 或 1000 毫秒窗口统计每秒非零运动报告数 |
| 运动轨迹 | X、Y 两轴等比例显示累计位移 |
| 单次位移 | 每条事件的水平与垂直位移，单位为设备计数 |
| 观察间隔 | 符合条件的独立读取事件之间的时间，未知间隔留空 |

**Motion Replay** 支持播放、暂停、拖动和 0.1× 至 2× 回放，轨迹与波形沿正式段原始时间轴联动，空档不补点。**Motion analysis** 可切换速度图、运动密度、方向雷达和可旋转的 3D 时间轨迹。**Professional analysis** 支持逐点查看、双游标测时以及间隔密度和散点切换。

空档达到 **300 毫秒** 时暂停累计有效时间，继续画圈即可补足。时间轴和全程均值保留全部空档。连续运动参考分排除与长空档重叠的窗口，保留较短的低谷。仅凭空档无法判断原因。

可信度单独评估。一次长空档会降低可信度。多次长空档、覆盖不足或输入异常等情况可能不显示分数。请在相同条件下复测，只比较 `MB-MOTION-v2` 协议的报告。

### 导出与隐私

点击 **Save share card** 预览三款全程成绩卡。六种主图与三套模板可自由组合。导出窗口每次默认选择 Orbit 和 Motion Signature，独立于报告主题。可下载 1440 × 1920 PNG、GIF 动图或 MP4 视频，或选 **All three designs** 一次下载仅含三份所选格式文件的 ZIP。MP4 需要浏览器支持 H.264 编码。分享卡不含原始文件和设备资料。

点击 **Export raw ZIP** 可保存原始记录 `raw.csv`、摘要 `summary.json` 和可选补录模板 `metadata.csv`。程序不会上传数据。HTML 和原始数据 ZIP 都含采集记录，请仅通过私下渠道分享。

参考分尚未校准，反映 Windows 观察到的运动表现。手速、设置和系统调度都会影响结果，无法据此推断硬件延迟、真实丢包、传感器精度或 DPI。

### 源码与许可

Motion 源码位于 [main 分支](https://github.com/SvenKunkka/mousebench/tree/main)，本次正式版对应 [1.1 标签](https://github.com/SvenKunkka/mousebench/tree/windows-motion-v1.1)。另见[构建说明](https://github.com/SvenKunkka/mousebench/blob/main/BUILD.md)、[英文操作与评分说明](https://github.com/SvenKunkka/mousebench/blob/windows-motion-v1.1/MOTION.md)及 [MIT 许可](https://github.com/SvenKunkka/mousebench/blob/main/LICENSE)。
