import { z } from 'zod';

// Plugins
export const PluginSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string().default(''),
  icon: z.string().optional(),
  category: z.string().optional(),
  version: z.string(),
  experimental: z.boolean().optional(),
  enabled: z.boolean(),
  running: z.boolean(),
  hasUi: z.boolean().default(false),
  engines: z.record(z.string(), z.unknown()).optional(),
});
export type PluginSummary = z.infer<typeof PluginSummarySchema>;

export const PluginMachineSchema = z.object({
  machineId: z.string().min(1),
  hostname: z.string(),
  platform: z.string(),
  connected: z.boolean(),
  plugins: z.array(PluginSummarySchema),
});
export type PluginMachine = z.infer<typeof PluginMachineSchema>;

export const PluginListResponseSchema = z.object({
  ok: z.boolean(),
  machines: z.array(PluginMachineSchema),
});
export type PluginListResponse = z.infer<typeof PluginListResponseSchema>;

export const PluginCommandRequestSchema = z.object({
  command: z.string().min(1).max(160),
  args: z.record(z.string(), z.unknown()).optional(),
});
export type PluginCommandRequest = z.infer<typeof PluginCommandRequestSchema>;

export const PluginCommandResponseSchema = z.object({
  ok: z.boolean(),
  data: z.unknown(),
});
export type PluginCommandResponse = z.infer<typeof PluginCommandResponseSchema>;

export const PluginUiTicketResponseSchema = z.object({
  ok: z.boolean(),
  ticket: z.string().min(1),
  url: z.string().min(1),
  expiresAt: z.number(),
});
export type PluginUiTicketResponse = z.infer<typeof PluginUiTicketResponseSchema>;

export const PluginSseEventSchema = z.object({
  type: z.string().min(1),
  machineId: z.string().optional(),
  pluginId: z.string().optional(),
  sessionId: z.string().optional(),
  timestampMs: z.number().optional(),
  payload: z.unknown().optional(),
});
export type PluginSseEvent = z.infer<typeof PluginSseEventSchema>;

// Canvas
export const CanvasVisibilitySchema = z.enum(['private', 'public']);
export type CanvasVisibility = z.infer<typeof CanvasVisibilitySchema>;

export const CanvasMetadataSchema = z.object({
  id: z.string().min(1),
  agentId: z.string().min(1).optional(),
  title: z.string().optional(),
  visibility: CanvasVisibilitySchema,
  appUrl: z.string(),
  publicUrl: z.string().nullable().optional(),
  createdAtMs: z.number().optional(),
  updatedAtMs: z.number().optional(),
});
export type CanvasMetadata = z.infer<typeof CanvasMetadataSchema>;

export const CanvasListResponseSchema = z.object({
  canvases: z.array(CanvasMetadataSchema),
});
export type CanvasListResponse = z.infer<typeof CanvasListResponseSchema>;

export const CanvasDetailResponseSchema = z.object({
  canvas: CanvasMetadataSchema,
});
export type CanvasDetailResponse = z.infer<typeof CanvasDetailResponseSchema>;

// Automations & Workflows
export const AutomationScheduleSchema = z.object({
  kind: z.enum(['cron', 'interval', 'webhook', 'manual']).or(z.string()),
  cron: z.string().optional(),
  timeZone: z.string().optional(),
  intervalMs: z.number().int().positive().optional(),
});
export type AutomationSchedule = z.infer<typeof AutomationScheduleSchema>;

export const AutomationSummarySchema = z.object({
  id: z.string().min(1),
  agentId: z.string().min(1),
  name: z.string(),
  prompt: z.string(),
  enabled: z.boolean(),
  schedule: AutomationScheduleSchema.optional(),
  cron: z.string().optional(),
  lastRunAtMs: z.number().nullable().optional(),
  nextRunAtMs: z.number().nullable().optional(),
  lastStatus: z.enum(['ok', 'error', 'running']).nullable().optional(),
});
export type AutomationSummary = z.infer<typeof AutomationSummarySchema>;

export const AutomationWebhookCredentialSchema = z.object({
  automationId: z.string().min(1),
  webhookUrl: z.string().url(),
  secret: z.string().optional(),
  hasSecret: z.boolean().optional(),
});
export type AutomationWebhookCredential = z.infer<typeof AutomationWebhookCredentialSchema>;

export const WorkflowSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  publishedByCurrentUser: z.boolean(),
});
export type WorkflowSummary = z.infer<typeof WorkflowSummarySchema>;

// Voice
export const VoiceSessionRequestSchema = z.object({
  agentId: z.string().min(1).default('agent-default'),
  audioProcessing: z.string().optional(),
});
export type VoiceSessionRequest = z.infer<typeof VoiceSessionRequestSchema>;

export const VoiceSessionResponseSchema = z.object({
  clientSecret: z.string().min(1),
  websocketUrl: z.string(),
  model: z.string(),
  expiresAtUnixSeconds: z.number().int().positive(),
});
export type VoiceSessionResponse = z.infer<typeof VoiceSessionResponseSchema>;

export const VoiceStatusResponseSchema = z.object({
  enabled: z.boolean(),
  configured: z.boolean(),
  activeSessions: z.number().int().nonnegative(),
});
export type VoiceStatusResponse = z.infer<typeof VoiceStatusResponseSchema>;

export const VoiceTranscriptionRequestSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().optional(),
  language: z.string().optional(),
});
export type VoiceTranscriptionRequest = z.infer<typeof VoiceTranscriptionRequestSchema>;

export const VoiceTranscriptionResponseSchema = z.object({
  text: z.string(),
  duration: z.number().nonnegative(),
  language: z.string(),
});
export type VoiceTranscriptionResponse = z.infer<typeof VoiceTranscriptionResponseSchema>;

