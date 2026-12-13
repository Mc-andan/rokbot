import RokBotCore
import SwiftUI
import UIKit

/// Cleanroom Markdown renderer powered by `MarkdownBlockParser`:
/// - Full-width wrapped prose (`frame(maxWidth: .infinity, alignment: .leading)`) with zero right clipping
/// - Standalone elevated horizontally scrollable GFM table cards
/// - Headered syntax-highlighted copyable code blocks with language badge, animated checkmark & streaming unclosed-fence handling
/// - Task list checkboxes, styled blockquotes, math display blocks, and collapsible Thinking accordion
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

                case .taskList(_, let items):
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                            HStack(alignment: .top, spacing: 9) {
                                Image(systemName: item.isChecked ? "checkmark.square.fill" : "square")
                                    .font(.system(size: 15.5, weight: .semibold))
                                    .foregroundStyle(item.isChecked ? accentColor : p.textMuted)
                                    .padding(.top, 2)
                                inlineText(item.content)
                                    .font(.system(size: 15.5))
                                    .lineSpacing(2.5)
                                    .strikethrough(item.isChecked, color: textColor.opacity(0.45))
                                    .foregroundStyle(item.isChecked ? textColor.opacity(0.65) : textColor)
                                    .tint(accentColor)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)

                case .quote(_, let content):
                    HStack(alignment: .top, spacing: 10) {
                        RoundedRectangle(cornerRadius: 2, style: .continuous)
                            .fill(accentColor.opacity(0.78))
                            .frame(width: 3.5)
                        inlineText(content)
                            .font(.system(size: 15))
                            .lineSpacing(3)
                            .foregroundStyle(textColor.opacity(0.86))
                            .tint(accentColor)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.vertical, 8)
                    .padding(.horizontal, 12)
                    .background(surfaceColor.opacity(0.65))
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(borderColor.opacity(0.6), lineWidth: 0.7)
                    )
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

                case .math(_, let expression, let isUnclosed):
                    MathDisplayCard(
                        expression: expression,
                        isStreaming: isUnclosed,
                        accentColor: accentColor,
                        palette: p,
                        findQuery: findQuery,
                        isActiveFindEntry: isActiveFindEntry,
                        activeFindOccurrence: activeFindOccurrence
                    )

                case .thinking(_, let content, let isUnclosed):
                    CollapsibleThinkingAccordion(
                        content: content,
                        isStreaming: isUnclosed,
                        accentColor: accentColor,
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
            activeOccurrence: activeFindOccurrenceValue(activeOccurrence)
        )
        return Text(attr)
    }

    private static func activeFindOccurrenceValue(_ v: Int) -> Int { v }
}

// MARK: - Collapsible Thinking Accordion

