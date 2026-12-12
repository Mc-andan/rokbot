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
    public private(set) var canConfigureModel: Bool = true
    public private(set) var modelConfig: JSONValue?
    public private(set) var usageSummary: JSONValue?
    public private(set) var usagePoints: [UsageHourlyPoint] = []
    public private(set) var computers: [JSONValue] = []
    public private(set) var pluginsByMachine: [JSONValue] = []
    public private(set) var marketplaceItems: [JSONValue] = []
    public private(set) var connectors: [JSONValue] = []
    public private(set) var suggestionSettings: JSONValue?
    public private(set) var quickPhrases: [JSONValue] = []
    public private(set) var contextOverview: [JSONValue] = []
    public private(set) var localStatus: JSONValue?
    public private(set) var isLoading: Bool = false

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
            notificationFrequency = notif["frequency"]?.text ?? "every-reply"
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
        if let res = try? await http.putNotificationSettings(frequency: freq) {
            notificationFrequency = res["frequency"]?.text ?? freq
        }
    }

    public func saveProfile(displayName: String) async throws {
        let res = try await http.putProfile(displayName: displayName, avatarDataUrl: profileAvatarDataUrl)
        profileName = res["displayName"]?.text ?? displayName
    }

    public func loadUsage(period: String) async {
        let resp = try? await http.getUsage(period: period)
        usageSummary = resp
        var pts: [UsageHourlyPoint] = []
        if let arr = resp?["periods"]?.array ?? resp?["buckets"]?.array ?? resp?["series"]?.array {
            for (idx, item) in arr.enumerated() {
                let label = item["label"]?.text ?? item["date"]?.text ?? item["hour"]?.string ?? "\(idx)"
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
        let resp = try await http.getModelConfig()
        modelConfig = resp
        canConfigureModel = resp["canConfigureModel"]?.bool ?? true
    }

    public func testModel(profileId: String?) async throws -> String {
        let res = try await http.testModelConfig(profileId: profileId)
        let ms = res["latencyMs"]?.int ?? 0
        return res["reply"]?.text ?? res["message"]?.text ?? "OK (\(ms) ms)"
    }

    public func setDefaultModelRoute(profileId: String) async throws {
        guard var cfg = modelConfig?["config"]?.object else { return }
        cfg["defaultRoute"] = .object(["profileId": .string(profileId), "effort": .string("default"), "fallbacks": .array([])])
        modelConfig = try await http.putModelConfig(.object(cfg))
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
        let resp = try? await http.getSuggestionSettings()
        suggestionSettings = resp
        quickPhrases = resp?["quickPhrases"]?.array ?? []
    }

    public func addPhrase(_ text: String) async {
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        if let res = try? await http.addQuickPhrase(text: text) {
            quickPhrases = res["quickPhrases"]?.array ?? quickPhrases
        }
    }

    public func deletePhrase(id: String) async {
        if let res = try? await http.deleteQuickPhrase(id: id) {
            quickPhrases = res["quickPhrases"]?.array ?? quickPhrases
        }
    }

    public func loadContextOverview() async {
        let res = try? await http.getJSON("/local/context/overview")
        contextOverview = res?["items"]?.array ?? []
    }
}
