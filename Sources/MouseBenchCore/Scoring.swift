import Foundation

public struct ScoreEventCounts: Equatable, Sendable {
    public var longGapLargeMove: Int
    public var shortGapElevatedMove: Int
    public var late: Int
    public var batchArrival: Int
    public var slowPause: Int

    public init(
        longGapLargeMove: Int = 0,
        shortGapElevatedMove: Int = 0,
        late: Int = 0,
        batchArrival: Int = 0,
        slowPause: Int = 0
    ) {
        self.longGapLargeMove = longGapLargeMove
        self.shortGapElevatedMove = shortGapElevatedMove
        self.late = late
        self.batchArrival = batchArrival
        self.slowPause = slowPause
    }
}

/// mb-2 只在同一连接、同一标称档里比较。测到的 Hz 可以显示，不进入加权。
public struct BenchScore: Equatable, Sendable {
    public var formula: String
    public var available: Bool
    public var refusal: String?
    /// 有线、2.4G 或蓝牙。未出分时为空。
    public var setName: String
    public var total: Int
    public var stability: Int
    /// 有线这一套才计入。其他连接为 nil。
    public var wiredLongGap: Int?
    /// 2.4G 和蓝牙这一套才计入。有线为 nil。
    public var longGapLarge: Int?
    public var specification: Int?
    public var specificationNote: String?
    public var shortcoming: String
    public var measuredHertz: Double
    public var emptyRatio: Double
    public var durationSeconds: Double
    public var wiredLongGapCount: Int
    public var eventCounts: ScoreEventCounts

    public init(
        formula: String,
        available: Bool,
        refusal: String?,
        setName: String,
        total: Int,
        stability: Int,
        wiredLongGap: Int?,
        longGapLarge: Int?,
        specification: Int?,
        specificationNote: String?,
        shortcoming: String,
        measuredHertz: Double,
        emptyRatio: Double,
        durationSeconds: Double,
        wiredLongGapCount: Int,
        eventCounts: ScoreEventCounts
    ) {
        self.formula = formula
        self.available = available
        self.refusal = refusal
        self.setName = setName
        self.total = total
        self.stability = stability
        self.wiredLongGap = wiredLongGap
        self.longGapLarge = longGapLarge
        self.specification = specification
        self.specificationNote = specificationNote
        self.shortcoming = shortcoming
        self.measuredHertz = measuredHertz
        self.emptyRatio = emptyRatio
        self.durationSeconds = durationSeconds
        self.wiredLongGapCount = wiredLongGapCount
        self.eventCounts = eventCounts
    }
}

public enum BenchScoreMath {
    public static let formula = "mb-2"
    public static let softwareVersion = "2.0.1"
    public static let captureMac = "macOS IOHID"
    public static let captureWindows = "Windows Raw Input"
    /// 公开页的只读地址。空字符串表示还没有可打开的公开网址。程序里不放写入密钥。
    public static let leaderboardReadURL = "https://svenkunkka.github.io/mousebench-leaderboard/"
    public static let insufficient = "记录不够，不出分"
    public static let noConnection = "未选连接，不出分"
    public static let specUnfilledNote = "规格未填，这一项没有计入"
    public static let comparability = "只能比较同一口径、同一连接、同一标称回报率的成绩。测到的 Hz 不进入加权。它不能证明无线掉包、USB 断连或某一颗主控的固件问题。"
    public static let localCardNote = "成绩卡留在本机。公开页还不会因此自动出现这条。"

    static let almostNoCountsRatio = 0.05
    static let minimumDurationNs: Int64 = 2_000_000_000

