import { describe, expect, it } from 'vitest';
import {
  AgentSummarySchema,
  AutomationSummarySchema,
  AutomationWebhookCredentialSchema,
  CanvasListResponseSchema,
  ConnectPairRequestSchema,
  GOLDEN_AUTOMATIONS,
  GOLDEN_CANVASES,
  GOLDEN_GROUP_CHAT,
  GOLDEN_MODEL_ROUTING,
  GOLDEN_PLUGINS,
  GOLDEN_SSE_EVENTS,
  GOLDEN_TRANSCRIPT_ENTRIES,
  GOLDEN_USAGE_REPORT,
  GOLDEN_VOICE,
  HostSseEnvelopeSchema,
  LocalModelResponseSchema,
  ModelRoutingConfigSchema,
  PluginCommandResponseSchema,
  PluginListResponseSchema,
  PluginSseEventSchema,
  TranscriptEntryKindSchema,
  TranscriptEntrySchema,
  TranscriptWindowResponseSchema,
  UsageReportResponseSchema,
  VoiceRealtimeServerEventSchema,
  VoiceSessionResponseSchema,
  derivePendingAction,
  isEntryDeletable,
  normaliseTranscriptEntry,
} from '../src/index.js';

describe('@rokbot/protocol schemas and golden fixtures', () => {
  it('covers all 14 transcript entry kinds in GOLDEN_TRANSCRIPT_ENTRIES', () => {
    const expectedKinds = new Set(TranscriptEntryKindSchema.options);
    expect(expectedKinds.size).toBe(14);

    const seenKinds = new Set<string>();
    for (const entry of GOLDEN_TRANSCRIPT_ENTRIES) {
      const parsed = TranscriptEntrySchema.parse(entry);
      seenKinds.add(parsed.kind);
    }
    expect(seenKinds).toEqual(expectedKinds);
  });

  it('rejects malformed transcript entries and invalid ConnectPairRequest', () => {
    expect(() =>
      TranscriptEntrySchema.parse({
        kind: 'approval',
        id: 'bad-1',
        status: 'pending',
        timestampMs: 1000,
      }),
    ).toThrow();

    expect(() =>
      ConnectPairRequestSchema.parse({
        deviceName: 'Pixel',
        platform: 'android',
        pairingKey: 'ABCDEF',
        password: 'secret',
      }),
    ).toThrow();

    expect(() =>
      ConnectPairRequestSchema.parse({
        deviceName: 'Pixel',
        platform: 'android',
      }),
    ).toThrow();
  });

  it('validates group chat summary and transcript', () => {
    const group = AgentSummarySchema.parse(GOLDEN_GROUP_CHAT.group);
    expect(group.isGroup).toBe(true);
    expect(group.memberIds).toHaveLength(3);
    for (const entry of GOLDEN_GROUP_CHAT.transcript) {
      expect(() => TranscriptEntrySchema.parse(entry)).not.toThrow();
    }
  });

  it('validates model routing config and rejects >8 fallbacks', () => {
    const cfg = ModelRoutingConfigSchema.parse(GOLDEN_MODEL_ROUTING.config);
    expect(cfg.defaultRoute?.profileId).toBe('prof-claude');
    expect(() => LocalModelResponseSchema.parse(GOLDEN_MODEL_ROUTING.response)).not.toThrow();

    const tooManyFallbacks = Array.from({ length: 9 }, (_, i) => ({
      profileId: `p-${i}`,
      effort: 'default' as const,
    }));
    expect(() =>
      ModelRoutingConfigSchema.parse({
        ...GOLDEN_MODEL_ROUTING.config,
        defaultRoute: {
          profileId: 'prof-claude',
          effort: 'medium',
          fallbacks: tooManyFallbacks,
        },
      }),
    ).toThrow();
  });

  it('validates usage report, plugins, canvas, automations, voice, and SSE envelopes', () => {
    expect(UsageReportResponseSchema.parse(GOLDEN_USAGE_REPORT).version).toBe(2);
    expect(PluginListResponseSchema.parse(GOLDEN_PLUGINS.list).machines).toHaveLength(1);
    expect(PluginCommandResponseSchema.parse(GOLDEN_PLUGINS.commandResult).ok).toBe(true);
    for (const ev of GOLDEN_PLUGINS.events) {
      expect(() => PluginSseEventSchema.parse(ev)).not.toThrow();
    }
    expect(CanvasListResponseSchema.parse(GOLDEN_CANVASES).canvases).toHaveLength(1);
    for (const item of GOLDEN_AUTOMATIONS.items) {
      expect(() => AutomationSummarySchema.parse(item)).not.toThrow();
    }
    expect(() => AutomationWebhookCredentialSchema.parse(GOLDEN_AUTOMATIONS.webhook)).not.toThrow();
    expect(() => VoiceSessionResponseSchema.parse(GOLDEN_VOICE.session)).not.toThrow();
    for (const vev of GOLDEN_VOICE.events) {
      expect(() => VoiceRealtimeServerEventSchema.parse(vev)).not.toThrow();
    }
    for (const sse of GOLDEN_SSE_EVENTS) {
      expect(() => HostSseEnvelopeSchema.parse(sse)).not.toThrow();
    }
  });

  it('normalises wire approval/form cards, tolerates unknown kinds, and computes deletability & pendingAction', () => {
    const wireApproval = {
      kind: 'send-message' as const,
      id: 'wire-apr-1',
      seq: 1,
      timestampMs: 10_000,
      message: {
        type: 'local-tool-permission',
        ask: {
          requestId: 'req-ask-1',
          status: 'pending',
          title: 'Allow file write',
          command: 'touch notes.md',
          expiresAtMs: 50_000,
        },
      },
    };
    const normApr = normaliseTranscriptEntry(wireApproval, 20_000);
    expect(normApr.kind).toBe('approval');
    if (normApr.kind === 'approval') {
      expect(normApr.approvalType).toBe('local-tool-permission');
      expect(normApr.status).toBe('pending');
      expect(normApr.requestId).toBe('req-ask-1');
    }

    const wireWidget = {
      kind: 'send-message' as const,
      id: 'wire-widget-1',
      seq: 2,
      timestampMs: 15_000,
      message: {
        type: 'widget',
        widget: { prompt: 'Proceed with release?', options: ['Yes', 'No'] },
      },
      respondedValue: null,
    };
    const normForm = normaliseTranscriptEntry(wireWidget, 20_000);
    expect(normForm.kind).toBe('form');
    if (normForm.kind === 'form') {
      expect(normForm.formType).toBe('widget');
      expect(normForm.resolved).toBe(false);
    }

    expect(derivePendingAction([wireApproval, wireWidget], 20_000)).toEqual({
      kind: 'question',
      since: 15_000,
      entryId: 'wire-widget-1',
    });

    const parsedWindow = TranscriptWindowResponseSchema.parse({
      entries: [
        wireApproval,
        { kind: 'runner-event', id: 'internal-1', timestampMs: 16_000 },
        { kind: 'future-v2-card', id: 'unknown-1', timestampMs: 17_000, extra: true },
      ],
    });
    expect(parsedWindow.entries).toHaveLength(3);
    expect(isEntryDeletable(GOLDEN_TRANSCRIPT_ENTRIES[2]!)).toBe(true); // user message
    expect(isEntryDeletable(GOLDEN_TRANSCRIPT_ENTRIES[4]!)).toBe(false); // tool-call
  });
});
