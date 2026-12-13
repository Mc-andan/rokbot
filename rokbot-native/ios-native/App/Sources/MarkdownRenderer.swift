import RokBotCore
import SwiftUI
import UIKit

/// Cleanroom Markdown renderer powered by `MarkdownBlockParser`:
/// - Full-width wrapped prose (`frame(maxWidth: .infinity, alignment: .leading)`) with zero right clipping
/// - Standalone elevated horizontally scrollable GFM table cards
/// - Headered syntax-highlighted copyable code blocks with animated checkmark & streaming unclosed-fence handling
/// - Optional inline find highlights (`findQuery`, `isActiveFindEntry`, `activeFindOccurrence`) for `ChatFindBar`
struct MarkdownRenderer: View {
    let text: String
    var textColor: Color
    var accentColor: Color
    var surfaceColor: Color
    var borderColor: Color
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let blocks = MarkdownBlockParser.parse(text)

        VStack(alignment: .leading, spacing: 10) {
            ForEach(blocks) { block in
                switch block {
                case .heading(_, let level, let content):
                    inlineText(content)
                        .font(.system(size: headingSize(level), weight: .bold))
                        .foregroundStyle(textColor)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, level <= 2 ? 4 : 2)

                case .paragraph(_, let content):
                    inlineText(content)
                        .font(.system(size: 16))
                        .lineSpacing(3)
                        .foregroundStyle(textColor)
                        .tint(accentColor)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)

                case .bulletList(_, let items):
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                            HStack(alignment: .top, spacing: 8) {
                                Text("•")
                                    .font(.system(size: 15, weight: .bold))
                                    .foregroundStyle(accentColor)
                                inlineText(item)
                                    .font(.system(size: 15.5))
                                    .lineSpacing(2.5)
                                    .foregroundStyle(textColor)
                                    .tint(accentColor)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)

                case .orderedList(_, let items):
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                            HStack(alignment: .top, spacing: 8) {
                                Text("\(item.number).")
                                    .font(.system(size: 14.5, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(accentColor)
                                    .frame(minWidth: 20, alignment: .trailing)
                                inlineText(item.content)
                                    .font(.system(size: 15.5))
                                    .lineSpacing(2.5)
                                    .foregroundStyle(textColor)
                                    .tint(accentColor)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)

                case .quote(_, let content):
                    HStack(alignment: .top, spacing: 10) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(accentColor.opacity(0.65))
                            .frame(width: 3)
                        inlineText(content)
                            .font(.system(size: 15))
                            .lineSpacing(2.5)
                            .foregroundStyle(textColor.opacity(0.85))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.vertical, 4)
                    .padding(.horizontal, 10)
                    .background(p.bgSurface2.opacity(0.55))
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .frame(maxWidth: .infinity, alignment: .leading)

                case .thematicBreak:
                    Rectangle()
                        .fill(borderColor)
                        .frame(height: 1)
                        .padding(.vertical, 4)

                case .code(_, let lang, let code, let isUnclosed):
                    CodeBlockCard(
                        lang: lang,
                        code: code,
                        isStreaming: isUnclosed,
                        palette: p,
                        findQuery: findQuery,
                        isActiveFindEntry: isActiveFindEntry,
                        activeFindOccurrence: activeFindOccurrence
                    )

                case .table(_, let headers, let alignments, let rows):
                    ElevatedMarkdownTableCard(
                        headers: headers,
                        alignments: alignments,
                        rows: rows,
                        textColor: textColor,
                        accentColor: accentColor,
                        palette: p,
                        findQuery: findQuery,
                        isActiveFindEntry: isActiveFindEntry,
                        activeFindOccurrence: activeFindOccurrence
                    )
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    private func headingSize(_ level: Int) -> CGFloat {
        switch level {
        case 1: return 20
        case 2: return 18
        case 3: return 16.5
        default: return 15.5
        }
    }

    private func inlineText(_ markdown: String) -> Text {
        var attr: AttributedString
        if let parsed = try? AttributedString(
            markdown: markdown,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            attr = parsed
        } else {
            attr = AttributedString(markdown)
        }
        let q = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        if !q.isEmpty {
            attr = RokBotFindHighlightHelper.apply(
                to: attr,
                query: q,
                isActiveEntry: isActiveFindEntry,
                activeOccurrence: activeFindOccurrence
            )
        }
        return Text(attr)
    }
}

// MARK: - Inline Find Highlight Helper (shared with ChatView bubbles)

enum RokBotFindHighlightHelper {
    static let softYellow = Color(rokHex: "#FACC15").opacity(0.35)
    static let strongYellow = Color(rokHex: "#FACC15")
    static let strongInk = Color(rokHex: "#111111")

    static func apply(
        to base: AttributedString,
        query: String,
        isActiveEntry: Bool,
        activeOccurrence: Int
    ) -> AttributedString {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return base }
        let plain = String(base.characters)
        guard !plain.isEmpty else { return base }

        var result = base
        var searchStart = plain.startIndex
        var occurrence = 0
        while searchStart < plain.endIndex,
              let range = plain.range(of: q, options: [.caseInsensitive, .diacriticInsensitive], range: searchStart..<plain.endIndex) {
            if let lower = AttributedString.Index(range.lowerBound, within: result),
               let upper = AttributedString.Index(range.upperBound, within: result),
               lower < upper {
                let isCurrent = isActiveEntry && occurrence == activeOccurrence
                result[lower..<upper].backgroundColor = isCurrent ? strongYellow : softYellow
                if isCurrent {
                    result[lower..<upper].foregroundColor = strongInk
                }
            }
            occurrence += 1
            searchStart = range.upperBound
        }
        return result
    }

    static func highlightedText(
        _ raw: String,
        query: String,
        isActiveEntry: Bool,
        activeOccurrence: Int
    ) -> Text {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return Text(raw) }
        let attr = apply(
            to: AttributedString(raw),
            query: q,
            isActiveEntry: isActiveEntry,
            activeOccurrence: activeOccurrence
        )
        return Text(attr)
    }
}