    public static func evaluate(reports: [HIDReport], nominalHertz: Double?, connection: LinkKind) -> BenchScore {
        let diagnosis = Analyzer.diagnose(reports: reports, userHz: nominalHertz)
        let counts = countEvents(diagnosis.events)
        let emptyRatio = reports.isEmpty ? 0 : Double(reports.filter(\.isZeroDisplacement).count) / Double(reports.count)
        guard connection != .unset else {
            return empty(refusal: noConnection, setName: "", durationNs: 0, emptyRatio: emptyRatio, counts: counts, wiredLongGapCount: 0)
        }

        let slow = Set(diagnosis.events.filter { $0.label == .slowPause }.map(\.index))
        let largeGaps = Set(diagnosis.events.filter { $0.label == .longGapLargeMove }.map(\.gapIndex))
        let radioLike = connection == .radio || connection == .bluetooth
        var intervals: [Double] = []
        // 间隔稳定只看连续移动里的间隔。慢速停顿不扣分；已经由本套长间隔子分计过的那一段不再重复计入。
        var steady: [Double] = []
        var durationNs: Int64 = 0
        var movingReports = Set<Int>()
        var wiredLongGapCount = 0
        let threshold = max(1.0, 8 * diagnosis.periodMs)
        for index in 1..<reports.count {
            guard Analyzer.isMovementInterval(reports, index: index) else { continue }
            let dt = reports[index].timeNs - reports[index - 1].timeNs
            let ms = Double(dt) / 1_000_000
            if ms > 0 { intervals.append(ms) }
            if slow.contains(index) { continue }
            // 两端单轴都不超过 1 count 的空档是微动：传感器在中间那几拍本来就可能没有数可报。
            // 它和慢速停顿一样对待，不算长间隔，不计入有效移动，也不拿来衡量定时。
            let longEnough = ms >= 1.5 * diagnosis.periodMs || ms >= 1.5
            let micro = longEnough && axisPeak(reports[index - 1]) <= 1 && axisPeak(reports[index]) <= 1
            if micro { continue }
            let scoredAsLargeMove = radioLike && largeGaps.contains(index)
            if ms > 0 && !scoredAsLargeMove { steady.append(ms) }
            if ms + 1e-12 >= threshold { wiredLongGapCount += 1 }
            if dt > 0 { durationNs += dt }
            movingReports.insert(index - 1)
            movingReports.insert(index)
        }

        let meaningful = movingReports.reduce(0) { partial, index in
            partial + (reports[index].magnitude >= 1 ? 1 : 0)
        }
        let ratio = movingReports.isEmpty ? 0 : Double(meaningful) / Double(movingReports.count)
        let tooShort = durationNs < minimumDurationNs || intervals.isEmpty
        let almostStill = !movingReports.isEmpty && ratio < almostNoCountsRatio
        let setName = connection.rawValue
        if tooShort || almostStill {
            return empty(
                refusal: insufficient,
                setName: setName,
                durationNs: durationNs,
                emptyRatio: emptyRatio,
                counts: counts,
                wiredLongGapCount: wiredLongGapCount
            )
        }

        // 测到的回报率仍然用全部移动间隔的中位数。
        let sorted = intervals.sorted()
        let median = Percentile.type7(sorted, p: 0.5)
        let measured = median > 0 ? 1000 / median : 0

        // 有线：计进「有线长间隔」的那一段不再进间隔稳定。门槛取标称门槛和 8 倍实测中位间隔里较大的一个，
        // 标称填错时不会把正常间隔也拿掉。2.4G 和蓝牙：引出「长间隔后大位移」的那一段已经在上面拿掉了。
        if !radioLike {
            let longCut = max(threshold, 8 * median)
            steady = steady.filter { $0 + 1e-12 < longCut }
        }
        var stabilityRatio = 1.0
        if steady.count >= 2 {
            let steadySorted = steady.sorted()
            let steadyMedian = Percentile.type7(steadySorted, p: 0.5)
            let p99 = Percentile.type7(steadySorted, p: 0.99)
            let mean = steady.reduce(0, +) / Double(steady.count)
            let deviation = sampleDeviation(steady, mean: mean)
            let cv = mean > 0 ? deviation / mean : 0
            if steadyMedian > 0, p99 > 1.5 * steadyMedian {
                stabilityRatio *= (1.5 * steadyMedian) / p99
            }
            if cv > 0.15 {
                stabilityRatio *= 0.15 / cv
            }
        }
        let stability = unitPoints(stabilityRatio)
        let wiredScore = penaltyScore(wiredLongGapCount)
        let largeScore = penaltyScore(counts.longGapLargeMove)

        let specification: Int?
        let note: String?
        if let nominalHertz, nominalHertz > 0 {
            let delta = abs(measured - nominalHertz) / nominalHertz
            if delta <= 0.10 + 1e-9 {
                specification = 10000
            } else {
                specification = unitPoints(max(0, 1 - delta))
            }
            note = nil
        } else {
            specification = nil
            note = specUnfilledNote
        }

        var parts: [(String, Int, Int)]
        if radioLike {
            parts = [
                ("长间隔后大位移", 50, largeScore),
                ("间隔稳定", 30, stability),
            ]
        } else {
            parts = [
                ("间隔稳定", 50, stability),
                ("有线长间隔", 30, wiredScore),
            ]
        }
        if let specification {
            parts.append(("规格符合", 20, specification))
        }
        let total = weighted(parts.map { ($0.1, $0.2) }, denominator: parts.reduce(0) { $0 + $1.1 })
        let lowest = parts.map(\.2).min() ?? 0
        let shortcoming = parts.first { $0.2 == lowest }?.0 ?? ""
        return BenchScore(
            formula: formula,
            available: true,
            refusal: nil,
            setName: setName,
            total: total,
            stability: stability,
            wiredLongGap: radioLike ? nil : wiredScore,
            longGapLarge: radioLike ? largeScore : nil,
            specification: specification,
            specificationNote: note,
            shortcoming: shortcoming,
            measuredHertz: measured,
            emptyRatio: emptyRatio,
            durationSeconds: Double(durationNs) / 1_000_000_000,
            wiredLongGapCount: wiredLongGapCount,
            eventCounts: counts
        )
    }

