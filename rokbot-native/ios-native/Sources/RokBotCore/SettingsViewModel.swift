import Foundation

public struct UsageHourlyPoint: Sendable, Identifiable, Equatable {
    public var id: String
    public var label: String
    public var inputTokens: Double
    public var outputTokens: Double
}

@MainActor
@Observable
public final class SettingsViewModel {
    public private(set) var hostSettings: HostSettings = HostSettings()
    public private(set) var profileName: String = ""
    public private(set) var profileAvatarDataUrl: String?
    public private(set) var notificationFrequency: String = "every-reply"
    public private(set) var notificationSettings: NotificationSettings = NotificationSettings()
    public private(set) var devices: [DeviceInfo] = []
    public private(set) var canConfigureModel: Bool = false
    public private(set) var modelSummary: ModelSummaryResponse? {
        get { session.modelSummary ?? localModelSummary }
        set { localModelSummary = newValue }
    }
    private var localModelSummary: ModelSummaryResponse?
    public private(set) var modelConfig: JSONValue?
    public private(set) var usageSummary: JSONValue?
    public private(set) var usagePoints: [UsageHourlyPoint] = []
    public private(set) var computers: [JSONValue] = []
    public private(set) var pluginsByMachine: [JSONValue] = []
    public private(set) var marketplaceItems: [JSONValue] = []
    public private(set) var connectors: [JSONValue] = []
    public private(set) var suggestionSettings: JSONValue?
    public private(set) var parsedSuggestionSettings: SuggestionSettings = SuggestionSettings()
    public private(set) var quickPhrases: [JSONValue] = []
    public private(set) var quickPhraseItems: [QuickPhrase] = []
    public private(set) var contextOverview: [JSONValue] = []
    public private(set) var localStatus: JSONValue?
    public private(set) var isLoading: Bool = false
    public private(set) var refreshingOAuthProfileIds: Set<String> = []

    public var botColorInChat: Bool { session.botColorInChat }
    public var hapticsEnabled: Bool { session.hapticsEnabled }

    private let session: AppSessionViewModel
    private let http: RokBotHTTPClient

    public init(session: AppSessionViewModel) {
        self.session = session
        self.http = session.http
        self.hostSettings = session.home.settings
        self.profileName = session.profileDisplayName ?? session.hostProfile?.user?.displayName ?? "RokBot User"
        self.profileAvatarDataUrl = session.profileAvatarDataUrl
    }

    public func loadMain() async {
        isLoading = true
        defer { isLoading = false }
        async let hs = try? http.getHostSettings()
        async let st = try? http.getLocalStatus()
        async let prof = try? http.getProfile()
        async let ns = try? http.getNotificationSettings()

        let (settings, status, profile, notif) = await (hs, st, prof, ns)
        if let settings {
            hostSettings = settings
            session.home.updateSettings(settings)
        }
        if let status {
            localStatus = status
            canConfigureModel = status["canConfigureModel"]?.bool ?? true
        }
        if let profile {
            profileName = profile["displayName"]?.text ?? profileName
            profileAvatarDataUrl = profile["avatarDataUrl"]?.text
        }
        if let notif {
            let parsed = NotificationSettings(json: notif)
            notificationSettings = parsed
            notificationFrequency = parsed.frequency
        }
    }

    public func setAutoTimeZone(_ auto: Bool) async {
        let tz = TimeZone.current.identifier
        if let updated = try? await http.setHostSettings([
            "userTimeZoneOverride": .bool(!auto),
            "userTimeZone": .string(tz),
        ]) {
            hostSettings = updated
            session.home.updateSettings(updated)
        }
    }

    public func setTimeZone(_ identifier: String) async {
        if let updated = try? await http.setHostSettings([
            "userTimeZoneOverride": .bool(true),
            "userTimeZone": .string(identifier),
        ]) {
            hostSettings = updated
        }
    }

    public func setNotificationsEnabled(_ enabled: Bool) async {
        if let updated = try? await http.setHostSettings([
            "notifications": .object(["isEnabled": .bool(enabled)]),
        ]) {
            hostSettings = updated
        }
    }

    public func setAutoReviewEnabled(_ enabled: Bool) async {
        var auto = hostSettings.raw["autoReviewInstructions"]?.object ?? [:]
        auto["isEnabled"] = .bool(enabled)
        if let updated = try? await http.setHostSettings(["autoReviewInstructions": .object(auto)]) {
            hostSettings = updated
        }
    }

    public func setLocalToolPermission(_ mode: String) async {
        if let updated = try? await http.setHostSettings(["localToolPermission": .string(mode)]) {
            hostSettings = updated
        }
    }

    public func setNotificationFrequency(_ freq: String) async {
        await updateNotificationSettings(frequency: freq)
    }

    public func updateNotificationSettings(
        frequency: String? = nil,
        sound: String? = nil,
        playSound: Bool? = nil
    ) async {
        if let updated = try? await http.updateNotificationSettings(
            frequency: frequency,
            sound: sound,
            playSound: playSound
        ) {
            notificationSettings = updated
            notificationFrequency = updated.frequency
        }
    }