// MARK: - Standalone Elevated GFM Table Card

private struct ElevatedMarkdownTableCard: View {
    let headers: [String]
    let alignments: [MarkdownTableAlignment]
    let rows: [[String]]
    let textColor: Color
    let accentColor: Color
    let palette: RokBotPalette
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    var body: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                // Header Row
                GridRow {
                    ForEach(Array(headers.enumerated()), id: \.offset) { idx, cell in
                        inlineCell(cell)
                            .font(.system(size: 12.5, weight: .bold))
                            .foregroundStyle(palette.textPrimary)
                            .fixedSize(horizontal: true, vertical: false)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 9)
                            .frame(maxWidth: .infinity, alignment: textAlign(for: idx))
                            .gridColumnAlignment(gridAlign(for: idx))
                    }
                }
                .background(palette.tableHeaderBg)

                // Body Rows
                ForEach(Array(rows.enumerated()), id: \.offset) { rIdx, row in
                    Rectangle()
                        .fill(palette.border)
                        .frame(height: 0.7)
                        .gridCellUnsizedAxes(.horizontal)

                    GridRow {
                        ForEach(Array(row.enumerated()), id: \.offset) { cIdx, cell in
                            inlineCell(cell)
                                .font(.system(size: 12.5))
                                .foregroundStyle(textColor)
                                .tint(accentColor)
                                .lineLimit(3)
                                .fixedSize(horizontal: cell.count <= 24, vertical: true)
                                .frame(maxWidth: cell.count > 24 ? 190 : nil, alignment: textAlign(for: cIdx))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 8)
                        }
                    }
                    .background(rIdx.isMultiple(of: 2) ? palette.bgCard : palette.bgSurface2.opacity(0.35))
                }
            }
            .padding(.trailing, 4)
        }
        .background(palette.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(palette.border, lineWidth: 1)
        )
        .shadow(color: palette.shadowAmbient, radius: 6, y: 2)
    }

    private func gridAlign(for col: Int) -> HorizontalAlignment {
        guard alignments.indices.contains(col) else { return .leading }
        switch alignments[col] {
        case .leading: return .leading
        case .center: return .center
        case .trailing: return .trailing
        }
    }

    private func textAlign(for col: Int) -> Alignment {
        guard alignments.indices.contains(col) else { return .leading }
        switch alignments[col] {
        case .leading: return .leading
        case .center: return .center
        case .trailing: return .trailing
        }
    }

    private func inlineCell(_ raw: String) -> Text {
        var attr: AttributedString
        if let parsed = try? AttributedString(
            markdown: raw,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            attr = parsed
        } else {
            attr = AttributedString(raw)
        }
        let q = findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        if !q.isEmpty {
            attr = RokBotFindHighlightHelper.apply(
                to: attr,
                query: q,
                isActiveEntry: isActiveFindEntry,
                activeOccurrence: activeFindOccurrence
            )
        }
        return Text(attr)
    }
}

// MARK: - Headered Syntax-Highlighted Copyable Code Block

