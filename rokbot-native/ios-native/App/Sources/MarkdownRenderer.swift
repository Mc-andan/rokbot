import RokBotCore
import SwiftUI
import UIKit

// MARK: - Inline Bot Mention Link Helper (shared across MarkdownRenderer & User Bubbles)

enum InlineBotMentionHelper {
    static let scheme = "rokbot-mention"

    static func resolveMentionedBots(in text: String, knownBots: [AgentSummary]) -> [AgentSummary] {
        guard !knownBots.isEmpty, text.contains("@") else { return [] }
        let sorted = knownBots.sorted { $0.name.count > $1.name.count }
        var matched: [AgentSummary] = []
        var seen = Set<String>()
        let lower = text.lowercased()
        for bot in sorted {
            let needle = "@\(bot.name.lowercased())"
            if !bot.name.isEmpty && lower.contains(needle) && seen.insert(bot.id).inserted {
                matched.append(bot)
            }
        }
        return matched
    }

    static func applyBotMentions(
        to base: AttributedString,
        knownBots: [AgentSummary],
        isDark: Bool
    ) -> AttributedString {
        guard !knownBots.isEmpty else { return base }
        let plain = String(base.characters)
        guard plain.contains("@") else { return base }

        var result = base
        let sorted = knownBots.sorted { $0.name.count > $1.name.count }
        var occupiedRanges: [Range<String.Index>] = []

        // Match @everyone / @all first if present
        for alias in ["@everyone", "@all"] {
            var searchStart = plain.startIndex
            while searchStart < plain.endIndex,
                  let range = plain.range(of: alias, options: [.caseInsensitive], range: searchStart..<plain.endIndex) {
                let isOccupied = occupiedRanges.contains { $0.overlaps(range) }
                if !isOccupied,
                   let lower = AttributedString.Index(range.lowerBound, within: result),
                   let upper = AttributedString.Index(range.upperBound, within: result),
                   lower < upper {
                    occupiedRanges.append(range)
                    result[lower..<upper].font = .system(size: 12.5, weight: .semibold)
                    result[lower..<upper].foregroundColor = isDark ? Color(rokHex: "#93C5FD") : Color(rokHex: "#006CEB")
                    result[lower..<upper].backgroundColor = (isDark ? Color(rokHex: "#2A92FE") : Color(rokHex: "#1084FE")).opacity(0.16)
                    if let firstId = sorted.first?.id,
                       let encoded = firstId.addingPercentEncoding(withAllowedCharacters: .urlHostAllowed),
                       let url = URL(string: "\(scheme)://\(encoded)") {
                        result[lower..<upper].link = url
                    }
                }
                searchStart = range.upperBound
            }
        }

        for bot in sorted where !bot.name.isEmpty {
            let token = "@\(bot.name)"
            var searchStart = plain.startIndex
            while searchStart < plain.endIndex,
                  let range = plain.range(of: token, options: [.caseInsensitive], range: searchStart..<plain.endIndex) {
                let isOccupied = occupiedRanges.contains { $0.overlaps(range) }
                if !isOccupied,
                   let lower = AttributedString.Index(range.lowerBound, within: result),
                   let upper = AttributedString.Index(range.upperBound, within: result),
                   lower < upper {
                    occupiedRanges.append(range)
                    let hue = BotHueTokens.forAgent(bot, isDark: isDark)
                    result[lower..<upper].font = .system(size: 12.5, weight: .semibold)
                    result[lower..<upper].foregroundColor = hue.strong
                    result[lower..<upper].backgroundColor = hue.pale
                    if let encoded = bot.id.addingPercentEncoding(withAllowedCharacters: .urlHostAllowed),
                       let url = URL(string: "\(scheme)://\(encoded)") {
                        result[lower..<upper].link = url
                    }
                }
                searchStart = range.upperBound
            }
        }

        return result
    }
}

