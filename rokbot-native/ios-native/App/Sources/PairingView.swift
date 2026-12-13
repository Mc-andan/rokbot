import Network
import RokBotCore
import SwiftUI
import UIKit

// MARK: - Multi-Account Local Store (Metadata in UserDefaults, Tokens in SecretStore)

private struct SavedAccountEntry: Codable, Identifiable, Equatable {
    var id: String
    var hostUrl: String
    var username: String
    var displayName: String
    var customLabel: String
    var role: String
    var deviceId: String
    var updatedAtMs: Double

    var effectiveTitle: String {
        let trimmedLabel = customLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedLabel.isEmpty { return trimmedLabel }
        let trimmedName = displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedName.isEmpty { return trimmedName }
        if !username.isEmpty { return username }
        return URL(string: hostUrl)?.host ?? hostUrl
    }

    var metaLine: String {
        var parts: [String] = []
        if !username.isEmpty { parts.append("@\(username)") }
        parts.append(hostUrl)
        return parts.joined(separator: " · ")
    }
}

private enum SavedAccountsStore {
    private static let defaultsKey = "rokbot.savedAccounts.v1"

    static func tokenKey(for id: String) -> String {
        "saved-account:\(id)"
    }

    static func makeId(hostUrl: String, username: String) -> String {
        let cleanHost = hostUrl.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let cleanUser = username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return "\(cleanUser)@\(cleanHost)"
    }

    static func load() -> [SavedAccountEntry] {
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let list = try? JSONDecoder().decode([SavedAccountEntry].self, from: data) else {
            return []
        }
        return list.sorted { $0.updatedAtMs > $1.updatedAtMs }
    }

    static func save(_ list: [SavedAccountEntry]) {
        if let data = try? JSONEncoder().encode(list) {
            UserDefaults.standard.set(data, forKey: defaultsKey)
        }
    }

    static func upsert(
        hostUrl: String,
        username: String,
        displayName: String,
        role: String,
        deviceId: String,
        token: String?,
        secrets: any SecretStore
    ) -> [SavedAccountEntry] {
        let id = makeId(hostUrl: hostUrl, username: username)
        var list = load()
        let existingLabel = list.first(where: { $0.id == id })?.customLabel ?? ""
        list.removeAll { $0.id == id }
        let entry = SavedAccountEntry(
            id: id,
            hostUrl: hostUrl,
            username: username,
            displayName: displayName,
            customLabel: existingLabel,
            role: role,
            deviceId: deviceId,
            updatedAtMs: Date().timeIntervalSince1970 * 1000
        )
        list.insert(entry, at: 0)
        save(list)
        if let token, !token.isEmpty {
            try? secrets.saveSecret(token, forAccount: tokenKey(for: id))
        }
        return list
    }

    static func rename(id: String, newLabel: String) -> [SavedAccountEntry] {
        var list = load()
        if let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx].customLabel = newLabel.trimmingCharacters(in: .whitespacesAndNewlines)
            save(list)
        }
        return list
    }

    static func remove(id: String, secrets: any SecretStore) -> [SavedAccountEntry] {
        var list = load()
        list.removeAll { $0.id == id }
        save(list)
        try? secrets.deleteSecret(forAccount: tokenKey(for: id))
        return list
    }
}

// MARK: - PairingView

struct PairingView: View {
    @Bindable var session: AppSessionViewModel
    var isModal: Bool = false
    var onDismissModal: (() -> Void)? = nil

    @Environment(\.colorScheme) private var scheme
    @Environment(\.dismiss) private var dismiss

    @State private var showWelcome: Bool = true
    @State private var showPairingForm: Bool = true
    @State private var keepPreviousAccount: Bool = false
    @State private var hostURL: String = "http://127.0.0.1:18990"
    @State private var username: String = "admin"
    @State private var password: String = ""
    @State private var showPassword: Bool = false
    @State private var isTailcat: Bool = false
    @State private var isConnecting: Bool = false
    @State private var isProbing: Bool = false
    @State private var probeOk: Bool? = nil
    @State private var probeLabel: String? = nil
    @State private var errorText: String? = nil
    @State private var showDevOptions: Bool = false
    @State private var discoveredHosts: [DiscoveredLanHost] = []
    @State private var logoState: RokBotLogoState = .idle

