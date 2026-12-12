import Foundation

// MARK: - Cleanroom Markdown Block Parser

public enum MarkdownTableAlignment: String, Sendable, Equatable {
    case leading
    case center
    case trailing
}

public enum MarkdownBlock: Identifiable, Sendable, Equatable {
    case heading(id: Int, level: Int, content: String)
    case paragraph(id: Int, content: String)
    case bulletList(id: Int, items: [String])
    case orderedList(id: Int, items: [MarkdownOrderedItem])
    case quote(id: Int, content: String)
    case code(id: Int, lang: String, content: String, isUnclosed: Bool)
    case table(id: Int, headers: [String], alignments: [MarkdownTableAlignment], rows: [[String]])
    case thematicBreak(id: Int)

    public var id: Int {
        switch self {
        case .heading(let id, _, _),
             .paragraph(let id, _),
             .bulletList(let id, _),
             .orderedList(let id, _),
             .quote(let id, _),
             .code(let id, _, _, _),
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

public enum MarkdownBlockParser {
    public static func parse(_ raw: String) -> [MarkdownBlock] {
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

            // 1. Fenced code block (supports ``` and ~~~, closed or streaming unclosed)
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

            // 2. Thematic break (---, ***, ___)
            if isThematicBreak(trimmed) {
                flushParagraph()
                blocks.append(.thematicBreak(id: nextId))
                nextId += 1
                idx += 1
                continue
            }

            // 3. ATX Heading (# ... ######)
            if let heading = parseHeading(trimmed) {
                flushParagraph()
                blocks.append(.heading(id: nextId, level: heading.level, content: heading.text))
                nextId += 1
                idx += 1
                continue
            }

            // 4. GFM Table (header row + separator row)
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

            // 5. Blockquote (> ...)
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

            // 6. Unordered list (- , * , + )
            if isBulletLine(trimmed) {
                flushParagraph()
                var items: [String] = []
                while idx < lines.count {
                    let lt = lines[idx].trimmingCharacters(in: .whitespaces)
                    guard isBulletLine(lt) else { break }
                    items.append(String(lt.dropFirst(2)).trimmingCharacters(in: .whitespaces))
                    idx += 1
                }
                blocks.append(.bulletList(id: nextId, items: items))
                nextId += 1
                continue
            }

            // 7. Ordered list (1. , 2. )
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

            // 8. Blank line or paragraph continuation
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