export const VoiceRealtimeClientEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('session.update'), session: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('input_audio_buffer.append'), audio: z.string() }),
  z.object({ type: z.literal('input_audio_buffer.commit') }),
  z.object({ type: z.literal('response.cancel') }),
  z.object({ type: z.literal('session.close') }),
]);
export type VoiceRealtimeClientEvent = z.infer<typeof VoiceRealtimeClientEventSchema>;

export const VoiceRealtimeServerEventSchema = z.discriminatedUnion('type', [
  z.object({
    event_id: z.string(),
    type: z.literal('session.created'),
    session: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('session.updated'),
    session: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('conversation.created'),
    conversation: z.object({ id: z.string(), object: z.string() }),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('input_audio_buffer.speech_started'),
    item_id: z.string(),
    audio_start_ms: z.number(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('input_audio_buffer.speech_stopped'),
    item_id: z.string(),
    audio_end_ms: z.number(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('conversation.item.input_audio_transcription.completed'),
    item_id: z.string(),
    content_index: z.number().int(),
    transcript: z.string(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.created'),
    response: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.output_item.added'),
    response_id: z.string(),
    output_index: z.number().int(),
    item: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.audio_transcript.delta'),
    response_id: z.string(),
    item_id: z.string(),
    delta: z.string(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.audio.delta'),
    response_id: z.string(),
    item_id: z.string(),
    delta: z.string(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.audio.done'),
    response_id: z.string(),
    item_id: z.string(),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.done'),
    response: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('response.cancelled'),
    response: z.record(z.string(), z.unknown()),
  }),
  z.object({
    event_id: z.string(),
    type: z.literal('error'),
    error: z.object({
      type: z.string(),
      code: z.string(),
      message: z.string(),
    }),
  }),
]);
export type VoiceRealtimeServerEvent = z.infer<typeof VoiceRealtimeServerEventSchema>;

// Attachments, Library, ForeverBox, Suggestions
export const UploadAttachmentRequestSchema = z.object({
  agentId: z.string().min(1),
  filename: z.string().min(1).max(220),
  bytesBase64: z.string().min(1),
});
export type UploadAttachmentRequest = z.infer<typeof UploadAttachmentRequestSchema>;

export const UploadAttachmentChunkRequestSchema = z.object({
  agentId: z.string().min(1),
  uploadId: z.string().min(1),
  filename: z.string().min(1).max(220),
  offset: z.number().int().nonnegative(),
  totalSize: z.number().int().positive(),
  bytesBase64: z.string().min(1),
});
export type UploadAttachmentChunkRequest = z.infer<typeof UploadAttachmentChunkRequestSchema>;

export const LibraryFileSchema = z.object({
  name: z.string(),
  path: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  contentType: z.string(),
  updatedAtMs: z.number(),
  etag: z.string(),
});
export type LibraryFile = z.infer<typeof LibraryFileSchema>;

export const LibraryListResponseSchema = z.object({
  files: z.array(LibraryFileSchema),
  totalBytes: z.number().int().nonnegative(),
  canEdit: z.boolean(),
});
export type LibraryListResponse = z.infer<typeof LibraryListResponseSchema>;

export const ForeverBoxStatusResponseSchema = z.object({
  agentId: z.string().min(1),
  state: z.string(),
  vncUrl: z.string().nullable().optional(),
  windows: z.array(z.object({ windowIndex: z.number().int(), vncUrl: z.string() })).optional(),
  imageUpdateAvailable: z.boolean().optional(),
  hostVersion: z.string().optional(),
  hostUpdateAvailable: z.boolean().optional(),
  handoff: z.unknown().nullable().optional(),
});
export type ForeverBoxStatusResponse = z.infer<typeof ForeverBoxStatusResponseSchema>;

export const QuickPhraseSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
});
export type QuickPhrase = z.infer<typeof QuickPhraseSchema>;

export const SuggestionsSettingsSchema = z.object({
  enabled: z.boolean(),
  aiEnabled: z.boolean(),
  completionEnabled: z.boolean(),
  learningEnabled: z.boolean(),
  localCompletionEnabled: z.boolean(),
  quickPhrases: z.array(QuickPhraseSchema),
  updatedAt: z.string().nullable(),
});
export type SuggestionsSettings = z.infer<typeof SuggestionsSettingsSchema>;

export const SuggestionItemSchema = z.object({
  type: z.enum(['phrase', 'ai', 'frequent']),
  id: z.string().optional(),
  text: z.string(),
});

export const SuggestionsResponseSchema = z.object({
  enabled: z.boolean(),
  aiEnabled: z.boolean(),
  quickPhrases: z.array(QuickPhraseSchema),
  aiSuggestions: z.array(z.string()),
  frequentSuggestions: z.array(z.string()).optional(),
  completionCandidates: z.array(z.string()).optional(),
  learningEnabled: z.boolean().optional(),
  localCompletionEnabled: z.boolean().optional(),
  suggestions: z.array(z.string()),
  items: z.array(SuggestionItemSchema),
  source: z.string(),
  cached: z.boolean(),
  lang: z.string(),
  agentId: z.string(),
  requestId: z.string(),
  historyId: z.string(),
});
export type SuggestionsResponse = z.infer<typeof SuggestionsResponseSchema>;

export const InlineCompletionResponseSchema = z.object({
  enabled: z.boolean(),
  text: z.string(),
  completion: z.string(),
  source: z.string(),
  cached: z.boolean(),
  lang: z.string().optional(),
});
export type InlineCompletionResponse = z.infer<typeof InlineCompletionResponseSchema>;
