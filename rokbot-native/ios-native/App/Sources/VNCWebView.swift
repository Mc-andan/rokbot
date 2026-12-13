import RokBotCore
import SwiftUI
import UIKit
import WebKit

struct VNCLaunchPayload: Identifiable {
    let id = UUID()
    let url: URL
    let token: String?
    let interactive: Bool

    init(url: URL, token: String?, interactive: Bool = false) {
        self.url = url
        self.token = token
        self.interactive = interactive
    }
}

/// Resolves a relative `/vnc/...` path (or full URL) against `baseURL` without altering `%2F`/`%3F`/`%3D`/`%26` percent encoding,
/// while enforcing `autoconnect=true`, `reconnect=true`, `resize=scale`, and `view_only=true|false`.
func resolveVncURL(baseURL: URL?, path: String, viewOnly: Bool = true) -> URL? {
    let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return nil }

    let resolved: URL?
    if let direct = URL(string: trimmed),
       let scheme = direct.scheme?.lowercased(),
       scheme == "http" || scheme == "https" {
        resolved = direct
    } else if let baseURL {
        var normalized = trimmed
        while normalized.hasPrefix("//") {
            normalized.removeFirst()
        }
        if !normalized.hasPrefix("/") {
            normalized = "/" + normalized
        }
        resolved = URL(string: normalized, relativeTo: baseURL)?.absoluteURL
    } else {
        resolved = nil
    }

    guard let url = resolved else { return nil }
    let raw = url.absoluteString
    let isHttp = url.scheme?.lowercased() == "http"

    let fragParts = raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
    let beforeFrag = String(fragParts[0])
    let fragment = fragParts.count > 1 ? "#" + String(fragParts[1]) : ""

    let queryParts = beforeFrag.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    let basePart = String(queryParts[0])
    let rawQuery = queryParts.count > 1 ? String(queryParts[1]) : ""

    var keptParams: [String] = []
    if !rawQuery.isEmpty {
        for partSub in rawQuery.split(separator: "&", omittingEmptySubsequences: true) {
            let part = String(partSub)
            let eqIdx = part.firstIndex(of: "=")
            let key = eqIdx.map { String(part[..<$0]) } ?? part
            if key == "autoconnect" || key == "reconnect" || key == "resize" || key == "view_only" {
                continue
            }
            if isHttp, key == "encrypt", let eqIdx {
                let val = String(part[part.index(after: eqIdx)...]).lowercased()
                if val == "1" || val == "true" {
                    keptParams.append("encrypt=0")
                    continue
                }
            }
            keptParams.append(part)
        }
    }

    keptParams.append("autoconnect=true")
    keptParams.append("reconnect=true")
    keptParams.append("resize=scale")
    keptParams.append("view_only=\(viewOnly ? "true" : "false")")

    let rebuilt = basePart + "?" + keptParams.joined(separator: "&") + fragment
    return URL(string: rebuilt) ?? url
}

@MainActor
private final class VNCLaunchContextCache {
    struct Entry {
        let agentId: String
        let agent: AgentSummary?
        let globalStyle: BotAvatarStyle
        let http: RokBotHTTPClient
    }

    static let shared = VNCLaunchContextCache()
    private var entriesByURL: [String: Entry] = [:]

    func store(url: URL, entry: Entry) {
        entriesByURL[url.absoluteString] = entry
    }

    func entry(for url: URL) -> Entry? {
        entriesByURL[url.absoluteString]
    }
}

