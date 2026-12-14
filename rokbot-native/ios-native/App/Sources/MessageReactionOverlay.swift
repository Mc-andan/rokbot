import RokBotCore
import SwiftUI
import UIKit

// MARK: - Persistent MRU Emoji Recents Store (`rokbot.emojiRecents`)

enum EmojiRecentsStore {
    private static let key = "rokbot.emojiRecents"
    private static let maxRecents = 14

    static func load() -> [String] {
        let raw = UserDefaults.standard.string(forKey: key) ?? ""
        guard !raw.isEmpty else { return [] }
        var seen = Set<String>()
        var out: [String] = []
        for token in raw.split(separator: "|") {
            let trimmed = token.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty && seen.insert(trimmed).inserted {
                out.append(trimmed)
                if out.count >= maxRecents { break }
            }
        }
        return out
    }

    @discardableResult
    static func record(_ emoji: String) -> [String] {
        let clean = emoji.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return load() }
        let updated = ([clean] + load().filter { $0 != clean }).prefix(maxRecents)
        let list = Array(updated)
        UserDefaults.standard.set(list.joined(separator: "|"), forKey: key)
        return list
    }
}

private struct EmojiCatalogItem: Identifiable {
    let emoji: String
    let keywords: String
    var id: String { emoji }
}

private let rokEmojiCatalog: [EmojiCatalogItem] = [
    .init(emoji: "👍", keywords: "thumbs up ok good yes 好 赞 棒"),
    .init(emoji: "👎", keywords: "thumbs down bad no 踩 差"),
    .init(emoji: "❤️", keywords: "heart love like 爱 喜欢 红心"),
    .init(emoji: "😂", keywords: "joy laugh funny lol 笑 哈哈 笑哭"),
    .init(emoji: "🎉", keywords: "party tada celebrate 庆祝 恭喜 撒花"),
    .init(emoji: "😮", keywords: "wow surprised shocked 惊讶 哇"),
    .init(emoji: "🔥", keywords: "fire hot lit 火 厉害 牛"),
    .init(emoji: "😢", keywords: "cry sad tear 哭 难过"),
    .init(emoji: "🙏", keywords: "pray thanks please 谢谢 拜托 感谢"),
    .init(emoji: "👏", keywords: "clap bravo applause 鼓掌 棒"),
    .init(emoji: "🤔", keywords: "think hmm question 思考 想想"),
    .init(emoji: "😍", keywords: "heart eyes love 喜欢 花痴"),
    .init(emoji: "😎", keywords: "cool sunglasses 酷 帅"),
    .init(emoji: "🥳", keywords: "party celebrate birthday 派对 庆祝"),
    .init(emoji: "💯", keywords: "100 perfect hundred 满分 完美"),
    .init(emoji: "✅", keywords: "check done ok yes 完成 对勾 确认"),
    .init(emoji: "❌", keywords: "cross no cancel wrong 错 取消"),
    .init(emoji: "👀", keywords: "eyes look watch 看 关注 盯"),
    .init(emoji: "🚀", keywords: "rocket launch ship fast 火箭 起飞 发布"),
    .init(emoji: "💡", keywords: "idea bulb light 灵感 想法 主意"),
    .init(emoji: "⭐", keywords: "star favorite 星星 收藏"),
    .init(emoji: "🤝", keywords: "handshake deal agree 合作 成交 握手"),
    .init(emoji: "😅", keywords: "sweat smile awkward 尴尬 汗"),
    .init(emoji: "🙌", keywords: "hands celebrate yay 举手 欢呼"),
    .init(emoji: "💪", keywords: "muscle strong power 加油 力量"),
    .init(emoji: "🤯", keywords: "mind blown shocked 震撼 惊呆"),
    .init(emoji: "😴", keywords: "sleep tired zzz 困 睡觉"),
    .init(emoji: "🫡", keywords: "salute sir yes 敬礼 收到"),
    .init(emoji: "😭", keywords: "sob cry loud 大哭"),
    .init(emoji: "😡", keywords: "angry mad 生气 怒"),
    .init(emoji: "🤩", keywords: "star struck excited 崇拜 期待"),
    .init(emoji: "🤗", keywords: "hug warm 拥抱 抱抱"),
    .init(emoji: "🥹", keywords: "tears happy touched 感动"),
    .init(emoji: "😏", keywords: "smirk sly 坏笑"),
    .init(emoji: "🙄", keywords: "eyeroll meh 白眼 无语"),
    .init(emoji: "😬", keywords: "grimace awkward 呲牙"),
    .init(emoji: "🤷", keywords: "shrug dunno 无奈 摊手"),
    .init(emoji: "🤦", keywords: "facepalm 捂脸"),
    .init(emoji: "👌", keywords: "ok fine 可以 没问题"),
    .init(emoji: "✌️", keywords: "peace victory 耶 胜利"),
    .init(emoji: "🤞", keywords: "fingers crossed luck 祈祷 好运"),
    .init(emoji: "🫰", keywords: "finger heart 比心"),
    .init(emoji: "🧠", keywords: "brain smart ai 大脑 聪明"),
    .init(emoji: "⚡", keywords: "bolt zap fast lightning 闪电 快"),
    .init(emoji: "✨", keywords: "sparkles magic ai 闪亮 魔法"),
    .init(emoji: "🎯", keywords: "target bullseye goal 目标 精准"),
    .init(emoji: "📌", keywords: "pin pushpin 置顶 固定"),
    .init(emoji: "📝", keywords: "memo note write 笔记 记录"),
    .init(emoji: "🐛", keywords: "bug insect debug 虫子 修复"),
    .init(emoji: "🔧", keywords: "wrench tool fix 工具 修复"),
    .init(emoji: "☕", keywords: "coffee break 咖啡 休息"),
    .init(emoji: "🍵", keywords: "tea drink 茶"),
    .init(emoji: "🍕", keywords: "pizza food 披萨"),
    .init(emoji: "🎂", keywords: "cake birthday 蛋糕"),
    .init(emoji: "🌟", keywords: "glowing star 闪星"),
    .init(emoji: "🌈", keywords: "rainbow 彩虹"),
    .init(emoji: "☀️", keywords: "sun sunny 太阳 晴天"),
    .init(emoji: "🌙", keywords: "moon night 月亮 晚安"),
    .init(emoji: "🎵", keywords: "music note 音乐"),
    .init(emoji: "🏆", keywords: "trophy win award 奖杯 冠军"),
    .init(emoji: "💎", keywords: "gem diamond 钻石 精品"),
    .init(emoji: "🛡️", keywords: "shield protect security 保护 安全"),
    .init(emoji: "🫶", keywords: "heart hands 比心 爱"),
]

