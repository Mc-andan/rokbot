import AVFoundation
import Charts
import RokBotCore
import SwiftUI

struct SettingsView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var vm: SettingsViewModel
    @State private var path: [SettingsPage] = []
    @State private var highlightedAnchor: String?

    init(session: AppSessionViewModel) {
        self.session = session
        _vm = State(initialValue: SettingsViewModel(session: session))
    }

    enum SettingsPage: String, Hashable {
        case account, usage, plugins, connectors, avatarStyle, computers, migrate, models, suggestions, proactive, notifications, appearance, language, context, library, connection, updates, about
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack(path: $path) {
            VStack(spacing: 0) {
                HStack {
                    CircleIconButton(systemName: "xmark", accessibilityLabel: L10n.t("关闭", "Close")) {
                        dismiss()
                    }
                    Spacer()
                    Text(L10n.t("设置", "Settings"))
                        .font(.system(size: RokBotType.headerTitleSize, weight: RokBotType.headerTitleWeight))
                        .foregroundStyle(p.textPrimary)
                    Spacer()
                    Spacer().frame(width: RokBotSize.circleButton)
                }
                .padding(.horizontal, RokBotPad.headerHorizontal)
                .padding(.vertical, RokBotPad.headerVertical)

                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            // 1. Account & Usage
                            RokBotCardGroup {
                                Button { path.append(.account) } label: {
                                    HStack(spacing: 12) {
                                        UserProfileAvatarView(name: vm.profileName, dataUrl: vm.profileAvatarDataUrl, size: RokBotSize.listAvatar)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(vm.profileName)
                                                .font(.system(size: RokBotType.listTitleSize, weight: .semibold))
                                                .foregroundStyle(p.textPrimary)
                                            Text("RokBot Host")
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                        }
                                        Spacer()
                                        ChevronGlyph()
                                    }
                                    .padding(.horizontal, 16)
                                    .padding(.vertical, 12)
                                }
                                .buttonStyle(.plain)
                                .id("account")
                                .background(highlightBg("account", palette: p))

                                RokBotDivider()

                                navRow(title: L10n.t("用量", "Usage"), icon: "chart.bar", palette: p) {
                                    path.append(.usage)
                                }
                                .id("usage")
                                .background(highlightBg("usage", palette: p))
                            }

                            // 2. Connect apps & Connectors
                            RokBotCardGroup {
                                Button { path.append(.connectors) } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(L10n.t("连接应用", "Connect apps"))
                                                .font(.system(size: RokBotType.navRowSize))
                                                .foregroundStyle(p.textPrimary)
                                            Text(L10n.t("MCP 连接器、OAuth 与 CUA 图形驱动", "MCP Connectors, OAuth & Desktop CUA"))
                                                .font(.system(size: 13))
                                                .foregroundStyle(p.textSecondary)
                                        }
                                        Spacer()
                                        ChevronGlyph()
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(minHeight: 58)
                                }
                                .buttonStyle(.plain)
                                .id("connectors")

                                RokBotDivider()

                                navRow(title: L10n.t("插件市场", "Plugins Marketplace"), icon: "puzzlepiece.extension", palette: p) {
                                    path.append(.plugins)
                                }
                                .id("plugins")
                            }

                            // 3. Bot
                            sectionLabel("Bot", palette: p)
                            RokBotCardGroup {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(L10n.t("自动设置时区", "Set time zone automatically"))
                                            .font(.system(size: RokBotType.navRowSize))
                                            .foregroundStyle(p.textPrimary)
                                        Spacer()
                                        Toggle("", isOn: Binding(
                                            get: { !vm.hostSettings.userTimeZoneOverride },
                                            set: { auto in Task { await vm.setAutoTimeZone(auto) } }
                                        ))
                                        .labelsHidden()
                                        .toggleStyle(RokBotToggleStyle())
                                    }
                                    Text(L10n.t("Bot 的电脑跟随本设备时区", "Your Bot's computer follows this device's time zone."))
                                        .font(.system(size: 13))
                                        .foregroundStyle(p.textSecondary)
                                }
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)

                                RokBotDivider()

                                HStack {
                                    Text(L10n.t("时区", "Time zone"))
                                        .font(.system(size: RokBotType.navRowSize))
                                        .foregroundStyle(vm.hostSettings.userTimeZoneOverride ? p.textPrimary : p.textMuted)
                                    Spacer()
                                    Text(vm.hostSettings.userTimeZone ?? TimeZone.current.identifier)
                                        .font(.system(size: 14))
                                        .foregroundStyle(p.textSecondary)
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)

                                RokBotDivider()

                                navRow(title: L10n.t("Bot 的电脑", "Bot computer"), icon: "desktopcomputer", palette: p) {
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
                                    icon: vm.canConfigureModel ? "cpu" : "lock",
                                    palette: p
                                ) {
                                    path.append(.models)
                                }
                                .id("model")

                                RokBotDivider()

                                navRow(title: L10n.t("输入建议", "Input suggestions"), icon: "sparkles", palette: p) {
                                    path.append(.suggestions)
                                }
                                .id("input-suggestions")

                                RokBotDivider()

                                navRow(title: L10n.t("主动互动", "Proactive interaction"), icon: "bolt", palette: p) {
                                    path.append(.proactive)
                                }
                                .id("proactive-interaction")

                                RokBotDivider()

                                HStack {
                                    Text(L10n.t("自动审查", "Auto review"))
                                        .font(.system(size: RokBotType.navRowSize))
                                        .foregroundStyle(p.textPrimary)
                                    Spacer()
                                    Toggle("", isOn: Binding(
                                        get: { vm.hostSettings.autoReviewEnabled },
                                        set: { val in Task { await vm.setAutoReviewEnabled(val) } }
                                    ))
                                    .labelsHidden()
                                    .toggleStyle(RokBotToggleStyle())
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)

                                RokBotDivider()

                                Picker(L10n.t("本地工具权限", "Local tool permission"), selection: Binding(
                                    get: { vm.hostSettings.localToolPermission },
                                    set: { val in Task { await vm.setLocalToolPermission(val) } }
                                )) {
                                    Text(L10n.t("始终询问", "Ask")).tag("ask")
                                    Text(L10n.t("始终允许", "Always")).tag("always")
                                    Text(L10n.t("从不", "Never")).tag("never")
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)
                            }

                            // 5. Notifications & Sounds
                            sectionLabel(L10n.t("通知", "Notifications"), palette: p)
                            RokBotCardGroup {
                                HStack {
                                    Text(L10n.t("通知", "Notifications"))
                                        .font(.system(size: RokBotType.navRowSize))
                                        .foregroundStyle(p.textPrimary)
                                    Spacer()
                                    Toggle("", isOn: Binding(
                                        get: { vm.hostSettings.notificationsEnabled },
                                        set: { val in Task { await vm.setNotificationsEnabled(val) } }
                                    ))
                                    .labelsHidden()
                                    .toggleStyle(RokBotToggleStyle())
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)
                                .id("notifications")

                                RokBotDivider()

                                Picker(L10n.t("通知频率", "Frequency"), selection: Binding(
                                    get: { vm.notificationFrequency },
                                    set: { val in Task { await vm.setNotificationFrequency(val) } }
                                )) {
                                    Text(L10n.t("每条回复", "Every reply")).tag("every-reply")
                                    Text(L10n.t("仅任务完成", "Task complete only")).tag("task-complete")
                                }
                                .padding(.horizontal, 16)
                                .frame(minHeight: RokBotSize.rowMin)

                                RokBotDivider()

                                navRow(title: L10n.t("提示音与推送", "Sounds & Push"), icon: "speaker.wave.2", palette: p) {
                                    path.append(.notifications)
                                }
                            }

                            // 6. Appearance, Bot Icon Style & Language
                            sectionLabel(L10n.t("外观", "Appearance"), palette: p)
                            RokBotCardGroup {
                                Button { path.append(.avatarStyle) } label: {
                                    HStack(spacing: 12) {
                                        RokBotLivingAvatar(
                                            style: session.globalAvatarStyle,
                                            seed: "settings-preview",
                                            name: "RokBot",
                                            size: 28,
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

                                RokBotDivider()

                                navRow(title: L10n.t("外观", "Appearance"), trailing: session.appearance.displayName, palette: p) {
                                    path.append(.appearance)
                                }
                                RokBotDivider()
                                navRow(title: L10n.t("语言", "Language"), trailing: session.language.displayName, palette: p) {
                                    path.append(.language)
                                }
                            }

                            // 7. System
                            sectionLabel(L10n.t("系统", "System"), palette: p)
                            RokBotCardGroup {
                                navRow(title: L10n.t("连接", "Connection"), trailing: session.routeMode ?? "direct", palette: p) {
                                    path.append(.connection)
                                }
                                .id("connection")
                                RokBotDivider()
                                navRow(title: L10n.t("更新", "Updates"), palette: p) {
                                    path.append(.updates)
                                }
                                .id("updates")
                                RokBotDivider()
                                navRow(title: L10n.t("关于", "About"), palette: p) {
                                    path.append(.about)
                                }
                                .id("about")
                                RokBotDivider()
                                Button {
                                    Task {
                                        await session.signOut(revokeOnHost: false)
                                        dismiss()
                                    }
                                } label: {
                                    HStack {
                                        Text(L10n.t("退出登录", "Sign out"))
                                            .font(.system(size: RokBotType.navRowSize, weight: .medium))
                                            .foregroundStyle(p.danger)
                                        Spacer()
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(minHeight: RokBotSize.rowMin)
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
            }
            .background(p.bgPaper.ignoresSafeArea())
            .navigationBarHidden(true)
            .task { await vm.loadMain() }
            .navigationDestination(for: SettingsPage.self) { page in
                destination(for: page)
            }
        }
    }

    @ViewBuilder
    private func destination(for page: SettingsPage) -> some View {
        switch page {
        case .account: AccountSettingsView(vm: vm)
        case .usage: UsageSettingsView(vm: vm)
        case .plugins: PluginsSettingsView(vm: vm)
        case .connectors: ConnectorsView(session: session, embeddedInNavigation: true)
        case .avatarStyle: AvatarStyleView(session: session)
        case .computers: ComputersSettingsView(vm: vm, session: session)
        case .library: GlobalLibrarySettingsView(session: session)
        case .context: GlobalContextSettingsView(vm: vm, session: session)
        case .migrate: MigrateSettingsView(session: session)
        case .models: ModelsSettingsView(vm: vm)
        case .suggestions: SuggestionsSettingsView(vm: vm)
        case .proactive: ProactiveSettingsView(session: session)
        case .notifications: NotificationSoundsView(session: session)
        case .appearance: AppearanceSettingsView(session: session)
        case .language: LanguageSettingsView(session: session)
        case .connection: ConnectionSettingsView(session: session) { dismiss() }
        case .updates: UpdatesSettingsView(session: session)
        case .about: AboutSettingsView(session: session)
        }
    }

    private func highlightBg(_ anchor: String, palette p: RokBotPalette) -> Color {
        highlightedAnchor == anchor ? p.blueAccent.opacity(0.12) : Color.clear
    }

    private func sectionLabel(_ title: String, palette p: RokBotPalette) -> some View {
        Text(title)
            .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
            .foregroundStyle(p.textSecondary)
            .padding(.leading, 6)
            .padding(.top, 6)
    }

    private func navRow(title: String, icon: String? = nil, trailing: String? = nil, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if let icon {
                    Image(systemName: icon)
                        .font(.system(size: 16))
                        .foregroundStyle(p.textSecondary)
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
                ChevronGlyph()
            }
            .padding(.horizontal, 16)
            .frame(minHeight: RokBotSize.rowMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Sub-Pages

private struct AppearanceSettingsView: View {
    @Bindable var session: AppSessionViewModel

    var body: some View {
        List {
            ForEach(AppAppearance.allCases) { item in
                Button {
                    session.setAppearance(item)
                } label: {
                    HStack {
                        Text(item.displayName)
                        Spacer()
                        if session.appearance == item {
                            Image(systemName: "checkmark")
                        }
                    }
                }
            }
        }
        .navigationTitle(L10n.t("外观", "Appearance"))
    }
}

private struct LanguageSettingsView: View {
    @Bindable var session: AppSessionViewModel

    var body: some View {
        List {
            ForEach(AppLanguage.allCases) { item in
                Button {
                    session.setLanguage(item)
                } label: {
                    HStack {
                        Text(item.displayName)
                        Spacer()
                        if session.language == item {
                            Image(systemName: "checkmark")
                        }
                    }
                }
            }
        }
        .navigationTitle(L10n.t("语言", "Language"))
    }
}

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
    @State private var adminPassword = ""
    @State private var needsStepUp = false
    @State private var testOutput: String?
    @State private var error: String?

    var body: some View {
        List {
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
                            Task { try? await vm.setDefaultModelRoute(profileId: id) }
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
                            testOutput = try? await vm.testModel(profileId: defaultProfile)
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
        .task { await load() }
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
                    Text("\(used) / \(win)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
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

private struct ConnectorsSettingsView: View {
    @Bindable var vm: SettingsViewModel

    var body: some View {
        List {
            if vm.connectors.isEmpty {
                ContentUnavailableView(L10n.t("暂无 MCP 连接器", "No connectors"), systemImage: "link")
            } else {
                ForEach(Array(vm.connectors.enumerated()), id: \.offset) { _, item in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(item["name"]?.text ?? item["id"]?.text ?? "Connector")
                            if let url = item["url"]?.text {
                                Text(url).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        Text(item["status"]?.text ?? ((item["connected"]?.bool ?? false) ? "connected" : "disconnected"))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle(L10n.t("连接器", "Connectors"))
        .task { await vm.loadConnectors() }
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
                        .toggleStyle(RokBotToggleStyle())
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

private struct AccountSettingsView: View {
    @Bindable var vm: SettingsViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        Form {
            TextField(L10n.t("显示名称", "Display name"), text: $name)
            Button(L10n.t("保存", "Save")) {
                Task {
                    try? await vm.saveProfile(displayName: name)
                    dismiss()
                }
            }
        }
        .navigationTitle(L10n.t("账号", "Account"))
        .onAppear { name = vm.profileName }
    }
}

private struct SuggestionsSettingsView: View {
    @Bindable var vm: SettingsViewModel
    @State private var newPhrase = ""

    var body: some View {
        List {
            Section(L10n.t("常用语", "Quick phrases")) {
                HStack {
                    TextField(L10n.t("新增常用语…", "Add quick phrase…"), text: $newPhrase)
                    Button(L10n.t("添加", "Add")) {
                        let t = newPhrase
                        newPhrase = ""
                        Task { await vm.addPhrase(t) }
                    }
                }
                ForEach(Array(vm.quickPhrases.enumerated()), id: \.offset) { _, phrase in
                    Text(phrase["text"]?.text ?? "")
                        .swipeActions {
                            if let id = phrase["id"]?.text {
                                Button(L10n.t("删除", "Delete"), role: .destructive) {
                                    Task { await vm.deletePhrase(id: id) }
                                }
                            }
                        }
                }
            }
        }
        .navigationTitle(L10n.t("输入建议", "Input suggestions"))
        .task { await vm.loadSuggestionsConfig() }
    }
}

private struct ProactiveSettingsView: View {
    let session: AppSessionViewModel
    @State private var enabled = false

    var body: some View {
        Form {
            Toggle(L10n.t("启用主动互动", "Enable proactive interaction"), isOn: $enabled)
                .toggleStyle(RokBotToggleStyle())
                .onChange(of: enabled) { _, val in
                    Task {
                        _ = try? await session.http.sendJSON("PUT", path: "/local/proactive/settings", body: .object(["enabled": .bool(val)]))
                    }
                }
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

private struct NotificationSoundsView: View {
    let session: AppSessionViewModel
    @State private var player: AVAudioPlayer?
    private let sounds = [
        ("ping-1-open-blip", "Open Blip"),
        ("ping-2-tick", "Tick"),
        ("ping-3-double-tick", "Double Tick"),
        ("ping-4-chime-a", "Chime A"),
        ("ping-5-chime-b", "Chime B"),
    ]

    var body: some View {
        List {
            Section(L10n.t("提示音试听", "Notification sounds")) {
                ForEach(sounds, id: \.0) { file, title in
                    Button {
                        playBundledSound(named: file)
                    } label: {
                        HStack {
                            Image(systemName: "play.circle")
                            Text(title)
                        }
                    }
                }
            }
            Section(L10n.t("推送测试", "Push test")) {
                Button(L10n.t("发送测试通知", "Send test notification")) {
                    Task {
                        _ = try? await session.http.sendJSON("POST", path: "/local/device/push/test", body: .object(["bypassForeground": .bool(true)]))
                        session.showToast(L10n.t("已发送测试推送", "Test notification sent"))
                    }
                }
            }
        }
        .navigationTitle(L10n.t("提示音与推送", "Sounds & Push"))
    }

    private func playBundledSound(named name: String) {
        guard let url = Bundle.main.url(forResource: name, withExtension: "wav") else { return }
        player = try? AVAudioPlayer(contentsOf: url)
        player?.play()
    }
}

private struct ConnectionSettingsView: View {
    @Bindable var session: AppSessionViewModel
    let onRevoked: () -> Void

    var body: some View {
        Form {
            Section(L10n.t("连接状态", "Connection")) {
                LabeledContent("Host", value: session.hostProfile?.gatewayUrl ?? "-")
                LabeledContent(L10n.t("链路", "Route"), value: session.routeMode ?? "direct")
                LabeledContent(L10n.t("实时流", "Stream"), value: session.connectionState.rawValue)
                LabeledContent(L10n.t("设备 ID", "Device ID"), value: session.hostProfile?.deviceId ?? "-")
            }
            Section {
                Button(L10n.t("撤销本设备", "Revoke this device"), role: .destructive) {
                    Task {
                        await session.signOut(revokeOnHost: true)
                        onRevoked()
                    }
                }
            }
        }
        .navigationTitle(L10n.t("连接", "Connection"))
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

    var body: some View {
        Form {
            LabeledContent(L10n.t("应用", "App"), value: "RokBot Native (iOS)")
            LabeledContent("Bundle ID", value: "dev.rokbot.app")
            LabeledContent(L10n.t("版本", "Version"), value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1.0")
            LabeledContent(L10n.t("架构", "Architecture"), value: "Cleanroom Swift 6 + SwiftUI")
        }
        .navigationTitle(L10n.t("关于", "About"))
    }
}