/// Ensures the bot's ForeverBox desktop is running (polling briefly if booting) before returning a VNC launch payload.
@MainActor
func ensureRunningVncURL(
    http: RokBotHTTPClient,
    agentId: String,
    interactive: Bool = false,
    ensureAction: (() async -> ForeverBoxStatus?)? = nil
) async -> VNCLaunchPayload? {
    let agentTask = Task { try? await http.getAgent(id: agentId) }
    let settingsTask = Task { try? await http.getHostSettings() }

    var status: ForeverBoxStatus?
    if let ensureAction {
        status = await ensureAction()
    } else {
        status = try? await http.ensureForeverBox(id: agentId)
    }
    guard var current = status else {
        agentTask.cancel()
        settingsTask.cancel()
        return nil
    }

    let startingStates: Set<String> = ["starting", "booting", "initializing"]
    var polls = 0
    while startingStates.contains(current.state.lowercased()), polls < 12 {
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        if Task.isCancelled {
            agentTask.cancel()
            settingsTask.cancel()
            return nil
        }
        guard let next = try? await http.getForeverBoxStatus(id: agentId) else { break }
        current = next
        polls += 1
    }

    guard current.state.lowercased() == "running",
          let path = current.vncUrl,
          let url = resolveVncURL(baseURL: await http.currentBaseURL(), path: path, viewOnly: !interactive) else {
        agentTask.cancel()
        settingsTask.cancel()
        return nil
    }
    let token = await http.currentToken()

    let store = try? PersistenceStore(databaseURL: PersistenceStore.defaultDatabaseURL())
    let storedStyle = await store?.loadGlobalAvatarStyle() ?? .orb
    let hostId = await store?.loadHostProfile()?.hostId
    let storedSnap = if let hostId { await store?.loadHomeSnapshot(hostId: hostId) } else { nil as HomeSnapshot? }
    let storedAgent = storedSnap?.agents.first(where: { $0.id == agentId })

    let fetchedAgent = await agentTask.value
    let fetchedSettings = await settingsTask.value

    VNCLaunchContextCache.shared.store(
        url: url,
        entry: VNCLaunchContextCache.Entry(
            agentId: agentId,
            agent: fetchedAgent ?? storedAgent,
            globalStyle: fetchedSettings?.defaultBotAvatarStyle ?? storedStyle,
            http: http
        )
    )
    return VNCLaunchPayload(url: url, token: token, interactive: interactive)
}

@MainActor
final class VNCWebController: ObservableObject {
    @Published var phase: String = "connecting"
    @Published var remoteWidth: Int = 1280
    @Published var remoteHeight: Int = 800
    @Published var interactive: Bool
    @Published var resizeMode: String = "scale"
    @Published var zoomScale: Double = 1.0
    @Published var pointerMode: String
    @Published var remoteClipboard: String = ""
    @Published var isLoading: Bool = true
    @Published var loadError: String? = nil
    @Published var reloadNonce: Int = 0

    weak var webView: WKWebView?
    private var syncedOnConnect: Bool = false
    private static let pointerModeStorageKey = "rokbot.vncPointerMode"

    init(interactive: Bool = false) {
        self.interactive = interactive
        let saved = UserDefaults.standard.string(forKey: Self.pointerModeStorageKey)
        self.pointerMode = (saved == "direct" || saved == "trackpad") ? saved! : "direct"
    }

    func triggerReload() {
        loadError = nil
        isLoading = true
        phase = "connecting"
        syncedOnConnect = false
        reloadNonce += 1
    }

    func setViewOnly(_ viewOnly: Bool) {
        interactive = !viewOnly
        execCommand(["rokbotVncCmd": "setViewOnly", "value": viewOnly])
        if !viewOnly {
            focus()
        }
    }

    func setResizeMode(_ mode: String) {
        resizeMode = mode
        execCommand(["rokbotVncCmd": "setResizeMode", "mode": mode])
    }

    func setPointerMode(_ mode: String) {
        let normalized = mode == "trackpad" ? "trackpad" : "direct"
        pointerMode = normalized
        UserDefaults.standard.set(normalized, forKey: Self.pointerModeStorageKey)
        execCommand(["rokbotVncCmd": "setPointerMode", "mode": normalized])
    }

    func recenter() {
        execCommand(["rokbotVncCmd": "recenter"])
    }

    func setZoom(_ scale: Double) {
        let clamped = max(1.0, min(4.0, (scale * 100.0).rounded() / 100.0))
        zoomScale = clamped
        if clamped <= 1.0 {
            execCommand(["rokbotVncCmd": "resetZoom"])
        } else {
            execCommand(["rokbotVncCmd": "setZoom", "scale": clamped])
        }
    }

    func resetZoom() {
        zoomScale = 1.0
        execCommand(["rokbotVncCmd": "resetZoom"])
    }

    func sendClipboard(_ text: String) {
        execCommand(["rokbotVncCmd": "sendClipboard", "text": text])
    }

