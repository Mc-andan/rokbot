import RokBotCore
import SwiftUI
import UIKit

struct WebhookManagerView: View {
    @Bindable var session: AppSessionViewModel
    var agentId: String? = nil
    var agentName: String? = nil
    var embeddedInNavigation: Bool = false

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    @State private var webhooks: [WebhookRecord] = []
    @State private var isLoading: Bool = false
    @State private var errorMessage: String? = nil
    @State private var showCreateSheet: Bool = false
    @State private var createdSecretBanner: (name: String, secret: String)? = nil
    @State private var logsWebhook: WebhookRecord? = nil
    @State private var deletingWebhook: WebhookRecord? = nil
    @State private var testingId: String? = nil

    private var pageTitle: String {
        if let agentName, !agentName.isEmpty {
            return L10n.t("\(agentName) · Webhook", "\(agentName) · Webhooks")
        }
        return L10n.t("Webhook 管理", "Webhooks")
    }

    var body: some View {
        let p = RokBotPalette.forScheme(scheme)
        let accent = PluginVisualHelper.accentColor(session: session, fallback: p.blueAccent)

        Group {
            if embeddedInNavigation {
                contentBody(palette: p, accent: accent)
            } else {
                NavigationStack {
                    contentBody(palette: p, accent: accent)
                        .navigationTitle(pageTitle)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button(L10n.t("关闭", "Close")) { dismiss() }
                            }
                            ToolbarItem(placement: .topBarTrailing) {
                                Button {
                                    showCreateSheet = true
                                } label: {
                                    Image(systemName: "plus")
                                }
                                .accessibilityLabel(L10n.t("新建 Webhook", "Create Webhook"))
                            }
                        }
                }
            }
        }
        .navigationTitle(embeddedInNavigation ? pageTitle : "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if embeddedInNavigation {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showCreateSheet = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel(L10n.t("新建 Webhook", "Create Webhook"))
                }
            }
        }
        .task { await loadWebhooks() }
        .sheet(isPresented: $showCreateSheet) {
            CreateWebhookSheet(session: session, agentId: agentId, accent: accent) { created in
                if let sec = created.secret, !sec.isEmpty {
                    createdSecretBanner = (created.webhook.name, sec)
                }
                Task { await loadWebhooks() }
            }
        }
        .sheet(item: $logsWebhook) { wh in
            WebhookLogsSheet(webhook: wh, session: session)
        }
        .alert(
            L10n.t("删除 Webhook？", "Delete Webhook?"),
            isPresented: Binding(get: { deletingWebhook != nil }, set: { if !$0 { deletingWebhook = nil } })
        ) {
            Button(L10n.t("删除", "Delete"), role: .destructive) {
                if let wh = deletingWebhook {
                    deletingWebhook = nil
                    Task { await deleteWebhook(wh) }
                }
            }
            Button(L10n.t("取消", "Cancel"), role: .cancel) { deletingWebhook = nil }
        } message: {
            if let wh = deletingWebhook {
                Text(L10n.t("将删除「\(wh.name)」，触发链接与签名密钥立即失效。", "Deletes \"\(wh.name)\" and invalidates its inbound trigger URL & secret."))
            }
        }
    }

    @ViewBuilder
    private func contentBody(palette p: RokBotPalette, accent: Color) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let banner = createdSecretBanner {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Image(systemName: "key.fill")
                                .foregroundStyle(p.warning)
                            Text(L10n.t("「\(banner.name)」HMAC 签名密钥（仅显示一次）", "\"\(banner.name)\" HMAC Secret (shown once)"))
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(p.textPrimary)
                            Spacer()
                            Button {
                                createdSecretBanner = nil
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(p.textSecondary)
                            }
                            .buttonStyle(.plain)
                        }
                        Text(banner.secret)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(p.textPrimary)
                            .textSelection(.enabled)
                        Button {
                            UIPasteboard.general.string = banner.secret
                            RokBotHaptics.confirm()
                            session.showToast(L10n.t("已复制 HMAC 密钥", "HMAC secret copied"))
                        } label: {
                            Label(L10n.t("复制密钥", "Copy Secret"), systemImage: "doc.on.doc")
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(accent)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(14)
                    .background(p.warning.opacity(scheme == .dark ? 0.16 : 0.1))
                    .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                            .stroke(p.warning.opacity(0.4), lineWidth: 1)
                    )
                }

                if let errorMessage {
                    Text(errorMessage)
                        .font(.system(size: 13))
                        .foregroundStyle(p.danger)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(p.danger.opacity(0.1))
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }

                if isLoading && webhooks.isEmpty {
                    HStack {
                        Spacer()
                        ProgressView().padding(32)
                        Spacer()
                    }
                } else if webhooks.isEmpty {
                    VStack(spacing: 12) {
                        ContentUnavailableView(
                            L10n.t("暂无 Webhook", "No Webhooks Yet"),
                            systemImage: "arrow.triangle.branch",
                            description: Text(L10n.t(
                                "创建入站触发器或出站 HMAC 事件推送。",
                                "Create inbound triggers or outbound HMAC event webhooks."
                            ))
                        )
                        Button {
                            showCreateSheet = true
                        } label: {
                            Label(L10n.t("新建 Webhook", "New Webhook"), systemImage: "plus")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 18)
                                .frame(height: 40)
                                .background(accent)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 20)
                } else {
                    ForEach(webhooks) { wh in
                        webhookCard(wh, palette: p, accent: accent)
                    }
                }
            }
            .padding(16)
        }
        .background(p.bgPaper.ignoresSafeArea())
        .refreshable {
            await loadWebhooks()
        }
    }

    @ViewBuilder
    private func webhookCard(_ wh: WebhookRecord, palette p: RokBotPalette, accent: Color) -> some View {
        let isTesting = testingId == wh.id
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(wh.name)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(p.textPrimary)
                        Text(wh.direction.uppercased())
                            .font(.system(size: 10, weight: .bold, design: .monospaced))
                            .foregroundStyle(accent)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(accent.opacity(0.12))
                            .clipShape(Capsule())
                    }
                    if !wh.targetUrl.isEmpty {
                        Text(wh.targetUrl)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(1)
                    } else {
                        Text(wh.inboundUrl)
                            .font(.system(size: 12, design: .monospaced))
                            .foregroundStyle(p.textSecondary)
                            .lineLimit(1)
                    }
                }
                Spacer()
                Toggle("", isOn: Binding(
                    get: { wh.enabled },
                    set: { next in Task { await toggleWebhook(wh, enabled: next) } }
                ))
                .labelsHidden()
                .toggleStyle(RokBotMonochromeToggleStyle())
            }

            if !wh.events.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(wh.events, id: \.self) { ev in
                            Text(ev)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(p.textSecondary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(p.bgSurface2)
                                .clipShape(Capsule())
                        }
                    }
                }
            }

            if let status = wh.lastStatus {
                HStack(spacing: 6) {
                    Circle()
                        .fill((200..<300).contains(status) ? p.success : p.danger)
                        .frame(width: 7, height: 7)
                    Text("HTTP \(status)")
                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                        .foregroundStyle(p.textSecondary)
                    if let ts = wh.lastDeliveryAtMs {
                        Text("· \(RokBotDateFormatter.chatSeparator(ts))")
                            .font(.system(size: 11.5))
                            .foregroundStyle(p.textMuted)
                    }
                }
            }

            HStack(spacing: 8) {
                Button {
                    Task { await copyInboundUrl(wh) }
                } label: {
                    Label(L10n.t("复制入站链接", "Copy URL"), systemImage: "link")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)

                Button {
                    Task { await testWebhook(wh) }
                } label: {
                    HStack(spacing: 4) {
                        if isTesting { ProgressView().scaleEffect(0.65) }
                        Text(L10n.t("测试", "Test"))
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(accent)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(accent.opacity(0.12))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(isTesting)

                Button {
                    logsWebhook = wh
                } label: {
                    Text(L10n.t("日志", "Logs"))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(p.textPrimary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(p.bgSurface2)
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)

                Spacer()

                Button {
                    deletingWebhook = wh
                } label: {
                    Image(systemName: "trash")
                        .font(.system(size: 13))
                        .foregroundStyle(p.danger)
                        .frame(width: 30, height: 30)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(L10n.t("删除", "Delete"))
            }
        }
        .padding(14)
        .background(p.bgCard)
        .clipShape(RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: RokBotRadius.card, style: .continuous)
                .stroke(p.border, lineWidth: RokBotSize.border)
        )
    }

    private func loadWebhooks() async {
        isLoading = true
        errorMessage = nil
        defer { isLoading = false }
        do {
            webhooks = try await session.http.listWebhooks(agentId: agentId)
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func toggleWebhook(_ wh: WebhookRecord, enabled: Bool) async {
        do {
            _ = try await session.http.updateWebhook(id: wh.id, patch: ["enabled": .bool(enabled)])
            RokBotHaptics.tick()
            await loadWebhooks()
        } catch {
            RokBotHaptics.reject()
            errorMessage = error.localizedDescription
        }
    }

    private func testWebhook(_ wh: WebhookRecord) async {
        testingId = wh.id
        defer { testingId = nil }
        do {
            let log = try await session.http.testWebhook(id: wh.id)
            if log?.ok == true {
                RokBotHaptics.confirm()
                session.showToast(L10n.t("测试投递成功 (HTTP \(log?.statusCode ?? 200))", "Test delivered (HTTP \(log?.statusCode ?? 200))"))
            } else {
                RokBotHaptics.reject()
                session.showToast(log?.error ?? L10n.t("测试投递失败", "Test delivery failed"))
            }
            await loadWebhooks()
        } catch {
            RokBotHaptics.reject()
            errorMessage = error.localizedDescription
        }
    }

    private func deleteWebhook(_ wh: WebhookRecord) async {
        do {
            try await session.http.deleteWebhook(id: wh.id)
            RokBotHaptics.confirm()
            await loadWebhooks()
        } catch {
            RokBotHaptics.reject()
            errorMessage = error.localizedDescription
        }
    }

    private func copyInboundUrl(_ wh: WebhookRecord) async {
        let resolved = await session.http.resolveAbsoluteURL(pathOrUrl: wh.inboundUrl)?.absoluteString ?? wh.inboundUrl
        UIPasteboard.general.string = resolved
        RokBotHaptics.confirm()
        session.showToast(L10n.t("已复制入站触发链接", "Inbound URL copied"))
    }
}

private struct CreateWebhookSheet: View {
    let session: AppSessionViewModel
    let agentId: String?
    let accent: Color
    let onCreated: (WebhookCreateResult) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var name: String = ""
    @State private var direction: String = "both"
    @State private var targetUrl: String = ""
    @State private var selectedEvents: Set<String> = ["*"]
    @State private var saving: Bool = false
    @State private var error: String? = nil

    private let availableEvents = ["*", "message.received", "message.sent", "task.completed", "approval.requested"]

    var body: some View {
        NavigationStack {
            Form {
                if let error {
                    Text(error).foregroundStyle(.red).font(.caption)
                }
                Section(L10n.t("基本信息", "Details")) {
                    TextField(L10n.t("名称，例如 CI 通知", "Name, e.g. CI Alerts"), text: $name)
                    Picker(L10n.t("方向", "Direction"), selection: $direction) {
                        Text(L10n.t("双向 (Both)", "Both")).tag("both")
                        Text(L10n.t("出站推送 (Outbound)", "Outbound")).tag("outbound")
                        Text(L10n.t("入站触发 (Inbound)", "Inbound")).tag("inbound")
                    }
                    if direction != "inbound" {
                        TextField("https://example.com/webhook", text: $targetUrl)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                    }
                }
                Section(L10n.t("订阅事件", "Events")) {
                    ForEach(availableEvents, id: \.self) { ev in
                        Toggle(ev, isOn: Binding(
                            get: { selectedEvents.contains(ev) },
                            set: { on in
                                if on {
                                    if ev == "*" { selectedEvents = ["*"] }
                                    else {
                                        selectedEvents.remove("*")
                                        selectedEvents.insert(ev)
                                    }
                                } else {
                                    selectedEvents.remove(ev)
                                }
                            }
                        ))
                        .toggleStyle(RokBotMonochromeToggleStyle())
                    }
                }
            }
            .navigationTitle(L10n.t("新建 Webhook", "New Webhook"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("取消", "Cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L10n.t("创建", "Create")) {
                        Task { await submit() }
                    }
                    .disabled(saving || name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private func submit() async {
        saving = true
        error = nil
        defer { saving = false }
        do {
            let events = selectedEvents.isEmpty ? ["*"] : Array(selectedEvents)
            let res = try await session.http.createWebhook(
                name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                agentId: agentId,
                direction: direction,
                targetUrl: direction == "inbound" ? nil : targetUrl,
                events: events
            )
            RokBotHaptics.confirm()
            onCreated(res)
            dismiss()
        } catch {
            RokBotHaptics.reject()
            self.error = error.localizedDescription
        }
    }
}

private struct WebhookLogsSheet: View {
    let webhook: WebhookRecord
    let session: AppSessionViewModel

    @Environment(\.dismiss) private var dismiss
    @State private var logs: [WebhookDeliveryLog] = []
    @State private var isLoading: Bool = false

    var body: some View {
        NavigationStack {
            List {
                if isLoading && logs.isEmpty {
                    ProgressView()
                } else if logs.isEmpty {
                    ContentUnavailableView(L10n.t("暂无投递记录", "No delivery logs"), systemImage: "tray")
                } else {
                    ForEach(logs) { log in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("HTTP \(log.statusCode)")
                                    .font(.system(size: 13, weight: .bold, design: .monospaced))
                                    .foregroundStyle(log.ok ? .green : .red)
                                if let ms = log.latencyMs {
                                    Text("· \(ms)ms")
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(RokBotDateFormatter.chatSeparator(log.receivedAtMs))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                            if let err = log.error, !err.isEmpty {
                                Text(err).font(.caption).foregroundStyle(.red)
                            }
                            if let payload = log.payloadJson, !payload.isEmpty {
                                Text(payload)
                                    .font(.system(size: 11, design: .monospaced))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(4)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
            .navigationTitle(L10n.t("投递日志", "Delivery Logs"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(L10n.t("关闭", "Close")) { dismiss() }
                }
            }
            .task {
                isLoading = true
                logs = (try? await session.http.getWebhookLogs(id: webhook.id)) ?? []
                isLoading = false
            }
        }
    }
}
