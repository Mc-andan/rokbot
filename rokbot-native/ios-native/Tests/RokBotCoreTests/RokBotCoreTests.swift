import Foundation
import Testing
@testable import RokBotCore

@Suite("Transcript Normaliser & Pending Action")
struct TranscriptNormaliserTests {
    @Test("Normalises wire approval cards across all containers")
    func normalisesApprovals() {
        let now: Double = 1_765_584_000_000
        let localTool: JSONValue = [
            "kind": "send-message",
            "id": "e1",
            "seq": 10,
            "timestampMs": .number(now),
            "message": [
                "type": "local-tool-permission",
                "ask": [
                    "requestId": "req-1",
                    "toolName": "bash",
                    "title": "Your Desktop",
                    "command": "git push origin fix/list",
                    "status": "pending",
                    "expiresAtMs": .number(now + 60_000),
                ],
            ],
        ]
        let entry = TranscriptNormaliser.normalise(localTool, nowMs: now)
        #expect(entry?.kind == "approval")
        #expect(entry?.approval?.approvalType == "local-tool-permission")
        #expect(entry?.approval?.status == .pending)
        #expect(entry?.approval?.command == "git push origin fix/list")
        #expect(TranscriptNormaliser.isDeletable(entry!) == false)

        let expired: JSONValue = [
            "kind": "send-message",
            "id": "e2",
            "timestampMs": .number(now),
            "message": [
                "type": "auto-review-approval",
                "approval": [
                    "title": "Deploy",
                    "status": "pending",
                    "expiresAtMs": .number(now - 1000),
                ],
            ],
        ]
        let expEntry = TranscriptNormaliser.normalise(expired, nowMs: now)
        #expect(expEntry?.approval?.status == .expired)
    }

    @Test("Normalises legacy thinking, widget, user-form, and preserves unknown kinds")
    func normalisesThinkingFormUnknown() {
        let thinking: JSONValue = [
            "kind": "thinking",
            "id": "t1",
            "text": "Planning steps...",
            "timestampMs": 1000,
        ]
        let tEntry = TranscriptNormaliser.normalise(thinking)!
        #expect(tEntry.kind == "reasoning")
        #expect(tEntry.content == "Planning steps...")
        #expect(TranscriptNormaliser.isDeletable(tEntry) == false)

        let widget: JSONValue = [
            "kind": "send-message",
            "id": "w1",
            "timestampMs": 2000,
            "message": [
                "type": "widget",
                "widget": [
                    "prompt": "Deploy now?",
                    "options": ["Yes", "No"],
                ],
            ],
        ]
        let wEntry = TranscriptNormaliser.normalise(widget)!
        #expect(wEntry.kind == "form")
        #expect(wEntry.form?.prompt == "Deploy now?")
        #expect(wEntry.form?.options.count == 2)
        #expect(wEntry.form?.resolved == false)

        let unknown: JSONValue = [
            "kind": "future-custom-kind",
            "id": "u1",
            "timestampMs": 3000,
            "extra": "kept",
        ]
        let uEntry = TranscriptNormaliser.normalise(unknown)!
        #expect(uEntry.kind == "future-custom-kind")
        #expect(uEntry.raw["extra"]?.string == "kept")
    }

    @Test("Derives pendingAction per API_CONTRACT §6.3")
    func derivesPendingAction() {
        let base: Double = 1_000_000
        let widget = TranscriptNormaliser.normalise([
            "kind": "send-message",
            "id": "w-open",
            "timestampMs": .number(base),
            "message": ["type": "widget", "widget": ["prompt": "Choose one"]],
        ])!
        #expect(TranscriptNormaliser.derivePendingAction(from: [widget], nowMs: base + 1000)?.kind == .question)

        // Superseded by Bot message > 120s later
        let laterBot = TranscriptNormaliser.normalise([
            "kind": "send-message",
            "id": "b-later",
            "timestampMs": .number(base + 125_000),
            "message": ["type": "text", "content": "Moving on"],
        ])!
        #expect(TranscriptNormaliser.derivePendingAction(from: [widget, laterBot], nowMs: base + 126_000) == nil)

        // Settled by user turn
        let userReply = TranscriptNormaliser.normalise([
            "kind": "message",
            "id": "u-reply",
            "role": "user",
            "content": "ok",
            "timestampMs": .number(base + 5000),
        ])!
        #expect(TranscriptNormaliser.derivePendingAction(from: [widget, userReply], nowMs: base + 6000) == nil)
    }