    func typeText(_ text: String) {
        guard !text.isEmpty else { return }
        execCommand(["rokbotVncCmd": "typeText", "text": text])
    }

    func sendKey(
        key: String,
        code: String? = nil,
        ctrl: Bool = false,
        alt: Bool = false,
        shift: Bool = false,
        meta: Bool = false
    ) {
        var payload: [String: Any] = [
            "rokbotVncCmd": "sendKey",
            "key": key,
            "ctrl": ctrl,
            "alt": alt,
            "shift": shift,
            "meta": meta,
        ]
        if let code {
            payload["code"] = code
        }
        execCommand(payload)
    }

    func focus() {
        execCommand(["rokbotVncCmd": "focus"])
    }

    func syncAfterLoad() {
        execCommand(["rokbotVncCmd": "setViewOnly", "value": !interactive])
        execCommand(["rokbotVncCmd": "setResizeMode", "mode": resizeMode])
        execCommand(["rokbotVncCmd": "setPointerMode", "mode": pointerMode])
        if interactive {
            focus()
        }
    }

    func handleBridgeMessage(_ body: Any) {
        guard let dict = body as? [String: Any] else { return }
        if let version = dict["rokbotVnc"] as? Int, version != 1 {
            return
        }
        if let newPhase = dict["phase"] as? String, !newPhase.isEmpty {
            phase = newPhase
            if newPhase == "connected" || newPhase == "reconnected" {
                isLoading = false
                loadError = nil
            }
        }
        if let w = dict["width"] as? Int, w > 0,
           let h = dict["height"] as? Int, h > 0 {
            remoteWidth = w
            remoteHeight = h
        }
        if let zNum = dict["zoom"] as? NSNumber {
            let z = zNum.doubleValue
            if z.isFinite, z >= 1.0, z <= 4.0 {
                zoomScale = z
            }
        }
        if let mode = dict["pointerMode"] as? String,
           mode == "trackpad" || mode == "direct" {
            if pointerMode != mode {
                pointerMode = mode
                UserDefaults.standard.set(mode, forKey: Self.pointerModeStorageKey)
            }
        }
        if let remoteClip = dict["remoteClipboard"] as? String {
            remoteClipboard = remoteClip
        }
        if (phase == "connected" || phase == "reconnected") && !syncedOnConnect {
            syncedOnConnect = true
            let bridgeViewOnly = dict["viewOnly"] as? Bool
            if bridgeViewOnly != !interactive {
                syncAfterLoad()
            }
        }
    }

    private func execCommand(_ payload: [String: Any]) {
        guard let webView,
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        let safeJson = json
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
        webView.evaluateJavaScript("window.__rokbotVncExec && window.__rokbotVncExec(\(safeJson));", completionHandler: nil)
    }
}

struct VNCWebViewSheet: View {
    let title: String
    let vncURL: URL
    let token: String?
    let initialInteractive: Bool
    let explicitAgentId: String?
    var onHandBack: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller: VNCWebController
    @State private var showHelpSheet = false
    @State private var showPastePrompt = false
    @State private var manualPasteText: String = ""
    @State private var keyboardActive = false
    @State private var feedbackToast: String? = nil
    @State private var resolvedAgentId: String?
    @State private var resolvedAgent: AgentSummary?
    @State private var resolvedGlobalStyle: BotAvatarStyle
    @State private var resolvedHTTP: RokBotHTTPClient?

    init(
        title: String,
        vncURL: URL,
        token: String?,
        interactive: Bool = false,
        agentId: String? = nil,
        onHandBack: (() -> Void)? = nil
    ) {
        self.title = title
        self.vncURL = vncURL
        self.token = token
        self.initialInteractive = interactive
        self.explicitAgentId = agentId
        self.onHandBack = onHandBack
        let cached = VNCLaunchContextCache.shared.entry(for: vncURL)
        _controller = StateObject(wrappedValue: VNCWebController(interactive: interactive))
        _resolvedAgentId = State(initialValue: agentId ?? cached?.agentId)
        _resolvedAgent = State(initialValue: cached?.agent)
        _resolvedGlobalStyle = State(initialValue: cached?.globalStyle ?? .orb)
        _resolvedHTTP = State(initialValue: cached?.http)
    }