/// The 6 quick reactions shown in the floating pill bar (1:1 `r7-android-chat-longpress.png`).
private let quickLiftReactions: [String] = ["👍", "👎", "❤️", "😂", "🎉", "😮"]

// MARK: - Persisted reaction pills (under bubbles)

/// Compact interactive `👍 1` pills. Tapping toggles the current user's reaction.
struct ReactionPillsRow: View {
    let summaries: [ReactionSummary]
    let myReactorId: String
    let alignTrailing: Bool
    let onToggle: (String) -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let activeColor = botTint.enabled ? botTint.strong : p.blueAccent
        let activeBg = botTint.enabled ? botTint.pale : p.blueAccent.opacity(0.14)

        HStack(spacing: 6) {
            if alignTrailing { Spacer(minLength: 0) }
            ForEach(summaries) { item in
                let mine = item.includes(myReactorId)
                Button {
                    RokBotHaptics.emojiPop()
                    onToggle(item.emoji)
                } label: {
                    HStack(spacing: 4) {
                        Text(item.emoji).font(.system(size: 13))
                        Text("\(item.count)")
                            .font(.system(size: 12, weight: .semibold).monospacedDigit())
                            .foregroundStyle(mine ? activeColor : p.textSecondary)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(
                        Capsule(style: .continuous)
                            .fill(mine ? activeBg : p.bgSurface2)
                    )
                    .overlay(
                        Capsule(style: .continuous)
                            .stroke(mine ? activeColor.opacity(0.55) : p.border, lineWidth: 1)
                    )
                    .contentShape(Capsule())
                }
                .buttonStyle(ReactionPillPressStyle())
                .accessibilityLabel("\(item.emoji) \(item.count)")
                .accessibilityAddTraits(mine ? [.isButton, .isSelected] : .isButton)
                .transition(.scale(scale: 0.6).combined(with: .opacity))
            }
            if !alignTrailing { Spacer(minLength: 0) }
        }
        .animation(.spring(response: 0.3, dampingFraction: 0.72), value: summaries)
    }
}

