import Foundation
import Network
import SwiftUI

// MARK: - Deep Link Router (API_CONTRACT §11)

public enum RokBotDeepLink: Sendable, Equatable {
    case agent(id: String)
    case settings(anchor: String, agentId: String?)

    public static func parse(_ url: URL) -> RokBotDeepLink? {
        let scheme = url.scheme?.lowercased()
        if scheme == "rokbot-local" {
            let host = url.host?.lowercased()
            let comps = url.pathComponents.filter { $0 != "/" }
            if host == "agent", let id = comps.first, !id.isEmpty {
                return .agent(id: id)
            }
            if host == "settings" {
                let anchor = Self.canonicalSettingsAnchor(comps.first ?? "")
                let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
                let aid = q?.first(where: { $0.name == "agentId" })?.value
                return .settings(anchor: anchor, agentId: aid)
            }
        }
        if scheme == "grokbot" || scheme == "sand" {
            let comps = url.pathComponents.filter { $0 != "/" }
            if comps.last?.lowercased() == "settings" {
                let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
                let anchor = Self.canonicalSettingsAnchor(q?.first(where: { $0.name == "id" })?.value ?? "")
                let aid = q?.first(where: { $0.name == "agentId" })?.value
                return .settings(anchor: anchor, agentId: aid)
            }
        }
        return nil
    }

    public static func canonicalSettingsAnchor(_ raw: String) -> String {
        switch raw.lowercased() {
        case "usage", "usage-and-billing", "usage-breakdown", "personal-usage", "plan", "billing":
            return "usage"
        case "model", "models":
            return "model"
        case "input-suggestions", "suggestions":
            return "input-suggestions"
        case "proactive-interaction", "proactive":
            return "proactive-interaction"
        case "migrate", "import-memory":
            return "migrate"
        case "updates", "update-status", "update-channel", "automatic-updates":
            return "updates"
        case "about":
            return "about"
        case "avatar-style":
            return "avatar-style"
        case "computer", "computers", "remote-desktop", "bot-computer", "local-execution", "egress":
            return "computers"
        case "plugins", "coding-agents", "cua-driver":
            return "plugins"
        case "coding-workbench":
            return "coding-workbench"
        case "notifications", "push":
            return "notifications"
        case "context":
            return "context"
        case "connection", "pairing":
            return "connection"
        case "account", "profile":
            return "account"
        default:
            return raw.lowercased()
        }
    }
}

// MARK: - App Session Coordinator

@MainActor
@Observable
public final class AppSessionViewModel {
    public private(set) var hostProfile: HostProfile?
    public private(set) var isPaired: Bool = false
    public private(set) var connectionState: SSEConnectionState = .disconnected
    public private(set) var routeMode: String?
    public private(set) var needsModel: Bool = false
    public private(set) var diskPressureWarning: String?
    public private(set) var profileDisplayName: String?
    public private(set) var profileAvatarDataUrl: String?
    public private(set) var notifications: [HostNotification] = []
    public private(set) var hasUnreadNotification: Bool = false
    public private(set) var isSnapshotStale: Bool = false

    public var appearance: AppAppearance = .system
    public var language: AppLanguage = .system
    public var activeChatAgentId: String?
    public var isSettingsPresented: Bool = false
    public var settingsDeepLinkAnchor: String?
    public var isAboutOnlyPresented: Bool = false
    public var toastMessage: String?

    public let http: RokBotHTTPClient
    public let secrets: any SecretStore
    public let store: PersistenceStore
    public let home: HomeViewModel

    private var mainSSE: SSEStreamClient?
    private var notifSSE: SSEStreamClient?
    private var pathMonitor: NWPathMonitor?
    private var snapshotSaveTask: Task<Void, Never>?
    private var outboxTask: Task<Void, Never>?
    private var activeTranscriptListener: (@MainActor (HostSSEEvent) -> Void)?
    private var activeExtrasListener: (@MainActor (HostSSEEvent) -> Void)?

