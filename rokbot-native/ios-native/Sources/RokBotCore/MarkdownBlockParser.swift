import Foundation

// MARK: - Cleanroom Markdown Block Parser

public enum MarkdownTableAlignment: String, Sendable, Equatable {
    case leading
    case center
    case trailing
}

public struct MarkdownTaskItem: Sendable, Equatable {
    public var isChecked: Bool
    public var content: String

    public init(isChecked: Bool, content: String) {
        self.isChecked = isChecked
        self.content = content
    }
}

public enum MarkdownBlock: Identifiable, Sendable, Equatable {
    case heading(id: Int, level: Int, content: String)
    case paragraph(id: Int, content: String)
    case bulletList(id: Int, items: [String])
    case orderedList(id: Int, items: [MarkdownOrderedItem])
    case taskList(id: Int, items: [MarkdownTaskItem])
    case quote(id: Int, content: String)
    case code(id: Int, lang: String, content: String, isUnclosed: Bool)
    case math(id: Int, content: String, isUnclosed: Bool)
    case thinking(id: Int, content: String, isUnclosed: Bool)
    case table(id: Int, headers: [String], alignments: [MarkdownTableAlignment], rows: [[String]])
    case thematicBreak(id: Int)

    public var id: Int {
        switch self {
        case .heading(let id, _, _),
             .paragraph(let id, _),
             .bulletList(let id, _),
             .orderedList(let id, _),
             .taskList(let id, _),
             .quote(let id, _),
             .code(let id, _, _, _),
             .math(let id, _, _),
             .thinking(let id, _, _),
             .table(let id, _, _, _),
             .thematicBreak(let id):
            return id
        }
    }
}

public struct MarkdownOrderedItem: Sendable, Equatable {
    public var number: Int
    public var content: String

    public init(number: Int, content: String) {
        self.number = number
        self.content = content
    }
}

private final class MarkdownBlockCacheBox: NSObject {
    let blocks: [MarkdownBlock]
    init(blocks: [MarkdownBlock]) {
        self.blocks = blocks
    }
}

private final class MarkdownParseCache: @unchecked Sendable {
    private let cache: NSCache<NSString, MarkdownBlockCacheBox> = {
        let c = NSCache<NSString, MarkdownBlockCacheBox>()
        c.countLimit = 256
        return c
    }()

    func get(_ key: String) -> [MarkdownBlock]? {
        cache.object(forKey: key as NSString)?.blocks
    }

    func set(_ blocks: [MarkdownBlock], for key: String) {
        cache.setObject(MarkdownBlockCacheBox(blocks: blocks), forKey: key as NSString)
    }
}

public enum MarkdownBlockParser {
    private static let parseCache = MarkdownParseCache()

    public static func parse(_ raw: String) -> [MarkdownBlock] {
        if let cached = parseCache.get(raw) {
            return cached
        }
        let parsed = parseUncached(raw)
        parseCache.set(parsed, for: raw)
        return parsed
    }

