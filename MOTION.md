# MouseBench Motion 1.4 for Windows

Portable, unsigned Windows 10/11 x64 application. Check the SHA-256 digest, then run the EXE. No installation, driver, network access or account is needed. A recent Chrome or Edge with local JavaScript and deflate-raw decompression is required to read reports.

## Capture

Choose a mode in the app window and move immediately. Draw steady circles, keep the window in focus and avoid unrelated input. Use Esc to cancel. Reports are saved in Downloads / MouseBench. Completed and timed-out sessions open automatically. If capture stops, read the message and open the saved report manually.

| Mode | Shortcut | Completion |
| --- | --- | --- |
| Quick Test | Q or Enter | Eight active seconds on the locked primary. Concurrent motion lowers confidence. |
| Multi-Mouse Test | M | Eight active seconds on the primary and each additional input with an active window, or timeout. |
| Benchmark | B | Three consecutive single-mouse rounds on the same primary with a fresh warm-up each time. |

Click the primary selector or press D to cycle enumerated Raw Input devices. Auto Detect locks the first device to reach eight motion reports, falling back to the busiest input at the end of warm-up or first motion afterwards. Preselection locks immediately. Motion on other devices is recorded separately. Disconnecting the primary ends the run. No automatic replacement occurs. Device arrival, removal, read failures and lost focus can affect results. Repeat after reconnecting. Some receivers, virtual devices and remote sessions expose multiple mice as one input. Verify the lane count. Absolute coordinates and missing handles cannot be scored.

Each round lasts at most 20 seconds including one second of warm-up. The active clock uses complete 200 ms windows with at least eight movements, 16 counts of travel and movement in three of four quarters. A silence of at least 300 ms pauses the clock. Resume drawing to complete eight active seconds. The active clock controls sample sufficiency only. Low-rate bins stay in the score. A short accidental movement may create an additional lane without a grade.

## Interpret the results

The report reads Windows Raw Input per device. Capture uses QueryPerformanceCounter at each direct read and once for each buffered group. Timestamps describe host observations. The software never synthesizes event spacing. All times are relative to the end of warm-up. Complete 10, 50, 200 and 1000 ms windows keep their original time positions. Silence of at least 300 ms between movements, including leading and trailing silence, excludes overlapping windows from continuous statistics. The full-run mean includes silence. Nothing is interpolated across pauses. A gap cannot identify its cause.

The primary window is 200 ms when the median retained 200 ms rate is below 400 Hz and 50 ms otherwise. Measured Hz is the mean retained primary rate. The report estimates the target from the nearest standard rate on a log scale. Choose 125, 250, 500, 1000, 2000, 4000, 8000 or Custom (1 to 100000 whole Hz) to confirm your intended setting. Auto Detect restores the estimate. The original result is retained. Changing a benchmark primary target updates all three primaries. Enter brand, model, connection, firmware and confirmed CPI under Device details. Edits remain in the tab until exported in the selected round's ZIP.

### Report integrity

A relative event with nonzero X or Y counts as motion even with a button or wheel flag. Classify other events separately as pure zero, button, wheel, both, special or unknown. Absolute input and unidentified devices never become motion. Raw button state without a decoded transition is special. The ring uses all post-warm-up events. Both zero rates divide pure zeros by motion plus pure zeros. Full includes all post-warm-up rows of those two types. Sustained uses complete retained primary windows, with the same elapsed time for Observed (both) and Effective (motion). The target defaults to the nearest standard rate to the observed median, floored at the nonzero estimate. Confirm the intended target for comparisons.

Select a marker or step to a neighboring zero. Inspect the previous and next report, original sequence, 200 ms motion context and selected counts. Drag to compare one time range across the path, XY steps, rates and lanes. Shared bins require movement on every moving input in the same capture. Time alignment across imported recordings is relative only. Zoom presets center on the selected event. Fullscreen and HD PNG preserve the selected range.

A zero run ends at any other report on that device. Singletons and lengths 2–3, 4–7, 8–15 and 16+ are counted separately. Span is first to last observation and requires independent timestamps. A report sharing a timestamp or batch on that device, or read from a buffer, cannot provide interval endpoints. The histogram uses adjacent motion or zero reports only. Divide by the target period and count from each lower edge up to the next edge. Long means at least 1.5 periods. Coverage divides eligible pairs by all adjacent stream pairs. Median, P95, P99, P99.9 and maximum are in milliseconds. The separate Polling Spectrum uses nonzero motion pairs only.

