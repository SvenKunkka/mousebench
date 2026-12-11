import Foundation
import MouseBenchCore

struct Check {
    static var failures = 0

    static func ok(_ condition: Bool, _ message: String, file: StaticString = #file, line: UInt = #line) {
        if !condition {
            failures += 1
            print("FAIL \(file):\(line) \(message)")
        }
    }

    static func eq<T: Equatable>(_ actual: T, _ expected: T, _ message: String = "", file: StaticString = #file, line: UInt = #line) {
        if actual != expected {
            failures += 1
            print("FAIL \(file):\(line) \(actual) != \(expected) \(message)")
        }
    }

    static func near(_ actual: Double, _ expected: Double, _ accuracy: Double, file: StaticString = #file, line: UInt = #line) {
        if abs(actual - expected) > accuracy {
            failures += 1
            print("FAIL \(file):\(line) \(actual) != \(expected) ± \(accuracy)")
        }
    }
}

func sequence(_ steps: [(Int64, Int32)]) -> [HIDReport] {
    var time: Int64 = 0
    var reports: [HIDReport] = []
    for (offset, step) in steps.enumerated() {
        if offset > 0 { time += step.0 }
        reports.append(HIDReport(timeNs: time, dx: step.1, dy: 0, deviceName: "fixture", deviceKey: "fixture"))
    }
    return reports
}

func testPercentileType7IsLocked() {
    let values = [1.0, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    Check.eq(Percentile.type7(values, p: 0), 1)
    Check.eq(Percentile.type7(values, p: 1), 10)
    Check.eq(Percentile.type7(values, p: 0.5), 5.5)
    Check.near(Percentile.type7(values, p: 0.01), 1.09, 1e-12)
    Check.near(Percentile.type7(values, p: 0.99), 9.91, 1e-12)
    Check.near(Percentile.type7(values, p: 0.999), 9.991, 1e-12)
    let summary = DistributionMath.summarize([2, 4, 4, 4, 5, 5, 7, 9])!
    Check.eq(summary.minimum, 2)
    Check.eq(summary.maximum, 9)
    Check.eq(summary.mean, 5)
    Check.eq(summary.range, 7)
    Check.eq(summary.median, 4.5)
    Check.near(summary.standardDeviation, (32.0 / 7.0).squareRoot(), 1e-12)
    Check.near(summary.p99, Percentile.type7([2, 4, 4, 4, 5, 5, 7, 9], p: 0.99), 1e-12)
}

func testLongGapThenLargeMoveLockPoint() {
    let reports = sequence([
        (125_000, 13), (125_000, 13), (125_000, 13), (125_000, 13),
        (125_000, 13), (125_000, 13), (125_000, 13), (125_000, 13),
        (7_397_500, 701),
        (125_000, 13),
    ])
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 8000)
    let hits = diagnosis.events.filter { $0.label == .longGapLargeMove }
    Check.eq(hits.count, 1)
    Check.eq(hits[0].dx, 701)
    Check.eq(hits[0].dy, 0)
    Check.near(hits[0].intervalMs, Double(7_397_500) / 1_000_000, 1e-9)
    Check.ok(!diagnosis.events.contains { $0.dx == 701 && $0.label != .longGapLargeMove }, "701 只能是长间隔后大位移")
}

func testShortGapElevatedMoveIsNotTheLargeMoveClass() {
    let reports = sequence([
        (125_000, -7), (125_000, -7), (125_000, -7), (125_000, -7),
        (125_000, -7), (125_000, -7), (125_000, -7), (125_000, -7),
        (524_000, -22),
        (125_000, -7),
    ])
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 8000)
    let hits = diagnosis.events.filter { $0.label == .shortGapElevatedMove }
    Check.eq(hits.count, 1)
    Check.eq(hits[0].dx, -22)
    Check.near(hits[0].intervalMs, 0.524, 1e-9)
    Check.ok(!diagnosis.events.contains { $0.label == .longGapLargeMove }, "短间隔抬高不能标成第 1 类")
    Check.ok(!diagnosis.events.contains { $0.dx == -22 && $0.label != .shortGapElevatedMove }, "-22 只能是短间隔后位移抬高")
}

func testLateCatchesUpWithoutBeingCalledLost() {
    let reports = sequence([
        (125_000, 13), (125_000, 13), (125_000, 13), (125_000, 13),
        (125_000, 13), (125_000, 13), (125_000, 13), (125_000, 13),
        (500_000, 13),
        (60_000, 13), (60_000, 13), (60_000, 13),
    ])
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 8000)
    let hits = diagnosis.events.filter { $0.label == .late }
    Check.eq(hits.count, 1)
    Check.near(hits[0].intervalMs, 0.5, 1e-9)
    Check.eq(hits[0].dx, 13)
    Check.ok(!diagnosis.events.contains { $0.label == .longGapLargeMove || $0.label == .batchArrival }, "迟到不是丢失或批量")
}

func testBatchArrivalAfterLongGap() {
    let reports = sequence([
        (125_000, 13), (125_000, 13), (125_000, 13), (125_000, 13),
        (3_000_000, 13),
        (5_000, 13), (5_000, 13), (5_000, 13),
    ])
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 8000)
    Check.eq(diagnosis.events.map(\.label), [.batchArrival])
    Check.eq(diagnosis.batchNearZeroIndices.count, 3)
    let kept = SeriesBuilder.intervals(reports: reports, skipping: diagnosis.batchNearZeroIndices)
    Check.ok(!kept.contains { abs($0 - 0.005) < 1e-9 }, "近零批量间隔要离开统计")
    Check.ok(kept.contains { abs($0 - 3) < 1e-9 }, "长间隔本身还在")
}

