import Foundation

/// 公开成绩卡。没有 dx/dy，也没有原始轨迹。
public struct ScoreCard: Codable, Equatable, Sendable {
    public var id: String
    public var formula: String
    public var capture: String
    public var connection: String
    public var model: String
    public var nominalHertz: Int?
    public var nominalDPI: Int?
    public var total: Int
    public var subscores: [String: Int]
    public var measuredHertz: Double
    public var wiredLongGapCount: Int
    public var longGapLargeMoveCount: Int
    public var durationSeconds: Double
    public var version: String
    public var example: Bool

    public init(
        id: String,
        formula: String,
        capture: String,
        connection: String,
        model: String,
        nominalHertz: Int?,
        nominalDPI: Int?,
        total: Int,
        subscores: [String: Int],
        measuredHertz: Double,
        wiredLongGapCount: Int,
        longGapLargeMoveCount: Int,
        durationSeconds: Double,
        version: String,
        example: Bool
    ) {
        self.id = id
        self.formula = formula
        self.capture = capture
        self.connection = connection
        self.model = model
        self.nominalHertz = nominalHertz
        self.nominalDPI = nominalDPI
        self.total = total
        self.subscores = subscores
        self.measuredHertz = measuredHertz
        self.wiredLongGapCount = wiredLongGapCount
        self.longGapLargeMoveCount = longGapLargeMoveCount
        self.durationSeconds = durationSeconds
        self.version = version
        self.example = example
    }
}

public enum ScoreCards {
    public static func make(id: String, record: ScoreRecord, capture: String) -> ScoreCard {
        var subscores: [String: Int] = ["间隔稳定": record.stability]
        if let wired = record.wiredLongGapScore {
            subscores["有线长间隔"] = wired
        }
        if let large = record.longGapLargeScore {
            subscores["长间隔后大位移"] = large
        }
        if let specification = record.specification {
            subscores["规格符合"] = specification
        }
        return ScoreCard(
            id: id,
            formula: record.formula,
            capture: capture,
            connection: record.connection,
            model: record.model,
            nominalHertz: record.nominalHertz,
            nominalDPI: record.nominalDPI,
            total: record.total,
            subscores: subscores,
            measuredHertz: record.measuredHertz,
            wiredLongGapCount: record.wiredLongGapCount,
            longGapLargeMoveCount: record.longGapLargeMove,
            durationSeconds: record.durationSeconds,
            version: record.softwareVersion.isEmpty ? BenchScoreMath.softwareVersion : record.softwareVersion,
            example: record.synthetic
        )
    }

    public static func json(_ card: ScoreCard) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? encoder.encode(card), let text = String(data: data, encoding: .utf8) else { return "{}\n" }
        return text + (text.hasSuffix("\n") ? "" : "\n")
    }

    /// 记录编号相同只留一条。后写入的替换先写入的。
    public static func dedupe(_ cards: [ScoreCard]) -> [ScoreCard] {
        var order: [String] = []
        var byID: [String: ScoreCard] = [:]
        for card in cards {
            if byID[card.id] == nil { order.append(card.id) }
            byID[card.id] = card
        }
        return order.compactMap { byID[$0] }
    }
}

public struct PublicGroup: Equatable, Sendable {
    public var formula: String
    public var capture: String
    public var connection: String
    public var model: String
    public var nominalHertz: Int?
    public var sampleCount: Int
    public var median: Double?
    public var ranked: Bool
    public var totals: [Int]
}

public enum PublicBoard {
    /// 示例不计入真实鼠标。样本少于 3 条只列出成绩，不排名。
    public static func realGroups(_ cards: [ScoreCard]) -> [PublicGroup] {
        let real = ScoreCards.dedupe(cards).filter { $0.formula == BenchScoreMath.formula && !$0.example }
        let buckets = Dictionary(grouping: real) { card in
            "\(card.formula)|\(card.capture)|\(card.connection)|\(card.model)|\(card.nominalHertz.map(String.init) ?? "")"
        }
        return buckets.values.map(group).sorted { lhs, rhs in
            let left = [lhs.capture, lhs.connection, lhs.model, lhs.nominalHertz.map(String.init) ?? ""]
            let right = [rhs.capture, rhs.connection, rhs.model, rhs.nominalHertz.map(String.init) ?? ""]
            return left.joined(separator: "\u{1}") < right.joined(separator: "\u{1}")
        }
    }

    private static func group(_ cards: [ScoreCard]) -> PublicGroup {
        let sample = cards[0]
        let totals = cards.map(\.total).sorted()
        let median: Double?
        if totals.isEmpty {
            median = nil
        } else if totals.count % 2 == 1 {
            median = Double(totals[totals.count / 2])
        } else {
            let upper = totals[totals.count / 2]
            let lower = totals[totals.count / 2 - 1]
            median = Double(lower + upper) / 2
        }
        return PublicGroup(
            formula: sample.formula,
            capture: sample.capture,
            connection: sample.connection,
            model: sample.model,
            nominalHertz: sample.nominalHertz,
            sampleCount: cards.count,
            median: median,
            ranked: cards.count >= 3,
            totals: totals
        )
    }
}
