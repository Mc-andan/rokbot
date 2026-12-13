import Foundation

// MARK: - Agent summary (API_CONTRACT §2.2)

public struct PendingAction: Sendable, Hashable, Codable {
    public enum Kind: String, Sendable, Codable { case question, approval }
    public var kind: Kind
    public var since: Double
    public var entryId: String?

    public init(kind: Kind, since: Double, entryId: String?) {
        self.kind = kind
        self.since = since
        self.entryId = entryId
    }
}

public struct AgentProgressStep: Sendable, Hashable, Codable, Identifiable {
    public var id: String
    public var title: String
    public var detail: String?
    public var status: String

    public init(id: String, title: String, detail: String? = nil, status: String = "pending") {
        self.id = id
        self.title = title
        self.detail = detail
        self.status = status
    }

    public init?(json: JSONValue, index: Int) {
        let label = json["title"]?.text ?? json["label"]?.text ?? json["name"]?.text ?? json["text"]?.text ?? json["summary"]?.text
        guard let label, !label.isEmpty else { return nil }
        self.id = json["id"]?.text ?? "step-\(index)"
        self.title = label
        self.detail = json["detail"]?.text ?? json["subtitle"]?.text ?? json["statusText"]?.text
        let rawStatus = json["status"]?.text?.lowercased()
        if let rawStatus, !rawStatus.isEmpty {
            self.status = rawStatus
        } else if json["done"]?.bool == true || json["completed"]?.bool == true {
            self.status = "done"
        } else {
            self.status = "pending"
        }
    }

    public var isDone: Bool {
        status == "done" || status == "completed" || status == "success"
    }

    public var isActive: Bool {
        status == "running" || status == "in_progress" || status == "in-progress" || status == "active"
    }

    public var isFailed: Bool {
        status == "failed" || status == "error" || status == "blocked"
    }
}

public struct AgentActiveProgress: Sendable, Hashable, Codable {
    public var title: String?
    public var summary: String?
    public var currentStep: String?
    public var phase: String?
    public var done: Int
    public var total: Int
    public var open: Int
    public var blocked: Int
    public var steps: [AgentProgressStep]

    public init(title: String? = nil, summary: String? = nil, currentStep: String? = nil,
                phase: String? = nil, done: Int = 0, total: Int = 0, open: Int = 0,
                blocked: Int = 0, steps: [AgentProgressStep] = []) {
        self.title = title
        self.summary = summary
        self.currentStep = currentStep
        self.phase = phase
        self.done = done
        self.total = total
        self.open = open
        self.blocked = blocked
        self.steps = steps
    }

    public init?(json: JSONValue) {
        guard !json.isNull, json.object != nil else { return nil }
        let title = json["title"]?.text
        let summary = json["summary"]?.text ?? json["text"]?.text
        let currentStep = json["currentStep"]?.text ?? json["step"]?.text
        let phase = json["phase"]?.text
        let done = json["done"]?.int ?? json["completedCount"]?.int ?? 0
        let total = json["total"]?.int ?? json["totalCount"]?.int ?? 0
        let open = json["open"]?.int ?? 0
        let blocked = json["blocked"]?.int ?? 0
        let rawSteps = json["steps"]?.array ?? json["tasks"]?.array ?? json["items"]?.array ?? []
        let steps = rawSteps.enumerated().compactMap { AgentProgressStep(json: $1, index: $0) }
        if title == nil && summary == nil && currentStep == nil && total == 0 && steps.isEmpty {
            return nil
        }
        self.init(
            title: title,
            summary: summary,
            currentStep: currentStep,
            phase: phase,
            done: done,
            total: total,
            open: open,
            blocked: blocked,
            steps: steps
        )
    }

    public var headline: String {
        currentStep ?? title ?? summary ?? L10n.t("正在处理…", "Working…")
    }

    public var cardTitle: String {
        title ?? summary ?? currentStep ?? L10n.t("任务实时进度", "Live Task Progress")
    }

    public var progressFraction: Double? {
        if total > 0 {
            return min(1.0, max(0.0, Double(done) / Double(total)))
        }
        if !steps.isEmpty {
            let completed = steps.filter(\.isDone).count
            return Double(completed) / Double(steps.count)
        }
        return nil
    }
}

