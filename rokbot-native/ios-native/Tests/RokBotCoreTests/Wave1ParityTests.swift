import Foundation
import SwiftUI
import Testing
@testable import RokBotCore

@Suite("Wave 1 Cleanroom Fidelity Contracts")
struct Wave1ParityTests {
    private func makeClient(_ transport: MockTransport) -> RokBotHTTPClient {
        RokBotHTTPClient(
            baseURL: URL(string: "http://127.0.0.1:18990"),
            token: String(repeating: "b", count: 32),
            transport: transport
        )
    }

    @Test("createAgentAutomation and updateAgentAutomation send nested automation object with triggerType & enabled")
    func routineNestedWireEncoding() async throws {
        let transport = MockTransport { req in
            switch req.url?.path {
            case "/api/createAgentAutomation":
                return (200, [:], Data(#"{"id":"auto-1","triggerType":"webhook"}"#.utf8))
            case "/api/updateAgentAutomation":
                return (200, [:], Data("null".utf8))
            case "/api/getAutomationWebhookCredential":
                return (200, [:], Data(#"{"url":"/hooks/auto-1","key":"sec-123","header":"Authorization: Bearer sec-123"}"#.utf8))
            case "/api/getAgentExchange":
                return (200, [:], Data(#"{"entries":[{"id":"ex-1","kind":"message","role":"assistant","content":"Ping","timestampMs":1000}]}"#.utf8))
            default:
                return (404, [:], Data())
            }
        }
        let client = makeClient(transport)

        _ = try await client.createAgentAutomation(
            id: "bot-alpha",
            name: "Deploy Hook",
            prompt: "Run deploy checks",
            cron: "0 * * * *",
            triggerType: "webhook",
            enabled: true
        )
        let createReq = try #require(transport.recordedRequests.last)
        #expect(createReq.url?.path == "/api/createAgentAutomation")
        let createBody = try JSONValue.decode(try #require(createReq.httpBody))
        #expect(createBody["id"]?.string == "bot-alpha")
        #expect(createBody["automation"]?["name"]?.string == "Deploy Hook")
        #expect(createBody["automation"]?["triggerType"]?.string == "webhook")
        #expect(createBody["automation"]?["cron"]?.string == "")
        #expect(createBody["automation"]?["prompt"]?.string == "Run deploy checks")
        #expect(createBody["automation"]?["enabled"]?.bool == true)

        try await client.updateAgentAutomation(
            id: "bot-alpha",
            automationId: "auto-1",
            name: "Hourly Sync",
            prompt: "Sync",
            cron: "0 * * * *",
            enabled: false,
            triggerType: "cron"
        )
        let updateReq = try #require(transport.recordedRequests.last)
        #expect(updateReq.url?.path == "/api/updateAgentAutomation")
        let updateBody = try JSONValue.decode(try #require(updateReq.httpBody))
        #expect(updateBody["id"]?.string == "bot-alpha")
        #expect(updateBody["automation"]?["id"]?.string == "auto-1")
        #expect(updateBody["automation"]?["triggerType"]?.string == "cron")
        #expect(updateBody["automation"]?["cron"]?.string == "0 * * * *")
        #expect(updateBody["automation"]?["enabled"]?.bool == false)

        let cred = try await client.getAutomationWebhookCredential(id: "bot-alpha", automationId: "auto-1")
        #expect(cred["key"]?.string == "sec-123")
        #expect(cred["header"]?.string == "Authorization: Bearer sec-123")

        let exchange = try await client.getAgentExchange(id: "bot-alpha", peerAgentId: "bot-beta", limit: 25)
        let exReq = try #require(transport.recordedRequests.last)
        #expect(exReq.url?.path == "/api/getAgentExchange")
        let exBody = try JSONValue.decode(try #require(exReq.httpBody))
        #expect(exBody["id"]?.string == "bot-alpha")
        #expect(exBody["peerAgentId"]?.string == "bot-beta")
        #expect(exBody["limit"]?.int == 25)
        #expect(exchange.count == 1)
    }

    @Test("TranscriptNormaliser preserves incoming fromAgent messages and NormalisedForm step/option fields")
    func transcriptFromAgentAndFormFields() {
        let incoming = TranscriptNormaliser.normalise(.object([
            "kind": "message",
            "id": "m-in",
            "role": "assistant",
            "fromAgent": "researcher",
            "content": "Found 3 docs",
            "timestampMs": 5_000,
        ]))
        #expect(incoming != nil)
        #expect(incoming?.fromAgent == "researcher")
        #expect(TranscriptNormaliser.isVisibleInChat(incoming!) == true)

        let outgoing = TranscriptNormaliser.normalise(.object([
            "kind": "send-message",
            "id": "m-out",
            "role": "assistant",
            "toAgent": "writer",
            "content": "Draft summary",
            "timestampMs": 6_000,
        ]))
        #expect(outgoing?.toAgent == "writer")
        #expect(TranscriptNormaliser.isVisibleInChat(outgoing!) == true)

        let formEntry = TranscriptNormaliser.normalise(.object([
            "kind": "form",
            "id": "f-1",
            "timestampMs": 7_000,
            "form": .object([
                "title": "Plan",
                "prompt": "Choose mode",
                "helpText": "Pick carefully",
                "multiSelect": true,
                "allowCustom": true,
                "steps": .array([
                    .object([
                        "id": "s1",
                        "prompt": "Step 1",
                        "helpText": "First choice",
                        "multiSelect": false,
                        "allowCustom": true,
                        "options": .array([
                            .object(["id": "o1", "label": "Fast", "value": "fast", "description": "Quick pass"]),
                        ]),
                    ]),
                    .object([
                        "id": "s2",
                        "prompt": "Step 2",
                        "options": .array([.string("Deep")]),
                    ]),
                ]),
            ]),
        ]))
        let form = formEntry?.form
        #expect(form?.helpText == "Pick carefully")
        #expect(form?.multiSelect == true)
        #expect(form?.allowCustom == true)
        #expect(form?.steps.count == 2)
        #expect(form?.steps.first?.helpText == "First choice")
        #expect(form?.steps.first?.allowCustom == true)
        #expect(form?.steps.first?.options.first?.description == "Quick pass")
        #expect(form?.steps.last?.options.first?.value == "Deep")
    }

    @Test("SandPalette tokens match dark monochrome #5C5C5C and AgentSummary.isMain detects system/main bots")
    func paletteAndMainAgentDetection() throws {
        #expect(RokBotPalette.dark.userBubble == Color(rokHex: "#5C5C5C"))
        #expect(RokBotPalette.light.userBubble == Color(rokHex: "#0B0B0B"))
        #expect(RokBotPalette.light.blueAccent == Color(rokHex: "#006CEB"))

        let sysBot = try #require(AgentSummary(json: .object([
            "id": "assistant-1", "name": "Main", "origin": "system",
        ])))
        #expect(sysBot.isMain == true)

        let flagBot = try #require(AgentSummary(json: .object([
            "id": "custom-1", "name": "Custom", "isMain": true,
        ])))
        #expect(flagBot.isMain == true)

        let regBot = try #require(AgentSummary(json: .object([
            "id": "helper-1", "name": "Helper", "origin": "user",
        ])))
        #expect(regBot.isMain == false)

        let mainIdBot = AgentSummary(id: "main", name: "Main")
        #expect(mainIdBot.isMain == true)
    }
}
