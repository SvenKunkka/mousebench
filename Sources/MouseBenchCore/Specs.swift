import Foundation

public struct DeviceIdentity: Equatable, Sendable {
    public var productName: String
    public var vendorID: UInt16
    public var productID: UInt16
    public var transport: Transport

    public init(productName: String, vendorID: UInt16, productID: UInt16, transport: Transport) {
        self.productName = productName
        self.vendorID = vendorID
        self.productID = productID
        self.transport = transport
    }

    public var storageKey: String {
        String(format: "%04X:%04X:%@", vendorID, productID, productName)
    }

    public var vidText: String { String(format: "0x%04X", vendorID) }
    public var pidText: String { String(format: "0x%04X", productID) }
}

public struct HandSpec: Codable, Equatable, Sendable {
    public var modelName: String
    public var connection: LinkKind
    public var nominalHertz: Int?
    public var nominalDPI: Int?
    public var note: String

    public init(modelName: String, connection: LinkKind, nominalHertz: Int?, nominalDPI: Int?, note: String) {
        self.modelName = modelName
        self.connection = connection
        self.nominalHertz = nominalHertz
        self.nominalDPI = nominalDPI
        self.note = note
    }
}

public struct CatalogEntry: Codable, Equatable, Sendable {
    public var vendorID: UInt16?
    public var productID: UInt16?
    public var productName: String?
    public var modelName: String?
    public var connection: String?
    public var nominalHertz: Double?
    public var nominalDPI: Int?
    public var note: String?
    public var source: String

    public init(
        vendorID: UInt16? = nil,
        productID: UInt16? = nil,
        productName: String? = nil,
        modelName: String? = nil,
        connection: String? = nil,
        nominalHertz: Double? = nil,
        nominalDPI: Int? = nil,
        note: String? = nil,
        source: String
    ) {
        self.vendorID = vendorID
        self.productID = productID
        self.productName = productName
        self.modelName = modelName
        self.connection = connection
        self.nominalHertz = nominalHertz
        self.nominalDPI = nominalDPI
        self.note = note
        self.source = source
    }
}

public struct CatalogFile: Codable, Equatable, Sendable {
    public var note: String?
    public var entries: [CatalogEntry]

    public init(note: String? = nil, entries: [CatalogEntry]) {
        self.note = note
        self.entries = entries
    }
}

public enum SpecOrigin: Equatable, Sendable {
    case saved
    case catalogIdentifier
    case catalogName
    case unrecognized

    public var title: String {
        switch self {
        case .saved: return "本机手填"
        case .catalogIdentifier, .catalogName: return "内置目录"
        case .unrecognized: return "未识别"
        }
    }
}

public struct SpecResolution: Equatable, Sendable {
    public var origin: SpecOrigin
    public var spec: HandSpec?

    public init(origin: SpecOrigin, spec: HandSpec?) {
        self.origin = origin
        self.spec = spec
    }
}

public enum SpecMatching {
    public static func resolve(identity: DeviceIdentity, saved: [String: HandSpec], catalog: [CatalogEntry]) -> SpecResolution {
        if let spec = saved[identity.storageKey] {
            return SpecResolution(origin: .saved, spec: normalized(spec))
        }
        let usable = catalog.filter { !$0.source.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        if let entry = usable.first(where: { entry in
            guard let vendor = entry.vendorID, let product = entry.productID else { return false }
            return vendor == identity.vendorID && product == identity.productID
        }) {
            return SpecResolution(origin: .catalogIdentifier, spec: handSpec(from: entry))
        }
        if !identity.productName.isEmpty,
           let entry = usable.first(where: { $0.productName == identity.productName }) {
            return SpecResolution(origin: .catalogName, spec: handSpec(from: entry))
        }
        return SpecResolution(origin: .unrecognized, spec: nil)
    }

    public static func leaderboardName(modelName: String, productName: String, vendorID: UInt16, productID: UInt16) -> String {
        let model = modelName.trimmingCharacters(in: .whitespacesAndNewlines)
        if !model.isEmpty { return model }
        let product = productName.trimmingCharacters(in: .whitespacesAndNewlines)
        if !product.isEmpty { return product }
        return String(format: "%04X:%04X", vendorID, productID)
    }

    public static func allowedHertz(_ value: Int) -> Int? {
        NominalRate.standards.contains(Double(value)) ? value : nil
    }

    private static func normalized(_ spec: HandSpec) -> HandSpec {
        var copy = spec
        copy.modelName = spec.modelName.trimmingCharacters(in: .whitespacesAndNewlines)
        if let hertz = copy.nominalHertz {
            copy.nominalHertz = allowedHertz(hertz)
        }
        if let dpi = copy.nominalDPI, dpi <= 0 {
            copy.nominalDPI = nil
        }
        return copy
    }

    private static func handSpec(from entry: CatalogEntry) -> HandSpec {
        let connection = LinkKind(rawValue: entry.connection ?? "") ?? .unset
        let hertz = entry.nominalHertz.flatMap { value -> Int? in
            let nearest = Int(value.rounded())
            return allowedHertz(nearest)
        }
        let dpi = entry.nominalDPI.flatMap { $0 > 0 ? $0 : nil }
        return HandSpec(
            modelName: entry.modelName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
            connection: connection,
            nominalHertz: hertz,
            nominalDPI: dpi,
            note: entry.note ?? ""
        )
    }
}

public struct ScoreRecord: Codable, Equatable, Identifiable, Sendable {
    public var id: UUID
    public var time: Date
    public var model: String
    public var vendorID: UInt16
    public var productID: UInt16
    public var connection: String
    public var nominalHertz: Int?
    public var nominalDPI: Int?
    public var total: Int
    /// mb-1 留下的字段。mb-2 不再用它加权，解码旧记录时仍读出来。
    public var achieved: Int
    public var stability: Int
    /// mb-1 的事件子分。mb-2 不再用它加权。
    public var events: Int
    public var specification: Int?
    public var formula: String
    public var durationSeconds: Double
    public var longGapLargeMove: Int
    public var shortGapElevatedMove: Int
    public var late: Int
    public var batchArrival: Int
    public var specUnfilled: Bool
    public var synthetic: Bool
    public var setName: String
    public var wiredLongGapScore: Int?
    public var longGapLargeScore: Int?
    public var wiredLongGapCount: Int
    public var measuredHertz: Double
    public var emptyRatio: Double
    public var capture: String
    public var softwareVersion: String