/// A Bot or group row. Decoded leniently from the raw JSON so that unknown or
/// missing fields never break the roster.
public struct AgentSummary: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var name: String
    public var title: String
    public var description: String
    public var avatarUrl: String?
    public var avatarDataUrl: String?
    public var avatarVersion: Double?
    public var avatarColor: String?
    public var avatarShape: String?
    public var avatarStyle: BotAvatarStyle
    public var explicitAvatarStyle: BotAvatarStyle?
    public var createdAtMs: Double
    public var updatedAtMs: Double
    public var isRunning: Bool
    public var isComposingMessage: Bool
    public var lastEntryText: String?
    public var lastEntryAttachmentCount: Int
    public var lastEntryAttachmentKind: String?
    public var lastMessagePreview: String?
    public var lastMessageAuthorId: String?
    public var hasUnread: Bool
    public var unreadCount: Int
    public var lastViewedAt: Double
    public var lastActivityAt: Double
    public var lastMessageAt: Double?
    public var pendingAction: PendingAction?
    public var awaitingUserResponse: Bool
    public var awaitingSummary: String?
    public var notifyOnUpdatesEnabled: Bool
    public var isHiddenFromSidebar: Bool
    public var isGroup: Bool
    public var memberIds: [String]
    public var progressText: String?
    public var activeProgress: AgentActiveProgress?

    public init(id: String, name: String, title: String = "", description: String = "",
                isRunning: Bool = false, hasUnread: Bool = false, unreadCount: Int = 0,
                lastMessageAt: Double? = nil, lastViewedAt: Double = 0, isGroup: Bool = false,
                memberIds: [String] = [], pendingAction: PendingAction? = nil) {
        self.id = id
        self.name = name
        self.title = title
        self.description = description
        self.avatarUrl = nil
        self.avatarDataUrl = nil
        self.avatarVersion = nil
        self.avatarColor = nil
        self.avatarShape = nil
        self.avatarStyle = .defaultStyle
        self.explicitAvatarStyle = nil
        self.createdAtMs = 0
        self.updatedAtMs = 0
        self.isRunning = isRunning
        self.isComposingMessage = false
        self.lastEntryText = nil
        self.lastEntryAttachmentCount = 0
        self.lastEntryAttachmentKind = nil
        self.lastMessagePreview = nil
        self.lastMessageAuthorId = nil
        self.hasUnread = hasUnread
        self.unreadCount = unreadCount
        self.lastViewedAt = lastViewedAt
        self.lastActivityAt = 0
        self.lastMessageAt = lastMessageAt
        self.pendingAction = pendingAction
        self.awaitingUserResponse = false
        self.awaitingSummary = nil
        self.notifyOnUpdatesEnabled = false
        self.isHiddenFromSidebar = false
        self.isGroup = isGroup
        self.memberIds = memberIds
        self.progressText = nil
        self.activeProgress = nil
    }

    public init?(json: JSONValue) {
        guard let id = json["id"]?.string, !id.isEmpty else { return nil }
        self.init(id: id, name: json["name"]?.string ?? id)
        title = json["title"]?.string ?? ""
        description = json["description"]?.string ?? ""
        avatarUrl = json["avatarUrl"]?.text
        avatarDataUrl = json["avatarDataUrl"]?.text
        avatarVersion = json["avatarVersion"]?.double
        avatarColor = json["avatarColor"]?.string
        avatarShape = json["avatarShape"]?.string
        let rawStyle = json["avatarStyle"]?.string
        explicitAvatarStyle = rawStyle.flatMap(BotAvatarStyle.init(rawValue:))
        avatarStyle = BotAvatarStyle.from(id: rawStyle)
        createdAtMs = json["createdAtMs"]?.double ?? json["createdAt"]?.double ?? 0
        updatedAtMs = json["updatedAtMs"]?.double ?? json["updatedAt"]?.double ?? 0
        isRunning = json["isRunning"]?.bool ?? false
        isComposingMessage = json["isComposingMessage"]?.bool ?? false
        if let last = json["lastEntry"], !last.isNull {
            if last["kind"]?.string == "attachment" {
                lastEntryAttachmentCount = last["count"]?.int ?? 1
                lastEntryAttachmentKind = last["kinds"]?[0]?["kind"]?.string
            } else {
                lastEntryText = last["text"]?.string
            }
        }
        lastMessagePreview = json["lastMessagePreview"]?.string
        lastMessageAuthorId = json["lastMessageAuthorId"]?.string
        hasUnread = json["hasUnread"]?.bool ?? false
        unreadCount = json["unreadCount"]?.int ?? 0
        lastViewedAt = json["lastViewedAt"]?.double ?? 0
        lastActivityAt = json["lastActivityAt"]?.double ?? 0
        lastMessageAt = json["lastMessageAt"]?.double
        if let pa = json["pendingAction"], let kind = pa["kind"]?.string.flatMap(PendingAction.Kind.init(rawValue:)) {
            pendingAction = PendingAction(kind: kind, since: pa["since"]?.double ?? 0, entryId: pa["entryId"]?.string)
        }
        if let a = json["awaitingUserResponse"], !a.isNull, a.bool != false {
            awaitingUserResponse = true
            awaitingSummary = a["summary"]?.string ?? a["reason"]?.string ?? a["prompt"]?.string
        }
        notifyOnUpdatesEnabled = json["notifyOnUpdatesEnabled"]?.bool ?? json["notificationsEnabled"]?.bool ?? false
        isHiddenFromSidebar = json["isHiddenFromSidebar"]?.bool ?? false
        isGroup = json["isGroup"]?.bool ?? false
        memberIds = json["memberIds"]?.array?.compactMap(\.string) ?? []
        if let p = json["activeProgress"] {
            activeProgress = AgentActiveProgress(json: p)
            progressText = p["summary"]?.string ?? p["title"]?.string ?? p["text"]?.string ?? p["currentStep"]?.string
        }
    }

    /// Plain text for a Home row preview (UX_SPEC §3.3).
    public var previewText: String {
        if let t = lastEntryText, !t.isEmpty { return t.singleLine }
        if lastEntryAttachmentCount > 0 {
            let label = AttachmentKindLabel.label(for: lastEntryAttachmentKind)
            return lastEntryAttachmentCount > 1 ? "\(label) ×\(lastEntryAttachmentCount)" : label
        }
        return (lastMessagePreview ?? "").singleLine
    }

    /// The timestamp used for ordering and the row time label.
    public var sortTimestamp: Double {
        lastMessageAt ?? (lastActivityAt > 0 ? lastActivityAt : updatedAtMs)
    }
}