    private var displayBotName: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed == "noVNC" {
            return L10n.t("云电脑", "Cloud Computer")
        }
        return trimmed
    }

    private var hasActiveHandoff: Bool {
        initialInteractive && onHandBack != nil
    }

    private var isLive: Bool {
        controller.loadError == nil && !controller.isLoading
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            VNCWebRepresentable(
                url: vncURL,
                bearerToken: token,
                controller: controller
            )
            .ignoresSafeArea()

            // Hidden UIKeyInput bridge for native soft keyboard typing without obstructing the canvas
            RemoteKeyInputBridge(
                isActive: keyboardActive && controller.interactive,
                onInsertText: { text in
                    if text == "\n" {
                        controller.sendKey(key: "Enter", code: "Enter")
                    } else {
                        controller.typeText(text)
                    }
                },
                onBackspace: {
                    controller.sendKey(key: "Backspace", code: "Backspace")
                }
            )
            .frame(width: 1, height: 1)
            .opacity(0.01)
            .allowsHitTesting(false)

            // Center Loading / Unreachable state matching d_computer_open.png on #000000
            if controller.isLoading && controller.loadError == nil {
                VStack(spacing: 12) {
                    ProgressView()
                        .tint(.white)
                    Text(L10n.t("正在启动桌面…", "Starting desktop…"))
                        .font(.system(size: 14))
                        .foregroundStyle(Color.white.opacity(0.75))
                }
                .allowsHitTesting(false)
            } else if controller.loadError != nil {
                VStack(spacing: 14) {
                    Text(L10n.t("无法连接 \(displayBotName) 的屏幕", "Can't reach \(displayBotName)'s screen"))
                        .font(.system(size: 15))
                        .foregroundStyle(Color.white.opacity(0.9))
                        .multilineTextAlignment(.center)
                    Button {
                        controller.triggerReload()
                    } label: {
                        Text(L10n.t("重试", "Retry"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 22)
                            .padding(.vertical, 9)
                            .background(Color.white.opacity(0.15))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(Color.white.opacity(0.22), lineWidth: 0.75))
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 28)
            }

            // Minimal Floating SandHeader + Bottom DesktopActionBar
            VStack(spacing: 0) {
                sandHeader

                Spacer()

                if let feedbackToast {
                    Text(feedbackToast)
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 7)
                        .background(Color(white: 0.16, opacity: 0.92))
                        .clipShape(Capsule())
                        .padding(.bottom, 10)
                        .transition(.opacity)
                }

                if controller.loadError == nil {
                    desktopActionBar
                }
            }
        }
        .preferredColorScheme(.dark)
        .task(id: vncURL) {
            await refreshAvatarContext()
        }
        .sheet(isPresented: $showHelpSheet) {
            usingComputerHelpSheet
        }
        .alert(L10n.t("从手机粘贴", "Paste from phone"), isPresented: $showPastePrompt) {
            TextField(L10n.t("输入或粘贴文本", "Type or paste text"), text: $manualPasteText)
            Button(L10n.t("粘贴", "Paste")) {
                if !manualPasteText.isEmpty {
                    controller.sendClipboard(manualPasteText)
                    showToast(L10n.t("已粘贴到云电脑", "Pasted to computer"))
                }
                manualPasteText = ""
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) {
                manualPasteText = ""
            }
        }
    }

    private var sandHeader: some View {
        HStack(spacing: 12) {
            Button {
                keyboardActive = false
                dismiss()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 38, height: 38)
                    .background(Color.white.opacity(0.15))
                    .clipShape(Circle())
                    .overlay(Circle().stroke(Color.white.opacity(0.18), lineWidth: 0.75))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.t("返回", "Back"))

            HStack(spacing: 9) {
                headerAvatar
                Text(displayBotName)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
            }

            Spacer(minLength: 8)

            // Right: [?] only in Watch/Loading/Error; [⋯] + [?] in Control mode
            HStack(spacing: 10) {
                if isLive && controller.interactive {
                    Menu {
                        Button {
                            let next = controller.pointerMode == "trackpad" ? "direct" : "trackpad"
                            controller.setPointerMode(next)
                        } label: {
                            Label(
                                controller.pointerMode == "trackpad"
                                    ? L10n.t("关闭触控板模式", "Trackpad mode: On")
                                    : L10n.t("开启触控板模式", "Trackpad mode: Off"),
                                systemImage: controller.pointerMode == "trackpad"
                                    ? "checkmark.circle.fill"
                                    : "rectangle.and.hand.point.up.left"
                            )
                        }

                        if controller.pointerMode == "trackpad" {
                            Button {
                                controller.recenter()
                                showToast(L10n.t("指针已回中", "Pointer recentered"))
                            } label: {
                                Label(L10n.t("指针回中", "Recenter pointer"), systemImage: "scope")
                            }
                        }

                        if controller.zoomScale > 1.05 {
                            Button {
                                controller.resetZoom()
                            } label: {
                                Label(
                                    L10n.t("重置缩放 (\(Int((controller.zoomScale * 100).rounded()))%)", "Reset zoom (\(Int((controller.zoomScale * 100).rounded()))%)"),
                                    systemImage: "arrow.counterclockwise"
                                )
                            }
                        }
                    } label: {
                        Image(systemName: "ellipsis")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 38, height: 38)
                            .background(Color.white.opacity(0.15))
                            .clipShape(Circle())
                            .overlay(Circle().stroke(Color.white.opacity(0.18), lineWidth: 0.75))
                    }
                    .accessibilityLabel(L10n.t("电脑操作", "Computer actions"))
                }

                Button {
                    showHelpSheet = true
                } label: {
                    Image(systemName: "questionmark")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 38, height: 38)
                        .background(Color.white.opacity(0.15))
                        .clipShape(Circle())
                        .overlay(Circle().stroke(Color.white.opacity(0.18), lineWidth: 0.75))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.t("使用电脑说明", "How to use the computer"))
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 10)
        .padding(.bottom, 8)
    }

    private var desktopActionBar: some View {
        HStack(spacing: 10) {
            if !controller.interactive {
                Button {
                    controller.setViewOnly(false)
                } label: {
                    Text(L10n.t("取得控制权", "Take control"))
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .frame(height: 38)
                        .background(Color(white: 0.16, opacity: 0.92))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(Color.white.opacity(0.20), lineWidth: 0.75))
                }
                .buttonStyle(.plain)
            } else {
                Menu {
                    Button {
                        if controller.remoteClipboard.isEmpty {
                            showToast(L10n.t("云电脑剪贴板为空", "Remote clipboard is empty"))
                        } else {
                            UIPasteboard.general.string = controller.remoteClipboard
                            showToast(L10n.t("已复制到手机", "Copied to phone"))
                        }
                    } label: {
                        Label(L10n.t("复制到手机", "Copy to phone"), systemImage: "doc.on.doc")
                    }

                    Button {
                        let text = UIPasteboard.general.string ?? ""
                        if text.isEmpty {
                            manualPasteText = ""
                            showPastePrompt = true
                        } else {
                            controller.sendClipboard(text)
                            showToast(L10n.t("已粘贴到云电脑", "Pasted to computer"))
                        }
                    } label: {
                        Label(L10n.t("从手机粘贴", "Paste from phone"), systemImage: "doc.on.clipboard")
                    }
                } label: {
                    Image(systemName: "doc.on.clipboard")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .frame(height: 38)
                        .background(Color(white: 0.16, opacity: 0.92))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(Color.white.opacity(0.20), lineWidth: 0.75))
                }
                .accessibilityLabel(L10n.t("剪贴板", "Clipboard"))

                Button {
                    keyboardActive = false
                    if hasActiveHandoff {
                        controller.setViewOnly(true)
                        onHandBack?()
                        dismiss()
                    } else {
                        controller.setViewOnly(true)
                    }
                } label: {
                    Text(hasActiveHandoff ? L10n.t("我完成了", "I'm done") : L10n.t("停止", "Stop"))
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(hasActiveHandoff ? Color(red: 0x14 / 255.0, green: 0x14 / 255.0, blue: 0x14 / 255.0) : .white)
                        .padding(.horizontal, 16)
                        .frame(height: 38)
                        .background(hasActiveHandoff ? Color.white : Color(white: 0.16, opacity: 0.92))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(hasActiveHandoff ? Color.white : Color.white.opacity(0.20), lineWidth: 0.75))
                }
                .buttonStyle(.plain)

                if keyboardActive {
                    Button {
                        controller.sendKey(key: "Escape", code: "Escape")
                    } label: {
                        Text("Esc")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .frame(height: 38)
                            .background(Color(white: 0.16, opacity: 0.92))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(Color.white.opacity(0.20), lineWidth: 0.75))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Escape")

                    Button {
                        controller.sendKey(key: "Tab", code: "Tab")
                    } label: {
                        Text("Tab")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .frame(height: 38)
                            .background(Color(white: 0.16, opacity: 0.92))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(Color.white.opacity(0.20), lineWidth: 0.75))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Tab")
                }

                Button {
                    keyboardActive.toggle()
                } label: {
                    Image(systemName: "keyboard")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .frame(height: 38)
                        .background(keyboardActive ? Color.blue : Color(white: 0.16, opacity: 0.92))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(keyboardActive ? Color.blue : Color.white.opacity(0.20), lineWidth: 0.75))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.t("键盘", "Keyboard"))
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 18)
        .padding(.bottom, 12)
        .background(
            LinearGradient(
                colors: [Color.black.opacity(0.52), Color.black.opacity(0.0)],
                startPoint: .bottom,
                endPoint: .top
            )
            .ignoresSafeArea(edges: .bottom)
        )
    }

    @ViewBuilder
    private var headerAvatar: some View {
        if let agent = resolvedAgent {
            AgentAvatarView(
                agent: agent,
                size: 26,
                globalStyle: resolvedGlobalStyle,
                http: resolvedHTTP
            )
        } else {
            let aid = resolvedAgentId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let fallbackSeed = aid.isEmpty ? "" : aid
            let fallbackAccent = (aid.isEmpty || aid == "main") ? "#1084FE" : nil
            RokBotLivingAvatar(
                style: resolvedGlobalStyle,
                seed: fallbackSeed,
                name: displayBotName,
                shape: "blob",
                accentHex: fallbackAccent,
                size: 26,
                isActive: true
            )
        }
    }

    @MainActor
    private func refreshAvatarContext() async {
        let cached = VNCLaunchContextCache.shared.entry(for: vncURL)
        if let cached {
            if resolvedAgentId == nil { resolvedAgentId = cached.agentId }
            if resolvedAgent == nil { resolvedAgent = cached.agent }
            if resolvedHTTP == nil { resolvedHTTP = cached.http }
            resolvedGlobalStyle = cached.globalStyle
        }

        if let store = try? PersistenceStore(databaseURL: PersistenceStore.defaultDatabaseURL()) {
            if cached == nil {
                resolvedGlobalStyle = await store.loadGlobalAvatarStyle()
            }
            if resolvedAgent == nil,
               let hostId = await store.loadHostProfile()?.hostId,
               let snap = await store.loadHomeSnapshot(hostId: hostId) {
                let matched: AgentSummary?
                if let aid = resolvedAgentId, !aid.isEmpty {
                    matched = snap.agents.first(where: { $0.id == aid })
                } else {
                    let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmedTitle.isEmpty && trimmedTitle != "noVNC" {
                        matched = snap.agents.first(where: { $0.name == trimmedTitle })
                    } else {
                        matched = nil
                    }
                }
                if let matched {
                    resolvedAgent = matched
                    if resolvedAgentId == nil { resolvedAgentId = matched.id }
                }
            }
        }

        if let http = resolvedHTTP {
            let targetAgentId = resolvedAgentId
            async let settingsTask = try? http.getHostSettings()
            async let agentTask: AgentSummary? = {
                guard let aid = targetAgentId, !aid.isEmpty else { return nil }
                if let fresh = try? await http.getAgent(id: aid) { return fresh }
                return (try? await http.listAgents())?.first(where: { $0.id == aid })
            }()
            if let settings = await settingsTask {
                resolvedGlobalStyle = settings.defaultBotAvatarStyle
            }
            if let fresh = await agentTask {
                resolvedAgent = fresh
            }
        }
    }

    private func showToast(_ message: String) {
        withAnimation(.easeInOut(duration: 0.18)) {
            feedbackToast = message
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
            withAnimation(.easeInOut(duration: 0.18)) {
                if feedbackToast == message {
                    feedbackToast = nil
                }
            }
        }
    }

    private var usingComputerHelpSheet: some View {
        NavigationStack {
            List {
                Section(L10n.t("操作方式", "Moving around")) {
                    helpRow(
                        icon: "eye",
                        title: L10n.t("接管控制", "Take control"),
                        detail: L10n.t("默认处于观看模式，点击底部「取得控制权」即可点击与输入；Bot 请求协助时将自动进入控制模式。",
                                       "You start out watching. Tap Take control in the bottom bar to click and type. When the Bot asks for help, you start in control.")
                    )
                    helpRow(
                        icon: "arrow.up.arrow.down",
                        title: L10n.t("滚动", "Scroll"),
                        detail: L10n.t("双指滑动即可滚动。", "Drag with two fingers.")
                    )
                    helpRow(
                        icon: "cursorarrow.click",
                        title: L10n.t("点击与拖拽", "Click and drag"),
                        detail: L10n.t("轻点即可点击所指位置，单指拖动即可拖拽。", "Tap to click where you tapped. One finger drags.")
                    )
                    helpRow(
                        icon: "list.bullet",
                        title: L10n.t("右键点击", "Right-click"),
                        detail: L10n.t("双指轻点，或长按触发右键。", "Tap with two fingers, or press and hold.")
                    )
                    helpRow(
                        icon: "plus.magnifyingglass",
                        title: L10n.t("双指缩放", "Zoom in"),
                        detail: L10n.t("双指捏合放大画面；放大后双指滑动变为平移画布。",
                                       "Pinch to zoom. Zoomed in, two fingers pan instead of scrolling.")
                    )
                }

                Section(L10n.t("输入与剪贴板", "Typing and the clipboard")) {
                    helpRow(
                        icon: "keyboard",
                        title: L10n.t("键盘", "Keyboard"),
                        detail: L10n.t("点击底部栏中的键盘按钮即可输入。", "Tap the keyboard button in the bottom bar.")
                    )
                    helpRow(
                        icon: "doc.on.clipboard",
                        title: L10n.t("复制和粘贴", "Copy and paste"),
                        detail: L10n.t("点击底部栏中的剪贴板按钮可使用「复制到手机」和「从手机粘贴」。",
                                       "Tap the clipboard button in the bottom bar for Copy to phone and Paste from phone.")
                    )
                }

                Section(L10n.t("使用指针更顺手时", "When a pointer is easier")) {
                    helpRow(
                        icon: "dot.square",
                        title: L10n.t("触控板模式", "Trackpad mode"),
                        detail: L10n.t("在 ⋯ 菜单中开启。单指移动指针，轻点点击，双击并按住拖拽；指针偏移时可点击指针回中。",
                                       "Turn on from the ⋯ menu. Your finger moves the pointer; tap to click there, double-tap and hold to drag. Recenter pointer if it drifts.")
                    )
                    if hasActiveHandoff {
                        helpRow(
                            icon: "arrow.uturn.left",
                            title: L10n.t("我完成了", "I'm done"),
                            detail: L10n.t("Bot 等待你操作时点击「我完成了」交还控制权；直接返回会让它继续等待。",
                                           "Tap I'm done when the Bot is waiting. Going back leaves it waiting.")
                        )
                    }
                }
            }
            .navigationTitle(L10n.t("使用电脑说明", "Using the computer"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        showHelpSheet = false
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .semibold))
                    }
                    .accessibilityLabel(L10n.t("关闭", "Close"))
                }
            }
        }
        .preferredColorScheme(.light)
        .presentationDetents([.medium, .large])
    }

    private func helpRow(icon: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16))
                .foregroundStyle(.secondary)
                .frame(width: 24)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 15, weight: .semibold))
                Text(detail)
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 3)
    }
}