    public init(
        id: UUID,
        time: Date,
        model: String,
        vendorID: UInt16,
        productID: UInt16,
        connection: String,
        nominalHertz: Int?,
        nominalDPI: Int?,
        total: Int,
        achieved: Int,
        stability: Int,
        events: Int,
        specification: Int?,
        formula: String,
        durationSeconds: Double,
        longGapLargeMove: Int,
        shortGapElevatedMove: Int,
        late: Int,
        batchArrival: Int,
        specUnfilled: Bool,
        synthetic: Bool,
        setName: String = "",
        wiredLongGapScore: Int? = nil,
        longGapLargeScore: Int? = nil,
        wiredLongGapCount: Int = 0,
        measuredHertz: Double = 0,
        emptyRatio: Double = 0,
        capture: String = BenchScoreMath.captureMac,
        softwareVersion: String = BenchScoreMath.softwareVersion
    ) {
        self.id = id
        self.time = time
        self.model = model
        self.vendorID = vendorID
        self.productID = productID
        self.connection = connection
        self.nominalHertz = nominalHertz
        self.nominalDPI = nominalDPI
        self.total = total
        self.achieved = achieved
        self.stability = stability
        self.events = events
        self.specification = specification
        self.formula = formula
        self.durationSeconds = durationSeconds
        self.longGapLargeMove = longGapLargeMove
        self.shortGapElevatedMove = shortGapElevatedMove
        self.late = late
        self.batchArrival = batchArrival
        self.specUnfilled = specUnfilled
        self.synthetic = synthetic
        self.setName = setName
        self.wiredLongGapScore = wiredLongGapScore
        self.longGapLargeScore = longGapLargeScore
        self.wiredLongGapCount = wiredLongGapCount
        self.measuredHertz = measuredHertz
        self.emptyRatio = emptyRatio
        self.capture = capture
        self.softwareVersion = softwareVersion
    }

