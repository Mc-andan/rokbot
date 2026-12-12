import Network
import RokBotCore
import SwiftUI
import UIKit

struct PairingView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

    @State private var hostURL: String = "http://127.0.0.1:18990"
    @State private var authMode: Int = 0 // 0 = 6-char OTP pairing code, 1 = password
    @State private var pairingCode: String = ""
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var isTailcat: Bool = false
    @State private var isConnecting: Bool = false
    @State private var isProbing: Bool = false
    @State private var probeOk: Bool? = nil
    @State private var probeLabel: String? = nil
    @State private var errorText: String? = nil
    @State private var showDevOptions: Bool = false
    @State private var discoveredHosts: [DiscoveredLanHost] = []
    @State private var logoState: RokBotLogoState = .idle
    @FocusState private var otpFocused: Bool

    @State private var lanScanner = LanHostScanner()

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ZStack {
            // Subtle atmospheric radial backdrop
            p.bgPaper.ignoresSafeArea()
            RadialGradient(
                colors: [
                    Color(rokHex: "#06B6D4").opacity(scheme == .dark ? 0.14 : 0.08),
                    p.blueAccent.opacity(scheme == .dark ? 0.09 : 0.04),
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

                    // Elevated glass pairing card
                    VStack(alignment: .leading, spacing: 18) {
                        // Living brand header
                        VStack(spacing: 10) {
                            RokBotLivingLogo(state: logoState, size: 76)

                            Text("RokBot")
                                .font(.system(size: 26, weight: .bold, design: .rounded))
                                .foregroundStyle(p.textPrimary)

                            Text(L10n.t(
                                "连接你的 RokBot Host，随时随地协作",
                                "Pair with your RokBot Host to collaborate anywhere"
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
                                .accessibilityLabel(L10n.t("粘贴地址或配对链接", "Paste URL or magic link"))
                            }
                            .padding(.horizontal, 12)
                            .frame(height: 46)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous)
                                    .stroke(p.borderSubtle, lineWidth: 1)
                            )

                            // Quick LAN discovery / Magic Link paste chips
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 8) {
                                    quickChip(icon: "qrcode", title: L10n.t("粘贴配对链接", "Paste magic link"), palette: p) {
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

                        // Auth mode switch
                        HStack(spacing: 4) {
                            segmentButton(title: L10n.t("6 位配对码", "Pairing code"), selected: authMode == 0, palette: p) {
                                authMode = 0
                            }
                            segmentButton(title: L10n.t("管理员密码", "Password"), selected: authMode == 1, palette: p) {
                                authMode = 1
                            }
                        }
                        .padding(4)
                        .background(p.bgSurface2)
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.pill, style: .continuous))

                        if authMode == 0 {
                            otpSection(palette: p)
                        } else {
                            passwordSection(palette: p)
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

                        // Connect primary CTA
                        Button {
                            Task { await connect() }
                        } label: {
                            HStack(spacing: 8) {
                                if isConnecting {
                                    ProgressView().tint(p.accentText)
                                } else {
                                    Image(systemName: "bolt.horizontal.circle.fill")
                                        .font(.system(size: 17))
                                }
                                Text(isConnecting ? L10n.t("正在连接…", "Connecting…") : L10n.t("立即配对连接", "Pair & Connect"))
                                    .font(.system(size: 16, weight: .bold))
                            }
                            .foregroundStyle(p.accentText)
                            .frame(maxWidth: .infinity)
                            .frame(height: 50)
                            .background(canSubmit ? p.accent : p.textMuted.opacity(0.35))
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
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

    // MARK: - 6-Cell Interactive OTP Section

    private func otpSection(palette p: RokBotPalette) -> some View {
        let chars = Array(pairingCode.padding(toLength: 6, withPad: " ", startingAt: 0))
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(L10n.t("6 位配对码", "6-digit pairing code"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(p.textSecondary)
                Spacer()
                if !pairingCode.isEmpty {
                    Button(L10n.t("清空", "Clear")) {
                        pairingCode = ""
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(p.textSecondary)
                    .buttonStyle(.plain)
                }
            }

            ZStack {
                // Hidden synchronized input field for seamless typing, backspace & paste
                TextField("", text: $pairingCode)
                    .focused($otpFocused)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .keyboardType(.asciiCapable)
                    .opacity(0.015)
                    .frame(height: 54)
                    .onChange(of: pairingCode) { _, next in
                        if let parsed = RokBotDeepLink.parseConnectUri(URL(string: next.trimmingCharacters(in: .whitespacesAndNewlines)) ?? URL(fileURLWithPath: "/")) {
                            applyConnectParams(parsed)
                            return
                        }
                        let norm = String(PairRequest.normalizePairingKey(next).prefix(6))
                        if norm != next { pairingCode = norm }
                    }

                HStack(spacing: 8) {
                    ForEach(0..<6, id: \.self) { idx in
                        let ch = idx < pairingCode.count ? String(chars[idx]) : ""
                        let isActiveCell = otpFocused && (idx == min(pairingCode.count, 5))
                        Text(ch)
                            .font(.system(size: 22, weight: .bold, design: .monospaced))
                            .foregroundStyle(p.textPrimary)
                            .frame(maxWidth: .infinity)
                            .frame(height: 54)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 13, style: .continuous)
                                    .stroke(isActiveCell ? p.blueAccent : p.border, lineWidth: isActiveCell ? 1.8 : 1)
                            )
                    }
                }
                .contentShape(Rectangle())
                .onTapGesture {
                    otpFocused = true
                }
            }
        }
    }

    private func passwordSection(palette p: RokBotPalette) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(L10n.t("用户名（可选，多用户 Host）", "Username (optional)"))
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(p.textSecondary)
            TextField(L10n.t("默认管理员", "Default admin"), text: $username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(.horizontal, 14)
                .frame(height: 46)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))

            Text(L10n.t("密码", "Password"))
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(p.textSecondary)
            SecureField("••••••••", text: $password)
                .padding(.horizontal, 14)
                .frame(height: 46)
                .background(p.bgSurface2)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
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

    private func segmentButton(title: String, selected: Bool, palette p: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button {
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
            withAnimation(.easeInOut(duration: RokBotMotion.durFast)) {
                action()
            }
        } label: {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(selected ? p.accentText : p.textSecondary)
                .frame(maxWidth: .infinity)
                .frame(height: 38)
                .background(selected ? p.accent : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.pill - 4, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private var canSubmit: Bool {
        let hasURL = !hostURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if authMode == 0 {
            return hasURL && PairRequest.normalizePairingKey(pairingCode).count == 6
        }
        return hasURL && !password.isEmpty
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
        if let code = params.code {
            authMode = 0
            pairingCode = String(PairRequest.normalizePairingKey(code).prefix(6))
        }
    }

    private func pasteMagicLinkOrHost() {
        guard let raw = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines),
              !raw.isEmpty else {
            return
        }
        if let url = URL(string: raw), let params = RokBotDeepLink.parseConnectUri(url) {
            applyConnectParams(params)
            if params.auto && (params.code != nil || params.token != nil) {
                Task { await session.performAutoConnect(params) }
            }
            return
        }
        if PairRequest.isValidPairingKey(raw) {
            authMode = 0
            pairingCode = PairRequest.normalizePairingKey(raw)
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

    private func connect() async {
        errorText = nil
        isConnecting = true
        logoState = .connecting
        defer { isConnecting = false }

        do {
            try await session.pair(
                hostURLString: hostURL,
                pairingKey: authMode == 0 ? pairingCode : nil,
                password: authMode == 1 ? password : nil,
                username: authMode == 1 ? username : nil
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