    public func setBotColorInChat(_ enabled: Bool) {
        session.setBotColorInChat(enabled)
    }

    public func setHapticsEnabled(_ enabled: Bool) {
        session.setHapticsEnabled(enabled)
    }

    public func saveProfile(displayName: String) async throws {
        try await updateProfile(displayName: displayName, avatarDataUrl: profileAvatarDataUrl, includeAvatarNull: false)
    }

    public func updateProfile(
        displayName: String? = nil,
        avatarDataUrl: String? = nil,
        includeAvatarNull: Bool = false
    ) async throws {
        let res = try await http.updateProfile(
            displayName: displayName,
            avatarDataUrl: avatarDataUrl,
            includeAvatarNull: includeAvatarNull
        )
        if !res.displayName.isEmpty {
            profileName = res.displayName
        } else if let displayName {
            profileName = displayName
        }
        profileAvatarDataUrl = includeAvatarNull ? nil : (res.avatarDataUrl ?? avatarDataUrl ?? profileAvatarDataUrl)
        session.updateCachedProfile(displayName: profileName, avatarDataUrl: profileAvatarDataUrl)
    }

    public func deleteProfileAvatar() async throws {
        let res = try await http.deleteProfileAvatar()
        if !res.displayName.isEmpty {
            profileName = res.displayName
        }
        profileAvatarDataUrl = nil
        session.updateCachedProfile(displayName: profileName, avatarDataUrl: nil)
    }

    public func changePassword(
        currentPassword: String,
        newPassword: String,
        revokeOtherDevices: Bool = false
    ) async throws -> ChangePasswordResponse {
        try await http.changePassword(
            currentPassword: currentPassword,
            newPassword: newPassword,
            revokeOtherDevices: revokeOtherDevices
        )
    }

    public func loadMyDevices() async {
        if let list = try? await http.listMyDevices() {
            devices = list
        }
    }

    public func revokeMyDevice(id: String) async throws {
        try await http.revokeMyDevice(deviceId: id)
        devices.removeAll { $0.id == id }
    }

    public func loadUsage(period: String) async {
        let resp = try? await http.getUsage(period: period)
        usageSummary = resp
        var pts: [UsageHourlyPoint] = []
        let periodBuckets: [JSONValue]? = resp?["periods"]?.array?
            .first(where: { $0["id"]?.text == period })?["buckets"]?.array
        let fallbackBuckets: [JSONValue]? = resp?["buckets"]?.array ?? resp?["series"]?.array ?? resp?["periods"]?.array
        if let arr = periodBuckets ?? fallbackBuckets {
            for (idx, item) in arr.enumerated() {
                let rawLabel = item["label"]?.text ?? item["start"]?.text
                let label = rawLabel ?? item["date"]?.text ?? item["hour"]?.text ?? "\(idx)"
                let inp = item["input"]?.double ?? item["inputTokens"]?.double ?? 0
                let out = item["output"]?.double ?? item["outputTokens"]?.double ?? 0
                pts.append(UsageHourlyPoint(id: "\(idx)-\(label)", label: label, inputTokens: inp, outputTokens: out))
            }
        }
        usagePoints = pts
    }

    public func loadModels(adminPassword: String? = nil) async throws {
        if let adminPassword {
            await http.setAdminPassword(adminPassword)
        }
        if let summary = try? await http.getModelSummary(), summary.ok {
            localModelSummary = summary
            session.applyModelSummary(summary)
            canConfigureModel = summary.canEditDefaultRoute
            if summary.canEditDefaultRoute {
                modelConfig = try? await http.getModelConfig()
            } else {
                modelConfig = nil
            }
            return
        }
        let resp = try await http.getModelConfig()
        modelConfig = resp
        canConfigureModel = resp["canConfigureModel"]?.bool ?? true
    }

    public func testModel(profileId: String?) async throws -> String {
        let res = try await http.testModelConfig(profileId: profileId)
        let ms = res["latencyMs"]?.int ?? 0
        return res["reply"]?.text ?? res["message"]?.text ?? "OK (\(ms) ms)"
    }

    public func forceModelReload() async throws {
        _ = try await http.forceModelReload()
        try await loadModels()
    }

    @discardableResult
    public func refreshModelOAuth(profileId: String, providerId: String? = nil) async throws -> JSONValue {
        refreshingOAuthProfileIds.insert(profileId)
        defer { refreshingOAuthProfileIds.remove(profileId) }
        let res = try await http.refreshModelOAuth(profileId: profileId, providerId: providerId)
        try await loadModels()
        return res
    }

