import Network
import RokBotCore
import SwiftUI
import UIKit

struct PairingView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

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

    @State private var lanScanner = LanHostScanner()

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

            ScrollView {
                VStack(spacing: 16) {
                    // Top bar: Language + Theme
                    HStack {
                        Spacer()
                        Button {
                            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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

                    // Elevated glass Sign In card
                    VStack(alignment: .leading, spacing: 18) {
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
                            // Enabled: solid accent pill. Disabled: neutral track with a crisp,
                            // high-contrast label (≥4.5:1 in both Light & Dark) instead of washed-out white.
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
                                .toggleStyle(RokBotToggleStyle())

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
                    .frame(maxWidth: 460)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .onAppear {
            applyPendingDeepLink()
            lanScanner.start { hosts in
                discoveredHosts = hosts
            }
            Task { await probeHost() }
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
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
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
        if let url = params.url, !url.isEmpty {
            hostURL = url
            Task { await probeHost() }
        }
        if let user = params.username, !user.isEmpty {
            username = user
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

    private func signIn() async {
        errorText = nil
        isConnecting = true
        logoState = .connecting
        defer { isConnecting = false }

        do {
            try await session.login(
                hostURLString: hostURL,
                username: username,
                password: password
            )
            logoState = .success
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        } catch {
            logoState = .error
            errorText = error.localizedDescription
            UINotificationFeedbackGenerator().notificationOccurred(.error)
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
