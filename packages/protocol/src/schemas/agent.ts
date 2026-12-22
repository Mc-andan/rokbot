import { z } from 'zod';
import { NotificationSoundSchema } from './common.js';

export const BOT_AVATAR_STYLE_IDS = ['orb', 'chassis', 'antenna', 'visor', 'pixel'] as const;
const BotAvatarStyleEnum = z.enum(BOT_AVATAR_STYLE_IDS);
export const BotAvatarStyleSchema = BotAvatarStyleEnum.default('orb');
export type BotAvatarStyle = z.infer<typeof BotAvatarStyleEnum>;

export const PendingActionKindSchema = z.enum(['question', 'approval']);
export type PendingActionKind = z.infer<typeof PendingActionKindSchema>;

export const PendingActionSchema = z.object({
  kind: PendingActionKindSchema,
  since: z.number(),
  entryId: z.string().nullable(),
});
export type PendingAction = z.infer<typeof PendingActionSchema>;

export const AttachmentKindCountSchema = z.object({
  kind: z.string(),
  count: z.number().int().nonnegative(),
});

export const LastEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string(),
  }),
  z.object({
    kind: z.literal('attachment'),
    count: z.number().int().nonnegative(),
    kinds: z.array(AttachmentKindCountSchema),
  }),
]);
export type LastEntry = z.infer<typeof LastEntrySchema>;

export const AgentAuthorSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  kind: z.string().optional(),
});
export type AgentAuthor = z.infer<typeof AgentAuthorSchema>;

export const PushMessageContentSchema = z.object({
  v: z.literal(1),
  predecessorMessageId: z.string(),
  message: z.object({
    kind: z.literal('send-message'),
    id: z.string(),
    message: z.record(z.string(), z.unknown()),
    author: AgentAuthorSchema.optional(),
    replyTo: z.string().optional(),
    batchId: z.string().optional(),
    timestampMs: z.number().optional(),
  }),
});
export type PushMessageContent = z.infer<typeof PushMessageContentSchema>;

const nullToUndef = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === null ? undefined : v), schema.optional());

const nullToDefault = <T extends z.ZodTypeAny>(schema: T, fallback: z.output<T>) =>
  z.preprocess((v) => (v === null || v === undefined ? fallback : v), schema);

export const AgentSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  title: nullToDefault(z.string(), ''),
  description: nullToDefault(z.string(), ''),
  role: nullToDefault(z.string(), 'assistant'),
  avatarDataUrl: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  avatarVersion: z.union([z.number(), z.string()]).nullable().optional(),
  avatarShape: nullToUndef(z.string()),
  avatarColor: nullToUndef(z.string()),
  avatarStyle: nullToUndef(BotAvatarStyleEnum),
  createdAt: nullToUndef(z.number()),
  updatedAt: nullToUndef(z.number()),
  createdAtMs: nullToDefault(z.number(), 0),
  updatedAtMs: nullToDefault(z.number(), 0),
  isActive: z.boolean().default(false),
  isRunning: z.boolean().default(false),
  isComposingMessage: z.boolean().default(false),
  lastEntry: z.preprocess((v) => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'object' && v !== null) {
      const k = (v as { kind?: unknown }).kind;
      if (k === 'text' || k === 'attachment') return v;
    }
    return null;
  }, LastEntrySchema.nullable()).default(null),
  lastMessageId: z.string().nullable().default(null),
  lastMessagePreview: z.string().nullable().default(null),
  lastMessagePreviewSource: z.string().nullable().default(null),
  lastMessageAuthorId: z.string().nullable().default(null),
  lastMessageAt: z.number().nullable().optional(),
  pushMessageContent: PushMessageContentSchema.nullable().optional(),
  newestEntryId: z.string().nullable().default(null),
  hasUnread: z.boolean().default(false),
  unreadCount: z.number().int().nonnegative().default(0),
  unreadThreadCount: z.number().int().nonnegative().optional(),
  snapshotEpoch: z.number().int().nonnegative().optional(),
  snapshotSeq: z.number().int().nonnegative().optional(),
  lastViewedAt: nullToDefault(z.number(), 0),
  lastActivityAt: nullToDefault(z.number(), 0),
  awaitingUserResponse: z.unknown().nullable().default(null),
  pendingAction: PendingActionSchema.nullable().optional(),
  activeProgress: z.record(z.string(), z.unknown()).nullable().optional(),
  notificationsEnabled: z.boolean().default(false),
  notifyOnUpdatesEnabled: z.boolean().default(true),
  isHiddenFromSidebar: z.boolean().default(false),
  origin: nullToDefault(z.string(), 'user'),
  isMain: z.boolean().optional(),
  isGroup: z.boolean().default(false),
  memberIds: nullToDefault(z.array(z.string()), []),
}).passthrough();
export type AgentSummary = z.infer<typeof AgentSummarySchema>;