func testSlowPauseKeepsTheWiredMicroGap() {
    let reports = sequence([
        (125_000, 1), (125_000, 1), (125_000, 1), (125_000, 1),
        (1_993_000, 1),
        (125_000, 1),
    ])
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 1000)
    let hits = diagnosis.events.filter { $0.label == .slowPause }
    Check.eq(hits.count, 1)
    Check.near(hits[0].intervalMs, 1.993, 1e-9)
    Check.eq(hits[0].dx, 1)
    Check.ok(!diagnosis.events.contains { $0.label == .late || $0.label == .longGapLargeMove }, "微动空档不是迟到")
}

func testIdleGapAndEmptyPacketsStayDifferent() {
    let idle = sequence([(10_000_000, 0), (10_000_000, 0)])
    Check.ok(Analyzer.diagnose(reports: idle, userHz: 1000).events.isEmpty, "静止长间隔不是异常")
    let gapWithoutEmpty = sequence([(125_000, 5), (10_000_000, 5)])
    Check.eq(RateMath.snapshot(reports: gapWithoutEmpty).emptyRatio, 0)
    let empties = sequence([(125_000, 5), (125_000, 0), (125_000, 5)])
    Check.eq(empties.filter(\.isZeroDisplacement).count, 1)
    Check.near(RateMath.snapshot(reports: empties).emptyRatio, 1.0 / 3.0, 1e-12)
    Check.ok(RateMath.snapshot(reports: empties).emptyRatio != RateMath.snapshot(reports: gapWithoutEmpty).emptyRatio, "空包率和长间隔不是同一个数")
}

func testSyntheticRecordHitsEveryLabelAndKeepsZeros() {
    let (info, reports) = Synthetic.session()
    Check.ok(info.synthetic, "合成标记")
    Check.eq(info.nominalHertz, 8000)
    Check.ok(reports.filter(\.isZeroDisplacement).count > 0, "零位移要留下")
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: info.nominalHertz)
    let labels = Set(diagnosis.events.map(\.label))
    Check.ok(labels.isSuperset(of: Set(DiagnosisLabel.allCases)), "五类标签都要出现，实际 \(labels)")
    let large = diagnosis.events.filter { $0.label == .longGapLargeMove }
    Check.eq(large.count, 1)
    Check.eq(large[0].dx, 701)
    Check.near(large[0].intervalMs, 7.3975, 1e-6)
    let raised = diagnosis.events.filter { $0.dx == -22 }
    Check.eq(raised.map(\.label), [.shortGapElevatedMove])
    Check.near(raised[0].intervalMs, 0.524, 1e-6)
    let intervals = SeriesBuilder.points(reports: reports, kind: .interval)
    Check.near(intervals.map(\.value).max() ?? 0, 7.3975, 1e-6)
    let nominal = NominalRate.resolve(userHz: 8000, intervalsMs: [8, 8, 8])
    Check.eq(nominal.hertz, 8000)
    Check.ok(nominal.fromUser, "填写值优先")
    let snapped = NominalRate.resolve(userHz: nil, intervalsMs: [0.5, 0.5, 0.5, 0.52, 8, 9])
    Check.eq(snapped.hertz, 2000)
    Check.ok(!snapped.fromUser, "未填写才归档")
}

func testNominalSnapUsesTheFasterStretch() {
    let fast = NominalRate.resolve(userHz: nil, intervalsMs: Array(repeating: 0.125, count: 20) + [20, 20, 20])
    Check.eq(fast.hertz, 8000)
    let slow = NominalRate.resolve(userHz: nil, intervalsMs: Array(repeating: 8.0, count: 12))
    Check.eq(slow.hertz, 125)
}

func testCPIAngleButtonsWheelAndDual() {
    var held: [HIDReport] = []
    var time: Int64 = 0
    for _ in 0..<2 {
        held.append(HIDReport(timeNs: time, dx: 30, dy: 40, buttons: 0x01))
        time += 1_000_000
    }
    held.append(HIDReport(timeNs: time, dx: 0, dy: 0, buttons: 0))
    let passes = CPIMath.passes(reports: held, distanceCentimeters: 10, nominalDPI: 20)
    Check.eq(passes.count, 1)
    Check.near(passes[0].counts, 100, 1e-9)
    Check.near(passes[0].countsPerCentimeter, 10, 1e-9)
    Check.near(passes[0].dpi, 25.4, 1e-9)
    Check.near(passes[0].deviation!, (25.4 - 20) / 20, 1e-9)

    let angled = [
        HIDReport(timeNs: 0, dx: 100, dy: 10),
        HIDReport(timeNs: 1_000_000, dx: -100, dy: 0),
    ]
    let sweep = AngleMath.sweep(reports: angled)
    Check.eq(sweep.strokeCount, 2)
    let expected = atan2(10.0, 100.0) * 180 / .pi
    Check.near(sweep.rightMeanDegrees!, expected, 1e-9)
    Check.near(sweep.leftMeanDegrees!, 0, 1e-9)
    Check.near(sweep.leftRightDifference!, -expected, 1e-9)

    let edges: [(Int64, UInt8)] = [
        (0, 0),
        (1_000_000, 0x01),
        (6_000_000, 0),
        (20_000_000, 0x01),
        (25_000_000, 0),
        (200_000_000, 0x01),
        (210_000_000, 0),
    ]
    let clicks = edges.map { HIDReport(timeNs: $0.0, dx: 0, buttons: $0.1) }
    let buttons = ButtonMath.buttons(reports: clicks, chatterThresholdMs: 80)
    Check.eq(buttons[0].presses, 3)
    Check.eq(buttons[0].releases, 3)
    Check.eq(buttons[0].chatterCount, 1)
    Check.near(buttons[0].durationsMs[0], 5, 1e-9)

    let wheelReports = [1, 1, -1].enumerated().map { index, notch in
        HIDReport(timeNs: Int64(index) * 1_000_000, dx: 0, wheel: Int32(notch))
    }
    let wheel = ButtonMath.wheel(reports: wheelReports)
    Check.eq(wheel.signedNotches, 1)
    Check.eq(wheel.absoluteNotches, 3)
    Check.eq(wheel.bounceCount, 1)
    let longRun = [1, 1, 1, 1, 1, -1].enumerated().map { index, notch in
        HIDReport(timeNs: Int64(index) * 1_000_000, dx: 0, wheel: Int32(notch))
    }
    Check.eq(ButtonMath.wheel(reports: longRun).bounceCount, 0)

    let reference = (0..<10).map { HIDReport(timeNs: Int64($0), dx: 10) }
    let target = (0..<10).map { HIDReport(timeNs: Int64($0), dx: 5) }
    let dual = DualMath.compare(reference: reference, target: target, targetNominalDPI: 800)
    Check.near(dual.pathRatio!, 0.5, 1e-12)
    Check.near(dual.suggestedTargetDPI!, 1600, 1e-9)
}