    @discardableResult
    public func setDefaultModelRoute(profileId: String?, effort: String? = nil) async throws -> SetDefaultModelRouteResult {
        if let summary = localModelSummary, summary.ok {
            let result = try await session.switchDefaultModelRoute(profileId: profileId, effort: effort)
            localModelSummary = session.modelSummary
            return result
        }
        if let profileId, !profileId.isEmpty, var cfg = modelConfig?["config"]?.object {
            var route = cfg["defaultRoute"]?.object ?? [:]
            route["profileId"] = .string(profileId)
            if let effort, !effort.isEmpty {
                route["effort"] = .string(effort)
            } else if route["effort"] == nil {
                route["effort"] = .string("default")
            }
            if route["fallbacks"] == nil {
                route["fallbacks"] = .array([])
            }
            let updatedRoute = ModelRoute(json: .object(route))
            cfg["defaultRoute"] = .object(route)
            modelConfig = try await http.putModelConfig(.object(cfg))
            return SetDefaultModelRouteResult(ok: true, defaultRoute: updatedRoute, revision: "")
        }
        let result = try await session.switchDefaultModelRoute(profileId: profileId, effort: effort)
        localModelSummary = session.modelSummary
        return result
    }

    public func loadComputers() async {
        let resp = try? await http.getComputers()
        computers = resp?["computers"]?.array ?? []
    }

    public func loadPlugins() async {
        async let p = try? http.getPlugins()
        async let m = try? http.searchMarketplace(query: "")
        let (pluginsResp, marketResp) = await (p, m)
        pluginsByMachine = pluginsResp?["machines"]?.array ?? []
        marketplaceItems = marketResp?["items"]?.array ?? []
    }

    public func togglePlugin(machineId: String?, pluginId: String, enabled: Bool) async {
        try? await http.togglePlugin(machineId: machineId, pluginId: pluginId, enabled: enabled)
        await loadPlugins()
    }

    public func installPlugin(pluginId: String) async {
        try? await http.installPlugin(machineId: nil, pluginId: pluginId)
        await loadPlugins()
    }

    public func loadConnectors() async {
        let resp = try? await http.getConnectors()
        connectors = resp?["connectors"]?.array ?? resp?["servers"]?.array ?? resp?.array ?? []
    }

    public func loadSuggestionsConfig() async {
        if let resp = try? await http.getSuggestionSettings() {
            suggestionSettings = resp
            let parsed = SuggestionSettings(json: resp)
            parsedSuggestionSettings = parsed
            quickPhrases = resp["quickPhrases"]?.array ?? []
            quickPhraseItems = parsed.quickPhrases
        }
    }

    public func updateSuggestionSettings(
        enabled: Bool? = nil,
        aiEnabled: Bool? = nil,
        completionEnabled: Bool? = nil,
        learningEnabled: Bool? = nil,
        localCompletionEnabled: Bool? = nil
    ) async {
        if let updated = try? await http.updateSuggestionSettings(
            enabled: enabled,
            aiEnabled: aiEnabled,
            completionEnabled: completionEnabled,
            learningEnabled: learningEnabled,
            localCompletionEnabled: localCompletionEnabled
        ) {
            parsedSuggestionSettings = updated
            quickPhraseItems = updated.quickPhrases
            if let freshRaw = try? await http.getSuggestionSettings() {
                suggestionSettings = freshRaw
                quickPhrases = freshRaw["quickPhrases"]?.array ?? []
            }
        }
    }

    public func addPhrase(_ text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if let res = try? await http.addQuickPhrase(text: trimmed) {
            quickPhrases = res["quickPhrases"]?.array ?? quickPhrases
            let parsed = QuickPhrasesResponse(json: res)
            if !parsed.quickPhrases.isEmpty {
                quickPhraseItems = parsed.quickPhrases
                parsedSuggestionSettings.quickPhrases = parsed.quickPhrases
            }
        }
    }

    public func updatePhrase(id: String, text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        if let res = try? await http.updateQuickPhrase(id: id, text: trimmed) {
            quickPhraseItems = res.quickPhrases
            parsedSuggestionSettings.quickPhrases = res.quickPhrases
            quickPhrases = res.quickPhrases.map { .object(["id": .string($0.id), "text": .string($0.text)]) }
        }
    }

    public func deletePhrase(id: String) async {
        if let res = try? await http.deleteQuickPhrase(id: id) {
            quickPhrases = res["quickPhrases"]?.array ?? quickPhrases
            let parsed = QuickPhrasesResponse(json: res)
            quickPhraseItems = parsed.quickPhrases
            parsedSuggestionSettings.quickPhrases = parsed.quickPhrases
        }
    }

    public func reorderPhrases(ids: [String]) async {
        if let res = try? await http.reorderQuickPhrases(ids: ids) {
            quickPhraseItems = res.quickPhrases
            parsedSuggestionSettings.quickPhrases = res.quickPhrases
            quickPhrases = res.quickPhrases.map { .object(["id": .string($0.id), "text": .string($0.text)]) }
        }
    }

    public func clearSuggestionHabits() async throws {
        try await http.clearSuggestionHabits()
    }

    public func loadContextOverview() async {
        let res = try? await http.getJSON("/local/context/overview")
        contextOverview = res?["items"]?.array ?? []
    }
}