public enum AttachmentKindLabel {
    public static func label(for kind: String?) -> String {
        switch kind {
        case "image": return L10n.t("[图片]", "[Image]")
        case "video": return L10n.t("[视频]", "[Video]")
        case "audio": return L10n.t("[语音]", "[Audio]")
        default: return L10n.t("[附件]", "[File]")
        }
    }
}

extension String {
    public var singleLine: String {
        split(whereSeparator: { $0.isNewline }).joined(separator: " ")
            .trimmingCharacters(in: .whitespaces)
    }
}

// MARK: - Host settings (§2.3)

public struct SidebarSection: Sendable, Hashable, Codable, Identifiable {
    public var id: String
    public var name: String
    public var agentIds: [String]

    public init(id: String, name: String, agentIds: [String]) {
        self.id = id
        self.name = name
        self.agentIds = agentIds
    }
}

public struct HostSettings: Sendable, Hashable {
    public var raw: JSONValue

    public init(raw: JSONValue = .object([:])) { self.raw = raw }

    public var pinnedAgentIds: [String] { raw["pinnedAgentIds"]?.array?.compactMap(\.string) ?? [] }
    public var notificationsEnabled: Bool { raw.value(at: "notifications.isEnabled")?.bool ?? false }
    /// True only when the Host explicitly reports notifications off (a missing key is not "muted").
    public var notificationsMuted: Bool { raw.value(at: "notifications.isEnabled")?.bool == false }
    public var autoReviewEnabled: Bool { raw.value(at: "autoReviewInstructions.isEnabled")?.bool ?? false }
    public var localToolPermission: String { raw["localToolPermission"]?.string ?? "ask" }
    public var userTimeZone: String? { raw["userTimeZone"]?.string }
    public var userTimeZoneOverride: Bool { raw["userTimeZoneOverride"]?.bool ?? false }
    public var defaultBotAvatarStyle: BotAvatarStyle { BotAvatarStyle.from(id: raw["defaultBotAvatarStyle"]?.string) }
    public var sidebarSections: [SidebarSection] {
        raw["sidebarSections"]?.array?.compactMap { s in
            guard let id = s["id"]?.string else { return nil }
            return SidebarSection(id: id, name: s["name"]?.string ?? id,
                                  agentIds: s["agentIds"]?.array?.compactMap(\.string) ?? [])
        } ?? []
    }
}

