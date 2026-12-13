import Foundation

// MARK: - Home Grouping & Arrangement (UX_SPEC §3.2)

public enum HomeGroupKey: String, Sendable, CaseIterable, Identifiable, Codable {
    case pending
    case running
    case unread
    case read

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .pending: return L10n.t("待处理", "Needs attention")
        case .running: return L10n.t("进行中", "In progress")
        case .unread: return L10n.t("未读", "Unread")
        case .read: return L10n.t("已读", "Read")
        }
    }
}

public struct HomeSectionGroup: Sendable, Identifiable, Equatable {
    public var key: HomeGroupKey
    public var agents: [AgentSummary]
    public var id: HomeGroupKey { key }

    public init(key: HomeGroupKey, agents: [AgentSummary]) {
        self.key = key
        self.agents = agents
    }
}

public struct SectionCollapseState: Sendable, Codable, Equatable {
    public var pending: Bool?
    public var running: Bool?
    public var unread: Bool?
    public var read: Bool?
    public var custom: [String: Bool]

    public init(pending: Bool? = nil, running: Bool? = nil, unread: Bool? = nil,
                read: Bool? = nil, custom: [String: Bool] = [:]) {
        self.pending = pending
        self.running = running
        self.unread = unread
        self.read = read
        self.custom = custom
    }

    public func isCollapsed(_ key: HomeGroupKey, rowCount: Int) -> Bool {
        switch key {
        case .pending: return pending ?? false
        case .running: return running ?? false
        case .unread: return unread ?? false
        case .read: return read ?? (rowCount > 20)
        }
    }

    public mutating func setCollapsed(_ key: HomeGroupKey, value: Bool) {
        switch key {
        case .pending: pending = value
        case .running: running = value
        case .unread: unread = value
        case .read: read = value
        }
    }
}

public enum HomeListArrangement: String, Sendable, CaseIterable, Codable, Equatable {
    case lastMessage = "lastMessage"
    case official = "official"

    public static func normalized(_ raw: String?) -> HomeListArrangement {
        raw == HomeListArrangement.official.rawValue ? .official : .lastMessage
    }
}

public enum HomeArrangement {
    public static func groupFor(_ agent: AgentSummary) -> HomeGroupKey {
        if agent.pendingAction != nil || agent.awaitingUserResponse {
            return .pending
        }
        if agent.isRunning || agent.isComposingMessage {
            return .running
        }
        let messageNewerThanView = (agent.lastMessageAt ?? 0) > agent.lastViewedAt
        let botSpokeLast = agent.lastMessageAuthorId == nil || agent.isGroup
        if agent.hasUnread || agent.unreadCount > 0 || (messageNewerThanView && botSpokeLast) {
            return .unread
        }
        return .read
    }

    private static func sortAgents(_ items: inout [AgentSummary], pinOrder: [String: Int]) {
        items.sort { a, b in
            let pa = pinOrder[a.id]
            let pb = pinOrder[b.id]
            switch (pa, pb) {
            case let (.some(ia), .some(ib)):
                if ia != ib { return ia < ib }
            case (.some, .none):
                return true
            case (.none, .some):
                return false
            case (.none, .none):
                break
            }
            if a.sortTimestamp != b.sortTimestamp {
                return a.sortTimestamp > b.sortTimestamp
            }
            return a.id < b.id
        }
    }

    /// Flat default order ("official"): no status headers; pinned first (in pin order), then newest activity descending.
    public static func arrangeFlat(agents: [AgentSummary], pinnedIds: [String]) -> [AgentSummary] {
        let pinOrder = Dictionary(pinnedIds.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        var visible = agents.filter { !$0.isHiddenFromSidebar }
        sortAgents(&visible, pinOrder: pinOrder)
        return visible
    }

    /// Groups and sorts agents per `UX_SPEC` §3.2 ("lastMessage"):
    /// - Hidden agents excluded
    /// - Empty groups omitted
    /// - Pinned agents sort first within their group (in pin order), then by `sortTimestamp` descending.
    public static func arrange(agents: [AgentSummary], pinnedIds: [String]) -> [HomeSectionGroup] {
        let pinOrder = Dictionary(pinnedIds.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        var buckets: [HomeGroupKey: [AgentSummary]] = [:]

        for agent in agents where !agent.isHiddenFromSidebar {
            let group = groupFor(agent)
            buckets[group, default: []].append(agent)
        }

        return HomeGroupKey.allCases.compactMap { key in
            guard var items = buckets[key], !items.isEmpty else { return nil }
            sortAgents(&items, pinOrder: pinOrder)
            return HomeSectionGroup(key: key, agents: items)
        }
    }
}
