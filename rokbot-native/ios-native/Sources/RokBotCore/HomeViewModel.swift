import Foundation

// MARK: - Home ViewModel (UX_SPEC §3)

@MainActor
@Observable
public final class HomeViewModel {
    public static let listArrangementDefaultsKey = "rokbot.listArrangement"

    public private(set) var agents: [AgentSummary] = []
    public private(set) var settings: HostSettings = HostSettings()
    public private(set) var groups: [HomeSectionGroup] = []
    public private(set) var officialSections: [HomeOfficialSection] = []
    public private(set) var flatAgents: [AgentSummary] = []
    /// Persisted session list arrangement: `"official"` (Default BOT grouping: 置顶 + custom sections + 其他 Bot) or `"lastMessage"` (4-status grouping).
    public private(set) var listArrangement: String = HomeListArrangement.official.rawValue
    public private(set) var draftsByAgentId: [String: AgentDraft] = [:]
    public private(set) var collapseState: SectionCollapseState = SectionCollapseState()
    public private(set) var searchResults: [SearchHit] = []
    public private(set) var isSearching: Bool = false

    public var isGroupedArrangement: Bool {
        listArrangement == HomeListArrangement.lastMessage.rawValue
    }

    private let http: RokBotHTTPClient
    private let store: PersistenceStore
    private let userDefaults: UserDefaults
    private var hostId: String = ""

    public init(http: RokBotHTTPClient, store: PersistenceStore, userDefaults: UserDefaults = .standard) {
        self.http = http
        self.store = store
        self.userDefaults = userDefaults
        let saved = userDefaults.string(forKey: Self.listArrangementDefaultsKey)
        self.listArrangement = HomeListArrangement.normalized(saved).rawValue
    }

    public func configure(hostId: String) async {
        self.hostId = hostId
        collapseState = await store.loadSectionCollapse(hostId: hostId)
        draftsByAgentId = await store.loadAllDrafts(hostId: hostId)
    }

    public func reset() {
        hostId = ""
        agents = []
        settings = HostSettings()
        groups = []
        officialSections = []
        flatAgents = []
        draftsByAgentId = [:]
        collapseState = SectionCollapseState()
        searchResults = []
    }

    public func setListArrangement(_ value: String) {
        let normalized = HomeListArrangement.normalized(value).rawValue
        listArrangement = normalized
        userDefaults.set(normalized, forKey: Self.listArrangementDefaultsKey)
        rebuildGroups()
    }

    @discardableResult
    public func toggleListArrangement() -> String {
        let next = isGroupedArrangement
            ? HomeListArrangement.official.rawValue
            : HomeListArrangement.lastMessage.rawValue
        setListArrangement(next)
        return next
    }

    public func applyCachedSnapshot(_ snap: HomeSnapshot) async {
        agents = snap.agents
        let encodedSections: [JSONValue] = snap.sidebarSections.map { sec in
            .object([
                "id": .string(sec.id),
                "name": .string(sec.name),
                "agentIds": .array(sec.agentIds.map(JSONValue.string)),
            ])
        }
        settings = HostSettings(raw: .object([
            "pinnedAgentIds": .array(snap.pinnedAgentIds.map(JSONValue.string)),
            "sidebarSections": .array(encodedSections),
        ]))
        rebuildGroups()
    }

    public func applyFreshData(agents: [AgentSummary], settings: HostSettings) async {
        self.agents = agents
        self.settings = settings
        if !hostId.isEmpty {
            draftsByAgentId = await store.loadAllDrafts(hostId: hostId)
        }
        rebuildGroups()
    }

    public func replaceRoster(_ newAgents: [AgentSummary]) {
        agents = newAgents
        rebuildGroups()
    }

    public func upsertAgent(_ agent: AgentSummary) {
        if let idx = agents.firstIndex(where: { $0.id == agent.id }) {
            agents[idx] = agent
        } else {
            agents.append(agent)
        }
        rebuildGroups()
    }