// MARK: - Sign In / Connect (§1.2)

public struct PairRequest: Sendable, Codable, Equatable {
    public var deviceName: String
    public var platform: String = "ios"
    public var clientKind: String = "ios"
    public var clientDeviceId: String
    public var bundleId: String = "dev.rokbot.app"
    public var appVersion: String = "0.1.0"
    public var username: String
    public var password: String

    public init(deviceName: String, clientDeviceId: String, username: String, password: String) {
        self.deviceName = String(deviceName.prefix(80))
        self.clientDeviceId = clientDeviceId
        self.username = username.trimmingCharacters(in: .whitespacesAndNewlines)
        self.password = password
    }
}

public struct PairUser: Sendable, Codable, Hashable {
    public var id: String?
    public var username: String?
    public var displayName: String?
    public var role: String?
}

public struct PairResponse: Sendable, Codable, Hashable {
    public var deviceId: String
    public var token: String
    public var gatewayUrl: String
    public var notificationUrl: String?
    public var user: PairUser?
}

/// What the app persists (non-secret part) about a paired Host.
public struct HostProfile: Sendable, Codable, Hashable {
    public var gatewayUrl: String
    public var deviceId: String
    public var user: PairUser?
    public var pairedAt: Double

    public init(gatewayUrl: String, deviceId: String, user: PairUser?, pairedAt: Double = Date().timeIntervalSince1970 * 1000) {
        self.gatewayUrl = gatewayUrl
        self.deviceId = deviceId
        self.user = user
        self.pairedAt = pairedAt
    }

    /// `sha256(gatewayUrl + deviceId)[:16]` (UX_SPEC §9).
    public var hostId: String { Hashing.sha256Hex(gatewayUrl + deviceId).prefix(16).description }
}

// MARK: - Misc shapes

public struct DeletableMessage: Sendable, Hashable, Identifiable {
    public var id: String
    public var kind: String
    public var role: String
    public var text: String
    public var timestampMs: Double
    public var senderName: String?

    public init?(json: JSONValue) {
        guard let id = json["id"]?.string else { return nil }
        self.id = id
        kind = json["kind"]?.string ?? "message"
        role = json["role"]?.string ?? "assistant"
        text = json["text"]?.string ?? "[消息]"
        timestampMs = json["timestampMs"]?.double ?? 0
        senderName = json["senderName"]?.string
    }
}

public struct ForeverBoxStatus: Sendable, Hashable {
    public var state: String
    public var vncUrl: String?

    public init(json: JSONValue) {
        state = json["state"]?.string ?? "stopped"
        vncUrl = json["vncUrl"]?.text
    }

    public init(state: String, vncUrl: String?) {
        self.state = state
        self.vncUrl = vncUrl
    }
}

public struct SearchHit: Sendable, Hashable, Identifiable {
    public var agentId: String
    public var entryId: String?
    public var snippet: String
    public var timestampMs: Double
    public var id: String { agentId + ":" + (entryId ?? "") }
}

public struct HostNotification: Sendable, Hashable, Identifiable {
    public var id: String
    public var type: String
    public var agentId: String?
    public var title: String
    public var body: String
    public var createdAt: String?

    public init?(json: JSONValue) {
        guard let id = json["id"]?.string else { return nil }
        self.id = id
        type = json["type"]?.string ?? "reply"
        agentId = json["agentId"]?.string
        title = json["title"]?.string ?? ""
        body = json["body"]?.string ?? ""
        createdAt = json["createdAt"]?.string
    }
}

// MARK: - Connectors, OAuth & Desktop CUA Models

public enum ConnectorCategory: String, CaseIterable, Identifiable, Sendable, Codable {
    case office
    case comm
    case dev
    case data
    case sales
    case finance
    case design
    case local
    case custom