func testImportsAndExport() {
    let csv = """
    xCount,yCount,Time (ms),buttonflags
    1,-2,0,1
    0,0,0.125,1
    4,0,1.5,0
    """
    let imported = Importers.mouseTesterCSV(csv)
    Check.ok(imported.succeeded, imported.failureReason ?? "csv")
    Check.eq(imported.reports.map(\.dx), [1, 0, 4])
    Check.eq(imported.reports[0].buttons, 1)
    Check.ok(imported.reports[1].isZeroDisplacement, "csv 零位移")

    let log = """
    [    1.000000 ms] Delta -> X: +3, Y: -2 | Trajectory -> X: +3, Y: -2 | Report: 1 | Interval ms: —
    [    2.500000 ms] Delta -> X: +0, Y: +0 | Trajectory -> X: +3, Y: -2 | Report: 2 | Interval ms: 1.500000000
    """
    let lab = Importers.mouseLabLog(log)
    Check.eq(lab.reports.count, 2)
    Check.eq(lab.reports[0].dx, 3)
    Check.eq(lab.reports[0].dy, -2)
    Check.ok(lab.reports[1].isZeroDisplacement, "日志零位移")

    let html = """
    <html><script>Plotly.newPlot("id", [{"name":"ΔX","x":[0,1.5],"y":[1,-4]},{"name":"ΔY","x":[0,1.5],"y":[2,0]}], {});</script></html>
    """
    let drawn = Importers.windowsHTML(html)
    Check.ok(drawn.succeeded, drawn.failureReason ?? "html")
    Check.eq(drawn.reports.map(\.dx), [1, -4])
    Check.eq(drawn.reports.map(\.dy), [2, 0])
    let missing = Importers.windowsHTML("<html><p>只有一张图</p></html>")
    Check.ok(!missing.succeeded, "失败的 HTML 不能装成成功")
    Check.ok(!(missing.failureReason ?? "").isEmpty, "要说明原因")
    Check.ok(missing.reports.isEmpty, "失败时没有报告")

    let (info, reports) = Synthetic.session()
    let diagnosis = Analyzer.diagnose(reports: reports, userHz: 8000)
    let csvOut = Exporters.csv(reports: reports)
    Check.ok(csvOut.contains("zero_displacement"), "csv 头")
    Check.ok(csvOut.contains(",1,"), "有零位移标记")
    let score = BenchScoreMath.evaluate(reports: reports, nominalHertz: info.nominalHertz, connection: info.connection)
    let identity = DeviceIdentity(productName: reports[0].deviceName, vendorID: 0, productID: 0, transport: .unknown)
    let page = Exporters.html(info: info, reports: reports, diagnosis: diagnosis, range: nil, score: score, identity: identity, modelName: "")
    Check.ok(page.contains("合成数据"), "html 标明合成")
    Check.ok(page.contains("长间隔后大位移"), "html 事件")
    Check.ok(page.contains("短间隔后位移抬高"), "html 第二类")
    Check.ok(page.contains("不能单独证明"), "html 限制")
    Check.ok(page.contains("mb-2"), "html 口径")
    Check.ok(page.contains("这一套"), "html 写明哪一套")
    Check.eq(score.setName, "2.4G")
    Check.eq(score.longGapLarge, 5000)
    Check.eq(score.eventCounts.longGapLargeMove, 1)
    Check.ok(page.contains("只能比较同一口径"), "html 口径限制")
    Check.ok(page.contains("不能证明无线掉包"), "html 不能证明固件问题")
    Check.ok(page.contains("总分"), "html 总分")
    Check.ok(page.contains(String(score.total)), "html 写出总分 \(score.total)")
    Check.ok(page.contains("短板是\(score.shortcoming)"), "html 短板")
    Check.ok(page.contains("规格符合"), "html 规格子分")
    Check.ok(page.contains("有线长间隔") || page.contains("长间隔后大位移"), "html 写出这一套的长间隔子分")
    Check.ok(page.contains("合成鼠标"), "html 产品名")
    Check.ok(!page.contains("http://") && !page.contains("https://"), "html 不联网")
}