Exact signed delta pairs are compared one, two, four and eight reports apart within consecutive motion, restarting at other input or a 50 ms gap. Repetition may be natural. A 200 ms bin without motion is still. Partial bins, fewer than eight movements or movement in fewer than three quarters give insufficient evidence. Otherwise Low means counts/s below the greater of 100 and one quarter of the observed median Hz. High starts at twice that median, with Medium in between. Less than 60% of measurement time covered by retained Medium or High motion, ambiguous zero reports outside retained bins or insufficient independent timing prevent ranking. These thresholds are uncalibrated. Density affects confidence only. A pause cannot be distinguished reliably from a device issue.

### MB-MOTION-v4

Polling Quality is an uncalibrated score out of 100. Scores do not depend on brand, device model or CPI. Define M as the median retained nonzero primary rate. For an error E and bin width W in ms, loss is max(0, E − 1000/W) divided by M, capped at 1. This allows one report of count granularity. Shape is measured relative to the observed plateau so a constant target shortfall only reduces attainment.

| Component | Points | Fraction earned |
| --- | ---: | --- |
| Target attainment | 25 | Observed Hz divided by target, capped at 1 |
| Continuous stability | 25 | 1 minus mean loss for absolute deviations from M in primary windows |
| P5 retention | 20 | 1 minus loss for M minus P5 |
| Worst 5% retention | 15 | 1 minus loss for M minus the mean of the lowest 5% of windows, count rounded up |
| Sustained consistency | 10 | Same deviation rule on one-second windows, falling back to retained 200 ms windows for short samples |
| Recovery | 5 | 1 minus the mean capped recovery penalty. Full credit without a dip. |

P1 and P5 use linear interpolation on sorted rates. Dips start more than one report below 90% of M. Each consecutive run of dip windows ends on recovery, an excluded window or the end of the recording. Divide the time beyond the first dip bin by 500 ms and cap at 1 per dip. Add one bin before dividing if recovery was unobserved. View individual deductions, lowest windows, P1, dip depth, frequency and recovery in Score breakdown. Click a dip to inspect it.

Integrity 1.4 adds the weighted components above to form B. Only attainment uses Observed. The remaining five components use the nonzero trace, so padding cannot smooth out a dip. Let S = Effective / Observed for retained windows, F = full nonzero share and C = the same weighted score with Effective attainment at the same target.

**Quality = min(B × S, C, 100 × F)**, rounded to two decimals. Because S × min(1, Observed / Target) equals min(S, Effective / Target), the same attainment shortfall is charged once. Adding zeros to an unchanged nonzero trace cannot increase any scaled component. The full cap includes zero runs across excluded windows. Half zeros means at most 50 points and 90% means at most 10. The separate 1.3 result uses its own original target estimate or the saved 1.3 quality when available. Scores are uncalibrated. No motion means no score.

 Performance Score rounds 1000 × min(1, (Effective Hz / 8000)^0.25) × unrounded Polling Quality / 100. This secondary metric rewards higher rates and is hidden on share cards by default.

Grades use displayed quality. S+ starts at 99, S at 97, A+ at 94, A at 90, B at 85, C at 80 and D at 70. Lower scores show Needs Review. Low confidence has no grade.

- Insufficient Data shows activity only for unidentified inputs, fewer than 16 movements, less than 200 ms of retained primary bins or a zero median.
- Provisional means less than four active seconds. Reference covers other non-High results. Only Verified (High confidence) enters ranking.
- Confidence is independent of the numeric score. Movement on another input in a single-mouse mode, queueing, gaps, device changes or limited motion can reduce it to Medium. Read errors, interrupted runs, unidentified input, frequent batching, fewer than 5% individually timed intervals, repeated long gaps, four short gaps, less than eight active seconds, under 75% coverage or fewer than six retained seconds can reduce it to Low. Read the device warnings before comparing scores.
- Benchmark shows median and range for three available primary scores, each round’s motion conditions, and full and sustained zero rates weighted by report count. Select a round to inspect it. Repeat when the range exceeds two points, confidence drops, settings differ or a round is missing. This is a retest suggestion, not a calibrated tolerance.

## Explore and compare

