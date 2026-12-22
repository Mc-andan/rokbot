import { z } from 'zod';
import { AgentSummarySchema, HostSettingsSchema } from './agent.js';
import { NotificationItemSchema } from './common.js';
import { TolerantTranscriptEntrySchema } from './transcript.js';

export const SseChannelSchema = z.enum([
  'agents',
  'agent-upserted',
  'agent-deleted',
  'transcript',
  'host-settings',
  'model-config',
  'box-disk-pressure',
  'forever-box',
  'automations',
  'workflows',
  'outline',
  'todos',
  'reasoning',
  'task-progress',
  'voice-call-nudge',
  'activity-inbox',
  'mcp-servers',
  'mcp-auth',
  'messages-grants',
  'teach-recording',
  'tray',
  'skills-review',
  'voice-transfer',
  'cloud-agent-update',
  'coordinator-transport-state',
  'transport-connected',
  'agent-run',
  'agent-transcript',
  'agent-state',
  'profile',
  'notifications-read',
  'app-update',
]);
export type SseChannel = z.infer<typeof SseChannelSchema>;
export const SseEventTypeSchema = SseChannelSchema;
export type SseEventType = SseChannel;

export const TranscriptSsePayloadSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('appended'),
    agentId: z.string().min(1),
    entry: TolerantTranscriptEntrySchema,
  }),
  z.object({
    type: z.literal('updated'),
    agentId: z.string().min(1),
    entry: TolerantTranscriptEntrySchema,
  }),
  z.object({
    type: z.literal('snapshot'),
    activeAgentId: z.string().nullable().optional().default('').transform((v) => v ?? ''),
    entries: z.array(TolerantTranscriptEntrySchema),
  }),
  z.object({
    type: z.literal('removed'),
    agentId: z.string().min(1),
    entryIds: z.array(z.string().min(1)),
  }),
]);
export type TranscriptSsePayload = z.infer<typeof TranscriptSsePayloadSchema>;

export const HostSseEnvelopeSchema = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('agents'),
    payload: z.object({
      agents: z.array(AgentSummarySchema),
      activeAgentId: z.string().optional(),
    }).passthrough(),
  }),
  z.object({
    channel: z.literal('agent-upserted'),
    payload: z.object({
      activeAgentId: z.string().optional(),
      agent: AgentSummarySchema,
    }).passthrough(),
  }),
  z.object({
    channel: z.literal('agent-deleted'),
    payload: z.object({
      id: z.string().min(1),
    }).passthrough(),
  }),
  z.object({
    channel: z.literal('transcript'),
    payload: TranscriptSsePayloadSchema,
  }),
  z.object({
    channel: z.literal('host-settings'),
    payload: z.union([
      HostSettingsSchema,
      z.object({ fields: z.array(z.string()) }),
    ]),
  }),
  z.object({
    channel: z.literal('model-config'),
    payload: z
      .object({
        revision: z.string().optional(),
        updatedAt: z.string().optional(),
        changedAgentId: z.string().optional(),
        scope: z.enum(['all', 'models', 'api', 'media']).optional(),
      })
      .passthrough(),
  }),
  z.object({
    channel: z.literal('box-disk-pressure'),
    payload: z
      .object({
        level: z.string().optional(),
        freeBytes: z.number().optional(),
        totalBytes: z.number().optional(),
      })
      .passthrough()
      .nullable(),
  }),
  z.object({
    channel: z.literal('forever-box'),
    payload: z.object({ agentId: z.string(), state: z.string() }).passthrough(),
  }),
  z.object({
    channel: z.literal('automations'),
    payload: z.object({ agentId: z.string().optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('workflows'),
    payload: z.object({ agentId: z.string().optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('outline'),
    payload: z.object({ agentId: z.string() }).passthrough(),
  }),
  z.object({
    channel: z.literal('todos'),
    payload: z.object({ agentId: z.string(), items: z.array(z.unknown()).optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('reasoning'),
    payload: z.object({ agentId: z.string(), entryId: z.string(), delta: z.string() }).passthrough(),
  }),
  z.object({
    channel: z.literal('task-progress'),
    payload: z.object({ agentId: z.string(), snapshot: z.unknown() }).passthrough(),
  }),
  z.object({
    channel: z.literal('voice-call-nudge'),
    payload: z.object({ agentId: z.string().optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('activity-inbox'),
    payload: z
      .object({
        action: z.enum(['created', 'updated', 'read-all']).optional(),
        itemId: z.string().optional(),
        agentId: z.string().nullable().optional(),
      })
      .passthrough(),
  }),
  z.object({
    channel: z.literal('mcp-servers'),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.object({
    channel: z.literal('mcp-auth'),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.object({
    channel: z.literal('messages-grants'),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.object({
    channel: z.literal('teach-recording'),
    payload: z.object({ agentId: z.string().optional(), state: z.string().optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('tray'),
    payload: z.object({ trays: z.array(z.unknown()).optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('skills-review'),
    payload: z.object({ agentId: z.string().optional(), reviewId: z.string().optional(), status: z.string().optional() }).passthrough(),
  }),
  z.object({
    channel: z.literal('voice-transfer'),
    payload: z.object({
      callId: z.string().optional(),
      fromAgentId: z.string().optional(),
      toAgentId: z.string().optional(),
      handoffGreeting: z.string().optional(),
    }).passthrough(),
  }),
  z.object({
    channel: z.literal('cloud-agent-update'),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.object({
    channel: z.literal('coordinator-transport-state'),
    payload: z.object({ state: z.string() }),
  }),
  z.object({
    channel: z.literal('transport-connected'),
    payload: z.object({ generation: z.number() }),
  }),
  z.object({
    channel: z.literal('agent-run'),
    payload: z.object({
      agentId: z.string(),
      runId: z.string(),
      status: z.string(),
      prompt: z.string().optional(),
      attachmentPaths: z.array(z.string()).optional(),
    }),
  }),
  z.object({
    channel: z.literal('agent-transcript'),
    payload: z.object({
      agentId: z.string(),
      runId: z.string(),
      messageId: z.string(),
      role: z.string(),
      delta: z.string(),
      done: z.boolean(),
    }),
  }),
  z.object({
    channel: z.literal('agent-state'),
    payload: z.object({
      agentId: z.string(),
      status: z.string(),
    }),
  }),
  z.object({
    channel: z.literal('profile'),
    payload: z.record(z.string(), z.unknown()),
  }),
  z.object({
    channel: z.literal('notifications-read'),
    payload: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    channel: z.literal('app-update'),
    payload: z.record(z.string(), z.unknown()).optional(),
  }),
]);
export type HostSseEnvelope = z.infer<typeof HostSseEnvelopeSchema>;

export const NotificationSseEventSchema = NotificationItemSchema;
export type NotificationSseEvent = z.infer<typeof NotificationSseEventSchema>;