    public func removeAgent(id: String) {
        agents.removeAll { $0.id == id }
        draftsByAgentId.removeValue(forKey: id)
        rebuildGroups()
    }

    public func updateSettings(_ newSettings: HostSettings) {
        settings = newSettings
        rebuildGroups()
    }

    public func refreshDraftIndicator(for agentId: String) async {
        guard !hostId.isEmpty else { return }
        if let d = await store.loadDraft(hostId: hostId, agentId: agentId), !d.isEmpty {
            draftsByAgentId[agentId] = d
        } else {
            draftsByAgentId.removeValue(forKey: agentId)
        }
    }

    public func toggleSection(_ key: HomeGroupKey, rowCount: Int) {
        let next = !collapseState.isCollapsed(key, rowCount: rowCount)
        collapseState.setCollapsed(key, value: next)
        guard !hostId.isEmpty else { return }
        let snapshot = collapseState
        Task { try? await store.saveSectionCollapse(snapshot, hostId: hostId) }
    }

    public func toggleOfficialSection(_ sectionId: String) {
        let next = !collapseState.isCustomCollapsed(sectionId)
        collapseState.setCustomCollapsed(sectionId, value: next)
        guard !hostId.isEmpty else { return }
        let snapshot = collapseState
        Task { try? await store.saveSectionCollapse(snapshot, hostId: hostId) }
    }

    public func sectionForAgent(_ agentId: String) -> SidebarSection? {
        settings.sidebarSections.first(where: { $0.agentIds.contains(agentId) })
    }