    @Test("Deletability enforces API_CONTRACT §6.4")
    func checksDeletability() {
        let userMsg = TranscriptNormaliser.normalise(["kind": "message", "id": "m1", "role": "user", "content": "hi", "timestampMs": 1])!
        let sysMsg = TranscriptNormaliser.normalise(["kind": "message", "id": "m2", "role": "system", "content": "sys", "timestampMs": 2])!
        let toolCall = TranscriptNormaliser.normalise(["kind": "tool-call", "id": "tc1", "name": "ls", "timestampMs": 3])!
        let attach = TranscriptNormaliser.normalise(["kind": "user-attachment", "id": "a1", "file_name": "a.png", "timestampMs": 4])!

        #expect(TranscriptNormaliser.isDeletable(userMsg) == true)
        #expect(TranscriptNormaliser.isDeletable(sysMsg) == false)
        #expect(TranscriptNormaliser.isDeletable(toolCall) == false)
        #expect(TranscriptNormaliser.isDeletable(attach) == true)
    }
}

@Suite("Home Arrangement & Collapse")
struct HomeArrangementTests {
    @Test("Assigns groups in priority order and respects pins")
    func arrangesGroups() {
        let pending = AgentSummary(id: "a1", name: "Deploy", lastMessageAt: 100, pendingAction: PendingAction(kind: .approval, since: 100, entryId: "e1"))
        let running = AgentSummary(id: "a2", name: "Scraper", isRunning: true, lastMessageAt: 500)
        let unread = AgentSummary(id: "a3", name: "Report", hasUnread: true, unreadCount: 2, lastMessageAt: 300)
        let readOld = AgentSummary(id: "a4", name: "Notes", lastMessageAt: 200, lastViewedAt: 250)
        let readPinned = AgentSummary(id: "a5", name: "Travel", lastMessageAt: 100, lastViewedAt: 250)
        var hidden = AgentSummary(id: "a6", name: "Hidden", lastMessageAt: 999)
        hidden.isHiddenFromSidebar = true

        let groups = HomeArrangement.arrange(agents: [pending, running, unread, readOld, readPinned, hidden], pinnedIds: ["a5"])
        #expect(groups.map(\.key) == [.pending, .running, .unread, .read])
        #expect(groups.first(where: { $0.key == .read })?.agents.map(\.id) == ["a5", "a4"])
    }

    @Test("Default collapse collapses read section when > 20 rows")
    func defaultCollapseRule() {
        let state = SectionCollapseState()
        #expect(state.isCollapsed(.read, rowCount: 20) == false)
        #expect(state.isCollapsed(.read, rowCount: 21) == true)
        #expect(state.isCollapsed(.pending, rowCount: 50) == false)
    }
}

@Suite("SSE Line Parser & Backoff")
struct SSEClientTests {
    @Test("Parses CRLF, comments, multi-line data, retry and Last-Event-ID")
    func parsesSSEStream() {
        var parser = SSELineParser()
        #expect(parser.feed(line: "retry: 1500\r") == nil)
        let retryOnly = parser.feed(line: "\r")
        #expect(retryOnly?.retryMs == 1500)

        #expect(parser.feed(line: ": heartbeat") == nil)
        #expect(parser.feed(line: "id: evt-42") == nil)
        #expect(parser.feed(line: "event: notification") == nil)
        #expect(parser.feed(line: "data: {\"line\":1,") == nil)
        #expect(parser.feed(line: "data: \"ok\":true}") == nil)
        let frame = parser.feed(line: "")
        #expect(frame?.id == "evt-42")
        #expect(frame?.event == "notification")
        #expect(frame?.data == "{\"line\":1,\n\"ok\":true}")
    }