    public init(http: RokBotHTTPClient? = nil, secrets: (any SecretStore)? = nil, store: PersistenceStore? = nil) {
        let resolvedHTTP = http ?? RokBotHTTPClient()
        let resolvedSecrets = secrets ?? KeychainStore()
        let resolvedStore: PersistenceStore
        if let store {
            resolvedStore = store
        } else {
            resolvedStore = (try? PersistenceStore(databaseURL: PersistenceStore.defaultDatabaseURL()))
                ?? (try! PersistenceStore(databaseURL: nil))
        }
        self.http = resolvedHTTP
        self.secrets = resolvedSecrets
        self.store = resolvedStore
        self.home = HomeViewModel(http: resolvedHTTP, store: resolvedStore)

        Task { [weak self] in
            await self?.bootstrap()
        }
    }

    public func bootstrap() async {
        appearance = await store.loadAppearance()
        language = await store.loadLanguage()
        L10n.language = language

        await http.setUnauthorizedHandler { [weak self] in
            await MainActor.run {
                self?.handleUnauthorized()
            }
        }

        if let savedHost = await store.loadHostProfile(),
           let token = try? secrets.loadSecret(forAccount: savedHost.hostId),
           !token.isEmpty,
           let baseURL = URL(string: savedHost.gatewayUrl) {
            self.hostProfile = savedHost
            self.isPaired = true
            await http.configure(baseURL: baseURL, token: token)
            await loadCachedHome(hostId: savedHost.hostId)
            await startStreams(profile: savedHost, baseURL: baseURL, token: token)
            await refreshAll()
            startNetworkMonitor()
        }
    }

    public func setAppearance(_ newAppearance: AppAppearance) {
        appearance = newAppearance
        Task { try? await store.saveAppearance(newAppearance) }
    }

    public func setLanguage(_ newLanguage: AppLanguage) {
        language = newLanguage
        L10n.language = newLanguage
        Task { try? await store.saveLanguage(newLanguage) }
    }

    // MARK: - Pairing

    public func pair(hostURLString: String, pairingKey: String?, password: String?, username: String?) async throws {
        var trimmed = hostURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.contains("://") {
            trimmed = "http://\(trimmed)"
        }
        guard let url = URL(string: trimmed), url.host != nil else {
            throw RokBotError.invalidURL(L10n.t("请输入有效的 Host 地址", "Enter a valid Host URL"))
        }

        let health = try await http.checkHealth(hostURL: url)
        self.routeMode = health.route

        let clientId = getOrCreateInstallId()
        let deviceName = currentDeviceName()
        let req = PairRequest(
            deviceName: deviceName,
            clientDeviceId: clientId,
            pairingKey: pairingKey,
            password: password,
            username: username
        )
        let resp = try await http.pair(hostURL: url, request: req)
        let canonicalOrigin = URL(string: resp.gatewayUrl) ?? url
        let profile = HostProfile(gatewayUrl: canonicalOrigin.absoluteString, deviceId: resp.deviceId, user: resp.user)

        try secrets.saveSecret(resp.token, forAccount: profile.hostId)
        try await store.saveHostProfile(profile)

        self.hostProfile = profile
        self.isPaired = true
        await http.configure(baseURL: canonicalOrigin, token: resp.token)
        await home.configure(hostId: profile.hostId)
        await startStreams(profile: profile, baseURL: canonicalOrigin, token: resp.token)
        await refreshAll()
        startNetworkMonitor()
    }

    public func signOut(revokeOnHost: Bool = false) async {
        if revokeOnHost {
            try? await http.revokeThisDevice()
        }
        await stopStreams()
        if let profile = hostProfile {
            try? secrets.deleteSecret(forAccount: profile.hostId)
            await store.purgeHostData(hostId: profile.hostId)
        }
        try? await store.saveHostProfile(nil)
        await http.configure(baseURL: nil, token: nil)
        hostProfile = nil
        isPaired = false
        activeChatAgentId = nil
        isSettingsPresented = false
        home.reset()
        notifications = []
        hasUnreadNotification = false
        needsModel = false
        diskPressureWarning = nil
    }

    private func handleUnauthorized() {
        Task {
            await signOut(revokeOnHost: false)
            showToast(L10n.t("登录凭据已失效，请重新配对", "Session expired, please pair again"))
        }
    }

    // MARK: - Refresh & Lifecycle

