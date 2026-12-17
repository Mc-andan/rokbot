import Foundation
import Testing
@testable import RokBotCore

@Suite("Round 6 Track D Jump-to-Unread, Group Composer Hint & Clear Search Tests")
struct TrackDRound6Tests {
    @MainActor
    private func makeSession(
        handler: @escaping @Sendable (URLRequest) throws -> (Int, [String: String], Data)
    ) throws -> (AppSessionViewModel, RokBotHTTPClient) {
        let transport = MockTransport(handler: handler)
        let client = RokBotHTTPClient(
            baseURL: URL(string: "http://127.0.0.1:18990"),
            token: String(repeating: "6", count: 32),
            transport: transport
        )
        let store = try PersistenceStore(databaseURL: nil)
        let session = AppSessionViewModel(http: client, secrets: InMemorySecretStore(), store: store)
        session.setPairedForTesting(true)
        return (session, client)
    }

    @Test("D1: firstNewEntryId anchors unread position in visibleEntries and supports precedes check")
    @MainActor
    func firstNewEntryIdAndPrecedesCheck() async throws {
        let (session, _) = try makeSession { req in
            switch req.url?.path {
            case "/api/openAgentWindowed":
                return (200, [:], Data("""
                {
                  "entries": [
                    { "id": "e1", "kind": "message", "role": "user", "content": "hi", "timestampMs": 1000, "seq": 1 },
                    { "id": "e2", "kind": "message", "role": "assistant", "content": "hello", "timestampMs": 2000, "seq": 2 },
                    { "id": "e3", "kind": "message", "role": "assistant", "content": "unread item", "timestampMs": 3000, "seq": 3 },
                    { "id": "e4", "kind": "message", "role": "assistant", "content": "latest item", "timestampMs": 4000, "seq": 4 }
                  ],
                  "reachesBoundary": true
                }
                """.utf8))
            case "/api/setAgentUnread":
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            default:
                return (200, [:], Data(#"{"ok":true}"#.utf8))
            }
        }

        let vm = ChatViewModel(agentId: "main", session: session)
        await vm.loadInitialWindow()
        #expect(vm.visibleEntries.map(\.id) == ["e1", "e2", "e3", "e4"])

        let target = try #require(vm.visibleEntries.first { $0.id == "e3" })
        await vm.markAsUnread(from: target)
        #expect(vm.firstNewEntryId == "e3")

        let firstIdx = vm.visibleEntries.firstIndex(where: { $0.id == vm.firstNewEntryId })
        let scrolledLaterIdx = vm.visibleEntries.firstIndex(where: { $0.id == "e4" })
        let scrolledEarlierIdx = vm.visibleEntries.firstIndex(where: { $0.id == "e1" })
        #expect(firstIdx != nil && scrolledLaterIdx != nil && firstIdx! < scrolledLaterIdx!)
        #expect(firstIdx != nil && scrolledEarlierIdx != nil && !(firstIdx! < scrolledEarlierIdx!))
    }

    @Test("D2: Group AgentSummary detection and SearchScoring empty-query restoration")
    func groupAgentAndClearSearchBehavior() throws {
        let groupJSON = JSONValue.object([
            "id": .string("grp-1"),
            "name": .string("Design Council"),
            "isGroup": .bool(true),
            "type": .string("group"),
            "memberAgentIds": .array([.string("a1"), .string("a2")]),
        ])
        let soloJSON = JSONValue.object([
            "id": .string("a1"),
            "name": .string("Coder"),
            "isGroup": .bool(false),
        ])

        let groupAgent = try #require(AgentSummary(json: groupJSON))
        let soloAgent = try #require(AgentSummary(json: soloJSON))
        #expect(groupAgent.isGroup == true)
        #expect(soloAgent.isGroup == false)

        let agents = [groupAgent, soloAgent]
        let noMatch = SearchScoring.rankAgents(agents, pinnedIds: [], query: "nonexistent-xyz", filter: .all)
        #expect(noMatch.isEmpty)
        #expect(!SearchScoring.normalize("nonexistent-xyz").isEmpty)

        // Resetting query to "" (Clear Search CTA) restores non-empty ranking and clears active query
        #expect(SearchScoring.normalize("").isEmpty)
        let restored = SearchScoring.rankAgents(agents, pinnedIds: [], query: "", filter: .all)
        #expect(restored.count == 2)
    }
}
