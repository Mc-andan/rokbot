import { z } from 'zod';

export const ApiFormatSchema = z.enum(['openai', 'openai-responses', 'anthropic']);
export type ApiFormat = z.infer<typeof ApiFormatSchema>;

export const EffortLevelSchema = z.enum([
  'default',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'auto',
]);
export type EffortLevel = z.infer<typeof EffortLevelSchema>;

export const PlatformSchema = z.enum(['ios', 'android', 'macos', 'windows', 'linux', 'web', 'desktop']);
export type Platform = z.infer<typeof PlatformSchema>;

export const PushProviderSchema = z.enum([
  'apns',
  'bark',
  'ntfy',
  'unifiedpush',
  'webhook',
  'fcm',
  'none',
]);
export type PushProvider = z.infer<typeof PushProviderSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  initialized: z.boolean().optional(),
  version: z.string().optional(),
}).passthrough();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ConnectLoginRequestSchema = z.object({
  deviceName: z.string().trim().min(1).max(80),
  platform: PlatformSchema,
  clientKind: z.string().min(1).optional(),
  username: z.string().trim().max(64).min(1).optional(),
  password: z.string().trim().min(1).max(128),
  clientDeviceId: z.string().trim().min(1).optional(),
  bundleId: z.string().trim().min(1).optional(),
  appVersion: z.string().trim().min(1).optional(),
});
export type ConnectLoginRequest = z.infer<typeof ConnectLoginRequestSchema>;

export const ConnectPairRequestSchema = ConnectLoginRequestSchema;
export type ConnectPairRequest = ConnectLoginRequest;

export const PairedUserSchema = z.object({
  id: z.string().min(1),
  username: z.string(),
  displayName: z.string(),
  role: z.enum(['admin', 'member']),
});
export type PairedUser = z.infer<typeof PairedUserSchema>;

export const ConnectPairResponseSchema = z.object({
  deviceId: z.string().min(1),
  token: z.string().min(1),
  gatewayUrl: z.string().url(),
  notificationUrl: z.string().url(),
  user: PairedUserSchema.optional(),
}).passthrough();
export type ConnectPairResponse = z.infer<typeof ConnectPairResponseSchema>;
export const ConnectLoginResponseSchema = ConnectPairResponseSchema;
export type ConnectLoginResponse = ConnectPairResponse;

export const ConnectStatusResponseSchema = z.object({
  deviceId: z.string().min(1),
  deviceName: z.string(),
  platform: z.string(),
  connected: z.boolean(),
  needsModel: z.boolean(),
  brand: z.string().optional(),
  lastSeenAt: z.number().optional(),
}).passthrough();
export type ConnectStatusResponse = z.infer<typeof ConnectStatusResponseSchema>;

export const LocalStatusResponseSchema = z.object({
  ok: z.boolean(),
  initialized: z.boolean(),
  needsModel: z.boolean(),
  canConfigureModel: z.boolean(),
  hostVersion: z.string(),
  defaultMachineId: z.string().optional(),
}).passthrough();
export type LocalStatusResponse = z.infer<typeof LocalStatusResponseSchema>;

export const PushConfigSchema = z.object({
  provider: PushProviderSchema,
  apnsToken: z.string().optional(),
  barkUrl: z.string().url().optional(),
  fcmToken: z.string().optional(),
  ntfyUrl: z.string().url().optional(),
  endpoint: z.string().url().optional(),
  webhookUrl: z.string().url().optional(),
}).passthrough();
export type PushConfig = z.infer<typeof PushConfigSchema>;

export const DeviceRegistrationSchema = z.object({
  deviceId: z.string().min(1),
  name: z.string(),
  kind: z.string(),
  bundleId: z.string().optional(),
  appVersion: z.string().optional(),
  pushCapable: z.boolean(),
  push: PushConfigSchema.nullable(),
}).passthrough();
export type DeviceRegistration = z.infer<typeof DeviceRegistrationSchema>;

export const NotificationFrequencySchema = z.enum(['every-reply', 'task-complete']);
export type NotificationFrequency = z.infer<typeof NotificationFrequencySchema>;

export const NotificationSettingsSchema = z.object({
  frequency: NotificationFrequencySchema,
}).passthrough();
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

export const NotificationItemSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  agentId: z.string().optional(),
  title: z.string(),
  body: z.string(),
  createdAt: z.string(),
  deepLink: z.string().optional(),
}).passthrough();
export type NotificationItem = z.infer<typeof NotificationItemSchema>;

export const UserProfileSchema = z.object({
  displayName: z.string(),
  avatarDataUrl: z.string().nullable(),
  updatedAtMs: z.number(),
}).passthrough();
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const ComputerSummarySchema = z.object({
  id: z.string().min(1),
  label: z.string(),
  connected: z.boolean(),
  platform: z.string(),
  updatedAtMs: z.number().optional(),
  capabilities: z.array(z.string()).optional(),
  localToolPermission: z.string().optional(),
}).passthrough();
export type ComputerSummary = z.infer<typeof ComputerSummarySchema>;

export const ComputersListResponseSchema = z.object({
  available: z.boolean(),
  computers: z.array(ComputerSummarySchema),
}).passthrough();
export type ComputersListResponse = z.infer<typeof ComputersListResponseSchema>;

export const HostErrorResponseSchema = z.object({
  error: z.union([z.string(), z.object({ error: z.string() })]).optional(),
  message: z.string().optional(),
  code: z.string().optional(),
  webLoginUrl: z.string().optional(),
}).passthrough();
export type HostErrorResponse = z.infer<typeof HostErrorResponseSchema>;
