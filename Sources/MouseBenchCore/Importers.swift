import Foundation

public struct ImportOutcome: Equatable, Sendable {
    public var reports: [HIDReport]
    public var warnings: [String]
    public var failureReason: String?

    public var succeeded: Bool { failureReason == nil && !reports.isEmpty }

    public static func failure(_ reason: String) -> ImportOutcome {
        ImportOutcome(reports: [], warnings: [], failureReason: reason)
    }
}

public enum Importers {
    public static func mouseTesterCSV(_ text: String) -> ImportOutcome {
        guard let rows = csvRows(text), let header = rows.first else { return .failure("CSV 为空或引号未闭合。") }
        let columns = header.map(normalizeHeader)
        let native = columns.contains("timens") && columns.contains("dx") && columns.contains("dy")
        guard let xIndex = columns.firstIndex(of: native ? "dx" : "xcount"),
              let yIndex = columns.firstIndex(of: native ? "dy" : "ycount"),
              let timeIndex = native ? columns.firstIndex(of: "timens") : columns.firstIndex(where: { $0.contains("time") }) else {
            return .failure("CSV 需要 time_ns、dx、dy，或 MouseTester 的 xCount、yCount、Time (ms)。")
        }
        func field(_ name: String, _ cells: [String]) -> String? {
            guard let i = columns.firstIndex(of: name), i < cells.count else { return nil }
            return cells[i]
        }
        var reports: [HIDReport] = []
        for (index, cells) in rows.dropFirst().enumerated() {
            if cells.allSatisfy({ $0.isEmpty }) { continue }
            let row = index + 2
            func numeric(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
            guard xIndex < cells.count, yIndex < cells.count, timeIndex < cells.count else { return .failure("第 \(row) 行列数不够。") }
            guard let dx = Int32(numeric(cells[xIndex])), let dy = Int32(numeric(cells[yIndex])) else { return .failure("第 \(row) 行位移不是有效的 Int32。") }
            let ns: Int64?
            if native { ns = Int64(numeric(cells[timeIndex])) }
            else if let t = Double(numeric(cells[timeIndex])) { ns = safeTime(t) }
            else { ns = nil }
            guard let ns, validTime(ns) else { return .failure("第 \(row) 行时间无效、非有限数或超出安全范围。") }
            let wheelText = field("wheel", cells) ?? "0"
            let buttonsText = field(native ? "buttons" : "buttonflags", cells) ?? "0"
            let vidText = field("vendorid", cells) ?? "0"
            let pidText = field("productid", cells) ?? "0"
            guard let wheel = Int32(numeric(wheelText)), let flags = Int(numeric(buttonsText)), let vid = UInt16(numeric(vidText)), let pid = UInt16(numeric(pidText)), (!native || (0...255).contains(flags)) else { return .failure("第 \(row) 行滚轮、按键或设备 ID 无效。") }
            let transportText = field("transport", cells) ?? ""
            let transport = Transport(rawValue: transportText) ?? Transport.from(systemValue: transportText)
            reports.append(HIDReport(timeNs: ns, dx: dx, dy: dy, wheel: wheel, buttons: UInt8(truncatingIfNeeded: flags), deviceName: field("devicename", cells) ?? "MouseTester CSV", vendorID: vid, productID: pid, transport: transport, deviceKey: field("devicekey", cells) ?? (native ? "" : "mousetester")))
        }
        guard !reports.isEmpty else { return .failure("CSV 只有表头，没有报告。") }
        reports = reports.enumerated().sorted { $0.element.timeNs == $1.element.timeNs ? $0.offset < $1.offset : $0.element.timeNs < $1.element.timeNs }.map(\.element)
        return ImportOutcome(reports: reports, warnings: native ? [] : ["xCount、yCount 按每一笔的位移读取，不是累计坐标。"], failureReason: nil)
    }

    public static func mouseLabLog(_ text: String) -> ImportOutcome {
        let pattern = #"\[\s*([0-9]+(?:\.[0-9]+)?)\s*ms\]\s*Delta\s*->\s*X:\s*([+-]?\d+),\s*Y:\s*([+-]?\d+)"#
        guard let expression = try? NSRegularExpression(pattern: pattern) else {
            return .failure("日志解析器没有编出来。")
        }
        var reports: [HIDReport] = []
        for (lineIndex, rawLine) in text.split(whereSeparator: \.isNewline).enumerated() {
            let line = String(rawLine)
            let range = NSRange(line.startIndex..., in: line)
            guard let match = expression.firstMatch(in: line, range: range),
                  let timeRange = Range(match.range(at: 1), in: line),
                  let xRange = Range(match.range(at: 2), in: line),
                  let yRange = Range(match.range(at: 3), in: line),
                  let time = Double(line[timeRange]),
                  let dx = Int32(line[xRange]),
                  let dy = Int32(line[yRange])
            else { continue }
            guard let ns = safeTime(time) else { return .failure("第 \(lineIndex + 1) 行时间超出安全范围。") }
            reports.append(HIDReport(
                timeNs: ns,
                dx: dx,
                dy: dy,
                deviceName: "MouseLab 日志",
                deviceKey: "mouselab"
            ))
        }
        guard !reports.isEmpty else {
            return .failure("这份 mouse-log.txt 里没有 “Delta -> X” 这样的行，所以没有导入。")
        }
        return ImportOutcome(
            reports: reports,
            warnings: ["MouseLab 日志没有按键、滚轮、VID/PID 和传输方式，这些字段留空。"],
            failureReason: nil
        )
    }

    public static func windowsHTML(_ text: String) -> ImportOutcome {
        guard let dataArray = plotlyDataArray(in: text) else {
            return .failure("这份 HTML 里没有 Plotly.newPlot 的数据数组，抽不出原始序列。图还在，但没有可导入的点。")
        }
        guard let json = dataArray.data(using: .utf8),
              let traces = try? JSONSerialization.jsonObject(with: json) as? [[String: Any]]
        else {
            return .failure("HTML 里的图形数据不是可解析的 JSON，抽不出原始序列。")
        }
        var dxTrace: (time: [Double], value: [Double])?
        var dyTrace: (time: [Double], value: [Double])?
        for trace in traces {
            let name = trace["name"] as? String ?? ""
            guard let time = numbers(trace["x"]), let value = numbers(trace["y"]), time.count == value.count else { continue }
            if name.contains("ΔX") || name.caseInsensitiveCompare("dx") == .orderedSame {
                dxTrace = (time, value)
            } else if name.contains("ΔY") || name.caseInsensitiveCompare("dy") == .orderedSame {
                dyTrace = (time, value)
            }
        }
        guard let dxTrace, let dyTrace else {
            return .failure("这份 HTML 里没有名为 ΔX 和 ΔY 的序列。只有画面、没有这两条原始位移，就不能当作导入成功。")
        }
        guard dxTrace.value.count == dyTrace.value.count, dxTrace.time.count == dyTrace.time.count, !dxTrace.time.isEmpty else {
            return .failure("ΔX 和 ΔY 的点数对不上，没有导入。")
        }
        var reports: [HIDReport] = []
        reports.reserveCapacity(dxTrace.time.count)
        for index in dxTrace.time.indices {
            guard let ns = safeTime(dxTrace.time[index]), safeTime(dyTrace.time[index]) != nil, dxTrace.time[index] == dyTrace.time[index], let dx = safeInt32(dxTrace.value[index]), let dy = safeInt32(dyTrace.value[index]) else { return .failure("HTML 第 \(index + 1) 个点时间或位移无效，或 X/Y 时间不一致。") }
            reports.append(HIDReport(
                timeNs: ns,
                dx: dx,
                dy: dy,
                deviceName: "Windows HTML",
                deviceKey: "windows-html"
            ))
        }
        return ImportOutcome(
            reports: reports,
            warnings: ["Windows HTML 只有时间和 ΔX/ΔY，没有按键、滚轮和设备标识。空包如果当初没写进文件，这里也不会出现。"],
            failureReason: nil
        )
    }

    static func plotlyDataArray(in text: String) -> String? {
        guard let marker = text.range(of: "Plotly.newPlot") else { return nil }
        guard let start = text[marker.upperBound...].firstIndex(of: "[") else { return nil }
        var depth = 0
        var inString = false
        var escaped = false
        var cursor = start
        while cursor < text.endIndex {
            let character = text[cursor]
            if inString {
                if escaped {
                    escaped = false
                } else if character == "\\" {
                    escaped = true
                } else if character == "\"" {
                    inString = false
                }
            } else if character == "\"" {
                inString = true
            } else if character == "[" {
                depth += 1
            } else if character == "]" {
                depth -= 1
                if depth == 0 {
                    return String(text[start...cursor])
                }
            }
            cursor = text.index(after: cursor)
        }
        return nil
    }

    private static func numbers(_ value: Any?) -> [Double]? {
        guard let array = value as? [Any] else { return nil }
        return array.map { item in
            if let number = item as? NSNumber { return number.doubleValue }
            return .nan
        }
    }

    private static func normalizeHeader(_ header: String) -> String {
        header.lowercased().filter { !$0.isWhitespace && $0 != "_" }
    }

    private static func validTime(_ value: Int64) -> Bool { value >= 0 && value <= Int64.max - 3_100_000_000 }
    private static func safeTime(_ milliseconds: Double) -> Int64? {
        let value = (milliseconds * 1_000_000).rounded()
        guard value.isFinite, value >= 0, value < Double(Int64.max - 3_100_000_000) else { return nil }
        return Int64(value)
    }
    private static func safeInt32(_ value: Double) -> Int32? {
        let v = value.rounded()
        guard v.isFinite, v >= Double(Int32.min), v <= Double(Int32.max) else { return nil }
        return Int32(v)
    }
    static func csvRows(_ text: String) -> [[String]]? {
        let chars = Array(text); var i = 0; var quoted = false; var cell = ""; var row: [String] = []; var rows: [[String]] = []
        while i < chars.count {
            let c = chars[i]
            if c == "\"" {
                if quoted && i + 1 < chars.count && chars[i + 1] == "\"" { cell.append("\""); i += 1 }
                else { quoted.toggle() }
            } else if c == "," && !quoted { row.append(cell); cell = "" }
            else if c.isNewline && !quoted {
                row.append(cell); rows.append(row); row = []; cell = ""
            } else { cell.append(c) }
            i += 1
        }
        guard !quoted else { return nil }
        if !cell.isEmpty || !row.isEmpty { row.append(cell); rows.append(row) }
        if let first = rows.first, !first.isEmpty { rows[0][0] = first[0].trimmingCharacters(in: CharacterSet(charactersIn: "\u{FEFF}")) }
        return rows
    }
    static func splitCSV(_ line: String) -> [String] { csvRows(line)?.first ?? [] }
}