private struct CodeBlockCard: View {
    let lang: String
    let code: String
    let isStreaming: Bool
    let palette: RokBotPalette
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "chevron.left.forwardslash.chevron.right")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(palette.codeCommand)
                    Text(lang.isEmpty ? "text" : lang)
                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                        .foregroundStyle(palette.textSecondary)
                }

                if isStreaming {
                    Circle()
                        .fill(palette.blueAccent)
                        .frame(width: 6, height: 6)
                }

                Spacer()

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    UIPasteboard.general.string = code
                    withAnimation(.spring(response: 0.24, dampingFraction: 0.72)) {
                        copied = true
                    }
                    Task {
                        try? await Task.sleep(nanoseconds: 1_600_000_000)
                        withAnimation(.easeOut(duration: 0.2)) {
                            copied = false
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 11, weight: .semibold))
                            .contentTransition(.symbolEffect(.replace))
                        Text(copied ? L10n.t("已复制", "Copied") : L10n.t("复制", "Copy"))
                            .font(.system(size: 11.5, weight: .semibold))
                    }
                    .foregroundStyle(copied ? palette.success : palette.textSecondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(palette.bgCard.opacity(0.65))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(palette.bgCodeHeader)

            ScrollView(.horizontal, showsIndicators: true) {
                let highlighted = CleanroomSyntaxHighlighter.highlight(code: code, lang: lang, palette: palette)
                let finalAttr = findQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? highlighted
                    : RokBotFindHighlightHelper.apply(
                        to: highlighted,
                        query: findQuery,
                        isActiveEntry: isActiveFindEntry,
                        activeOccurrence: activeFindOccurrence
                    )
                Text(finalAttr)
                    .font(.system(size: 13, design: .monospaced))
                    .lineSpacing(3)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(palette.bgCodeBlock)
        }
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(palette.border, lineWidth: 1)
        )
    }
}

// MARK: - Cleanroom Lightweight Syntax Highlighter

private enum CleanroomSyntaxHighlighter {
    private static let keywords: Set<String> = [
        "func", "let", "var", "struct", "class", "enum", "protocol", "import", "return", "if", "else",
        "for", "while", "switch", "case", "guard", "try", "await", "async", "throws", "throw",
        "public", "private", "internal", "static", "final", "true", "false", "nil", "null", "undefined",
        "const", "function", "export", "default", "interface", "type", "from", "def", "in", "as",
        "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "CREATE", "TABLE", "JOIN", "ORDER", "BY",
    ]

    static func highlight(code: String, lang: String, palette p: RokBotPalette) -> AttributedString {
        var result = AttributedString(code)
        result.foregroundColor = p.textPrimary

        let stringColor = p.isDark ? Color(rokHex: "#86EFAC") : Color(rokHex: "#15803D")
        let keywordColor = p.isDark ? Color(rokHex: "#93C5FD") : Color(rokHex: "#1D4ED8")
        let commentColor = p.textMuted
        let numberColor = p.isDark ? Color(rokHex: "#FCD34D") : Color(rokHex: "#B45309")

        // Highlight numbers & identifiers
        let ns = code as NSString
        let fullRange = NSRange(location: 0, length: ns.length)

        if let idRegex = try? NSRegularExpression(pattern: #"\b[A-Za-z_][A-Za-z0-9_]*\b"#) {
            for m in idRegex.matches(in: code, range: fullRange) {
                let word = ns.substring(with: m.range)
                if keywords.contains(word), let r = Range(m.range, in: code),
                   let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = keywordColor
                }
            }
        }

        if let numRegex = try? NSRegularExpression(pattern: #"\b\d+(\.\d+)?\b"#) {
            for m in numRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = numberColor
                }
            }
        }

        if let strRegex = try? NSRegularExpression(pattern: #"("([^"\\]|\\.)*"|'([^'\\]|\\.)*')"#) {
            for m in strRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = stringColor
                }
            }
        }

        if let commentRegex = try? NSRegularExpression(pattern: #"(//.*|#.*)$"#, options: [.anchorsMatchLines]) {
            for m in commentRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = commentColor
                }
            }
        }

        // Highlight shell prompt commands for bash/sh
        if ["bash", "sh", "zsh", "shell"].contains(lang.lowercased()),
           let cmdRegex = try? NSRegularExpression(pattern: #"^\s*(\$\s+)?([A-Za-z0-9_.-]+)"#, options: [.anchorsMatchLines]) {
            for m in cmdRegex.matches(in: code, range: fullRange) {
                if m.numberOfRanges >= 3, let r = Range(m.range(at: 2), in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = p.codeCommand
                }
            }
        }

        return result
    }
}