    private static func parseUncached(_ raw: String) -> [MarkdownBlock] {
        let normalized = raw.replacingOccurrences(of: "\r\n", with: "\n")
        let lines = normalized.components(separatedBy: "\n")
        var blocks: [MarkdownBlock] = []
        var idx = 0
        var nextId = 0
        var paraBuffer: [String] = []

        func flushParagraph() {
            let joined = paraBuffer.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !joined.isEmpty {
                blocks.append(.paragraph(id: nextId, content: joined))
                nextId += 1
            }
            paraBuffer.removeAll(keepingCapacity: true)
        }

        while idx < lines.count {
            let line = lines[idx]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            // 1. Collapsible <think> / <thinking> block (closed or streaming unclosed)
            if let openTag = parseThinkingOpenTag(trimmed) {
                flushParagraph()
                let closeTag = openTag == "<thinking>" ? "</thinking>" : "</think>"
                let afterOpen = String(trimmed.dropFirst(openTag.count))
                if let closeRange = afterOpen.range(of: closeTag, options: .caseInsensitive) {
                    let body = String(afterOpen[..<closeRange.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
                    blocks.append(.thinking(id: nextId, content: body, isUnclosed: false))
                    nextId += 1
                    let trailing = String(afterOpen[closeRange.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trailing.isEmpty {
                        paraBuffer.append(trailing)
                    }
                    idx += 1
                    continue
                }
                var thinkLines: [String] = []
                let firstRemainder = afterOpen.trimmingCharacters(in: .whitespaces)
                if !firstRemainder.isEmpty {
                    thinkLines.append(firstRemainder)
                }
                idx += 1
                var closed = false
                while idx < lines.count {
                    let candidate = lines[idx]
                    if let closeRange = candidate.range(of: closeTag, options: .caseInsensitive) {
                        let beforeClose = String(candidate[..<closeRange.lowerBound]).trimmingCharacters(in: .whitespaces)
                        if !beforeClose.isEmpty {
                            thinkLines.append(beforeClose)
                        }
                        closed = true
                        idx += 1
                        break
                    }
                    thinkLines.append(candidate)
                    idx += 1
                }
                blocks.append(.thinking(
                    id: nextId,
                    content: thinkLines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines),
                    isUnclosed: !closed
                ))
                nextId += 1
                continue
            }

            // 2. Fenced code block (supports ``` and ~~~, closed or streaming unclosed)
            if let fence = parseFencePrefix(trimmed) {
                flushParagraph()
                let lang = String(trimmed.dropFirst(fence.count)).trimmingCharacters(in: .whitespaces)
                var codeLines: [String] = []
                idx += 1
                var closed = false
                while idx < lines.count {
                    let candidate = lines[idx].trimmingCharacters(in: .whitespaces)
                    if candidate.hasPrefix(fence), candidate.dropFirst(fence.count).trimmingCharacters(in: .whitespaces).isEmpty {
                        idx += 1
                        closed = true
                        break
                    }
                    codeLines.append(lines[idx])
                    idx += 1
                }
                blocks.append(.code(
                    id: nextId,
                    lang: lang,
                    content: codeLines.joined(separator: "\n"),
                    isUnclosed: !closed
                ))
                nextId += 1
                continue
            }

            // 3. Display math block ($$ ... $$, single-line or multi-line, closed or streaming unclosed)
            if trimmed.hasPrefix("$$") {
                flushParagraph()
                let afterOpen = String(trimmed.dropFirst(2))
                if let closeRange = afterOpen.range(of: "$$"), !afterOpen.trimmingCharacters(in: .whitespaces).isEmpty {
                    let body = String(afterOpen[..<closeRange.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
                    blocks.append(.math(id: nextId, content: body, isUnclosed: false))
                    nextId += 1
                    idx += 1
                    continue
                }
                var mathLines: [String] = []
                let firstRemainder = afterOpen.trimmingCharacters(in: .whitespaces)
                if !firstRemainder.isEmpty {
                    mathLines.append(firstRemainder)
                }
                idx += 1
                var closed = false
                while idx < lines.count {
                    let candidate = lines[idx].trimmingCharacters(in: .whitespaces)
                    if candidate == "$$" {
                        closed = true
                        idx += 1
                        break
                    }
                    if candidate.hasSuffix("$$") && candidate.count >= 2 {
                        let bodyPart = String(candidate.dropLast(2)).trimmingCharacters(in: .whitespaces)
                        if !bodyPart.isEmpty {
                            mathLines.append(bodyPart)
                        }
                        closed = true
                        idx += 1
                        break
                    }
                    mathLines.append(lines[idx])
                    idx += 1
                }
                blocks.append(.math(
                    id: nextId,
                    content: mathLines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines),
                    isUnclosed: !closed
                ))
                nextId += 1
                continue
            }

            // 4. Thematic break (---, ***, ___)
            if isThematicBreak(trimmed) {
                flushParagraph()
                blocks.append(.thematicBreak(id: nextId))
                nextId += 1
                idx += 1
                continue
            }

            // 5. ATX Heading (# ... ######)
            if let heading = parseHeading(trimmed) {
                flushParagraph()
                blocks.append(.heading(id: nextId, level: heading.level, content: heading.text))
                nextId += 1
                idx += 1
                continue
            }

            // 6. GFM Table (header row + separator row)
            if trimmed.contains("|"), idx + 1 < lines.count,
               let alignments = parseTableSeparator(lines[idx + 1]) {
                flushParagraph()
                let headers = splitTableCells(trimmed)
                let colCount = max(headers.count, alignments.count)
                let normalizedHeaders = padRow(headers, to: colCount)
                let normalizedAlignments = padAlignments(alignments, to: colCount)
                idx += 2
                var rows: [[String]] = []
                while idx < lines.count {
                    let rowLine = lines[idx].trimmingCharacters(in: .whitespaces)
                    if rowLine.isEmpty || !rowLine.contains("|") { break }
                    rows.append(padRow(splitTableCells(rowLine), to: colCount))
                    idx += 1
                }
                blocks.append(.table(id: nextId, headers: normalizedHeaders, alignments: normalizedAlignments, rows: rows))
                nextId += 1
                continue
            }

            // 7. Blockquote (> ...)
            if trimmed.hasPrefix(">") {
                flushParagraph()
                var qLines: [String] = []
                while idx < lines.count {
                    let qt = lines[idx].trimmingCharacters(in: .whitespaces)
                    guard qt.hasPrefix(">") else { break }
                    let body = qt.dropFirst()
                    qLines.append(body.hasPrefix(" ") ? String(body.dropFirst()) : String(body))
                    idx += 1
                }
                blocks.append(.quote(id: nextId, content: qLines.joined(separator: "\n")))
                nextId += 1
                continue
            }

            // 8. GFM Task list (- [ ] ..., - [x] ..., * [ ] ...)
            if let firstTask = parseTaskListLine(trimmed) {
                flushParagraph()
                var items: [MarkdownTaskItem] = [firstTask]
                idx += 1
                while idx < lines.count {
                    let lt = lines[idx].trimmingCharacters(in: .whitespaces)
                    guard let task = parseTaskListLine(lt) else { break }
                    items.append(task)
                    idx += 1
                }
                blocks.append(.taskList(id: nextId, items: items))
                nextId += 1
                continue
            }

            // 9. Unordered list (- , * , + )
            if isBulletLine(trimmed) {
                flushParagraph()
                var items: [String] = []
                while idx < lines.count {
                    let lt = lines[idx].trimmingCharacters(in: .whitespaces)
                    guard isBulletLine(lt), parseTaskListLine(lt) == nil else { break }
                    items.append(String(lt.dropFirst(2)).trimmingCharacters(in: .whitespaces))
                    idx += 1
                }
                blocks.append(.bulletList(id: nextId, items: items))
                nextId += 1
                continue
            }

            // 10. Ordered list (1. , 2. )
            if let firstItem = parseOrderedListLine(trimmed) {
                flushParagraph()
                var items: [MarkdownOrderedItem] = [firstItem]
                idx += 1
                while idx < lines.count {
                    let lt = lines[idx].trimmingCharacters(in: .whitespaces)
                    guard let item = parseOrderedListLine(lt) else { break }
                    items.append(item)
                    idx += 1
                }
                blocks.append(.orderedList(id: nextId, items: items))
                nextId += 1
                continue
            }

            // 11. Blank line or paragraph continuation
            if trimmed.isEmpty {
                flushParagraph()
            } else {
                paraBuffer.append(line)
            }
            idx += 1
        }

        flushParagraph()
        return blocks
    }

    private static func parseThinkingOpenTag(_ trimmed: String) -> String? {
        let lower = trimmed.lowercased()
        if lower.hasPrefix("<thinking>") { return "<thinking>" }
        if lower.hasPrefix("<think>") { return "<think>" }
        return nil
    }

    private static func parseFencePrefix(_ trimmed: String) -> String? {
        if trimmed.hasPrefix("```") {
            let ticks = String(trimmed.prefix(while: { $0 == "`" }))
            return ticks.count >= 3 ? ticks : nil
        }
        if trimmed.hasPrefix("~~~") {
            let tildes = String(trimmed.prefix(while: { $0 == "~" }))
            return tildes.count >= 3 ? tildes : nil
        }
        return nil
    }

    private static func isThematicBreak(_ trimmed: String) -> Bool {
        let stripped = trimmed.filter { !$0.isWhitespace }
        guard stripped.count >= 3 else { return false }
        return stripped.allSatisfy { $0 == "-" } || stripped.allSatisfy { $0 == "*" } || stripped.allSatisfy { $0 == "_" }
    }

    private static func parseHeading(_ trimmed: String) -> (level: Int, text: String)? {
        guard trimmed.hasPrefix("#") else { return nil }
        let hashes = trimmed.prefix(while: { $0 == "#" })
        guard (1...6).contains(hashes.count) else { return nil }
        let rest = trimmed.dropFirst(hashes.count)
        guard rest.first == " " || rest.first == "\t" else { return nil }
        let text = rest.trimmingCharacters(in: .whitespaces)
        return (hashes.count, text)
    }

    private static func isBulletLine(_ trimmed: String) -> Bool {
        trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") || trimmed.hasPrefix("+ ")
    }

    private static func parseTaskListLine(_ trimmed: String) -> MarkdownTaskItem? {
        guard isBulletLine(trimmed) else { return nil }
        let rest = String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces)
        if rest.hasPrefix("[ ] ") || rest == "[ ]" {
            let content = rest.count > 4 ? String(rest.dropFirst(4)).trimmingCharacters(in: .whitespaces) : ""
            return MarkdownTaskItem(isChecked: false, content: content)
        }
        if rest.hasPrefix("[x] ") || rest.hasPrefix("[X] ") || rest == "[x]" || rest == "[X]" {
            let content = rest.count > 4 ? String(rest.dropFirst(4)).trimmingCharacters(in: .whitespaces) : ""
            return MarkdownTaskItem(isChecked: true, content: content)
        }
        return nil
    }

    private static func parseOrderedListLine(_ trimmed: String) -> MarkdownOrderedItem? {
        let digits = trimmed.prefix(while: { $0.isNumber })
        guard !digits.isEmpty, let num = Int(digits) else { return nil }
        let rest = trimmed.dropFirst(digits.count)
        guard rest.hasPrefix(". ") || rest.hasPrefix(") ") else { return nil }
        let content = String(rest.dropFirst(2)).trimmingCharacters(in: .whitespaces)
        return MarkdownOrderedItem(number: num, content: content)
    }

    private static func parseTableSeparator(_ line: String) -> [MarkdownTableAlignment]? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.contains("|") && trimmed.contains("-") else { return nil }
        let cells = splitTableCells(trimmed)
        guard !cells.isEmpty else { return nil }
        var alignments: [MarkdownTableAlignment] = []
        for cell in cells {
            let c = cell.trimmingCharacters(in: .whitespaces)
            guard !c.isEmpty else { return nil }
            let startsColon = c.hasPrefix(":")
            let endsColon = c.hasSuffix(":")
            let inner = c.trimmingCharacters(in: CharacterSet(charactersIn: ":"))
            guard inner.count >= 1, inner.allSatisfy({ $0 == "-" }) else { return nil }
            if startsColon && endsColon {
                alignments.append(.center)
            } else if endsColon {
                alignments.append(.trailing)
            } else {
                alignments.append(.leading)
            }
        }
        return alignments
    }

    private static func splitTableCells(_ line: String) -> [String] {
        var s = line.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("|") { s.removeFirst() }
        if s.hasSuffix("|") { s.removeLast() }
        return s.split(separator: "|", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
    }

    private static func padRow(_ cells: [String], to count: Int) -> [String] {
        if cells.count >= count { return Array(cells.prefix(count)) }
        return cells + Array(repeating: "", count: count - cells.count)
    }

    private static func padAlignments(_ align: [MarkdownTableAlignment], to count: Int) -> [MarkdownTableAlignment] {
        if align.count >= count { return Array(align.prefix(count)) }
        return align + Array(repeating: .leading, count: count - align.count)
    }
}