    @Test("Backoff caps at 30 seconds")
    func backoffCaps() {
        let policy = SSEBackoffPolicy(baseDelaySeconds: 1.0)
        #expect(policy.delaySeconds(forAttempt: 0, randomFraction: 1.0) == 1.0)
        #expect(policy.delaySeconds(forAttempt: 2, randomFraction: 1.0) == 4.0)
        #expect(policy.delaySeconds(forAttempt: 10, randomFraction: 1.0) == 30.0)
    }
}

@Suite("Persistence & Credentials")
struct PersistenceTests {
    @Test("Stores home snapshot, drafts, outbox and LRU 30 tails")
    func sqlitePersistence() async throws {
        let store = try PersistenceStore(databaseURL: nil)
        let hostId = "host1234"

        let oldSnap = HomeSnapshot(savedAtMs: Date().timeIntervalSince1970 * 1000 - 8 * 24 * 3600 * 1000,
                                   agents: [AgentSummary(id: "bot-1", name: "Bot 1")])
        try await store.saveHomeSnapshot(oldSnap, hostId: hostId)
        let loadedSnap = await store.loadHomeSnapshot(hostId: hostId)
        #expect(loadedSnap?.agents.count == 1)
        #expect(loadedSnap?.isStale() == true)

        // Drafts
        try await store.saveDraft(AgentDraft(text: "hello", quote: DraftQuote(entryId: "e1", excerpt: "prev")), hostId: hostId, agentId: "bot-1")
        let drafts = await store.loadAllDrafts(hostId: hostId)
        #expect(drafts["bot-1"]?.text == "hello")

        // Outbox
        try await store.saveOutbox([OutboxItem(agentId: "bot-1", clientNonce: "n1", prompt: "hi")], hostId: hostId)
        let outbox = await store.loadOutbox(hostId: hostId)
        #expect(outbox.count == 1)

        // LRU 30 chat cap
        for i in 0..<35 {
            try await store.saveTail([TranscriptEntry(id: "m-\(i)", kind: "message", role: "user", content: "hi")], hostId: hostId, agentId: "bot-\(i)")
        }
        let count = await store.tailCount(hostId: hostId)
        #expect(count == 30)

        // Purge agent removes draft + outbox + tail
        await store.purgeAgentData(hostId: hostId, agentId: "bot-1")
        #expect(await store.loadDraft(hostId: hostId, agentId: "bot-1") == nil)
        #expect(await store.loadOutbox(hostId: hostId).isEmpty)
    }

    @Test("InMemorySecretStore stores and deletes tokens")
    func secretStore() throws {
        let secrets = InMemorySecretStore()
        try secrets.saveSecret("tok-abc", forAccount: "h1")
        #expect(try secrets.loadSecret(forAccount: "h1") == "tok-abc")
        try secrets.deleteSecret(forAccount: "h1")
        #expect(try secrets.loadSecret(forAccount: "h1") == nil)
    }
}

import os

final class MockTransport: HTTPTransport, @unchecked Sendable {
    private let state = OSAllocatedUnfairLock(initialState: [URLRequest]())
    var recordedRequests: [URLRequest] { state.withLock { $0 } }
    var handler: @Sendable (URLRequest) throws -> (Int, [String: String], Data)

    init(handler: @escaping @Sendable (URLRequest) throws -> (Int, [String: String], Data)) {
        self.handler = handler
    }

    func data(for request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        state.withLock { $0.append(request) }
        let (status, headers, body) = try handler(request)
        let resp = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
        return (body, resp)
    }
}

