import RokBotCore
import SwiftUI
import WebKit

struct VNCLaunchPayload: Identifiable {
    let id = UUID()
    let url: URL
    let token: String?
}

/// Resolves a relative `/vnc/...` path (or full URL) against `baseURL` without altering query percent encoding.
func resolveVncURL(baseURL: URL?, path: String) -> URL? {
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
    if url.scheme?.lowercased() == "http", url.absoluteString.contains("encrypt=1") {
        let updated = url.absoluteString.replacingOccurrences(
            of: #"(^|[?&])encrypt=1(&|$)"#,
            with: "$1encrypt=0$2",
            options: .regularExpression
        )
        return URL(string: updated) ?? url
    }
    return url
}

/// Ensures the bot's ForeverBox desktop is running (polling briefly if booting) before returning a VNC launch payload.
@MainActor
func ensureRunningVncURL(
    http: RokBotHTTPClient,
    agentId: String,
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
          let url = resolveVncURL(baseURL: await http.currentBaseURL(), path: path) else {
        return nil
    }
    let token = await http.currentToken()
    return VNCLaunchPayload(url: url, token: token)
}

struct VNCWebViewSheet: View {
    let title: String
    let vncURL: URL
    let token: String?
    var onHandBack: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var clipboardText: String = ""
    @State private var showClipboardPrompt = false
    @State private var isLoading = true
    @State private var loadError: String? = nil
    @State private var reloadNonce = 0

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            ZStack {
                p.bgPaper.ignoresSafeArea()
                VNCWebRepresentable(
                    url: vncURL,
                    bearerToken: token,
                    reloadNonce: reloadNonce,
                    isLoading: $isLoading,
                    loadError: $loadError
                )
                .ignoresSafeArea(edges: .bottom)

                if isLoading && loadError == nil {
                    VStack(spacing: 10) {
                        ProgressView()
                            .tint(p.blueAccent)
                        Text(L10n.t("正在连接远程桌面…", "Connecting to desktop…"))
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 14)
                    .background(p.bgCard.opacity(0.95))
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(p.border, lineWidth: 1))
                    .allowsHitTesting(false)
                }

                if let loadError {
                    VStack(spacing: 12) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.system(size: 28))
                            .foregroundStyle(p.danger)
                        Text(L10n.t("桌面连接失败", "Desktop connection failed"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(p.textPrimary)
                        Text(loadError)
                            .font(.system(size: 13))
                            .foregroundStyle(p.textSecondary)
                            .multilineTextAlignment(.center)
                            .lineLimit(4)
                        Button {
                            triggerReload()
                        } label: {
                            Label(L10n.t("重新加载", "Reload"), systemImage: "arrow.clockwise")
                                .font(.system(size: 14, weight: .medium))
                                .padding(.horizontal, 16)
                                .padding(.vertical, 9)
                                .background(p.blueAccent)
                                .foregroundStyle(.white)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 4)
                    }
                    .padding(24)
                    .frame(maxWidth: 320)
                    .background(p.bgCard)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(p.border, lineWidth: 1))
                    .padding(20)
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        triggerReload()
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .accessibilityLabel(L10n.t("重新加载", "Reload"))

                    Button {
                        clipboardText = UIPasteboard.general.string ?? ""
                        showClipboardPrompt = true
                    } label: {
                        Image(systemName: "doc.on.clipboard")
                    }
                    if let onHandBack {
                        Button(L10n.t("交还控制权", "Hand back")) {
                            onHandBack()
                            dismiss()
                        }
                        .foregroundStyle(p.blueAccent)
                    }
                }
            }
            .alert(L10n.t("剪贴板", "Clipboard"), isPresented: $showClipboardPrompt) {
                TextField(L10n.t("发送到远程桌面", "Send to remote"), text: $clipboardText)
                Button(L10n.t("复制", "Copy")) {
                    UIPasteboard.general.string = clipboardText
                }
                Button(L10n.t("取消", "Cancel"), role: .cancel) {}
            }
        }
    }

    private func triggerReload() {
        loadError = nil
        isLoading = true
        reloadNonce += 1
    }
}

struct VNCWebRepresentable: UIViewRepresentable {
    let url: URL
    let bearerToken: String?
    let reloadNonce: Int
    @Binding var isLoading: Bool
    @Binding var loadError: String?

    func makeCoordinator() -> Coordinator {
        Coordinator(isLoading: $isLoading, loadError: $loadError)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.allowsBackForwardNavigationGestures = false
        web.scrollView.bounces = false
        web.navigationDelegate = context.coordinator
        context.coordinator.loadedURL = url
        context.coordinator.lastReloadNonce = reloadNonce
        web.load(makeRequest())
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        let coord = context.coordinator
        if coord.lastReloadNonce != reloadNonce || coord.loadedURL != url {
            coord.lastReloadNonce = reloadNonce
            coord.loadedURL = url
            coord.httpErrorRecorded = false
            uiView.load(makeRequest())
        }
    }

    private func makeRequest() -> URLRequest {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        if let bearerToken, !bearerToken.isEmpty {
            req.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }
        return req
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        @Binding var isLoading: Bool
        @Binding var loadError: String?
        var loadedURL: URL?
        var lastReloadNonce: Int = 0
        var httpErrorRecorded: Bool = false

        init(isLoading: Binding<Bool>, loadError: Binding<String?>) {
            _isLoading = isLoading
            _loadError = loadError
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            httpErrorRecorded = false
            Task { @MainActor in
                self.isLoading = true
                self.loadError = nil
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            Task { @MainActor in
                self.isLoading = false
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
        ) {
            if navigationResponse.isForMainFrame,
               let http = navigationResponse.response as? HTTPURLResponse,
               http.statusCode >= 400 {
                httpErrorRecorded = true
                let code = http.statusCode
                Task { @MainActor in
                    self.isLoading = false
                    self.loadError = L10n.t("桌面连接异常 (HTTP \(code))", "Desktop HTTP error (\(code))")
                }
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
            Task { @MainActor in
                self.isLoading = false
                self.loadError = L10n.t("桌面渲染进程已中断，请点击重新加载", "Desktop renderer stopped — tap Reload")
            }
        }

        private func handleError(_ error: Error) {
            let nsErr = error as NSError
            if nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled {
                return
            }
            if httpErrorRecorded && nsErr.domain == "WebKitErrorDomain" && nsErr.code == 102 {
                return
            }
            let desc = error.localizedDescription
            Task { @MainActor in
                self.isLoading = false
                self.loadError = desc
            }
        }
    }
}