func steadyReports(intervalNs: Int64, count: Int, dx: Int32 = 13) -> [HIDReport] {
    var time: Int64 = 0
    var reports: [HIDReport] = []
    for index in 0..<count {
        if index > 0 { time += intervalNs }
        reports.append(HIDReport(timeNs: time, dx: dx, deviceName: "fixture", deviceKey: "fixture"))
    }
    return reports
}

func testScoresLockTheFormula() {
    let fast = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 125_000, count: 16_001),
        nominalHertz: 8000,
        connection: .wired
    )
    Check.eq(fast.available, true)
    Check.eq(fast.formula, "mb-2")
    Check.eq(fast.setName, "有线")
    Check.eq(fast.specification, 10000)
    Check.eq(fast.stability, 10000)
    Check.eq(fast.wiredLongGap, 10000)
    Check.eq(fast.wiredLongGapCount, 0)
    Check.eq(fast.longGapLarge, nil)
    Check.eq(fast.total, 10000)

    let slow = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 1_000_000, count: 2_001),
        nominalHertz: 1000,
        connection: .wired
    )
    Check.eq(slow.specification, 10000)
    Check.eq(slow.stability, 10000)
    Check.eq(slow.wiredLongGap, 10000)
    Check.eq(slow.total, 10000)
    Check.eq(slow.total, fast.total, "绝对 Hz 没有被拿来加权")

    let offSpec = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 1_000_000, count: 2_001),
        nominalHertz: 8000,
        connection: .wired
    )
    Check.eq(offSpec.stability, 10000)
    Check.eq(offSpec.specification, 1250)
    Check.ok(offSpec.specification != 10000, "规格符合不是 10000")
    Check.eq(offSpec.total, 5250)
    Check.ok(offSpec.total < 10000, "总分低于 10000")

    let oneGap = BenchScoreMath.evaluate(reports: wiredWithLongGaps(1), nominalHertz: 8000, connection: .wired)
    Check.eq(oneGap.stability, 10000)
    Check.eq(oneGap.specification, 10000)
    Check.eq(oneGap.wiredLongGapCount, 1)
    Check.eq(oneGap.wiredLongGap, 5000)
    Check.eq(oneGap.total, 8500)

    let twoGaps = BenchScoreMath.evaluate(reports: wiredWithLongGaps(2), nominalHertz: 8000, connection: .wired)
    Check.eq(twoGaps.wiredLongGapCount, 2)
    Check.eq(twoGaps.wiredLongGap, 0)
    Check.eq(twoGaps.total, 7000)

    let radio = BenchScoreMath.evaluate(reports: radioWithOneLargeMove(), nominalHertz: 8000, connection: .radio)
    Check.eq(radio.setName, "2.4G")
    Check.eq(radio.eventCounts.longGapLargeMove, 1)
    Check.eq(radio.longGapLarge, 5000)
    Check.eq(radio.stability, 10000)
    Check.eq(radio.specification, 10000)
    Check.eq(radio.total, 7500)
    Check.ok(radio.longGapLarge != 0, "一条长间隔后大位移不能把子分扣成 0")

    let bluetooth = BenchScoreMath.evaluate(reports: radioWithOneLargeMove(), nominalHertz: 8000, connection: .bluetooth)
    Check.eq(bluetooth.setName, "蓝牙")
    Check.eq(bluetooth.longGapLarge, 5000)
    Check.eq(bluetooth.total, 7500)

    let raised = BenchScoreMath.evaluate(reports: withShortRaise(true), nominalHertz: 8000, connection: .wired)
    let flat = BenchScoreMath.evaluate(reports: withShortRaise(false), nominalHertz: 8000, connection: .wired)
    Check.eq(raised.eventCounts.shortGapElevatedMove, 1)
    Check.eq(flat.eventCounts.shortGapElevatedMove, 0)
    Check.eq(raised.total, flat.total)
    Check.eq(raised.total, 10000)
    let raisedRadio = BenchScoreMath.evaluate(reports: withShortRaise(true), nominalHertz: 8000, connection: .radio)
    let flatRadio = BenchScoreMath.evaluate(reports: withShortRaise(false), nominalHertz: 8000, connection: .radio)
    Check.eq(raisedRadio.total, flatRadio.total)

    let unset = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 125_000, count: 16_001),
        nominalHertz: 8000,
        connection: .unset
    )
    Check.eq(unset.available, false)
    Check.eq(unset.refusal, "未选连接，不出分")

    let blank = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 1_000_000, count: 2_001),
        nominalHertz: nil,
        connection: .wired
    )
    Check.eq(blank.specification, nil)
    Check.eq(blank.specificationNote, "规格未填，这一项没有计入")
    Check.eq(blank.stability, 10000)
    Check.eq(blank.wiredLongGap, 10000)
    Check.eq(blank.total, 10000)
    let blankPage = Exporters.html(
        info: SessionInfo(connection: .wired),
        reports: steadyReports(intervalNs: 1_000_000, count: 2_001),
        diagnosis: Analyzer.diagnose(reports: steadyReports(intervalNs: 1_000_000, count: 2_001), userHz: nil),
        range: nil,
        score: blank
    )
    Check.ok(blankPage.contains("规格未填，这一项没有计入"), "html 要写规格未填")
    Check.ok(blankPage.contains("10000"), "html 写出重新归一后的总分")

    let refused = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 125_000, count: 12_001),
        nominalHertz: 8000,
        connection: .wired
    )
    Check.eq(refused.available, false)
    Check.eq(refused.refusal, "记录不够，不出分")
    let idle = BenchScoreMath.evaluate(
        reports: steadyReports(intervalNs: 125_000, count: 16_001, dx: 0),
        nominalHertz: 8000,
        connection: .wired
    )
    Check.eq(idle.available, false)
    Check.eq(idle.refusal, "记录不够，不出分")

    let paused = BenchScoreMath.evaluate(reports: withSlowPause(), nominalHertz: 8000, connection: .wired)
    Check.eq(paused.eventCounts.slowPause, 1)
    Check.eq(paused.wiredLongGapCount, 0)
    Check.eq(paused.total, 10000)

    var empties = steadyReports(intervalNs: 125_000, count: 16_001)
    empties[100] = HIDReport(timeNs: empties[100].timeNs, dx: 0, dy: 0, deviceName: "fixture", deviceKey: "fixture")
    let withEmpty = BenchScoreMath.evaluate(reports: empties, nominalHertz: 8000, connection: .wired)
    Check.ok(withEmpty.emptyRatio > 0, "空包率要能看见")
    Check.eq(withEmpty.total, 10000)

    let (info, reports) = Synthetic.session()
    let syntheticScore = BenchScoreMath.evaluate(reports: reports, nominalHertz: info.nominalHertz, connection: .radio)
    Check.eq(info.connection, .radio)
    Check.eq(syntheticScore.available, true)
    Check.eq(syntheticScore.setName, "2.4G")
    Check.eq(syntheticScore.eventCounts.longGapLargeMove, 1)
    Check.eq(syntheticScore.longGapLarge, 5000)
    Check.ok(syntheticScore.longGapLarge != 0, "合成记录的长间隔后大位移子分不是 0")

    let card = ScoreCards.make(
        id: "card-1",
        record: scoreRecord(total: syntheticScore.total, link: "2.4G", hertz: 8000),
        capture: BenchScoreMath.captureMac
    )
    let cardJSON = ScoreCards.json(card)
    Check.ok(!cardJSON.contains("\"dx\""), "成绩卡不含 dx")
    Check.ok(!cardJSON.contains("\"dy\""), "成绩卡不含 dy")
    Check.ok(cardJSON.contains("mb-2"), "成绩卡口径")
    Check.ok(!cardJSON.contains("ghp_") && !cardJSON.contains("github_pat_"), "成绩卡没有密钥")
    let duplicate = ScoreCard(
        id: card.id,
        formula: card.formula,
        capture: card.capture,
        connection: card.connection,
        model: card.model,
        nominalHertz: card.nominalHertz,
        nominalDPI: card.nominalDPI,
        total: 1,
        subscores: card.subscores,
        measuredHertz: card.measuredHertz,
        wiredLongGapCount: card.wiredLongGapCount,
        longGapLargeMoveCount: card.longGapLargeMoveCount,
        durationSeconds: card.durationSeconds,
        version: card.version,
        example: false
    )
    Check.eq(ScoreCards.dedupe([card, duplicate]).count, 1)
    Check.eq(ScoreCards.dedupe([card, duplicate])[0].total, 1)
    let example = ScoreCard(
        id: "example-a",
        formula: "mb-2",
        capture: BenchScoreMath.captureWindows,
        connection: "有线",
        model: "示例鼠标",
        nominalHertz: 1000,
        nominalDPI: 800,
        total: 8500,
        subscores: ["间隔稳定": 10000],
        measuredHertz: 1000,
        wiredLongGapCount: 1,
        longGapLargeMoveCount: 0,
        durationSeconds: 3,
        version: "2.0.0",
        example: true
    )
    let real = ScoreCard(
        id: "real-a",
        formula: "mb-2",
        capture: BenchScoreMath.captureWindows,
        connection: "有线",
        model: "示例鼠标",
        nominalHertz: 1000,
        nominalDPI: 800,
        total: 7000,
        subscores: ["间隔稳定": 10000],
        measuredHertz: 1000,
        wiredLongGapCount: 2,
        longGapLargeMoveCount: 0,
        durationSeconds: 3,
        version: "2.0.0",
        example: false
    )
    let groups = PublicBoard.realGroups([example, real, real])
    Check.eq(groups.count, 1)
    Check.eq(groups[0].sampleCount, 1)
    Check.eq(groups[0].ranked, false)
    Check.eq(groups[0].totals, [7000])
}