    public func createSidebarSection(name: String, agentIds: [String]) async throws {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            throw RokBotError.validation(L10n.t("请输入分组名称", "Please enter a section name"))
        }
        let selectedSet = Set(agentIds)
        var sections = settings.sidebarSections.map { sec in
            SidebarSection(
                id: sec.id,
                name: sec.name,
                agentIds: sec.agentIds.filter { !selectedSet.contains($0) }
            )
        }
        let newSection = SidebarSection(
            id: "sec-\(UUID().uuidString.prefix(8).lowercased())",
            name: trimmed,
            agentIds: agentIds
        )
        sections.append(newSection)
        try await saveSidebarSections(sections)
    }

    public func renameSidebarSection(id: String, name: String) async throws {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        var sections = settings.sidebarSections
        guard let idx = sections.firstIndex(where: { $0.id == id }) else { return }
        sections[idx].name = trimmed
        try await saveSidebarSections(sections)
    }

    public func deleteSidebarSection(id: String) async throws {
        let sections = settings.sidebarSections.filter { $0.id != id }
        try await saveSidebarSections(sections)
    }

    public func moveAgent(_ agentId: String, toSectionId sectionId: String?) async throws {
        var sections = settings.sidebarSections.map { sec in
            SidebarSection(
                id: sec.id,
                name: sec.name,
                agentIds: sec.agentIds.filter { $0 != agentId }
            )
        }
        if let sectionId, let idx = sections.firstIndex(where: { $0.id == sectionId }) {
            sections[idx].agentIds.append(agentId)
        }
        try await saveSidebarSections(sections)
    }

    private func saveSidebarSections(_ sections: [SidebarSection]) async throws {
        let encoded: [JSONValue] = sections.map { sec in
            .object([
                "id": .string(sec.id),
                "name": .string(sec.name),
                "agentIds": .array(sec.agentIds.map(JSONValue.string)),
            ])
        }
        let updated = try await http.setHostSettings(["sidebarSections": .array(encoded)])
        updateSettings(updated)
    }

    public func isPinned(_ agentId: String) -> Bool {
        settings.pinnedAgentIds.contains(agentId)
    }

    public func togglePin(_ agentId: String) async throws {
        var pins = settings.pinnedAgentIds
        if let idx = pins.firstIndex(of: agentId) {
            pins.remove(at: idx)
        } else {
            pins.insert(agentId, at: 0)
        }
        let updated = try await http.setHostSettings(["pinnedAgentIds": .array(pins.map(JSONValue.string))])
        updateSettings(updated)
    }

    public func toggleReadState(_ agent: AgentSummary) async throws {
        let group = HomeArrangement.groupFor(agent)
        if group == .unread || agent.hasUnread || agent.unreadCount > 0 {
            try await http.markAgentRead(id: agent.id)
            if let idx = agents.firstIndex(where: { $0.id == agent.id }) {
                agents[idx].hasUnread = false
                agents[idx].unreadCount = 0
                agents[idx].lastViewedAt = Date().timeIntervalSince1970 * 1000
                rebuildGroups()
            }
        } else {
            try await http.setAgentUnread(id: agent.id, unread: true)
            if let idx = agents.firstIndex(where: { $0.id == agent.id }) {
                agents[idx].hasUnread = true
                agents[idx].unreadCount = max(1, agents[idx].unreadCount)
                rebuildGroups()
            }
        }
    }

    public func toggleNotifications(_ agent: AgentSummary) async throws {
        let next = !agent.notifyOnUpdatesEnabled
        try await http.setAgentNotifyOnUpdates(id: agent.id, enabled: next)
        if let idx = agents.firstIndex(where: { $0.id == agent.id }) {
            agents[idx].notifyOnUpdatesEnabled = next
        }
    }

    public func hideAgent(_ agentId: String) async throws {
        try await http.setAgentHiddenFromSidebar(id: agentId, hidden: true)
        removeAgent(id: agentId)
    }

    public func deleteAgent(_ agentId: String) async throws {
        try await http.deleteAgents(ids: [agentId])
        removeAgent(id: agentId)
        if !hostId.isEmpty {
            await store.purgeAgentData(hostId: hostId, agentId: agentId)
        }
    }

    public func createBot(name: String, title: String?, description: String?,
                          avatarShape: String? = nil, avatarColor: String? = nil,
                          avatarStyle: String? = nil) async throws -> AgentSummary {
        let created = try await http.createAgent(
            name: name, title: title, description: description,
            avatarShape: avatarShape, avatarColor: avatarColor, avatarStyle: avatarStyle
        )
        upsertAgent(created)
        return created
    }

    public func createGroup(name: String?, memberIds: [String]) async throws -> AgentSummary {
        guard !memberIds.isEmpty, memberIds.count <= 6 else {
            throw RokBotError.validation(L10n.t("群聊成员数为 1–6 个 Bot", "Select 1 to 6 Bots"))
        }
        let created = try await http.createGroup(name: name, memberAgentIds: memberIds)
        upsertAgent(created)
        return created
    }

    public func search(query: String) async {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else {
            searchResults = []
            isSearching = false
            return
        }
        isSearching = true
        defer { isSearching = false }
        if let hits = try? await http.searchAgents(query: q) {
            searchResults = hits
        }
    }

    public func agent(for id: String) -> AgentSummary? {
        agents.first(where: { $0.id == id })
    }

    public func memberAvatars(for group: AgentSummary) -> [AgentSummary] {
        group.memberIds.prefix(4).compactMap { agent(for: $0) }
    }

    public func groupMembers(for group: AgentSummary) -> [AgentSummary] {
        group.memberIds.compactMap { agent(for: $0) }
    }

    private func rebuildGroups() {
        groups = HomeArrangement.arrange(agents: agents, pinnedIds: settings.pinnedAgentIds)
        officialSections = HomeArrangement.arrangeOfficial(
            agents: agents,
            pinnedIds: settings.pinnedAgentIds,
            sidebarSections: settings.sidebarSections
        )
        flatAgents = HomeArrangement.arrangeFlat(agents: agents, pinnedIds: settings.pinnedAgentIds)
    }
}