    /// 每一条扣掉子分的一半，最低 0。一条是 5000，两条是 0。
    static func penaltyScore(_ count: Int) -> Int {
        max(0, 10000 - 5000 * count)
    }

    /// 单轴最多走了几个 count。两端都不超过 1 时，中间几拍没有报告不能说明定时有问题。
    private static func axisPeak(_ report: HIDReport) -> Int {
        max(abs(Int(report.dx)), abs(Int(report.dy)))
    }

    private static func countEvents(_ events: [DiagnosisEvent]) -> ScoreEventCounts {
        var counts = ScoreEventCounts()
        for event in events {
            switch event.label {
            case .longGapLargeMove: counts.longGapLargeMove += 1
            case .shortGapElevatedMove: counts.shortGapElevatedMove += 1
            case .late: counts.late += 1
            case .batchArrival: counts.batchArrival += 1
            case .slowPause: counts.slowPause += 1
            }
        }
        return counts
    }

    private static func sampleDeviation(_ values: [Double], mean: Double) -> Double {
        guard values.count >= 2 else { return 0 }
        let square = values.reduce(0) { partial, value in
            let delta = value - mean
            return partial + delta * delta
        }
        return (square / Double(values.count - 1)).squareRoot()
    }

    private static func unitPoints(_ unit: Double) -> Int {
        guard unit.isFinite else { return 0 }
        return clamp(Int((min(1, max(0, unit)) * 10000).rounded()))
    }

    private static func weighted(_ parts: [(Int, Int)], denominator: Int) -> Int {
        guard denominator > 0 else { return 0 }
        let raw = parts.reduce(0) { $0 + $1.0 * $1.1 }
        return clamp((raw + denominator / 2) / denominator)
    }

    private static func clamp(_ value: Int) -> Int {
        min(10000, max(0, value))
    }

    private static func empty(
        refusal: String,
        setName: String,
        durationNs: Int64,
        emptyRatio: Double,
        counts: ScoreEventCounts,
        wiredLongGapCount: Int
    ) -> BenchScore {
        BenchScore(
            formula: formula,
            available: false,
            refusal: refusal,
            setName: setName,
            total: 0,
            stability: 0,
            wiredLongGap: nil,
            longGapLarge: nil,
            specification: nil,
            specificationNote: nil,
            shortcoming: "",
            measuredHertz: 0,
            emptyRatio: emptyRatio,
            durationSeconds: Double(durationNs) / 1_000_000_000,
            wiredLongGapCount: wiredLongGapCount,
            eventCounts: counts
        )
    }
}