func wiredWithLongGaps(_ gaps: Int) -> [HIDReport] {
    var steps: [(Int64, Int32)] = []
    for index in 0..<20_001 {
        steps.append((125_000, 13))
        if index == 40 || (gaps > 1 && index == 80) {
            steps.append((1_100_000, 13))
        }
    }
    return sequence(steps)
}

func radioWithOneLargeMove() -> [HIDReport] {
    let steady = (Int64(125_000), Int32(13))
    var steps: [(Int64, Int32)] = Array(repeating: steady, count: 8)
    steps.append((7_397_500, 701))
    steps.append(contentsOf: Array(repeating: steady, count: 200_000))
    return sequence(steps)
}

func withShortRaise(_ include: Bool) -> [HIDReport] {
    let left = (Int64(125_000), Int32(-7))
    var steps: [(Int64, Int32)] = Array(repeating: left, count: 20)
    if include {
        steps.append((524_000, -22))
    } else {
        steps.append(left)
    }
    steps.append(contentsOf: Array(repeating: (Int64(125_000), Int32(13)), count: 20_000))
    return sequence(steps)
}

func withSlowPause() -> [HIDReport] {
    let steady = (Int64(125_000), Int32(13))
    let crawl = (Int64(125_000), Int32(1))
    var steps: [(Int64, Int32)] = Array(repeating: steady, count: 20_000)
    steps.append(contentsOf: Array(repeating: crawl, count: 8))
    steps.append((1_993_000, 1))
    steps.append(crawl)
    steps.append(contentsOf: Array(repeating: (Int64(125_000), Int32(0)), count: 80))
    steps.append(contentsOf: Array(repeating: steady, count: 4_000))
    return sequence(steps)
}

