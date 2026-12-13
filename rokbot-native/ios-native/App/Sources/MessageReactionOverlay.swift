import RokBotCore
import SwiftUI
import UIKit

// MARK: - Persisted reaction pills (under bubbles)

/// Compact interactive `👍 1` pills. Tapping toggles the current user's reaction.
struct ReactionPillsRow: View {
    let summaries: [ReactionSummary]
    let myReactorId: String
    let alignTrailing: Bool
    let onToggle: (String) -> Void

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        HStack(spacing: 6) {
            if alignTrailing { Spacer(minLength: 0) }
            ForEach(summaries) { item in
                let mine = item.includes(myReactorId)
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    onToggle(item.emoji)
                } label: {
                    HStack(spacing: 4) {
                        Text(item.emoji).font(.system(size: 13))
                        Text("\(item.count)")
                            .font(.system(size: 12, weight: .semibold).monospacedDigit())
                            .foregroundStyle(mine ? p.blueAccent : p.textSecondary)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(
                        Capsule(style: .continuous)
                            .fill(mine ? p.blueAccent.opacity(0.14) : p.bgSurface2)
                    )
                    .overlay(
                        Capsule(style: .continuous)
                            .stroke(mine ? p.blueAccent.opacity(0.55) : p.border, lineWidth: 1)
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

// MARK: - Long-press floating overlay

struct MessageOverlayActions {
    var canCopy: Bool
    var canQuote: Bool
    var canReadAloud: Bool
    var canSelect: Bool
    var canDelete: Bool
    var canRetryDiscard: Bool
    var canReact: Bool

    let onReact: (String) -> Void
    let onCopy: () -> Void
    let onQuote: () -> Void
    let onReadAloud: () -> Void
    let onSelect: () -> Void
    let onDelete: () -> Void
    let onRetry: () -> Void
    let onDiscard: () -> Void
}

/// Dimmed glass scrim + lifted bubble + 7-emoji reaction bar + frosted action card.
struct MessageActionOverlay: View {
    let entry: TranscriptEntry
    let myReactorId: String
    let actions: MessageOverlayActions
    let onDismiss: () -> Void

    @Environment(\.colorScheme) private var scheme
    @State private var appeared = false
    @State private var showMore = false

    private var isUser: Bool { entry.role == "user" || entry.kind == "user-attachment" }
    private var text: String { entry.content ?? "" }

    private struct ActionRow: Identifiable {
        let id: String
        let icon: String
        let title: String
        var destructive = false
        let run: () -> Void
    }

    private var rows: [ActionRow] {
        var out: [ActionRow] = []
        if actions.canCopy {
            out.append(.init(id: "copy", icon: "doc.on.doc", title: L10n.t("复制", "Copy"), run: actions.onCopy))
        }
        if actions.canQuote {
            out.append(.init(id: "quote", icon: "arrowshape.turn.up.left", title: L10n.t("引用回复", "Quote reply"), run: actions.onQuote))
        }
        if actions.canReadAloud {
            out.append(.init(id: "tts", icon: "speaker.wave.2", title: L10n.t("朗读", "Read aloud"), run: actions.onReadAloud))
        }
        if actions.canSelect {
            out.append(.init(id: "select", icon: "checkmark.circle", title: L10n.t("多选", "Select"), run: actions.onSelect))
        }
        if actions.canRetryDiscard {
            out.append(.init(id: "retry", icon: "arrow.clockwise", title: L10n.t("重试", "Retry"), run: actions.onRetry))
            out.append(.init(id: "discard", icon: "trash", title: L10n.t("丢弃", "Discard"), destructive: true, run: actions.onDiscard))
        } else if actions.canDelete {
            out.append(.init(id: "delete", icon: "trash", title: L10n.t("删除", "Delete"), destructive: true, run: actions.onDelete))
        }
        return out
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)
                .overlay(Color.black.opacity(scheme == .dark ? 0.42 : 0.22))
                .ignoresSafeArea()
                .opacity(appeared ? 1 : 0)
                .contentShape(Rectangle())
                .onTapGesture { dismiss() }
                .accessibilityHidden(true)

            VStack(alignment: isUser ? .trailing : .leading, spacing: 12) {
                if actions.canReact {
                    reactionBar(palette: p)
                }
                liftedBubble(palette: p)
                if !rows.isEmpty {
                    actionCard(palette: p)
                }
            }
            .padding(.horizontal, 18)
            .frame(maxWidth: .infinity, alignment: isUser ? .trailing : .leading)
        }
        .onAppear {
            withAnimation(.spring(response: 0.42, dampingFraction: 0.78)) { appeared = true }
        }
        .sheet(isPresented: $showMore) {
            EmojiPickerSheet(
                emojis: TranscriptEntry.extendedReactions,
                active: Set(entry.reactions.filter { $0.value.contains(myReactorId) }.map(\.key))
            ) { emoji in
                showMore = false
                react(emoji)
            }
            .presentationDetents([.height(330)])
            .presentationCornerRadius(RokBotRadius.sheet)
        }
    }

    private func dismiss() {
        withAnimation(.easeOut(duration: 0.16)) { appeared = false }
        onDismiss()
    }

    private func react(_ emoji: String) {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        actions.onReact(emoji)
        dismiss()
    }

    // MARK: Reaction bar

    private func reactionBar(palette p: RokBotPalette) -> some View {
        let mine = Set(entry.reactions.filter { $0.value.contains(myReactorId) }.map(\.key))
        return HStack(spacing: 2) {
            ForEach(Array(TranscriptEntry.quickReactions.enumerated()), id: \.element) { idx, emoji in
                let active = mine.contains(emoji)
                Button { react(emoji) } label: {
                    Text(emoji)
                        .font(.system(size: 25))
                        .frame(width: 36, height: 38)
                        .background(
                            Circle().fill(active ? p.blueAccent.opacity(0.22) : Color.clear)
                        )
                        .overlay(
                            Circle().stroke(active ? p.blueAccent.opacity(0.7) : Color.clear, lineWidth: 1.5)
                        )
                }
                .buttonStyle(EmojiPopStyle())
                .scaleEffect(appeared ? 1 : 0.2)
                .opacity(appeared ? 1 : 0)
                .animation(
                    .spring(response: 0.38, dampingFraction: 0.56).delay(0.05 + Double(idx) * 0.035),
                    value: appeared
                )
                .accessibilityLabel(emoji)
                .accessibilityAddTraits(active ? [.isButton, .isSelected] : .isButton)
            }
            Button {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                showMore = true
            } label: {
                Image(systemName: "plus")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(p.textSecondary)
                    .frame(width: 30, height: 30)
                    .background(Circle().fill(p.bgSurface2.opacity(0.9)))
            }
            .buttonStyle(EmojiPopStyle())
            .scaleEffect(appeared ? 1 : 0.2)
            .opacity(appeared ? 1 : 0)
            .animation(.spring(response: 0.38, dampingFraction: 0.56).delay(0.05 + 7 * 0.035), value: appeared)
            .accessibilityLabel(L10n.t("更多表情", "More emoji"))
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(.regularMaterial, in: Capsule(style: .continuous))
        .overlay(Capsule(style: .continuous).stroke(Color.white.opacity(scheme == .dark ? 0.12 : 0.55), lineWidth: 1))
        .shadow(color: Color.black.opacity(0.22), radius: 18, y: 8)
        .scaleEffect(appeared ? 1 : 0.7, anchor: isUser ? .bottomTrailing : .bottomLeading)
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
        ScrollView(showsIndicators: false) {
            Group {
                if isUser {
                    Text(preview)
                        .font(.system(size: 16))
                        .foregroundStyle(p.userBubbleText)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(p.userBubble)
                } else {
                    MarkdownRenderer(
                        text: preview,
                        textColor: p.assistantBubbleText,
                        accentColor: p.blueAccent,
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
        .frame(maxHeight: 280)
        .fixedSize(horizontal: false, vertical: true)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.bubble, style: .continuous))
        .shadow(color: Color.black.opacity(0.28), radius: 22, y: 10)
        .padding(.leading, isUser ? 40 : 0)
        .padding(.trailing, isUser ? 0 : 40)
        .scaleEffect(appeared ? 1.02 : 0.94)
        .opacity(appeared ? 1 : 0)
        .animation(.spring(response: 0.42, dampingFraction: 0.74), value: appeared)
    }

    // MARK: Action card

    private func actionCard(palette p: RokBotPalette) -> some View {
        let list = rows
        return VStack(spacing: 0) {
            ForEach(Array(list.enumerated()), id: \.element.id) { idx, row in
                Button {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                    row.run()
                    dismiss()
                } label: {
                    HStack(spacing: 12) {
                        Text(row.title)
                            .font(.system(size: 16))
                        Spacer(minLength: 12)
                        Image(systemName: row.icon)
                            .font(.system(size: 15, weight: .medium))
                    }
                    .foregroundStyle(row.destructive ? p.danger : p.textPrimary)
                    .padding(.horizontal, 16)
                    .frame(height: 46)
                    .contentShape(Rectangle())
                }
                .buttonStyle(ActionRowPressStyle(pressColor: p.pressOverlay))
                .opacity(appeared ? 1 : 0)
                .offset(y: appeared ? 0 : -8)
                .animation(
                    .spring(response: 0.36, dampingFraction: 0.78).delay(0.12 + Double(idx) * 0.04),
                    value: appeared
                )

                if idx < list.count - 1 {
                    Rectangle().fill(p.border.opacity(0.7)).frame(height: 0.7)
                }
            }
        }
        .frame(width: 230)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .stroke(Color.white.opacity(scheme == .dark ? 0.12 : 0.55), lineWidth: 1)
        )
        .shadow(color: Color.black.opacity(0.22), radius: 18, y: 8)
        .scaleEffect(appeared ? 1 : 0.85, anchor: isUser ? .topTrailing : .topLeading)
        .opacity(appeared ? 1 : 0)
    }
}

private struct EmojiPopStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 1.35 : 1.0)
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

// MARK: - 28-emoji picker (behind `+`)

struct EmojiPickerSheet: View {
    let emojis: [String]
    let active: Set<String>
    let onPick: (String) -> Void

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 14) {
            Capsule().fill(p.border).frame(width: 38, height: 4).padding(.top, 8)
            Text(L10n.t("选择表情", "Pick a reaction"))
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(p.textPrimary)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 7), spacing: 10) {
                ForEach(emojis, id: \.self) { emoji in
                    Button {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        onPick(emoji)
                    } label: {
                        Text(emoji)
                            .font(.system(size: 28))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .fill(active.contains(emoji) ? p.blueAccent.opacity(0.2) : p.bgSurface2)
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .stroke(active.contains(emoji) ? p.blueAccent.opacity(0.7) : Color.clear, lineWidth: 1.5)
                            )
                    }
                    .buttonStyle(EmojiPopStyle())
                    .accessibilityLabel(emoji)
                }
            }
            .padding(.horizontal, 16)
            Spacer(minLength: 0)
        }
        .background(p.bgPaper.ignoresSafeArea())
    }
}