/// Cleanroom Markdown renderer powered by `MarkdownBlockParser`:
/// - `17/24` body prose, `20/25 semibold` H1-H3, `17/24 semibold` H4, `15/24 semibold` H5-H6
/// - Minimal soft-wrapping `CodeBlock` (`quaternaryFill`, `r = 8`, no header bar, no border, top-right `34×34` copy icon)
/// - Clean `Blockquote` (`3pt` bar, no box)
/// - Standalone `TableCard` (`strokeSoft` rules, no zebra striping, `tabular-nums`, `26×4` bottom track)
/// - Clickable `12pt` inline `[Bot]` mention chips + inline find highlights
struct MarkdownRenderer: View {
    let text: String
    var textColor: Color
    var accentColor: Color
    var surfaceColor: Color
    var borderColor: Color
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0
    var excludeTables: Bool = false
    var knownBots: [AgentSummary] = []
    var onTapBotMention: ((AgentSummary) -> Void)? = nil

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let allBlocks = MarkdownBlockParser.parse(text)
        let blocks = excludeTables ? allBlocks.filter {
            if case .table = $0 { return false }
            return true
        } : allBlocks
        let mentionedBots = InlineBotMentionHelper.resolveMentionedBots(in: text, knownBots: knownBots)

        VStack(alignment: .leading, spacing: 10) {
            ForEach(blocks) { block in
                switch block {
                case .heading(_, let level, let content):
                    inlineText(content, palette: p, fontSize: headingSize(level))
                        .font(.system(size: headingSize(level), weight: .semibold))
                        .foregroundStyle(textColor)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, level <= 3 ? 4 : 2)

                case .paragraph(_, let content):
                    inlineText(content, palette: p, fontSize: 17)
                        .font(.system(size: 17))
                        .lineSpacing(4)
                        .foregroundStyle(textColor)
                        .tint(accentColor)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)

                case .bulletList(_, let items):
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                            HStack(alignment: .top, spacing: 8) {
                                Text("•")
                                    .font(.system(size: 17, weight: .bold))
                                    .foregroundStyle(accentColor)
                                inlineText(item, palette: p, fontSize: 17)
                                    .font(.system(size: 17))
                                    .lineSpacing(4)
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
                                    .font(.system(size: 15, weight: .semibold, design: .monospaced))
                                    .monospacedDigit()
                                    .foregroundStyle(accentColor)
                                    .frame(minWidth: 20, alignment: .trailing)
                                    .padding(.top, 1)
                                inlineText(item.content, palette: p, fontSize: 17)
                                    .font(.system(size: 17))
                                    .lineSpacing(4)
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
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundStyle(item.isChecked ? accentColor : p.textMuted)
                                    .padding(.top, 3)
                                inlineText(item.content, palette: p, fontSize: 17)
                                    .font(.system(size: 17))
                                    .lineSpacing(4)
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
                    // Clean blockquote: 3pt textTertiary bar, NO box
                    HStack(alignment: .top, spacing: 10) {
                        RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                            .fill(p.textMuted.opacity(0.72))
                            .frame(width: 3)
                        inlineText(content, palette: p, fontSize: 16)
                            .font(.system(size: 16))
                            .lineSpacing(3.5)
                            .foregroundStyle(textColor.opacity(0.84))
                            .tint(accentColor)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.vertical, 2)
                    .frame(maxWidth: .infinity, alignment: .leading)

                case .thematicBreak:
                    Rectangle()
                        .fill(borderColor)
                        .frame(height: 0.7)
                        .padding(.vertical, 4)

                case .code(_, let lang, let code, let isUnclosed):
                    MinimalCodeBlockCard(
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
                    StandaloneMarkdownTableCard(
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

            if !mentionedBots.isEmpty, let onTapBotMention {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(mentionedBots) { bot in
                            InlineBotChipButton(bot: bot, onTap: { onTapBotMention(bot) })
                        }
                    }
                }
                .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
        .environment(\.openURL, OpenURLAction { url in
            if url.scheme == InlineBotMentionHelper.scheme,
               let host = url.host?.removingPercentEncoding,
               let bot = knownBots.first(where: { $0.id == host }),
               let onTapBotMention {
                RokBotHaptics.lightClick()
                onTapBotMention(bot)
                return .handled
            }
            return .systemAction
        })
    }

    private func headingSize(_ level: Int) -> CGFloat {
        switch level {
        case 1, 2, 3: return 20
        case 4: return 17
        default: return 15
        }
    }

    private func inlineText(_ markdown: String, palette p: RokBotPalette, fontSize: CGFloat) -> Text {
        var attr: AttributedString
        if let parsed = try? AttributedString(
            markdown: markdown,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            attr = parsed
        } else {
            attr = AttributedString(markdown)
        }
        // Plain 0.93x inline code (no blue pill)
        for run in attr.runs {
            if run.inlinePresentationIntent?.contains(.code) == true {
                attr[run.range].font = .system(size: fontSize * 0.93, design: .monospaced)
                attr[run.range].foregroundColor = p.textPrimary
            }
        }
        if !knownBots.isEmpty {
            attr = InlineBotMentionHelper.applyBotMentions(to: attr, knownBots: knownBots, isDark: p.isDark)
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

struct InlineBotChipButton: View {
    let bot: AgentSummary
    let onTap: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let hue = BotHueTokens.forAgent(bot, isDark: scheme == .dark)
        Button {
            RokBotHaptics.lightClick()
            onTap()
        } label: {
            HStack(spacing: 4) {
                RokBotLivingAvatar(
                    style: bot.explicitAvatarStyle ?? .orb,
                    seed: bot.id,
                    name: bot.name,
                    shape: bot.avatarShape ?? "blob",
                    accentHex: bot.avatarColor,
                    size: 12,
                    isActive: false
                )
                Text(bot.name)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(hue.strong)
                    .lineLimit(1)
            }
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(hue.pale)
            .clipShape(Capsule())
        }
        .buttonStyle(.plain)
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

// MARK: - Standalone GFM Table Card (Hairline Rules, Zero Zebra Striping, 26x4 Bottom Track)

struct StandaloneMarkdownTableCard: View {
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
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                    // Header Row
                    GridRow {
                        ForEach(Array(headers.enumerated()), id: \.offset) { idx, cell in
                            inlineCell(cell)
                                .font(.system(size: 13, weight: .semibold))
                                .monospacedDigit()
                                .foregroundStyle(palette.textPrimary)
                                .fixedSize(horizontal: cell.count <= 28, vertical: true)
                                .frame(maxWidth: cell.count > 28 ? 240 : nil, alignment: textAlign(for: idx))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 9)
                                .gridColumnAlignment(gridAlign(for: idx))
                        }
                    }
                    .background(palette.tableHeaderBg)

                    // Body Rows (NO zebra striping; crisp hairline border rules)
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                        Rectangle()
                            .fill(palette.border)
                            .frame(height: 0.7)
                            .gridCellUnsizedAxes(.horizontal)

                        GridRow {
                            ForEach(Array(row.enumerated()), id: \.offset) { cIdx, cell in
                                inlineCell(cell)
                                    .font(.system(size: 13))
                                    .monospacedDigit()
                                    .foregroundStyle(textColor)
                                    .tint(accentColor)
                                    .lineLimit(5)
                                    .fixedSize(horizontal: cell.count <= 28, vertical: true)
                                    .frame(maxWidth: cell.count > 28 ? 240 : nil, alignment: textAlign(for: cIdx))
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                            }
                        }
                        .background(palette.bgCard)
                    }
                }
                .padding(.trailing, 4)
            }

            // 26 x 4pt bottom scroll track cue
            HStack {
                Spacer()
                Capsule()
                    .fill(palette.textMuted.opacity(0.28))
                    .frame(width: 26, height: 4)
                Spacer()
            }
            .padding(.vertical, 5)
            .background(palette.bgCard)
        }
        .background(palette.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(palette.border, lineWidth: 0.7)
        )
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

// MARK: - Minimal Soft-Wrapping Code Block (`quaternaryFill`, r=8, No Header, No Border, 34x34 Copy Icon)

private struct MinimalCodeBlockCard: View {
    let lang: String
    let code: String
    let isStreaming: Bool
    let palette: RokBotPalette
    var findQuery: String = ""
    var isActiveFindEntry: Bool = false
    var activeFindOccurrence: Int = 0

    @State private var copied = false

    var body: some View {
        ZStack(alignment: .topTrailing) {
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
                .font(.system(size: 14, design: .monospaced))
                .lineSpacing(3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 8)
                .padding(.leading, 12)
                .padding(.trailing, 42)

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
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(copied ? palette.success : palette.textSecondary)
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: 34, height: 34)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(copied ? L10n.t("已复制", "Copied") : L10n.t("复制代码", "Copy code"))
        }
        .background(palette.bgCodeBlock)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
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
        result.foregroundColor = p.textSecondary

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