    // Multi-account state
    @State private var savedAccounts: [SavedAccountEntry] = []
    @State private var pendingSwitchAccount: SavedAccountEntry? = nil
    @State private var isSwitchingAccount: Bool = false
    @State private var renamingAccount: SavedAccountEntry? = nil
    @State private var renameDraft: String = ""
    @State private var removingAccount: SavedAccountEntry? = nil
    @State private var showDisconnectConfirm: Bool = false
    @State private var showChangePassword: Bool = false

    @State private var lanScanner = LanHostScanner()

    init(session: AppSessionViewModel, isModal: Bool = false, onDismissModal: (() -> Void)? = nil) {
        self.session = session
        self.isModal = isModal
        self.onDismissModal = onDismissModal
        _showWelcome = State(initialValue: !session.isPaired && !isModal && session.pendingConnectParams == nil)
        _showPairingForm = State(initialValue: !session.isPaired)
        if let existingUrl = session.hostProfile?.gatewayUrl, !existingUrl.isEmpty {
            _hostURL = State(initialValue: existingUrl)
        }
    }

    private func isCurrentAccount(_ entry: SavedAccountEntry) -> Bool {
        guard session.isPaired, let currentUrl = session.hostProfile?.gatewayUrl else { return false }
        let currentUser = session.hostProfile?.user?.username ?? ""
        return SavedAccountsStore.makeId(hostUrl: currentUrl, username: currentUser) == entry.id
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack {
            p.bgPaper.ignoresSafeArea()
            RadialGradient(
                colors: [
                    Color(rokHex: "#1084FE").opacity(scheme == .dark ? 0.14 : 0.08),
                    Color(rokHex: "#06B6D4").opacity(scheme == .dark ? 0.08 : 0.04),
                    Color.clear,
                ],
                center: .top,
                startRadius: 20,
                endRadius: 460
            )
            .ignoresSafeArea()

            if showWelcome && !session.isPaired && !isModal {
                WelcomeView(session: session) {
                    withAnimation(.spring(response: 0.42, dampingFraction: 0.86)) {
                        showWelcome = false
                    }
                }
                .transition(.asymmetric(
                    insertion: .opacity.combined(with: .move(edge: .leading)),
                    removal: .opacity.combined(with: .move(edge: .leading))
                ))
            } else {
                ScrollView {
                    VStack(spacing: 16) {
                        // Top bar: Optional Back/Close + Language + Theme
                        HStack {
                            if isModal {
                                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                                    if let onDismissModal { onDismissModal() } else { dismiss() }
                                }
                            } else if session.isPaired && showPairingForm {
                                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                                    keepPreviousAccount = false
                                    showPairingForm = false
                                }
                            } else if !session.isPaired {
                                CircleIconButton(systemName: "chevron.left", accessibilityLabel: L10n.t("返回", "Back")) {
                                    withAnimation(.spring(response: 0.42, dampingFraction: 0.86)) {
                                        showWelcome = true
                                    }
                                }
                            }
                            Spacer()
                            Button {
                                RokBotHaptics.tick()
                                session.setLanguage(L10n.isChinese ? .en : .zh)
                            } label: {
                                Text(L10n.isChinese ? "中 / EN" : "EN / 中")
                                    .font(.system(size: 13, weight: .semibold))
                                    .foregroundStyle(p.textPrimary)
                                    .padding(.horizontal, 12)
                                    .frame(height: 36)
                                    .background(p.bgCard)
                                    .clipShape(Capsule())
                                    .overlay(Capsule().stroke(p.border, lineWidth: RokBotSize.border))
                            }
                            .buttonStyle(.plain)

                            CircleIconButton(
                                systemName: scheme == .dark ? "moon.fill" : "sun.max",
                                accessibilityLabel: L10n.t("切换主题", "Toggle theme")
                            ) {
                                session.setAppearance(scheme == .dark ? .light : .dark)
                            }
                        }

                        if session.isPaired && !showPairingForm {
                            connectedDiagnosticsCard(palette: p)
                                .frame(maxWidth: 460)
                        } else {
                            pairingFormCard(palette: p)
                                .frame(maxWidth: 460)
                        }

                        // Saved Accounts & Connections Multi-Account Switcher
                        if !savedAccounts.isEmpty {
                            savedAccountsSection(palette: p)
                                .frame(maxWidth: 460)
                        }

                        Button {
                            session.isAboutOnlyPresented = true
                        } label: {
                            Text(L10n.t("关于 RokBot", "About RokBot"))
                                .font(.system(size: 13))
                                .foregroundStyle(p.textSecondary)
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 4)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 16)
                }
                .scrollDismissesKeyboard(.interactively)
                .transition(.asymmetric(
                    insertion: .opacity.combined(with: .move(edge: .trailing)),
                    removal: .opacity.combined(with: .move(edge: .trailing))
                ))
            }
        }
        .onAppear {
            applyPendingDeepLink()
            savedAccounts = SavedAccountsStore.load()
            if session.isPaired {
                Task { await syncCurrentAccountToStore() }
            }
            lanScanner.start { hosts in
                discoveredHosts = hosts
            }
            if showPairingForm {
                Task { await probeHost() }
            }
        }
        .onDisappear {
            lanScanner.stop()
        }
        .onChange(of: session.pendingConnectParams) { _, _ in
            applyPendingDeepLink()
        }
        .sheet(isPresented: $session.isAboutOnlyPresented) {
            NavigationStack {
                AboutSettingsView(session: session)
            }
        }
        .sheet(isPresented: $showChangePassword) {
            ChangePasswordSheet(session: session)
        }
        // Switch Account Confirmation Alert
        .alert(
            L10n.t("切换账号？", "Switch account?"),
            isPresented: Binding(get: { pendingSwitchAccount != nil }, set: { if !$0 && !isSwitchingAccount { pendingSwitchAccount = nil } })
        ) {
            Button(L10n.t("切换", "Switch")) {
                if let entry = pendingSwitchAccount {
                    Task { await switchToAccount(entry) }
                }
            }
            .disabled(isSwitchingAccount)
            Button(L10n.t("取消", "Cancel"), role: .cancel) {
                pendingSwitchAccount = nil
            }
        } message: {
            if let entry = pendingSwitchAccount {
                Text(L10n.t(
                    "将切换到「\(entry.effectiveTitle)」（\(entry.metaLine)）。当前账号凭证将保留在已保存列表中。",
                    "Switch to \"\(entry.effectiveTitle)\" (\(entry.metaLine))? Your current account stays saved."
                ))
            }
        }
        // Rename Account Sheet
        .sheet(item: $renamingAccount) { entry in
            NavigationStack {
                VStack(alignment: .leading, spacing: 12) {
                    TextField(
                        L10n.t("留空则恢复默认名称", "Leave blank to use default name"),
                        text: Binding(
                            get: { renameDraft },
                            set: { renameDraft = String($0.prefix(60)) }
                        )
                    )
                    .font(.system(size: 15))
                    .padding(12)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous).stroke(p.border, lineWidth: 1))

                    Spacer()
                }
                .padding(16)
                .background(p.bgPaper.ignoresSafeArea())
                .navigationTitle(L10n.t("重命名账号", "Rename Account"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(L10n.t("取消", "Cancel")) { renamingAccount = nil }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button(L10n.t("保存", "Save")) {
                            savedAccounts = SavedAccountsStore.rename(id: entry.id, newLabel: renameDraft)
                            renamingAccount = nil
                            RokBotHaptics.confirm()
                            session.showToast(L10n.t("已更新名称", "Name updated"))
                        }
                    }
                }
            }
            .presentationDetents([.height(210)])
        }
        // Remove Saved Account Confirmation Alert
        .alert(
            L10n.t("移除已保存账号？", "Remove saved account?"),
            isPresented: Binding(get: { removingAccount != nil }, set: { if !$0 { removingAccount = nil } })
        ) {
            Button(L10n.t("移除", "Remove"), role: .destructive) {
                if let entry = removingAccount {
                    savedAccounts = SavedAccountsStore.remove(id: entry.id, secrets: session.secrets)
                    removingAccount = nil
                    RokBotHaptics.confirm()
                    session.showToast(L10n.t("已移除", "Removed"))
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {
                removingAccount = nil
            }
        } message: {
            if let entry = removingAccount {
                Text(L10n.t(
                    "将从本设备移除「\(entry.effectiveTitle)」的本地登录凭证。",
                    "Removes the locally saved credentials for \"\(entry.effectiveTitle)\" from this device."
                ))
            }
        }
        // Disconnect Current Session Confirmation Alert
        .alert(L10n.t("退出当前设备会话？", "Disconnect this device?"), isPresented: $showDisconnectConfirm) {
            Button(L10n.t("退出连接", "Disconnect"), role: .destructive) {
                Task {
                    await session.signOut(revokeOnHost: false)
                    showPairingForm = true
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {}
        } message: {
            Text(L10n.t("将清除当前活跃会话，已保存的其他账号仍可一键切换。", "Clears the active session. Saved accounts remain available to switch back."))
        }
    }

    // MARK: - Connected Diagnostics Card

    private func connectedDiagnosticsCard(palette p: RokBotPalette) -> some View {
        let displayName = session.profileDisplayName
            ?? session.hostProfile?.user?.displayName
            ?? session.hostProfile?.user?.username
            ?? "RokBot Host"
        let role = session.hostProfile?.user?.role ?? ""
        let user = session.hostProfile?.user?.username ?? ""
        let gateway = session.hostProfile?.gatewayUrl ?? ""
        let deviceId = session.hostProfile?.deviceId ?? ""

        return RokBotCardGroup {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 12) {
                    RokBotLivingLogo(state: .idle, size: 42)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(displayName)
                                .font(.system(size: 18, weight: .bold))
                                .foregroundStyle(p.textPrimary)
                                .lineLimit(1)
                            if !role.isEmpty {
                                let isAdmin = role.lowercased() == "admin"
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
                        let meta = [user.isEmpty ? nil : "@\(user)", gateway.isEmpty ? nil : gateway, session.routeMode?.uppercased()].compactMap { $0 }.joined(separator: " · ")
                        Text(meta)
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(1)
                    }
                    Spacer()
                }
                if !deviceId.isEmpty {
                    Text("\(L10n.t("设备 ID：", "Device ID: "))\(deviceId)")
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(p.textMuted)
                }
            }
            .padding(16)

            RokBotDivider()

            cardActionRow(
                icon: "person.badge.plus",
                title: L10n.t("登录其他账号", "Sign in another account"),
                subtitle: L10n.t("保留当前账号，随时一键切换", "Keep current account saved for quick switching"),
                palette: p
            ) {
                keepPreviousAccount = true
                username = ""
                password = ""
                errorText = nil
                logoState = .idle
                showPairingForm = true
            }

            RokBotDivider()

            cardActionRow(
                icon: "key",
                title: L10n.t("修改密码", "Change Password"),
                palette: p
            ) {
                showChangePassword = true
            }

            RokBotDivider()

            cardActionRow(
                icon: "pencil",
                title: L10n.t("编辑 Host 连接", "Edit Host Connection"),
                palette: p
            ) {
                keepPreviousAccount = false
                if let url = session.hostProfile?.gatewayUrl { hostURL = url }
                if let u = session.hostProfile?.user?.username { username = u }
                password = ""
                errorText = nil
                showPairingForm = true
            }

            RokBotDivider()

            Button {
                showDisconnectConfirm = true
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "link.badge.plus")
                        .font(.system(size: 16))
                        .foregroundStyle(p.danger)
                        .frame(width: 24)
                    Text(L10n.t("断开当前连接", "Disconnect"))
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

    private func cardActionRow(
        icon: String,
        title: String,
        subtitle: String? = nil,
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
                    .frame(width: 24)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: RokBotType.navRowSize))
                        .foregroundStyle(p.textPrimary)
                    if let subtitle {
                        Text(subtitle)
                            .font(.system(size: 12.5))
                            .foregroundStyle(p.textSecondary)
                    }
                }
                Spacer()
                ChevronGlyph()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, subtitle == nil ? 0 : 10)
            .frame(minHeight: RokBotSize.rowMin)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - Saved Accounts Section

    private func savedAccountsSection(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(L10n.t("已保存的账号与连接", "Saved Accounts & Connections"))
                    .font(.system(size: RokBotType.sectionLabelSize, weight: RokBotType.sectionLabelWeight))
                    .foregroundStyle(p.textSecondary)
                Spacer()
                if !showPairingForm {
                    Button {
                        RokBotHaptics.lightClick()
                        keepPreviousAccount = true
                        username = ""
                        password = ""
                        errorText = nil
                        logoState = .idle
                        showPairingForm = true
                    } label: {
                        Label(L10n.t("添加账号", "Add account"), systemImage: "plus")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(p.blueAccent)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 6)

            RokBotCardGroup {
                ForEach(Array(savedAccounts.enumerated()), id: \.element.id) { idx, entry in
                    if idx > 0 { RokBotDivider() }
                    let active = isCurrentAccount(entry)
                    HStack(spacing: 10) {
                        Button {
                            guard !active, !isSwitchingAccount else { return }
                            RokBotHaptics.tick()
                            pendingSwitchAccount = entry
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: active ? "checkmark.circle.fill" : "server.rack")
                                    .font(.system(size: 18))
                                    .foregroundStyle(active ? p.textPrimary : p.textSecondary)
                                    .frame(width: 24)

                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text(entry.effectiveTitle)
                                            .font(.system(size: 15, weight: .semibold))
                                            .foregroundStyle(p.textPrimary)
                                            .lineLimit(1)
                                        if active {
                                            Text(L10n.t("当前", "Active"))
                                                .font(.system(size: 10.5, weight: .semibold))
                                                .foregroundStyle(p.textPrimary)
                                                .padding(.horizontal, 7)
                                                .padding(.vertical, 2)
                                                .background(p.accent.opacity(0.12))
                                                .clipShape(Capsule())
                                                .overlay(Capsule().stroke(p.border, lineWidth: 0.8))
                                        }
                                    }
                                    Text(entry.metaLine)
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(p.textSecondary)
                                        .lineLimit(1)
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(active || isSwitchingAccount)

                        Button {
                            RokBotHaptics.lightClick()
                            renameDraft = entry.effectiveTitle
                            renamingAccount = entry
                        } label: {
                            Image(systemName: "pencil")
                                .font(.system(size: 15))
                                .foregroundStyle(p.textSecondary)
                                .frame(width: 36, height: 36)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(L10n.t("重命名", "Rename"))

                        if !active {
                            Button {
                                RokBotHaptics.lightClick()
                                removingAccount = entry
                            } label: {
                                Image(systemName: "trash")
                                    .font(.system(size: 15))
                                    .foregroundStyle(p.danger)
                                    .frame(width: 36, height: 36)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(L10n.t("移除账号", "Remove account"))
                        }
                    }
                    .padding(.leading, 14)
                    .padding(.trailing, 6)
                    .padding(.vertical, 10)
                }
            }
        }
    }

    // MARK: - Pairing Form Card

    private func pairingFormCard(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            if keepPreviousAccount && session.isPaired {
                HStack(spacing: 8) {
                    Image(systemName: "person.badge.plus")
                        .foregroundStyle(p.blueAccent)
                    Text(L10n.t("正在添加其他账号，当前账号凭证将保留。", "Adding another account — your current account stays saved."))
                        .font(.system(size: 12.5))
                        .foregroundStyle(p.textSecondary)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            // Living brand header
            VStack(spacing: 10) {
                RokBotLivingLogo(state: logoState, size: 76)

                Text("RokBot")
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundStyle(p.textPrimary)

                Text(L10n.t(
                    "使用管理员或成员账号密码登录 Host",
                    "Sign in to your RokBot Host with username and password"
                ))
                .font(.system(size: 14))
                .foregroundStyle(p.textSecondary)
                .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 4)

            // Host URL + live /health probe badge
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(L10n.t("Host 地址", "Host address"))
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(p.textSecondary)
                    Spacer()
                    healthBadge(palette: p)
                }

                HStack(spacing: 8) {
                    Image(systemName: "server.rack")
                        .font(.system(size: 14))
                        .foregroundStyle(p.textSecondary)
                    TextField("http://127.0.0.1:18990", text: $hostURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .font(.system(size: 14, design: .monospaced))
                        .foregroundStyle(p.textPrimary)
                        .onSubmit {
                            Task { await probeHost() }
                        }

                    Button {
                        pasteMagicLinkOrHost()
                    } label: {
                        Image(systemName: "doc.on.clipboard")
                            .font(.system(size: 14, weight: .medium))
                            .foregroundStyle(p.textSecondary)
                            .frame(width: 30, height: 30)
                            .background(p.bgCard)
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(L10n.t("粘贴地址或连接链接", "Paste URL or connect link"))
                }
                .padding(.horizontal, 12)
                .frame(height: 46)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous)
                        .stroke(p.borderSubtle, lineWidth: 1)
                )

                // Quick LAN discovery / Link paste chips
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        quickChip(icon: "link", title: L10n.t("粘贴链接", "Paste link"), palette: p) {
                            pasteMagicLinkOrHost()
                        }
                        quickChip(icon: "waveform.path.ecg", title: L10n.t("检测连通性", "Probe /health"), palette: p) {
                            Task { await probeHost() }
                        }
                        ForEach(discoveredHosts) { host in
                            quickChip(icon: "bonjour", title: host.displayName, palette: p) {
                                hostURL = host.urlString
                                Task { await probeHost() }
                            }
                        }
                    }
                }
            }

            // Username + Password Credentials (ONLY login mode)
            VStack(alignment: .leading, spacing: 10) {
                Text(L10n.t("账号", "Username"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(p.textSecondary)
                HStack(spacing: 8) {
                    Image(systemName: "person")
                        .font(.system(size: 14))
                        .foregroundStyle(p.textSecondary)
                    TextField(L10n.t("admin 或成员用户名", "admin or member username"), text: $username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.system(size: 15))
                        .foregroundStyle(p.textPrimary)
                }
                .padding(.horizontal, 14)
                .frame(height: 46)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous)
                        .stroke(p.borderSubtle, lineWidth: 1)
                )

                Text(L10n.t("密码", "Password"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(p.textSecondary)
                HStack(spacing: 8) {
                    Image(systemName: "lock")
                        .font(.system(size: 14))
                        .foregroundStyle(p.textSecondary)
                    Group {
                        if showPassword {
                            TextField("••••••••", text: $password)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                        } else {
                            SecureField("••••••••", text: $password)
                        }
                    }
                    .font(.system(size: 15))
                    .foregroundStyle(p.textPrimary)
                    .onSubmit {
                        if canSubmit {
                            Task { await signIn() }
                        }
                    }

                    Button {
                        showPassword.toggle()
                    } label: {
                        Image(systemName: showPassword ? "eye.slash" : "eye")
                            .font(.system(size: 14))
                            .foregroundStyle(p.textSecondary)
                            .frame(width: 30, height: 30)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(showPassword ? L10n.t("隐藏密码", "Hide password") : L10n.t("显示密码", "Show password"))
                }
                .padding(.horizontal, 14)
                .frame(height: 46)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous)
                        .stroke(p.borderSubtle, lineWidth: 1)
                )
            }

            if let errorText {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 13))
                    Text(errorText)
                        .font(.system(size: 13))
                }
                .foregroundStyle(p.danger)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(p.danger.opacity(0.1))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            // Primary Sign In CTA
            Button {
                Task { await signIn() }
            } label: {
                HStack(spacing: 8) {
                    if isConnecting {
                        ProgressView().tint(canSubmit ? p.accentText : p.textPrimary)
                    } else {
                        Image(systemName: "arrow.right.circle.fill")
                            .font(.system(size: 17))
                    }
                    Text(isConnecting ? L10n.t("正在登录…", "Signing in…") : L10n.t("登录", "Sign In"))
                        .font(.system(size: 16, weight: .bold))
                }
                .foregroundStyle(canSubmit ? p.accentText : p.textPrimary.opacity(0.72))
                .frame(maxWidth: .infinity)
                .frame(height: 50)
                .background(canSubmit ? p.accent : p.border)
                .clipShape(Capsule())
                .overlay(
                    Capsule().stroke(canSubmit ? Color.clear : p.textMuted.opacity(0.35), lineWidth: 1)
                )
            }
            .buttonStyle(LoginCTAButtonStyle())
            .disabled(!canSubmit || isConnecting)

            // Collapsible Developer Options
            DisclosureGroup(isExpanded: $showDevOptions) {
                VStack(spacing: 12) {
                    Toggle(isOn: $isTailcat) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Tailcat Relay")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(p.textPrimary)
                            Text(L10n.t("优先通过安全隧道探测 Host", "Prefer encrypted tunnel routing"))
                                .font(.system(size: 12))
                                .foregroundStyle(p.textSecondary)
                        }
                    }
                    .toggleStyle(RokBotMonochromeToggleStyle())

                    HStack(spacing: 8) {
                        quickChip(icon: "desktopcomputer", title: "127.0.0.1:18990", palette: p) {
                            hostURL = "http://127.0.0.1:18990"
                            Task { await probeHost() }
                        }
                        quickChip(icon: "network", title: "127.0.0.1:18991", palette: p) {
                            hostURL = "http://127.0.0.1:18991"
                            Task { await probeHost() }
                        }
                    }
                }
                .padding(.top, 10)
            } label: {
                Text(L10n.t("开发者选项", "Developer Options"))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
            }
            .tint(p.textSecondary)
        }
        .padding(22)
        .background(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .fill(p.bgCard)
                .shadow(color: p.shadowAmbient, radius: 18, y: 8)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(p.border, lineWidth: 1)
        )
    }

    private func healthBadge(palette p: RokBotPalette) -> some View {
        Button {
            Task { await probeHost() }
        } label: {
            HStack(spacing: 5) {
                if isProbing {
                    ProgressView().scaleEffect(0.65)
                } else {
                    Circle()
                        .fill(probeOk == true ? p.success : (probeOk == false ? p.danger : p.textMuted))
                        .frame(width: 7, height: 7)
                }
                Text(probeLabel ?? L10n.t("点击探测", "Tap to probe"))
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(probeOk == true ? p.success : (probeOk == false ? p.danger : p.textSecondary))
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(p.bgSurface2)
            .clipShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func quickChip(icon: String, title: String, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button {
            RokBotHaptics.tick()
            action()
        } label: {
            HStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.system(size: 11, weight: .semibold))
                Text(title)
                    .font(.system(size: 12, weight: .medium))
            }
            .foregroundStyle(p.textPrimary)
            .padding(.horizontal, 11)
            .frame(height: 30)
            .background(p.bgSurface2)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(p.borderSubtle, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private var canSubmit: Bool {
        let hasURL = !hostURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let hasUser = !username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasURL && hasUser && !password.isEmpty
    }

    private func applyPendingDeepLink() {
        if let params = session.pendingConnectParams {
            applyConnectParams(params)
        }
    }

    private func applyConnectParams(_ params: RokBotConnectUriParams) {
        showWelcome = false
        if let url = params.url, !url.isEmpty {
            hostURL = url
            showPairingForm = true
            Task { await probeHost() }
        }
        if let user = params.username, !user.isEmpty {
            username = user
            showPairingForm = true
        }
        if let pass = params.password, !pass.isEmpty {
            password = pass
        }
    }

    private func pasteMagicLinkOrHost() {
        guard let raw = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines),
              !raw.isEmpty else {
            return
        }
        if let url = URL(string: raw), let params = RokBotDeepLink.parseConnectUri(url) {
            applyConnectParams(params)
            if params.auto && (params.password != nil || params.token != nil) {
                Task { await session.performAutoConnect(params) }
            }
            return
        }
        hostURL = raw
        Task { await probeHost() }
    }

    private func probeHost() async {
        errorText = nil
        isProbing = true
        defer { isProbing = false }

        var raw = hostURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.contains("://") { raw = "http://\(raw)" }
        guard let url = URL(string: raw), url.host != nil else {
            probeOk = false
            probeLabel = L10n.t("地址无效", "Invalid URL")
            return
        }

        let start = Date()
        do {
            let status = try await session.http.checkHealth(hostURL: url)
            let ms = max(1, Int(Date().timeIntervalSince(start) * 1000))
            let route = status.route ?? "direct"
            probeOk = status.ok
            probeLabel = L10n.t("在线 · \(route) · \(ms)ms", "Online · \(route) · \(ms)ms")
        } catch {
            probeOk = false
            probeLabel = L10n.t("未连接", "Unreachable")
        }
    }

    private func syncCurrentAccountToStore() async {
        guard let profile = session.hostProfile else { return }
        let token = await session.http.currentToken()
        let user = profile.user?.username ?? ""
        let disp = session.profileDisplayName ?? profile.user?.displayName ?? user
        let role = profile.user?.role ?? ""
        savedAccounts = SavedAccountsStore.upsert(
            hostUrl: profile.gatewayUrl,
            username: user,
            displayName: disp,
            role: role,
            deviceId: profile.deviceId,
            token: token,
            secrets: session.secrets
        )
    }

    private func switchToAccount(_ entry: SavedAccountEntry) async {
        isSwitchingAccount = true
        defer {
            isSwitchingAccount = false
            pendingSwitchAccount = nil
        }

        // Preserve current account before switching
        await syncCurrentAccountToStore()

        guard let token = try? session.secrets.loadSecret(forAccount: SavedAccountsStore.tokenKey(for: entry.id)),
              !token.isEmpty else {
            // Token unavailable — open login form prefilled for this account
            hostURL = entry.hostUrl
            username = entry.username
            password = ""
            showPairingForm = true
            RokBotHaptics.reject()
            session.showToast(L10n.t("该账号需重新输入密码登录", "Please re-enter password for this account"))
            return
        }

        await session.performAutoConnect(
            RokBotConnectUriParams(
                url: entry.hostUrl,
                username: entry.username,
                token: token,
                auto: true
            )
        )
        await syncCurrentAccountToStore()
        RokBotHaptics.confirm()
        session.showToast(L10n.t("已切换到 \(entry.effectiveTitle)", "Switched to \(entry.effectiveTitle)"))
        showPairingForm = false
        if isModal {
            if let onDismissModal { onDismissModal() } else { dismiss() }
        }
    }

    private func signIn() async {
        errorText = nil
        isConnecting = true
        logoState = .connecting
        defer { isConnecting = false }

        if session.isPaired {
            await syncCurrentAccountToStore()
        }

        do {
            try await session.login(
                hostURLString: hostURL,
                username: username,
                password: password
            )
            await syncCurrentAccountToStore()
            keepPreviousAccount = false
            showPairingForm = false
            logoState = .success
            RokBotHaptics.confirm()
            if isModal {
                if let onDismissModal { onDismissModal() } else { dismiss() }
            }
        } catch {
            logoState = .error
            errorText = error.localizedDescription
            RokBotHaptics.reject()
        }
    }
}

// MARK: - Cleanroom LAN Bonjour Discovery Helper

private struct DiscoveredLanHost: Identifiable, Hashable {
    var id: String
    var displayName: String
    var urlString: String
}

@MainActor
private final class LanHostScanner {
    private var browser: NWBrowser?

    func start(onUpdate: @escaping @MainActor ([DiscoveredLanHost]) -> Void) {
        stop()
        let params = NWParameters.tcp
        let browser = NWBrowser(for: .bonjour(type: "_rokbot._tcp", domain: nil), using: params)
        browser.browseResultsChangedHandler = { results, _ in
            let mapped: [DiscoveredLanHost] = results.compactMap { res in
                guard case .service(let name, _, _, _) = res.endpoint else { return nil }
                return DiscoveredLanHost(
                    id: name,
                    displayName: name,
                    urlString: "http://\(name).local:18990"
                )
            }
            Task { @MainActor in
                onUpdate(mapped)
            }
        }
        browser.start(queue: DispatchQueue(label: "dev.rokbot.lan-discovery"))
        self.browser = browser
    }

    func stop() {
        browser?.cancel()
        browser = nil
    }
}

/// Plain press style that does NOT apply the system disabled dimming, so the disabled `登录`
/// label keeps the crisp contrast chosen in the CTA (the built-in `.plain` fades it to ~35%).
private struct LoginCTAButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.985 : 1.0)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}
