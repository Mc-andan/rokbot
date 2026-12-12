import RokBotCore
import SwiftUI

struct PairingView: View {
    @Bindable var session: AppSessionViewModel
    @Environment(\.colorScheme) private var scheme

    @State private var hostURL: String = "http://127.0.0.1:18990"
    @State private var authMode: Int = 0 // 0 = pairing code, 1 = password
    @State private var pairingCode: String = ""
    @State private var username: String = ""
    @State private var password: String = ""
    @State private var isTailcat: Bool = false
    @State private var isConnecting: Bool = false
    @State private var errorText: String?
    @State private var healthNote: String?

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Top right controls: Language + Theme
                HStack {
                    Spacer()
                    Button {
                        let next: AppLanguage = L10n.isChinese ? .en : .zh
                        session.setLanguage(next)
                    } label: {
                        Text(L10n.isChinese ? "中/EN" : "EN/中")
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

                // Brand badge + Hero
                VStack(alignment: .leading, spacing: 10) {
                    if let uiImage = UIImage(named: "rokbot-icon-192") {
                        Image(uiImage: uiImage)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 60, height: 60)
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    } else {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(p.accent)
                            .frame(width: 60, height: 60)
                            .overlay(
                                Text("R")
                                    .font(.system(size: 28, weight: .bold, design: .rounded))
                                    .foregroundStyle(p.accentText)
                            )
                    }

                    Text("RokBot · Native iOS Companion")
                        .font(.system(size: RokBotType.timestampSize, weight: .medium))
                        .foregroundStyle(p.textSecondary)

                    Text(L10n.t("连接你的 RokBot", "Connect your RokBot"))
                        .font(.system(size: 28, weight: .bold))
                        .foregroundStyle(p.textPrimary)

                    Text(L10n.t(
                        "输入 Host 地址，使用 6 位配对码或管理员密码自动配对。",
                        "Enter the Host address, then pair with a 6-character pairing code or admin password."
                    ))
                    .font(.system(size: RokBotType.listPreviewSize))
                    .foregroundStyle(p.textSecondary)
                }

                // Tailcat toggle
                HStack {
                    Text("Tailcat")
                        .font(.system(size: RokBotType.navRowSize, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                    Spacer()
                    Toggle("", isOn: $isTailcat)
                        .labelsHidden()
                        .tint(p.accent)
                }
                .padding(.vertical, 2)

                // Host address
                VStack(alignment: .leading, spacing: 8) {
                    Text(L10n.t("Host 地址", "Host address"))
                        .font(.system(size: RokBotType.timestampSize, weight: .semibold))
                        .foregroundStyle(p.textSecondary)

                    TextField("http://127.0.0.1:18990", text: $hostURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .font(.system(size: RokBotType.inputSize))
                        .padding(.horizontal, 14)
                        .frame(height: 48)
                        .background(p.bgSurface2)
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))

                    HStack(spacing: 10) {
                        pillButton(L10n.t("粘贴", "Paste"), palette: p) {
                            if let clip = UIPasteboard.general.string {
                                hostURL = clip.trimmingCharacters(in: .whitespacesAndNewlines)
                            }
                        }
                        pillButton(L10n.t("检查连通性", "Check Host"), palette: p) {
                            Task { await probeHost() }
                        }
                        pillButton("127.0.0.1:18990", palette: p) {
                            hostURL = "http://127.0.0.1:18990"
                        }
                    }

                    if let healthNote {
                        Text(healthNote)
                            .font(.system(size: 12))
                            .foregroundStyle(p.success)
                    }
                }

                // Segmented credential switch
                HStack(spacing: 4) {
                    segmentButton(title: L10n.t("配对码", "Pairing code"), selected: authMode == 0, palette: p) {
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
                    VStack(alignment: .leading, spacing: 8) {
                        Text(L10n.t("6 位配对码", "Pairing code"))
                            .font(.system(size: RokBotType.timestampSize, weight: .semibold))
                            .foregroundStyle(p.textSecondary)
                        TextField("HNJD3D", text: $pairingCode)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .font(.system(size: 18, weight: .medium, design: .monospaced))
                            .padding(.horizontal, 14)
                            .frame(height: 48)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                            .onChange(of: pairingCode) { _, next in
                                let norm = PairRequest.normalizePairingKey(next)
                                if norm != next { pairingCode = String(norm.prefix(6)) }
                            }
                    }
                } else {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(L10n.t("用户名（可选，多用户 Host）", "Username (optional)"))
                            .font(.system(size: RokBotType.timestampSize, weight: .semibold))
                            .foregroundStyle(p.textSecondary)
                        TextField(L10n.t("默认管理员", "Default admin"), text: $username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .padding(.horizontal, 14)
                            .frame(height: 46)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))

                        Text(L10n.t("密码", "Password"))
                            .font(.system(size: RokBotType.timestampSize, weight: .semibold))
                            .foregroundStyle(p.textSecondary)
                        SecureField("••••••••", text: $password)
                            .padding(.horizontal, 14)
                            .frame(height: 46)
                            .background(p.bgSurface2)
                            .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                    }
                }

                if let errorText {
                    Text(errorText)
                        .font(.system(size: 13))
                        .foregroundStyle(p.danger)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(p.danger.opacity(0.1))
                        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.input, style: .continuous))
                }

                HStack {
                    Spacer()
                    Button {
                        Task { await connect() }
                    } label: {
                        HStack(spacing: 8) {
                            if isConnecting {
                                ProgressView().tint(p.accentText)
                            }
                            Text(L10n.t("连接", "Connect"))
                                .font(.system(size: 16, weight: .bold))
                        }
                        .foregroundStyle(p.accentText)
                        .padding(.horizontal, 28)
                        .frame(height: 48)
                        .background(canSubmit ? p.accent : p.textMuted.opacity(0.4))
                        .clipShape(Capsule())
                    }
                    .disabled(!canSubmit || isConnecting)
                }
                .padding(.top, 8)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .scrollDismissesKeyboard(.interactively)
        .sheet(isPresented: $session.isAboutOnlyPresented) {
            NavigationStack {
                AboutSettingsView(session: session)
            }
        }
    }

    private var canSubmit: Bool {
        let hasURL = !hostURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if authMode == 0 {
            return hasURL && PairRequest.normalizePairingKey(pairingCode).count == 6
        }
        return hasURL && !password.isEmpty
    }

    private func pillButton(_ title: String, palette: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(palette.textPrimary)
                .padding(.horizontal, 14)
                .frame(height: 36)
                .background(palette.bgCard)
                .clipShape(Capsule())
                .overlay(Capsule().stroke(palette.border, lineWidth: RokBotSize.border))
        }
        .buttonStyle(.plain)
    }

    private func segmentButton(title: String, selected: Bool, palette: RokBotPalette, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(selected ? palette.accentText : palette.textSecondary)
                .frame(maxWidth: .infinity)
                .frame(height: 40)
                .background(selected ? palette.accent : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.pill - 4, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private func probeHost() async {
        errorText = nil
        healthNote = nil
        var raw = hostURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.contains("://") { raw = "http://\(raw)" }
        guard let url = URL(string: raw) else {
            errorText = L10n.t("Host URL 格式无效", "Invalid Host URL")
            return
        }
        do {
            let status = try await session.http.checkHealth(hostURL: url)
            let routeLabel = status.route ?? "direct"
            healthNote = L10n.t("Host 在线（\(routeLabel)）", "Host reachable (\(routeLabel))")
        } catch {
            errorText = error.localizedDescription
        }
    }

    private func connect() async {
        errorText = nil
        isConnecting = true
        defer { isConnecting = false }
        do {
            try await session.pair(
                hostURLString: hostURL,
                pairingKey: authMode == 0 ? pairingCode : nil,
                password: authMode == 1 ? password : nil,
                username: authMode == 1 ? username : nil
            )
        } catch {
            errorText = error.localizedDescription
        }
    }
}