    public var id: String { rawValue }

    /// Seven primary filter categories shown as chips in ConnectorsView.
    public static let filterTabs: [ConnectorCategory] = [
        .office, .comm, .dev, .data, .sales, .finance, .design
    ]

    public var title: String {
        switch self {
        case .office: return L10n.t("办公效率", "Office")
        case .comm: return L10n.t("沟通协作", "Comm")
        case .dev: return L10n.t("研发工具", "Dev")
        case .data: return L10n.t("数据与库", "Data")
        case .sales: return L10n.t("销售 CRM", "Sales")
        case .finance: return L10n.t("财务支付", "Finance")
        case .design: return L10n.t("设计与创意", "Design")
        case .local: return L10n.t("本地 MCP", "Local MCP")
        case .custom: return L10n.t("自定义", "Custom")
        }
    }

    public var systemImage: String {
        switch self {
        case .office: return "doc.text"
        case .comm: return "bubble.left.and.bubble.right"
        case .dev: return "chevron.left.forwardslash.chevron.right"
        case .data: return "cylinder.split.1x2"
        case .sales: return "briefcase"
        case .finance: return "creditcard"
        case .design: return "paintbrush"
        case .local: return "terminal"
        case .custom: return "puzzlepiece.extension"
        }
    }

    public static func from(_ raw: String?) -> ConnectorCategory {
        guard let raw else { return .custom }
        return ConnectorCategory(rawValue: raw.lowercased()) ?? .custom
    }
}

public struct ConnectorCatalogItem: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var slug: String?
    public var name: String
    public var description: String
    public var category: ConnectorCategory
    public var transport: String
    public var authType: String
    public var iconName: String?
    public var endpointUrl: String?
    public var command: String?
    public var args: [String]
    public var scopes: [String]
    public var featured: Bool
    public var official: Bool
    public var tags: [String]

    public init(
        id: String,
        slug: String? = nil,
        name: String,
        description: String = "",
        category: ConnectorCategory,
        transport: String = "http",
        authType: String = "none",
        iconName: String? = nil,
        endpointUrl: String? = nil,
        command: String? = nil,
        args: [String] = [],
        scopes: [String] = [],
        featured: Bool = false,
        official: Bool = false,
        tags: [String] = []
    ) {
        self.id = id
        self.slug = slug
        self.name = name
        self.description = description
        self.category = category
        self.transport = transport
        self.authType = authType
        self.iconName = iconName
        self.endpointUrl = endpointUrl
        self.command = command
        self.args = args
        self.scopes = scopes
        self.featured = featured
        self.official = official
        self.tags = tags
    }

    public init?(json: JSONValue) {
        guard let id = json["id"]?.string, !id.isEmpty else { return nil }
        self.init(
            id: id,
            slug: json["slug"]?.text,
            name: json["name"]?.text ?? id,
            description: json["description"]?.text ?? "",
            category: ConnectorCategory.from(json["category"]?.string),
            transport: json["transport"]?.text ?? "http",
            authType: json["authType"]?.text ?? "none",
            iconName: json["iconName"]?.text,
            endpointUrl: json["endpointUrl"]?.text,
            command: json["command"]?.text,
            args: json["args"]?.array?.compactMap(\.string) ?? [],
            scopes: json["scopes"]?.array?.compactMap(\.string) ?? [],
            featured: json["featured"]?.bool ?? false,
            official: json["official"]?.bool ?? false,
            tags: json["tags"]?.array?.compactMap(\.string) ?? []
        )
    }
}