    private enum CodingKeys: String, CodingKey {
        case id, time, model, vendorID, productID, connection, nominalHertz, nominalDPI
        case total, achieved, stability, events, specification, formula, durationSeconds
        case longGapLargeMove, shortGapElevatedMove, late, batchArrival, specUnfilled, synthetic
        case setName, wiredLongGapScore, longGapLargeScore, wiredLongGapCount
        case measuredHertz, emptyRatio, capture, softwareVersion
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(UUID.self, forKey: .id)
        time = try c.decode(Date.self, forKey: .time)
        model = try c.decode(String.self, forKey: .model)
        vendorID = try c.decode(UInt16.self, forKey: .vendorID)
        productID = try c.decode(UInt16.self, forKey: .productID)
        connection = try c.decode(String.self, forKey: .connection)
        nominalHertz = try c.decodeIfPresent(Int.self, forKey: .nominalHertz)
        nominalDPI = try c.decodeIfPresent(Int.self, forKey: .nominalDPI)
        total = try c.decode(Int.self, forKey: .total)
        achieved = try c.decodeIfPresent(Int.self, forKey: .achieved) ?? 0
        stability = try c.decodeIfPresent(Int.self, forKey: .stability) ?? 0
        events = try c.decodeIfPresent(Int.self, forKey: .events) ?? 0
        specification = try c.decodeIfPresent(Int.self, forKey: .specification)
        formula = try c.decodeIfPresent(String.self, forKey: .formula) ?? ""
        durationSeconds = try c.decodeIfPresent(Double.self, forKey: .durationSeconds) ?? 0
        longGapLargeMove = try c.decodeIfPresent(Int.self, forKey: .longGapLargeMove) ?? 0
        shortGapElevatedMove = try c.decodeIfPresent(Int.self, forKey: .shortGapElevatedMove) ?? 0
        late = try c.decodeIfPresent(Int.self, forKey: .late) ?? 0
        batchArrival = try c.decodeIfPresent(Int.self, forKey: .batchArrival) ?? 0
        specUnfilled = try c.decodeIfPresent(Bool.self, forKey: .specUnfilled) ?? (specification == nil)
        synthetic = try c.decodeIfPresent(Bool.self, forKey: .synthetic) ?? false
        setName = try c.decodeIfPresent(String.self, forKey: .setName) ?? ""
        wiredLongGapScore = try c.decodeIfPresent(Int.self, forKey: .wiredLongGapScore)
        longGapLargeScore = try c.decodeIfPresent(Int.self, forKey: .longGapLargeScore)
        wiredLongGapCount = try c.decodeIfPresent(Int.self, forKey: .wiredLongGapCount) ?? 0
        measuredHertz = try c.decodeIfPresent(Double.self, forKey: .measuredHertz) ?? 0
        emptyRatio = try c.decodeIfPresent(Double.self, forKey: .emptyRatio) ?? 0
        capture = try c.decodeIfPresent(String.self, forKey: .capture) ?? BenchScoreMath.captureMac
        softwareVersion = try c.decodeIfPresent(String.self, forKey: .softwareVersion) ?? ""
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(time, forKey: .time)
        try c.encode(model, forKey: .model)
        try c.encode(vendorID, forKey: .vendorID)
        try c.encode(productID, forKey: .productID)
        try c.encode(connection, forKey: .connection)
        try c.encodeIfPresent(nominalHertz, forKey: .nominalHertz)
        try c.encodeIfPresent(nominalDPI, forKey: .nominalDPI)
        try c.encode(total, forKey: .total)
        try c.encode(achieved, forKey: .achieved)
        try c.encode(stability, forKey: .stability)
        try c.encode(events, forKey: .events)
        try c.encodeIfPresent(specification, forKey: .specification)
        try c.encode(formula, forKey: .formula)
        try c.encode(durationSeconds, forKey: .durationSeconds)
        try c.encode(longGapLargeMove, forKey: .longGapLargeMove)
        try c.encode(shortGapElevatedMove, forKey: .shortGapElevatedMove)
        try c.encode(late, forKey: .late)
        try c.encode(batchArrival, forKey: .batchArrival)
        try c.encode(specUnfilled, forKey: .specUnfilled)
        try c.encode(synthetic, forKey: .synthetic)
        try c.encode(setName, forKey: .setName)
        try c.encodeIfPresent(wiredLongGapScore, forKey: .wiredLongGapScore)
        try c.encodeIfPresent(longGapLargeScore, forKey: .longGapLargeScore)
        try c.encode(wiredLongGapCount, forKey: .wiredLongGapCount)
        try c.encode(measuredHertz, forKey: .measuredHertz)
        try c.encode(emptyRatio, forKey: .emptyRatio)
        try c.encode(capture, forKey: .capture)
        try c.encode(softwareVersion, forKey: .softwareVersion)
    }
}

public enum LocalRanking {
    public static func comparable(_ records: [ScoreRecord]) -> [ScoreRecord] {
        records
            .filter { $0.formula == BenchScoreMath.formula }
            .sorted { lhs, rhs in
                if lhs.total != rhs.total { return lhs.total > rhs.total }
                return lhs.time > rhs.time
            }
    }

    public static func sameSpec(_ record: ScoreRecord, as current: ScoreRecord) -> Bool {
        record.formula == BenchScoreMath.formula
            && current.formula == BenchScoreMath.formula
            && record.capture == current.capture
            && record.model == current.model
            && record.connection == current.connection
            && record.nominalHertz == current.nominalHertz
    }

    public static func place(records: [ScoreRecord], currentID: UUID) -> (n: Int, k: Int)? {
        guard let current = records.first(where: { $0.id == currentID }),
              current.formula == BenchScoreMath.formula
        else { return nil }
        let group = records.filter { sameSpec($0, as: current) }
        let higher = group.filter { $0.total > current.total }.count
        return (group.count, higher + 1)
    }
}

public struct LocalBenchStore: Sendable {
    public var directory: URL

    public init(directory: URL) {
        self.directory = directory
    }

    public static func applicationSupport() -> URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/MouseBench-R2", isDirectory: true)
    }

    public func loadScores() -> [ScoreRecord] {
        decode([ScoreRecord].self, from: directory.appendingPathComponent("scores.json")) ?? []
    }

    public func saveScores(_ records: [ScoreRecord]) {
        write(records, to: directory.appendingPathComponent("scores.json"))
    }

    public func loadSpecs() -> [String: HandSpec] {
        decode([String: HandSpec].self, from: directory.appendingPathComponent("specs.json")) ?? [:]
    }

    public func saveSpecs(_ specs: [String: HandSpec]) {
        write(specs, to: directory.appendingPathComponent("specs.json"))
    }

    private func decode<T: Decodable>(_ type: T.Type, from url: URL) -> T? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(type, from: data)
    }

    private func write<T: Encodable>(_ value: T, to url: URL) {
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(value) else { return }
        try? data.write(to: url, options: .atomic)
    }
}