private struct RemoteKeyInputBridge: UIViewRepresentable {
    let isActive: Bool
    let onInsertText: (String) -> Void
    let onBackspace: () -> Void

    func makeUIView(context: Context) -> KeyCaptureView {
        let v = KeyCaptureView()
        v.onInsertText = onInsertText
        v.onBackspace = onBackspace
        return v
    }

    func updateUIView(_ uiView: KeyCaptureView, context: Context) {
        uiView.onInsertText = onInsertText
        uiView.onBackspace = onBackspace
        if isActive && !uiView.isFirstResponder {
            DispatchQueue.main.async {
                uiView.becomeFirstResponder()
            }
        } else if !isActive && uiView.isFirstResponder {
            DispatchQueue.main.async {
                uiView.resignFirstResponder()
            }
        }
    }

    final class KeyCaptureView: UIView, UIKeyInput {
        var onInsertText: ((String) -> Void)?
        var onBackspace: (() -> Void)?

        override var canBecomeFirstResponder: Bool { true }
        var hasText: Bool { true }

        func insertText(_ text: String) {
            onInsertText?(text)
        }

        func deleteBackward() {
            onBackspace?()
        }
    }
}

@MainActor
private final class WeakScriptMessageProxy: NSObject, WKScriptMessageHandler {
    weak var target: (any WKScriptMessageHandler)?

