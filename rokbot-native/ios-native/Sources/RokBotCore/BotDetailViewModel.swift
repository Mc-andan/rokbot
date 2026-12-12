import Foundation

@MainActor
@Observable
public final class BotDetailViewModel {
    public let agentId: String
    public private(set) var agent: AgentSummary?
    public private(set) var automations: [JSONValue] = []
    public private(set) var libraryFiles: [JSONValue] = []
    public private(set) var computerStatus: ForeverBoxStatus = ForeverBoxStatus(state: "stopped", vncUrl: nil)
    public private(set) var contextInfo: JSONValue?
    public private(set) var modelProfileName: String?
    public private(set) var modelProfileId: String?
    public private(set) var availableProfiles: [(id: String, name: String)] = []
    public private(set) var toolPermissions: BotToolPermissions
    public private(set) var installedConnectors: [InstalledConnector] = []
    public private(set) var skills: [JSONValue] = []
    public private(set) var isLoading: Bool = false
    public private(set) var isEnsuringComputer: Bool = false

    private let session: AppSessionViewModel
    private let http: RokBotHTTPClient

    public init(agentId: String, session: AppSessionViewModel) {
        self.agentId = agentId
        self.session = session
        self.http = session.http
        self.agent = session.home.agent(for: agentId)
        self.toolPermissions = BotToolPermissions(agentId: agentId)
    }

    public func load() async {
        isLoading = true
        defer { isLoading = false }

        if let fresh = try? await http.getAgent(id: agentId) {
            agent = fresh
            session.home.upsertAgent(fresh)
        }
        async let boxTask = try? http.getForeverBoxStatus(id: agentId)
        async let ctxTask = try? http.getContextInspection(agentId: agentId, includeItems: true)
        async let autoTask = try? http.getAgentAutomations(id: agentId)
        async let filesTask = try? http.listLibraryFiles(agentId: agentId)
        async let modelTask = try? http.getModelConfig()
        async let permsTask = try? http.getBotToolPermissions(agentId: agentId)
        async let connsTask = try? http.getConnectors()
        async let skillsTask = try? http.getAgentSkills(agentId: agentId)

        let (box, ctx, autos, files, modelResp, perms, connsResp, skillsResp) = await (boxTask, ctxTask, autoTask, filesTask, modelTask, permsTask, connsTask, skillsTask)
        if let box { computerStatus = box }
        if let ctx { contextInfo = ctx }
        if let autos { automations = autos }
        if let files { libraryFiles = files }
        if let perms { toolPermissions = perms }
        if let connsResp {
            let arr = connsResp["connectors"]?.array ?? connsResp["servers"]?.array ?? connsResp.array ?? []
            installedConnectors = arr.compactMap(InstalledConnector.init(json:))
        }
        if let skillsResp { skills = skillsResp }
        if let modelResp, let cfg = modelResp["config"] {
            let profiles = (cfg["profiles"]?.array ?? []).compactMap { p -> (id: String, name: String)? in
                guard let id = p["id"]?.text else { return nil }
                return (id, p["name"]?.text ?? id)
            }
            availableProfiles = profiles
            let botRouteId = cfg["botRoutes"]?[agentId]?["profileId"]?.text
            let routeProfileId = botRouteId ?? cfg["defaultRoute"]?["profileId"]?.text
            modelProfileId = botRouteId
            modelProfileName = profiles.first(where: { $0.id == routeProfileId })?.name ?? routeProfileId
        }
    }

    public func updateProfile(name: String, title: String, description: String) async throws {
        if let updated = try await http.updateAgent(id: agentId, name: name, title: title, description: description) {
            agent = updated
            session.home.upsertAgent(updated)
        }
    }

    public func toggleNotifications() async throws {
        guard let current = agent else { return }
        try await session.home.toggleNotifications(current)
        agent?.notifyOnUpdatesEnabled.toggle()
    }

    public func duplicate() async throws -> AgentSummary? {
        let dup = try await http.duplicateAgent(id: agentId)
        if let dup { session.home.upsertAgent(dup) }
        return dup
    }

    public func deleteBot() async throws {
        try await session.home.deleteAgent(agentId)
    }

    public func generateAvatar(prompt: String) async throws {
        guard let raw = try await http.generateAvatar(prompt: prompt, agentId: agentId) else { return }
        let b64: String
        if let comma = raw.firstIndex(of: ",") {
            b64 = String(raw[raw.index(after: comma)...])
        } else {
            b64 = raw
        }
        if let updated = try await http.setAgentAvatarBytes(id: agentId, pngBase64: b64) {
            agent = updated
            session.home.upsertAgent(updated)
        }
    }

    public func uploadAvatar(pngBase64: String) async throws {
        if let updated = try await http.setAgentAvatarBytes(id: agentId, pngBase64: pngBase64) {
            agent = updated
            session.home.upsertAgent(updated)
        }
    }

