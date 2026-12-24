import Foundation
import Testing
@testable import RokBotCore

@Suite("iOS vs Android Parity Models Tests")
struct ParityModelsTests {
    @Test("ProactiveModelsParser reads nested settings.defaults.enabled defaulting to true")
    func proactiveDefaultsAndPayloadBuilders() throws {
        let raw = try JSONValue.decode(Data("""
        {
          "ok": true,
          "settings": {
            "defaults": {
              "mode": "full",
              "personaAdapt": true,
              "quietHours": { "enabled": true, "start": "23:00", "end": "07:30" },
              "maxDailyPerBot": 5
            },
            "bots": {
              "bot-1": { "mode": "task_only", "styleOverride": "concise", "customHint": "Brief" }
            }
          },
          "bots": [
            {
              "agentId": "bot-1",
              "name": "Alpha",
              "persona": { "archetype": "executive", "labelZh": "执行助理", "labelEn": "Executive Assistant" },
              "effective": { "maxDaily": 5 },
              "state": { "dailySentCount": 2, "unansweredCount": 0 }
            }
          ]
        }
        """.utf8))

        let bundle = ProactiveModelsParser.parseSettings(raw)
        #expect(bundle.defaults.enabled == true)
        #expect(bundle.defaults.mode == "full")
        #expect(bundle.defaults.quietStart == "23:00")
        #expect(bundle.defaults.maxDailyPerBot == 5)
        #expect(bundle.bots.count == 1)
        #expect(bundle.bots[0].mode == "task_only")
        #expect(bundle.bots[0].quietMode == "inherit")

        let globalPayload = ProactiveModelsParser.buildGlobalUpdatePayload(
            bundle: bundle,
            enabled: false,
            personaAdapt: true,
            mode: "task_only",
            quietEnabled: false,
            quietStart: "22:00",
            quietEnd: "08:00",
            maxDailyPerBot: 8
        )
        #expect(globalPayload["defaults"]?["enabled"]?.bool == false)
        #expect(globalPayload["defaults"]?["maxDailyPerBot"]?.int == 8)
        // Sibling bots preserved!
        #expect(globalPayload["bots"]?["bot-1"]?["mode"]?.text == "task_only")

        let perBotPayload = ProactiveModelsParser.buildPerBotUpdatePayload(
            bundle: bundle,
            agentId: "bot-1",
            mode: "full",
            styleOverride: "coach",
            quietMode: "inherit",
            quietStart: "21:00",
            quietEnd: "07:00",
            customHint: "Check in"
        )
        #expect(perBotPayload["bots"]?["bot-1"]?["quietHours"]?["mode"]?.text == "inherit")
        #expect(perBotPayload["defaults"]?["mode"]?.text == "full")
    }

    @Test("UsageReportV2Parser parses v2 totals, legacy periods fallback, and formatting")
    func usageV2AndLegacyFallback() throws {
        let v2 = try JSONValue.decode(Data("""
        {
          "version": 2,
          "timeZone": "Asia/Shanghai",
          "range": { "id": "today", "from": "2026-12-24", "to": "2026-12-24", "unit": "hour", "days": 1 },
          "priced": true,
          "currency": "USD",
          "canViewAllUsers": true,
          "scope": "self",
          "totals": { "requests": 12, "input": 10000, "output": 2300, "total": 12300, "cost": 0.42 },
          "series": ["gpt-5"],
          "buckets": [{ "start": "2026-12-24T10:00", "total": 12300, "requests": 12, "models": [{ "model": "gpt-5", "total": 12300 }] }]
        }
        """.utf8))
        let report = UsageReportV2Parser.parse(v2, requestedRange: "today", requestedScope: "self", usedLegacyFallback: false)
        #expect(report.rangeId == "today")
        #expect(report.totals.total == 12300)
        #expect(report.buckets.count == 1)
        #expect(UsageFormatting.formatCount(12_300, isZh: true) == "1.23 万")
        #expect(UsageFormatting.formatCount(12_300, isZh: false) == "12.3K")

        let legacy = try JSONValue.decode(Data("""
        {
          "date": "2026-12-24",
          "periods": [
            { "id": "today", "totalTokens": 5000, "requests": 4, "costUsd": 0.1 },
            { "id": "7d", "totalTokens": 99000, "requests": 50 }
          ]
        }
        """.utf8))
        let parsedLegacy = UsageReportV2Parser.parse(legacy, requestedRange: "today", requestedScope: "self", usedLegacyFallback: true)
        #expect(parsedLegacy.totals.total == 5000)
        #expect(parsedLegacy.totals.requests == 4)
    }

    @Test("ContextWindowParser guards 0 window and formats tokens cleanly")
    func contextWindowZeroSafetyAndFormatting() throws {
        let zeroWin = try JSONValue.decode(Data("""
        { "usedTokens": 1200, "contextWindowTokens": 0 }
        """.utf8))
        let snap = ContextWindowParser.parse(zeroWin)
        #expect(snap.safeUsageRatio == 0)
        #expect(snap.usagePercent == 0)
        #expect(ContextWindowFormatting.formatTokens(64_912) == "64.9K")
        #expect(ContextWindowFormatting.formatTokens(128_400) == "128K")
        #expect(ContextWindowFormatting.formatTokens(1_000_000) == "1M")
    }
}
