import RokBotCore
import SwiftUI

struct AvatarStyleView: View {
    @Bindable var session: AppSessionViewModel
    var targetAgentId: String? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var selectedStyle: BotAvatarStyle = .orb
    @State private var selectedShape: BotAvatarShapeKind = .blob
    @State private var selectedAccentHex: String? = nil
    @State private var isSaving: Bool = false

    private let stageBots: [(shape: BotAvatarShapeKind, hex: String)] = [
        (.blob, "#1084FE"),
        (.cloud, "#9159FE"),
        (.hex, "#FF6700"),
        (.heart, "#FF309B"),
    ]

    private let accentOptions: [(label: String, hex: String?)] = [
        (L10n.t("默认", "Auto"), nil),
        ("Blue", "#1084FE"),
        ("Violet", "#9159FE"),
        ("Cyan", "#06B6D4"),
        ("Orange", "#FF6700"),
        ("Magenta", "#FF309B"),
        ("Emerald", "#00C972"),
        ("Red", "#FF263C"),
    ]

    private var targetAgent: AgentSummary? {
        guard let targetAgentId else { return nil }
        return session.home.agent(for: targetAgentId)
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            // Top bar
            HStack {
                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                    dismiss()
                }
                Spacer()
                Text(targetAgent != nil
                     ? L10n.t("Bot 外观样式", "Bot Avatar Style")
                     : L10n.t("Bot 图标样式", "Bot Icon Style"))
                    .font(.system(size: RokBotType.headerTitleSize, weight: RokBotType.headerTitleWeight))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                Button {
                    Task { await saveSelection() }
                } label: {
                    Text(isSaving ? L10n.t("保存中", "Saving") : L10n.t("应用", "Apply"))
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 14)
                        .frame(height: 36)
                        .background(p.accent)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(isSaving)
            }
            .padding(.horizontal, RokBotPad.headerHorizontal)
            .padding(.vertical, RokBotPad.headerVertical)

            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    // 4-Bot Organic Preview Stage matching Android 1:1
                    RokBotCardGroup {
                        VStack(spacing: 16) {
                            HStack(spacing: 14) {
                                ForEach(Array(stageBots.enumerated()), id: \.offset) { idx, item in
                                    let useSelected = targetAgent != nil && idx == 0
                                    RokBotLivingAvatar(
                                        style: selectedStyle,
                                        seed: "\(selectedStyle.rawValue)-\(item.shape.rawValue)-\(idx)",
                                        name: targetAgent?.name ?? "RokBot",
                                        shape: useSelected ? selectedShape.rawValue : item.shape.rawValue,
                                        accentHex: useSelected ? (selectedAccentHex ?? item.hex) : item.hex,
                                        size: 62,
                                        isActive: true
                                    )
                                    .shadow(color: Color(rokHex: item.hex).opacity(scheme == .dark ? 0.28 : 0.18), radius: 8, y: 4)
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.top, 8)

                            VStack(spacing: 4) {
                                HStack(spacing: 6) {
                                    Text(L10n.isChinese ? selectedStyle.nameZh : selectedStyle.nameEn)
                                        .font(.system(size: 18, weight: .bold))
                                        .foregroundStyle(p.textPrimary)
                                    if selectedStyle.isDefault {
                                        Text(L10n.t("官方默认", "Official"))
                                            .font(.system(size: 11, weight: .bold))
                                            .foregroundStyle(p.accentText)
                                            .padding(.horizontal, 8)
                                            .padding(.vertical, 3)
                                            .background(p.accent)
                                            .clipShape(Capsule())
                                    }
                                }
                                Text(L10n.isChinese ? selectedStyle.subtitleZh : selectedStyle.subtitleEn)
                                    .font(.system(size: 13))
                                    .foregroundStyle(p.textSecondary)
                                    .multilineTextAlignment(.center)
                            }

                            // 6 Canonical Organic Shape Selector
                            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 6), spacing: 6) {
                                ForEach(BotAvatarShapeKind.allCases) { shapeKind in
                                    let active = selectedShape == shapeKind
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        withAnimation(.spring(response: 0.25, dampingFraction: 0.8)) {
                                            selectedShape = shapeKind
                                        }
                                    } label: {
                                        VStack(spacing: 5) {
                                            BotAvatarClipShape(kind: shapeKind)
                                                .fill(active ? p.accent : p.textMuted.opacity(scheme == .dark ? 0.35 : 0.22))
                                                .frame(width: 24, height: 24)
                                                .overlay(
                                                    BotAvatarClipShape(kind: shapeKind)
                                                        .stroke(active ? p.accent : p.textSecondary.opacity(0.65), lineWidth: 1.4)
                                                )
                                            Text(shapeKind.label)
                                                .font(.system(size: 10.5, weight: active ? .bold : .medium))
                                                .foregroundStyle(active ? p.textPrimary : p.textSecondary)
                                                .lineLimit(1)
                                        }
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 7)
                                        .background(active ? p.bgSurface2 : Color.clear)
                                        .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        .padding(16)
                    }

                    // Color accent dots
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("配色", "Bot hue"))
                            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                            .foregroundStyle(p.textSecondary)
                            .padding(.leading, 4)

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(accentOptions, id: \.label) { opt in
                                    let isSel = selectedAccentHex == opt.hex
                                    Button {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        selectedAccentHex = opt.hex
                                    } label: {
                                        HStack(spacing: 6) {
                                            Circle()
                                                .fill(opt.hex.map { Color(rokHex: $0) } ?? selectedStyle.accent)
                                                .frame(width: 14, height: 14)
                                                .overlay(Circle().stroke(Color.white.opacity(0.45), lineWidth: 1))
                                            Text(opt.label)
                                                .font(.system(size: 13, weight: isSel ? .bold : .medium))
                                                .foregroundStyle(isSel ? p.accentText : p.textPrimary)
                                        }
                                        .padding(.horizontal, 12)
                                        .frame(height: 34)
                                        .background(isSel ? p.accent : p.bgCard)
                                        .clipShape(Capsule())
                                        .overlay(Capsule().stroke(isSel ? Color.clear : p.border, lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    // 5 Canonical Living Styles (`orb` #1 at top!)
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("5 款灵动样式", "5 Living Styles"))
                            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                            .foregroundStyle(p.textSecondary)
                            .padding(.leading, 4)

                        RokBotCardGroup {
                            ForEach(Array(RokBotAvatarStyles.all.enumerated()), id: \.element.id) { idx, style in
                                if idx > 0 {
                                    RokBotDivider()
                                }
                                styleRow(style: style, palette: p)
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationBarBackButtonHidden(true)
        .onAppear {
            if let agent = targetAgent {
                selectedStyle = session.resolvedAvatarStyle(for: agent)
                selectedShape = BotAvatarShapeKind.from(agent.avatarShape)
                selectedAccentHex = agent.avatarColor
            } else {
                selectedStyle = session.globalAvatarStyle
            }
        }
    }

    private func styleRowPreview(_ style: BotAvatarStyle) -> (shape: String, hex: String) {
        switch style {
        case .orb: return ("blob", "#06B6D4")
        case .chassis: return ("heart", "#FF309B")
        case .antenna: return ("cloud", "#9159FE")
        case .visor: return ("hex", "#FF6700")
        case .pixel: return ("star", "#00C972")
        }
    }

    private func styleRow(style: BotAvatarStyle, palette p: RokBotPalette) -> some View {
        let isSelected = selectedStyle == style
        let preview = styleRowPreview(style)
        return Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            withAnimation(.spring(response: 0.25, dampingFraction: 0.8)) {
                selectedStyle = style
            }
        } label: {
            HStack(spacing: 14) {
                RokBotLivingAvatar(
                    style: style,
                    seed: targetAgent?.id ?? style.rawValue,
                    name: targetAgent?.name ?? "RokBot",
                    shape: targetAgent != nil ? selectedShape.rawValue : preview.shape,
                    accentHex: selectedAccentHex ?? preview.hex,
                    size: 50,
                    isActive: isSelected
                )

                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(L10n.isChinese ? style.nameZh : style.nameEn)
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        if style.isDefault {
                            Text(L10n.t("官方默认", "Default"))
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(Color(rokHex: "#06B6D4"))
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color(rokHex: "#06B6D4").opacity(0.14))
                                .clipShape(Capsule())
                        }
                    }
                    Text(L10n.isChinese ? style.subtitleZh : style.subtitleEn)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(2)
                }

                Spacer()

                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 20))
                    .foregroundStyle(isSelected ? p.accent : p.textMuted.opacity(0.5))
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(isSelected ? p.bgSurface2.opacity(0.5) : Color.clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func saveSelection() async {
        isSaving = true
        defer { isSaving = false }
        if let agentId = targetAgentId {
            try? await session.setAgentAvatarStyle(agentId: agentId, style: selectedStyle)
            if let res = try? await session.http.rpc("updateAgent", args: .object([
                "id": .string(agentId),
                "avatarStyle": .string(selectedStyle.rawValue),
                "avatarShape": .string(selectedShape.rawValue),
                "avatarColor": selectedAccentHex.map(JSONValue.string) ?? .null,
                "profile": .object([
                    "avatarStyle": .string(selectedStyle.rawValue),
                    "avatarShape": .string(selectedShape.rawValue),
                    "avatarColor": selectedAccentHex.map(JSONValue.string) ?? .null,
                ]),
            ])), let updated = AgentSummary(json: res["agent"] ?? res) {
                session.home.upsertAgent(updated)
            } else if var existing = session.home.agent(for: agentId) {
                existing.avatarStyle = selectedStyle
                existing.explicitAvatarStyle = selectedStyle
                existing.avatarShape = selectedShape.rawValue
                existing.avatarColor = selectedAccentHex
                session.home.upsertAgent(existing)
            }
            session.showToast(L10n.t("已更新 Bot 样式", "Bot style updated"))
        } else {
            session.setGlobalAvatarStyle(selectedStyle)
            session.showToast(L10n.t("已更新默认图标样式", "Default icon style updated"))
        }
        dismiss()
    }
}
