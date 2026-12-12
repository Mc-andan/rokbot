import { z } from 'zod';

export const SkillRevisionSchema = z
  .object({
    id: z.string().min(1),
    skillId: z.string().min(1),
    version: z.number().int().positive(),
    content: z.string(),
    summary: z.string().optional(),
    authorId: z.string().optional(),
    createdAtMs: z.number(),
    published: z.boolean().default(false),
  })
  .passthrough();
export type SkillRevision = z.infer<typeof SkillRevisionSchema>;

export const AutomationJobSchema = z
  .object({
    id: z.string().min(1),
    automationId: z.string().min(1),
    agentId: z.string().min(1),
    trigger: z.enum(['cron', 'interval', 'webhook', 'manual']).or(z.string()),
    status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
    startedAtMs: z.number(),
    finishedAtMs: z.number().nullable().optional(),
    durationMs: z.number().nonnegative().nullable().optional(),
    error: z.string().nullable().optional(),
    outputPreview: z.string().optional(),
  })
  .passthrough();
export type AutomationJob = z.infer<typeof AutomationJobSchema>;

export const WebhookDeliveryLogSchema = z
  .object({
    id: z.string().min(1),
    automationId: z.string().min(1),
    requestId: z.string().optional(),
    statusCode: z.number().int().nonnegative(),
    ok: z.boolean(),
    sourceIp: z.string().optional(),
    signatureValid: z.boolean().optional(),
    receivedAtMs: z.number(),
    latencyMs: z.number().nonnegative().optional(),
    error: z.string().nullable().optional(),
  })
  .passthrough();
export type WebhookDeliveryLog = z.infer<typeof WebhookDeliveryLogSchema>;

export const ProactiveBotConfigSchema = z
  .object({
    agentId: z.string().min(1),
    enabled: z.boolean().default(false),
    mode: z.enum(['silent', 'digest', 'active']).default('digest'),
    cooldownMinutes: z.number().int().nonnegative().default(60),
    quietHoursStart: z.string().optional(),
    quietHoursEnd: z.string().optional(),
    timeZone: z.string().optional(),
    topics: z.array(z.string()).default([]),
    maxDailyMessages: z.number().int().nonnegative().default(5),
    updatedAtMs: z.number().optional(),
  })
  .passthrough();
export type ProactiveBotConfig = z.infer<typeof ProactiveBotConfigSchema>;