export const AutoReviewInstructionsSchema = z.object({
  isEnabled: z.boolean(),
  allowInstructions: z.array(z.string()),
  blockInstructions: z.array(z.string()),
});

export const LocalToolPermissionSchema = z.enum(['always', 'ask', 'never']);
export type LocalToolPermission = z.infer<typeof LocalToolPermissionSchema>;

export const SidebarSectionSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(32).optional(),
  title: z.string().min(1).max(32).optional(),
  agentIds: z.array(z.string()),
  collapsed: z.boolean().optional(),
}).passthrough();
export type SidebarSection = z.infer<typeof SidebarSectionSchema>;

export const HostSettingsSchema = z.object({
  notifications: z
    .object({
      isEnabled: z.boolean(),
    })
    .optional(),
  selectedTeamId: z.number().int().positive().optional(),
  mcpCustomInstructionsAccountScope: z.string().optional(),
  mcpCustomInstructions: z.record(z.string(), z.string()).optional(),
  mcpCustomInstructionsByServerId: z.record(z.string(), z.string()).optional(),
  mcpDisabledToolsByServerId: z.record(z.string(), z.array(z.string())).optional(),
  mcpHeldAccountScopes: z.array(z.string()).optional(),
  mcpBoxServers: z.array(z.string()).optional(),
  userTimeZone: z.string().optional(),
  userTimeZoneOverride: z.union([z.boolean(), z.string()]).optional(),
  osLocale: z.string().optional(),
  agentDefaultModel: z.record(z.string(), z.unknown()).optional(),
  computerUseModel: z.record(z.string(), z.unknown()).optional(),
  autoReviewInstructions: AutoReviewInstructionsSchema.optional(),
  localToolPermission: LocalToolPermissionSchema.optional(),
  webauthnProxyEnabled: z.boolean().optional(),
  pinnedAgentIds: z.array(z.string()).optional(),
  sidebarSections: z.array(SidebarSectionSchema).optional(),
  collapsedSectionIds: z.array(z.string()).optional(),
  hapticFeedbackEnabled: z.boolean().optional(),
  botColorInChatEnabled: z.boolean().optional(),
  notificationSound: NotificationSoundSchema.optional(),
  playNotificationSound: z.boolean().optional(),
  publicCanvasSharingEnabled: z.boolean().optional(),
  hasSeenOnboarding: z.boolean().optional(),
  mainAgentId: z.string().nullable().optional(),
  defaultBotAvatarStyle: BotAvatarStyleEnum.optional(),
}).passthrough();
export type HostSettings = z.infer<typeof HostSettingsSchema>;

export const CreateAgentRequestSchema = z.object({
  name: z.string().trim().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  avatarShape: z.string().optional(),
  avatarColor: z.string().optional(),
  avatarStyle: BotAvatarStyleEnum.optional(),
  clientNonce: z.string().optional(),
});
export type CreateAgentRequest = z.infer<typeof CreateAgentRequestSchema>;