private struct ReactionPillPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.9 : 1.0)
            .animation(.spring(response: 0.22, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

// MARK: - Long-press floating overlay (`MessageLiftMenu`, mirrors `r7-android-chat-longpress.png` 1:1)

struct MessageOverlayActions {
    var canReply: Bool
    var canMarkUnread: Bool
    var canBranchThread: Bool
    var canCopy: Bool
    var canSelectText: Bool
    var canOpenFullScreen: Bool
    var canReadAloud: Bool
    var canEdit: Bool
    var canRegenerate: Bool
    var canResend: Bool
    var canCancelSend: Bool
    var canSelect: Bool
    var canDelete: Bool
    var canReact: Bool

    let onReact: (String) -> Void
    let onReply: () -> Void
    let onMarkUnread: () -> Void
    let onBranchThread: () -> Void
    let onCopy: () -> Void
    let onSelectText: () -> Void
    let onOpenFullScreen: () -> Void
    let onReadAloud: () -> Void
    let onEdit: () -> Void
    let onRegenerate: () -> Void
    let onResend: () -> Void
    let onCancelSend: () -> Void
    let onSelect: () -> Void
    let onDelete: () -> Void
}

private struct OverlayTargetFramesKey: PreferenceKey {
    static let defaultValue: [String: CGRect] = [:]
    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

/// Dimmed glass scrim + lifted bubble + 6-emoji reaction bar with searchable picker + grouped 3-part action card.
struct MessageActionOverlay: View {
    let entry: TranscriptEntry
    let myReactorId: String
    let actions: MessageOverlayActions
    var holdDragLocation: CGPoint? = nil
    var holdEndedNonce: Int = 0
    let onDismiss: () -> Void

    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint
    @State private var appeared = false
    @State private var showMore = false
    @State private var recents: [String] = EmojiRecentsStore.load()
    @State private var targetFrames: [String: CGRect] = [:]
    @State private var hoveredEmoji: String? = nil
    @State private var hoveredActionId: String? = nil
    @State private var internalDragLocation: CGPoint? = nil

    private var isUser: Bool { entry.role == "user" || entry.kind == "user-attachment" }
    private var text: String { entry.content ?? "" }

    private struct ActionRow: Identifiable {
        let id: String
        let icon: String
        let title: String
        var destructive = false
        let group: Int
        let run: () -> Void
    }

    private var groupedRows: [[ActionRow]] {
        var all: [ActionRow] = []

        // Group 0: Reply / Mark as unread / Branch thread
        if actions.canReply {
            all.append(.init(id: "reply", icon: "arrowshape.turn.up.left", title: L10n.t("引用回复", "Reply"), group: 0, run: actions.onReply))
        }
        if actions.canMarkUnread {
            all.append(.init(id: "mark_unread", icon: "bubble.left.and.exclamationmark.bubble.right", title: L10n.t("标为未读", "Mark as unread"), group: 0, run: actions.onMarkUnread))
        }
        if actions.canBranchThread {
            all.append(.init(id: "branch", icon: "arrow.triangle.branch", title: L10n.t("从此处分支对话", "Branch thread"), group: 0, run: actions.onBranchThread))
        }

        // Group 1: Copy / Select text / Open full screen / Read aloud
        if actions.canCopy {
            all.append(.init(id: "copy", icon: "doc.on.doc", title: L10n.t("复制", "Copy"), group: 1, run: actions.onCopy))
        }
        if actions.canSelectText {
            all.append(.init(id: "select_text", icon: "textformat", title: L10n.t("选择文本", "Select text"), group: 1, run: actions.onSelectText))
        }
        if actions.canOpenFullScreen {
            all.append(.init(id: "fullscreen", icon: "arrow.up.left.and.arrow.down.right", title: L10n.t("全屏阅读", "Open full screen"), group: 1, run: actions.onOpenFullScreen))
        }
        if actions.canReadAloud {
            all.append(.init(id: "tts", icon: "speaker.wave.2", title: L10n.t("朗读", "Read aloud"), group: 1, run: actions.onReadAloud))
        }

        // Group 2: Edit / Regenerate / Resend / Cancel send / Multi-select
        if actions.canEdit {
            all.append(.init(id: "edit", icon: "pencil", title: L10n.t("编辑消息", "Edit message"), group: 2, run: actions.onEdit))
        }
        if actions.canRegenerate {
            all.append(.init(id: "regenerate", icon: "arrow.clockwise", title: L10n.t("重新生成", "Regenerate"), group: 2, run: actions.onRegenerate))
        }
        if actions.canResend {
            all.append(.init(id: "resend", icon: "arrow.clockwise", title: L10n.t("重新发送", "Resend"), group: 2, run: actions.onResend))
        }
        if actions.canCancelSend {
            all.append(.init(id: "cancel_send", icon: "xmark.circle", title: L10n.t("取消发送", "Cancel send"), group: 2, run: actions.onCancelSend))
        }
        if actions.canSelect {
            all.append(.init(id: "select", icon: "checklist", title: L10n.t("多选", "Select"), group: 2, run: actions.onSelect))
        }

        // Group 3: Destructive single Delete
        if actions.canDelete {
            all.append(.init(id: "delete", icon: "trash", title: L10n.t("删除", "Delete"), destructive: true, group: 3, run: actions.onDelete))
        }

        let groups = Dictionary(grouping: all, by: \.group)
        return groups.keys.sorted().compactMap { key in
            let list = groups[key] ?? []
            return list.isEmpty ? nil : list
        }
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)
                .overlay(
                    (scheme == .dark ? Color.black.opacity(0.45) : Color(rokHex: "#F3F4F6").opacity(0.62))
                )
                .ignoresSafeArea()
                .opacity(appeared ? 1 : 0)
                .contentShape(Rectangle())
                .onTapGesture { dismiss() }
                .accessibilityHidden(true)

            ScrollView(showsIndicators: false) {
                VStack(alignment: isUser ? .trailing : .leading, spacing: 12) {
                    Spacer(minLength: 48)
                    if actions.canReact {
                        reactionBar(palette: p)
                    }
                    liftedBubble(palette: p)
                    if !groupedRows.isEmpty {
                        actionCard(palette: p)
                    }
                    Spacer(minLength: 32)
                }
                .padding(.horizontal, 18)
                .frame(maxWidth: .infinity, alignment: isUser ? .trailing : .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .onPreferenceChange(OverlayTargetFramesKey.self) { frames in
            targetFrames = frames
        }
        .simultaneousGesture(
            DragGesture(minimumDistance: 6, coordinateSpace: .global)
                .onChanged { val in
                    internalDragLocation = val.location
                    updateHoverTarget(at: val.location)
                }
                .onEnded { _ in
                    internalDragLocation = nil
                    commitHoveredTargetIfAny()
                }
        )
        .onChange(of: holdDragLocation) { _, point in
            if let point {
                updateHoverTarget(at: point)
            } else if internalDragLocation == nil {
                hoveredEmoji = nil
                hoveredActionId = nil
            }
        }
        .onChange(of: holdEndedNonce) { _, _ in
            commitHoveredTargetIfAny()
        }
        .onAppear {
            withAnimation(RokBotMotion.sheet) { appeared = true }
        }
        .sheet(isPresented: $showMore) {
            EmojiPickerSheet(
                active: Set(entry.reactions.filter { $0.value.contains(myReactorId) }.map(\.key)),
                recents: recents
            ) { emoji in
                showMore = false
                react(emoji)
            }
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
    }

    private func dismiss() {
        withAnimation(.easeOut(duration: 0.16)) { appeared = false }
        onDismiss()
    }

    private func react(_ emoji: String) {
        RokBotHaptics.emojiPop()
        recents = EmojiRecentsStore.record(emoji)
        actions.onReact(emoji)
        dismiss()
    }

    private func updateHoverTarget(at globalPoint: CGPoint) {
        var matchedEmoji: String? = nil
        for emoji in quickLiftReactions {
            if let rect = targetFrames["emoji:\(emoji)"], rect.insetBy(dx: -4, dy: -10).contains(globalPoint) {
                matchedEmoji = emoji
                break
            }
        }
        var matchedAction: String? = nil
        if matchedEmoji == nil {
            for section in groupedRows {
                for row in section {
                    if let rect = targetFrames["action:\(row.id)"], rect.contains(globalPoint) {
                        matchedAction = row.id
                        break
                    }
                }
                if matchedAction != nil { break }
            }
        }
        if matchedEmoji != hoveredEmoji || matchedAction != hoveredActionId {
            if matchedEmoji != nil || matchedAction != nil {
                RokBotHaptics.tick()
            }
            withAnimation(.spring(response: 0.22, dampingFraction: 0.72)) {
                hoveredEmoji = matchedEmoji
                hoveredActionId = matchedAction
            }
        }
    }

    private func commitHoveredTargetIfAny() {
        if let emoji = hoveredEmoji {
            hoveredEmoji = nil
            hoveredActionId = nil
            react(emoji)
            return
        }
        if let actionId = hoveredActionId {
            let flat = groupedRows.flatMap { $0 }
            if let row = flat.first(where: { $0.id == actionId }) {
                hoveredEmoji = nil
                hoveredActionId = nil
                RokBotHaptics.menuSelect()
                row.run()
                dismiss()
                return
            }
        }
        hoveredEmoji = nil
        hoveredActionId = nil
    }

    // MARK: Reaction bar (6 quick reactions + `+` searchable picker)

    private func reactionBar(palette p: RokBotPalette) -> some View {
        let mine = Set(entry.reactions.filter { $0.value.contains(myReactorId) }.map(\.key))
        let activeBg = botTint.enabled ? botTint.pale : p.blueAccent.opacity(0.18)
        let activeStroke = botTint.enabled ? botTint.strong.opacity(0.7) : p.blueAccent.opacity(0.7)

        return HStack(spacing: 4) {
            ForEach(Array(quickLiftReactions.enumerated()), id: \.element) { idx, emoji in
                let active = mine.contains(emoji)
                let isHovered = hoveredEmoji == emoji
                let anyEmojiHovered = hoveredEmoji != nil
                Button { react(emoji) } label: {
                    Text(emoji)
                        .font(.system(size: 24))
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(active ? activeBg : Color.clear))
                        .overlay(Circle().stroke(active ? activeStroke : Color.clear, lineWidth: 1.5))
                }
                .buttonStyle(EmojiPopStyle())
                .scaleEffect(appeared ? (isHovered ? 1.5 : 1.0) : 0.25)
                .opacity(appeared ? (anyEmojiHovered && !isHovered ? 0.7 : 1.0) : 0)
                .animation(
                    .spring(response: 0.34, dampingFraction: 0.62).delay(0.03 + Double(idx) * 0.024),
                    value: appeared
                )
                .background(
                    GeometryReader { geo in
                        Color.clear.preference(
                            key: OverlayTargetFramesKey.self,
                            value: ["emoji:\(emoji)": geo.frame(in: .global)]
                        )
                    }
                )
                .accessibilityLabel(emoji)
                .accessibilityAddTraits(active ? [.isButton, .isSelected] : .isButton)
            }

            Button {
                RokBotHaptics.menuSelect()
                showMore = true
            } label: {
                Image(systemName: "face.smiling")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                    .overlay(alignment: .topTrailing) {
                        Image(systemName: "plus")
                            .font(.system(size: 8, weight: .black))
                            .foregroundStyle(p.textSecondary)
                            .offset(x: 4, y: -3)
                    }
                    .frame(width: 34, height: 34)
                    .background(Circle().fill(p.bgSurface2.opacity(0.95)))
            }
            .buttonStyle(EmojiPopStyle())
            .scaleEffect(appeared ? 1 : 0.25)
            .opacity(appeared ? 1 : 0)
            .animation(.spring(response: 0.34, dampingFraction: 0.62).delay(0.03 + 6 * 0.024), value: appeared)
            .accessibilityLabel(L10n.t("更多表情", "More reactions"))
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(.ultraThinMaterial, in: Capsule(style: .continuous))
        .overlay(Capsule(style: .continuous).stroke(p.glassStroke, lineWidth: 0.75))
        .shadow(color: Color.black.opacity(scheme == .dark ? 0.12 : 0.08), radius: 16, y: 6)
        .scaleEffect(appeared ? 1 : 0.72, anchor: isUser ? .bottomTrailing : .bottomLeading)
        .opacity(appeared ? 1 : 0)
    }

    // MARK: Lifted bubble

    @ViewBuilder
    private func liftedBubble(palette p: RokBotPalette) -> some View {
        let preview: String = {
            if !text.isEmpty { return text }
            if let att = entry.attachments.first { return "📎 \(att.name)" }
            return L10n.t("[消息]", "[Message]")
        }()
        let isAttachmentOnly = text.isEmpty && !entry.attachments.isEmpty
        let userBg = botTint.enabled ? botTint.strong : p.userBubble
        let userInk = botTint.enabled ? botTint.onSolid : p.userBubbleText

        ScrollView(showsIndicators: false) {
            Group {
                if isUser && !isAttachmentOnly {
                    Text(preview)
                        .font(.system(size: 16))
                        .foregroundStyle(userInk)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(userBg)
                } else if isAttachmentOnly {
                    Text(preview)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(p.textPrimary)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(p.bgCard)
                        .overlay(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous).stroke(p.border, lineWidth: 1))
                } else {
                    MarkdownRenderer(
                        text: preview,
                        textColor: p.assistantBubbleText,
                        accentColor: botTint.enabled ? botTint.strong : p.blueAccent,
                        surfaceColor: p.bgSurface2,
                        borderColor: p.border
                    )
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(p.assistantBubble)
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: 240)
        .fixedSize(horizontal: false, vertical: true)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous))
        .shadow(color: Color.black.opacity(scheme == .dark ? 0.12 : 0.08), radius: 18, y: 8)
        .padding(.leading, isUser ? 40 : 0)
        .padding(.trailing, isUser ? 0 : 40)
        .scaleEffect(appeared ? 1.10 : 0.94)
        .opacity(appeared ? 1 : 0)
        .animation(.spring(response: 0.36, dampingFraction: 0.78), value: appeared)
    }

    // MARK: Grouped Action Card (leading icon + label, hairline dividers between logical groups)

    private func actionCard(palette p: RokBotPalette) -> some View {
        let sections = groupedRows
        return VStack(spacing: 0) {
            ForEach(Array(sections.enumerated()), id: \.offset) { secIdx, section in
                if secIdx > 0 {
                    Rectangle()
                        .fill(p.border.opacity(0.75))
                        .frame(height: 0.7)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 4)
                }
                ForEach(section) { row in
                    let isHovered = hoveredActionId == row.id
                    Button {
                        RokBotHaptics.menuSelect()
                        row.run()
                        dismiss()
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: row.icon)
                                .font(.system(size: 16, weight: .medium))
                                .frame(width: 22, alignment: .center)
                            Text(row.title)
                                .font(.system(size: 15.5, weight: .medium))
                            Spacer(minLength: 8)
                        }
                        .foregroundStyle(row.destructive ? p.danger : p.textPrimary)
                        .padding(.horizontal, 16)
                        .frame(height: 44)
                        .background(isHovered ? p.pressOverlay : Color.clear)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(ActionRowPressStyle(pressColor: p.pressOverlay))
                    .background(
                        GeometryReader { geo in
                            Color.clear.preference(
                                key: OverlayTargetFramesKey.self,
                                value: ["action:\(row.id)": geo.frame(in: .global)]
                            )
                        }
                    )
                }
            }
        }
        .padding(.vertical, 6)
        .frame(width: 244)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 32, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: 32, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 32, style: .continuous)
                .stroke(p.glassStroke, lineWidth: 0.75)
        )
        .shadow(color: Color.black.opacity(scheme == .dark ? 0.12 : 0.08), radius: 18, y: 8)
        .scaleEffect(appeared ? 1 : 0.88, anchor: isUser ? .topTrailing : .topLeading)
        .opacity(appeared ? 1 : 0)
    }
}