/// 间隔稳定只看连续移动里的间隔。停顿、微动空档、已经由长间隔子分计过的那一段，都不再压低它。
/// 四组数据和 windows/mb2_test.c 的 test_stability_sample 逐笔相同。
func testStabilitySampleSkipsPausesAndScoredGaps() {
    let steady = (Int64(125_000), Int32(13))
    let crawl = (Int64(125_000), Int32(1))

    // 1. 慢速停顿 150 ms：不扣分，停多久都一样。
    var pausedSteps: [(Int64, Int32)] = Array(repeating: steady, count: 20_000)
    pausedSteps.append(contentsOf: Array(repeating: crawl, count: 8))
    pausedSteps.append((150_000_000, 1))
    pausedSteps.append(crawl)
    pausedSteps.append(contentsOf: Array(repeating: (Int64(125_000), Int32(0)), count: 80))
    pausedSteps.append(contentsOf: Array(repeating: steady, count: 4_000))
    let pausedReports = sequence(pausedSteps)
    let pausedWired = BenchScoreMath.evaluate(reports: pausedReports, nominalHertz: 8000, connection: .wired)
    Check.eq(pausedWired.eventCounts.slowPause, 1)
    Check.eq(pausedWired.wiredLongGapCount, 0)
    Check.eq(pausedWired.stability, 10000)
    Check.eq(pausedWired.total, 10000)
    let pausedRadio = BenchScoreMath.evaluate(reports: pausedReports, nominalHertz: 8000, connection: .radio)
    Check.eq(pausedRadio.stability, 10000)
    Check.eq(pausedRadio.total, 10000)

    // 2. 有线：一次 100 ms 长间隔只扣「有线长间隔」，总分仍是 8500，间隔多长都一样。
    var gapSteps: [(Int64, Int32)] = []
    for index in 0..<20_001 {
        gapSteps.append(steady)
        if index == 40 {
            gapSteps.append((100_000_000, 13))
        }
    }
    let longGap = BenchScoreMath.evaluate(reports: sequence(gapSteps), nominalHertz: 8000, connection: .wired)
    Check.eq(longGap.wiredLongGapCount, 1)
    Check.eq(longGap.wiredLongGap, 5000)
    Check.eq(longGap.stability, 10000)
    Check.eq(longGap.total, 8500)

    // 3. 2.4G：一次长间隔后大位移只扣那一项，采集只有两秒多时总分也是 7500。
    var radioSteps: [(Int64, Int32)] = Array(repeating: steady, count: 8)
    radioSteps.append((7_397_500, 701))
    radioSteps.append(contentsOf: Array(repeating: steady, count: 20_000))
    let shortRadio = BenchScoreMath.evaluate(reports: sequence(radioSteps), nominalHertz: 8000, connection: .radio)
    Check.eq(shortRadio.eventCounts.longGapLargeMove, 1)
    Check.eq(shortRadio.longGapLarge, 5000)
    Check.eq(shortRadio.stability, 10000)
    Check.eq(shortRadio.total, 7500)

    // 4. 微动空档：两端都只有 1 count，后面 8 ms 内又快起来，所以不算慢速停顿，但也不压低间隔稳定。
    var crawlSteps: [(Int64, Int32)] = []
    for _ in 0..<300 {
        crawlSteps.append(contentsOf: Array(repeating: (Int64(1_000_000), Int32(13)), count: 20))
        crawlSteps.append((1_000_000, 1))
        crawlSteps.append((3_000_000, 1))
        crawlSteps.append((2_000_000, 1))
        crawlSteps.append((1_000_000, 2))
    }
    let crawling = BenchScoreMath.evaluate(reports: sequence(crawlSteps), nominalHertz: 1000, connection: .wired)
    Check.eq(crawling.eventCounts.slowPause, 0)
    Check.eq(crawling.wiredLongGapCount, 0)
    Check.eq(crawling.stability, 10000)
    Check.eq(crawling.total, 10000)
}

/// 长间隔后大位移：空档超过 8 ms 时，空档之后的第一笔照样要看。
/// 数据和 windows/mb2_test.c 的 test_large_move_after_gap_over_8ms 逐笔相同。
func testLargeMoveAfterGapOverEightMilliseconds() {
    var steps: [(Int64, Int32)] = Array(repeating: (Int64(1_000_000), Int32(13)), count: 10_001)
    // 13 ms 没有报告，下一笔带着这 13 ms 的位移一起到。
    steps[3000] = (13_000_000, 169)
    let dropped = BenchScoreMath.evaluate(reports: sequence(steps), nominalHertz: 1000, connection: .radio)
    Check.eq(dropped.eventCounts.longGapLargeMove, 1)
    Check.eq(dropped.longGapLarge, 5000)
    Check.eq(dropped.stability, 10000)
    Check.eq(dropped.total, 7500)
    // 对照：同样 13 ms 的空档，之后位移照常，不算大位移。
    steps[3000] = (13_000_000, 13)
    let plain = BenchScoreMath.evaluate(reports: sequence(steps), nominalHertz: 1000, connection: .radio)
    Check.eq(plain.eventCounts.longGapLargeMove, 0)
    Check.eq(plain.total, 10000)
}

