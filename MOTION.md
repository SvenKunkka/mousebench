# MouseBench Motion 1.2 for Windows

## Start a run

1. Download MouseBench-Motion-1.2-win-x64.exe and run it directly, or choose Extract All on the ZIP and open the EXE inside. You do not need to install Go, drivers or other dependencies. The executable is unsigned. Check its source and compare the SHA-256 digest against SHA256SUMS.txt. In PowerShell, run Get-FileHash .\MouseBench-Motion-1.2-win-x64.exe in the download folder.
2. Click once inside the application. Use one mouse to draw continuous circles. Keep the window active. The first identifiable device reporting relative movement becomes the selected mouse. If prompted, draw larger circles a little faster.
3. After a one-second warm-up, the app collects eight seconds of active motion. The entire run ends within 15 seconds. A gap of 300 ms or longer pauses accumulation. Continue moving to make up the missing time.
4. The report opens automatically. If needed, open the latest HTML file in Downloads / MouseBench with a current version of Edge or Chrome and JavaScript enabled. The file works offline.
5. To repeat, return to the application and click again. Losing focus, disconnecting the selected device or pressing Esc ends the run and saves the recording. Reconnect or bring the window back into focus before restarting.

## Read the report

The report measures nonzero relative movement received by Windows. Hand speed, mouse settings, the wireless environment and host scheduling can affect results. These observations cannot establish hardware latency, packet loss, sensor accuracy or DPI.

Switch report layouts at the top. A · Orbit opens first and highlights the path, B · Circuit emphasizes the report rate and C · Print combines a poster with the results. All four measurement charts and the motion analysis panel open together. Hover or touch to inspect the motion report rate, equal-scale path, per-event X/Y movement and available observation intervals. Change the rate window above the report rate chart. Use the time range and slider below it to zoom and pan all four charts. The display settings do not change the score.

Hatching marks long gaps of unknown cause. Dots identify short gaps between 50 and 300 ms. The full mean includes all time after warm-up. Sustained Hz is the mean of retained primary windows. Coverage is the proportion of complete primary windows retained.

### Explore a run

- Motion Signature draws cumulative movement with equal scales. Start and end markers identify the visible range. Breaks of 50 ms or more interrupt the line.
- Motion Replay follows measurement time at 0.1×, 0.25×, 0.5×, 1× or 2×. Play, pause or drag the slider. A gap interrupts the moving marker. The score appears at the end if available. Reduced motion disables the particle trail. Playback and automatic rotation require a manual start.
- Speed Map colors the path by relative travel per 10 ms in counts/s. The last partial window uses its actual duration. Hover or touch to see time, displacement and the report rate in the selected window. Speed depends on mouse settings.
- Motion Density shows the frequency of cumulative positions or per-event ΔX and ΔY pairs. Color uses a smoothed log histogram. The contours highlight repeated pairs.
- Direction Radar adds distance in 36 sectors of 10 degrees. Up corresponds to negative input Y. Each stack separates speed into three equal ranges of the full-run peak.
- 3D Motion Helix uses position on X and Y and measurement time on Z. Drag or use arrow keys to rotate. Zoom, turn on automatic rotation or pause it.
- XY Oscilloscope offers split tracks, an overlay and an XY plot. Toggle X and Y in time views. Choose a shorter time span to inspect events. Enable Measure Δt and click two samples or use arrow keys and Enter. The display preserves individual samples, including extrema. Events observed together can share a timestamp.
- Polling Spectrum shows time against individually observable intervals. Switch to Scatter for individual dots. Batch intervals without separate observations remain blank.

The X and Y movement tracks share a time axis. The interval chart uses a log scale and a side histogram of log counts. Highlights above 1 ms are visual aids only. The report rate axis follows the values in view. Use the arrow keys on a chart to inspect samples and Escape to clear the readout.

Use Choose report to open a local HTML file and Reset to clear the comparison. The system file picker uses the language of your operating system. Compare reports only under equivalent conditions with the same MB-MOTION-v2 protocol. The comparison tool also reads earlier MB-MOTION-v2 reports with localized confidence labels. Other protocols and low-confidence runs are excluded.

## Focus on one chart

Use the expand icon at the top right of a plot. Switch charts with the arrows or the chart menu. Double-click a plot or choose **Fullscreen**. If the browser blocks fullscreen, the chart fills the tab. Press Esc to leave one layer at a time.

- Roll the wheel to zoom around the pointer, drag a box to zoom in or Shift-drag to pan. On touchscreens, select **Pan** or **Box zoom**. Double-click a time axis or choose **Reset** to start over.
- Zoom from **Full run** down to 1 ms. Box a cluster in **Polling Spectrum** and check the marked events in the XY tracks, rate chart and path. The Hz values still use the selected rate window.
- Step with ← and →. Use **Measure Δt** and Enter to mark two samples. Space plays or pauses when the chart has focus. Adjust trail length, inspect local density or sector travel, and rotate the 3D view.
- **Clean View** shows the chart, metrics and an optional model name. Double-click the chart or press Esc to restore controls.

The time presets are Full run, 2 s, 1 s, 500 ms, 100 ms, 50 ms, 10 ms and 1 ms. Zoom changes the displayed interval only. Dots on the zoomed rate chart mark actual event times at the original window rate. You can step across events with the same timestamp. Their separate arrival times are unknown.

