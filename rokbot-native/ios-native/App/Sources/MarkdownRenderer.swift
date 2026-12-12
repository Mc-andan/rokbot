import RokBotCore
import SwiftUI
import UIKit

/// Cleanroom Markdown renderer supporting headings, inline emphasis/links, fenced code blocks with copy,
/// blockquotes, lists, and horizontally scrollable GFM tables.
struct MarkdownRenderer: View {
    let text: String
    var textColor: Color
    var accentColor: Color
    var surfaceColor: Color
    var borderColor: Color

    private enum Block: Identifiable {
        case paragraph(id: Int, content: String)
        case heading(id: Int, level: Int, content: String)
        case code(id: Int, lang: String, content: String)
        case quote(id: Int, content: String)
        case table(id: Int, headers: [String], rows: [[String]])

        var id: Int {
            switch self {
            case .paragraph(let id, _),
                 .heading(let id, _, _),
                 .code(let id, _, _),
                 .quote(let id, _),
                 .table(let id, _, _):
                return id
            }
        }
    }

    var body: some View {
        let blocks = Self.parseBlocks(text)
        VStack(alignment: .leading, spacing: 8) {
            ForEach(blocks) { block in
                switch block {
                case .heading(_, let level, let content):
                    inlineText(content)
                        .font(.system(size: level == 1 ? 19 : level == 2 ? 17 : 16, weight: .bold))
                        .foregroundStyle(textColor)
                case .paragraph(_, let content):
                    inlineText(content)
                        .font(.system(size: 16))
                        .foregroundStyle(textColor)
                        .tint(accentColor)
                case .quote(_, let content):
                    HStack(spacing: 8) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(accentColor.opacity(0.6))
                            .frame(width: 3)
                        inlineText(content)
                            .font(.system(size: 15))
                            .foregroundStyle(textColor.opacity(0.85))
                    }
                    .padding(.vertical, 2)
                case .code(_, let lang, let code):
                    CodeBlockView(lang: lang, code: code, surfaceColor: surfaceColor, borderColor: borderColor, textColor: textColor)
                case .table(_, let headers, let rows):
                    ScrollView(.horizontal, showsIndicators: true) {
                        VStack(alignment: .leading, spacing: 0) {
                            tableRow(headers, isHeader: true)
                            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                                Divider()
                                tableRow(row, isHeader: false)
                            }
                        }
                        .background(surfaceColor.opacity(0.7))
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(borderColor, lineWidth: 1))
                    }
                }
            }
        }
        .textSelection(.enabled)
    }

    private func inlineText(_ markdown: String) -> Text {
        if let attr = try? AttributedString(markdown: markdown, options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)) {
            return Text(attr)
        }
        return Text(markdown)
    }

    private func tableRow(_ cells: [String], isHeader: Bool) -> some View {
        HStack(spacing: 0) {
            ForEach(Array(cells.enumerated()), id: \.offset) { idx, cell in
                inlineText(cell)
                    .font(.system(size: 13, weight: isHeader ? .bold : .regular))
                    .foregroundStyle(textColor)
                    .frame(minWidth: 88, alignment: .leading)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                if idx < cells.count - 1 {
                    Divider()
                }
            }
        }
    }

    private static func parseBlocks(_ raw: String) -> [Block] {
        let lines = raw.components(separatedBy: .newlines)
        var blocks: [Block] = []
        var idx = 0
        var nextId = 0

        func emitParagraph(_ buffer: inout [String]) {
            let joined = buffer.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !joined.isEmpty {
                blocks.append(.paragraph(id: nextId, content: joined))
                nextId += 1
            }
            buffer.removeAll()
        }

        var paraBuffer: [String] = []

        while idx < lines.count {
            let line = lines[idx]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            // Fenced code block
            if trimmed.hasPrefix("```") {
                emitParagraph(&paraBuffer)
                let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                var codeLines: [String] = []
                idx += 1
                while idx < lines.count {
                    if lines[idx].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                        idx += 1
                        break
                    }
                    codeLines.append(lines[idx])
                    idx += 1
                }
                blocks.append(.code(id: nextId, lang: lang, content: codeLines.joined(separator: "\n")))
                nextId += 1
                continue
            }

            // Heading
            if trimmed.hasPrefix("#") {
                let hashes = trimmed.prefix(while: { $0 == "#" })
                if hashes.count <= 3, trimmed.dropFirst(hashes.count).first == " " {
                    emitParagraph(&paraBuffer)
                    let text = String(trimmed.dropFirst(hashes.count + 1))
                    blocks.append(.heading(id: nextId, level: hashes.count, content: text))
                    nextId += 1
                    idx += 1
                    continue
                }
            }

            // GFM table (header | ... + separator | --- |)
            if trimmed.contains("|"), idx + 1 < lines.count, isTableSeparator(lines[idx + 1]) {
                emitParagraph(&paraBuffer)
                let headers = splitTableCells(trimmed)
                idx += 2
                var rows: [[String]] = []
                while idx < lines.count, lines[idx].contains("|") {
                    rows.append(splitTableCells(lines[idx]))
                    idx += 1
                }
                blocks.append(.table(id: nextId, headers: headers, rows: rows))
                nextId += 1
                continue
            }

            // Quote
            if trimmed.hasPrefix(">") {
                emitParagraph(&paraBuffer)
                var qLines: [String] = []
                while idx < lines.count, lines[idx].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                    let s = lines[idx].trimmingCharacters(in: .whitespaces).dropFirst().trimmingCharacters(in: .whitespaces)
                    qLines.append(s)
                    idx += 1
                }
                blocks.append(.quote(id: nextId, content: qLines.joined(separator: "\n")))
                nextId += 1
                continue
            }

            if trimmed.isEmpty {
                emitParagraph(&paraBuffer)
            } else {
                paraBuffer.append(line)
            }
            idx += 1
        }
        emitParagraph(&paraBuffer)
        return blocks
    }

    private static func isTableSeparator(_ line: String) -> Bool {
        let t = line.trimmingCharacters(in: .whitespaces)
        return t.contains("|") && t.contains("---")
    }

    private static func splitTableCells(_ line: String) -> [String] {
        var s = line.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("|") { s.removeFirst() }
        if s.hasSuffix("|") { s.removeLast() }
        return s.split(separator: "|", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
    }
}

private struct CodeBlockView: View {
    let lang: String
    let code: String
    let surfaceColor: Color
    let borderColor: Color
    let textColor: Color
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(lang.isEmpty ? "code" : lang)
                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    UIPasteboard.general.string = code
                    copied = true
                    Task {
                        try? await Task.sleep(nanoseconds: 1_500_000_000)
                        copied = false
                    }
                } label: {
                    Label(copied ? L10n.t("已复制", "Copied") : L10n.t("复制", "Copy"),
                          systemImage: copied ? "checkmark" : "doc.on.doc")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(borderColor.opacity(0.25))

            ScrollView(.horizontal, showsIndicators: true) {
                Text(code)
                    .font(.system(size: 13, design: .monospaced))
                    .foregroundStyle(textColor)
                    .padding(10)
            }
        }
        .background(surfaceColor)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(borderColor, lineWidth: 1))
    }
}