export const CreateGroupRequestSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  memberAgentIds: z.array(z.string().min(1)).min(1).max(6),
});
export type CreateGroupRequest = z.infer<typeof CreateGroupRequestSchema>;

export const SetGroupMembersRequestSchema = z.object({
  id: z.string().min(1),
  memberAgentIds: z.array(z.string().min(1)).min(1).max(6),
  requesterAgentId: z.string().optional(),
});
export type SetGroupMembersRequest = z.infer<typeof SetGroupMembersRequestSchema>;

export const UpdateAgentRequestSchema = z.object({
  id: z.string().min(1),
  profile: z
    .object({
      name: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      avatarShape: z.string().optional(),
      avatarColor: z.string().optional(),
      avatarStyle: BotAvatarStyleEnum.optional(),
    })
    .optional(),
  avatarStyle: BotAvatarStyleEnum.optional(),
});
export type UpdateAgentRequest = z.infer<typeof UpdateAgentRequestSchema>;

export const DeleteAgentsRequestSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
});
export type DeleteAgentsRequest = z.infer<typeof DeleteAgentsRequestSchema>;

export const DeleteAgentsResponseSchema = z.object({
  ok: z.boolean(),
  deletedIds: z.array(z.string()),
}).passthrough();
export type DeleteAgentsResponse = z.infer<typeof DeleteAgentsResponseSchema>;

export const SearchBotSummarySchema = z.object({
  agentId: z.string().min(1),
  name: z.string(),
  title: z.string().default(''),
  description: z.string().default(''),
  avatarUrl: z.string().nullable().optional(),
  avatarShape: z.string().optional(),
  avatarColor: z.string().optional(),
  avatarStyle: BotAvatarStyleEnum.optional(),
  isGroup: z.boolean().default(false),
  updatedAtMs: z.number(),
}).passthrough();
export type SearchBotSummary = z.infer<typeof SearchBotSummarySchema>;

export const SearchHitSchema = z.object({
  kind: z.enum(['message', 'agent']).optional(),
  agentId: z.string(),
  agentName: z.string().optional(),
  entryId: z.string().optional(),
  seq: z.number().int().nonnegative().optional(),
  role: z.enum(['user', 'assistant']).optional(),
  snippet: z.string().optional(),
  matchStart: z.number().int().nonnegative().optional(),
  matchEnd: z.number().int().nonnegative().optional(),
  timestamp: z.number().optional(),
  timestampMs: z.number().optional(),
}).passthrough();
export type SearchHit = z.infer<typeof SearchHitSchema>;

export const SearchCoverageSchema = z.object({
  kind: z.enum(['complete', 'recent', 'resumable']),
  scannedUntilMs: z.number().optional(),
  continuation: z.string().optional(),
}).passthrough();
export type SearchCoverage = z.infer<typeof SearchCoverageSchema>;

export const SearchMessagesRequestSchema = z.object({
  query: z.string(),
  agentId: z.string().min(1).optional(),
  limit: z.number().int().positive().max(200).optional(),
  cursor: z.string().optional(),
  includeBots: z.boolean().optional(),
});
export type SearchMessagesRequest = z.infer<typeof SearchMessagesRequestSchema>;

export const SearchAgentsResponseSchema = z.object({
  ok: z.boolean().optional(),
  query: z.string().optional(),
  bots: z.array(SearchBotSummarySchema).optional(),
  items: z.array(SearchHitSchema).optional(),
  matches: z.array(SearchHitSchema).optional(),
  nextCursor: z.string().optional(),
  coverage: SearchCoverageSchema.optional(),
}).passthrough();
export type SearchAgentsResponse = z.infer<typeof SearchAgentsResponseSchema>;
export const SearchMessagesResponseSchema = SearchAgentsResponseSchema;
export type SearchMessagesResponse = SearchAgentsResponse;