public struct ConnectorAccount: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var connectorId: String
    public var label: String?
    public var email: String?
    public var subject: String?
    public var status: String
    public var scopes: [String]
    public var isDefault: Bool

    public init(
        id: String,
        connectorId: String,
        label: String? = nil,
        email: String? = nil,
        subject: String? = nil,
        status: String = "active",
        scopes: [String] = [],
        isDefault: Bool = false
    ) {
        self.id = id
        self.connectorId = connectorId
        self.label = label
        self.email = email
        self.subject = subject
        self.status = status
        self.scopes = scopes
        self.isDefault = isDefault
    }

    public init?(json: JSONValue, fallbackConnectorId: String = "") {
        guard let id = json["id"]?.text, !id.isEmpty else { return nil }
        self.init(
            id: id,
            connectorId: json["connectorId"]?.text ?? fallbackConnectorId,
            label: json["label"]?.text,
            email: json["email"]?.text,
            subject: json["subject"]?.text,
            status: json["status"]?.text ?? "active",
            scopes: json["scopes"]?.array?.compactMap(\.string) ?? [],
            isDefault: json["isDefault"]?.bool ?? false
        )
    }

    public var displayLabel: String {
        if let label, !label.isEmpty { return label }
        if let email, !email.isEmpty { return email }
        if let subject, !subject.isEmpty { return subject }
        return id
    }
}

public struct ConnectorToolDef: Sendable, Hashable, Identifiable, Codable {
    public var id: String { name }
    public var name: String
    public var connectorId: String?
    public var title: String?
    public var description: String
    public var readOnlyHint: Bool?
    public var destructiveHint: Bool?
    public var enabled: Bool

    public init(
        name: String,
        connectorId: String? = nil,
        title: String? = nil,
        description: String = "",
        readOnlyHint: Bool? = nil,
        destructiveHint: Bool? = nil,
        enabled: Bool = true
    ) {
        self.name = name
        self.connectorId = connectorId
        self.title = title
        self.description = description
        self.readOnlyHint = readOnlyHint
        self.destructiveHint = destructiveHint
        self.enabled = enabled
    }

    public init?(json: JSONValue, connectorId: String? = nil) {
        if let str = json.string, !str.isEmpty {
            self.init(name: str, connectorId: connectorId)
            return
        }
        guard let name = json["name"]?.text, !name.isEmpty else { return nil }
        self.init(
            name: name,
            connectorId: json["connectorId"]?.text ?? connectorId,
            title: json["title"]?.text,
            description: json["description"]?.text ?? "",
            readOnlyHint: json["readOnlyHint"]?.bool,
            destructiveHint: json["destructiveHint"]?.bool,
            enabled: json["enabled"]?.bool ?? true
        )
    }
}

public struct InstalledConnector: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var catalogId: String?
    public var name: String
    public var kind: String
    public var category: ConnectorCategory
    public var enabled: Bool
    public var url: String?
    public var command: String?
    public var args: [String]
    public var customInstructions: String?
    public var disabledTools: [String]
    public var accounts: [ConnectorAccount]
    public var activeAccountId: String?
    public var status: String
    public var lastCheckedAtMs: Double?
    public var error: String?
    public var tools: [ConnectorToolDef]

    public init(
        id: String,
        catalogId: String? = nil,
        name: String,
        kind: String = "mcp-http",
        category: ConnectorCategory = .custom,
        enabled: Bool = true,
        url: String? = nil,
        command: String? = nil,
        args: [String] = [],
        customInstructions: String? = nil,
        disabledTools: [String] = [],
        accounts: [ConnectorAccount] = [],
        activeAccountId: String? = nil,
        status: String = "unknown",
        lastCheckedAtMs: Double? = nil,
        error: String? = nil,
        tools: [ConnectorToolDef] = []
    ) {
        self.id = id
        self.catalogId = catalogId
        self.name = name
        self.kind = kind
        self.category = category
        self.enabled = enabled
        self.url = url
        self.command = command
        self.args = args
        self.customInstructions = customInstructions
        self.disabledTools = disabledTools
        self.accounts = accounts
        self.activeAccountId = activeAccountId
        self.status = status
        self.lastCheckedAtMs = lastCheckedAtMs
        self.error = error
        self.tools = tools
    }

    public init?(json: JSONValue) {
        guard let id = json["id"]?.text, !id.isEmpty else { return nil }
        let accountsArr = (json["accounts"]?.array ?? []).compactMap {
            ConnectorAccount(json: $0, fallbackConnectorId: id)
        }
        let toolsArr = (json["tools"]?.array ?? []).compactMap {
            ConnectorToolDef(json: $0, connectorId: id)
        }
        let enabled = json["enabled"]?.bool ?? true
        let fallbackStatus = enabled ? "connected" : "disconnected"
        self.init(
            id: id,
            catalogId: json["catalogId"]?.text ?? json["catalog_id"]?.text,
            name: json["name"]?.text ?? id,
            kind: json["kind"]?.text ?? "mcp-http",
            category: ConnectorCategory.from(json["category"]?.string),
            enabled: enabled,
            url: json["url"]?.text,
            command: json["command"]?.text,
            args: json["args"]?.array?.compactMap(\.string) ?? [],
            customInstructions: json["customInstructions"]?.text,
            disabledTools: json["disabledTools"]?.array?.compactMap(\.string) ?? [],
            accounts: accountsArr,
            activeAccountId: json["activeAccountId"]?.text,
            status: json["status"]?.text ?? fallbackStatus,
            lastCheckedAtMs: json["lastCheckedAtMs"]?.double ?? json["last_checked_at_ms"]?.double,
            error: json["error"]?.text ?? json["last_error"]?.text,
            tools: toolsArr
        )
    }
}

