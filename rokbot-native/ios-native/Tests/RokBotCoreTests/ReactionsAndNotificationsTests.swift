import Foundation
import Testing
@testable import RokBotCore

@Suite("Transcript reactions & feedback")
struct TranscriptReactionTests {
    private func entry(_ extra: [String: JSONValue] = [:]) -> TranscriptEntry {
        var obj: [String: JSONValue] = [
            "kind": "message", "id": "m1", "role": "assistant", "content": "hello", "timestampMs": 1_000,
        ]
        for (k, v) in extra { obj[k] = v }
        return TranscriptNormaliser.normalise(.object(obj))!
    }

    @Test("Parses reactions map and feedback from the wire entry")
    func parsesReactionsAndFeedback() {
        let e = entry([
            "reactions": ["👍": ["u1", "u2"], "❤️": ["u1"], "🔥": []],
            "feedback": "up",
        ])
        #expect(e.reactions["👍"] == ["u1", "u2"])
        #expect(e.reactions["❤️"] == ["u1"])
        #expect(e.reactions["🔥"] == nil) // empty buckets dropped
        #expect(e.feedback == "up")
        #expect(e.reactionSummaries.map(\.emoji) == ["👍", "❤️"])
        #expect(e.reactionSummaries.first?.count == 2)
    }

    @Test("Missing or malformed reactions degrade to empty")
    func tolerantParsing() {
        #expect(entry().reactions.isEmpty)
        #expect(entry().feedback == nil)
        #expect(entry(["reactions": "nope"]).reactions.isEmpty)
        // Bare counts are tolerated.
        #expect(entry(["reactions": ["👍": 2]]).reactions["👍"]?.count == 2)
    }

    @Test("Optimistic toggle adds then removes the reactor and keeps raw in sync")
    func togglingReaction() {
        let base = entry(["reactions": ["👍": ["u2"]]])
        let added = base.togglingReaction("👍", reactor: "me")
        #expect(Set(added.reactions["👍"] ?? []) == ["u2", "me"])
        #expect(added.reactionSummaries.first?.includes("me") == true)
        #expect(added.raw["reactions"]?["👍"]?.array?.count == 2)

        let removed = added.togglingReaction("👍", reactor: "me")
        #expect(removed.reactions["👍"] == ["u2"])

        let fresh = base.togglingReaction("🔥", reactor: "me")
        #expect(fresh.reactions["🔥"] == ["me"])
        let cleared = fresh.togglingReaction("🔥", reactor: "me")
        #expect(cleared.reactions["🔥"] == nil)
        #expect(cleared.raw["reactions"]?["🔥"] == nil)
    }

    @Test("Reactions survive Codable round-trip (tail cache)")
    func codableRoundTrip() throws {
        let e = entry(["reactions": ["😂": ["u9"]]])
        let data = try JSONEncoder().encode(e)
        let back = try JSONDecoder().decode(TranscriptEntry.self, from: data)
        #expect(back.reactions["😂"] == ["u9"])
    }

    @Test("Quick bar has the 7 canonical emoji and picker has 28")
    func emojiSets() {
        #expect(TranscriptEntry.quickReactions == ["👍", "❤️", "😂", "😮", "😢", "🔥", "👎"])
        #expect(TranscriptEntry.extendedReactions.count == 28)
        #expect(Set(TranscriptEntry.extendedReactions).count == 28)
        for e in TranscriptEntry.quickReactions {
            #expect(TranscriptEntry.extendedReactions.contains(e))
        }
    }
}

@Suite("Reaction, createAgent & notification wire encoding")
struct ReactionWireTests {
    private func makeClient(_ transport: MockTransport) -> RokBotHTTPClient {
        RokBotHTTPClient(baseURL: URL(string: "http://127.0.0.1:18990"), token: String(repeating: "a", count: 32), transport: transport)
    }

    @Test("reactToMessage posts agentId, entryId and the emoji")
    func reactToMessageEncoding() async throws {
        let transport = MockTransport { _ in (200, [:], Data("null".utf8)) }
        let client = makeClient(transport)
        try await client.reactToMessage(agentId: "bot-1", entryId: "e9", emoji: "🔥")
        let req = try #require(transport.recordedRequests.last)
        #expect(req.httpMethod == "POST")
        #expect(req.url?.path == "/api/reactToMessage")
        let body = try JSONValue.decode(try #require(req.httpBody))
        #expect(body["agentId"]?.string == "bot-1")
        #expect(body["entryId"]?.string == "e9")
        #expect(body["reaction"]?.string == "🔥")
        #expect(body["emoji"]?.string == "🔥")
    }

    @Test("createAgent forwards avatarShape, avatarColor and avatarStyle")
    func createAgentAvatarFields() async throws {
        let transport = MockTransport { _ in
            (200, [:], Data(#"{"agent":{"id":"bot-new","name":"Echo","avatarShape":"heart","avatarColor":"violet","avatarStyle":"orb"}}"#.utf8))
        }
        let client = makeClient(transport)
        let created = try await client.createAgent(
            name: "Echo", title: "Helper", description: "Be nice",
            avatarShape: "heart", avatarColor: "violet", avatarStyle: "orb"
        )
        let body = try JSONValue.decode(try #require(transport.recordedRequests.last?.httpBody))
        #expect(body["name"]?.string == "Echo")
        #expect(body["avatarShape"]?.string == "heart")
        #expect(body["avatarColor"]?.string == "violet")
        #expect(body["avatarStyle"]?.string == "orb")
        #expect(created.id == "bot-new")
        #expect(created.avatarShape == "heart")
    }

    @Test("clearNotifications issues DELETE /notifications")
    func clearNotificationsRequest() async throws {
        let transport = MockTransport { _ in (200, [:], Data(#"{"ok":true}"#.utf8)) }
        let client = makeClient(transport)
        try await client.clearNotifications()
        let req = try #require(transport.recordedRequests.last)
        #expect(req.httpMethod == "DELETE")
        #expect(req.url?.path == "/notifications")
    }

    @Test("sendTestPush posts bypassForeground to /local/device/push/test")
    func testPushRequest() async throws {
        let transport = MockTransport { _ in (200, [:], Data(#"{"ok":true,"delivered":true}"#.utf8)) }
        let client = makeClient(transport)
        let res = try await client.sendTestPush(agentId: "bot-1")
        let req = try #require(transport.recordedRequests.last)
        #expect(req.httpMethod == "POST")
        #expect(req.url?.path == "/local/device/push/test")
        let body = try JSONValue.decode(try #require(req.httpBody))
        #expect(body["bypassForeground"]?.bool == true)
        #expect(body["agentId"]?.string == "bot-1")
        #expect(res["delivered"]?.bool == true)
    }

    @Test("HostSettings.notificationsMuted only when explicitly disabled")
    func mutedSemantics() {
        #expect(HostSettings(raw: ["notifications": ["isEnabled": false]]).notificationsMuted == true)
        #expect(HostSettings(raw: ["notifications": ["isEnabled": true]]).notificationsMuted == false)
        #expect(HostSettings(raw: .object([:])).notificationsMuted == false)
    }
}