In Motion Signature, choose a trail of 30, 105, 300 or 1000 ms, or turn it off. The density readout counts samples within 12 display pixels of the pointer. The neighborhood changes with zoom. Radar angles increase counterclockwise from right. In 3D, drag to rotate and Shift-drag to pan. Use Shift with the left or right arrow key to step through samples while keeping the viewing angle.

To export one chart with its current time range, display mode and optional model label, choose PNG in focus view. The chart is redrawn for 16:9 (3840 × 2160), 9:16 (2160 × 3840), 1:1 (2160 × 2160) or 3:4 (2160 × 2880). The image includes the model text you enter. The separate share cards always use the full run and omit this text.

## Measurement and scoring

The live rate uses the most recent complete 200 ms window. An active window requires at least eight nonzero movements, 16 counts of total travel and movement in at least three of its four 50 ms subwindows.

A gap of at least 300 ms between movements, including silence at either end, suspends active time. The app withdraws credit for any affected boundary window. Each of the 10, 50, 200 and 1000 ms grids independently omits complete windows that overlap a long gap, even partially. A window that only touches the gap without overlap remains eligible. The original timeline is preserved. Shorter fluctuations remain in the analysis. A gap does not cause a second score deduction.

The primary window is 200 ms when the median of retained 200 ms windows is below 400 Hz and 50 ms otherwise. P5 is the fifth percentile with linear interpolation at (n − 1) × 0.05 in the sorted series. MAD is the median absolute deviation. Stability is the fraction of retained windows with positive rates within 10% of a positive median, allowing at least one report of tolerance. The longest dip measures consecutive zero rates or rates below 80% of the median, resetting at gaps. Consistency uses the stability rule on retained one-second windows. Motion intensity groups retained 200 ms windows by distance terciles, placing ties in the lower group.

The continuous motion score is an uncalibrated reference out of 1000. Limit each multiplier to 0–1, add the four contributions and round once.

- Rate contributes 400 × [log₂(sustained Hz / 125) / 6].
- Stability contributes 300 × primary stability.
- Low-end performance contributes 200 × [primary P5 / max(1, primary median Hz)].
- Consistency contributes 100 × one-second stability.

Confidence is independent of the score. One long gap lowers confidence to at most Medium even after sufficient movement. Repeat the run to confirm. Low confidence hides the score.

Low confidence applies to incomplete runs, read errors, multiple relative devices during measurement, more than 50% batched events, more than 75% buffered reads, two or more long gaps, at least four short gaps, less than eight active seconds, under 75% primary coverage, fewer than six retained one-second windows, fewer than 75% active windows among retained 200 ms windows, or more stationary than moving events.

Confidence is at most Medium with unidentified or absolute input, more than 10% batched events, more than 25% buffered reads, a short or long gap, fewer than 90% active windows among retained 200 ms windows, or stationary events exceeding 25% of moving events. Otherwise confidence is High. These thresholds have not been calibrated against physical devices.

## Export and privacy

Choose **Save share card**. The picker always opens on A · Orbit with Motion Signature and PNG. Six visuals combine with the three designs. The thumbnails show the full run even when the report is zoomed. Choose one design for a direct download or **All three designs** for a single ZIP containing exactly three files. Cancel or press Escape before encoding to close without downloading.

- PNG saves a 1440 × 1920 still.
- GIF saves a 480 × 640 loop at 12 frames per second.
- MP4 saves a silent 720 × 960 H.264 video at 24 frames per second. Use PNG or GIF if the browser lacks an H.264 encoder.
- Both animations condense the full measurement timeline into 3.5 seconds and hold the final frame for half a second. Use Motion Replay at 1× for real-time inspection. Animation export requires recorded motion.

Cards show the score when available and a visualization without attaching raw events or device metadata. The visual itself can reveal a movement pattern. Review it before sharing.

Select **Export raw ZIP** to save the full recording. For repeatability, try three runs under the same conditions and give each ZIP a distinct name. The app uploads nothing. The HTML report and raw ZIP contain the full recording. Share them privately and avoid publishing them in a public repository.

- raw.csv includes warm-up and measurement events. seq is the event order. device is a run-local alias, with D0 for unknown input. observed_ns records relative monotonic time in nanoseconds. The unit does not imply nanosecond accuracy. batch, batch_size and source describe the read.
- dx and dy are the input values. x and y are cumulative relative movement by device. distance_counts records travel per event. Absolute or unidentified input does not increment these totals. mouse_flags, buttons and raw_buttons retain input flags. input classifies motion, stationary, button or wheel, and absolute input. phase identifies warm-up or measurement. quality marks exclusions, queues, batches and gaps.
- interval_ns is available only for adjacent, individually read nonzero movements from the selected device with increasing timestamps. Events in a batch share an observation time. Unknown intervals are blank. long_gap marks movement after a long gap. short_gap and possible_backlog mark shorter gaps depending on nearby buffered reads. These labels do not establish the cause.
- summary.json contains application and protocol versions, status, confidence, reasons and statistics. FullHz includes gaps. Hz is the retained primary mean. Interruptions uses nanoseconds relative to the measurement start. Gaps counts short gaps. Rates stores each complete original series. Omit marks excluded windows. Replay identifies reprocessed recordings. Preview remains the machine-readable reference score field for compatibility.
- metadata.csv is an optional template for model, nominal_hz, dpi, connection, firmware and round. No name, serial number or computer path is required.