    public func refreshAll() async {
        guard isPaired else { return }
        do {
            async let statusTask = http.getConnectStatus()
            async let agentsTask = http.listAgents()
            async let settingsTask = http.getHostSettings()
            async let profileTask = try? http.getProfile()
            async let notifsTask = try? http.getNotifications()

            let (status, agents, settings, prof, notifs) = try await (statusTask, agentsTask, settingsTask, profileTask, notifsTask)
            self.needsModel = status.needsModel
            self.routeMode = await http.lastRouteHeader ?? self.routeMode
            if let prof {
                self.profileDisplayName = prof["displayName"]?.text ?? hostProfile?.user?.displayName
                self.profileAvatarDataUrl = prof["avatarDataUrl"]?.text
            } else {
                self.profileDisplayName = hostProfile?.user?.displayName
            }
            if let notifs {
                self.notifications = notifs
            }
            self.isSnapshotStale = false
            await home.applyFreshData(agents: agents, settings: settings)
            scheduleSnapshotSave()
            await processOutboxQueue()
        } catch {
            // Keep cached snapshot on failure.
        }
    }

    public func handleScenePhase(_ phase: ScenePhase) {
        guard isPaired else { return }
        switch phase {
        case .active:
            Task {
                try? await http.setWindowFocused(true)
                await mainSSE?.resume()
                await notifSSE?.resume()
                await refreshAll()
            }
        case .background:
            Task {
                try? await http.setWindowFocused(false)
                // Pause main SSE in background, keep notification stream active (API_CONTRACT §7.1).
                await mainSSE?.pause()
            }
        default:
            break
        }
    }

    public func reconnectNow() {
        Task {
            await mainSSE?.reconnectNow()
            await notifSSE?.reconnectNow()
            await refreshAll()
        }
    }

    public func openNotifications() async {
        hasUnreadNotification = false
        if let list = try? await http.getNotifications() {
            self.notifications = list
        }
    }

    public func handleDeepLink(_ url: URL) {
        guard let target = RokBotDeepLink.parse(url) else { return }
        switch target {
        case .agent(let id):
            guard isPaired else { return }
            isSettingsPresented = false
            activeChatAgentId = id
        case .settings(let anchor, let agentId):
            if !isPaired {
                if anchor == "about" {
                    isAboutOnlyPresented = true
                }
                return
            }
            if anchor == "context", let agentId {
                activeChatAgentId = agentId
            }
            settingsDeepLinkAnchor = anchor
            isSettingsPresented = true
        }
    }

    public func registerChatListeners(
        transcript: @escaping @MainActor (HostSSEEvent) -> Void,
        extras: @escaping @MainActor (HostSSEEvent) -> Void
    ) {
        activeTranscriptListener = transcript
        activeExtrasListener = extras
    }

    public func clearChatListeners() {
        activeTranscriptListener = nil
        activeExtrasListener = nil
    }

    public func showToast(_ message: String) {
        toastMessage = message
        Task {
            try? await Task.sleep(nanoseconds: 2_800_000_000)
            if toastMessage == message {
                toastMessage = nil
            }
        }
    }

    // MARK: - Outbox Retry Worker (UX_SPEC §9.3)

    public func enqueueOutbox(_ item: OutboxItem) async {
        guard let hostId = hostProfile?.hostId else { return }
        var list = await store.loadOutbox(hostId: hostId)
        list.append(item)
        try? await store.saveOutbox(list, hostId: hostId)
    }