private struct CollapsibleThinkingAccordion: View {
    let content: String
    let isStreaming: Bool
    let accentColor: Color
    let palette: RokBotPalette
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                RokBotHaptics.tick()
                withAnimation(.spring(response: 0.30, dampingFraction: 0.82)) {
                    expanded.toggle()
                }
            } label: {
                HStack(spacing: 7) {
                    Image(systemName: "brain.head.profile")
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(isStreaming ? accentColor : palette.textSecondary)

                    Text(isStreaming ? L10n.t("思考中…", "Thinking…") : L10n.t("思考过程", "Thought process"))
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(palette.textSecondary)

                    if isStreaming {
                        Circle()
                            .fill(accentColor)
                            .frame(width: 6, height: 6)
                    }

                    Spacer(minLength: 4)

                    Image(systemName: "chevron.down")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(palette.textMuted)
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(palette.toolBubble)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(palette.border.opacity(0.7), lineWidth: 0.7)
                )
            }
            .buttonStyle(.plain)

            if expanded && !content.isEmpty {
                let baseAttr = AttributedString(content)
                let finalAttr = findQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? baseAttr
                    : RokBotFindHighlightHelper.apply(
                        to: baseAttr,
                        query: findQuery,
                        isActiveEntry: isActiveFindEntry,
                        activeOccurrence: activeFindOccurrence
                    )
                Text(finalAttr)
                    .font(.system(size: 13.5))
                    .lineSpacing(2.5)
                    .foregroundStyle(palette.textSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(12)
                    .background(palette.bgSurface2.opacity(0.7))
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(palette.border.opacity(0.6), lineWidth: 0.7)
                    )
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Math Display Block Card

private struct MathDisplayCard: View {
    let expression: String
    let isStreaming: Bool
    let accentColor: Color
    let palette: RokBotPalette
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    @State private var copied = false

    var body: some View {
        let rendered = LatexMathPrettyFormatter.format(expression)

        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                HStack(spacing: 5) {
                    Image(systemName: "function")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(accentColor)
                    Text(L10n.t("公式", "Math"))
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(palette.textSecondary)
                }

                if isStreaming {
                    Circle()
                        .fill(accentColor)
                        .frame(width: 6, height: 6)
                }

                Spacer()

                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    UIPasteboard.general.string = expression
                    withAnimation(.spring(response: 0.24, dampingFraction: 0.72)) {
                        copied = true
                    }
                    Task {
                        try? await Task.sleep(nanoseconds: 1_500_000_000)
                        withAnimation(.easeOut(duration: 0.2)) {
                            copied = false
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 10.5, weight: .semibold))
                            .contentTransition(.symbolEffect(.replace))
                        Text(copied ? L10n.t("已复制", "Copied") : L10n.t("复制", "Copy"))
                            .font(.system(size: 11, weight: .semibold))
                    }
                    .foregroundStyle(copied ? palette.success : palette.textSecondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3.5)
                    .background(palette.bgCard.opacity(0.65))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(palette.bgCodeHeader)

            ScrollView(.horizontal, showsIndicators: true) {
                let baseAttr = AttributedString(rendered)
                let finalAttr = findQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? baseAttr
                    : RokBotFindHighlightHelper.apply(
                        to: baseAttr,
                        query: findQuery,
                        isActiveEntry: isActiveFindEntry,
                        activeOccurrence: activeFindOccurrence
                    )
                Text(finalAttr)
                    .font(.system(size: 15.5, weight: .medium, design: .serif))
                    .italic()
                    .foregroundStyle(palette.textPrimary)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .center)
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

private enum LatexMathPrettyFormatter {
    private static let replacements: [(String, String)] = [
        ("\\alpha", "α"), ("\\beta", "β"), ("\\gamma", "γ"), ("\\delta", "δ"),
        ("\\epsilon", "ε"), ("\\theta", "θ"), ("\\lambda", "λ"), ("\\mu", "μ"),
        ("\\pi", "π"), ("\\sigma", "σ"), ("\\phi", "φ"), ("\\omega", "ω"),
        ("\\Delta", "Δ"), ("\\Sigma", "∑"), ("\\Omega", "Ω"), ("\\Pi", "∏"),
        ("\\sum", "∑"), ("\\prod", "∏"), ("\\int", "∫"), ("\\infty", "∞"),
        ("\\partial", "∂"), ("\\nabla", "∇"), ("\\sqrt", "√"),
        ("\\leq", "≤"), ("\\geq", "≥"), ("\\neq", "≠"), ("\\approx", "≈"),
        ("\\equiv", "≡"), ("\\times", "×"), ("\\cdot", "·"), ("\\div", "÷"),
        ("\\pm", "±"), ("\\rightarrow", "→"), ("\\to", "→"), ("\\leftarrow", "←"),
        ("\\Rightarrow", "⇒"), ("\\Leftrightarrow", "⇔"), ("\\in", "∈"),
        ("\\notin", "∉"), ("\\subset", "⊂"), ("\\forall", "∀"), ("\\exists", "∃"),
    ]

    static func format(_ raw: String) -> String {
        var out = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for (tex, sym) in replacements {
            out = out.replacingOccurrences(of: tex, with: sym)
        }
        return out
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
                                .lineLimit(4)
                                .fixedSize(horizontal: cell.count <= 24, vertical: true)
                                .frame(maxWidth: cell.count > 24 ? 200 : nil, alignment: textAlign(for: cIdx))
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
                HStack(spacing: 5) {
                    Image(systemName: "chevron.left.forwardslash.chevron.right")
                        .font(.system(size: 10.5, weight: .semibold))
                        .foregroundStyle(palette.codeCommand)
                    Text(lang.isEmpty ? "text" : lang.lowercased())
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundStyle(palette.textSecondary)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(palette.bgCard.opacity(0.65))
                .clipShape(Capsule())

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
        "func", "let", "var", "struct", "class", "enum", "protocol", "extension", "import", "return",
        "if", "else", "for", "while", "switch", "case", "default", "guard", "defer", "try", "catch",
        "await", "async", "throws", "throw", "public", "private", "internal", "fileprivate", "open",
        "static", "final", "mutating", "self", "Self", "super", "init", "where", "some", "any",
        "true", "false", "nil", "null", "undefined", "None", "True", "False",
        "const", "function", "export", "interface", "type", "from", "def", "in", "as", "is",
        "fn", "pub", "impl", "use", "match", "package", "go", "chan", "yield", "lambda",
        "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "CREATE", "TABLE", "JOIN", "ORDER", "BY", "GROUP",
    ]

    static func highlight(code: String, lang: String, palette p: RokBotPalette) -> AttributedString {
        var result = AttributedString(code)
        result.foregroundColor = p.textPrimary

        let stringColor = p.isDark ? Color(rokHex: "#86EFAC") : Color(rokHex: "#15803D")
        let keywordColor = p.isDark ? Color(rokHex: "#93C5FD") : Color(rokHex: "#1D4ED8")
        let typeColor = p.isDark ? Color(rokHex: "#C4B5FD") : Color(rokHex: "#6D28D9")
        let attrColor = p.isDark ? Color(rokHex: "#F472B6") : Color(rokHex: "#BE185D")
        let commentColor = p.textMuted
        let numberColor = p.isDark ? Color(rokHex: "#FCD34D") : Color(rokHex: "#B45309")

        let ns = code as NSString
        let fullRange = NSRange(location: 0, length: ns.length)

        // Types (PascalCase identifiers) & Keywords
        if let idRegex = try? NSRegularExpression(pattern: #"\b[A-Za-z_][A-Za-z0-9_]*\b"#) {
            for m in idRegex.matches(in: code, range: fullRange) {
                let word = ns.substring(with: m.range)
                if keywords.contains(word) {
                    if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                        result[attrR].foregroundColor = keywordColor
                    }
                } else if let first = word.first, first.isUppercase, word.count >= 2 {
                    if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                        result[attrR].foregroundColor = typeColor
                    }
                }
            }
        }

        // Attributes / decorators (@MainActor, @State, @decorator)
        if let attrRegex = try? NSRegularExpression(pattern: #"@[A-Za-z_][A-Za-z0-9_]*"#) {
            for m in attrRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = attrColor
                }
            }
        }

        // Numbers
        if let numRegex = try? NSRegularExpression(pattern: #"\b\d+(\.\d+)?\b"#) {
            for m in numRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = numberColor
                }
            }
        }

        // Strings
        if let strRegex = try? NSRegularExpression(pattern: #"("([^"\\]|\\.)*"|'([^'\\]|\\.)*')"#) {
            for m in strRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = stringColor
                }
            }
        }

        // Block comments /* ... */
        if let blockCommentRegex = try? NSRegularExpression(pattern: #"/\*[\s\S]*?\*/"#) {
            for m in blockCommentRegex.matches(in: code, range: fullRange) {
                if let r = Range(m.range, in: code), let attrR = Range(r, in: result) {
                    result[attrR].foregroundColor = commentColor
                }
            }
        }

        // Line comments // or #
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
