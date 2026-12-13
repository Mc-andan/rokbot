import AVFoundation
import Charts
import PhotosUI
import RokBotCore
import SwiftUI
import UIKit

// MARK: - Helpers (Language Variant, Friendly Sound Labels)

private let languageVariantDefaultsKey = "rokbot.languageVariant"
private let maxQuickPhraseLength = 120

private func effectiveLanguageKey(for language: AppLanguage) -> String {
    if language == .zh, UserDefaults.standard.string(forKey: languageVariantDefaultsKey) == "zh-TW" {
        return "zh-TW"
    }
    return language.rawValue
}

private func friendlyLanguageLabel(_ key: String) -> String {
    switch key {
    case "zh": return "简体中文"
    case "zh-TW": return "繁體中文"
    case "en": return "English"
    default: return L10n.t("跟随系统", "System")
    }
}

private func friendlySoundLabel(_ soundKey: String) -> String {
    let norm = soundKey.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: "_", with: "-")
    switch norm {
    case "ping-1-open-blip", "1-open-blip": return L10n.t("清脆提示音", "Open Blip")
    case "ping-2-tick", "2-tick": return L10n.t("轻柔滴答", "Soft Tick")
    case "ping-3-double-tick", "3-double-tick": return L10n.t("双音滴答", "Double Tick")
    case "ping-4-chime-a", "4-chime-a": return L10n.t("柔和铃音 A", "Chime A")
    case "ping-5-chime-b", "5-chime-b": return L10n.t("清亮铃音 B", "Chime B")
    default: return L10n.t("清脆提示音", "Open Blip")
    }
}

// MARK: - SettingsView