private struct EmojiPopStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 1.32 : 1.0)
            .animation(.spring(response: 0.22, dampingFraction: 0.55), value: configuration.isPressed)
    }
}

private struct ActionRowPressStyle: ButtonStyle {
    let pressColor: Color
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? pressColor : Color.clear)
    }
}

// MARK: - Searchable Emoji Picker Sheet with Persisted Recents

struct EmojiPickerSheet: View {
    let active: Set<String>
    let recents: [String]
    let onPick: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @Environment(\.botTint) private var botTint
    @State private var searchQuery: String = ""

    private var filteredCatalog: [EmojiCatalogItem] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return rokEmojiCatalog }
        return rokEmojiCatalog.filter {
            $0.emoji.contains(q) || $0.keywords.localizedCaseInsensitiveContains(q)
        }
    }

    private var customTypedEmoji: String? {
        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.count <= 4 else { return nil }
        let hasEmojiScalar = trimmed.unicodeScalars.contains {
            $0.properties.isEmojiPresentation || $0.value > 0x2000
        }
        return hasEmojiScalar ? trimmed : nil
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let activeBg = botTint.enabled ? botTint.pale : p.blueAccent.opacity(0.18)
        let activeStroke = botTint.enabled ? botTint.strong.opacity(0.7) : p.blueAccent.opacity(0.7)

        VStack(spacing: 10) {
            Capsule().fill(p.border).frame(width: 38, height: 4).padding(.top, 8)

            HStack {
                Text(L10n.t("选择表情回应", "Pick a reaction"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(p.textSecondary)
                        .frame(width: 28, height: 28)
                        .background(p.bgSurface2)
                        .clipShape(Circle())
                }
                .buttonStyle(RokBotTactileButtonStyle())
                .accessibilityLabel(L10n.t("关闭", "Close"))
            }
            .padding(.horizontal, 16)

            // Search / custom emoji pill
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 14))
                    .foregroundStyle(p.textMuted)
                TextField(L10n.t("搜索或输入任意表情…", "Search or type any emoji…"), text: $searchQuery)
                    .font(.system(size: 14))
                    .foregroundStyle(p.textPrimary)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if let custom = customTypedEmoji {
                    Button {
                        onPick(custom)
                    } label: {
                        Text(custom)
                            .font(.system(size: 16))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 3)
                            .background(p.accent)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(RokBotTactileButtonStyle())
                    .accessibilityLabel(L10n.t("使用表情 \(custom)", "Use emoji \(custom)"))
                } else if !searchQuery.isEmpty {
                    Button {
                        searchQuery = ""
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 15))
                            .foregroundStyle(p.textMuted)
                    }
                    .buttonStyle(RokBotTactileButtonStyle())
                    .accessibilityLabel(L10n.t("清空搜索", "Clear search"))
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 38)
            .background(p.bgCard)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
            .padding(.horizontal, 16)

            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !recents.isEmpty {
                        Text(L10n.t("最近使用", "Recent"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                            .padding(.horizontal, 18)

                        emojiGrid(items: recents, activeBg: activeBg, activeStroke: activeStroke)

                        Text(L10n.t("全部表情", "All emojis"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.textMuted)
                            .padding(.horizontal, 18)
                            .padding(.top, 4)
                    }

                    emojiGrid(items: filteredCatalog.map(\.emoji), activeBg: activeBg, activeStroke: activeStroke)
                }
                .padding(.bottom, 20)
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
    }

    private func emojiGrid(items: [String], activeBg: Color, activeStroke: Color) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 7), spacing: 8) {
            ForEach(items, id: \.self) { emoji in
                let isSelected = active.contains(emoji)
                Button {
                    RokBotHaptics.emojiPop()
                    onPick(emoji)
                } label: {
                    Text(emoji)
                        .font(.system(size: 26))
                        .frame(maxWidth: .infinity, minHeight: 42)
                        .background(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .fill(isSelected ? activeBg : Color.clear)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .stroke(isSelected ? activeStroke : Color.clear, lineWidth: 1.5)
                        )
                }
                .buttonStyle(EmojiPopStyle())
                .accessibilityLabel(emoji)
            }
        }
        .padding(.horizontal, 14)
    }
}

// MARK: - Select Substring Text Sheet

struct SelectMessageTextSheet: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            ScrollView {
                Text(text)
                    .font(.system(size: 16))
                    .lineSpacing(4)
                    .foregroundStyle(p.textPrimary)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(18)
            }
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(L10n.t("选择文本", "Select text"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("全部复制", "Copy all")) {
                        RokBotHaptics.lightClick()
                        UIPasteboard.general.string = text
                        dismiss()
                    }
                }
            }
        }
    }
}