    public func retryOutboxItem(id: String) async {
        guard let hostId = hostProfile?.hostId else { return }
        var list = await store.loadOutbox(hostId: hostId)
        if let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx].isPermanentFailure = false
            list[idx].nextAttemptAtMs = 0
            list[idx].attempts = 0
            try? await store.saveOutbox(list, hostId: hostId)
        }
        await processOutboxQueue()
    }

    public func discardOutboxItem(id: String) async {
        guard let hostId = hostProfile?.hostId else { return }
        var list = await store.loadOutbox(hostId: hostId)
        list.removeAll { $0.id == id }
        try? await store.saveOutbox(list, hostId: hostId)
    }

    public func processOutboxQueue() async {
        guard isPaired, let hostId = hostProfile?.hostId else { return }
        let queue = await store.loadOutbox(hostId: hostId)
        guard !queue.isEmpty else { return }

        let now = Date().timeIntervalSince1970 * 1000
        var blockedAgents: Set<String> = []
        var updated: [OutboxItem] = []

        for var item in queue {
            // FIFO per agent (`UX_SPEC` §9.3)
            if blockedAgents.contains(item.agentId) || item.isPermanentFailure || item.attempts >= 5 || item.nextAttemptAtMs > now {
                blockedAgents.insert(item.agentId)
                updated.append(item)
                continue
            }

            do {
                let alreadyAccepted = (try? await http.promptAcceptanceStatus(agentId: item.agentId, clientNonce: item.clientNonce)) ?? false
                if !alreadyAccepted {
                    // Finish pending uploads if any
                    var committedPaths = item.attachmentPaths
                    var committedNames = item.attachmentNames
                    for att in item.pendingUploads {
                        if let path = att.committedPath {
                            committedPaths.append(path)
                            committedNames.append(att.name)
                        } else if let fileData = try? Data(contentsOf: URL(fileURLWithPath: att.localPath)) {
                            let path = try await http.uploadAttachmentChunked(
                                agentId: item.agentId,
                                uploadId: att.uploadId,
                                filename: att.name,
                                data: fileData,
                                startOffset: att.uploadedOffset
                            )
                            committedPaths.append(path)
                            committedNames.append(att.name)
                        }
                    }
                    _ = try await http.sendPrompt(
                        agentId: item.agentId,
                        clientNonce: item.clientNonce,
                        prompt: item.prompt,
                        attachmentPaths: committedPaths,
                        attachmentNames: committedNames
                    )
                }
                // Succeeded — drop from outbox!
            } catch let err as RokBotError {
                item.lastError = err.localizedDescription
                item.attempts += 1
                if err.isPermanentSendFailure {
                    item.isPermanentFailure = true
                } else {
                    let backoffSec = min(60.0, pow(2.0, Double(item.attempts)))
                    item.nextAttemptAtMs = now + backoffSec * 1000
                }
                blockedAgents.insert(item.agentId)
                updated.append(item)
            } catch {
                item.lastError = error.localizedDescription
                item.attempts += 1
                let backoffSec = min(60.0, pow(2.0, Double(item.attempts)))
                item.nextAttemptAtMs = now + backoffSec * 1000
                blockedAgents.insert(item.agentId)
                updated.append(item)
            }
        }

        try? await store.saveOutbox(updated, hostId: hostId)
    }

    // MARK: - Private SSE & Cache

    private func loadCachedHome(hostId: String) async {
        await home.configure(hostId: hostId)
        if let snap = await store.loadHomeSnapshot(hostId: hostId) {
            self.isSnapshotStale = snap.isStale()
            self.profileDisplayName = snap.profileDisplayName ?? hostProfile?.user?.displayName
            await home.applyCachedSnapshot(snap)
        }
    }

    private func startStreams(profile: HostProfile, baseURL: URL, token: String) async {
        await stopStreams()

        let lastMainId = await store.loadLastEventId(hostId: profile.hostId, stream: "main")
        let channels = "agents,agent-upserted,agent-deleted,transcript,host-settings,box-disk-pressure,forever-box,automations,workflows,outline,todos,reasoning,task-progress,mcp-servers,mcp-auth,tray"
        let main = SSEStreamClient(
            baseURL: baseURL,
            token: token,
            path: "/events?channels=\(channels)",
            initialLastEventId: lastMainId
        )
        await main.setHandlers(
            onEvent: { [weak self] event in
                await self?.handleMainSSE(event)
            },
            onState: { [weak self] state in
                await MainActor.run {
                    self?.connectionState = state
                    if state == .connected {
                        Task { await self?.processOutboxQueue() }
                    }
                }
            },
            onUnauthorized: { [weak self] in
                await MainActor.run { self?.handleUnauthorized() }
            }
        )
        self.mainSSE = main
        await main.start()

        let lastNotifId = await store.loadLastEventId(hostId: profile.hostId, stream: "notifications")
        let notif = SSEStreamClient(
            baseURL: baseURL,
            token: token,
            path: "/notifications/events",
            extraHeaders: ["x-rokbot-foreground": "1"],
            initialLastEventId: lastNotifId
        )
        await notif.setHandlers(
            onEvent: { [weak self] event in
                await self?.handleNotificationSSE(event)
            },
            onState: { _ in },
            onUnauthorized: { [weak self] in
                await MainActor.run { self?.handleUnauthorized() }
            }
        )
        self.notifSSE = notif
        await notif.start()
    }

    private func stopStreams() async {
        await mainSSE?.stop()
        await notifSSE?.stop()
        mainSSE = nil
        notifSSE = nil
        connectionState = .disconnected
    }

    private func handleMainSSE(_ event: HostSSEEvent) async {
        if let id = event.id, let hostId = hostProfile?.hostId {
            try? await store.saveLastEventId(id, hostId: hostId, stream: "main")
        }

        switch event.channel {
        case "agents":
            if let arr = event.payload["agents"]?.array {
                let list = arr.compactMap(AgentSummary.init(json:))
                home.replaceRoster(list)
                scheduleSnapshotSave()
            }

        case "agent-upserted":
            if let agentJson = event.payload["agent"] ?? Optional(event.payload),
               let agent = AgentSummary(json: agentJson) {
                home.upsertAgent(agent)
                scheduleSnapshotSave()
            }

        case "agent-deleted":
            if let id = event.payload["id"]?.text {
                home.removeAgent(id: id)
                if let hostId = hostProfile?.hostId {
                    await store.purgeAgentData(hostId: hostId, agentId: id)
                }
                if activeChatAgentId == id {
                    activeChatAgentId = nil
                }
                scheduleSnapshotSave()
            }

        case "host-settings":
            if event.payload["fields"] != nil {
                if let settings = try? await http.getHostSettings() {
                    home.updateSettings(settings)
                    scheduleSnapshotSave()
                }
            } else if event.payload["pinnedAgentIds"] != nil {
                home.updateSettings(HostSettings(raw: event.payload))
                scheduleSnapshotSave()
            }

        case "box-disk-pressure":
            if event.payload.isNull {
                diskPressureWarning = nil
            } else {
                let level = event.payload["level"]?.text ?? "warn"
                diskPressureWarning = level == "critical"
                    ? L10n.t("Bot 电脑磁盘空间严重不足", "Bot computer disk space critically low")
                    : L10n.t("Bot 电脑磁盘空间不足", "Bot computer disk space low")
            }

        case "transcript", "reasoning", "task-progress":
            activeTranscriptListener?(event)

        default:
            activeExtrasListener?(event)
        }
    }

    private func handleNotificationSSE(_ event: HostSSEEvent) async {
        if let id = event.id, let hostId = hostProfile?.hostId {
            try? await store.saveLastEventId(id, hostId: hostId, stream: "notifications")
        }
        if let notif = HostNotification(json: event.payload) {
            if !notifications.contains(where: { $0.id == notif.id }) {
                notifications.insert(notif, at: 0)
            }
            if activeChatAgentId != notif.agentId {
                hasUnreadNotification = true
            }
        }
    }

    private func scheduleSnapshotSave() {
        snapshotSaveTask?.cancel()
        snapshotSaveTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            guard !Task.isCancelled, let self, let hostId = self.hostProfile?.hostId else { return }
            let snap = HomeSnapshot(
                agents: self.home.agents,
                pinnedAgentIds: self.home.settings.pinnedAgentIds,
                sidebarSections: self.home.settings.sidebarSections,
                profileDisplayName: self.profileDisplayName,
                profileAvatarUrl: self.profileAvatarDataUrl
            )
            try? await self.store.saveHomeSnapshot(snap, hostId: hostId)
        }
    }

    private func startNetworkMonitor() {
        pathMonitor?.cancel()
        let monitor = NWPathMonitor()
        monitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor [weak self] in
                await self?.mainSSE?.reconnectNow()
                await self?.notifSSE?.reconnectNow()
                await self?.processOutboxQueue()
            }
        }
        monitor.start(queue: DispatchQueue(label: "dev.rokbot.network"))
        pathMonitor = monitor
    }

    private func getOrCreateInstallId() -> String {
        let key = "rokbot.install.deviceId"
        if let existing = UserDefaults.standard.string(forKey: key), !existing.isEmpty {
            return existing
        }
        let created = UUID().uuidString
        UserDefaults.standard.set(created, forKey: key)
        return created
    }

    private func currentDeviceName() -> String {
#if os(iOS)
        return ProcessInfo.processInfo.hostName.isEmpty ? "iPhone" : ProcessInfo.processInfo.hostName
#else
        return Host.current().localizedName ?? "Apple Device"
#endif
    }
}