    init(target: any WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

struct VNCWebRepresentable: UIViewRepresentable {
    let url: URL
    let bearerToken: String?
    @ObservedObject var controller: VNCWebController

    func makeCoordinator() -> Coordinator {
        Coordinator(controller: controller)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let proxy = WeakScriptMessageProxy(target: context.coordinator)
        config.userContentController.add(proxy, name: "rokbotVnc")
        let resizeGuardScript = WKUserScript(
            source: """
            (function() {
              if (window.__rokbotResizeGuard) return;
              window.__rokbotResizeGuard = true;
              window.addEventListener('error', function(e) {
                var msg = e && e.message ? String(e.message) : '';
                if (msg.indexOf('ResizeObserver loop') !== -1) {
                  e.stopImmediatePropagation();
                  e.preventDefault();
                }
              }, true);
            })();
            """,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
        config.userContentController.addUserScript(resizeGuardScript)

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        web.allowsBackForwardNavigationGestures = false
        web.scrollView.bounces = false
        web.scrollView.bouncesZoom = false
        web.scrollView.isScrollEnabled = false
        web.scrollView.minimumZoomScale = 1.0
        web.scrollView.maximumZoomScale = 1.0
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator

        controller.webView = web
        context.coordinator.loadedURL = url
        context.coordinator.lastReloadNonce = controller.reloadNonce
        web.load(makeRequest())
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        controller.webView = uiView
        let coord = context.coordinator
        if coord.lastReloadNonce != controller.reloadNonce || coord.loadedURL != url {
            coord.lastReloadNonce = controller.reloadNonce
            coord.loadedURL = url
            coord.httpErrorRecorded = false
            uiView.load(makeRequest())
        }
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "rokbotVnc")
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
        coordinator.controller?.webView = nil
    }

    private func makeRequest() -> URLRequest {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        if let bearerToken, !bearerToken.isEmpty {
            req.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }
        return req
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        weak var controller: VNCWebController?
        var loadedURL: URL?
        var lastReloadNonce: Int = 0
        var httpErrorRecorded: Bool = false

        init(controller: VNCWebController) {
            self.controller = controller
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "rokbotVnc" else { return }
            controller?.handleBridgeMessage(message.body)
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            httpErrorRecorded = false
            controller?.isLoading = true
            controller?.loadError = nil
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            controller?.isLoading = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak controller] in
                controller?.syncAfterLoad()
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
        ) {
            if navigationResponse.isForMainFrame,
               let http = navigationResponse.response as? HTTPURLResponse,
               http.statusCode >= 400 {
                httpErrorRecorded = true
                let code = http.statusCode
                controller?.isLoading = false
                controller?.loadError = L10n.t("桌面连接异常 (HTTP \(code))", "Desktop HTTP error (\(code))")
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handleError(error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleError(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            controller?.isLoading = false
            controller?.loadError = L10n.t("桌面渲染进程已中断，请点击重试", "Desktop renderer stopped — tap Retry")
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor () -> Void
        ) {
            completionHandler()
        }

        private func handleError(_ error: Error) {
            let nsErr = error as NSError
            if nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled {
                return
            }
            if httpErrorRecorded && nsErr.domain == "WebKitErrorDomain" && nsErr.code == 102 {
                return
            }
            controller?.isLoading = false
            controller?.loadError = error.localizedDescription
        }
    }
}