struct SettingsView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var vm: SettingsViewModel
    @State private var path: [SettingsPage] = []
    @State private var highlightedAnchor: String?

    // Account metadata fetched from /local/profile
    @State private var profileMeta: ProfileResponse? = nil

    // Local optimistic states for Host settings so failed mutations roll back cleanly with explicit error banner
    @State private var autoTimeZone: Bool = true
    @State private var autoReviewEnabled: Bool = false
    @State private var localToolPermission: String = "ask"
    @State private var notificationsEnabled: Bool = true
    @State private var notificationFrequency: String = "every-reply"
    @State private var notificationSound: String = "ping-1-open-blip"
    @State private var playNotificationSound: Bool = true

    @State private var savingTz = false
    @State private var savingAutoReview = false
    @State private var savingToolPerm = false
    @State private var savingNotif = false
    @State private var savingFreq = false
    @State private var mutationError: String? = nil

    @State private var showSignOutConfirm = false
    @State private var showPairingSheet = false
    @State private var showAccountSwitcher = false

    init(session: AppSessionViewModel) {
        self.session = session
        _vm = State(initialValue: SettingsViewModel(session: session))
    }

    enum SettingsPage: String, Hashable {
        case account, usage, plugins, connectors, webhooks, avatarStyle, computers, timezone, migrate, models, suggestions, proactive, taskProgress, notifications, appearance, language, haptics, context, library, connection, updates, about
    }

    private var accountDisplayName: String {
        if let name = profileMeta?.displayName, !name.isEmpty { return name }
        if !vm.profileName.isEmpty { return vm.profileName }
        if let name = session.profileDisplayName, !name.isEmpty { return name }
        if let name = session.hostProfile?.user?.displayName, !name.isEmpty { return name }
        return accountUsername.isEmpty ? "RokBot" : accountUsername
    }

    private var accountAvatarDataUrl: String? {
        profileMeta?.avatarDataUrl ?? vm.profileAvatarDataUrl ?? session.profileAvatarDataUrl
    }

    private var accountUsername: String {
        profileMeta?.username ?? session.hostProfile?.user?.username ?? ""
    }

    private var accountRole: String {
        profileMeta?.role ?? session.hostProfile?.user?.role ?? ""
    }

    private var isMemberRole: Bool {
        accountRole.lowercased() == "member"
    }

    private var accountHostLabel: String {
        if let hostName = profileMeta?.hostName, !hostName.isEmpty { return hostName }
        if let raw = session.hostProfile?.gatewayUrl, let url = URL(string: raw), let h = url.host, !h.isEmpty {
            return h
        }
        return session.hostProfile?.gatewayUrl ?? "RokBot Host"
    }

    private var accountSubtitle: String {
        var parts: [String] = []
        if !accountUsername.isEmpty { parts.append("@\(accountUsername)") }
        parts.append(accountHostLabel)
        return parts.joined(separator: " · ")
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack(path: $path) {
            ZStack(alignment: .top) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            Color.clear.frame(height: 52)
                            if let mutationError {
                                errorBanner(mutationError, palette: p) {
                                    self.mutationError = nil
                                }
                            }

                            // 1. Account & Usage (1:1 r7-android-settings.png)
                            RokBotCardGroup {
                                Button {
                                    RokBotHaptics.lightClick()
                                    path.append(.account)
                                } label: {
                                    HStack(spacing: 12) {
                                        UserProfileAvatarView(
                                            name: accountDisplayName,
                                            dataUrl: accountAvatarDataUrl,
                                            size: 48
                                        )
                                        VStack(alignment: .leading, spacing: 3) {
                                            HStack(spacing: 6) {
                                                Text(accountDisplayName)
                                                    .font(.system(size: RokBotType.listTitleSize, weight: .semibold))
                                                    .foregroundStyle(p.textPrimary)
                                                    .lineLimit(1)
                                                if !accountRole.isEmpty {
                                                    let isAdmin = accountRole.lowercased() == "admin"
                                                    Text(isAdmin ? L10n.t("管理员", "Admin") : L10n.t("成员", "Member"))
                                                        .font(.system(size: 10.5, weight: .semibold))
                                                        .foregroundStyle(p.textPrimary)
                                                        .padding(.horizontal, 7)
                                                        .padding(.vertical, 2)
                                                        .background(isAdmin ? p.accent.opacity(0.12) : p.bgSurface2)
                                                        .clipShape(Capsule())
                                                        .overlay(Capsule().stroke(p.border, lineWidth: 0.8))
                                                }
                                            }
                                            Text(accountSubtitle)
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                                .lineLimit(1)
                                        }
                                        Spacer()
                                        ChevronGlyph()
                                    }
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 12)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .id("account")
                                .background(highlightBg("account", palette: p))

                                RokBotDivider()

                                navRow(
                                    title: L10n.t("切换 / 管理账号", "Switch / Manage Accounts"),
                                    icon: "person.2.circle",
                                    trailing: session.savedAccounts.count > 1 ? "\(session.savedAccounts.count)" : nil,
                                    palette: p
                                ) {
                                    showAccountSwitcher = true
                                }

                                RokBotDivider()

                                navRow(title: L10n.t("用量", "Usage"), icon: "chart.bar.fill", palette: p) {
                                    path.append(.usage)
                                }
                                .id("usage")
                                .background(highlightBg("usage", palette: p))
                            }

                            // 2. Integrations (1:1 r7-android-settings.png)
                            sectionLabel(L10n.t("应用与插件", "Integrations"), palette: p)
                            RokBotCardGroup {
                                navSubtitleRow(
                                    title: L10n.t("连接应用", "Connect apps"),
                                    subtitle: L10n.t("MCP、CUA 桌面操控与 OAuth 连接器", "MCP, Desktop CUA & OAuth connectors"),
                                    icon: "point.3.connected.trianglepath.dotted",
                                    palette: p
                                ) {
                                    path.append(.connectors)
                                }
                                .id("connectors")

                                RokBotDivider()

                                navSubtitleRow(
                                    title: L10n.t("插件市场与扩展", "Plugins & Marketplace"),
                                    subtitle: L10n.t("UI 主题、扩展槽位与自定义插件工坊", "UI themes, slot extensions & custom studio"),
                                    icon: "puzzlepiece.extension.fill",
                                    palette: p
                                ) {
                                    path.append(.plugins)
                                }
                                .id("plugins")

                                RokBotDivider()

                                navSubtitleRow(
                                    title: "Webhook",
                                    subtitle: L10n.t("入站触发器与出站 HMAC 事件推送", "Inbound triggers & outbound HMAC webhooks"),
                                    icon: "bolt.horizontal.circle",
                                    palette: p
                                ) {
                                    path.append(.webhooks)
                                }
                                .id("webhooks")
                            }

                            // 3. Bot
                            sectionLabel("Bot", palette: p)
                            RokBotCardGroup {
                                HStack(spacing: 12) {
                                    Image(systemName: "clock")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 22)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(L10n.t("自动设置时区", "Set time zone automatically"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(p.textPrimary)
                                        Text(L10n.t("Bot 的电脑跟随本设备时区", "Your Bot's computer follows this device's time zone"))
                                            .font(.system(size: 13))
                                            .foregroundStyle(p.textSecondary)
                                    }
                                    Spacer()
                                    Toggle("", isOn: Binding(
                                        get: { autoTimeZone },
                                        set: { next in Task { await mutateAutoTimeZone(next) } }
                                    ))
                                    .labelsHidden()
                                    .toggleStyle(RokBotMonochromeToggleStyle())
                                    .disabled(savingTz)
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)

                                RokBotDivider()

                                Button {
                                    guard !autoTimeZone else { return }
                                    RokBotHaptics.lightClick()
                                    path.append(.timezone)
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: "globe")
                                            .font(.system(size: 16))
                                            .foregroundStyle(autoTimeZone ? p.textMuted : p.textPrimary)
                                            .frame(width: 22)
                                        Text(L10n.t("时区", "Time zone"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(autoTimeZone ? p.textMuted : p.textPrimary)
                                        Spacer()
                                        Text(vm.hostSettings.userTimeZone ?? TimeZone.current.identifier)
                                            .font(.system(size: 14))
                                            .foregroundStyle(autoTimeZone ? p.textMuted : p.textSecondary)
                                        ChevronGlyph()
                                            .opacity(autoTimeZone ? 0.4 : 1.0)
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(minHeight: RokBotSize.rowMin)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .disabled(autoTimeZone)

                                RokBotDivider()

                                navRow(title: L10n.t("Bot 的电脑", "Bot computer"), icon: "laptopcomputer", palette: p) {
                                    path.append(.computers)
                                }
                                .id("computers")

                                RokBotDivider()

                                navRow(title: L10n.t("资料库", "Library"), icon: "folder", palette: p) {
                                    path.append(.library)
                                }

                                RokBotDivider()

                                navRow(title: L10n.t("上下文总览", "Context"), icon: "square.stack.3d.up", palette: p) {
                                    path.append(.context)
                                }
                                .id("context")

                                RokBotDivider()

                                navRow(title: L10n.t("导入记忆", "Import memory"), icon: "square.and.arrow.down", palette: p) {
                                    path.append(.migrate)
                                }
                                .id("migrate")
                            }

                            // 4. AI
                            sectionLabel("AI", palette: p)
                            RokBotCardGroup {
                                navRow(
                                    title: L10n.t("模型", "Model"),
                                    icon: "sparkles",
                                    trailingIcon: (!vm.canConfigureModel || isMemberRole) ? "lock.fill" : nil,
                                    palette: p
                                ) {
                                    path.append(.models)
                                }
                                .id("model")

                                RokBotDivider()

                                navRow(title: L10n.t("输入建议", "Input suggestions"), icon: "lightbulb.min", palette: p) {
                                    path.append(.suggestions)
                                }
                                .id("input-suggestions")

                                RokBotDivider()

                                navRow(title: L10n.t("主动互动", "Proactive interaction"), icon: "bolt.fill", palette: p) {
                                    path.append(.proactive)
                                }
                                .id("proactive-interaction")

                                RokBotDivider()

                                navSubtitleRow(
                                    title: L10n.t("任务进度看板", "Task Progress Board"),
                                    subtitle: L10n.t("查看并管理所有 Bot 的进行中任务", "Track and manage active tasks across Bots"),
                                    icon: "checklist",
                                    palette: p
                                ) {
                                    path.append(.taskProgress)
                                }
                                .id("task-progress")

                                RokBotDivider()

                                HStack(spacing: 12) {
                                    Image(systemName: "checkmark.shield")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 22)
                                    Text(L10n.t("自动审查", "Auto review"))
                                        .font(.system(size: RokBotType.navRowSize))
                                        .foregroundStyle(isMemberRole ? p.textMuted : p.textPrimary)
                                    Spacer()
                                    Toggle("", isOn: Binding(
                                        get: { autoReviewEnabled },
                                        set: { next in Task { await mutateAutoReview(next) } }
                                    ))
                                    .labelsHidden()
                                    .toggleStyle(RokBotMonochromeToggleStyle())
                                    .disabled(savingAutoReview || isMemberRole)
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)

                                RokBotDivider()

                                HStack(spacing: 12) {
                                    Image(systemName: "slider.horizontal.3")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 22)
                                    Picker(L10n.t("本地工具权限", "Local tool permission"), selection: Binding(
                                        get: { localToolPermission },
                                        set: { next in Task { await mutateToolPermission(next) } }
                                    )) {
                                        Text(L10n.t("始终询问", "Ask")).tag("ask")
                                        Text(L10n.t("始终允许", "Always")).tag("always")
                                        Text(L10n.t("从不", "Never")).tag("never")
                                    }
                                    .disabled(savingToolPerm || isMemberRole)
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)
                            }

                            // 5. Notifications & Sounds
                            sectionLabel(L10n.t("通知", "Notifications"), palette: p)
                            RokBotCardGroup {
                                HStack(spacing: 12) {
                                    Image(systemName: "bell")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 22)
                                    Text(L10n.t("通知", "Notifications"))
                                        .font(.system(size: RokBotType.navRowSize))
                                        .foregroundStyle(p.textPrimary)
                                    Spacer()
                                    Toggle("", isOn: Binding(
                                        get: { notificationsEnabled },
                                        set: { next in Task { await mutateNotifications(next) } }
                                    ))
                                    .labelsHidden()
                                    .toggleStyle(RokBotMonochromeToggleStyle())
                                    .disabled(savingNotif)
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)
                                .id("notifications")

                                RokBotDivider()

                                HStack(spacing: 12) {
                                    Image(systemName: "line.3.horizontal.decrease")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 22)
                                    Picker(L10n.t("通知频率", "Frequency"), selection: Binding(
                                        get: { notificationFrequency },
                                        set: { next in Task { await mutateNotificationFrequency(next) } }
                                    )) {
                                        Text(L10n.t("每条回复", "Every reply")).tag("every-reply")
                                        Text(L10n.t("仅任务完成", "Task complete only")).tag("task-complete")
                                        Text(L10n.t("仅需处理", "Needs attention only")).tag("attention-only")
                                    }
                                    .disabled(savingFreq)
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)

                                RokBotDivider()

                                navRow(
                                    title: L10n.t("通知提示音", "Notification sound"),
                                    icon: "music.note",
                                    trailing: playNotificationSound
                                        ? friendlySoundLabel(notificationSound)
                                        : L10n.t("静音", "Off"),
                                    palette: p
                                ) {
                                    path.append(.notifications)
                                }
                            }

                            // 6. Appearance, Language, Haptics & Bot Icon Style
                            sectionLabel(L10n.t("外观与交互", "Appearance"), palette: p)
                            RokBotCardGroup {
                                navRow(
                                    title: L10n.t("外观", "Appearance"),
                                    icon: "circle.lefthalf.filled",
                                    trailing: session.appearance.displayName,
                                    palette: p
                                ) {
                                    path.append(.appearance)
                                }

                                RokBotDivider()

                                navRow(
                                    title: L10n.t("语言", "Language"),
                                    icon: "globe.badge.chevron.backward",
                                    trailing: friendlyLanguageLabel(effectiveLanguageKey(for: session.language)),
                                    palette: p
                                ) {
                                    path.append(.language)
                                }

                                RokBotDivider()

                                navRow(
                                    title: L10n.t("触感反馈", "Haptics"),
                                    icon: "iphone.radiowaves.left.and.right",
                                    trailing: session.hapticsEnabled ? L10n.t("开", "On") : L10n.t("关", "Off"),
                                    palette: p
                                ) {
                                    path.append(.haptics)
                                }

                                RokBotDivider()

                                Button {
                                    RokBotHaptics.lightClick()
                                    path.append(.avatarStyle)
                                } label: {
                                    HStack(spacing: 12) {
                                        RokBotLivingAvatar(
                                            style: session.globalAvatarStyle,
                                            seed: "settings-preview",
                                            name: "RokBot",
                                            size: 26,
                                            isActive: true
                                        )
                                        Text(L10n.t("Bot 图标样式", "Bot Icon Style"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(p.textPrimary)
                                        Spacer()
                                        Text(L10n.isChinese ? session.globalAvatarStyle.nameZh : session.globalAvatarStyle.nameEn)
                                            .font(.system(size: 14))
                                            .foregroundStyle(p.textSecondary)
                                        ChevronGlyph()
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(minHeight: RokBotSize.rowMin)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .id("avatar-style")
                            }

                            // 7. System
                            sectionLabel(L10n.t("系统", "System"), palette: p)
                            RokBotCardGroup {
                                navSubtitleRow(
                                    title: L10n.t("连接与账号切换", "Connect & Sign In"),
                                    subtitle: [session.hostProfile?.gatewayUrl, session.routeMode].compactMap { $0 }.joined(separator: " · "),
                                    icon: "link",
                                    palette: p
                                ) {
                                    showPairingSheet = true
                                }
                                .id("connection")

                                RokBotDivider()

                                navRow(title: L10n.t("连接详情与设备", "Connection & Device"), icon: "iphone", palette: p) {
                                    path.append(.connection)
                                }

                                RokBotDivider()

                                navRow(title: L10n.t("更新", "Updates"), icon: "arrow.down.circle", palette: p) {
                                    path.append(.updates)
                                }
                                .id("updates")

                                RokBotDivider()

                                navRow(title: L10n.t("关于", "About"), icon: "info.circle", palette: p) {
                                    path.append(.about)
                                }
                                .id("about")

                                RokBotDivider()

                                Button {
                                    showSignOutConfirm = true
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: "rectangle.portrait.and.arrow.right")
                                            .font(.system(size: 16))
                                            .foregroundStyle(p.danger)
                                            .frame(width: 22)
                                        Text(L10n.t("退出登录", "Sign out"))
                                            .font(.system(size: RokBotType.navRowSize, weight: .medium))
                                            .foregroundStyle(p.danger)
                                        Spacer()
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(minHeight: RokBotSize.rowMin)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.bottom, 32)
                    }
                    .onAppear {
                        if let anchor = session.settingsDeepLinkAnchor {
                            highlightedAnchor = anchor
                            withAnimation { proxy.scrollTo(anchor, anchor: .center) }
                            Task {
                                try? await Task.sleep(nanoseconds: 1_200_000_000)
                                highlightedAnchor = nil
                                session.settingsDeepLinkAnchor = nil
                            }
                        }
                    }
                }

                // Floating frosted [X] close button over subtle scroll fade (1:1 ref-11-settings.png)
                ZStack(alignment: .topLeading) {
                    LinearGradient(
                        colors: [p.bgPaper, p.bgPaper.opacity(0.86), p.bgPaper.opacity(0)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: 72)
                    .allowsHitTesting(false)

                    HStack {
                        Button {
                            RokBotHaptics.lightClick()
                            dismiss()
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(p.textPrimary)
                                .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                                .background(.ultraThinMaterial)
                                .background(p.bgGlass.opacity(0.65))
                                .clipShape(Circle())
                                .overlay(Circle().stroke(p.borderSubtle, lineWidth: RokBotSize.border))
                                .shadow(color: p.shadowAmbient, radius: 6, y: 2)
                        }
                        .buttonStyle(.plain)
                        .frame(minWidth: RokBotSize.minTouchTarget, minHeight: RokBotSize.minTouchTarget)
                        .accessibilityLabel(L10n.t("关闭", "Close"))

                        Spacer()
                    }
                    .padding(.horizontal, RokBotPad.headerHorizontal)
                    .padding(.vertical, RokBotPad.headerVertical)
                }
            }
            .background(p.bgPaper.ignoresSafeArea())
            .navigationBarHidden(true)
            .task { await loadAllMain() }
            .navigationDestination(for: SettingsPage.self) { page in
                destination(for: page)
            }
            .sheet(isPresented: $showPairingSheet) {
                PairingView(session: session, isModal: true, startInLoginForm: true) {
                    showPairingSheet = false
                }
            }
            .sheet(isPresented: $showAccountSwitcher) {
                AccountSwitcherSheet(
                    session: session,
                    onOpenAccountProfile: {
                        showAccountSwitcher = false
                        path.append(.account)
                    },
                    onAddAccount: {
                        showAccountSwitcher = false
                        showPairingSheet = true
                    }
                )
                .presentationDetents([.medium, .large])
                .presentationCornerRadius(RokBotRadius.sheet)
            }
            .alert(L10n.t("退出登录？", "Sign out?"), isPresented: $showSignOutConfirm) {
                Button(L10n.t("退出登录", "Sign out"), role: .destructive) {
                    Task {
                        await session.signOut(revokeOnHost: false)
                        dismiss()
                    }
                }
                Button(L10n.t("取消", "Cancel"), role: .cancel) {}
            } message: {
                Text(L10n.t("将退出当前设备会话并返回登录页面。", "Signs out of this device and returns to the Sign In screen."))
            }
        }
    }

    private func loadAllMain() async {
        await vm.loadMain()
        if let fetchedProfile = try? await session.http.fetchProfile() {
            profileMeta = fetchedProfile
        }
        autoTimeZone = !vm.hostSettings.userTimeZoneOverride
        autoReviewEnabled = vm.hostSettings.autoReviewEnabled
        localToolPermission = vm.hostSettings.localToolPermission
        notificationsEnabled = vm.hostSettings.notificationsEnabled
        notificationFrequency = vm.notificationSettings.frequency
        notificationSound = vm.notificationSettings.sound
        playNotificationSound = vm.notificationSettings.playSound
    }

    // MARK: - Mutations with Explicit Error Banner & State Rollback

    private func mutateAutoTimeZone(_ auto: Bool) async {
        let prev = autoTimeZone
        autoTimeZone = auto
        savingTz = true
        mutationError = nil
        defer { savingTz = false }
        let tz = TimeZone.current.identifier
        do {
            let updated = try await session.http.setHostSettings([
                "userTimeZoneOverride": .bool(!auto),
                "userTimeZone": .string(tz),
            ])
            session.home.updateSettings(updated)
            autoTimeZone = !updated.userTimeZoneOverride
            RokBotHaptics.confirm()
        } catch {
            autoTimeZone = prev
            RokBotHaptics.reject()
            let msg = L10n.t("更新时区失败：\(error.localizedDescription)", "Failed to update time zone: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func mutateAutoReview(_ enabled: Bool) async {
        let prev = autoReviewEnabled
        autoReviewEnabled = enabled
        savingAutoReview = true
        mutationError = nil
        defer { savingAutoReview = false }
        do {
            var autoObj = vm.hostSettings.raw["autoReviewInstructions"]?.object ?? [:]
            autoObj["isEnabled"] = .bool(enabled)
            let updated = try await session.http.setHostSettings(["autoReviewInstructions": .object(autoObj)])
            session.home.updateSettings(updated)
            autoReviewEnabled = updated.autoReviewEnabled
            RokBotHaptics.confirm()
        } catch {
            autoReviewEnabled = prev
            RokBotHaptics.reject()
            let msg = L10n.t("更新自动审查失败：\(error.localizedDescription)", "Failed to update auto review: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func mutateToolPermission(_ mode: String) async {
        let prev = localToolPermission
        localToolPermission = mode
        savingToolPerm = true
        mutationError = nil
        defer { savingToolPerm = false }
        do {
            let updated = try await session.http.setHostSettings(["localToolPermission": .string(mode)])
            session.home.updateSettings(updated)
            localToolPermission = updated.localToolPermission
            RokBotHaptics.confirm()
        } catch {
            localToolPermission = prev
            RokBotHaptics.reject()
            let msg = L10n.t("更新权限失败：\(error.localizedDescription)", "Failed to update tool permission: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func mutateNotifications(_ enabled: Bool) async {
        let prev = notificationsEnabled
        notificationsEnabled = enabled
        savingNotif = true
        mutationError = nil
        defer { savingNotif = false }
        do {
            let updated = try await session.http.setHostSettings(["notifications": .object(["isEnabled": .bool(enabled)])])
            session.home.updateSettings(updated)
            notificationsEnabled = updated.notificationsEnabled
            RokBotHaptics.confirm()
        } catch {
            notificationsEnabled = prev
            RokBotHaptics.reject()
            let msg = L10n.t("更新通知开关失败：\(error.localizedDescription)", "Failed to update notifications: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func mutateNotificationFrequency(_ freq: String) async {
        let prev = notificationFrequency
        notificationFrequency = freq
        savingFreq = true
        mutationError = nil
        defer { savingFreq = false }
        do {
            let updated = try await session.http.updateNotificationSettings(frequency: freq)
            notificationFrequency = updated.frequency
            RokBotHaptics.confirm()
        } catch {
            notificationFrequency = prev
            RokBotHaptics.reject()
            let msg = L10n.t("更新通知频率失败：\(error.localizedDescription)", "Failed to update frequency: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    @ViewBuilder
    private func destination(for page: SettingsPage) -> some View {
        switch page {
        case .account:
            AccountProfileView(
                vm: vm,
                session: session,
                initialProfile: profileMeta
            ) { updated in
                profileMeta = updated
            }
        case .usage: UsageSettingsView(vm: vm)
        case .plugins: PluginMarketplaceView(session: session, embeddedInNavigation: true)
        case .connectors: ConnectorsView(session: session, embeddedInNavigation: true)
        case .webhooks: WebhookManagerView(session: session, embeddedInNavigation: true)
        case .avatarStyle: AvatarStyleView(session: session)
        case .computers: ComputersSettingsView(vm: vm, session: session)
        case .timezone: TimezoneSettingsView(session: session) { await loadAllMain() }
        case .library: GlobalLibrarySettingsView(session: session)
        case .context: GlobalContextSettingsView(vm: vm, session: session)
        case .migrate: MigrateSettingsView(session: session)
        case .models: ModelsSettingsView(vm: vm, session: session)
        case .suggestions: InputSuggestionsView(session: session)
        case .proactive: ProactiveSettingsView(session: session)
        case .taskProgress: TaskProgressBoardView(session: session)
        case .notifications:
            NotificationSoundsView(
                session: session,
                selectedSound: $notificationSound,
                playSound: $playNotificationSound
            )
        case .appearance: AppearanceSettingsView(session: session)
        case .language: LanguageSettingsView(session: session)
        case .haptics: HapticsSettingsView(session: session)
        case .connection: ConnectionSettingsView(session: session) { dismiss() }
        case .updates: UpdatesSettingsView(session: session)
        case .about: AboutSettingsView(session: session, onReplayOnboarding: { dismiss() })
        }
    }

    private func highlightBg(_ anchor: String, palette p: RokBotPalette) -> Color {
        highlightedAnchor == anchor ? p.blueAccent.opacity(0.12) : Color.clear
    }

    private func errorBanner(_ message: String, palette p: RokBotPalette, onDismiss: @escaping () -> Void) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(p.danger)
            Text(message)
                .font(.system(size: 13))
                .foregroundStyle(p.textPrimary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(p.textSecondary)
            }
            .buttonStyle(.plain)
        }
        .padding(12)
        .background(p.danger.opacity(scheme == .dark ? 0.18 : 0.09))
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(p.danger.opacity(0.35), lineWidth: 1)
        )
    }

    private func sectionLabel(_ title: String, palette p: RokBotPalette) -> some View {
        Text(title)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(p.textMuted)
            .padding(.leading, 8)
            .padding(.top, 4)
    }

    private func navRow(
        title: String,
        icon: String? = nil,
        trailing: String? = nil,
        trailingIcon: String? = nil,
        palette p: RokBotPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            RokBotHaptics.lightClick()
            action()
        } label: {
            HStack(spacing: 12) {
                if let icon {
                    Image(systemName: icon)
                        .font(.system(size: 16))
                        .foregroundStyle(p.textPrimary)
                        .frame(width: 22)
                }
                Text(title)
                    .font(.system(size: RokBotType.navRowSize))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if let trailing, !trailing.isEmpty {
                    Text(trailing)
                        .font(.system(size: 14))
                        .foregroundStyle(p.textSecondary)
                }
                if let trailingIcon {
                    Image(systemName: trailingIcon)
                        .font(.system(size: 14))
                        .foregroundStyle(p.textMuted)
                } else {
                    ChevronGlyph()
                }
            }
            .padding(.horizontal, 16)
            .frame(minHeight: RokBotSize.rowMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func navSubtitleRow(
        title: String,
        subtitle: String,
        icon: String,
        palette p: RokBotPalette,
        action: @escaping () -> Void
    ) -> some View {
        Button {
            RokBotHaptics.lightClick()
            action()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 16))
                    .foregroundStyle(p.textPrimary)
                    .frame(width: 22)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.system(size: RokBotType.navRowSize))
                        .foregroundStyle(p.textPrimary)
                    Text(subtitle)
                        .font(.system(size: 13))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(2)
                }
                Spacer()
                ChevronGlyph()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Native Monochrome InputSuggestionsView (1:1 r7-android-input-suggestions.png)

private struct InputSuggestionsView: View {
    let session: AppSessionViewModel

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var settings: SuggestionSettings = SuggestionSettings()
    @State private var isSyncing = false
    @State private var isMutating = false
    @State private var offlineError: String? = nil
    @State private var mutationError: String? = nil

    @State private var newPhraseText = ""
    @State private var editingPhrase: QuickPhrase? = nil
    @State private var editDraft = ""
    @State private var showClearHabitsConfirm = false

    private var cacheKey: String {
        let hostId = session.hostProfile?.hostId ?? "default"
        return "rokbot.suggestionSettings.cache.\(hostId)"
    }

    private var writesEnabled: Bool {
        offlineError == nil && !isMutating
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            // Header: [ < Back | "Input Suggestions" | Refresh ]
            HStack(spacing: 12) {
                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                    dismiss()
                }
                Text(L10n.t("输入建议", "Input Suggestions"))
                    .font(.system(size: RokBotType.headerTitleSize, weight: RokBotType.headerTitleWeight))
                    .foregroundStyle(p.textPrimary)
                Spacer()
                if isSyncing {
                    ProgressView()
                        .tint(p.textPrimary)
                        .frame(width: RokBotSize.circleButton, height: RokBotSize.circleButton)
                } else {
                    CircleIconButton(systemName: "arrow.clockwise", accessibilityLabel: L10n.t("刷新", "Refresh")) {
                        Task { await loadSettings() }
                    }
                }
            }
            .padding(.horizontal, RokBotPad.headerHorizontal)
            .padding(.vertical, RokBotPad.headerVertical)

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    // Offline Retry Banner
                    if let offlineError {
                        HStack(spacing: 10) {
                            Image(systemName: "icloud.slash")
                                .font(.system(size: 18))
                                .foregroundStyle(p.danger)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(L10n.t("无法连接 Host（显示缓存）", "Host unreachable (cached)"))
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundStyle(p.textPrimary)
                                Text(offlineError)
                                    .font(.system(size: 12))
                                    .foregroundStyle(p.textSecondary)
                                    .lineLimit(2)
                            }
                            Spacer()
                            Button {
                                Task { await loadSettings() }
                            } label: {
                                Text(L10n.t("重试", "Retry"))
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundStyle(p.accentText)
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 7)
                                    .background(p.accent)
                                    .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                            .disabled(isSyncing)
                        }
                        .padding(14)
                        .background(p.danger.opacity(scheme == .dark ? 0.16 : 0.08))
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                                .stroke(p.danger.opacity(0.35), lineWidth: 1)
                        )
                    }

                    if let mutationError {
                        HStack(spacing: 8) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .foregroundStyle(p.danger)
                            Text(mutationError)
                                .font(.system(size: 13))
                                .foregroundStyle(p.textPrimary)
                            Spacer()
                            Button { self.mutationError = nil } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(p.textSecondary)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(12)
                        .background(p.danger.opacity(scheme == .dark ? 0.16 : 0.08))
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }

                    // Section 1: Switches (1:1 r7-android-input-suggestions.png)
                    sectionTitle(L10n.t("开关", "Switches"), palette: p)
                    RokBotCardGroup {
                        suggestionToggleRow(
                            title: L10n.t("输入建议", "Input Suggestions"),
                            subtitle: L10n.t("输入框聚焦时显示常用语与快捷建议，点击直接发送", "Show quick phrases and smart replies on focus; tap to send"),
                            isOn: Binding(
                                get: { settings.enabled },
                                set: { next in
                                    var optimistic = settings
                                    optimistic.enabled = next
                                    Task { await mutateSettings(optimistic: optimistic) { try await session.http.updateSuggestionSettings(enabled: next) } }
                                }
                            ),
                            enabled: writesEnabled,
                            dimmed: false,
                            palette: p
                        )
                        RokBotDivider()
                        suggestionToggleRow(
                            title: L10n.t("AI 生成建议", "AI-Generated Suggestions"),
                            subtitle: L10n.t("根据当前对话上下文由模型自动生成回复建议", "Generate contextual replies from conversation history"),
                            isOn: Binding(
                                get: { settings.aiEnabled },
                                set: { next in
                                    var optimistic = settings
                                    optimistic.aiEnabled = next
                                    Task { await mutateSettings(optimistic: optimistic) { try await session.http.updateSuggestionSettings(aiEnabled: next) } }
                                }
                            ),
                            enabled: writesEnabled && settings.enabled,
                            dimmed: !settings.enabled,
                            palette: p
                        )
                        RokBotDivider()
                        suggestionToggleRow(
                            title: L10n.t("输入补全", "Inline Completion"),
                            subtitle: L10n.t("输入时以灰色文字预测后续内容，点按补全即可采用", "Predict the rest of your message in gray while typing; tap to accept"),
                            isOn: Binding(
                                get: { settings.completionEnabled },
                                set: { next in
                                    var optimistic = settings
                                    optimistic.completionEnabled = next
                                    Task { await mutateSettings(optimistic: optimistic) { try await session.http.updateSuggestionSettings(completionEnabled: next) } }
                                }
                            ),
                            enabled: writesEnabled,
                            dimmed: false,
                            palette: p
                        )
                    }

                    // Section 2: Personalization (BOTH gated on master settings.enabled!)
                    sectionTitle(L10n.t("个性化", "Personalization"), palette: p)
                    RokBotCardGroup {
                        suggestionToggleRow(
                            title: L10n.t("根据习惯学习", "Learn From My Habits"),
                            subtitle: L10n.t("参考你常发的话和点选记录，让建议更像你会说的话；仅保存在你的 Host 上", "Use the messages you often send and the suggestions you pick; stored only on your Host"),
                            isOn: Binding(
                                get: { settings.learningEnabled },
                                set: { next in
                                    var optimistic = settings
                                    optimistic.learningEnabled = next
                                    Task { await mutateSettings(optimistic: optimistic) { try await session.http.updateSuggestionSettings(learningEnabled: next) } }
                                }
                            ),
                            enabled: writesEnabled && settings.enabled,
                            dimmed: !settings.enabled,
                            palette: p
                        )
                        RokBotDivider()
                        suggestionToggleRow(
                            title: L10n.t("本地补全", "Local Completion"),
                            subtitle: L10n.t("输入时匹配常用语和你常发的话，点按填入输入框", "While typing, match quick phrases and your frequent messages; tap to fill the input"),
                            isOn: Binding(
                                get: { settings.localCompletionEnabled },
                                set: { next in
                                    var optimistic = settings
                                    optimistic.localCompletionEnabled = next
                                    Task { await mutateSettings(optimistic: optimistic) { try await session.http.updateSuggestionSettings(localCompletionEnabled: next) } }
                                }
                            ),
                            enabled: writesEnabled && settings.enabled,
                            dimmed: !settings.enabled,
                            palette: p
                        )
                    }

                    // Clear Learned Habits pill button
                    Button {
                        RokBotHaptics.lightClick()
                        showClearHabitsConfirm = true
                    } label: {
                        Text(L10n.t("清空学习记录", "Clear Learned Habits"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(writesEnabled ? p.textPrimary : p.textMuted)
                            .padding(.horizontal, 18)
                            .frame(height: 42)
                            .background(p.bgCard)
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(p.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .disabled(!writesEnabled)

                    // Section 3: Quick Phrases (1:1 r7-android-input-suggestions.png)
                    sectionTitle(L10n.t("自定义常用语", "Quick Phrases"), palette: p)
                    Text(L10n.t(
                        "常用语显示在 AI 建议之前，在所有设备间同步。空会话仅显示常用语。",
                        "Shown before AI suggestions and synced across devices. Empty chats only show quick phrases."
                    ))
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
                    .padding(.horizontal, 4)

                    // Add Quick Phrase input + Add pill button
                    HStack(spacing: 8) {
                        TextField(
                            L10n.t("输入常用语，例如：继续、总结一下", "Add a quick phrase, e.g. Continue"),
                            text: Binding(
                                get: { newPhraseText },
                                set: { newPhraseText = String($0.prefix(maxQuickPhraseLength)) }
                            )
                        )
                        .font(.system(size: 15))
                        .foregroundStyle(p.textPrimary)
                        .disabled(!writesEnabled)
                        .submitLabel(.done)
                        .onSubmit { Task { await addQuickPhrase() } }
                        .padding(.horizontal, 14)
                        .frame(height: 48)
                        .background(p.bgCard)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .stroke(p.border, lineWidth: 1)
                        )

                        let canAdd = writesEnabled && !newPhraseText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                        Button {
                            Task { await addQuickPhrase() }
                        } label: {
                            Text(L10n.t("添加", "Add"))
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(canAdd ? p.accentText : p.textMuted)
                                .padding(.horizontal, 18)
                                .frame(height: 48)
                                .background(canAdd ? p.accent : p.border)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(!canAdd)
                    }

                    // Quick Phrases Card List (Blue ⚡ bolt icon + inline Up/Down/Edit/Delete)
                    RokBotCardGroup {
                        if settings.quickPhrases.isEmpty {
                            Text(L10n.t("暂未添加常用语", "No quick phrases yet"))
                                .font(.system(size: 13.5))
                                .foregroundStyle(p.textMuted)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 22)
                        } else {
                            ForEach(Array(settings.quickPhrases.enumerated()), id: \.element.id) { idx, phrase in
                                if idx > 0 { RokBotDivider() }
                                let isFirst = idx == 0
                                let isLast = idx == settings.quickPhrases.count - 1
                                HStack(spacing: 6) {
                                    Image(systemName: "bolt.fill")
                                        .font(.system(size: 14))
                                        .foregroundStyle(p.blueAccent)
                                        .frame(width: 20)

                                    Text(phrase.text)
                                        .font(.system(size: 14.5))
                                        .foregroundStyle(p.textPrimary)
                                        .lineLimit(2)
                                        .frame(maxWidth: .infinity, alignment: .leading)

                                    Button {
                                        Task { await reorderPhrase(at: idx, delta: -1) }
                                    } label: {
                                        Image(systemName: "chevron.up")
                                            .font(.system(size: 13, weight: .semibold))
                                            .foregroundStyle(p.textSecondary.opacity((!isFirst && writesEnabled) ? 1.0 : 0.28))
                                            .frame(width: 34, height: 40)
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(!writesEnabled || isFirst)
                                    .accessibilityLabel(L10n.t("上移", "Move up"))

                                    Button {
                                        Task { await reorderPhrase(at: idx, delta: 1) }
                                    } label: {
                                        Image(systemName: "chevron.down")
                                            .font(.system(size: 13, weight: .semibold))
                                            .foregroundStyle(p.textSecondary.opacity((!isLast && writesEnabled) ? 1.0 : 0.28))
                                            .frame(width: 34, height: 40)
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(!writesEnabled || isLast)
                                    .accessibilityLabel(L10n.t("下移", "Move down"))

                                    Button {
                                        RokBotHaptics.lightClick()
                                        editDraft = phrase.text
                                        editingPhrase = phrase
                                    } label: {
                                        Image(systemName: "pencil")
                                            .font(.system(size: 14, weight: .medium))
                                            .foregroundStyle(p.textPrimary.opacity(writesEnabled ? 1.0 : 0.35))
                                            .frame(width: 34, height: 40)
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(!writesEnabled)
                                    .accessibilityLabel(L10n.t("编辑", "Edit"))

                                    Button {
                                        Task { await deletePhrase(phrase) }
                                    } label: {
                                        Image(systemName: "trash")
                                            .font(.system(size: 14, weight: .medium))
                                            .foregroundStyle(p.danger.opacity(writesEnabled ? 1.0 : 0.35))
                                            .frame(width: 34, height: 40)
                                    }
                                    .buttonStyle(.plain)
                                    .disabled(!writesEnabled)
                                    .accessibilityLabel(L10n.t("删除", "Delete"))
                                }
                                .padding(.leading, 12)
                                .padding(.trailing, 6)
                                .frame(minHeight: 52)
                            }
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationBarBackButtonHidden(true)
        .onAppear { loadCachedSettings() }
        .task { await loadSettings() }
        .alert(L10n.t("清空学习记录？", "Clear Learned Habits?"), isPresented: $showClearHabitsConfirm) {
            Button(L10n.t("清空", "Clear"), role: .destructive) {
                Task { await clearHabits() }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        } message: {
            Text(L10n.t(
                "将删除 Host 上为每个 Bot 学到的常用说法和点选记录，常用语不受影响。",
                "Deletes the habits and pick history learned for every Bot on your Host. Quick phrases are kept."
            ))
        }
        .sheet(item: $editingPhrase) { phrase in
            NavigationStack {
                VStack(alignment: .leading, spacing: 12) {
                    TextField(
                        L10n.t("常用语内容", "Quick phrase"),
                        text: Binding(
                            get: { editDraft },
                            set: { editDraft = String($0.prefix(maxQuickPhraseLength)) }
                        )
                    )
                    .font(.system(size: 15))
                    .padding(12)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous).stroke(p.border, lineWidth: 1))

                    HStack {
                        Spacer()
                        Text("\(editDraft.count)/\(maxQuickPhraseLength)")
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(p.textMuted)
                    }
                    Spacer()
                }
                .padding(16)
                .background(p.bgPaper.ignoresSafeArea())
                .navigationTitle(L10n.t("编辑常用语", "Edit Quick Phrase"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(L10n.t("取消", "Cancel")) { editingPhrase = nil }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(L10n.t("保存", "Save")) {
                            Task { await saveEditedPhrase(phrase) }
                        }
                        .disabled(isMutating || editDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
            .presentationDetents([.height(230)])
        }
    }

    private func sectionTitle(_ title: String, palette p: RokBotPalette) -> some View {
        Text(title)
            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
            .foregroundStyle(p.textSecondary)
            .padding(.leading, 6)
            .padding(.top, 2)
    }

    private func suggestionToggleRow(
        title: String,
        subtitle: String,
        isOn: Binding<Bool>,
        enabled: Bool,
        dimmed: Bool,
        palette p: RokBotPalette
    ) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: RokBotType.navRowSize))
                    .foregroundStyle(p.textPrimary)
                Text(subtitle)
                    .font(.system(size: 13))
                    .foregroundStyle(p.textSecondary)
            }
            .opacity(dimmed ? 0.45 : 1.0)
            Spacer()
            Toggle("", isOn: isOn)
                .labelsHidden()
                .toggleStyle(RokBotMonochromeToggleStyle())
                .disabled(!enabled)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    private func loadCachedSettings() {
        guard let data = UserDefaults.standard.data(forKey: cacheKey),
              let decoded = try? JSONDecoder().decode(SuggestionSettings.self, from: data) else {
            return
        }
        settings = decoded
    }

    private func persistCachedSettings(_ value: SuggestionSettings) {
        if let data = try? JSONEncoder().encode(value) {
            UserDefaults.standard.set(data, forKey: cacheKey)
        }
    }

    private func loadSettings() async {
        guard !isSyncing else { return }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let fresh = try await session.http.fetchSuggestionSettings()
            settings = fresh
            persistCachedSettings(fresh)
            offlineError = nil
        } catch {
            offlineError = error.localizedDescription
        }
    }

    private func mutateSettings(
        optimistic: SuggestionSettings,
        call: () async throws -> SuggestionSettings
    ) async {
        let previous = settings
        settings = optimistic
        isMutating = true
        mutationError = nil
        defer { isMutating = false }
        do {
            let updated = try await call()
            settings = updated
            persistCachedSettings(updated)
            offlineError = nil
        } catch {
            settings = previous
            RokBotHaptics.reject()
            let msg = L10n.t("保存失败：\(error.localizedDescription)", "Save failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func normalizePhraseInput(_ raw: String) -> String {
        let collapsed = raw.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
        return String(collapsed.prefix(maxQuickPhraseLength))
    }

    private func addQuickPhrase() async {
        let cleaned = normalizePhraseInput(newPhraseText)
        guard !cleaned.isEmpty, writesEnabled else { return }
        isMutating = true
        mutationError = nil
        defer { isMutating = false }
        do {
            let res = try await session.http.addQuickPhraseResponse(text: cleaned)
            RokBotHaptics.confirm()
            newPhraseText = ""
            settings.quickPhrases = res.quickPhrases
            settings.updatedAt = res.updatedAt
            persistCachedSettings(settings)
        } catch {
            RokBotHaptics.reject()
            let msg = L10n.t("添加失败：\(error.localizedDescription)", "Add failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func saveEditedPhrase(_ phrase: QuickPhrase) async {
        let cleaned = normalizePhraseInput(editDraft)
        guard !cleaned.isEmpty else { return }
        if cleaned == phrase.text {
            editingPhrase = nil
            return
        }
        isMutating = true
        mutationError = nil
        defer { isMutating = false }
        do {
            let res = try await session.http.updateQuickPhrase(id: phrase.id, text: cleaned)
            RokBotHaptics.confirm()
            editingPhrase = nil
            settings.quickPhrases = res.quickPhrases
            settings.updatedAt = res.updatedAt
            persistCachedSettings(settings)
        } catch {
            RokBotHaptics.reject()
            let msg = L10n.t("更新失败：\(error.localizedDescription)", "Update failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func reorderPhrase(at index: Int, delta: Int) async {
        let target = index + delta
        guard writesEnabled, settings.quickPhrases.indices.contains(index), settings.quickPhrases.indices.contains(target) else { return }
        let previous = settings
        var reordered = settings.quickPhrases
        let item = reordered.remove(at: index)
        reordered.insert(item, at: target)
        settings.quickPhrases = reordered
        isMutating = true
        mutationError = nil
        RokBotHaptics.tick()
        defer { isMutating = false }
        do {
            let res = try await session.http.reorderQuickPhrases(ids: reordered.map(\.id))
            if !res.quickPhrases.isEmpty {
                settings.quickPhrases = res.quickPhrases
            }
            settings.updatedAt = res.updatedAt
            persistCachedSettings(settings)
        } catch {
            settings = previous
            RokBotHaptics.reject()
            let msg = L10n.t("排序失败：\(error.localizedDescription)", "Reorder failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func deletePhrase(_ phrase: QuickPhrase) async {
        guard writesEnabled else { return }
        let previous = settings
        settings.quickPhrases.removeAll { $0.id == phrase.id }
        isMutating = true
        mutationError = nil
        defer { isMutating = false }
        do {
            let res = try await session.http.deleteQuickPhraseResponse(id: phrase.id)
            RokBotHaptics.confirm()
            if !res.quickPhrases.isEmpty || previous.quickPhrases.count <= 1 {
                settings.quickPhrases = res.quickPhrases
            }
            settings.updatedAt = res.updatedAt
            persistCachedSettings(settings)
        } catch {
            settings = previous
            RokBotHaptics.reject()
            let msg = L10n.t("删除失败：\(error.localizedDescription)", "Delete failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }

    private func clearHabits() async {
        isMutating = true
        mutationError = nil
        defer { isMutating = false }
        do {
            try await session.http.clearSuggestionHabits()
            RokBotHaptics.confirm()
            session.showToast(L10n.t("已清空学习记录", "Learned habits cleared"))
        } catch {
            RokBotHaptics.reject()
            let msg = L10n.t("清空失败：\(error.localizedDescription)", "Clear failed: \(error.localizedDescription)")
            mutationError = msg
            session.showToast(msg)
        }
    }
}

// MARK: - Native AccountProfileView & Shared ChangePasswordSheet

private struct AccountProfileView: View {
    @Bindable var vm: SettingsViewModel
    let session: AppSessionViewModel
    let initialProfile: ProfileResponse?
    let onProfileUpdated: (ProfileResponse) -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var displayName: String = ""
    @State private var avatarDataUrl: String? = nil
    @State private var username: String = ""
    @State private var role: String = ""
    @State private var hostName: String = ""

    @State private var uploadingAvatar = false
    @State private var savingName = false
    @State private var errorMessage: String? = nil

    @State private var showPhotoSheet = false
    @State private var showPhotoPicker = false
    @State private var pickerItem: PhotosPickerItem? = nil
    @State private var showCameraPicker = false
    @State private var pendingCropImage: UIImage? = nil
    @State private var showAdjustPhotoSheet = false
    @State private var showChangePassword = false
    @State private var showAccountSwitcher = false

    private var hasAvatar: Bool {
        avatarDataUrl?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
    }

    private var effectiveAvatarLabel: String {
        if !displayName.isEmpty { return displayName }
        if !username.isEmpty { return username }
        return "RokBot"
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        VStack(spacing: 0) {
            // Header
            HStack(spacing: 12) {
                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                    dismiss()
                }
                Text(L10n.t("个人资料", "Account Profile"))
                    .font(.system(size: RokBotType.headerTitleSize, weight: RokBotType.headerTitleWeight))
                    .foregroundStyle(p.textPrimary)
                Spacer()
            }
            .padding(.horizontal, RokBotPad.headerHorizontal)
            .padding(.vertical, RokBotPad.headerVertical)

            ScrollView {
                VStack(spacing: 16) {
                    // Centered 88pt avatar with bottom-right pencil badge + upload spinner
                    Button {
                        RokBotHaptics.tick()
                        showPhotoSheet = true
                    } label: {
                        ZStack(alignment: .bottomTrailing) {
                            ZStack {
                                UserProfileAvatarView(
                                    name: effectiveAvatarLabel,
                                    dataUrl: avatarDataUrl,
                                    size: 88
                                )
                                if uploadingAvatar {
                                    Circle()
                                        .fill(Color.black.opacity(0.45))
                                        .frame(width: 88, height: 88)
                                    ProgressView().tint(.white)
                                }
                            }
                            Image(systemName: "pencil")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(p.accentText)
                                .frame(width: 30, height: 30)
                                .background(Circle().fill(p.accent))
                                .overlay(Circle().stroke(p.bgPaper, lineWidth: 2))
                        }
                    }
                    .buttonStyle(.plain)
                    .disabled(uploadingAvatar)
                    .padding(.top, 10)
                    .accessibilityLabel(L10n.t("更换头像", "Change profile photo"))

                    Text(L10n.t("点击头像更换照片", "Tap avatar to change photo"))
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)

                    // Identity metadata: @username + Admin/Member pill + Host
                    if !username.isEmpty || !role.isEmpty {
                        HStack(spacing: 8) {
                            if !username.isEmpty {
                                Text("@\(username)")
                                    .font(.system(size: 13.5, weight: .medium))
                                    .foregroundStyle(p.textSecondary)
                            }
                            if !role.isEmpty {
                                let isAdmin = role.lowercased() == "admin"
                                Text(isAdmin ? L10n.t("管理员", "Admin") : L10n.t("成员", "Member"))
                                    .font(.system(size: 11.5, weight: .semibold))
                                    .foregroundStyle(p.textPrimary)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 3)
                                    .background(isAdmin ? p.accent.opacity(0.12) : p.bgSurface2)
                                    .clipShape(Capsule())
                                    .overlay(Capsule().stroke(p.border, lineWidth: 1))
                            }
                        }
                    }

                    if !hostName.isEmpty {
                        Text(hostName)
                            .font(.system(size: 12))
                            .foregroundStyle(p.textMuted)
                            .lineLimit(1)
                    }

                    if let errorMessage {
                        Text(errorMessage)
                            .font(.system(size: 13))
                            .foregroundStyle(p.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                            .background(p.danger.opacity(0.1))
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }

                    // Display Name Card
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("显示名称", "Display Name"))
                            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                            .foregroundStyle(p.textSecondary)
                            .padding(.leading, 6)

                        RokBotCardGroup {
                            VStack(spacing: 12) {
                                TextField(
                                    L10n.t("输入显示名称", "Enter display name"),
                                    text: Binding(
                                        get: { displayName },
                                        set: { displayName = String($0.prefix(60)) }
                                    )
                                )
                                .font(.system(size: 15))
                                .foregroundStyle(p.textPrimary)
                                .disabled(savingName)
                                .padding(.horizontal, 14)
                                .frame(height: 46)
                                .background(p.bgSurface2)
                                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))

                                let canSave = !savingName && !displayName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                Button {
                                    Task { await saveDisplayName() }
                                } label: {
                                    HStack(spacing: 8) {
                                        if savingName {
                                            ProgressView().tint(p.accentText)
                                        }
                                        Text(savingName ? L10n.t("保存中…", "Saving…") : L10n.t("保存资料", "Save Profile"))
                                            .font(.system(size: 15, weight: .semibold))
                                            .foregroundStyle(canSave ? p.accentText : p.textMuted)
                                    }
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 46)
                                    .background(canSave ? p.accent : p.border)
                                    .clipShape(Capsule())
                                }
                                .buttonStyle(.plain)
                                .disabled(!canSave)
                            }
                            .padding(14)
                        }
                    }

                    // Security / Change Password
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("账号安全", "Security"))
                            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                            .foregroundStyle(p.textSecondary)
                            .padding(.leading, 6)

                        RokBotCardGroup {
                            Button {
                                RokBotHaptics.lightClick()
                                showChangePassword = true
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: "key")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.textPrimary)
                                        .frame(width: 24)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(L10n.t("修改密码", "Change Password"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(p.textPrimary)
                                        Text(L10n.t("修改当前账号的 Host 登录密码", "Update your Host account password"))
                                            .font(.system(size: 13))
                                            .foregroundStyle(p.textSecondary)
                                    }
                                    Spacer()
                                    ChevronGlyph()
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)

                            RokBotDivider()

                            Button {
                                RokBotHaptics.lightClick()
                                showAccountSwitcher = true
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: "person.2.circle")
                                        .font(.system(size: 16))
                                        .foregroundStyle(p.blueAccent)
                                        .frame(width: 24)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(L10n.t("切换 / 管理账号", "Switch / Manage Accounts"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(p.textPrimary)
                                        Text(L10n.t("跨 Host 切换或添加新账号", "Switch accounts or add another Host"))
                                            .font(.system(size: 13))
                                            .foregroundStyle(p.textSecondary)
                                    }
                                    Spacer()
                                    ChevronGlyph()
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationBarBackButtonHidden(true)
        .onAppear { populateInitial() }
        .task { await refreshProfile() }
        .photosPicker(isPresented: $showPhotoPicker, selection: $pickerItem, matching: .images)
        .onChange(of: pickerItem) { _, newItem in
            guard let newItem else { return }
            Task { await handlePickedPhoto(newItem) }
        }
        .sheet(isPresented: $showPhotoSheet) {
            changePhotoSheet(palette: p)
                .presentationDetents([.height(hasAvatar ? 310 : 255)])
                .presentationCornerRadius(RokBotRadius.sheet)
        }
        .sheet(isPresented: $showCameraPicker) {
            CameraCapturePicker(
                onPicked: { img in
                    showCameraPicker = false
                    pendingCropImage = img
                    showAdjustPhotoSheet = true
                },
                onCancel: { showCameraPicker = false }
            )
            .ignoresSafeArea()
        }
        .sheet(isPresented: $showAdjustPhotoSheet) {
            AdjustPhotoSheet(
                title: L10n.t("调整头像", "Adjust Photo"),
                initialImage: pendingCropImage,
                onConfirm: { pngBase64, _ in
                    pendingCropImage = nil
                    showAdjustPhotoSheet = false
                    Task { await uploadAvatar(pngBase64: pngBase64) }
                },
                onCancel: {
                    pendingCropImage = nil
                    showAdjustPhotoSheet = false
                }
            )
        }
        .sheet(isPresented: $showChangePassword) {
            ChangePasswordSheet(session: session)
        }
        .sheet(isPresented: $showAccountSwitcher) {
            AccountSwitcherSheet(session: session)
                .presentationDetents([.medium, .large])
                .presentationCornerRadius(RokBotRadius.sheet)
        }
    }

    private func changePhotoSheet(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(L10n.t("更换头像", "Change profile photo"))
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(p.textPrimary)
                .padding(.top, 8)

            RokBotCardGroup {
                Button {
                    showPhotoSheet = false
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                            showCameraPicker = true
                        }
                    } else {
                        RokBotHaptics.reject()
                        errorMessage = L10n.t("此设备没有可用相机，请从相册选择照片。", "No camera available on this device. Choose from Photos instead.")
                        session.showToast(L10n.t("此设备没有可用相机", "No camera available on this device"))
                    }
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "camera")
                            .font(.system(size: 16))
                            .foregroundStyle(p.textPrimary)
                            .frame(width: 24)
                        Text(L10n.t("拍照", "Take photo"))
                            .font(.system(size: RokBotType.navRowSize))
                            .foregroundStyle(p.textPrimary)
                        Spacer()
                        ChevronGlyph()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: RokBotSize.rowMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                RokBotDivider()

                Button {
                    showPhotoSheet = false
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                        showPhotoPicker = true
                    }
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "photo")
                            .font(.system(size: 16))
                            .foregroundStyle(p.textPrimary)
                            .frame(width: 24)
                        Text(L10n.t("从相册选择", "Choose from Photos"))
                            .font(.system(size: RokBotType.navRowSize))
                            .foregroundStyle(p.textPrimary)
                        Spacer()
                        ChevronGlyph()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: RokBotSize.rowMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if hasAvatar {
                    RokBotDivider()
                    Button {
                        showPhotoSheet = false
                        Task { await removeAvatar() }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "trash")
                                .font(.system(size: 16))
                                .foregroundStyle(p.danger)
                                .frame(width: 24)
                            Text(L10n.t("移除头像", "Remove photo"))
                                .font(.system(size: RokBotType.navRowSize))
                                .foregroundStyle(p.danger)
                            Spacer()
                        }
                        .padding(.horizontal, 16)
                        .frame(minHeight: RokBotSize.rowMin)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }

            Button {
                showPhotoSheet = false
            } label: {
                Text(L10n.t("取消", "Cancel"))
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(p.textPrimary)
                    .frame(maxWidth: .infinity)
                    .frame(height: 46)
                    .background(p.bgCard)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(p.border, lineWidth: 1))
            }
            .buttonStyle(.plain)

            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .background(p.bgPaper.ignoresSafeArea())
    }

    private func populateInitial() {
        displayName = initialProfile?.displayName.isEmpty == false ? (initialProfile?.displayName ?? "") : vm.profileName
        avatarDataUrl = initialProfile?.avatarDataUrl ?? vm.profileAvatarDataUrl ?? session.profileAvatarDataUrl
        username = initialProfile?.username ?? session.hostProfile?.user?.username ?? ""
        role = initialProfile?.role ?? session.hostProfile?.user?.role ?? ""
        hostName = initialProfile?.hostName ?? session.hostProfile?.gatewayUrl ?? ""
    }

    private func refreshProfile() async {
        if let fresh = try? await session.http.fetchProfile() {
            if !fresh.displayName.isEmpty { displayName = fresh.displayName }
            avatarDataUrl = fresh.avatarDataUrl
            if let u = fresh.username, !u.isEmpty { username = u }
            if let r = fresh.role, !r.isEmpty { role = r }
            if let h = fresh.hostName, !h.isEmpty { hostName = h }
            onProfileUpdated(fresh)
        }
    }

    private func handlePickedPhoto(_ item: PhotosPickerItem) async {
        defer { pickerItem = nil }
        errorMessage = nil
        guard let data = try? await item.loadTransferable(type: Data.self) else {
            errorMessage = L10n.t("无法打开此图片，请重新选择", "Couldn't open this photo. Choose another.")
            return
        }
        if data.count > AvatarCropMath.maxSourceBytes {
            errorMessage = L10n.t("请选择小于 25 MB 的图片", "Choose a photo under 25 MB.")
            return
        }
        guard let img = UIImage(data: data) else {
            errorMessage = L10n.t("无法解析此图片，请重新选择", "Couldn't open this photo. Choose another.")
            return
        }
        pendingCropImage = img
        showAdjustPhotoSheet = true
    }

    private func uploadAvatar(pngBase64: String) async {
        uploadingAvatar = true
        errorMessage = nil
        defer { uploadingAvatar = false }
        let dataUrl = "data:image/png;base64,\(pngBase64)"
        do {
            let trimmedName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
            try await vm.updateProfile(
                displayName: trimmedName.isEmpty ? nil : trimmedName,
                avatarDataUrl: dataUrl,
                includeAvatarNull: false
            )
            avatarDataUrl = dataUrl
            let updated = ProfileResponse(
                displayName: vm.profileName,
                avatarDataUrl: vm.profileAvatarDataUrl,
                username: username,
                role: role,
                hostName: hostName
            )
            onProfileUpdated(updated)
            RokBotHaptics.confirm()
            session.showToast(L10n.t("头像已更新", "Profile photo updated"))
        } catch {
            RokBotHaptics.reject()
            errorMessage = L10n.t("上传头像失败：\(error.localizedDescription)", "Failed to upload photo: \(error.localizedDescription)")
        }
    }

    private func removeAvatar() async {
        uploadingAvatar = true
        errorMessage = nil
        defer { uploadingAvatar = false }
        do {
            try await vm.deleteProfileAvatar()
            avatarDataUrl = nil
            let updated = ProfileResponse(
                displayName: vm.profileName,
                avatarDataUrl: nil,
                username: username,
                role: role,
                hostName: hostName
            )
            onProfileUpdated(updated)
            RokBotHaptics.confirm()
            session.showToast(L10n.t("已移除头像", "Profile photo removed"))
        } catch {
            RokBotHaptics.reject()
            errorMessage = L10n.t("移除头像失败：\(error.localizedDescription)", "Failed to remove photo: \(error.localizedDescription)")
        }
    }

    private func saveDisplayName() async {
        let trimmed = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        savingName = true
        errorMessage = nil
        defer { savingName = false }
        do {
            try await vm.updateProfile(displayName: trimmed, avatarDataUrl: avatarDataUrl, includeAvatarNull: false)
            let updated = ProfileResponse(
                displayName: vm.profileName,
                avatarDataUrl: vm.profileAvatarDataUrl,
                username: username,
                role: role,
                hostName: hostName
            )
            onProfileUpdated(updated)
            RokBotHaptics.confirm()
            session.showToast(L10n.t("资料已保存", "Profile saved"))
        } catch {
            RokBotHaptics.reject()
            errorMessage = L10n.t("保存失败：\(error.localizedDescription)", "Save failed: \(error.localizedDescription)")
        }
    }
}

struct ChangePasswordSheet: View {
    let session: AppSessionViewModel
    var onSuccess: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var revokeOtherDevices = false
    @State private var showCurrent = false
    @State private var showNew = false
    @State private var showConfirm = false
    @State private var submitting = false
    @State private var errorText: String? = nil

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    passwordField(
                        label: L10n.t("当前密码", "Current Password"),
                        text: $currentPassword,
                        revealed: $showCurrent,
                        palette: p
                    )
                    passwordField(
                        label: L10n.t("新密码（至少 8 位）", "New Password (min 8 chars)"),
                        text: Binding(
                            get: { newPassword },
                            set: { newPassword = String($0.prefix(128)); errorText = nil }
                        ),
                        revealed: $showNew,
                        palette: p
                    )
                    passwordField(
                        label: L10n.t("确认新密码", "Confirm New Password"),
                        text: Binding(
                            get: { confirmPassword },
                            set: { confirmPassword = String($0.prefix(128)); errorText = nil }
                        ),
                        revealed: $showConfirm,
                        palette: p
                    )

                    RokBotCardGroup {
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(L10n.t("同时下线其他设备", "Sign out other devices"))
                                    .font(.system(size: 15, weight: .medium))
                                    .foregroundStyle(p.textPrimary)
                                Text(L10n.t("撤销其他已配对设备的会话令牌", "Revoke sessions on all other devices"))
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(p.textMuted)
                            }
                            Spacer()
                            Toggle("", isOn: $revokeOtherDevices)
                                .labelsHidden()
                                .toggleStyle(RokBotMonochromeToggleStyle())
                                .disabled(submitting)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                    }

                    if let errorText {
                        Text(errorText)
                            .font(.system(size: 13))
                            .foregroundStyle(p.danger)
                            .padding(.horizontal, 4)
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack(spacing: 8) {
                            if submitting {
                                ProgressView().tint(p.accentText)
                            }
                            Text(submitting ? L10n.t("提交中…", "Saving…") : L10n.t("确认修改", "Update"))
                                .font(.system(size: 15.5, weight: .semibold))
                                .foregroundStyle(p.accentText)
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(p.accent)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(submitting)
                    .padding(.top, 4)
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(p.bgPaper.ignoresSafeArea())
            .navigationTitle(L10n.t("修改密码", "Change Password"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                        .disabled(submitting)
                }
            }
        }
    }

    private func passwordField(
        label: String,
        text: Binding<String>,
        revealed: Binding<Bool>,
        palette p: RokBotPalette
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label)
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(p.textSecondary)
                .padding(.leading, 4)
            HStack(spacing: 8) {
                Image(systemName: "lock")
                    .font(.system(size: 14))
                    .foregroundStyle(p.textMuted)
                Group {
                    if revealed.wrappedValue {
                        TextField("••••••••", text: text)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    } else {
                        SecureField("••••••••", text: text)
                    }
                }
                .font(.system(size: 15))
                .foregroundStyle(p.textPrimary)
                .disabled(submitting)

                Button {
                    revealed.wrappedValue.toggle()
                } label: {
                    Image(systemName: revealed.wrappedValue ? "eye.slash" : "eye")
                        .font(.system(size: 14))
                        .foregroundStyle(p.textMuted)
                        .frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14)
            .frame(height: 46)
            .background(p.bgCard)
            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous).stroke(p.border, lineWidth: 1))
        }
    }

    private func submit() async {
        guard !submitting else { return }
        if currentPassword.isEmpty {
            errorText = L10n.t("请输入当前密码", "Please enter your current password")
            RokBotHaptics.reject()
            return
        }
        if newPassword.count < 8 {
            errorText = L10n.t("新密码至少需要 8 位字符", "New password must be at least 8 characters")
            RokBotHaptics.reject()
            return
        }
        if newPassword.count > 128 {
            errorText = L10n.t("新密码不能超过 128 位字符", "New password must be at most 128 characters")
            RokBotHaptics.reject()
            return
        }
        if newPassword != confirmPassword {
            errorText = L10n.t("两次输入的新密码不一致", "New passwords do not match")
            RokBotHaptics.reject()
            return
        }
        if newPassword == currentPassword {
            errorText = L10n.t("新密码不能与当前密码相同", "New password must be different from current password")
            RokBotHaptics.reject()
            return
        }

        submitting = true
        errorText = nil
        defer { submitting = false }

        do {
            let res = try await session.http.changePassword(
                currentPassword: currentPassword,
                newPassword: newPassword,
                revokeOtherDevices: revokeOtherDevices
            )
            RokBotHaptics.confirm()
            if revokeOtherDevices && res.revokedDevicesCount > 0 {
                session.showToast(L10n.t(
                    "密码已修改，已下线 \(res.revokedDevicesCount) 台其他设备",
                    "Password updated (\(res.revokedDevicesCount) other device(s) signed out)"
                ))
            } else {
                session.showToast(L10n.t("密码已修改", "Password updated"))
            }
            onSuccess?()
            dismiss()
        } catch {
            RokBotHaptics.reject()
            if let rokErr = error as? RokBotError, let code = rokErr.statusCode {
                switch code {
                case 401:
                    errorText = L10n.t("当前密码不正确", "Current password is incorrect")
                case 429:
                    errorText = L10n.t("尝试过于频繁，请稍后再试", "Too many attempts. Please try again later.")
                default:
                    errorText = error.localizedDescription
                }
            } else {
                errorText = error.localizedDescription
            }
        }
    }
}

// MARK: - Appearance (with Bot Color in Chat), Language (with zh-TW), Haptics, Timezone, Task Progress Board

private struct AppearanceSettingsView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                RokBotCardGroup {
                    ForEach(Array(AppAppearance.allCases.enumerated()), id: \.element.id) { idx, item in
                        if idx > 0 { RokBotDivider() }
                        Button {
                            RokBotHaptics.tick()
                            session.setAppearance(item)
                        } label: {
                            HStack {
                                Text(item.displayName)
                                    .font(.system(size: RokBotType.navRowSize))
                                    .foregroundStyle(p.textPrimary)
                                Spacer()
                                if session.appearance == item {
                                    Image(systemName: "checkmark")
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(p.accent)
                                }
                            }
                            .padding(.horizontal, 16)
                            .frame(minHeight: RokBotSize.rowMin)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }

                Text(L10n.t("聊天个性化", "Chat Personalization"))
                    .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                    .foregroundStyle(p.textSecondary)
                    .padding(.leading, 6)

                RokBotCardGroup {
                    HStack(spacing: 12) {
                        Image(systemName: "paintpalette")
                            .font(.system(size: 16))
                            .foregroundStyle(p.textPrimary)
                            .frame(width: 24)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(L10n.t("聊天中使用 Bot 主题色", "Bot Color in Chat"))
                                .font(.system(size: RokBotType.navRowSize))
                                .foregroundStyle(p.textPrimary)
                            Text(L10n.t("使用每个 Bot 的主题色柔和点缀聊天界面", "Tint chat accents subtly with each Bot's color"))
                                .font(.system(size: 13))
                                .foregroundStyle(p.textSecondary)
                        }
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { session.botColorInChat },
                            set: { enabled in session.setBotColorInChat(enabled) }
                        ))
                        .labelsHidden()
                        .toggleStyle(RokBotMonochromeToggleStyle())
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("外观", "Appearance"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct LanguageSettingsView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme
    @State private var selectedKey: String = "system"

    private let options: [(key: String, label: String)] = [
        ("system", L10n.t("跟随系统", "System")),
        ("zh", "简体中文"),
        ("zh-TW", "繁體中文"),
        ("en", "English"),
    ]

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            RokBotCardGroup {
                ForEach(Array(options.enumerated()), id: \.element.key) { idx, item in
                    if idx > 0 { RokBotDivider() }
                    Button {
                        RokBotHaptics.tick()
                        selectedKey = item.key
                        if item.key == "zh-TW" {
                            UserDefaults.standard.set("zh-TW", forKey: languageVariantDefaultsKey)
                            session.setLanguage(.zh)
                        } else {
                            UserDefaults.standard.set("", forKey: languageVariantDefaultsKey)
                            session.setLanguage(AppLanguage(rawValue: item.key) ?? .system)
                        }
                    } label: {
                        HStack {
                            Text(item.key == "system" ? L10n.t("跟随系统", "System") : item.label)
                                .font(.system(size: RokBotType.navRowSize))
                                .foregroundStyle(p.textPrimary)
                            Spacer()
                            if selectedKey == item.key {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(p.accent)
                            }
                        }
                        .padding(.horizontal, 16)
                        .frame(minHeight: RokBotSize.rowMin)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("语言", "Language"))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            selectedKey = effectiveLanguageKey(for: session.language)
        }
    }
}

private struct HapticsSettingsView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            RokBotCardGroup {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(L10n.t("启用触感反馈", "Enable haptic feedback"))
                            .font(.system(size: RokBotType.navRowSize))
                            .foregroundStyle(p.textPrimary)
                        Text(L10n.t("长按消息、开关切换与滑动引用时触发震动反馈", "Vibrate on long-press, switches, and swipe-to-quote"))
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                    }
                    Spacer()
                    Toggle("", isOn: Binding(
                        get: { session.hapticsEnabled },
                        set: { enabled in
                            session.setHapticsEnabled(enabled)
                            if enabled { RokBotHaptics.heavyClick() }
                        }
                    ))
                    .labelsHidden()
                    .toggleStyle(RokBotMonochromeToggleStyle())
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                RokBotDivider()

                Button {
                    if session.hapticsEnabled { RokBotHaptics.heavyClick() }
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "iphone.radiowaves.left.and.right")
                            .font(.system(size: 16))
                            .foregroundStyle(session.hapticsEnabled ? p.textPrimary : p.textMuted)
                            .frame(width: 24)
                        Text(L10n.t("测试长按触感", "Test long-press pulse"))
                            .font(.system(size: RokBotType.navRowSize))
                            .foregroundStyle(session.hapticsEnabled ? p.textPrimary : p.textMuted)
                        Spacer()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: RokBotSize.rowMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!session.hapticsEnabled)

                RokBotDivider()

                Button {
                    if session.hapticsEnabled { RokBotHaptics.tick() }
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "hand.tap")
                            .font(.system(size: 16))
                            .foregroundStyle(session.hapticsEnabled ? p.textPrimary : p.textMuted)
                            .frame(width: 24)
                        Text(L10n.t("测试滑动阈值触感", "Test quote threshold tick"))
                            .font(.system(size: RokBotType.navRowSize))
                            .foregroundStyle(session.hapticsEnabled ? p.textPrimary : p.textMuted)
                        Spacer()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: RokBotSize.rowMin)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!session.hapticsEnabled)
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("触感反馈", "Haptics"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct TimezoneSettingsView: View {
    let session: AppSessionViewModel
    let onChanged: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var search = ""
    @State private var saving = false
    @State private var errorMessage: String? = nil

    private var currentZone: String {
        session.home.settings.userTimeZone ?? TimeZone.current.identifier
    }

    private var filteredZones: [String] {
        let all = TimeZone.knownTimeZoneIdentifiers.sorted()
        let q = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if q.isEmpty {
            return [currentZone] + all.filter { $0 != currentZone }
        }
        return all.filter { $0.localizedCaseInsensitiveContains(q) }
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        List {
            if let errorMessage {
                Text(errorMessage).foregroundStyle(p.danger).font(.caption)
            }
            ForEach(filteredZones, id: \.self) { zone in
                Button {
                    guard !saving else { return }
                    saving = true
                    errorMessage = nil
                    Task {
                        defer { saving = false }
                        do {
                            let updated = try await session.http.setHostSettings([
                                "userTimeZoneOverride": .bool(true),
                                "userTimeZone": .string(zone),
                            ])
                            session.home.updateSettings(updated)
                            RokBotHaptics.confirm()
                            session.showToast(L10n.t("已设置时区：\(zone)", "Time zone set to \(zone)"))
                            await onChanged()
                            dismiss()
                        } catch {
                            RokBotHaptics.reject()
                            errorMessage = error.localizedDescription
                        }
                    }
                } label: {
                    HStack {
                        Text(zone).foregroundStyle(p.textPrimary)
                        Spacer()
                        if currentZone == zone {
                            Image(systemName: "checkmark").foregroundStyle(p.accent)
                        }
                    }
                }
                .disabled(saving)
            }
        }
        .searchable(text: $search, prompt: L10n.t("搜索 IANA 时区…", "Search IANA time zone…"))
        .navigationTitle(L10n.t("时区", "Time zone"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct TaskProgressBoardView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

    private var activeAgents: [AgentSummary] {
        session.home.agents.filter { $0.activeProgress != nil || $0.isRunning }
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if activeAgents.isEmpty {
                    ContentUnavailableView(
                        L10n.t("暂无进行中的任务", "No active tasks"),
                        systemImage: "checklist",
                        description: Text(L10n.t("所有 Bot 当前均处于空闲状态。", "All Bots are currently idle."))
                    )
                    .padding(.top, 48)
                } else {
                    ForEach(activeAgents) { agent in
                        RokBotCardGroup {
                            Button {
                                session.openAgent(agent.id)
                            } label: {
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack(spacing: 10) {
                                        AgentAvatarView(
                                            agent: agent,
                                            size: 36,
                                            showRunningDot: agent.isRunning,
                                            globalStyle: session.globalAvatarStyle,
                                            http: session.http
                                        )
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(agent.name)
                                                .font(.system(size: 16, weight: .semibold))
                                                .foregroundStyle(p.textPrimary)
                                            Text(agent.activeProgress?.cardTitle ?? L10n.t("运行中", "Running"))
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                        }
                                        Spacer()
                                        ChevronGlyph()
                                    }
                                    if let summary = agent.activeProgress?.summary, !summary.isEmpty {
                                        Text(summary)
                                            .font(.system(size: 13))
                                            .foregroundStyle(p.textSecondary)
                                    }
                                }
                                .padding(14)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("任务进度看板", "Task Progress Board"))
        .navigationBarTitleDisplayMode(.inline)
    }
}

// MARK: - Notification Sounds (Play Notification Sound master toggle + Friendly Labels)

private struct NotificationSoundsView: View {
    let session: AppSessionViewModel
    @Binding var selectedSound: String
    @Binding var playSound: Bool

    @Environment(\.colorScheme) private var scheme
    @State private var player: AVAudioPlayer?
    @State private var saving = false
    @State private var errorMessage: String? = nil

    private let soundKeys = [
        "ping-1-open-blip",
        "ping-2-tick",
        "ping-3-double-tick",
        "ping-4-chime-a",
        "ping-5-chime-b",
    ]

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let errorMessage {
                    Text(errorMessage)
                        .font(.system(size: 13))
                        .foregroundStyle(p.danger)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(p.danger.opacity(0.1))
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }

                // Play Notification Sound Master Toggle
                RokBotCardGroup {
                    HStack(spacing: 12) {
                        Image(systemName: playSound ? "speaker.wave.2" : "speaker.slash")
                            .font(.system(size: 16))
                            .foregroundStyle(p.textPrimary)
                            .frame(width: 24)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(L10n.t("播放通知提示音", "Play Notification Sound"))
                                .font(.system(size: RokBotType.navRowSize))
                                .foregroundStyle(p.textPrimary)
                            Text(L10n.t("关闭后新消息通知将以静音方式送达", "Deliver notifications silently when turned off"))
                                .font(.system(size: 13))
                                .foregroundStyle(p.textSecondary)
                        }
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { playSound },
                            set: { next in Task { await updatePlaySound(next) } }
                        ))
                        .labelsHidden()
                        .toggleStyle(RokBotMonochromeToggleStyle())
                        .disabled(saving)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }

                Text(L10n.t("提示音", "Sound"))
                    .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                    .foregroundStyle(p.textSecondary)
                    .padding(.leading, 6)

                RokBotCardGroup {
                    ForEach(Array(soundKeys.enumerated()), id: \.element) { idx, key in
                        if idx > 0 { RokBotDivider() }
                        let isSelected = selectedSound == key
                        Button {
                            guard playSound else { return }
                            RokBotHaptics.tick()
                            playBundledSound(named: key)
                            Task { await updateSound(key) }
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "music.note")
                                    .font(.system(size: 15))
                                    .foregroundStyle(playSound ? p.textPrimary : p.textMuted)
                                    .frame(width: 22)
                                Text(friendlySoundLabel(key))
                                    .font(.system(size: RokBotType.navRowSize))
                                    .foregroundStyle(playSound ? p.textPrimary : p.textMuted)
                                Spacer()
                                Text(isSelected ? L10n.t("已选", "Selected") : L10n.t("试听", "Play"))
                                    .font(.system(size: 13))
                                    .foregroundStyle(p.textSecondary)
                                Image(systemName: isSelected ? "checkmark" : "play.fill")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(isSelected ? p.accent : p.textMuted)
                            }
                            .padding(.horizontal, 16)
                            .frame(minHeight: RokBotSize.rowMin)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(!playSound || saving)
                        .opacity(playSound ? 1.0 : 0.45)
                    }
                }

                Text(L10n.t("推送测试", "Push test"))
                    .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                    .foregroundStyle(p.textSecondary)
                    .padding(.leading, 6)

                RokBotCardGroup {
                    Button {
                        Task { await session.sendTestNotification() }
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "bell.badge")
                                .font(.system(size: 16))
                                .foregroundStyle(p.textPrimary)
                                .frame(width: 22)
                            Text(L10n.t("发送测试通知", "Send test notification"))
                                .font(.system(size: RokBotType.navRowSize))
                                .foregroundStyle(p.textPrimary)
                            Spacer()
                        }
                        .padding(.horizontal, 16)
                        .frame(minHeight: RokBotSize.rowMin)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("通知提示音", "Notification sound"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func updatePlaySound(_ enabled: Bool) async {
        let prev = playSound
        playSound = enabled
        saving = true
        errorMessage = nil
        defer { saving = false }
        do {
            let updated = try await session.http.updateNotificationSettings(playSound: enabled)
            playSound = updated.playSound
            RokBotHaptics.confirm()
        } catch {
            playSound = prev
            RokBotHaptics.reject()
            errorMessage = error.localizedDescription
        }
    }

    private func updateSound(_ key: String) async {
        let prev = selectedSound
        selectedSound = key
        saving = true
        errorMessage = nil
        defer { saving = false }
        do {
            let updated = try await session.http.updateNotificationSettings(sound: key)
            selectedSound = updated.sound
        } catch {
            selectedSound = prev
            RokBotHaptics.reject()
            errorMessage = error.localizedDescription
        }
    }

    private func playBundledSound(named name: String) {
        guard let url = Bundle.main.url(forResource: name, withExtension: "wav") else { return }
        player = try? AVAudioPlayer(contentsOf: url)
        player?.play()
    }
}

// MARK: - Remaining Subpages (Usage, Models, Computers, Context, Library, Plugins, Proactive, Migrate, Connection, Updates, About)

private struct UsageSettingsView: View {
    @Bindable var vm: SettingsViewModel
    @Environment(\.colorScheme) private var scheme
    @State private var period = "today"

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("", selection: $period) {
                    Text(L10n.t("今天", "Today")).tag("today")
                    Text(L10n.t("7 天", "7 days")).tag("7d")
                    Text(L10n.t("30 天", "30 days")).tag("30d")
                }
                .pickerStyle(.segmented)
                .onChange(of: period) { _, next in
                    Task { await vm.loadUsage(period: next) }
                }

                let total = vm.usageSummary?["total"]?.double ?? 0
                let input = vm.usageSummary?["input"]?.double ?? 0
                let output = vm.usageSummary?["output"]?.double ?? 0
                let reqs = vm.usageSummary?["requests"]?.int ?? 0

                RokBotCardGroup {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(L10n.t("总 Tokens", "Total tokens"))
                            .font(.caption)
                            .foregroundStyle(p.textSecondary)
                        Text(formatTokens(total))
                            .font(.system(size: 28, weight: .bold))
                            .foregroundStyle(p.textPrimary)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }

                HStack(spacing: 12) {
                    statCard(title: L10n.t("请求数", "Requests"), value: "\(reqs)", palette: p)
                    statCard(title: L10n.t("输入", "Input"), value: formatTokens(input), palette: p)
                    statCard(title: L10n.t("输出", "Output"), value: formatTokens(output), palette: p)
                }

                RokBotCardGroup {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L10n.t("Token 分布", "Token usage"))
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(p.textPrimary)

                        if vm.usagePoints.isEmpty {
                            Text(L10n.t("暂无明细数据", "No series data"))
                                .font(.caption)
                                .foregroundStyle(p.textSecondary)
                                .frame(height: 160)
                                .frame(maxWidth: .infinity)
                        } else {
                            Chart {
                                ForEach(vm.usagePoints) { pt in
                                    BarMark(x: .value("Time", pt.label), y: .value("Tokens", pt.inputTokens))
                                        .foregroundStyle(p.blueAccent)
                                    BarMark(x: .value("Time", pt.label), y: .value("Tokens", pt.outputTokens))
                                        .foregroundStyle(p.warning)
                                }
                            }
                            .frame(height: 200)
                        }
                    }
                    .padding(16)
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .navigationTitle(L10n.t("用量", "Usage"))
        .task { await vm.loadUsage(period: period) }
    }

    private func statCard(title: String, value: String, palette p: RokBotPalette) -> some View {
        RokBotCardGroup {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.caption).foregroundStyle(p.textSecondary)
                Text(value).font(.headline).foregroundStyle(p.textPrimary)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func formatTokens(_ val: Double) -> String {
        if val >= 1_000_000 { return String(format: "%.1fM", val / 1_000_000) }
        if val >= 1_000 { return String(format: "%.1fK", val / 1_000) }
        return "\(Int(val))"
    }
}

private struct ModelsSettingsView: View {
    @Bindable var vm: SettingsViewModel
    let session: AppSessionViewModel
    @State private var adminPassword = ""
    @State private var needsStepUp = false
    @State private var testOutput: String?
    @State private var error: String?
    @State private var presets: [FreeModelPreset] = []
    @State private var selectedPreset: FreeModelPreset? = nil

    var body: some View {
        List {
            if !presets.isEmpty {
                Section(L10n.t("免费 / 本地模型一键接入", "Free / Local Model Quick-Connect")) {
                    ForEach(presets) { preset in
                        Button {
                            selectedPreset = preset
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack(spacing: 6) {
                                    Text(preset.name)
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(.primary)
                                    if !preset.badge.isEmpty {
                                        Text(preset.badge)
                                            .font(.system(size: 10.5, weight: .bold))
                                            .foregroundStyle(.blue)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2)
                                            .background(Color.blue.opacity(0.12))
                                            .clipShape(Capsule())
                                    }
                                    Spacer()
                                    Text(L10n.t("接入", "Connect"))
                                        .font(.system(size: 12.5, weight: .semibold))
                                        .foregroundStyle(.blue)
                                }
                                Text(preset.localizedDescription)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                if !preset.models.isEmpty {
                                    Text(preset.models.prefix(3).joined(separator: " · "))
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                            .padding(.vertical, 3)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            if needsStepUp {
                Section(L10n.t("管理员验证", "Admin step-up")) {
                    SecureField(L10n.t("管理员密码", "Admin password"), text: $adminPassword)
                    Button(L10n.t("解锁", "Unlock")) {
                        Task { await load() }
                    }
                }
            }

            if let cfg = vm.modelConfig?["config"] {
                let providers = cfg["providers"]?.array ?? []
                let profiles = cfg["profiles"]?.array ?? []
                let defaultProfile = cfg["defaultRoute"]?["profileId"]?.text

                Section(L10n.t("默认路由", "Default route")) {
                    ForEach(Array(profiles.enumerated()), id: \.offset) { _, prof in
                        let id = prof["id"]?.text ?? ""
                        let name = prof["name"]?.text ?? id
                        let model = prof["model"]?.text ?? ""
                        Button {
                            Task {
                                do {
                                    try await vm.setDefaultModelRoute(profileId: id)
                                    RokBotHaptics.confirm()
                                } catch {
                                    RokBotHaptics.reject()
                                    self.error = error.localizedDescription
                                }
                            }
                        } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(name)
                                    Text(model).font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                if defaultProfile == id {
                                    Image(systemName: "checkmark")
                                }
                            }
                        }
                    }
                    Button(L10n.t("测试默认模型", "Test default model")) {
                        Task {
                            do {
                                testOutput = try await vm.testModel(profileId: defaultProfile)
                            } catch {
                                self.error = error.localizedDescription
                            }
                        }
                    }
                    if let testOutput {
                        Text(testOutput).font(.caption).foregroundStyle(.secondary)
                    }
                }

                Section(L10n.t("供应商", "Providers")) {
                    ForEach(Array(providers.enumerated()), id: \.offset) { _, prov in
                        VStack(alignment: .leading) {
                            Text(prov["name"]?.text ?? prov["id"]?.text ?? "Provider")
                            Text("\(prov["apiFormat"]?.text ?? "") · \(prov["baseUrl"]?.text ?? "")")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                if let scenarios = cfg["scenarioRoutes"]?.object, !scenarios.isEmpty {
                    Section(L10n.t("场景路由", "Scenario routes")) {
                        ForEach(Array(scenarios.keys.sorted()), id: \.self) { key in
                            HStack {
                                Text(key)
                                Spacer()
                                Text(scenarios[key]?["profileId"]?.text ?? "default")
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }

            if let error {
                Text(error).foregroundStyle(.red)
            }
        }
        .navigationTitle(L10n.t("模型配置", "Models"))
        .task {
            await loadPresets()
            await load()
        }
        .sheet(item: $selectedPreset) { preset in
            QuickConnectPresetSheet(preset: preset, session: session) {
                Task {
                    await load()
                    await session.refreshAll()
                }
            }
        }
    }

    private func loadPresets() async {
        presets = (try? await session.http.getFreeModelPresets()) ?? []
    }

    private func load() async {
        error = nil
        do {
            try await vm.loadModels(adminPassword: adminPassword.isEmpty ? nil : adminPassword)
            needsStepUp = false
        } catch let err as RokBotError where err.statusCode == 403 {
            needsStepUp = true
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct QuickConnectPresetSheet: View {
    let preset: FreeModelPreset
    let session: AppSessionViewModel
    let onConnected: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var apiKey: String = ""
    @State private var baseUrl: String = ""
    @State private var selectedModel: String = ""
    @State private var setAsDefault: Bool = true
    @State private var connecting: Bool = false
    @State private var error: String? = nil

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(preset.localizedDescription)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    if !preset.docsUrl.isEmpty, let docsURL = URL(string: preset.docsUrl) {
                        Link(L10n.t("获取 API Key / 查看文档", "Get API Key / Docs"), destination: docsURL)
                    }
                }

                Section(L10n.t("接入配置", "Connection")) {
                    if preset.requiresKey {
                        SecureField(L10n.t("输入 API Key", "Enter API Key"), text: $apiKey)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    } else {
                        Text(L10n.t("本地服务免 API Key", "No API Key required for local server"))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    TextField("Base URL", text: $baseUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)

                    if !preset.models.isEmpty {
                        Picker(L10n.t("模型", "Model"), selection: $selectedModel) {
                            ForEach(preset.models, id: \.self) { m in
                                Text(m).tag(m)
                            }
                        }
                    }

                    Toggle(L10n.t("设为默认模型", "Set as default model"), isOn: $setAsDefault)
                        .toggleStyle(RokBotMonochromeToggleStyle())
                }

                if let error {
                    Text(error).foregroundStyle(.red).font(.caption)
                }
            }
            .navigationTitle(preset.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(connecting ? L10n.t("接入中…", "Connecting…") : L10n.t("一键接入", "Connect")) {
                        Task { await connect() }
                    }
                    .disabled(connecting || (preset.requiresKey && apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
                }
            }
            .onAppear {
                baseUrl = preset.baseUrl
                selectedModel = preset.models.first ?? ""
            }
        }
    }

    private func connect() async {
        connecting = true
        error = nil
        defer { connecting = false }
        do {
            _ = try await session.http.quickConnectModelPreset(
                presetId: preset.id,
                apiKey: preset.requiresKey ? apiKey : nil,
                baseUrl: baseUrl,
                model: selectedModel.isEmpty ? nil : selectedModel,
                setAsDefault: setAsDefault
            )
            RokBotHaptics.confirm()
            session.showToast(L10n.t("已接入 \(preset.name)", "Connected \(preset.name)"))
            onConnected()
            dismiss()
        } catch {
            RokBotHaptics.reject()
            self.error = error.localizedDescription
        }
    }
}

private struct ComputersSettingsView: View {
    @Bindable var vm: SettingsViewModel
    let session: AppSessionViewModel
    @State private var showVNC = false
    @State private var vncURL: URL?
    @State private var vncToken: String?

    var body: some View {
        List {
            if vm.computers.isEmpty {
                ContentUnavailableView(L10n.t("暂无可用电脑", "No computers"), systemImage: "desktopcomputer")
            } else {
                ForEach(Array(vm.computers.enumerated()), id: \.offset) { _, comp in
                    let id = comp["id"]?.text ?? ""
                    let label = comp["label"]?.text ?? id
                    let platform = comp["platform"]?.text ?? ""
                    let connected = comp["connected"]?.bool ?? false
                    HStack {
                        VStack(alignment: .leading) {
                            Text(label).font(.headline)
                            Text(platform).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Circle()
                            .fill(connected ? Color.green : Color.gray)
                            .frame(width: 8, height: 8)
                    }
                }
            }

            Section(L10n.t("Bot 远程桌面 (noVNC)", "Bot Remote Desktop (noVNC)")) {
                ForEach(session.home.agents.filter { !$0.isGroup }) { agent in
                    Button {
                        Task {
                            if let status = try? await session.http.ensureForeverBox(id: agent.id),
                               let path = status.vncUrl,
                               let url = await session.http.resolveAbsoluteURL(pathOrUrl: path) {
                                vncToken = await session.http.currentToken()
                                vncURL = url
                                showVNC = true
                            }
                        }
                    } label: {
                        HStack {
                            Text(agent.name)
                            Spacer()
                            Text(L10n.t("打开桌面", "Open VNC")).font(.caption).foregroundStyle(.blue)
                        }
                    }
                }
            }
        }
        .navigationTitle(L10n.t("Bot 的电脑", "Computers"))
        .task { await vm.loadComputers() }
        .sheet(isPresented: $showVNC) {
            if let vncURL {
                VNCWebViewSheet(title: "noVNC", vncURL: vncURL, token: vncToken)
            }
        }
    }
}

private struct GlobalContextSettingsView: View {
    @Bindable var vm: SettingsViewModel
    let session: AppSessionViewModel

    var body: some View {
        List(Array(vm.contextOverview.enumerated()), id: \.offset) { _, item in
            let aid = item["agentId"]?.text ?? ""
            let used = item["usedTokens"]?.int ?? 0
            let win = max(1, item["contextWindowTokens"]?.int ?? 1)
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(session.home.agent(for: aid)?.name ?? aid).font(.headline)
                    Spacer()
                    Text(formatContextWindowLabel(usedTokens: used, contextWindowTokens: win))
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
                ProgressView(value: Double(used), total: Double(win))
            }
            .padding(.vertical, 4)
        }
        .navigationTitle(L10n.t("上下文", "Context"))
        .task { await vm.loadContextOverview() }
    }
}

private struct GlobalLibrarySettingsView: View {
    let session: AppSessionViewModel
    @State private var selectedAgentId: String = ""
    @State private var files: [JSONValue] = []

    var body: some View {
        List {
            Picker("Bot", selection: $selectedAgentId) {
                ForEach(session.home.agents) { a in
                    Text(a.name).tag(a.id)
                }
            }
            .onChange(of: selectedAgentId) { _, next in
                Task { files = (try? await session.http.listLibraryFiles(agentId: next)) ?? [] }
            }

            ForEach(Array(files.enumerated()), id: \.offset) { _, f in
                HStack {
                    Text(f["name"]?.text ?? "file")
                    Spacer()
                    Text(ByteCountFormatter.string(fromByteCount: Int64(f["sizeBytes"]?.int ?? 0), countStyle: .file))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .navigationTitle(L10n.t("资料库", "Library"))
        .task {
            if let first = session.home.agents.first {
                selectedAgentId = first.id
                files = (try? await session.http.listLibraryFiles(agentId: first.id)) ?? []
            }
        }
    }
}

private struct PluginsSettingsView: View {
    @Bindable var vm: SettingsViewModel

    var body: some View {
        List {
            ForEach(Array(vm.pluginsByMachine.enumerated()), id: \.offset) { _, machine in
                let mid = machine["machineId"]?.text
                let host = machine["hostname"]?.text ?? "Host"
                let plugins = machine["plugins"]?.array ?? []
                Section(host) {
                    ForEach(Array(plugins.enumerated()), id: \.offset) { _, pl in
                        let pid = pl["id"]?.text ?? ""
                        let enabled = pl["enabled"]?.bool ?? false
                        Toggle(isOn: Binding(get: { enabled }, set: { val in
                            Task { await vm.togglePlugin(machineId: mid, pluginId: pid, enabled: val) }
                        })) {
                            VStack(alignment: .leading) {
                                Text(pl["name"]?.text ?? pid)
                                if let desc = pl["description"]?.text {
                                    Text(desc).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                        .toggleStyle(RokBotMonochromeToggleStyle())
                    }
                }
            }

            if !vm.marketplaceItems.isEmpty {
                Section(L10n.t("插件市场", "Marketplace")) {
                    ForEach(Array(vm.marketplaceItems.enumerated()), id: \.offset) { _, item in
                        let pid = item["id"]?.text ?? ""
                        HStack {
                            VStack(alignment: .leading) {
                                Text(item["name"]?.text ?? pid)
                                if let desc = item["description"]?.text {
                                    Text(desc).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            Button(L10n.t("安装", "Install")) {
                                Task { await vm.installPlugin(pluginId: pid) }
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
            }
        }
        .navigationTitle(L10n.t("插件", "Plugins"))
        .task { await vm.loadPlugins() }
    }
}

private struct ProactiveSettingsView: View {
    let session: AppSessionViewModel
    @State private var enabled = false
    @State private var saving = false
    @State private var errorMessage: String? = nil

    var body: some View {
        Form {
            if let errorMessage {
                Text(errorMessage).foregroundStyle(.red).font(.caption)
            }
            Toggle(L10n.t("启用主动互动", "Enable proactive interaction"), isOn: Binding(
                get: { enabled },
                set: { val in
                    let prev = enabled
                    enabled = val
                    saving = true
                    errorMessage = nil
                    Task {
                        defer { saving = false }
                        do {
                            _ = try await session.http.sendJSON("PUT", path: "/local/proactive/settings", body: .object(["enabled": .bool(val)]))
                            RokBotHaptics.confirm()
                        } catch {
                            enabled = prev
                            RokBotHaptics.reject()
                            errorMessage = error.localizedDescription
                        }
                    }
                }
            ))
            .toggleStyle(RokBotMonochromeToggleStyle())
            .disabled(saving)
        }
        .navigationTitle(L10n.t("主动互动", "Proactive"))
        .task {
            if let res = try? await session.http.getJSON("/local/proactive/settings") {
                enabled = res["enabled"]?.bool ?? false
            }
        }
    }
}

private struct MigrateSettingsView: View {
    let session: AppSessionViewModel
    @State private var statusText = ""

    var body: some View {
        List {
            Text(statusText.isEmpty ? L10n.t("在 Host 管理后台生成导入包后，可在此同步记忆。", "Import memory packages from your Host.") : statusText)
                .font(.subheadline)
        }
        .navigationTitle(L10n.t("导入记忆", "Import memory"))
        .task {
            if let res = try? await session.http.getJSON("/local/migrate"),
               let data = try? res.encoded(),
               let s = String(data: data, encoding: .utf8) {
                statusText = s
            }
        }
    }
}

private struct ConnectionSettingsView: View {
    @Bindable var session: AppSessionViewModel
    let onRevoked: () -> Void
    @State private var showRevokeConfirm = false
    @State private var revokeError: String? = nil
    @State private var revoking = false
    @State private var showChangePassword = false

    var body: some View {
        Form {
            Section(L10n.t("连接状态", "Connection")) {
                LabeledContent("Host", value: session.hostProfile?.gatewayUrl ?? "-")
                LabeledContent(L10n.t("链路", "Route"), value: session.routeMode ?? "direct")
                LabeledContent(L10n.t("实时流", "Stream"), value: session.connectionState.rawValue)
                LabeledContent(L10n.t("设备 ID", "Device ID"), value: session.hostProfile?.deviceId ?? "-")
            }
            Section(L10n.t("账号安全", "Security")) {
                Button(L10n.t("修改密码", "Change Password")) {
                    showChangePassword = true
                }
            }
            Section {
                Button(L10n.t("撤销本设备", "Revoke this device"), role: .destructive) {
                    showRevokeConfirm = true
                }
                .disabled(revoking)
            }
        }
        .navigationTitle(L10n.t("连接与设备", "Connection"))
        .sheet(isPresented: $showChangePassword) {
            ChangePasswordSheet(session: session)
        }
        .alert(L10n.t("撤销本设备？", "Revoke this device?"), isPresented: $showRevokeConfirm) {
            Button(L10n.t("撤销", "Revoke"), role: .destructive) {
                Task { await attemptRevoke() }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        } message: {
            Text(L10n.t("将向 Host 申请立即注销设备令牌，注销后需重新登录。", "Requests the Host to invalidate this device token immediately. You'll need to sign in again."))
        }
        .alert(
            L10n.t("无法通知 Host 撤销设备", "Could not revoke on Host"),
            isPresented: Binding(get: { revokeError != nil }, set: { if !$0 { revokeError = nil } })
        ) {
            Button(L10n.t("重试", "Retry")) {
                revokeError = nil
                Task { await attemptRevoke() }
            }
            Button(L10n.t("仅清除本地", "Clear locally"), role: .destructive) {
                revokeError = nil
                Task {
                    await session.signOut(revokeOnHost: false)
                    onRevoked()
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) { revokeError = nil }
        } message: {
            Text(revokeError ?? "")
        }
    }

    private func attemptRevoke() async {
        revoking = true
        defer { revoking = false }
        do {
            try await session.http.revokeThisDevice()
            await session.signOut(revokeOnHost: false)
            RokBotHaptics.confirm()
            onRevoked()
        } catch {
            RokBotHaptics.reject()
            revokeError = error.localizedDescription
        }
    }
}

private struct UpdatesSettingsView: View {
    let session: AppSessionViewModel
    @State private var hostVersion = "-"
    @State private var latestVersion = "-"

    var body: some View {
        Form {
            LabeledContent(L10n.t("Host 版本", "Host version"), value: hostVersion)
            LabeledContent(L10n.t("最新版本", "Latest version"), value: latestVersion)
        }
        .navigationTitle(L10n.t("更新", "Updates"))
        .task {
            if let st = try? await session.http.getHostStatus() {
                hostVersion = st["hostVersion"]?.text ?? "-"
                latestVersion = st["latestHostVersion"]?.text ?? hostVersion
            }
        }
    }
}

struct AboutSettingsView: View {
    let session: AppSessionViewModel
    var onReplayOnboarding: (() -> Void)? = nil

    var body: some View {
        Form {
            Section {
                LabeledContent(L10n.t("应用", "App"), value: "RokBot Native (iOS)")
                LabeledContent("Bundle ID", value: "dev.rokbot.app")
                LabeledContent(L10n.t("版本", "Version"), value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1.0")
                LabeledContent(L10n.t("架构", "Architecture"), value: "Cleanroom Swift 6 + SwiftUI")
            }

            if session.isPaired {
                Section {
                    Button {
                        RokBotHaptics.lightClick()
                        onReplayOnboarding?()
                        session.replayOnboarding()
                    } label: {
                        Label(L10n.t("重新查看新手引导", "Replay Onboarding Tour"), systemImage: "sparkles.rectangle.stack")
                    }
                }
            }
        }
        .navigationTitle(L10n.t("关于", "About"))
    }
}