The Device Activity Timeline appears first for multiple inputs or rounds. Each lane separates segments at 50 ms gaps and marks isolated points. Shading means concurrent lane activity on the aligned measurement axes. For independent rounds this shows matching relative times only. Expand Exact activity segments to read endpoints. Hover or select a lane. Box zoom, use the wheel, Shift-drag or select Pan. Reset restores the full range. Fullscreen expands the timeline. HD PNG redraws it at 3840 pixels wide.

Play, pause and scrub Motion Replay from 0.1× to 2×. The time range links all device plots. Scores and the quality radar always describe full runs. Other comparisons follow the visible range of the selected recording. Trajectories start at each device's first visible position. Normalize each path by its maximum excursion or estimate millimeters from confirmed CPI using counts × 25.4 / CPI. Without confirmed CPI that device is omitted from the physical view. Compare polling in 50 ms bins, X and Y displacement, individual intervals and five quality components. Interval plots omit unknown timing, including grouped and buffered neighbors.

Select A Orbit, B Circuit or C Print. Expand any chart or double-click for fullscreen. Use the chart menu for Motion Signature, report rate, XY Oscilloscope, Polling Spectrum, Speed Map, both density views, Direction Radar and 3D Motion Helix. Switch views without losing the selected range. Zoom down to 1 ms, pan, rotate the helix, adjust trails or box a spectrum outlier. Use arrows for individual samples, Measure Δt and Enter for two cursors, Space for replay and Esc to leave a layer. Clean View shows metrics with an optional model. Individual chart PNGs support 3840 × 2160, 2160 × 3840, 2160 × 2160 and 2160 × 2880.

Import local ZIP or HTML recordings with embedded raw data. The report reads data only and never runs imported scripts. Earlier scores appear separately when available. Missing diagnostics show N/A. All comparisons recompute v4 from raw events. Up to 16 total rounds can be loaded. Clear history removes imported runs from this tab.

## Share and keep the originals private

Save share card defaults to Solo, Orbit and Motion Signature. Pick one of seven solo visuals including Integrity, VS, Multi-device (up to eight entries) or Same mouse / settings. Select a single design or all three in one ZIP. PNG is 1440 × 1920. GIF and MP4 are four seconds at 480 × 640 and 720 × 960 respectively. VS swaps width and height for landscape output. MP4 requires H.264 encoding support. Cards always show protocol, confidence and result status. Device details and performance are optional. Inspect your card before sharing.

Export filenames use the entered brand, model, connection and target Hz. A VS card names both mice. Charts, animations and ZIPs have distinct names. The Device details checkbox controls the picture only. Check filenames before sharing.

- A single-device file can look like MouseBench-v4-Example-M7-USB-2000Hz-D1-Q98.90-Cards-Solo-signature-A-Orbit.png. Chart exports use the focus view's model if filled in. Blank labels are skipped. Device IDs and round or history numbers distinguish matching names.
- Raw ZIPs identify the selected round's devices. The original data filenames inside stay fixed for reimport. Share bundles and each design inside use the selected devices and format. Timeline and comparison images name the lanes they show.
- The target is the confirmed setting or the automatic estimate. Filename labels omit firmware, CPI and hardware IDs. Windows-unsafe characters are replaced. Long names are shortened and large groups can end in a remaining-device count. Repeated downloads in one open report get numeric suffixes. Your browser handles existing files on disk.
- The change applies to reports created by this build. Older offline HTML files contain their original code. Import their raw data into a new report to use the new filenames.

Export raw ZIP saves the selected round, including warm-up, incidental inputs, original raw.csv, per-device files, source.json, summary.json, analysis.json and metadata.csv. Integrity-README.txt explains integrity.json, each device summary and the five device-keyed tables zero-reports.csv, zero-streaks.csv, repeated-motion.csv, motion-windows.csv and interval-distribution.csv. Repeat for other benchmark rounds or keep the original HTML containing all three. Files can include input patterns, button activity, VID/PID and manually entered information. Interface paths, serial numbers and system handles are not collected in the report. No recording or image is uploaded.

These measurements describe Windows observations. Hand motion, device settings, drivers and scheduling affect the result. Synthetic tests exercise eight event streams at 8000 Hz. Physical four-mouse concurrency, actual device timing and hot-plug behavior need validation on real hardware. No result establishes sensor accuracy, hardware latency, packet loss or DPI.
