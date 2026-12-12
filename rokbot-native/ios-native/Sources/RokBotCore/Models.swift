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

/// A Bot or group row. Decoded leniently from the raw JSON so that unknown or
/// missing fields never break the roster.
public struct AgentSummary: Sendable, Hashable, Identifiable, Codable {
    public var id: String
    public var name: String
    public var title: String
    public var description: String
    public var avatarUrl: String?
    public var avatarVersion: Double?
    public var avatarColor: String?
    public var avatarShape: String?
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

    public init(id: String, name: String, title: String = "", description: String = "",
                isRunning: Bool = false, hasUnread: Bool = false, unreadCount: Int = 0,
                lastMessageAt: Double? = nil, lastViewedAt: Double = 0, isGroup: Bool = false,
                memberIds: [String] = [], pendingAction: PendingAction? = nil) {
        self.id = id
        self.name = name
        self.title = title
        self.description = description
        self.avatarUrl = nil
        self.avatarVersion = nil
        self.avatarColor = nil
        self.avatarShape = nil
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
    }

    public init?(json: JSONValue) {
        guard let id = json["id"]?.string, !id.isEmpty else { return nil }
        self.init(id: id, name: json["name"]?.string ?? id)
        title = json["title"]?.string ?? ""
        description = json["description"]?.string ?? ""
        avatarUrl = json["avatarUrl"]?.text
        avatarVersion = json["avatarVersion"]?.double
        avatarColor = json["avatarColor"]?.string
        avatarShape = json["avatarShape"]?.string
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
}

public struct HostSettings: Sendable, Hashable {
    public var raw: JSONValue

    public init(raw: JSONValue = .object([:])) { self.raw = raw }

    public var pinnedAgentIds: [String] { raw["pinnedAgentIds"]?.array?.compactMap(\.string) ?? [] }
    public var notificationsEnabled: Bool { raw.value(at: "notifications.isEnabled")?.bool ?? false }
    public var autoReviewEnabled: Bool { raw.value(at: "autoReviewInstructions.isEnabled")?.bool ?? false }
    public var localToolPermission: String { raw["localToolPermission"]?.string ?? "ask" }
    public var userTimeZone: String? { raw["userTimeZone"]?.string }
    public var userTimeZoneOverride: Bool { raw["userTimeZoneOverride"]?.bool ?? false }
    public var sidebarSections: [SidebarSection] {
        raw["sidebarSections"]?.array?.compactMap { s in
            guard let id = s["id"]?.string else { return nil }
            return SidebarSection(id: id, name: s["name"]?.string ?? id,
                                  agentIds: s["agentIds"]?.array?.compactMap(\.string) ?? [])
        } ?? []
    }
}

// MARK: - Pairing (§1.2)

public struct PairRequest: Sendable, Codable, Equatable {
    public var deviceName: String
    public var platform: String = "ios"
    public var clientKind: String = "ios"
    public var clientDeviceId: String
    public var bundleId: String = "dev.rokbot.app"
    public var pairingKey: String?
    public var password: String?
    public var username: String?

    public init(deviceName: String, clientDeviceId: String, pairingKey: String? = nil,
                password: String? = nil, username: String? = nil) {
        self.deviceName = String(deviceName.prefix(80))
        self.clientDeviceId = clientDeviceId
        self.pairingKey = pairingKey.map(PairRequest.normalizePairingKey)
        self.password = password
        self.username = username?.isEmpty == true ? nil : username
    }

    /// Upper-cases and strips spaces and dashes (§1.2).
    public static func normalizePairingKey(_ raw: String) -> String {
        raw.uppercased().filter { !$0.isWhitespace && $0 != "-" }
    }

    public static func isValidPairingKey(_ raw: String) -> Bool {
        let key = normalizePairingKey(raw)
        let allowed = Set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
        return key.count == 6 && key.allSatisfy { allowed.contains($0) }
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