public enum ToolPermissionLevel: String, CaseIterable, Identifiable, Sendable, Codable {
    case allow
    case ask
    case deny

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .allow: return L10n.t("始终允许", "Allow")
        case .ask: return L10n.t("每次询问", "Ask")
        case .deny: return L10n.t("拒绝", "Deny")
        }
    }

    public static func from(_ raw: String?) -> ToolPermissionLevel {
        guard let raw else { return .ask }
        return ToolPermissionLevel(rawValue: raw.lowercased()) ?? .ask
    }
}

public struct BotToolPermissions: Sendable, Hashable, Codable {
    public var agentId: String
    public var defaultLevel: ToolPermissionLevel
    public var tools: [String: ToolPermissionLevel]
    public var connectors: [String: ToolPermissionLevel]
    public var updatedAtMs: Double?

    public init(
        agentId: String,
        defaultLevel: ToolPermissionLevel = .ask,
        tools: [String: ToolPermissionLevel] = [:],
        connectors: [String: ToolPermissionLevel] = [:],
        updatedAtMs: Double? = nil
    ) {
        self.agentId = agentId
        self.defaultLevel = defaultLevel
        self.tools = tools
        self.connectors = connectors
        self.updatedAtMs = updatedAtMs
    }

    public init(json: JSONValue, fallbackAgentId: String) {
        var toolMap: [String: ToolPermissionLevel] = [:]
        if let obj = json["tools"]?.object {
            for (k, v) in obj {
                toolMap[k] = ToolPermissionLevel.from(v.string)
            }
        }
        var connMap: [String: ToolPermissionLevel] = [:]
        if let obj = json["connectors"]?.object {
            for (k, v) in obj {
                connMap[k] = ToolPermissionLevel.from(v.string)
            }
        }
        self.init(
            agentId: json["agentId"]?.text ?? fallbackAgentId,
            defaultLevel: ToolPermissionLevel.from(json["defaultLevel"]?.string),
            tools: toolMap,
            connectors: connMap,
            updatedAtMs: json["updatedAtMs"]?.double
        )
    }

    public func toJSON() -> JSONValue {
        .object([
            "agentId": .string(agentId),
            "defaultLevel": .string(defaultLevel.rawValue),
            "tools": .object(tools.mapValues { .string($0.rawValue) }),
            "connectors": .object(connectors.mapValues { .string($0.rawValue) }),
        ])
    }
}

public struct ConnectorHealthResult: Sendable, Hashable, Codable {
    public var connectorId: String
    public var ok: Bool
    public var status: String
    public var latencyMs: Double?
    public var toolCount: Int?
    public var oauthValid: Bool?
    public var checkedAtMs: Double
    public var message: String?
    public var error: String?

    public init(
        connectorId: String,
        ok: Bool,
        status: String,
        latencyMs: Double? = nil,
        toolCount: Int? = nil,
        oauthValid: Bool? = nil,
        checkedAtMs: Double = Date().timeIntervalSince1970 * 1000,
        message: String? = nil,
        error: String? = nil
    ) {
        self.connectorId = connectorId
        self.ok = ok
        self.status = status
        self.latencyMs = latencyMs
        self.toolCount = toolCount
        self.oauthValid = oauthValid
        self.checkedAtMs = checkedAtMs
        self.message = message
        self.error = error
    }

