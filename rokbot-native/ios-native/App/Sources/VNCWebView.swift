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
/// while enforcing `autoconnect=true`, `resize=scale`, and `view_only=true|false`.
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
            if key == "autoconnect" || key == "resize" || key == "view_only" {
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
    keptParams.append("resize=scale")
    keptParams.append("view_only=\(viewOnly ? "true" : "false")")

    let rebuilt = basePart + "?" + keptParams.joined(separator: "&") + fragment
    return URL(string: rebuilt) ?? url
}

/// Ensures the bot's ForeverBox desktop is running (polling briefly if booting) before returning a VNC launch payload.
@MainActor
func ensureRunningVncURL(
    http: RokBotHTTPClient,
    agentId: String,
    interactive: Bool = false,
    ensureAction: (() async -> ForeverBoxStatus?)? = nil
) async -> VNCLaunchPayload? {
    var status: ForeverBoxStatus?
    if let ensureAction {
        status = await ensureAction()
    } else {
        status = try? await http.ensureForeverBox(id: agentId)
    }
    guard var current = status else { return nil }

    let startingStates: Set<String> = ["starting", "booting", "initializing"]
    var polls = 0
    while startingStates.contains(current.state.lowercased()), polls < 12 {
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        if Task.isCancelled { return nil }
        guard let next = try? await http.getForeverBoxStatus(id: agentId) else { break }
        current = next
        polls += 1
    }

    guard current.state.lowercased() == "running",
          let path = current.vncUrl,
          let url = resolveVncURL(baseURL: await http.currentBaseURL(), path: path, viewOnly: !interactive) else {
        return nil
    }
    let token = await http.currentToken()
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
        self.pointerMode = (saved == "direct" || saved == "trackpad") ? saved! : "trackpad"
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
        let normalized = mode == "direct" ? "direct" : "trackpad"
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

    func zoomIn() {
        setZoom(zoomScale + 0.25)
    }

    func zoomOut() {
        setZoom(zoomScale - 0.25)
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

    func sendCtrlAltDel() {
        execCommand(["rokbotVncCmd": "sendCtrlAltDel"])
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

private enum WorkstationColors {
    static let bgRoot = Color(red: 0x0B / 255.0, green: 0x11 / 255.0, blue: 0x20 / 255.0)
    static let bgBar = Color(red: 0x11 / 255.0, green: 0x18 / 255.0, blue: 0x27 / 255.0)
    static let bgSurface = Color(red: 0x1E / 255.0, green: 0x29 / 255.0, blue: 0x3B / 255.0)
    static let border = Color(red: 0x33 / 255.0, green: 0x41 / 255.0, blue: 0x55 / 255.0)
    static let textPrimary = Color(red: 0xF8 / 255.0, green: 0xFA / 255.0, blue: 0xFC / 255.0)
    static let textSecondary = Color(red: 0x94 / 255.0, green: 0xA3 / 255.0, blue: 0xB8 / 255.0)
    static let accentBlue = Color(red: 0x25 / 255.0, green: 0x63 / 255.0, blue: 0xEB / 255.0)
    static let accentBlueLight = Color(red: 0x60 / 255.0, green: 0xA5 / 255.0, blue: 0xFA / 255.0)
    static let accentGreen = Color(red: 0x22 / 255.0, green: 0xC5 / 255.0, blue: 0x5E / 255.0)
    static let accentAmber = Color(red: 0xF5 / 255.0, green: 0x9E / 255.0, blue: 0x0B / 255.0)
    static let accentRed = Color(red: 0xEF / 255.0, green: 0x44 / 255.0, blue: 0x44 / 255.0)
}

struct VNCWebViewSheet: View {
    let title: String
    let vncURL: URL
    let token: String?
    let initialInteractive: Bool
    var onHandBack: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @StateObject private var controller: VNCWebController
    @State private var clipboardText: String = ""
    @State private var showClipboardSheet = false
    @State private var showHelpSheet = false
    @State private var showKeyboardBar = false
    @State private var typedText: String = ""
    @State private var stickyCtrl = false
    @State private var stickyAlt = false
    @State private var stickyShift = false
    @State private var stickyMeta = false
    @FocusState private var textInputFocused: Bool

    init(
        title: String,
        vncURL: URL,
        token: String?,
        interactive: Bool = false,
        onHandBack: (() -> Void)? = nil
    ) {
        self.title = title
        self.vncURL = vncURL
        self.token = token
        self.initialInteractive = interactive
        self.onHandBack = onHandBack
        _controller = StateObject(wrappedValue: VNCWebController(interactive: interactive))
    }

    private var workstationTitle: String {
        if title.isEmpty || title == "noVNC" {
            return L10n.t("云电脑", "Cloud Computer")
        }
        return L10n.t("\(title) 的云电脑", "\(title)'s Computer")
    }

    private var statusColor: Color {
        if controller.loadError != nil { return WorkstationColors.accentRed }
        if controller.phase == "connected" || controller.phase == "reconnected" {
            return controller.interactive ? WorkstationColors.accentBlueLight : WorkstationColors.accentGreen
        }
        if controller.phase == "disconnected" { return WorkstationColors.accentRed }
        return WorkstationColors.accentAmber
    }

    private var statusText: String {
        if controller.loadError != nil {
            return L10n.t("连接失败", "Failed")
        }
        if controller.phase == "connected" || controller.phase == "reconnected" {
            let mode = controller.interactive ? L10n.t("已接管", "Controlling") : L10n.t("观看中", "Watching")
            return "\(mode) · \(controller.remoteWidth)×\(controller.remoteHeight)"
        }
        if controller.phase == "disconnected" {
            return L10n.t("已断开", "Disconnected")
        }
        return L10n.t("连接中…", "Connecting…")
    }

    var body: some View {
        VStack(spacing: 0) {
            topWorkstationBar
            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)

            ZStack(alignment: .top) {
                WorkstationColors.bgRoot

                VNCWebRepresentable(
                    url: vncURL,
                    bearerToken: token,
                    controller: controller
                )

                if controller.isLoading && controller.loadError == nil {
                    VStack(spacing: 10) {
                        ProgressView()
                            .tint(WorkstationColors.accentBlueLight)
                        Text(L10n.t("正在连接云电脑…", "Connecting to cloud computer…"))
                            .font(.system(size: 13))
                            .foregroundStyle(WorkstationColors.textSecondary)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 14)
                    .background(WorkstationColors.bgBar.opacity(0.94))
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(WorkstationColors.border, lineWidth: 1))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .allowsHitTesting(false)
                }

                if let loadError = controller.loadError {
                    VStack(spacing: 12) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.system(size: 28))
                            .foregroundStyle(WorkstationColors.accentRed)
                        Text(L10n.t("桌面连接失败", "Desktop connection failed"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(WorkstationColors.textPrimary)
                        Text(loadError)
                            .font(.system(size: 13))
                            .foregroundStyle(WorkstationColors.textSecondary)
                            .multilineTextAlignment(.center)
                            .lineLimit(4)
                        Button {
                            controller.triggerReload()
                        } label: {
                            Label(L10n.t("重新加载", "Reload"), systemImage: "arrow.clockwise")
                                .font(.system(size: 14, weight: .medium))
                                .padding(.horizontal, 16)
                                .padding(.vertical, 9)
                                .background(WorkstationColors.accentBlue)
                                .foregroundStyle(.white)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 4)
                    }
                    .padding(24)
                    .frame(maxWidth: 320)
                    .background(WorkstationColors.bgBar)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(WorkstationColors.border, lineWidth: 1))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .padding(20)
                }

                if !controller.interactive && controller.loadError == nil {
                    Button {
                        controller.setViewOnly(false)
                    } label: {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(WorkstationColors.accentGreen)
                                .frame(width: 7, height: 7)
                            Text(L10n.t("观看模式 · 点击「接管控制」以操作", "Watch mode · Tap Take Control to operate"))
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(WorkstationColors.textPrimary)
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 13)
                        .padding(.vertical, 7)
                        .background(WorkstationColors.bgRoot.opacity(0.9))
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(WorkstationColors.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .padding(.horizontal, 16)
                    .padding(.top, 10)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if showKeyboardBar {
                keyboardInputBar
            }

            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)
            bottomControlDock
        }
        .background(WorkstationColors.bgBar.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .sheet(isPresented: $showClipboardSheet) {
            clipboardSyncSheet
        }
        .sheet(isPresented: $showHelpSheet) {
            usingComputerHelpSheet
        }
    }

    private var topWorkstationBar: some View {
        HStack(spacing: 8) {
            Button {
                dismiss()
            } label: {
                Text(L10n.t("关闭", "Close"))
                    .font(.system(size: 13.5, weight: .medium))
                    .foregroundStyle(WorkstationColors.textPrimary)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 7)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(WorkstationColors.border, lineWidth: 1))
            }
            .buttonStyle(.plain)

            VStack(alignment: .leading, spacing: 2) {
                Text(workstationTitle)
                    .font(.system(size: 14.5, weight: .semibold))
                    .foregroundStyle(WorkstationColors.textPrimary)
                    .lineLimit(1)
                HStack(spacing: 5) {
                    Circle()
                        .fill(statusColor)
                        .frame(width: 7, height: 7)
                    Text(statusText)
                        .font(.system(size: 11, weight: .medium).monospacedDigit())
                        .foregroundStyle(WorkstationColors.textSecondary)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            Button {
                controller.resetZoom()
            } label: {
                Text("\(Int((controller.zoomScale * 100.0).rounded()))%")
                    .font(.system(size: 11.5, weight: .semibold).monospacedDigit())
                    .foregroundStyle(controller.zoomScale > 1.01 ? WorkstationColors.accentBlueLight : WorkstationColors.textPrimary)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(controller.zoomScale > 1.01 ? WorkstationColors.accentBlueLight : WorkstationColors.border, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.t("重置缩放", "Reset zoom"))

            Button {
                showHelpSheet = true
            } label: {
                Image(systemName: "questionmark")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(WorkstationColors.textPrimary)
                    .frame(width: 32, height: 32)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(WorkstationColors.border, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.t("使用说明", "Using the computer"))

            Button {
                if controller.interactive {
                    controller.setViewOnly(true)
                    onHandBack?()
                } else {
                    controller.setViewOnly(false)
                }
            } label: {
                Text(controller.interactive ? L10n.t("交还给 Bot", "Hand back") : L10n.t("接管控制", "Take Control"))
                    .font(.system(size: 12.5, weight: .semibold))
                    .foregroundStyle(controller.interactive ? Color(red: 0xFB / 255.0, green: 0xBF / 255.0, blue: 0x24 / 255.0) : .white)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 7)
                    .background(controller.interactive ? WorkstationColors.bgSurface : WorkstationColors.accentBlue)
                    .clipShape(Capsule())
                    .overlay(
                        Capsule().stroke(
                            controller.interactive ? WorkstationColors.accentAmber : WorkstationColors.accentBlue,
                            lineWidth: 1
                        )
                    )
            }
            .buttonStyle(.plain)

            Button {
                controller.triggerReload()
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(WorkstationColors.textPrimary)
                    .frame(width: 32, height: 32)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(WorkstationColors.border, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.t("重新加载", "Reload"))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(WorkstationColors.bgBar)
    }

    private var keyboardInputBar: some View {
        VStack(spacing: 8) {
            Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    stickyModChip("Ctrl", active: $stickyCtrl)
                    stickyModChip("Alt", active: $stickyAlt)
                    stickyModChip("Shift", active: $stickyShift)
                    stickyModChip("Win", active: $stickyMeta)
                    quickKeyChip("←") { sendWithSticky(key: "ArrowLeft", code: "ArrowLeft") }
                    quickKeyChip("↑") { sendWithSticky(key: "ArrowUp", code: "ArrowUp") }
                    quickKeyChip("↓") { sendWithSticky(key: "ArrowDown", code: "ArrowDown") }
                    quickKeyChip("→") { sendWithSticky(key: "ArrowRight", code: "ArrowRight") }
                }
                .padding(.horizontal, 12)
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    quickKeyChip("Esc") { sendWithSticky(key: "Escape", code: "Escape") }
                    quickKeyChip("Tab") { sendWithSticky(key: "Tab", code: "Tab") }
                    quickKeyChip("Enter") { sendWithSticky(key: "Enter", code: "Enter") }
                    quickKeyChip("⌫") { sendWithSticky(key: "Backspace", code: "Backspace") }
                    quickKeyChip("Ctrl+C") { clearStickyMods(); controller.sendKey(key: "c", code: "KeyC", ctrl: true) }
                    quickKeyChip("Ctrl+V") { clearStickyMods(); controller.sendKey(key: "v", code: "KeyV", ctrl: true) }
                    quickKeyChip("Ctrl+Alt+Del") { clearStickyMods(); controller.sendCtrlAltDel() }
                }
                .padding(.horizontal, 12)
            }

            HStack(spacing: 8) {
                TextField(L10n.t("输入文本发送到云电脑…", "Type text to remote computer…"), text: $typedText)
                    .font(.system(size: 14))
                    .foregroundStyle(WorkstationColors.textPrimary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(WorkstationColors.border, lineWidth: 1))
                    .focused($textInputFocused)
                    .submitLabel(.send)
                    .onSubmit {
                        sendTypedText()
                    }

                Button {
                    sendTypedText()
                } label: {
                    Text(L10n.t("发送", "Send"))
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(WorkstationColors.accentBlue)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
        }
        .background(WorkstationColors.bgBar)
    }

    private func stickyModChip(_ label: String, active: Binding<Bool>) -> some View {
        Button {
            active.wrappedValue.toggle()
        } label: {
            Text(label)
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .foregroundStyle(.white)
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .background(active.wrappedValue ? WorkstationColors.accentBlue : WorkstationColors.bgSurface)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .stroke(active.wrappedValue ? WorkstationColors.accentBlueLight : WorkstationColors.border, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    private func sendWithSticky(key: String, code: String) {
        controller.sendKey(
            key: key,
            code: code,
            ctrl: stickyCtrl,
            alt: stickyAlt,
            shift: stickyShift,
            meta: stickyMeta
        )
        clearStickyMods()
    }

    private func clearStickyMods() {
        stickyCtrl = false
        stickyAlt = false
        stickyShift = false
        stickyMeta = false
    }

    private func quickKeyChip(_ label: String, active: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(label)
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .foregroundStyle(active ? .white : WorkstationColors.textPrimary)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(active ? WorkstationColors.accentBlue : WorkstationColors.bgSurface)
                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .stroke(active ? WorkstationColors.accentBlueLight : WorkstationColors.border, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
    }

    private var bottomControlDock: some View {
        VStack(spacing: 6) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    Button {
                        let nextMode = controller.pointerMode == "trackpad" ? "direct" : "trackpad"
                        controller.setPointerMode(nextMode)
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: controller.pointerMode == "trackpad" ? "rectangle.and.hand.point.up.left" : "hand.tap")
                                .font(.system(size: 12, weight: .semibold))
                            Text(controller.pointerMode == "trackpad" ? L10n.t("触控板", "Trackpad") : L10n.t("直触", "Direct"))
                                .font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(WorkstationColors.textPrimary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(controller.pointerMode == "trackpad" ? WorkstationColors.accentBlue : WorkstationColors.bgSurface)
                        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).stroke(WorkstationColors.border, lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    if controller.pointerMode == "trackpad" {
                        quickKeyChip(L10n.t("回中", "Recenter")) {
                            controller.recenter()
                        }
                    }

                    quickKeyChip(
                        "Fit",
                        active: controller.resizeMode == "scale" && controller.zoomScale <= 1.01
                    ) {
                        controller.setResizeMode("scale")
                        controller.resetZoom()
                    }
                    quickKeyChip("−") { controller.zoomOut() }
                    quickKeyChip(
                        "\(Int((controller.zoomScale * 100.0).rounded()))%",
                        active: controller.zoomScale > 1.01 && abs(controller.zoomScale - 2.0) >= 0.05
                    ) {
                        controller.resetZoom()
                    }
                    quickKeyChip("+") { controller.zoomIn() }
                    quickKeyChip(
                        "200%",
                        active: abs(controller.zoomScale - 2.0) < 0.05
                    ) {
                        if abs(controller.zoomScale - 2.0) < 0.05 {
                            controller.resetZoom()
                        } else {
                            controller.setZoom(2.0)
                        }
                    }
                }
                .padding(.horizontal, 12)
            }

            HStack(spacing: 8) {
                Button {
                    showKeyboardBar.toggle()
                    if showKeyboardBar {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.08) {
                            textInputFocused = true
                        }
                    } else {
                        textInputFocused = false
                    }
                } label: {
                    dockButtonLabel(
                        icon: "keyboard",
                        text: L10n.t("键盘", "Keys"),
                        active: showKeyboardBar
                    )
                }
                .buttonStyle(.plain)

                Button {
                    clipboardText = UIPasteboard.general.string ?? ""
                    showClipboardSheet = true
                } label: {
                    dockButtonLabel(
                        icon: "doc.on.clipboard",
                        text: L10n.t("剪贴板", "Clipboard"),
                        active: false
                    )
                }
                .buttonStyle(.plain)

                Button {
                    let nextMode = controller.resizeMode == "scale" ? "off" : "scale"
                    controller.setResizeMode(nextMode)
                } label: {
                    dockButtonLabel(
                        icon: "arrow.up.left.and.arrow.down.right",
                        text: controller.resizeMode == "scale" ? L10n.t("自适应", "Fit") : "1:1",
                        active: controller.resizeMode != "scale"
                    )
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
        }
        .padding(.vertical, 8)
        .background(WorkstationColors.bgBar)
    }

    private var clipboardSyncSheet: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 14) {
                Text(L10n.t("来自云电脑的剪贴板", "From Remote Computer"))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(WorkstationColors.textSecondary)

                HStack(spacing: 10) {
                    Text(controller.remoteClipboard.isEmpty ? L10n.t("（暂无内容）", "(Empty)") : controller.remoteClipboard)
                        .font(.system(size: 13, design: .monospaced))
                        .foregroundStyle(controller.remoteClipboard.isEmpty ? WorkstationColors.textSecondary : WorkstationColors.textPrimary)
                        .lineLimit(4)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(WorkstationColors.bgSurface)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))

                    Button {
                        guard !controller.remoteClipboard.isEmpty else { return }
                        UIPasteboard.general.string = controller.remoteClipboard
                    } label: {
                        Text(L10n.t("复制到本机", "Copy"))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 9)
                            .background(controller.remoteClipboard.isEmpty ? WorkstationColors.bgSurface : WorkstationColors.accentGreen)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(controller.remoteClipboard.isEmpty)
                }

                Divider().overlay(WorkstationColors.border)

                Text(L10n.t("发送到云电脑剪贴板", "Paste to Remote Computer"))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(WorkstationColors.textSecondary)

                TextEditor(text: $clipboardText)
                    .font(.system(size: 14))
                    .scrollContentBackground(.hidden)
                    .padding(10)
                    .frame(minHeight: 110, maxHeight: 180)
                    .background(WorkstationColors.bgSurface)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(WorkstationColors.border, lineWidth: 1))

                Button {
                    controller.sendClipboard(clipboardText)
                    showClipboardSheet = false
                } label: {
                    Text(L10n.t("发送到云电脑", "Send to Remote"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        .background(WorkstationColors.accentBlue)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)

                Spacer()
            }
            .padding(18)
            .background(WorkstationColors.bgBar.ignoresSafeArea())
            .navigationTitle(L10n.t("双向剪贴板", "Clipboard Sync"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(L10n.t("关闭", "Close")) {
                        showClipboardSheet = false
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .presentationDetents([.medium])
    }

    private var usingComputerHelpSheet: some View {
        NavigationStack {
            List {
                Section(L10n.t("操作方式", "Moving around")) {
                    helpRow(icon: "eye", title: L10n.t("接管控制", "Take control"), detail: L10n.t("默认处于观看模式，点击底部或顶部「接管控制」即可操作。", "You start out watching. Tap Take control to click and type."))
                    helpRow(icon: "arrow.up.arrow.down", title: L10n.t("双指滚动", "Scroll"), detail: L10n.t("100% 缩放下双指滑动可滚动远程窗口。", "Drag with two fingers."))
                    helpRow(icon: "cursorarrow.click", title: L10n.t("点击与拖拽", "Click and drag"), detail: L10n.t("直触模式下轻点即点击，单指拖动；触控板模式下双击并按住可拖拽。", "Tap to click where you tapped. One finger drags."))
                    helpRow(icon: "contextualmenu.and.cursorarrow", title: L10n.t("右键菜单", "Right-click"), detail: L10n.t("双指轻点或长按触发右键。", "Tap with two fingers, or press and hold."))
                    helpRow(icon: "plus.magnifyingglass", title: L10n.t("双指缩放 (1.0x–4.0x)", "Zoom in"), detail: L10n.t("双指捏合围绕中心放大，放大后双指拖拽可平移画布。", "Pinch to zoom. Zoomed in, two fingers pan instead of scrolling."))
                }
                Section(L10n.t("触控板、键盘与剪贴板", "Trackpad, keyboard & clipboard")) {
                    helpRow(icon: "rectangle.and.hand.point.up.left", title: L10n.t("触控板模式", "Trackpad mode"), detail: L10n.t("可在触控板与直触模式间切换，并支持一键回中虚拟光标。", "Switch Trackpad vs Direct Touch and Recenter virtual cursor."))
                    helpRow(icon: "keyboard", title: L10n.t("键盘与组合键", "Keyboard & shortcuts"), detail: L10n.t("支持 Ctrl/Alt/Shift/Win 粘滞修饰键、方向键和系统输入法。", "Sticky modifiers, arrow keys, shortcuts, and native keyboard."))
                    helpRow(icon: "doc.on.clipboard", title: L10n.t("双向剪贴板", "Clipboard sync"), detail: L10n.t("支持粘贴到云电脑，也可复制云电脑剪贴板回本机。", "Send text to remote or copy remote clipboard to your device."))
                }
            }
            .navigationTitle(L10n.t("使用说明", "Using the computer"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(L10n.t("完成", "Done")) {
                        showHelpSheet = false
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .presentationDetents([.medium, .large])
    }

    private func helpRow(icon: String, title: String, detail: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16))
                .foregroundStyle(WorkstationColors.accentBlueLight)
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

    private func dockButtonLabel(icon: String, text: String, active: Bool) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.system(size: 13.5, weight: .semibold))
            Text(text)
                .font(.system(size: 12.5, weight: .semibold))
                .lineLimit(1)
        }
        .foregroundStyle(WorkstationColors.textPrimary)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 9)
        .background(active ? WorkstationColors.accentBlue : WorkstationColors.bgSurface)
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(active ? WorkstationColors.accentBlueLight : WorkstationColors.border, lineWidth: 1)
        )
    }

    private func sendTypedText() {
        guard !typedText.isEmpty else { return }
        controller.typeText(typedText)
        typedText = ""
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
        // Suppress benign ResizeObserver loop notifications before noVNC registers global error handlers.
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
        web.backgroundColor = UIColor(red: 0x0B / 255.0, green: 0x11 / 255.0, blue: 0x20 / 255.0, alpha: 1.0)
        web.scrollView.backgroundColor = web.backgroundColor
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
            controller?.loadError = L10n.t("桌面渲染进程已中断，请点击重新加载", "Desktop renderer stopped — tap Reload")
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor () -> Void
        ) {
            // Never surface ResizeObserver or stray web alert panels as blocking native dialogs.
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