func scoreRecord(total: Int, model: String = "M3", link: String = "有线", hertz: Int? = 1000, formula: String = "mb-2") -> ScoreRecord {
    ScoreRecord(
        id: UUID(),
        time: Date(),
        model: model,
        vendorID: 1,
        productID: 2,
        connection: link,
        nominalHertz: hertz,
        nominalDPI: 800,
        total: total,
        achieved: total,
        stability: total,
        events: total,
        specification: hertz == nil ? nil : total,
        formula: formula,
        durationSeconds: 2,
        longGapLargeMove: 0,
        shortGapElevatedMove: 0,
        late: 0,
        batchArrival: 0,
        specUnfilled: hertz == nil,
        synthetic: false
    )
}

func testRankingOrdersTheSameSpec() {
    let low = scoreRecord(total: 6500)
    let high = scoreRecord(total: 9000)
    let mid = scoreRecord(total: 7000)
    let otherModel = scoreRecord(total: 9900, model: "其他")
    let otherLink = scoreRecord(total: 9800, link: "蓝牙")
    let blank = scoreRecord(total: 6400, hertz: nil)
    let old = scoreRecord(total: 10000, formula: "mb-0")
    let rows = [low, high, mid, otherModel, otherLink, blank, old]
    Check.eq(LocalRanking.comparable(rows).map(\.total), [9900, 9800, 9000, 7000, 6500, 6400])
    let midPlace = LocalRanking.place(records: rows, currentID: mid.id)!
    Check.eq(midPlace.n, 3)
    Check.eq(midPlace.k, 2)
    let highPlace = LocalRanking.place(records: rows, currentID: high.id)!
    Check.eq(highPlace.n, 3)
    Check.eq(highPlace.k, 1)
    let lowPlace = LocalRanking.place(records: rows, currentID: low.id)!
    Check.eq(lowPlace.n, 3)
    Check.eq(lowPlace.k, 3)
    let blankPlace = LocalRanking.place(records: rows, currentID: blank.id)!
    Check.eq(blankPlace.n, 1)
    Check.eq(blankPlace.k, 1)
    if case .some = LocalRanking.place(records: rows, currentID: old.id) {
        Check.ok(false, "旧口径不能和 mb-2 排在一起")
    }
}

