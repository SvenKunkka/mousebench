# MouseBench Motion 1.4 for Windows

[English](#english) · [简体中文](#简体中文)

## English

MouseBench Motion measures mouse polling rate and motion stability on **Windows 10/11 x64**. One click starts a short run. The interactive report opens locally and works offline.

**[Download the portable EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/MouseBench-Motion-1.4-win-x64.exe)** · [ZIP with English instructions](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/MouseBench-Motion-1.4-win-x64.zip) · [SHA-256 checksums](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/SHA256SUMS.txt) · [Motion 1.4 release](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1.4)

### What changed in 1.4

**Zero-motion reports now affect the main score.** After warm-up, the report separates relative movement, pure zero-motion events, button, wheel, combined, special and unknown input per device. Compare Target, Observed (movement plus zeros) and Effective (movement only) on the same retained time. See full and sustained zero rates to four decimal places.

Integrity 1.4 multiplies base quality by the sustained nonzero share and caps the result at both the effective-only score and 100 times the full nonzero share. A run with 50% zeros can earn at most 50 points. Performance, grades, ranks and exports use the result. Insufficient motion or unknown timing limits eligibility. Compare the separate 1.3 result and confirm the target before drawing conclusions.

- Select a zero, inspect its neighbors or zoom to 1 s, 100 ms or 10 ms. The timeline links the path, XY steps and polling rate. Check overlap, runs of zeros, density, repetitions and independently timed intervals. Repeats and long gaps alone cannot establish fabrication or packet loss.
- Benchmark includes weighted zero rates and lets you open suspect rounds. The raw ZIP adds integrity.json and five diagnostic CSVs. Integrity cards and landscape VS support all three themes.

**Polling Quality** measures how well the mouse holds its target, on a 0–100 scale. Compare a mouse at two settings without automatically favoring the faster setting. **Performance Score** also rewards higher measured rates and is hidden on share cards by default. Both scores are uncalibrated.

- Choose **Quick Test** (Q), **Multi-Mouse Test** (M) or a three-round **Benchmark** (B). Press D to cycle primary devices. Benchmark reports the median and spread.
- Inspect the **Device Activity Timeline** first. Select a lane, zoom into an overlap, replay all inputs, then compare rates, trajectories, XY movement, intervals and quality components. Each device has its own motion clock and result. Only Verified results are ranked.
- Confirm the target or enter a custom rate after capture. Import previous HTML or ZIP recordings locally. The report keeps the old scores separate and computes v4 from the raw events.

### Run a test

1. Run the EXE directly or extract the ZIP first. No installation or additional runtime is required. The executable is unsigned. Check the SHA-256 digest before opening it.
2. Click Quick Test and draw steady circles with one mouse. Keep the app in focus. After a one-second warm-up, the app collects eight seconds of active motion within a 20-second limit.
3. The HTML report opens automatically. If needed, open the newest report in `Downloads/MouseBench` with Edge or Chrome. To repeat, return to the app and click again.

### Explore the recording

Switch between **A · Orbit** for the path, **B · Circuit** for telemetry and **C · Print** for a poster. Orbit opens first. The overview keeps the four measurement charts and a switchable analysis panel together. Hover or tap to inspect a sample.

| Chart | What it shows |
| --- | --- |
| Motion report rate | Nonzero movement reports per second in 10, 50, 200 or 1000 ms windows |
| Motion Signature | Cumulative movement with equal X and Y scales |
| XY Oscilloscope | Horizontal and vertical movement in device counts |
| Polling Spectrum | Time between eligible, individually read events. Unknown intervals stay blank. |

Use **Motion Replay** to play, pause or scrub at 0.1× to 2×. The path and waveforms follow the original measurement timeline and skip interpolation across gaps. **Motion analysis** switches between Speed Map, Motion Density, Direction Radar and a rotatable 3D Motion Helix. Inspect individual samples, measure time between two cursors and switch between interval density and scatter in **Professional analysis**.

A gap of **300 ms or more** pauses active time. Resume drawing circles to make up the difference. The timeline and full mean retain every gap. Polling Quality excludes overlapping windows while keeping shorter dips. A gap alone cannot identify its cause.

Confidence is independent of the score. One long gap lowers confidence. Low confidence suppresses grades. Brief movement may yield a provisional score or activity only. Repeat under the same conditions and compare only `MB-MOTION-v4` reports.

### Focus on one chart

Use the expand icon at the top right of a plot. Switch charts with the arrows or the chart menu. Double-click a plot or choose **Fullscreen**. If the browser blocks fullscreen, the chart fills the tab. Press Esc to leave one layer at a time.

- Roll the wheel to zoom around the pointer, drag a box to zoom in or Shift-drag to pan. On touchscreens, select **Pan** or **Box zoom**. Double-click a time axis or choose **Reset** to start over.
- Zoom from **Full run** down to 1 ms. Box a cluster in **Polling Spectrum** and check the marked events in the XY tracks, rate chart and path. The Hz values still use the selected rate window.
- Step with ← and →. Use **Measure Δt** and Enter to mark two samples. Space plays or pauses when the chart has focus. Adjust trail length, inspect local density or sector travel, and rotate the 3D view.
- **Clean View** shows the chart, metrics and an optional model name. Double-click the chart or press Esc to restore controls.

### Export and privacy

Use the download icon for a high-resolution PNG of the current chart, including the optional model name. Choose 16:9 (3840 × 2160), 9:16 (2160 × 3840), 1:1 (2160 × 2160) or 3:4 (2160 × 2880).

Choose **Save share card** to preview three full-run designs. Combine seven visuals with three designs. The picker always starts on Orbit with Motion Signature, independently of the report theme. Choose a 1440 × 1920 PNG (1920 × 1440 for VS), animated GIF or MP4 video, or select **All three designs** for one ZIP containing three files in the chosen format. MP4 requires browser H.264 encoding support. Choose Solo, VS, Multi-device or Same mouse / settings. Cards omit raw files. Personal device details are opt-in.

Export filenames use the entered brand, model, connection and target Hz. A VS card names both mice. Charts, animations and ZIPs have distinct names. The Device details checkbox controls the picture only. Check filenames before sharing.

Choose **Export raw ZIP** to save the selected round, including original data, per-device CSVs, scores and any metadata you enter. The app uploads nothing. Both the HTML and raw ZIP contain the recording. Share them privately.

The uncalibrated reference score reflects movement observed by Windows. Hand speed, settings and system scheduling affect the result. It cannot establish hardware latency, packet loss, sensor accuracy or DPI.

### Source and license

Use the [main branch](https://github.com/SvenKunkka/mousebench/tree/main) for the Motion source and the [1.4 tag](https://github.com/SvenKunkka/mousebench/tree/windows-motion-v1.4) for the exact release. See the [build instructions](https://github.com/SvenKunkka/mousebench/blob/main/BUILD.md), [English guide and scoring method](https://github.com/SvenKunkka/mousebench/blob/windows-motion-v1.4/MOTION.md) and [MIT license](https://github.com/SvenKunkka/mousebench/blob/main/LICENSE).

## 简体中文

MouseBench Motion 用于测试 **Windows 10/11 x64** 电脑上的鼠标回报率和运动稳定性。单击即可开始，交互式报告在本机打开，支持离线查看。

**[下载便携版 EXE](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/MouseBench-Motion-1.4-win-x64.exe)** · [下载含英文说明的 ZIP](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/MouseBench-Motion-1.4-win-x64.zip) · [SHA-256 校验文件](https://github.com/SvenKunkka/mousebench/releases/download/windows-motion-v1.4/SHA256SUMS.txt) · [Motion 1.4 正式发布页](https://github.com/SvenKunkka/mousebench/releases/tag/windows-motion-v1.4)

### 1.4 新增功能

**空报告计入主评分。** 每只设备排除一秒预热，优先识别相对位移，再区分纯空报告、按键、滚轮、按键与滚轮组合、特殊及未知输入。目标值旁同时列出相同窗口下的观察回报率（运动加纯空报告）与有效运动回报率（仅非零运动）。全程与持续运动空率显示四位小数。

Integrity 1.4 将基础质量乘以持续运动窗口内的非空比例，并同时以纯运动得分和全程非空比例乘 100 封顶。50% 空报告最多 50 分。性能分、评级、排名、卡片和导出同步使用新结果。运动或计时证据不足时限制评级与排名。旧版 1.3 分数单独列出，比较前请核对目标频率。

- 点选空报告、查看前后值，或切换到 1 秒、100 毫秒、10 毫秒。时间轴联动轨迹、XY 阶梯图和回报率，支持多鼠重叠选区、空段统计、运动密度、重复和独立计时间隔分析。单凭重复或长间隔无法判定造假或无线丢包。
- 三轮基准测试增加加权空率和异常轮定位。原始 ZIP 新增 integrity.json 及五份诊断 CSV。Integrity 卡片和横向 VS 对比均支持三个主题。

**Polling Quality** 以 100 分衡量鼠标维持目标回报率的表现，可比较同一鼠标在不同设置下的稳定程度。**Performance Score** 另计实测频率，分享时默认隐藏。两项评分均未经过硬件标定。

- 单击 **Quick Test**（Q）开始快速测试，**Multi-Mouse Test**（M）并行测试多只鼠标，**Benchmark**（B）连续测三轮并显示中位数和极差。按 D 可切换主设备。
- 在首屏 **Device Activity Timeline** 选择设备、查看重叠区、框选时间段或同步回放。各设备独立统计有效运动和成绩，可叠加比较回报率、轨迹、XY、间隔和五维雷达。只有 Verified 成绩参与排名。
- 测试后可确认或自定义每只设备的目标频率。在本地导入旧 HTML 和 ZIP 后保留旧分数，按原始事件重算 v4，再进行同协议比较。

### 快速测试

1. 直接运行 EXE，或将 ZIP 全部解压后运行。无需安装程序或额外运行库。程序未签名，打开前请核对 SHA-256。
2. 单击 Quick Test，只用一只鼠标连续平稳画圈，保持窗口在前台。预热 1 秒后累计 8 秒有效运动，全程最长 20 秒。
3. HTML 报告会自动打开。如未打开，请用 Edge 或 Chrome 打开“下载”文件夹下 `MouseBench` 中最新的报告。切回程序再单击一次即可复测。

### 交互分析与回放

顶部可切换 **A · Orbit** 黑白轨迹、**B · Circuit** 赛车遥测和 **C · Print** 朱红海报。默认打开 Orbit。总览保留四张测量图和可切换的运动分析区，悬停或轻触可查看样本。

| 图表 | 显示内容 |
| --- | --- |
| 回报率波形 | 按 10、50、200 或 1000 毫秒窗口统计每秒非零运动报告数 |
| 运动轨迹 | X、Y 两轴等比例显示累计位移 |
| 单次位移 | 每条事件的水平与垂直位移，单位为设备计数 |
| 观察间隔 | 符合条件的独立读取事件之间的时间，未知间隔留空 |

**Motion Replay** 支持播放、暂停、拖动和 0.1× 至 2× 回放，轨迹与波形沿正式段原始时间轴联动，空档不补点。**Motion analysis** 可切换速度图、运动密度、方向雷达和可旋转的 3D 时间轨迹。**Professional analysis** 支持逐点查看、双游标测时以及间隔密度和散点切换。

空档达到 **300 毫秒** 时暂停累计有效时间，继续画圈即可补足。时间轴和全程均值保留全部空档。质量分排除与长空档重叠的窗口，保留较短的低谷。仅凭空档无法判断原因。

可信度单独评估。一次长空档会降低可信度。低可信度不授等级。短样本可获临时分，极少点仅显示活动。请在相同条件下复测，只比较 `MB-MOTION-v4` 协议的报告。

### 单图检查

点击图表右上角的放大图标，用左右按钮或下拉菜单切换图表。双击绘图区或点击 **Fullscreen** 进入全屏。浏览器不支持时铺满当前标签页，按 Esc 逐层退出。

- 滚轮以指针为中心缩放，拖框放大，按住 Shift 拖动平移。触屏可选 **Pan** 或 **Box zoom**。双击时间轴或点击 **Reset** 复位。
- 时间范围从 **Full run** 到 1 毫秒。在 **Polling Spectrum** 框选异常后，切换到 XY、回报率和轨迹图查看对应标记。Hz 数值仍按选中的统计窗口计算。
- 用 ← 和 → 逐点查看。开启 **Measure Δt**，按 Enter 标记两个样本。图表获得焦点时按空格播放或暂停。可调整尾迹长度、查看局部密度与方向扇区距离、旋转 3D 轨迹。
- **Clean View** 保留图表、核心指标及选填的型号。双击图表或按 Esc 恢复控件。

### 导出与隐私

点击图表右上角的下载图标可将当前视图重绘为高清 PNG，包含选填的型号。支持 16:9（3840 × 2160）、9:16（2160 × 3840）、1:1（2160 × 2160）、3:4（2160 × 2880）。

点击 **Save share card** 预览三款全程成绩卡。七种主图与三套模板可自由组合。导出窗口每次默认选择 Orbit 和 Motion Signature，独立于报告主题。可下载 1440 × 1920 PNG（横向 VS 为 1920 × 1440）、GIF 动图或 MP4 视频，或选 **All three designs** 一次下载仅含三份所选格式文件的 ZIP。MP4 需要浏览器支持 H.264 编码。可选单人、双人、多设备和同鼠不同设置。分享卡不含原始文件，设备资料需主动勾选。

导出文件名自动带上已填写的品牌、型号、连接方式和目标回报率。双鼠对比卡包含双方产品，单图、动画和压缩包各有用途标识。**Device details** 只控制卡面信息，分享前请检查文件名。

点击 **Export raw ZIP** 可保存所选轮次的原始记录、分设备 CSV、评分和补录信息。程序不会上传数据。HTML 和原始数据 ZIP 都含采集记录，请仅通过私下渠道分享。

参考分尚未校准，反映 Windows 观察到的运动表现。手速、设置和系统调度都会影响结果，无法据此推断硬件延迟、真实丢包、传感器精度或 DPI。

### 源码与许可

Motion 源码位于 [main 分支](https://github.com/SvenKunkka/mousebench/tree/main)，本次正式版对应 [1.4 标签](https://github.com/SvenKunkka/mousebench/tree/windows-motion-v1.4)。另见[构建说明](https://github.com/SvenKunkka/mousebench/blob/main/BUILD.md)、[英文操作与评分说明](https://github.com/SvenKunkka/mousebench/blob/windows-motion-v1.4/MOTION.md)及 [MIT 许可](https://github.com/SvenKunkka/mousebench/blob/main/LICENSE)。