@Suite("HTTP Client, Chunked Upload, Deep Links & Helpers")
struct HTTPClientTests {
    @Test("Pairing normalizes code and sends ios platform")
    func pairingAndAuth() async throws {
        let transport = MockTransport { req in
            if req.url?.path == "/connect/pair" {
                let json = #"{"deviceId":"d1","token":"abcdefghijklmnopqrstuvwxyz123456","gatewayUrl":"http://127.0.0.1:18990"}"#
                return (201, [:], Data(json.utf8))
            }
            return (200, ["X-RokBot-Route": "direct"], Data(#"{"ok":true,"initialized":true}"#.utf8))
        }
        let client = RokBotHTTPClient(transport: transport)
        let url = URL(string: "http://127.0.0.1:18990")!

        let health = try await client.checkHealth(hostURL: url)
        #expect(health.ok == true)
        #expect(health.route == "direct")

        let req = PairRequest(deviceName: "iPhone", clientDeviceId: "install-1", pairingKey: "hnj-d3d")
        #expect(req.pairingKey == "HNJD3D")
        #expect(PairRequest.isValidPairingKey("hnj d3d") == true)
        #expect(PairRequest.isValidPairingKey("000000") == false)

        let resp = try await client.pair(hostURL: url, request: req)
        #expect(resp.deviceId == "d1")
    }

    @Test("sendPrompt checks promptAcceptanceStatus on transient failure and resolveApproval dispatches properly")
    func sendIdempotencyAndApprovals() async throws {
        let transport = MockTransport { req in
            switch req.url?.path {
            case "/api/sendPrompt":
                return (503, [:], Data(#"{"error":"busy"}"#.utf8))
            case "/api/promptAcceptanceStatus":
                return (200, [:], Data(#"{"accepted":true}"#.utf8))
            case "/api/resolveLocalToolPermission":
                return (200, [:], Data("null".utf8))
            default:
                return (404, [:], Data())
            }
        }
        let client = RokBotHTTPClient(baseURL: URL(string: "http://127.0.0.1:18990"), token: String(repeating: "a", count: 32), transport: transport)
        let accepted = try await client.sendPrompt(agentId: "bot-1", clientNonce: "nonce-1", prompt: "hello")
        #expect(accepted == true)

        try await client.resolveApproval(agentId: "bot-1", entryId: "e1", approvalType: "local-tool-permission", decision: "allow")
        let lastReq = transport.recordedRequests.last!
        #expect(lastReq.url?.path == "/api/resolveLocalToolPermission")
    }

    @Test("Chunked upload splits payload and returns committedPath")
    func chunkedUpload() async throws {
        let transport = MockTransport { req in
            let body = try! JSONValue.decode(req.httpBody!)
            let offset = body["offset"]?.int ?? 0
            let total = body["totalSize"]?.int ?? 0
            let b64 = body["bytesBase64"]?.string ?? ""
            let len = Data(base64Encoded: b64)?.count ?? 0
            if offset + len >= total {
                return (200, [:], Data(#"{"committedPath":"/data/runtime/host-data/agents/a1/attachments/test.bin"}"#.utf8))
            }
            return (200, [:], Data("{}".utf8))
        }
        let client = RokBotHTTPClient(baseURL: URL(string: "http://127.0.0.1:18990"), token: String(repeating: "a", count: 32), transport: transport)
        let payload = Data(repeating: 0x41, count: 3000)
        let path = try await client.uploadAttachmentChunked(agentId: "a1", filename: "../bad/name.bin", data: payload, chunkSize: 1024)
        #expect(path.contains("/attachments/test.bin"))
        #expect(transport.recordedRequests.count == 3)
    }

    @Test("Parses deep links and avatar initials")
    func deepLinksAndInitials() {
        #expect(RokBotDeepLink.parse(URL(string: "rokbot-local://agent/bot-7")!) == .agent(id: "bot-7"))
        #expect(RokBotDeepLink.parse(URL(string: "grokbot://app/v1/settings?id=usage-breakdown")!) == .settings(anchor: "usage", agentId: nil))
        #expect(RokBotDeepLink.parse(URL(string: "sand://app/v1/settings?id=bot-computer")!) == .settings(anchor: "computers", agentId: nil))

        #expect(Hashing.avatarInitials(for: "部署助手") == "部")
        #expect(Hashing.avatarInitials(for: "Code Review") == "CR")
        #expect(Hashing.avatarInitials(for: "Alice") == "AL")
    }
}
