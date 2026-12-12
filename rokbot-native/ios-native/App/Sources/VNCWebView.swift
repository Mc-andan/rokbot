import RokBotCore
import SwiftUI
import WebKit

struct VNCWebViewSheet: View {
    let title: String
    let vncURL: URL
    let token: String?
    var onHandBack: (() -> Void)? = nil

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var clipboardText: String = ""
    @State private var showClipboardPrompt = false

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        NavigationStack {
            VNCWebRepresentable(url: vncURL, bearerToken: token)
                .ignoresSafeArea(edges: .bottom)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(L10n.t("关闭", "Close")) { dismiss() }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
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
}

struct VNCWebRepresentable: UIViewRepresentable {
    let url: URL
    let bearerToken: String?

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        var req = URLRequest(url: url)
        if let bearerToken, !bearerToken.isEmpty {
            req.setValue("Bearer \(bearerToken)", forHTTPHeaderField: "Authorization")
        }
        web.load(req)
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