    public init(json: JSONValue, fallbackId: String = "") {
        let okVal = json["ok"]?.bool ?? false
        self.init(
            connectorId: json["connectorId"]?.text ?? fallbackId,
            ok: okVal,
            status: json["status"]?.text ?? (okVal ? "healthy" : "error"),
            latencyMs: json["latencyMs"]?.double,
            toolCount: json["toolCount"]?.int,
            oauthValid: json["oauthValid"]?.bool,
            checkedAtMs: json["checkedAtMs"]?.double ?? Date().timeIntervalSince1970 * 1000,
            message: json["message"]?.text,
            error: json["error"]?.text
        )
    }
}

public struct CuaPermissionStatus: Sendable, Hashable, Codable {
    public var accessibility: String
    public var screenRecording: String
    public var automation: String?
    public var platform: String?
    public var canPrompt: Bool

    public init(
        accessibility: String = "not-determined",
        screenRecording: String = "not-determined",
        automation: String? = nil,
        platform: String? = nil,
        canPrompt: Bool = true
    ) {
        self.accessibility = accessibility
        self.screenRecording = screenRecording
        self.automation = automation
        self.platform = platform
        self.canPrompt = canPrompt
    }

    public init(json: JSONValue) {
        self.init(
            accessibility: json["accessibility"]?.text ?? "not-determined",
            screenRecording: json["screenRecording"]?.text ?? "not-determined",
            automation: json["automation"]?.text,
            platform: json["platform"]?.text,
            canPrompt: json["canPrompt"]?.bool ?? true
        )
    }
}

public struct CuaDriverStatus: Sendable, Hashable, Codable {
    public var available: Bool
    public var running: Bool
    public var version: String?
    public var platform: String
    public var machineId: String?
    public var capabilities: [String]
    public var error: String?

    public init(
        available: Bool = true,
        running: Bool = true,
        version: String? = nil,
        platform: String = "darwin",
        machineId: String? = nil,
        capabilities: [String] = ["cua", "screen", "input", "accessibility"],
        error: String? = nil
    ) {
        self.available = available
        self.running = running
        self.version = version
        self.platform = platform
        self.machineId = machineId
        self.capabilities = capabilities
        self.error = error
    }

    public init(json: JSONValue) {
        self.init(
            available: json["available"]?.bool ?? false,
            running: json["running"]?.bool ?? (json["enabled"]?.bool ?? false),
            version: json["version"]?.text,
            platform: json["platform"]?.text ?? "darwin",
            machineId: json["machineId"]?.text,
            capabilities: json["capabilities"]?.array?.compactMap(\.string) ?? [],
            error: json["error"]?.text
        )
    }
}

public struct RegisteredDesktopComputer: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var label: String
    public var hostname: String?
    public var platform: String
    public var connected: Bool
    public var cuaReady: Bool
    public var capabilities: [String]
    public var permissions: CuaPermissionStatus?
    public var localToolPermission: String?

    public init(
        id: String,
        label: String,
        hostname: String? = nil,
        platform: String = "darwin",
        connected: Bool = false,
        cuaReady: Bool = false,
        capabilities: [String] = [],
        permissions: CuaPermissionStatus? = nil,
        localToolPermission: String? = nil
    ) {
        self.id = id
        self.label = label
        self.hostname = hostname
        self.platform = platform
        self.connected = connected
        self.cuaReady = cuaReady
        self.capabilities = capabilities
        self.permissions = permissions
        self.localToolPermission = localToolPermission
    }

    public init?(json: JSONValue) {
        guard let id = json["id"]?.text, !id.isEmpty else { return nil }
        let perms = json["permissions"].map { CuaPermissionStatus(json: $0) }
        let caps = json["capabilities"]?.array?.compactMap(\.string) ?? []
        let ready = json["cuaReady"]?.bool ?? json["cuaEnabled"]?.bool ?? caps.contains("cua")
        self.init(
            id: id,
            label: json["label"]?.text ?? json["hostname"]?.text ?? id,
            hostname: json["hostname"]?.text,
            platform: json["platform"]?.text ?? "darwin",
            connected: json["connected"]?.bool ?? false,
            cuaReady: ready,
            capabilities: caps,
            permissions: perms,
            localToolPermission: json["localToolPermission"]?.text
        )
    }
}