    public func updateGroupMembers(_ memberIds: [String]) async throws {
        if let updated = try await http.setGroupMembers(id: agentId, memberAgentIds: memberIds) {
            agent = updated
            session.home.upsertAgent(updated)
        }
    }

    public func ensureComputer() async -> ForeverBoxStatus? {
        isEnsuringComputer = true
        defer { isEnsuringComputer = false }
        if let status = try? await http.ensureForeverBox(id: agentId) {
            computerStatus = status
            return status
        }
        return nil
    }

    public func handBackComputer() async {
        try? await http.handBackForeverBox(id: agentId)
        if let status = try? await http.getForeverBoxStatus(id: agentId) {
            computerStatus = status
        }
    }

    public func compactContext() async {
        _ = try? await http.compactContext(agentId: agentId, force: true)
        contextInfo = try? await http.getContextInspection(agentId: agentId, includeItems: true)
    }

    public func toggleAutomation(id: String, enabled: Bool) async {
        try? await http.setAgentAutomationEnabled(id: agentId, automationId: id, enabled: enabled)
        automations = (try? await http.getAgentAutomations(id: agentId)) ?? automations
    }

    public func runAutomationNow(id: String) async {
        try? await http.runAgentAutomationNow(id: agentId, automationId: id)
        session.showToast(L10n.t("已触发执行", "Automation triggered"))
    }

    public func createAutomation(name: String, prompt: String, cron: String) async {
        _ = try? await http.createAgentAutomation(id: agentId, name: name, prompt: prompt, cron: cron)
        automations = (try? await http.getAgentAutomations(id: agentId)) ?? automations
    }

    public func updateAutomation(id: String, name: String, prompt: String, cron: String, enabled: Bool) async {
        try? await http.updateAgentAutomation(id: agentId, automationId: id, name: name, prompt: prompt, cron: cron, enabled: enabled)
        automations = (try? await http.getAgentAutomations(id: agentId)) ?? automations
    }

    public func deleteAutomation(id: String) async {
        try? await http.deleteAgentAutomation(id: agentId, automationId: id)
        automations.removeAll { $0["id"]?.text == id }
    }

    public func setAvatarStyle(_ style: BotAvatarStyle) async {
        try? await session.setAgentAvatarStyle(agentId: agentId, style: style)
        agent = session.home.agent(for: agentId) ?? agent
    }

    public func updateToolPermissions(_ updated: BotToolPermissions) async {
        toolPermissions = updated
        if let saved = try? await http.putBotToolPermissions(agentId: agentId, permissions: updated) {
            toolPermissions = saved
        }
    }

    public func saveSkill(skillId: String?, name: String, content: String) async {
        _ = try? await http.saveAgentSkill(agentId: agentId, skillId: skillId, name: name, content: content)
        skills = (try? await http.getAgentSkills(agentId: agentId)) ?? skills
    }

    public func loadSkillRevisions(skillId: String) async -> [JSONValue] {
        (try? await http.getSkillRevisions(agentId: agentId, skillId: skillId)) ?? []
    }

    public func restoreSkillRevision(skillId: String, revisionId: String) async {
        _ = try? await http.restoreSkillRevision(agentId: agentId, skillId: skillId, revisionId: revisionId)
        skills = (try? await http.getAgentSkills(agentId: agentId)) ?? skills
    }

    public func uploadFile(name: String, data: Data) async throws {
        _ = try await http.uploadLibraryFile(agentId: agentId, fileName: name, contentType: nil, data: data)
        libraryFiles = (try? await http.listLibraryFiles(agentId: agentId)) ?? libraryFiles
    }

    public func deleteFile(name: String) async throws {
        try await http.deleteLibraryFile(agentId: agentId, name: name)
        libraryFiles.removeAll { $0["name"]?.text == name }
    }

    public func setBotModelRoute(profileId: String?) async throws {
        let current = try await http.getModelConfig()
        guard var cfg = current["config"]?.object else { return }
        var botRoutes = cfg["botRoutes"]?.object ?? [:]
        if let profileId, !profileId.isEmpty {
            botRoutes[agentId] = .object(["profileId": .string(profileId), "effort": .string("default"), "fallbacks": .array([])])
            modelProfileId = profileId
            modelProfileName = availableProfiles.first(where: { $0.id == profileId })?.name ?? profileId
        } else {
            botRoutes.removeValue(forKey: agentId)
            modelProfileId = nil
            let defId = cfg["defaultRoute"]?["profileId"]?.text
            modelProfileName = availableProfiles.first(where: { $0.id == defId })?.name ?? defId
        }
        cfg["botRoutes"] = .object(botRoutes)
        _ = try await http.putModelConfig(.object(cfg))
    }
}