func testSpecMatchOrderAndStore() {
    let identity = DeviceIdentity(productName: "Keychron M3", vendorID: 0x3434, productID: 0xD030, transport: .usb)
    let saved = HandSpec(modelName: "手填型号", connection: .wired, nominalHertz: 1000, nominalDPI: 800, note: "桌面")
    let byID = CatalogEntry(
        vendorID: 0x3434,
        productID: 0xD030,
        productName: "其他名字",
        modelName: "目录型号",
        connection: "有线",
        nominalHertz: 8000,
        nominalDPI: 1600,
        source: "测试夹具，不进应用目录"
    )
    let byName = CatalogEntry(
        vendorID: 0x1111,
        productID: 0x2222,
        productName: "Keychron M3",
        modelName: "只靠名字",
        connection: "蓝牙",
        nominalHertz: 1000,
        source: "测试夹具，不进应用目录"
    )
    let blankSource = CatalogEntry(vendorID: 0x3434, productID: 0xD030, modelName: "无来源", source: "  ")
    let hit = SpecMatching.resolve(identity: identity, saved: [identity.storageKey: saved], catalog: [byID, byName])
    Check.eq(hit.origin, .saved)
    Check.eq(hit.spec?.modelName, "手填型号")
    Check.eq(hit.spec?.nominalHertz, 1000)
    let fromID = SpecMatching.resolve(identity: identity, saved: [:], catalog: [blankSource, byID, byName])
    Check.eq(fromID.origin, .catalogIdentifier)
    Check.eq(fromID.spec?.modelName, "目录型号")
    Check.eq(fromID.spec?.nominalHertz, 8000)
    let named = DeviceIdentity(productName: "Keychron M3", vendorID: 0x9999, productID: 0x0001, transport: .unknown)
    let fromName = SpecMatching.resolve(identity: named, saved: [:], catalog: [byID, byName])
    Check.eq(fromName.origin, .catalogName)
    Check.eq(fromName.spec?.modelName, "只靠名字")
    let unknown = DeviceIdentity(productName: "未知鼠", vendorID: 1, productID: 2, transport: .usb)
    let missed = SpecMatching.resolve(identity: unknown, saved: [:], catalog: [byID, byName, blankSource])
    Check.eq(missed.origin, .unrecognized)
    Check.eq(missed.spec, nil)
    Check.eq(SpecMatching.leaderboardName(modelName: "  M3 ", productName: "合成鼠标", vendorID: 0, productID: 0), "M3")
    Check.eq(SpecMatching.leaderboardName(modelName: "", productName: "合成鼠标", vendorID: 0, productID: 0), "合成鼠标")
    Check.eq(SpecMatching.leaderboardName(modelName: "", productName: "", vendorID: 0x046D, productID: 0xC52B), "046D:C52B")

    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("mousebench-test-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = LocalBenchStore(directory: directory)
    store.saveSpecs([identity.storageKey: saved])
    Check.eq(store.loadSpecs()[identity.storageKey], saved)
    store.saveSpecs([:])
    Check.eq(store.loadSpecs().count, 0)
    var kept = scoreRecord(total: 7000)
    kept.time = Date(timeIntervalSince1970: 1_700_000_000)
    store.saveScores([kept])
    Check.eq(store.loadScores(), [kept])
    store.saveScores([])
    Check.eq(store.loadScores().count, 0)

    let catalogURL = URL(fileURLWithPath: "Sources/MouseBenchApp/Resources/catalog.json")
    let data = try! Data(contentsOf: catalogURL)
    let shipped = try! JSONDecoder().decode(CatalogFile.self, from: data)
    for entry in shipped.entries {
        Check.ok(!entry.source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, "目录条目要有来源")
        let identifiable = (entry.vendorID != nil && entry.productID != nil) || (entry.productName?.isEmpty == false)
        Check.ok(identifiable, "目录条目要能按 VID/PID 或产品名匹配")
    }
}

func testBootMouseDescriptorAndWindowsFileIfPresent() {
    let descriptor: [UInt8] = [
        0x05, 0x01, 0x09, 0x02, 0xA1, 0x01, 0x09, 0x01, 0xA1, 0x00,
        0x05, 0x09, 0x19, 0x01, 0x29, 0x05, 0x15, 0x00, 0x25, 0x01,
        0x95, 0x05, 0x75, 0x01, 0x81, 0x02, 0x95, 0x01, 0x75, 0x03, 0x81, 0x01,
        0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x38,
        0x15, 0x81, 0x25, 0x7F, 0x75, 0x08, 0x95, 0x03, 0x81, 0x06,
        0xC0, 0xC0,
    ]
    let layouts = HIDDescriptorDecoder.layouts(from: descriptor)
    Check.eq(layouts.count, 1)
    let parsed = layouts[0].parse([0x01, 0x05, 0xFE, 0xFF])
    Check.eq(parsed, ParsedMouseReport(dx: 5, dy: -2, wheel: -1, buttons: 0x01))

    let path = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Downloads/mouse_trajectory.html").path
    guard FileManager.default.fileExists(atPath: path),
          let text = try? String(contentsOfFile: path, encoding: .utf8)
    else { return }
    let outcome = Importers.windowsHTML(text)
    Check.ok(outcome.succeeded, outcome.failureReason ?? "真实 HTML")
    Check.ok(outcome.reports.count > 10_000, "真实 HTML 点数 \(outcome.reports.count)")
    Check.ok(outcome.reports.contains { $0.dx != 0 || $0.dy != 0 }, "真实 HTML 有位移")
}

func testCSVRobustnessAndRoundTrip() {
    for bad in ["NaN", "Inf", "-Inf", "1e99", "9223372036854.776"] {
        let result = Importers.mouseTesterCSV("Time (ms),xCount,yCount\n\(bad),0,0\n")
        Check.ok(!result.succeeded && (result.failureReason?.contains("第 2 行") ?? false), "invalid time \(bad)")
    }
    let reports = [HIDReport(timeNs: 123456789012345, dx: 0, dy: 0, wheel: -2, buttons: 3, deviceName: "中文,\"鼠标\"\n第二行", vendorID: 1234, productID: 55, transport: .bluetooth, deviceKey: "key,\"a\"")]
    let result = Importers.mouseTesterCSV(Exporters.csv(reports: reports))
    Check.eq(result.reports, reports)
    let invalidHTML = "Plotly.newPlot('x', [{\"name\":\"dx\",\"x\":[1],\"y\":[1e100]},{\"name\":\"dy\",\"x\":[1],\"y\":[0]}])"
    Check.ok(!Importers.windowsHTML(invalidHTML).succeeded, "HTML overflow rejected")
    Check.ok(!Importers.mouseLabLog("[9999999999999999999999999999 ms] Delta -> X: 1, Y: 2").succeeded, "log overflow rejected")
}

func testWindowsCSVFixture() {
    guard let text = try? String(contentsOfFile: ".build/windows-fixture.csv", encoding: .utf8) else { Check.ok(false, "Windows CSV fixture missing"); return }
    let result = Importers.mouseTesterCSV(text)
    Check.ok(result.succeeded, result.failureReason ?? "Windows CSV")
    guard result.reports.count == 2 else { Check.ok(false, "Windows CSV count"); return }
    let first = result.reports[0], second = result.reports[1]
    Check.eq(first.deviceName, "中文,\"鼠标\"")
    Check.eq(first.deviceKey, "0x7b")
    Check.eq(second.timeNs, 123456789012345)
    Check.eq(second.dx, 2); Check.eq(second.dy, -3); Check.eq(second.wheel, 1); Check.eq(second.buttons, 5)
    Check.eq(second.vendorID, 42); Check.eq(second.productID, 77); Check.eq(second.deviceKey, "0x1c8")
}

testWindowsCSVFixture()
testCSVRobustnessAndRoundTrip()
testPercentileType7IsLocked()
testLongGapThenLargeMoveLockPoint()
testShortGapElevatedMoveIsNotTheLargeMoveClass()
testLateCatchesUpWithoutBeingCalledLost()
testBatchArrivalAfterLongGap()
testSlowPauseKeepsTheWiredMicroGap()
testIdleGapAndEmptyPacketsStayDifferent()
testSyntheticRecordHitsEveryLabelAndKeepsZeros()
testNominalSnapUsesTheFasterStretch()
testCPIAngleButtonsWheelAndDual()
testImportsAndExport()
testScoresLockTheFormula()
testStabilitySampleSkipsPausesAndScoredGaps()
testLargeMoveAfterGapOverEightMilliseconds()
testRankingOrdersTheSameSpec()
testSpecMatchOrderAndStore()
testBootMouseDescriptorAndWindowsFileIfPresent()

if Check.failures == 0 {
    print("MouseBenchCore tests passed")
    exit(0)
}
print("\(Check.failures) failed")
exit(1)
