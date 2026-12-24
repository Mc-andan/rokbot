import fs from 'node:fs';
import path from 'node:path';
import type { TolerantTranscriptEntry } from '@rokbot/protocol';
import type { EventBus } from '../events/bus.js';
import type { BoxManager } from '../box/client.js';
import type { ConnectorsManager } from '../connectors/manager.js';
import type { PushDispatcher } from '../notifications/push.js';
import { mimeForFilename } from '../server/attachments.js';
import type { AgentRecord, HostDatabase } from '../storage/db.js';
import { isRichDocumentExtension } from '../util/doc-extract.js';
import { HttpError } from '../util/http.js';
import { uuid } from '../util/ids.js';
import { classifyAutoReviewAction } from './auto-review.js';
import { AutoCompactionController } from './compaction.js';
import { pruneToolMessagesForWindow } from './context-pruning.js';
import type { CuaRelay } from './cua-relay.js';
import { GroupOrchestrator } from './group-orchestrator.js';
import { ProactiveEngine } from './proactive.js';
import { PromptAssembler, type PromptRole } from './prompt-assembler.js';
import type { ChatMessage, FetchLike, ThinkingBlock, ToolCall, Usage } from './providers/types.js';
import type { ModelRouter } from './router.js';
import { signWebhookHmac, type AutomationScheduler } from './scheduler.js';
import { APPROVAL_CARD_TTL_MS, buildActionSignature, ToolRunner, type ToolExecutionResult } from './tools.js';
import { recoverInterruptedRuns } from './turn-continuity.js';

export const WEBHOOK_EVENT_NAMES = [
  'message.created',
  'reply.completed',
  'approval.requested',
  'task.completed',
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENT_NAMES)[number] | 'test';

export function validateWebhookTargetUrl(
  rawUrl: string,
): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'invalid webhook targetUrl' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'webhook targetUrl must use http or https' };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) {
    return { ok: false, reason: 'webhook targetUrl missing hostname' };
  }
  // Block link-local / cloud metadata endpoints (169.254.169.254, 169.254.0.0/16, fe80::, metadata.*)
  // while permitting localhost / 127.0.0.1 / ::1 for local dev & tests.
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('fe80:') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return { ok: false, reason: `blocked link-local metadata address: ${host}` };
  }
  return { ok: true, url: parsed };
}

export async function deliverOutboundWebhook(
  db: HostDatabase,
  hook: { id: string; automation_id?: unknown; target_url: string; secret: string },
  eventName: string,
  payload: unknown,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<{
  id: string;
  webhookId: string;
  statusCode: number;
  ok: boolean;
  latencyMs: number;
  error: string | null;
}> {
  const started = Date.now();
  const deliveryId = uuid();
  const automationId = hook.automation_id ? String(hook.automation_id) : null;
  const payloadPreview = JSON.stringify({ event: eventName, payload }).slice(0, 4096);

  const check = validateWebhookTargetUrl(hook.target_url);
  if (!check.ok) {
    const now = Date.now();
    const latencyMs = Math.max(1, now - started);
    if (db.db.open) {
      db.db
        .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = ? WHERE id = ?')
        .run(now, 0, hook.id);
      db.db
        .prepare(
          `INSERT INTO webhook_deliveries
           (id, webhook_id, automation_id, status_code, ok, signature_valid, latency_ms, error, payload_json, received_at_ms)
           VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?, ?)`,
        )
        .run(deliveryId, hook.id, automationId, latencyMs, check.reason, payloadPreview, now);
    }
    return { id: deliveryId, webhookId: hook.id, statusCode: 0, ok: false, latencyMs, error: check.reason };
  }

  const bodyStr = JSON.stringify({
    id: deliveryId,
    event: eventName,
    timestampMs: started,
    payload,
  });
  const sig = signWebhookHmac(hook.secret, bodyStr);

  let statusCode = 0;
  let ok = false;
  let error: string | null = null;

  try {
    const res = await fetchImpl(check.url.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-RokBot-Event': eventName,
        'X-RokBot-Signature': `sha256=${sig}`,
        'X-RokBot-Signature-256': `sha256=${sig}`,
        'X-RokBot-Delivery': deliveryId,
      },
      body: bodyStr,
      signal: AbortSignal.timeout(5000),
    });
    statusCode = res.status;
    ok = res.ok;
    if (!ok) {
      error = `Outbound delivery returned status ${statusCode}`;
    }
  } catch (err) {
    statusCode = 0;
    ok = false;
    error = err instanceof Error ? err.message : String(err);
  }

  const finished = Date.now();
  const latencyMs = Math.max(1, finished - started);
  if (db.db.open) {
    try {
      db.db
        .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = ? WHERE id = ?')
        .run(finished, statusCode, hook.id);
      db.db
        .prepare(
          `INSERT INTO webhook_deliveries
           (id, webhook_id, automation_id, status_code, ok, signature_valid, latency_ms, error, payload_json, received_at_ms)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(deliveryId, hook.id, automationId, statusCode, ok ? 1 : 0, latencyMs, error, payloadPreview, finished);
    } catch {
      // ignore if webhook row was concurrently deleted or DB closed
    }
  }

  return { id: deliveryId, webhookId: hook.id, statusCode, ok, latencyMs, error };
}

export interface SendPromptInput {
  agentId: string;
  userId: string;
  clientNonce: string;
  prompt: string;
  attachmentPaths?: string[];
  attachmentNames?: string[];
  replyTo?: string;
  directAddressedAcceptance?: boolean;
  recordHabit?: boolean;
}

const ASSISTANT_OFFER_RE = /^(would you like me to|do you want me to|shall i|let me know if you|要不要我|需要我帮你|我可以帮你)/i;

export function isUserVoiceHabitCandidate(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 200) return false;
  if (ASSISTANT_OFFER_RE.test(t)) return false;
  return true;
}

export interface AttachmentReader {
  readImageDataUrl(rawPath: string, enforceImageMime?: boolean): { dataUrl: string };
  readText(agentId: string, rawPath: string, maxBytes?: number): { text: string; truncated: boolean };
  resolveAttachmentFile(agentId: string, rawPath: string): {
    absPath: string;
    size: number;
    contentType: string;
    name: string;
  };
}

interface RawAttachmentRef {
  path: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number;
}

const MAX_PROMPT_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT_IMAGES_PER_TURN = 8;
const MAX_PROMPT_TEXT_EXCERPT_BYTES = 32 * 1024;
const ESTIMATED_IMAGE_TOKENS = 1000;

const MULTIMODAL_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const TEXT_ATTACHMENT_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.html',
  '.css',
  '.js',
  '.ts',
  '.tsx',
  '.jsx',
  '.py',
  '.go',
  '.rs',
  '.kt',
  '.swift',
  '.java',
  '.sh',
  '.sql',
  '.log',
]);

function normalizeCardOptions(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o)))
    .map((o) => ({
      ...o,
      ...(o.id !== undefined ? { id: String(o.id) } : {}),
      label: String(o.label ?? o.value ?? ''),
      ...(o.value !== undefined ? { value: o.value } : {}),
      ...(o.description !== undefined ? { description: String(o.description) } : {}),
    }));
}

function normalizeCardSteps(raw: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out = raw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
    .map((s) => ({
      ...s,
      ...(s.id !== undefined ? { id: String(s.id) } : {}),
      prompt: String(s.prompt ?? ''),
      ...(typeof s.helpText === 'string' && s.helpText ? { helpText: s.helpText } : {}),
      ...(typeof s.multiSelect === 'boolean' ? { multiSelect: s.multiSelect } : {}),
      ...(typeof s.allowCustom === 'boolean' ? { allowCustom: s.allowCustom } : {}),
      options: normalizeCardOptions(s.options),
    }));
  return out.length > 0 ? out : undefined;
}

export class AgentKernel {
  private readonly queues = new Map<string, Promise<void>>();
  private readonly activeAborts = new Map<string, AbortController>();
  private readonly compactTimestamps = new Map<string, number[]>();
  private readonly pendingWebhooks = new Set<Promise<void>>();
  private readonly boxAttachmentMap = new Map<string, Map<string, string>>();
  private readonly boxHostDataAccessible = new Map<string, boolean>();
  readonly tools: ToolRunner;
  readonly prompts: PromptAssembler;
  readonly compactor: AutoCompactionController;
  readonly groupOrchestrator: GroupOrchestrator;
  readonly proactive: ProactiveEngine;

  constructor(
    private readonly db: HostDatabase,
    private readonly bus: EventBus,
    private readonly router: ModelRouter,
    private readonly boxManager: BoxManager,
    private readonly connectors?: ConnectorsManager,
    cuaRelay?: CuaRelay,
    private readonly attachments?: AttachmentReader,
    private readonly webhookFetchImpl?: FetchLike,
    private readonly push?: PushDispatcher,
  ) {
    this.prompts = new PromptAssembler(db);
    this.compactor = new AutoCompactionController(db, bus);
    this.groupOrchestrator = new GroupOrchestrator(db, 4);
    this.proactive = new ProactiveEngine(db);
    this.proactive.setTriggerHandler(async (agentId, userId, promptHint) => {
      await this.runHiddenTurn(agentId, userId, promptHint, { role: 'parent' });
      await this.drainAgent(agentId);
    });
    this.tools = new ToolRunner(
      db,
      boxManager,
      connectors,
      cuaRelay,
      (params) => this.sendAgentMessage(params),
      {
        fetchImpl: webhookFetchImpl,
        sendToUserFn: ({ agentId, userId, content, requestId, author }) => {
          const ag = this.db.getAgentRecord(agentId);
          const ownerId = ag?.ownerUserId ?? userId;
          const entry = this.db.appendTranscriptEntry(agentId, {
            kind: 'send-message',
            id: `send-${uuid().slice(0, 12)}`,
            streaming: false,
            ...(requestId ? { requestId } : {}),
            ...(author ? { author } : {}),
            message: { type: 'text', content },
            timestampMs: Date.now(),
          });
          this.bus.publish('transcript', { type: 'appended', agentId, entry }, { ownerUserId: ownerId, agentId });
          return { ok: true, entryId: entry.id };
        },
        onTasksChanged: (agentId) => {
          this.db.recomputeActiveProgress(agentId);
          const ag = this.db.getAgentRecord(agentId);
          if (ag) {
            this.bus.publish(
              'agent-upserted',
              { activeAgentId: agentId, agent: this.db.toAgentSummary(ag, false) },
              { ownerUserId: ag.ownerUserId, agentId },
            );
          }
        },
        runSubagentFn: (params) => this.runSubagent(params),
        onSkillReview: (agentId, reviewId) => {
          const ag = this.db.getAgentRecord(agentId);
          const sr = this.db.db
            .prepare('SELECT skill_name, reason, description, skill_id FROM skill_reviews WHERE id = ?')
            .get(reviewId) as
            | { skill_name?: string; reason?: string; description?: string; skill_id?: string | null }
            | undefined;
          this.bus.publish(
            'skills-review',
            { agentId, reviewId, status: 'pending' },
            { ownerUserId: ag?.ownerUserId, agentId },
          );
          if (ag?.ownerUserId) {
            const skillName = sr?.skill_name ? String(sr.skill_name) : 'Skill';
            const actItem = this.db.createActivityItem({
              userId: ag.ownerUserId,
              agentId,
              kind: 'skills-review',
              title: `Skill review pending: ${skillName}`,
              body: String(sr?.reason || sr?.description || 'Skill proposal awaiting review'),
              payload: { reviewId, skillId: sr?.skill_id ?? null },
            });
            this.bus.publish(
              'activity-inbox',
              { action: 'created', itemId: actItem.id, agentId },
              { ownerUserId: ag.ownerUserId, agentId },
            );
          }
        },
        onCanvasUpdated: ({ agentId, userId, canvasId, title, version, visibility, updatedAtMs }) => {
          const ag = this.db.getAgentRecord(agentId);
          const ownerUserId = ag?.ownerUserId ?? userId;
          this.bus.publish(
            'task-progress',
            {
              agentId,
              snapshot: this.db.getAgentProgressSnapshot(agentId),
              canvasUpdated: { id: canvasId, title, version, visibility, updatedAtMs },
            },
            { ownerUserId, agentId },
          );
        },
      },
    );
    this.db.onTaskCompleted = (agentId, task) => {
      this.emitWebhookEvent(agentId, 'task.completed', { agentId, task });
    };
  }

  setScheduler(scheduler: AutomationScheduler): void {
    this.tools.setHooks({ scheduler });
  }

  isDemoLlmMode(): boolean {
    return this.router.isDemoForced() || !this.router.hasRealConfiguredKey();
  }

  async stopAll(): Promise<void> {
    for (const ac of this.activeAborts.values()) {
      ac.abort();
    }
    this.activeAborts.clear();
    await Promise.allSettled([...this.queues.values()]);
    await this.drainWebhooks();
  }

  sendAgentMessage(params: {
    fromAgentId: string;
    userId: string;
    toAgentId?: string;
    toAgentName?: string;
    message: string;
    dispatchTurn?: boolean;
  }): {
    ok: boolean;
    error?: string;
    fromAgentId?: string;
    toAgentId?: string;
    senderEntryId?: string;
    recipientEntryId?: string;
    dispatched?: boolean;
  } {
    const sender = this.db.getAgentRecord(params.fromAgentId);
    if (!sender) return { ok: false, error: `unknown sender agent: ${params.fromAgentId}` };

    let target: AgentRecord | null = null;
    if (params.toAgentId) {
      target = this.db.getAgentRecord(params.toAgentId);
    } else if (params.toAgentName) {
      const needle = params.toAgentName.trim().toLowerCase();
      const candidates = this.db.listAgentRecordsForUser(sender.ownerUserId, 'member');
      target = candidates.find((a) => a.name.toLowerCase() === needle) ?? null;
    }

    if (!target || (target.ownerUserId !== sender.ownerUserId && target.ownerUserId !== params.userId)) {
      return { ok: false, error: 'Target agent not found' };
    }
    if (target.id === sender.id) {
      return { ok: false, error: 'Cannot send message to self' };
    }

    const text = params.message.trim();
    if (!text) return { ok: false, error: 'message is required' };

    const now = Date.now();
    const fromAgent = { id: sender.id, name: sender.name, kind: 'agent' as const };
    const toAgent = { id: target.id, name: target.name, kind: 'agent' as const };

    const senderEntry = this.db.appendTranscriptEntry(sender.id, {
      kind: 'message',
      id: `msg-${uuid().slice(0, 12)}`,
      role: 'assistant',
      content: text,
      toAgent,
      isStreaming: false,
      timestampMs: now,
    });
    const updatedSender = this.db.updateAgentFields(sender.id, { lastActivityAtMs: now });
    this.bus.publish('transcript', { type: 'appended', agentId: sender.id, entry: senderEntry }, { ownerUserId: sender.ownerUserId, agentId: sender.id });
    if (updatedSender) {
      this.bus.publish('agent-upserted', { activeAgentId: sender.id, agent: this.db.toAgentSummary(updatedSender, false) }, { ownerUserId: updatedSender.ownerUserId, agentId: sender.id });
    }

    const recipientEntry = this.db.appendTranscriptEntry(target.id, {
      kind: 'message',
      id: `msg-${uuid().slice(0, 12)}`,
      role: 'assistant',
      content: text,
      fromAgent,
      isStreaming: false,
      timestampMs: now,
    });
    const updatedTarget = this.db.updateAgentFields(target.id, {
      lastActivityAtMs: now,
      hasUnread: true,
      unreadCount: target.unreadCount + 1,
    });
    this.bus.publish('transcript', { type: 'appended', agentId: target.id, entry: recipientEntry }, { ownerUserId: target.ownerUserId, agentId: target.id });
    if (updatedTarget) {
      this.bus.publish('agent-upserted', { activeAgentId: target.id, agent: this.db.toAgentSummary(updatedTarget, false) }, { ownerUserId: updatedTarget.ownerUserId, agentId: target.id });
    }

    const shouldDispatch = params.dispatchTurn !== false;
    if (shouldDispatch) {
      this.runFollowUpTurn(target.id, target.ownerUserId, text, { preserveUnread: true });
    }

    return {
      ok: true,
      fromAgentId: sender.id,
      toAgentId: target.id,
      senderEntryId: senderEntry.id,
      recipientEntryId: recipientEntry.id,
      dispatched: shouldDispatch,
    };
  }

  emitWebhookEvent(agentId: string | null, eventName: WebhookEventName, payload: Record<string, unknown>): void {
    if (!this.db.db.open) return;
    let rows: Record<string, unknown>[] = [];
    try {
      rows = agentId
        ? (this.db.db
            .prepare(
              `SELECT id, automation_id, target_url, secret, direction, events_json
               FROM webhooks
               WHERE enabled = 1
                 AND target_url != ''
                 AND (direction IS NULL OR direction IN ('outbound', 'both'))
                 AND (agent_id IS NULL OR agent_id = ?)`,
            )
            .all(agentId) as Record<string, unknown>[])
        : (this.db.db
            .prepare(
              `SELECT id, automation_id, target_url, secret, direction, events_json
               FROM webhooks
               WHERE enabled = 1
                 AND target_url != ''
                 AND (direction IS NULL OR direction IN ('outbound', 'both'))
                 AND agent_id IS NULL`,
            )
            .all() as Record<string, unknown>[]);
    } catch {
      return;
    }

    for (const row of rows) {
      let subscribed: string[] = [];
      try {
        const parsed = JSON.parse(String(row.events_json ?? '["*"]'));
        if (Array.isArray(parsed)) subscribed = parsed.map(String);
      } catch {
        subscribed = ['*'];
      }
      if (subscribed.length > 0 && !subscribed.includes('*') && !subscribed.includes(eventName)) {
        continue;
      }

      const p = deliverOutboundWebhook(
        this.db,
        {
          id: String(row.id),
          automation_id: row.automation_id,
          target_url: String(row.target_url),
          secret: String(row.secret),
        },
        eventName,
        payload,
        this.webhookFetchImpl,
      )
        .then(() => undefined, () => undefined)
        .finally(() => {
          this.pendingWebhooks.delete(p);
        });
      this.pendingWebhooks.add(p);
    }
  }

  async drainWebhooks(): Promise<void> {
    while (this.pendingWebhooks.size > 0) {
      await Promise.allSettled([...this.pendingWebhooks]);
    }
  }

  sendPrompt(input: SendPromptInput): { accepted: true } {
    const existing = this.db.db
      .prepare('SELECT response_json FROM send_nonces WHERE client_nonce = ?')
      .get(input.clientNonce) as { response_json: string } | undefined;
    if (existing) {
      return JSON.parse(existing.response_json) as { accepted: true };
    }

    const agent = this.db.getAgentRecord(input.agentId);
    if (!agent) throw new HttpError(404, `unknown agent: ${input.agentId}`);

    const responsePayload = { accepted: true as const };
    const now = Date.now();
    const paths = Array.isArray(input.attachmentPaths) ? input.attachmentPaths : [];
    const names = Array.isArray(input.attachmentNames) ? input.attachmentNames : [];
    const promptText = input.prompt ?? '';

    this.db.db
      .prepare('INSERT INTO send_nonces (client_nonce, agent_id, user_id, response_json, created_at_ms) VALUES (?, ?, ?, ?, ?)')
      .run(input.clientNonce, input.agentId, input.userId, JSON.stringify(responsePayload), now);

    if (promptText.trim().length === 0 && paths.length === 0) {
      return responsePayload;
    }

    const batchId = uuid();
    const appended: TolerantTranscriptEntry[] = [];

    for (let i = 0; i < paths.length; i++) {
      const filePath = paths[i]!;
      const fileName = names[i] || path.basename(filePath) || 'attachment.bin';
      const entry = this.db.appendTranscriptEntry(input.agentId, {
        kind: 'user-attachment',
        id: `att-${uuid().slice(0, 12)}`,
        file_path: filePath,
        file_name: fileName,
        batchId,
        clientNonce: input.clientNonce,
        timestampMs: now + i,
      });
      appended.push(entry);
    }

    let createdUserEntry: TolerantTranscriptEntry | null = null;
    if (promptText.length > 0 || paths.length === 0) {
      const userEntry = this.db.appendTranscriptEntry(input.agentId, {
        kind: 'message',
        id: `user-${uuid().slice(0, 12)}`,
        role: 'user',
        content: promptText,
        isStreaming: false,
        batchId,
        clientNonce: input.clientNonce,
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
        timestampMs: now + paths.length,
      });
      createdUserEntry = userEntry;
      appended.push(userEntry);
    }

    const updated = this.db.updateAgentFields(input.agentId, {
      isRunning: true,
      hasUnread: false,
      unreadCount: 0,
      lastActivityAtMs: now + paths.length,
    });

    if (updated) {
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: input.agentId, agent: this.db.toAgentSummary(updated, false) },
        { ownerUserId: updated.ownerUserId, agentId: updated.id },
      );
    }

    for (const entry of appended) {
      this.bus.publish(
        'transcript',
        { type: 'appended', agentId: input.agentId, entry },
        { ownerUserId: agent.ownerUserId, agentId: agent.id },
      );
    }

    if (createdUserEntry) {
      this.emitWebhookEvent(input.agentId, 'message.created', {
        agentId: input.agentId,
        userId: input.userId,
        entryId: createdUserEntry.id,
        role: 'user',
        content: promptText.slice(0, 2000),
        timestampMs: createdUserEntry.timestampMs ?? now,
      });
    }

    if (input.recordHabit !== false && isUserVoiceHabitCandidate(promptText)) {
      const sugCfg = this.db.getJsonScope<{ learningEnabled?: boolean }>(`suggestions:${input.userId}`, {
        learningEnabled: true,
      });
      if (sugCfg.learningEnabled !== false) {
        this.db.recordSuggestionHabit(input.userId, input.agentId, promptText, 'send');
      }
    }

    this.enqueueTurn(input.agentId, () => this.executeTurn(input.agentId, input.userId, promptText));
    return responsePayload;
  }

  /** Enqueues a turn without appending a new user message (used by editMessage rerun and regenerateMessage). */
  runFollowUpTurn(
    agentId: string,
    userId: string,
    promptText: string,
    opts: { regeneratedFromEntryId?: string; preserveUnread?: boolean } = {},
  ): void {
    const updated = this.db.updateAgentFields(agentId, {
      isRunning: true,
      ...(opts.preserveUnread ? {} : { hasUnread: false, unreadCount: 0 }),
      awaitingUserResponse: null,
    });
    if (updated) {
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: agentId, agent: this.db.toAgentSummary(updated, false) },
        { ownerUserId: updated.ownerUserId, agentId },
      );
    }
    this.enqueueTurn(agentId, () =>
      this.executeTurn(agentId, userId, promptText, opts.regeneratedFromEntryId),
    );
  }

  /** Enqueues a hidden system-initiated turn (automation/proactive) without adding a visible user message. */
  async runHiddenTurn(
    agentId: string,
    userId: string,
    promptText: string,
    opts: { role?: PromptRole } = {},
  ): Promise<void> {
    const updated = this.db.updateAgentFields(agentId, { isRunning: true });
    if (updated) {
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: agentId, agent: this.db.toAgentSummary(updated, false) },
        { ownerUserId: updated.ownerUserId, agentId },
      );
    }
    this.enqueueTurn(agentId, () =>
      this.executeTurn(agentId, userId, promptText, undefined, { hiddenPrompt: promptText, role: opts.role }),
    );
  }

  getPromptAcceptanceStatus(clientNonce: string): { accepted: boolean } | null {
    const row = this.db.db
      .prepare('SELECT response_json FROM send_nonces WHERE client_nonce = ?')
      .get(clientNonce) as { response_json: string } | undefined;
    return row ? (JSON.parse(row.response_json) as { accepted: boolean }) : null;
  }

  interruptAgentRun(agentId: string): { accepted: true } {
    const ac = this.activeAborts.get(agentId);
    if (ac) {
      ac.abort();
      this.activeAborts.delete(agentId);
    }
    const updated = this.db.updateAgentFields(agentId, {
      isRunning: false,
      isComposingMessage: false,
    });
    if (updated) {
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: agentId, agent: this.db.toAgentSummary(updated, false) },
        { ownerUserId: updated.ownerUserId, agentId },
      );
    }
    return { accepted: true };
  }

  /** Ordered per-agent FIFO send queue. */
  private enqueueTurn(agentId: string, fn: () => Promise<void>): void {
    const prev = this.queues.get(agentId) ?? Promise.resolve();
    const next = prev.then(fn, fn).finally(() => {
      if (this.queues.get(agentId) === next) {
        this.queues.delete(agentId);
      }
    });
    this.queues.set(agentId, next);
  }

  /** Returns true if this specific agent currently has an active/queued turn. */
  isAgentBusy(agentId: string): boolean {
    const agent = this.db.getAgentRecord(agentId);
    return this.queues.has(agentId) || this.activeAborts.has(agentId) || Boolean(agent?.isRunning);
  }

  /** Wait until all queued turns for an agent finish (useful in tests). */
  async drainAgent(agentId: string): Promise<void> {
    const q = this.queues.get(agentId);
    if (q) await q;
  }

  private async executeTurn(
    agentId: string,
    userId: string,
    promptText: string,
    regeneratedFromEntryId?: string,
    turnOpts?: { hiddenPrompt?: string; role?: PromptRole },
  ): Promise<void> {
    const agent = this.db.getAgentRecord(agentId);
    if (!agent) return;

    const ac = new AbortController();
    this.activeAborts.set(agentId, ac);
    const turnId = `turn-${uuid().slice(0, 12)}`;
    const requestId = `req-${uuid().slice(0, 12)}`;
    const turnStart = Date.now();

    const startedEntry = this.db.appendTranscriptEntry(agentId, {
      kind: 'turn-started',
      id: `ts-${turnId}`,
      turnId,
      requestId,
      timestampMs: turnStart,
    });
    this.bus.publish(
      'transcript',
      { type: 'appended', agentId, entry: startedEntry },
      { ownerUserId: agent.ownerUserId, agentId },
    );

    const runningRec = this.db.updateAgentFields(agentId, { isRunning: true });
    if (runningRec) {
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: agentId, agent: this.db.toAgentSummary(runningRec, false) },
        { ownerUserId: agent.ownerUserId, agentId },
      );
    }

    let status: 'completed' | 'interrupted' | 'error' = 'completed';
    let errorMsg: string | undefined;
    let totalUsage: Usage = { input: 0, output: 0 };

    try {
      if (agent.isGroup) {
        totalUsage = await this.runGroupSpeakers(agent, userId, promptText, requestId, ac.signal, regeneratedFromEntryId, turnOpts);
      } else {
        totalUsage = await this.runBotLoop(agent, agent, userId, requestId, ac.signal, false, regeneratedFromEntryId, turnOpts);
      }
      if (ac.signal.aborted) status = 'interrupted';
    } catch (err) {
      if (ac.signal.aborted) {
        status = 'interrupted';
      } else {
        status = 'error';
        const rawErr = err instanceof Error ? err.message : String(err);
        errorMsg = rawErr.replace(/^Error:\s*/i, '').trim() || 'Request failed';
        const errEntry = this.db.appendTranscriptEntry(agentId, {
          kind: 'send-message',
          id: `err-${uuid().slice(0, 12)}`,
          streaming: false,
          requestId,
          message: { type: 'text', content: errorMsg.startsWith('Turn error:') ? errorMsg : `Turn error: ${errorMsg}` },
          timestampMs: Date.now(),
        });
        this.bus.publish(
          'transcript',
          { type: 'appended', agentId, entry: errEntry },
          { ownerUserId: agent.ownerUserId, agentId },
        );
        const errAct = this.db.createActivityItem({
          userId: agent.ownerUserId,
          agentId,
          kind: 'run-error',
          title: `${agent.name} encountered an error`,
          body: errorMsg.slice(0, 500),
          payload: { turnId, requestId },
        });
        this.bus.publish(
          'activity-inbox',
          { action: 'created', itemId: errAct.id, agentId },
          { ownerUserId: agent.ownerUserId, agentId },
        );
      }
    } finally {
      if (this.activeAborts.get(agentId) === ac) {
        this.activeAborts.delete(agentId);
      }
    }

    const endMs = Date.now();
    const endedEntry = this.db.appendTranscriptEntry(agentId, {
      kind: 'turn-ended',
      id: `te-${turnId}`,
      turnId,
      requestId,
      status,
      ...(errorMsg ? { error: errorMsg } : {}),
      durationMs: endMs - turnStart,
      usage: {
        input: totalUsage.input,
        output: totalUsage.output,
        ...(totalUsage.cacheRead ? { cached: totalUsage.cacheRead } : {}),
        ...(totalUsage.reasoning ? { reasoning: totalUsage.reasoning } : {}),
        total: totalUsage.input + totalUsage.output,
      },
      timestampMs: endMs,
    });
    this.bus.publish(
      'transcript',
      { type: 'appended', agentId, entry: endedEntry },
      { ownerUserId: agent.ownerUserId, agentId },
    );

    const latest = this.db.getAgentRecord(agentId);
    const activeForegroundView = Boolean(
      latest && latest.isActive && this.bus.hasForegroundClient(latest.ownerUserId),
    );
    const shouldUnread = latest ? latest.lastViewedAtMs < endMs && !activeForegroundView : false;
    const finalRec = this.db.updateAgentFields(agentId, {
      isRunning: false,
      isComposingMessage: false,
      lastActivityAtMs: endMs,
      ...(shouldUnread ? { hasUnread: true, unreadCount: (latest?.unreadCount ?? 0) + 1 } : {}),
    });

    if (finalRec) {
      const summary = this.db.toAgentSummary(finalRec, false);
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: agentId, agent: summary },
        { ownerUserId: finalRec.ownerUserId, agentId },
      );

      if (status === 'completed') {
        this.emitWebhookEvent(agentId, 'reply.completed', {
          agentId,
          turnId,
          requestId,
          status,
          preview: summary.lastMessagePreview ?? '',
          durationMs: endMs - turnStart,
          usage: totalUsage,
          timestampMs: endMs,
        });
      }

      const hostNotifSettings = this.db.getHostSettings(finalRec.ownerUserId) as {
        notifications?: { isEnabled?: boolean };
      };
      const globalNotifsEnabled = hostNotifSettings?.notifications?.isEnabled !== false;
      const userNotifPrefs = this.db.getJsonScope<{ frequency?: string }>(
        `notif_settings:${finalRec.ownerUserId}`,
        {},
      );
      const replyFreq = userNotifPrefs.frequency ?? 'every-reply';
      const replyPreview = summary.lastMessagePreview ?? '';
      const allowReplyNotif =
        globalNotifsEnabled &&
        finalRec.notifyOnUpdatesEnabled &&
        replyFreq !== 'action-needed' &&
        !activeForegroundView &&
        status === 'completed' &&
        replyPreview.length > 0;

      if (allowReplyNotif) {
        const notifId = uuid();
        const createdAt = new Date(endMs).toISOString();
        const deepLink = `rokbot-local://agent/${agentId}`;
        this.db.db
          .prepare(
            `INSERT INTO notifications (id, user_id, agent_id, type, title, body, deep_link, created_at_iso, created_at_ms)
             VALUES (?, ?, ?, 'reply', ?, ?, ?, ?, ?)`,
          )
          .run(notifId, finalRec.ownerUserId, agentId, finalRec.name, replyPreview, deepLink, createdAt, endMs);

        this.bus.publishNotification(finalRec.ownerUserId, {
          id: notifId,
          type: 'reply',
          agentId,
          title: finalRec.name,
          body: replyPreview,
          createdAt,
          deepLink,
        });

        void this.push
          ?.dispatchToUserDevices(finalRec.ownerUserId, {
            title: finalRec.name,
            body: replyPreview,
            agentId,
            deepLink,
            notificationId: notifId,
            type: 'reply',
            priority: 'normal',
          })
          .catch(() => {});
      }
    }

    if (status === 'completed' && totalUsage.input > 0) {
      const cands = this.router.resolveCandidates(agentId);
      const summaryThreshold = cands[0]?.summaryThresholdTokens ?? 96_000;
      this.compactor.compactIfNeeded({
        agentId,
        ownerUserId: agent.ownerUserId,
        estimatedTokens: totalUsage.input + totalUsage.output,
        summaryThresholdTokens: summaryThreshold,
      });
    }
  }

  private async runGroupSpeakers(
    group: AgentRecord,
    userId: string,
    promptText: string,
    requestId: string,
    signal: AbortSignal,
    regeneratedFromEntryId?: string,
    turnOpts?: { hiddenPrompt?: string; role?: PromptRole },
  ): Promise<Usage> {
    const initialSpeakers = this.groupOrchestrator.selectInitialSpeakers(group, promptText);
    if (initialSpeakers.length === 0) {
      return this.runBotLoop(group, group, userId, requestId, signal, true, regeneratedFromEntryId, turnOpts);
    }

    const queue: Array<{ speaker: AgentRecord; hop: number }> = initialSpeakers.map((speaker) => ({ speaker, hop: 1 }));
    const spokenIds = new Set<string>();
    const agg: Usage = { input: 0, output: 0, cacheRead: 0, reasoning: 0 };

    while (queue.length > 0) {
      if (signal.aborted) break;
      const { speaker, hop } = queue.shift()!;
      if (spokenIds.has(speaker.id)) continue;
      spokenIds.add(speaker.id);

      const u = await this.runBotLoop(group, speaker, userId, requestId, signal, true, regeneratedFromEntryId, turnOpts);
      agg.input += u.input;
      agg.output += u.output;
      agg.cacheRead = (agg.cacheRead ?? 0) + (u.cacheRead ?? 0);
      agg.reasoning = (agg.reasoning ?? 0) + (u.reasoning ?? 0);

      const latestTail = this.db.getTranscriptTail(group.id, undefined, 8).entries;
      const latestSpeakerMsg = [...latestTail]
        .reverse()
        .find((e) => e.kind === 'send-message' && (e as { author?: { id?: string } }).author?.id === speaker.id);
      const replyTxt = String((latestSpeakerMsg as { message?: { content?: string } } | undefined)?.message?.content ?? '');
      const followUps = this.groupOrchestrator.extractFollowUpMentions(group, speaker.id, replyTxt, spokenIds, hop);
      for (const nextSpeaker of followUps) {
        queue.push({ speaker: nextSpeaker, hop: hop + 1 });
      }
    }
    return agg;
  }

  private extractInlineMessageAttachments(entry: Record<string, unknown>): RawAttachmentRef[] {
    const refs: RawAttachmentRef[] = [];
    if (Array.isArray(entry.attachments)) {
      for (const item of entry.attachments) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const p =
          typeof rec.path === 'string'
            ? rec.path
            : typeof rec.file_path === 'string'
              ? rec.file_path
              : typeof rec.filePath === 'string'
                ? rec.filePath
                : '';
        if (!p) continue;
        const name =
          typeof rec.fileName === 'string'
            ? rec.fileName
            : typeof rec.file_name === 'string'
              ? rec.file_name
              : typeof rec.name === 'string'
                ? rec.name
                : undefined;
        const mimeType =
          typeof rec.mimeType === 'string'
            ? rec.mimeType
            : typeof rec.mime_type === 'string'
              ? rec.mime_type
              : typeof rec.contentType === 'string'
                ? rec.contentType
                : undefined;
        const sizeBytes =
          typeof rec.sizeBytes === 'number'
            ? rec.sizeBytes
            : typeof rec.size === 'number'
              ? rec.size
              : undefined;
        refs.push({ path: p, name, mimeType, sizeBytes });
      }
    }
    if (Array.isArray(entry.attachmentPaths)) {
      const names = Array.isArray(entry.attachmentNames) ? entry.attachmentNames : [];
      for (let idx = 0; idx < entry.attachmentPaths.length; idx++) {
        const p = entry.attachmentPaths[idx];
        if (typeof p !== 'string' || !p) continue;
        const name = typeof names[idx] === 'string' ? (names[idx] as string) : undefined;
        refs.push({ path: p, name });
      }
    }
    return refs;
  }

  private resolveUserAttachments(
    conversationAgentId: string,
    refs: RawAttachmentRef[],
  ): {
    notes: string[];
    images: { mimeType: string; base64: string }[];
  } {
    const notes: string[] = [];
    const images: { mimeType: string; base64: string }[] = [];
    const seenPaths = new Set<string>();

    for (const ref of refs) {
      const rawPath = ref.path.trim();
      if (!rawPath || seenPaths.has(rawPath)) continue;
      seenPaths.add(rawPath);

      let resolvedAbsPath = rawPath;
      let resolvedSize = typeof ref.sizeBytes === 'number' ? ref.sizeBytes : 0;
      let resolvedName = (ref.name && ref.name.trim()) || path.basename(rawPath) || 'attachment';
      let resolvedMime = (ref.mimeType && ref.mimeType.trim().toLowerCase()) || mimeForFilename(resolvedName);
      if (resolvedMime === 'image/jpg') resolvedMime = 'image/jpeg';

      if (this.attachments) {
        try {
          const meta = this.attachments.resolveAttachmentFile(conversationAgentId, rawPath);
          resolvedAbsPath = meta.absPath;
          resolvedSize = meta.size;
          if (!ref.name) resolvedName = meta.name;
          if (!ref.mimeType || resolvedMime === 'application/octet-stream') {
            resolvedMime = meta.contentType.toLowerCase();
            if (resolvedMime === 'image/jpg') resolvedMime = 'image/jpeg';
          }
        } catch {
          // Fall back to transcript metadata if attachment file is missing or external.
        }
      }

      const promptPath = this.boxAttachmentMap.get(conversationAgentId)?.get(resolvedAbsPath) ?? resolvedAbsPath;

      const ext = path.extname(resolvedName || resolvedAbsPath).toLowerCase();
      const isSupportedImage =
        MULTIMODAL_IMAGE_MIMES.has(resolvedMime) &&
        resolvedSize <= MAX_PROMPT_IMAGE_BYTES &&
        images.length < MAX_PROMPT_IMAGES_PER_TURN;

      if (isSupportedImage && this.attachments) {
        try {
          const { dataUrl } = this.attachments.readImageDataUrl(resolvedAbsPath, false);
          const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
          if (match) {
            let mimeType = match[1]!.toLowerCase();
            if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
            if (MULTIMODAL_IMAGE_MIMES.has(mimeType)) {
              images.push({ mimeType, base64: match[2]! });
              notes.push(`[Attached image: "${resolvedName}" (${mimeType}, path: "${promptPath}")]`);
              continue;
            }
          }
        } catch {
          // Fall back to metadata manifest below.
        }
      }

      const isOfficeDoc = ext === '.docx' || ext === '.xlsx' || ext === '.pptx';
      const isTextLike =
        TEXT_ATTACHMENT_EXTS.has(ext) ||
        resolvedMime.startsWith('text/') ||
        resolvedMime === 'application/json' ||
        isOfficeDoc;

      if (isTextLike && this.attachments) {
        try {
          const { text, truncated } = this.attachments.readText(
            conversationAgentId,
            resolvedAbsPath,
            MAX_PROMPT_TEXT_EXCERPT_BYTES,
          );
          if (text.trim().length > 0 || !isOfficeDoc) {
            const displayMime = resolvedMime === 'application/octet-stream' ? 'text/plain' : resolvedMime;
            const header = `[Attached file: "${resolvedName}" (${displayMime}, ${resolvedSize} bytes, path: "${promptPath}")]`;
            const body = `\`\`\`\n${text}\n\`\`\``;
            notes.push(truncated ? `${header}\n${body}\n[truncated at 32 KiB]` : `${header}\n${body}`);
            continue;
          }
        } catch {
          // Fall back to metadata manifest below.
        }
      }

      const streamUrl = `/local/attachments/stream?agentId=${encodeURIComponent(conversationAgentId)}&path=${encodeURIComponent(resolvedAbsPath)}`;
      notes.push(
        `[Attached media/file: name="${resolvedName}", mime="${resolvedMime}", sizeBytes=${resolvedSize}, workspacePath="${promptPath}", streamUrl="${streamUrl}"]`,
      );
    }

    return { notes, images };
  }

  private buildUserChatMessage(
    conversationAgentId: string,
    text: string,
    refs: RawAttachmentRef[],
  ): ChatMessage {
    if (refs.length === 0) {
      return { role: 'user', content: text };
    }
    const { notes, images } = this.resolveUserAttachments(conversationAgentId, refs);
    const noteText = notes.join('\n\n');
    const content = text && noteText ? `${text}\n\n${noteText}` : text || noteText;
    return images.length > 0 ? { role: 'user', content, images } : { role: 'user', content };
  }

  private async syncTurnAttachmentsToBox(
    conversationAgentId: string,
    tail: TolerantTranscriptEntry[],
  ): Promise<Array<{ name: string; hostPath: string; boxPath: string }>> {
    if (this.boxManager.isBoxDisabledForAgent(conversationAgentId)) return [];
    const client = this.boxManager.getClientForAgent(conversationAgentId);
    if (!client) return [];

    if (process.env.ROKBOT_HOST_MEMORY_MOUNTS === '1') {
      let hostDataMounted = this.boxHostDataAccessible.get(conversationAgentId);
      if (hostDataMounted === undefined) {
        try {
          const st = await client.statFile(path.join(this.db.agentsDir, conversationAgentId, 'attachments'));
          hostDataMounted = st.exists !== false;
        } catch {
          hostDataMounted = false;
        }
        this.boxHostDataAccessible.set(conversationAgentId, hostDataMounted);
      }
      if (hostDataMounted) return [];
    }

    const refs: RawAttachmentRef[] = [];
    for (let i = tail.length - 1; i >= 0; i--) {
      const e = tail[i]!;
      if (e.kind === 'user-attachment') {
        const att = e as { file_path?: string; path?: string; file_name?: string; fileName?: string; name?: string };
        const p = att.file_path ?? att.path ?? '';
        if (p) refs.push({ path: p, name: att.file_name ?? att.fileName ?? att.name });
      } else if (e.kind === 'message') {
        const m = e as { role?: string } & Record<string, unknown>;
        if (m.role === 'user') {
          refs.push(...this.extractInlineMessageAttachments(m));
        }
      }
    }
    if (refs.length === 0) return [];

    let map = this.boxAttachmentMap.get(conversationAgentId);
    if (!map) {
      map = new Map<string, string>();
      this.boxAttachmentMap.set(conversationAgentId, map);
    }

    const synced: Array<{ name: string; hostPath: string; boxPath: string }> = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const rawPath = ref.path.trim();
      if (!rawPath || seen.has(rawPath)) continue;
      seen.add(rawPath);
      try {
        const meta = this.attachments
          ? this.attachments.resolveAttachmentFile(conversationAgentId, rawPath)
          : { absPath: rawPath, size: fs.statSync(rawPath).size, name: ref.name || path.basename(rawPath) };
        if (meta.size > 20 * 1024 * 1024) continue;
        const displayName = ref.name || meta.name || path.basename(meta.absPath);
        const safeBase = path.basename(displayName).replace(/[^A-Za-z0-9._-]/g, '_') || 'attachment.bin';
        const boxPath = `/workspace/attachments/${safeBase}`;
        const buf = fs.readFileSync(meta.absPath);
        await client.writeFileChunk({
          path: boxPath,
          offset: 0,
          data: buf.toString('base64'),
          truncate: true,
          mkdirs: true,
          final: true,
        });
        map.set(meta.absPath, boxPath);
        synced.push({ name: displayName, hostPath: meta.absPath, boxPath });
      } catch {
        // non-fatal if boxd is offline or attachment missing
      }
    }
    return synced;
  }

  private buildChatHistory(
    conversationAgentId: string,
    speaker: AgentRecord,
    opts?: {
      role?: PromptRole;
      userId?: string;
      voiceCallMode?: boolean;
      syncedAttachments?: Array<{ name: string; hostPath: string; boxPath: string }>;
      injectedUserPrompt?: string;
    },
  ): ChatMessage[] {
    const tail = this.db.getTranscriptTail(conversationAgentId, undefined, 100).entries;
    const conversation = this.db.getAgentRecord(conversationAgentId) ?? speaker;
    const resolvedBox = this.boxManager.resolveBoxForAgent(conversationAgentId, opts?.userId ?? speaker.ownerUserId);
    const boxMode = resolvedBox.mode;
    const boxCfg = this.boxManager.getConfig();
    const boxAvailable = resolvedBox.kind !== 'none' && resolvedBox.kind !== 'unavailable' && Boolean(this.boxManager.getClientForAgent(conversationAgentId, opts?.userId ?? speaker.ownerUserId));
    const assembled = this.prompts.assemble({
      role: opts?.role ?? 'parent',
      speaker,
      conversation,
      userId: opts?.userId ?? speaker.ownerUserId,
      isGroup: conversation.isGroup,
      voiceCallMode: opts?.voiceCallMode,
      boxAvailable,
      boxMode,
      boxWorkspaceRoot: boxMode === 'host' ? boxCfg.hostWorkspaceDir : undefined,
      syncedAttachments: opts?.syncedAttachments,
    });

    const msgs: ChatMessage[] = [
      {
        role: 'system',
        content: assembled.prompt,
      },
    ];

    // Start from the latest compaction summary if any
    let startIdx = 0;
    for (let i = tail.length - 1; i >= 0; i--) {
      if (tail[i]!.kind === 'context-compaction') {
        const sum = (tail[i] as { summary?: string }).summary;
        if (sum) {
          msgs.push({ role: 'system', content: `Prior conversation summary:\n${sum}` });
        }
        startIdx = i + 1;
        break;
      }
    }

    const slice = tail.slice(startIdx);
    const toolResultById = new Map<string, { output: unknown; isError: boolean }>();
    for (const e of slice) {
      if (e.kind === 'tool-result') {
        const tr = e as { toolCallId?: string; output?: unknown; isError?: boolean };
        if (tr.toolCallId) {
          toolResultById.set(tr.toolCallId, { output: tr.output, isError: Boolean(tr.isError) });
        }
      }
    }

    const capToolContent = (raw: unknown): string => {
      const s = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '');
      if (Buffer.byteLength(s, 'utf8') <= 8192) return s;
      return `${s.slice(0, 8000)}\n...[truncated at 8 KB]`;
    };

    let pendingRefs: RawAttachmentRef[] = [];
    let pendingAttachmentText = '';
    let pendingBatchId: string | undefined;
    let pendingClientNonce: string | undefined;
    let pendingToolCalls: ToolCall[] = [];
    const emittedToolResultIds = new Set<string>();

    const flushPending = () => {
      if (pendingRefs.length === 0) return;
      msgs.push(this.buildUserChatMessage(conversationAgentId, pendingAttachmentText, pendingRefs));
      pendingRefs = [];
      pendingAttachmentText = '';
      pendingBatchId = undefined;
      pendingClientNonce = undefined;
    };

    const flushToolCalls = () => {
      if (pendingToolCalls.length === 0) return;
      const calls = pendingToolCalls;
      pendingToolCalls = [];
      msgs.push({ role: 'assistant', content: '', toolCalls: calls });
      for (const tc of calls) {
        const res = toolResultById.get(tc.id)!;
        emittedToolResultIds.add(tc.id);
        msgs.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          content: capToolContent(res.output),
          isError: res.isError,
        });
      }
    };

    for (let i = 0; i < slice.length; i++) {
      const e = slice[i]!;
      if ((e as { branched?: boolean }).branched) continue;

      if (e.kind === 'tool-call') {
        flushPending();
        const tc = e as { toolCallId?: string; name?: string; input?: Record<string, unknown> };
        if (tc.toolCallId && tc.name && toolResultById.has(tc.toolCallId)) {
          pendingToolCalls.push({
            id: tc.toolCallId,
            name: tc.name,
            arguments: tc.input && typeof tc.input === 'object' ? tc.input : {},
          });
        }
        continue;
      }

      if (e.kind === 'tool-result') {
        const tr = e as { toolCallId?: string; output?: unknown; isError?: boolean };
        if (tr.toolCallId && emittedToolResultIds.has(tr.toolCallId)) {
          continue;
        }
        // If tool-call was accumulated just before this, flush it now
        if (pendingToolCalls.some((c) => c.id === tr.toolCallId)) {
          flushToolCalls();
          continue;
        }
        continue;
      }

      flushToolCalls();

      if (e.kind === 'user-attachment') {
        const att = e as {
          file_path?: string;
          path?: string;
          file_name?: string;
          fileName?: string;
          name?: string;
          mimeType?: string;
          mime_type?: string;
          sizeBytes?: number;
          batchId?: string;
          clientNonce?: string;
          content?: string;
          caption?: string;
        };
        const attPath = att.file_path ?? att.path ?? '';
        if (!attPath) continue;

        const sameBatch =
          pendingRefs.length === 0 ||
          ((!pendingBatchId || !att.batchId || pendingBatchId === att.batchId) &&
            (!pendingClientNonce || !att.clientNonce || pendingClientNonce === att.clientNonce));
        if (!sameBatch) {
          flushPending();
        }
        if (!pendingBatchId && att.batchId) pendingBatchId = att.batchId;
        if (!pendingClientNonce && att.clientNonce) pendingClientNonce = att.clientNonce;
        const attText = (typeof att.content === 'string' && att.content.trim())
          ? att.content.trim()
          : (typeof att.caption === 'string' && att.caption.trim() ? att.caption.trim() : '');
        if (attText && !pendingAttachmentText) {
          pendingAttachmentText = attText;
        }
        pendingRefs.push({
          path: attPath,
          name: att.file_name ?? att.fileName ?? att.name,
          mimeType: att.mimeType ?? att.mime_type,
          sizeBytes: att.sizeBytes,
        });
        continue;
      }

      if (e.kind === 'message') {
        const m = e as {
          role: 'user' | 'assistant' | 'system';
          content: string;
          fromAgent?: { id?: string; name?: string };
          author?: { id?: string; name?: string };
          batchId?: string;
          clientNonce?: string;
        } & Record<string, unknown>;
        if (m.role === 'user' || m.fromAgent) {
          const sameBatch =
            pendingRefs.length > 0 &&
            (!pendingBatchId || !m.batchId || pendingBatchId === m.batchId) &&
            (!pendingClientNonce || !m.clientNonce || pendingClientNonce === m.clientNonce);
          let combinedRefs: RawAttachmentRef[] = [];
          let carriedAttachmentText = '';
          if (sameBatch) {
            combinedRefs = [...pendingRefs];
            carriedAttachmentText = pendingAttachmentText;
            pendingRefs = [];
            pendingAttachmentText = '';
            pendingBatchId = undefined;
            pendingClientNonce = undefined;
          } else {
            flushPending();
          }
          combinedRefs.push(...this.extractInlineMessageAttachments(m));
          const rawMsgText = m.content || carriedAttachmentText;
          const msgText = m.fromAgent
            ? `[Message from ${m.fromAgent.name ?? m.fromAgent.id ?? 'peer agent'}]: ${rawMsgText}`
            : rawMsgText;
          msgs.push(this.buildUserChatMessage(conversationAgentId, msgText, combinedRefs));
        } else if (m.role === 'assistant') {
          flushPending();
          const authorName = m.author?.name?.trim();
          const content = authorName && conversation.isGroup ? `[${authorName}]: ${m.content}` : m.content;
          msgs.push({ role: m.role, content });
        }
        continue;
      }

      if (e.kind === 'send-message') {
        flushPending();
        const sm = e as {
          author?: { id?: string; name?: string };
          message?: {
            type?: string;
            content?: string;
            text?: string;
            widget?: Record<string, unknown>;
            form?: Record<string, unknown>;
          };
          respondedValue?: unknown;
          formResolution?: Record<string, unknown> | null;
          widgetDismissed?: boolean;
        };
        if (sm.message?.type === 'widget' || sm.message?.type === 'user-form') {
          const card = sm.message.type === 'widget' ? sm.message.widget : sm.message.form;
          const cardPrompt =
            typeof card?.prompt === 'string' && card.prompt
              ? card.prompt
              : typeof card?.title === 'string' && card.title
                ? card.title
                : 'Interactive selection';
          msgs.push({ role: 'assistant', content: `[Choice prompt] ${cardPrompt}` });
          if (!sm.widgetDismissed && sm.respondedValue !== null && sm.respondedValue !== undefined) {
            const valStr = typeof sm.respondedValue === 'string' ? sm.respondedValue : JSON.stringify(sm.respondedValue);
            msgs.push({ role: 'user', content: `[Selection] ${valStr}` });
          } else if (sm.formResolution && sm.formResolution.status === 'submitted') {
            const vals = sm.formResolution.values ?? sm.formResolution;
            msgs.push({ role: 'user', content: `[Selection] ${JSON.stringify(vals)}` });
          } else if (sm.widgetDismissed || sm.formResolution?.status === 'dismissed') {
            msgs.push({ role: 'user', content: '[User dismissed selection card]' });
          }
          continue;
        }
        const txt = sm.message?.content ?? sm.message?.text;
        if (txt) {
          const authorName = sm.author?.name?.trim();
          const formatted = authorName && conversation.isGroup ? `[${authorName}]: ${txt}` : txt;
          msgs.push({ role: 'assistant', content: formatted });
        }
        continue;
      }

      if (e.kind === 'voice-call') {
        flushPending();
        const vc = e as {
          summary?: string;
          turns?: Array<{ speaker?: string; text?: string }>;
          durationMs?: number;
        };
        const turnLines = Array.isArray(vc.turns)
          ? vc.turns
              .filter((t) => typeof t?.text === 'string' && t.text.trim())
              .slice(-12)
              .map((t) => `${t.speaker === 'user' ? 'User' : speaker.name}: ${t.text!.trim()}`)
          : [];
        const summaryLine = vc.summary || `Voice call (${Math.round((vc.durationMs ?? 0) / 1000)}s)`;
        const content =
          turnLines.length > 0
            ? `[Voice call receipt: ${summaryLine}]\n${turnLines.join('\n')}`
            : `[Voice call receipt: ${summaryLine}]`;
        msgs.push({ role: 'assistant', content });
        continue;
      }

      flushPending();
    }

    flushToolCalls();
    flushPending();
    if (opts?.injectedUserPrompt && opts.injectedUserPrompt.trim()) {
      msgs.push({ role: 'user', content: opts.injectedUserPrompt });
    }
    return msgs;
  }

  private async runBotLoop(
    conversation: AgentRecord,
    speaker: AgentRecord,
    userId: string,
    requestId: string,
    signal: AbortSignal,
    isGroup: boolean,
    regeneratedFromEntryId?: string,
    turnOpts?: { hiddenPrompt?: string; role?: PromptRole },
  ): Promise<Usage> {
    const convId = conversation.id;
    const rawTail = this.db.getTranscriptTail(convId, undefined, 20).entries;
    const syncedAttachments = await this.syncTurnAttachmentsToBox(convId, rawTail);
    const messages = this.buildChatHistory(convId, speaker, {
      userId,
      role: turnOpts?.role,
      syncedAttachments,
      injectedUserPrompt: turnOpts?.hiddenPrompt,
    });
    const author = isGroup ? { id: speaker.id, name: speaker.name, kind: 'agent' as const } : undefined;
    const agg: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
    const scenario = turnOpts?.role === 'automation' ? ('automation' as const) : undefined;
    // Snapshot the turn's effective route at turn start so mid-turn bot model switches apply on next_turn only.
    const routeSnapshot = this.router.snapshotRoute(speaker.id, scenario);

    const streamingRepliesEnabled = this.db.getHostSettings(conversation.ownerUserId).streamingReplies === true;
    const maxSteps = 16;
    for (let step = 0; step < maxSteps; step++) {
      if (signal.aborted) break;

      const stepStartMs = Date.now();
      let stepFirstTokenMs: number | null = null;
      let textAccum = '';
      let textEntryId: string | null = null;
      let textSeq: number | null = null;
      let textTs: number | null = null;
      let markedComposing = false;

      let reasoningAccum = '';
      let reasoningEntryId: string | null = null;
      let reasoningSeq: number | null = null;
      let reasoningTs: number | null = null;

      const thinkingBlocks: ThinkingBlock[] = [];
      const toolCalls: ToolCall[] = [];
      let lastCandidateInfo = { providerId: 'prov-demo', profileId: 'prof-demo', model: 'rokbot-demo-1', contextWindowTokens: 128_000 };
      const pruned = pruneToolMessagesForWindow(messages, {
        maxContextTokens: this.router.resolveCandidates(speaker.id, scenario, routeSnapshot)[0]?.contextWindowTokens ?? 128_000,
      });

      let sawUsage = false;
      for await (const { event, candidate } of this.router.streamWithFallback(
        speaker.id,
        {
          messages: pruned.messages,
          tools: this.tools.getToolsForAgent(speaker.id),
          signal,
          metadata: { agentId: convId, botId: speaker.id, botName: speaker.name, isGroup },
        },
        scenario,
        routeSnapshot,
      )) {
        lastCandidateInfo = candidate;

        if (event.type === 'reasoning-signature') {
          thinkingBlocks.push({
            thinking: event.thinking ?? reasoningAccum,
            signature: event.signature,
          });
          continue;
        }

        if (event.type === 'reasoning') {
          if (stepFirstTokenMs === null) stepFirstTokenMs = Date.now();
          if (!reasoningEntryId) {
            reasoningEntryId = `rsn-${uuid().slice(0, 12)}`;
            reasoningTs = Date.now();
            reasoningAccum = event.delta;
            const created = this.db.appendTranscriptEntry(convId, {
              kind: 'reasoning',
              id: reasoningEntryId,
              content: reasoningAccum,
              isStreaming: true,
              requestId,
              ...(author ? { author } : {}),
              timestampMs: reasoningTs,
            });
            reasoningSeq = created.seq ?? null;
            this.bus.publish(
              'transcript',
              { type: 'appended', agentId: convId, entry: created },
              { ownerUserId: conversation.ownerUserId, agentId: convId },
            );
          } else {
            reasoningAccum += event.delta;
            const updated = this.db.updateTranscriptEntry(convId, {
              kind: 'reasoning',
              id: reasoningEntryId,
              seq: reasoningSeq ?? undefined,
              content: reasoningAccum,
              isStreaming: true,
              requestId,
              ...(author ? { author } : {}),
              timestampMs: reasoningTs ?? Date.now(),
            });
            this.bus.publish(
              'transcript',
              { type: 'updated', agentId: convId, entry: updated },
              { ownerUserId: conversation.ownerUserId, agentId: convId },
            );
          }
          this.bus.publish(
            'reasoning',
            { agentId: convId, entryId: reasoningEntryId, delta: event.delta },
            { ownerUserId: conversation.ownerUserId, agentId: convId },
          );
        } else if (event.type === 'text') {
          if (reasoningEntryId && reasoningAccum) {
            // Finalize reasoning before text starts
            const doneRsn = this.db.updateTranscriptEntry(convId, {
              kind: 'reasoning',
              id: reasoningEntryId,
              seq: reasoningSeq ?? undefined,
              content: reasoningAccum,
              isStreaming: false,
              durationMs: Math.max(1, Date.now() - (reasoningTs ?? Date.now())),
              requestId,
              ...(author ? { author } : {}),
              timestampMs: reasoningTs ?? Date.now(),
            });
            this.bus.publish(
              'transcript',
              { type: 'updated', agentId: convId, entry: doneRsn },
              { ownerUserId: conversation.ownerUserId, agentId: convId },
            );
            reasoningEntryId = null;
          }

          if (!streamingRepliesEnabled) {
            if (stepFirstTokenMs === null) stepFirstTokenMs = Date.now();
            if (textTs === null) textTs = Date.now();
            textAccum += event.delta;
            if (!markedComposing) {
              markedComposing = true;
              this.db.updateAgentFields(convId, { isComposingMessage: true });
              const rec = this.db.getAgentRecord(convId);
              if (rec) {
                this.bus.publish(
                  'agent-upserted',
                  { agent: this.db.toAgentSummary(rec) },
                  { ownerUserId: conversation.ownerUserId, agentId: convId },
                );
              }
            }
          } else if (!textEntryId) {
            if (stepFirstTokenMs === null) stepFirstTokenMs = Date.now();
            textEntryId = `reply-${uuid().slice(0, 12)}`;
            textTs = Date.now();
            textAccum = event.delta;
            const created = this.db.appendTranscriptEntry(convId, {
              kind: 'send-message',
              id: textEntryId,
              streaming: true,
              requestId,
              ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
              ...(author ? { author } : {}),
              message: { type: 'text', content: textAccum },
              timestampMs: textTs,
            });
            textSeq = created.seq ?? null;
            this.db.updateAgentFields(convId, { isComposingMessage: true });
            this.bus.publish(
              'transcript',
              { type: 'appended', agentId: convId, entry: created },
              { ownerUserId: conversation.ownerUserId, agentId: convId },
            );
          } else {
            if (stepFirstTokenMs === null) stepFirstTokenMs = Date.now();
            textAccum += event.delta;
            const updated = this.db.updateTranscriptEntry(convId, {
              kind: 'send-message',
              id: textEntryId,
              seq: textSeq ?? undefined,
              streaming: true,
              requestId,
              ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
              ...(author ? { author } : {}),
              message: { type: 'text', content: textAccum },
              timestampMs: textTs ?? Date.now(),
            });
            this.bus.publish(
              'transcript',
              { type: 'updated', agentId: convId, entry: updated },
              { ownerUserId: conversation.ownerUserId, agentId: convId },
            );
          }
        } else if (event.type === 'tool-call') {
          toolCalls.push(event.call);
        } else if (event.type === 'usage') {
          sawUsage = true;
          agg.input += event.usage.input;
          agg.output += event.usage.output;
          agg.cacheRead = (agg.cacheRead ?? 0) + (event.usage.cacheRead ?? 0);
          agg.cacheWrite = (agg.cacheWrite ?? 0) + (event.usage.cacheWrite ?? 0);
          agg.reasoning = (agg.reasoning ?? 0) + (event.usage.reasoning ?? 0);

          this.db.recordUsage({
            userId,
            agentId: convId,
            providerId: candidate.providerId,
            profileId: candidate.profileId,
            model: candidate.model,
            input: event.usage.input,
            output: event.usage.output,
            cacheRead: event.usage.cacheRead,
            cacheWrite: event.usage.cacheWrite,
            reasoning: event.usage.reasoning,
            latencyMs: Math.max(1, Date.now() - stepStartMs),
            ttftMs: stepFirstTokenMs !== null ? Math.max(0, stepFirstTokenMs - stepStartMs) : undefined,
            generationMs: stepFirstTokenMs !== null ? Math.max(1, Date.now() - stepFirstTokenMs) : undefined,
          });
        }
      }

      if (!sawUsage && (textAccum.length > 0 || reasoningAccum.length > 0 || toolCalls.length > 0)) {
        const estInput = Math.max(
          16,
          Math.ceil(
            messages.reduce((s, m) => {
              const imgTokens = m.role === 'user' && m.images ? m.images.length * ESTIMATED_IMAGE_TOKENS : 0;
              return s + m.content.length / 4 + imgTokens;
            }, 0),
          ),
        );
        const estOutput = Math.max(8, Math.ceil((textAccum.length + reasoningAccum.length) / 4));
        agg.input += estInput;
        agg.output += estOutput;
        this.db.recordUsage({
          userId,
          agentId: convId,
          providerId: lastCandidateInfo.providerId,
          profileId: lastCandidateInfo.profileId,
          model: lastCandidateInfo.model,
          input: estInput,
          output: estOutput,
          latencyMs: Math.max(1, Date.now() - stepStartMs),
          ttftMs: stepFirstTokenMs !== null ? Math.max(0, stepFirstTokenMs - stepStartMs) : undefined,
          generationMs: stepFirstTokenMs !== null ? Math.max(1, Date.now() - stepFirstTokenMs) : undefined,
        });
      }

      // Close open reasoning stream if still open
      if (reasoningEntryId) {
        const doneRsn = this.db.updateTranscriptEntry(convId, {
          kind: 'reasoning',
          id: reasoningEntryId,
          seq: reasoningSeq ?? undefined,
          content: reasoningAccum,
          isStreaming: false,
          durationMs: Math.max(1, Date.now() - (reasoningTs ?? Date.now())),
          requestId,
          ...(author ? { author } : {}),
          timestampMs: reasoningTs ?? Date.now(),
        });
        this.bus.publish(
          'transcript',
          { type: 'updated', agentId: convId, entry: doneRsn },
          { ownerUserId: conversation.ownerUserId, agentId: convId },
        );
      }

      // Finalize open text entry (or emit buffered non-streaming reply as a single message)
      if (textEntryId) {
        const doneMsg = this.db.updateTranscriptEntry(convId, {
          kind: 'send-message',
          id: textEntryId,
          seq: textSeq ?? undefined,
          streaming: false,
          requestId,
          ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
          ...(author ? { author } : {}),
          message: { type: 'text', content: textAccum },
          timestampMs: textTs ?? Date.now(),
        });
        this.bus.publish(
          'transcript',
          { type: 'updated', agentId: convId, entry: doneMsg },
          { ownerUserId: conversation.ownerUserId, agentId: convId },
        );
      } else if (textAccum.trim().length > 0) {
        textEntryId = `reply-${uuid().slice(0, 12)}`;
        const doneMsg = this.db.appendTranscriptEntry(convId, {
          kind: 'send-message',
          id: textEntryId,
          streaming: false,
          requestId,
          ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
          ...(author ? { author } : {}),
          message: { type: 'text', content: textAccum },
          timestampMs: textTs ?? Date.now(),
        });
        this.bus.publish(
          'transcript',
          { type: 'appended', agentId: convId, entry: doneMsg },
          { ownerUserId: conversation.ownerUserId, agentId: convId },
        );
      }

      if (toolCalls.length === 0 || signal.aborted) {
        break;
      }

      messages.push({
        role: 'assistant',
        content: textAccum,
        toolCalls,
        ...(reasoningAccum ? { reasoning: reasoningAccum } : {}),
        ...(thinkingBlocks.length > 0 ? { thinkingBlocks } : {}),
      });

      let pauseForCard = false;

      for (const tc of toolCalls) {
        if (tc.name === 'emit_user_form' || tc.name === 'emit_widget') {
          const isWidget = tc.name === 'emit_widget';
          const options = normalizeCardOptions(tc.arguments.options);
          const steps = normalizeCardSteps(tc.arguments.steps);
          const cardEntry = this.db.appendTranscriptEntry(convId, {
            kind: 'send-message',
            id: `card-${uuid().slice(0, 12)}`,
            streaming: false,
            requestId,
            ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
            ...(author ? { author } : {}),
            message: isWidget
              ? {
                  type: 'widget',
                  widget: {
                    requestId: tc.id,
                    prompt: String(tc.arguments.prompt ?? 'Select an option'),
                    ...(typeof tc.arguments.helpText === 'string' && tc.arguments.helpText ? { helpText: tc.arguments.helpText } : {}),
                    ...(typeof tc.arguments.description === 'string' && tc.arguments.description ? { description: tc.arguments.description } : {}),
                    ...(typeof tc.arguments.multiSelect === 'boolean' ? { multiSelect: tc.arguments.multiSelect } : {}),
                    ...(typeof tc.arguments.allowCustom === 'boolean' ? { allowCustom: tc.arguments.allowCustom } : {}),
                    options,
                    ...(steps ? { steps } : {}),
                  },
                }
              : {
                  type: 'user-form',
                  title: String(tc.arguments.title ?? 'Form'),
                  form: {
                    requestId: tc.id,
                    title: String(tc.arguments.title ?? 'Form'),
                    description: String(tc.arguments.description ?? ''),
                    prompt: String(tc.arguments.prompt ?? 'Complete this form'),
                    ...(typeof tc.arguments.helpText === 'string' && tc.arguments.helpText ? { helpText: tc.arguments.helpText } : {}),
                    ...(typeof tc.arguments.multiSelect === 'boolean' ? { multiSelect: tc.arguments.multiSelect } : {}),
                    ...(typeof tc.arguments.allowCustom === 'boolean' ? { allowCustom: tc.arguments.allowCustom } : {}),
                    fields: Array.isArray(tc.arguments.fields) ? tc.arguments.fields : [],
                    ...(options.length > 0 ? { options } : {}),
                    ...(steps ? { steps } : {}),
                  },
                },
            formResolution: null,
            respondedValue: null,
            widgetDismissed: false,
            timestampMs: Date.now(),
          });
          this.db.updateAgentFields(convId, {
            awaitingUserResponse: { kind: isWidget ? 'widget' : 'user-form', entryId: cardEntry.id },
          });
          this.bus.publish(
            'transcript',
            { type: 'appended', agentId: convId, entry: cardEntry },
            { ownerUserId: conversation.ownerUserId, agentId: convId },
          );
          pauseForCard = true;
          continue;
        }

        let review = this.tools.checkAutoReview(speaker.id, userId, tc.name, tc.arguments, requestId);
        if (
          !review.required &&
          !review.blocked &&
          (tc.name === 'box_exec' || tc.name === 'await_shell' || tc.name === 'box_write_file' || tc.name === 'box_gui_action')
        ) {
          const llmReview = await classifyAutoReviewAction({
            db: this.db,
            connectors: this.connectors,
            router: this.router,
            agentId: speaker.id,
            userId,
            toolName: tc.name,
            args: tc.arguments,
          });
          if (llmReview.decision === 'block') {
            review = { required: false, blocked: true, approvalType: 'auto-review-approval', actionSignature: '', reason: llmReview.reason };
          } else if (llmReview.source === 'heuristic' || llmReview.source === 'llm') {
            review = {
              required: llmReview.decision === 'ask',
              blocked: false,
              approvalType: 'auto-review-approval',
              actionSignature: buildActionSignature(tc.name, tc.arguments),
              reason: llmReview.reason,
            };
          }
        }

        if (review.blocked) {
          const tcEntry = this.db.appendTranscriptEntry(convId, {
            kind: 'tool-call',
            id: `tc-${uuid().slice(0, 12)}`,
            toolCallId: tc.id,
            name: tc.name,
            input: tc.arguments,
            status: 'error',
            requestId,
            timestampMs: Date.now(),
          });
          const trEntry = this.db.appendTranscriptEntry(convId, {
            kind: 'tool-result',
            id: `tr-${uuid().slice(0, 12)}`,
            toolCallId: tc.id,
            output: { error: review.reason ?? 'Blocked' },
            isError: true,
            requestId,
            timestampMs: Date.now(),
          });
          this.bus.publish('transcript', { type: 'appended', agentId: convId, entry: tcEntry }, { ownerUserId: conversation.ownerUserId, agentId: convId });
          this.bus.publish('transcript', { type: 'appended', agentId: convId, entry: trEntry }, { ownerUserId: conversation.ownerUserId, agentId: convId });
          messages.push({ role: 'tool', toolCallId: tc.id, name: tc.name, content: review.reason ?? 'Blocked', isError: true });
          continue;
        }

        if (review.required) {
          const now = Date.now();
          const expiresAtMs = now + APPROVAL_CARD_TTL_MS;
          const cardId = `apr-${uuid().slice(0, 12)}`;
          const approvalType = review.approvalType;
          const containerKey =
            approvalType === 'local-tool-permission' || approvalType === 'connector-grant' ? 'ask' : 'approval';
          const cardEntry = this.db.appendTranscriptEntry(convId, {
            kind: 'send-message',
            id: cardId,
            streaming: false,
            requestId,
            ...(regeneratedFromEntryId ? { regeneratedFromEntryId } : {}),
            ...(author ? { author } : {}),
            message: {
              type: approvalType,
              title: String(tc.arguments.title ?? `Approve ${tc.name}`),
              [containerKey]: {
                requestId: tc.id,
                toolName: String(tc.arguments.toolName ?? tc.name),
                title: String(tc.arguments.title ?? `Approve ${tc.name}`),
                subtitle: String(tc.arguments.subtitle ?? 'Requires approval'),
                command: String(tc.arguments.command ?? JSON.stringify(tc.arguments)),
                reason: review.reason ?? String(tc.arguments.reason ?? ''),
                status: 'pending',
                expiresAtMs,
              },
            },
            timestampMs: now,
          });
          this.db.db
            .prepare(
              `INSERT INTO approvals (id, agent_id, entry_id, approval_type, tool_name, action_signature, tool_args_json, status, expires_at_ms, created_at_ms)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
            )
            .run(
              uuid(),
              convId,
              cardId,
              approvalType,
              tc.name,
              review.actionSignature,
              JSON.stringify({
                toolCallId: tc.id,
                toolName: tc.name,
                arguments: tc.arguments,
                requestId,
                userId,
                speakerId: speaker.id,
              }),
              expiresAtMs,
              now,
            );
          this.db.updateAgentFields(convId, {
            awaitingUserResponse: { kind: 'approval', entryId: cardId },
          });
          this.bus.publish(
            'transcript',
            { type: 'appended', agentId: convId, entry: cardEntry },
            { ownerUserId: conversation.ownerUserId, agentId: convId },
          );
          this.emitWebhookEvent(convId, 'approval.requested', {
            agentId: convId,
            entryId: cardId,
            requestId,
            approvalType,
            toolName: tc.name,
            reason: review.reason ?? String(tc.arguments.reason ?? ''),
            expiresAtMs,
            timestampMs: now,
          });
          const aprAct = this.db.createActivityItem({
            userId: conversation.ownerUserId,
            agentId: convId,
            kind: 'approval-needed',
            title: String(tc.arguments.title ?? `Approval needed: ${tc.name}`),
            body: review.reason ?? String(tc.arguments.reason ?? tc.name),
            payload: { entryId: cardId, requestId, approvalType, toolName: tc.name },
          });
          this.bus.publish(
            'activity-inbox',
            { action: 'created', itemId: aprAct.id, agentId: convId },
            { ownerUserId: conversation.ownerUserId, agentId: convId },
          );
          const aprNotifId = uuid();
          const aprCreatedAt = new Date(now).toISOString();
          const aprTitle = String(tc.arguments.title ?? `${conversation.name}: Approval needed`);
          const aprBody = review.reason ?? String(tc.arguments.reason ?? tc.name);
          const aprDeepLink = `rokbot-local://agent/${convId}`;
          const hostNotifSettingsAppr = this.db.getHostSettings(conversation.ownerUserId) as {
            notifications?: { isEnabled?: boolean };
          };
          if (hostNotifSettingsAppr?.notifications?.isEnabled !== false && conversation.notifyOnUpdatesEnabled) {
            this.db.db
              .prepare(
                `INSERT INTO notifications (id, user_id, agent_id, type, title, body, deep_link, created_at_iso, created_at_ms)
                 VALUES (?, ?, ?, 'attention', ?, ?, ?, ?, ?)`,
              )
              .run(
                aprNotifId,
                conversation.ownerUserId,
                convId,
                aprTitle,
                aprBody,
                aprDeepLink,
                aprCreatedAt,
                now,
              );
            this.bus.publishNotification(conversation.ownerUserId, {
              id: aprNotifId,
              type: 'attention',
              agentId: convId,
              title: aprTitle,
              body: aprBody,
              createdAt: aprCreatedAt,
              deepLink: aprDeepLink,
            });
            void this.push
              ?.dispatchToUserDevices(conversation.ownerUserId, {
                title: aprTitle,
                body: aprBody,
                agentId: convId,
                deepLink: aprDeepLink,
                notificationId: aprNotifId,
                type: 'attention',
                priority: 'high',
              })
              .catch(() => {});
          }
          pauseForCard = true;
          continue;
        }

        // Execute tool cleanly
        const tcEntry = this.db.appendTranscriptEntry(convId, {
          kind: 'tool-call',
          id: `tc-${uuid().slice(0, 12)}`,
          toolCallId: tc.id,
          name: tc.name,
          input: tc.arguments,
          status: 'running',
          requestId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: convId, entry: tcEntry }, { ownerUserId: conversation.ownerUserId, agentId: convId });

        const execRes = await this.tools.execute(speaker.id, userId, tc.name, tc.arguments, {
          conversationAgentId: convId,
          requestId,
          author,
        });

        const tcDone = this.db.updateTranscriptEntry(convId, {
          ...tcEntry,
          status: execRes.isError ? 'error' : 'done',
        });
        this.bus.publish('transcript', { type: 'updated', agentId: convId, entry: tcDone }, { ownerUserId: conversation.ownerUserId, agentId: convId });

        const trEntry = this.db.appendTranscriptEntry(convId, {
          kind: 'tool-result',
          id: `tr-${uuid().slice(0, 12)}`,
          toolCallId: tc.id,
          output: execRes.output as Record<string, unknown>,
          isError: Boolean(execRes.isError),
          requestId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: convId, entry: trEntry }, { ownerUserId: conversation.ownerUserId, agentId: convId });

        await this.publishToolArtifacts(convId, conversation.ownerUserId, requestId, execRes, author);

        const rawToolOut = typeof execRes.output === 'string' ? execRes.output : JSON.stringify(execRes.output);
        const cappedLiveToolOut =
          Buffer.byteLength(rawToolOut, 'utf8') > 32_768
            ? `${rawToolOut.slice(0, 24_000)}\n...[truncated at 32 KB]...\n${rawToolOut.slice(-4_000)}`
            : rawToolOut;
        messages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          content: cappedLiveToolOut,
          isError: execRes.isError,
        });
      }

      if (pauseForCard) break;
      void lastCandidateInfo;
    }

    return agg;
  }

  private async publishToolArtifacts(
    agentId: string,
    ownerUserId: string,
    requestId: string,
    execRes: ToolExecutionResult,
    author?: { id: string; name: string; kind: 'agent' },
  ): Promise<void> {
    if (execRes.imageAttachment) {
      const imgEntry = this.db.appendTranscriptEntry(agentId, {
        kind: 'send-message',
        id: `img-${uuid().slice(0, 12)}`,
        streaming: false,
        requestId,
        ...(author ? { author } : {}),
        message: {
          type: 'image',
          content: execRes.imageAttachment.caption ?? '',
          attachments: [
            {
              kind: 'image',
              path: execRes.imageAttachment.path,
              fileName: execRes.imageAttachment.fileName,
              mimeType: execRes.imageAttachment.mimeType,
              width: execRes.imageAttachment.width,
              height: execRes.imageAttachment.height,
              sizeBytes: execRes.imageAttachment.sizeBytes,
            },
          ],
        },
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId, entry: imgEntry }, { ownerUserId, agentId });
    }

    if (execRes.fileAttachment) {
      const fileEntry = this.db.appendTranscriptEntry(agentId, {
        kind: 'send-message',
        id: `file-${uuid().slice(0, 12)}`,
        streaming: false,
        requestId,
        ...(author ? { author } : {}),
        message: {
          type: 'file',
          content: execRes.fileAttachment.caption ?? '',
          attachments: [
            {
              kind: 'file',
              path: execRes.fileAttachment.path,
              fileName: execRes.fileAttachment.fileName,
              mimeType: execRes.fileAttachment.mimeType,
              sizeBytes: execRes.fileAttachment.sizeBytes,
            },
          ],
        },
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId, entry: fileEntry }, { ownerUserId, agentId });
    }

    if (execRes.handoffCard) {
      const handoffEntry = this.db.appendTranscriptEntry(agentId, {
        kind: 'handoff',
        id: `hoff-${uuid().slice(0, 12)}`,
        boxId: execRes.handoffCard.boxId,
        target: 'user',
        vncUrl: execRes.handoffCard.vncUrl,
        reason: execRes.handoffCard.reason,
        status: 'active',
        resolved: false,
        requestId,
        ...(author ? { author } : {}),
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId, entry: handoffEntry }, { ownerUserId, agentId });
      const boxStatus = await this.boxManager.getStatus(agentId);
      this.bus.publish('forever-box', boxStatus, { ownerUserId, agentId });
    }

    if (execRes.renderedCard) {
      const cardEntry = this.db.appendTranscriptEntry(agentId, {
        kind: 'render-card',
        id: `card-${uuid().slice(0, 12)}`,
        cardType: execRes.renderedCard.cardType,
        ...(execRes.renderedCard.title ? { title: execRes.renderedCard.title } : {}),
        ...(execRes.renderedCard.subtitle ? { subtitle: execRes.renderedCard.subtitle } : {}),
        ...(execRes.renderedCard.summary ? { summary: execRes.renderedCard.summary } : {}),
        data: execRes.renderedCard.data,
        requestId,
        ...(author ? { author } : {}),
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId, entry: cardEntry }, { ownerUserId, agentId });
    }
  }

  /* --------------------------- Card Resolutions -------------------------- */

  async resolveApproval(params: {
    agentId: string;
    entryId: string;
    decision: 'allow' | 'allow-once' | 'deny' | 'always';
  }): Promise<void> {
    const entry = this.db.getTranscriptEntry(params.agentId, params.entryId);
    if (!entry || entry.kind !== 'send-message') {
      throw new HttpError(404, `approval entry not found: ${params.entryId}`);
    }
    const msg = ((entry as { message?: Record<string, unknown> }).message ?? {}) as Record<string, unknown>;
    const msgType = String(msg.type ?? 'auto-review-approval');
    const containerKey =
      msgType === 'local-tool-permission' || msgType === 'connector-grant'
        ? 'ask'
        : msgType === 'x-money-challenge'
          ? 'challenge'
          : msgType === 'credential-request'
            ? 'credentialRequest'
            : 'approval';
    const box = ((msg[containerKey] as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>;
    const expiresAtMs = typeof box.expiresAtMs === 'number' ? box.expiresAtMs : undefined;
    const now = Date.now();

    const expired = expiresAtMs !== undefined && now >= expiresAtMs;
    const status = expired
      ? 'expired'
      : params.decision === 'deny'
        ? 'denied'
        : params.decision === 'always'
          ? 'always-allowed'
          : 'approved';

    const updatedMsg = {
      ...msg,
      [containerKey]: {
        ...box,
        status,
        decisionAtMs: now,
      },
    };
    const updated = this.db.updateTranscriptEntry(params.agentId, {
      ...entry,
      message: updatedMsg,
    });

    const aprRow = this.db.db
      .prepare('SELECT action_signature, tool_name, tool_args_json FROM approvals WHERE agent_id = ? AND entry_id = ?')
      .get(params.agentId, params.entryId) as
      | { action_signature?: string; tool_name?: string; tool_args_json?: string }
      | undefined;

    if (status === 'always-allowed') {
      const sig = aprRow?.action_signature ?? `${String(box.toolName ?? 'box_exec')}:${String(box.command ?? '')}`;
      this.tools.recordAlwaysAllow(params.agentId, params.entryId, msgType, sig);
    } else {
      this.db.db
        .prepare('UPDATE approvals SET status = ?, decision = ?, resolved_at_ms = ? WHERE agent_id = ? AND entry_id = ?')
        .run(status, params.decision, now, params.agentId, params.entryId);
    }

    const prevAgent = this.db.getAgentRecord(params.agentId);
    const agent = this.db.updateAgentFields(params.agentId, { awaitingUserResponse: null });
    this.bus.publish(
      'transcript',
      { type: 'updated', agentId: params.agentId, entry: updated },
      { ownerUserId: agent?.ownerUserId, agentId: params.agentId },
    );

    const stored = aprRow?.tool_args_json
      ? (JSON.parse(aprRow.tool_args_json) as {
          toolCallId?: string;
          toolName?: string;
          arguments?: Record<string, unknown>;
          requestId?: string;
          userId?: string;
          speakerId?: string;
        })
      : null;
    const realToolName = stored?.toolName ?? aprRow?.tool_name ?? (typeof box.toolName === 'string' ? box.toolName : undefined);
    const tcId = stored?.toolCallId ?? `tc-${uuid().slice(0, 8)}`;
    const tcArgs = stored?.arguments ?? {};
    const reqId = stored?.requestId ?? `req-${uuid().slice(0, 12)}`;
    const userId = stored?.userId ?? agent?.ownerUserId ?? prevAgent?.ownerUserId ?? '';
    const speakerId = stored?.speakerId ?? params.agentId;

    let shouldResumeTurn = false;

    if (!expired && (params.decision === 'allow' || params.decision === 'allow-once' || params.decision === 'always') && agent) {
      if (realToolName && realToolName !== 'request_approval') {
        const tcEntry = this.db.appendTranscriptEntry(params.agentId, {
          kind: 'tool-call',
          id: `tc-${uuid().slice(0, 12)}`,
          toolCallId: tcId,
          name: realToolName,
          input: tcArgs,
          status: 'running',
          requestId: reqId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: tcEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });

        const execRes = await this.tools.execute(speakerId, userId, realToolName, tcArgs, {
          conversationAgentId: params.agentId,
          requestId: reqId,
        });

        const tcDone = this.db.updateTranscriptEntry(params.agentId, {
          ...tcEntry,
          status: execRes.isError ? 'error' : 'done',
        });
        this.bus.publish('transcript', { type: 'updated', agentId: params.agentId, entry: tcDone }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });

        const trEntry = this.db.appendTranscriptEntry(params.agentId, {
          kind: 'tool-result',
          id: `tr-${uuid().slice(0, 12)}`,
          toolCallId: tcId,
          output: execRes.output as Record<string, unknown>,
          isError: Boolean(execRes.isError),
          requestId: reqId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: trEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });

        await this.publishToolArtifacts(params.agentId, agent.ownerUserId, reqId, execRes);
      } else {
        const actionName = String(box.toolName ?? 'box_exec');
        const tcEntry = this.db.appendTranscriptEntry(params.agentId, {
          kind: 'tool-call',
          id: `tc-${uuid().slice(0, 12)}`,
          toolCallId: tcId,
          name: actionName,
          input: { command: box.command },
          status: 'done',
          requestId: reqId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: tcEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });
        const trEntry = this.db.appendTranscriptEntry(params.agentId, {
          kind: 'tool-result',
          id: `tr-${uuid().slice(0, 12)}`,
          toolCallId: tcId,
          output: { approved: true, decision: params.decision, command: box.command ?? null },
          isError: false,
          requestId: reqId,
          timestampMs: Date.now(),
        });
        this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: trEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });
      }
      shouldResumeTurn = true;
    } else if (!expired && params.decision === 'deny' && agent) {
      const deniedToolName = realToolName || String(box.toolName ?? 'tool');
      const tcEntry = this.db.appendTranscriptEntry(params.agentId, {
        kind: 'tool-call',
        id: `tc-${uuid().slice(0, 12)}`,
        toolCallId: tcId,
        name: deniedToolName,
        input: tcArgs,
        status: 'error',
        requestId: reqId,
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: tcEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });
      const trEntry = this.db.appendTranscriptEntry(params.agentId, {
        kind: 'tool-result',
        id: `tr-${uuid().slice(0, 12)}`,
        toolCallId: tcId,
        output: { error: 'User denied approval', denied: true, decision: 'deny' },
        isError: true,
        requestId: reqId,
        timestampMs: Date.now(),
      });
      this.bus.publish('transcript', { type: 'appended', agentId: params.agentId, entry: trEntry }, { ownerUserId: agent.ownerUserId, agentId: params.agentId });
      shouldResumeTurn = true;
    }

    if (agent) {
      const latestAgent = this.db.getAgentRecord(params.agentId) ?? agent;
      this.bus.publish(
        'agent-upserted',
        { activeAgentId: params.agentId, agent: this.db.toAgentSummary(latestAgent, false) },
        { ownerUserId: latestAgent.ownerUserId, agentId: params.agentId },
      );
      if (shouldResumeTurn && !this.activeAborts.has(params.agentId) && !this.queues.has(params.agentId)) {
        this.runFollowUpTurn(params.agentId, userId, '');
      }
    }
  }

  submitUserForm(agentId: string, entryId: string, values: Record<string, unknown>): void {
    const entry = this.db.getTranscriptEntry(agentId, entryId);
    if (!entry || entry.kind !== 'send-message') throw new HttpError(404, `form entry not found: ${entryId}`);
    const prevResolution = (entry as { formResolution?: { status?: string } | null }).formResolution;
    const wasDismissed =
      prevResolution?.status === 'dismissed' || Boolean((entry as { widgetDismissed?: boolean }).widgetDismissed);
    const prevRespondedVal = (entry as { respondedValue?: unknown }).respondedValue;
    const wasResponded = prevResolution != null || (prevRespondedVal !== null && prevRespondedVal !== undefined);
    const updated = this.db.updateTranscriptEntry(agentId, {
      ...entry,
      formResolution: { status: 'submitted', values, submittedAtMs: Date.now() },
    });
    const agent = this.db.updateAgentFields(agentId, { awaitingUserResponse: null });
    this.bus.publish('transcript', { type: 'updated', agentId, entry: updated }, { ownerUserId: agent?.ownerUserId, agentId });
    if (agent) {
      this.bus.publish('agent-upserted', { activeAgentId: agentId, agent: this.db.toAgentSummary(agent, false) }, { ownerUserId: agent.ownerUserId, agentId });
      if (!wasDismissed && !wasResponded && !this.activeAborts.has(agentId) && !this.queues.has(agentId)) {
        this.runFollowUpTurn(agentId, agent.ownerUserId, `[Selection] ${JSON.stringify(values)}`);
      }
    }
  }

  dismissUserForm(agentId: string, entryId: string): void {
    const entry = this.db.getTranscriptEntry(agentId, entryId);
    if (!entry || entry.kind !== 'send-message') throw new HttpError(404, `form entry not found: ${entryId}`);
    const prevResolution = (entry as { formResolution?: { status?: string } | null }).formResolution;
    const wasDismissed =
      prevResolution?.status === 'dismissed' || Boolean((entry as { widgetDismissed?: boolean }).widgetDismissed);
    const prevRespondedVal = (entry as { respondedValue?: unknown }).respondedValue;
    const wasResponded = prevResolution != null || (prevRespondedVal !== null && prevRespondedVal !== undefined);
    const prevAgent = this.db.getAgentRecord(agentId);
    const awaitingEntryId = (prevAgent?.awaitingUserResponse as { entryId?: string } | null)?.entryId;

    const updated = this.db.updateTranscriptEntry(agentId, {
      ...entry,
      formResolution: { status: 'dismissed', dismissedAtMs: Date.now() },
    });
    const agent = this.db.updateAgentFields(agentId, { awaitingUserResponse: null });
    this.bus.publish('transcript', { type: 'updated', agentId, entry: updated }, { ownerUserId: agent?.ownerUserId, agentId });
    if (agent) {
      this.bus.publish('agent-upserted', { activeAgentId: agentId, agent: this.db.toAgentSummary(agent, false) }, { ownerUserId: agent.ownerUserId, agentId });
      if (!wasDismissed && !wasResponded && awaitingEntryId === entryId && !this.activeAborts.has(agentId) && !this.queues.has(agentId)) {
        this.runFollowUpTurn(agentId, agent.ownerUserId, '[User dismissed selection card]');
      }
    }
  }

  respondToWidget(agentId: string, entryId: string, value: unknown): void {
    const entry = this.db.getTranscriptEntry(agentId, entryId);
    if (!entry || entry.kind !== 'send-message') throw new HttpError(404, `widget entry not found: ${entryId}`);
    const wasDismissed = Boolean((entry as { widgetDismissed?: boolean }).widgetDismissed);
    const prevVal = (entry as { respondedValue?: unknown }).respondedValue;
    const wasResponded = prevVal !== null && prevVal !== undefined;
    const updated = this.db.updateTranscriptEntry(agentId, {
      ...entry,
      respondedValue: value,
    });
    const agent = this.db.updateAgentFields(agentId, { awaitingUserResponse: null });
    this.bus.publish('transcript', { type: 'updated', agentId, entry: updated }, { ownerUserId: agent?.ownerUserId, agentId });
    if (agent) {
      this.bus.publish('agent-upserted', { activeAgentId: agentId, agent: this.db.toAgentSummary(agent, false) }, { ownerUserId: agent.ownerUserId, agentId });
      if (
        !wasDismissed &&
        !wasResponded &&
        value !== null &&
        value !== undefined &&
        !this.activeAborts.has(agentId) &&
        !this.queues.has(agentId)
      ) {
        const summary = typeof value === 'string' ? value : JSON.stringify(value);
        this.runFollowUpTurn(agentId, agent.ownerUserId, `[Selection] ${summary}`);
      }
    }
  }

  dismissWidget(agentId: string, entryId: string): void {
    const entry = this.db.getTranscriptEntry(agentId, entryId);
    if (!entry || entry.kind !== 'send-message') throw new HttpError(404, `widget entry not found: ${entryId}`);
    const wasDismissed = Boolean((entry as { widgetDismissed?: boolean }).widgetDismissed);
    const prevVal = (entry as { respondedValue?: unknown }).respondedValue;
    const wasResponded = prevVal !== null && prevVal !== undefined;
    const prevAgent = this.db.getAgentRecord(agentId);
    const awaitingEntryId = (prevAgent?.awaitingUserResponse as { entryId?: string } | null)?.entryId;

    const updated = this.db.updateTranscriptEntry(agentId, {
      ...entry,
      widgetDismissed: true,
    });
    const agent = this.db.updateAgentFields(agentId, { awaitingUserResponse: null });
    this.bus.publish('transcript', { type: 'updated', agentId, entry: updated }, { ownerUserId: agent?.ownerUserId, agentId });
    if (agent) {
      this.bus.publish('agent-upserted', { activeAgentId: agentId, agent: this.db.toAgentSummary(agent, false) }, { ownerUserId: agent.ownerUserId, agentId });
      if (!wasDismissed && !wasResponded && awaitingEntryId === entryId && !this.activeAborts.has(agentId) && !this.queues.has(agentId)) {
        this.runFollowUpTurn(agentId, agent.ownerUserId, '[User dismissed selection card]');
      }
    }
  }

  /* ----------------------- Subagent & Voice Turns ----------------------- */

  async runSubagent(params: {
    parentAgentId: string;
    conversationAgentId: string;
    userId: string;
    prompt: string;
    subagentType: PromptRole;
    maxSteps?: number;
  }): Promise<{ ok: boolean; result: string; error?: string }> {
    const speaker = this.db.getAgentRecord(params.parentAgentId) ?? this.db.getAgentRecord(params.conversationAgentId);
    if (!speaker) {
      return { ok: false, result: '', error: `unknown agent: ${params.parentAgentId}` };
    }
    const conv = this.db.getAgentRecord(params.conversationAgentId) ?? speaker;
    const assembled = this.prompts.assemble({
      role: params.subagentType,
      speaker,
      conversation: conv,
      userId: params.userId,
      isGroup: false,
      boxAvailable: Boolean(this.boxManager.getClientForAgent(conv.id)),
    });
    const messages: ChatMessage[] = [
      { role: 'system', content: assembled.prompt },
      { role: 'user', content: params.prompt },
    ];
    const tools = this.tools
      .getToolsForAgent(speaker.id)
      .filter((t) => t.name !== 'Task' && t.name !== 'emit_widget' && t.name !== 'emit_user_form');
    const maxSteps = Math.max(1, Math.min(12, params.maxSteps ?? 8));
    let finalText = '';

    try {
      for (let step = 0; step < maxSteps; step++) {
        let textAccum = '';
        const toolCalls: ToolCall[] = [];
        for await (const { event } of this.router.streamWithFallback(
          speaker.id,
          {
            messages,
            tools,
            metadata: { agentId: conv.id, botId: speaker.id, botName: speaker.name, subagentType: params.subagentType },
          },
          'subagent',
        )) {
          if (event.type === 'text') textAccum += event.delta;
          else if (event.type === 'tool-call') toolCalls.push(event.call);
        }
        if (textAccum.trim()) finalText = textAccum.trim();
        if (toolCalls.length === 0) break;

        messages.push({ role: 'assistant', content: textAccum, toolCalls });
        for (const tc of toolCalls) {
          const review = this.tools.checkAutoReview(speaker.id, params.userId, tc.name, tc.arguments);
          if (review.blocked || review.required) {
            messages.push({
              role: 'tool',
              toolCallId: tc.id,
              name: tc.name,
              content: review.reason ?? 'Tool requires interactive approval',
              isError: true,
            });
            continue;
          }
          const execRes = await this.tools.execute(speaker.id, params.userId, tc.name, tc.arguments, {
            conversationAgentId: conv.id,
          });
          messages.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: typeof execRes.output === 'string' ? execRes.output : JSON.stringify(execRes.output),
            isError: execRes.isError,
          });
        }
      }
      const resultText = finalText || 'Subagent task completed.';
      const ownerId = conv.ownerUserId || params.userId;
      if (ownerId) {
        const subAct = this.db.createActivityItem({
          userId: ownerId,
          agentId: conv.id,
          kind: 'subagent-completed',
          title: `Subagent completed (${params.subagentType})`,
          body: resultText.slice(0, 300),
          payload: { parentAgentId: params.parentAgentId, subagentType: params.subagentType },
        });
        this.bus.publish(
          'activity-inbox',
          { action: 'created', itemId: subAct.id, agentId: conv.id },
          { ownerUserId: ownerId, agentId: conv.id },
        );
      }
      return { ok: true, result: resultText };
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      const ownerId = conv.ownerUserId || params.userId;
      if (ownerId) {
        const subErrAct = this.db.createActivityItem({
          userId: ownerId,
          agentId: conv.id,
          kind: 'subagent-failed',
          title: `Subagent failed (${params.subagentType})`,
          body: errText.slice(0, 300),
          payload: { parentAgentId: params.parentAgentId, subagentType: params.subagentType },
        });
        this.bus.publish(
          'activity-inbox',
          { action: 'created', itemId: subErrAct.id, agentId: conv.id },
          { ownerUserId: ownerId, agentId: conv.id },
        );
      }
      return { ok: false, result: '', error: errText };
    }
  }

  async runVoiceTurn(
    agentId: string,
    userId: string,
    userText: string,
    signal?: AbortSignal,
  ): Promise<{ text: string; ok: boolean }> {
    return this.streamVoiceTurn(agentId, userId, userText, () => {}, signal);
  }

  async streamVoiceTurn(
    agentId: string,
    userId: string,
    userText: string,
    onTextDelta: (delta: string) => void,
    signal?: AbortSignal,
    priorCallTurns?: Array<{ speaker: 'user' | 'assistant'; text: string }>,
  ): Promise<{ text: string; ok: boolean }> {
    const agent = this.db.getAgentRecord(agentId);
    if (!agent) return { text: '', ok: false };
    const messages = this.buildChatHistory(agentId, agent, {
      role: 'parent',
      userId,
      voiceCallMode: true,
    });
    if (Array.isArray(priorCallTurns) && priorCallTurns.length > 0) {
      for (const turn of priorCallTurns.slice(-16)) {
        const text = typeof turn.text === 'string' ? turn.text.trim() : '';
        if (!text) continue;
        messages.push({
          role: turn.speaker === 'user' ? 'user' : 'assistant',
          content: text,
        });
      }
    }
    const voicePrompt = [
      '[Voice call]',
      "This is the user's active voice call request while the caller is on the line.",
      'Answer directly in concise plain spoken text so the Host can read your reply aloud (NO markdown formatting, NO raw URLs).',
      '',
      `Caller just said: ${userText}`,
    ].join('\n');
    messages.push({ role: 'user', content: voicePrompt });

    let textAccum = '';
    try {
      const voiceTools = this.tools.getToolsForAgent(agentId);
      for (let step = 0; step < 4; step++) {
        let stepText = '';
        const stepCalls: ToolCall[] = [];
        for await (const { event, candidate } of this.router.streamWithFallback(agentId, {
          messages,
          tools: voiceTools,
          signal,
          metadata: { agentId, botId: agent.id, botName: agent.name, voiceCall: true },
        })) {
          if (signal?.aborted) break;
          if (event.type === 'text') {
            stepText += event.delta;
            if (event.delta) {
              try {
                onTextDelta(event.delta);
              } catch {
                // ignore delta listener errors
              }
            }
          } else if (event.type === 'tool-call') {
            stepCalls.push(event.call);
          } else if (event.type === 'usage') {
            this.db.recordUsage({
              userId,
              agentId,
              providerId: candidate.providerId,
              profileId: candidate.profileId,
              model: candidate.model,
              kind: 'voice',
              input: event.usage.input,
              output: event.usage.output,
              cacheRead: event.usage.cacheRead,
              reasoning: event.usage.reasoning,
            });
          }
        }
        textAccum += stepText;
        if (stepCalls.length === 0 || signal?.aborted) break;
        messages.push({ role: 'assistant', content: stepText, toolCalls: stepCalls });
        for (const tc of stepCalls) {
          const review = this.tools.checkAutoReview(agentId, userId, tc.name, tc.arguments);
          if (review.blocked || review.required) {
            messages.push({
              role: 'tool',
              toolCallId: tc.id,
              name: tc.name,
              content: review.reason ?? 'Tool requires interactive approval and cannot run silently during a voice call.',
              isError: true,
            });
            continue;
          }
          const res = await this.tools.execute(agentId, userId, tc.name, tc.arguments, {
            conversationAgentId: agentId,
          });
          messages.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: typeof res.output === 'string' ? res.output : JSON.stringify(res.output),
            isError: res.isError,
          });
        }
      }
      const cleaned = textAccum.trim();
      return { text: cleaned, ok: cleaned.length > 0 };
    } catch {
      return { text: '', ok: false };
    }
  }

  /* ------------------------- Context Inspection -------------------------- */

  inspectContext(agentId: string, includeItems = false, category = 'all') {
    const candidates = this.router.resolveCandidates(agentId);
    const contextWindowTokens = candidates[0]?.contextWindowTokens ?? 128_000;
    const allEntries = this.db.getTranscriptTail(agentId, undefined, 500).entries;

    let lastCompactionIdx = -1;
    let lastCompactionAtMs: number | null = null;
    for (let i = allEntries.length - 1; i >= 0; i--) {
      if (allEntries[i]!.kind === 'context-compaction') {
        lastCompactionIdx = i;
        lastCompactionAtMs = allEntries[i]!.timestampMs ?? null;
        break;
      }
    }

    let systemTokens = 180;
    let userTokens = 0;
    let assistantTokens = 0;
    let toolsTokens = 0;
    let reasoningTokens = 0;
    const items: { id: string; kind: string; category: string; tokens: number; preview: string }[] = [];

    if (lastCompactionIdx >= 0) {
      const cmp = allEntries[lastCompactionIdx]!;
      const sumText = String((cmp as { summary?: string }).summary ?? '');
      const cmpTok = Math.max(1, Math.ceil(sumText.length / 4));
      systemTokens += cmpTok;
      if (includeItems && (category === 'all' || category === 'system')) {
        items.push({
          id: cmp.id ?? '',
          kind: cmp.kind,
          category: 'system',
          tokens: cmpTok,
          preview: JSON.stringify(cmp).slice(0, 120),
        });
      }
    }

    const activeEntries = lastCompactionIdx >= 0 ? allEntries.slice(lastCompactionIdx + 1) : allEntries;

    for (const e of activeEntries) {
      if ((e as { branched?: boolean }).branched) continue;
      const jsonSize = JSON.stringify(e).length;
      const tok = Math.max(1, Math.ceil(jsonSize / 4));
      let cat = 'other';
      if (e.kind === 'message') {
        const role = (e as { role?: string }).role;
        if (role === 'user') {
          userTokens += tok;
          cat = 'user';
        } else if (role === 'system') {
          systemTokens += tok;
          cat = 'system';
        } else {
          assistantTokens += tok;
          cat = 'assistant';
        }
      } else if (e.kind === 'send-message' || e.kind === 'agent-message') {
        assistantTokens += tok;
        cat = 'assistant';
      } else if (e.kind === 'tool-call' || e.kind === 'tool-result') {
        toolsTokens += tok;
        cat = 'tools';
      } else if (e.kind === 'reasoning') {
        reasoningTokens += tok;
        cat = 'reasoning';
      }

      if (includeItems && (category === 'all' || category === cat)) {
        items.push({
          id: e.id ?? '',
          kind: e.kind,
          category: cat,
          tokens: tok,
          preview: JSON.stringify(e).slice(0, 120),
        });
      }
    }

    const usedTokens = systemTokens + userTokens + assistantTokens + toolsTokens + reasoningTokens;
    return {
      agentId,
      usedTokens,
      contextWindowTokens,
      remainingTokens: Math.max(0, contextWindowTokens - usedTokens),
      breakdown: {
        system: systemTokens,
        user: userTokens,
        assistant: assistantTokens,
        tools: toolsTokens,
        reasoning: reasoningTokens,
      },
      compaction: {
        lastCompactedAtMs: lastCompactionAtMs,
        entryCount: activeEntries.length,
      },
      ...(includeItems ? { items } : {}),
    };
  }

  async compactContext(agentId: string, force = true) {
    const now = Date.now();
    const recent = (this.compactTimestamps.get(agentId) ?? []).filter((t) => now - t < 10 * 60_000);
    if (recent.length >= 6) {
      throw new HttpError(429, 'context compaction rate limit exceeded (max 6 per 10 min)');
    }
    recent.push(now);
    this.compactTimestamps.set(agentId, recent);

    const agent = this.db.getAgentRecord(agentId);
    if (!agent) throw new HttpError(404, `unknown agent: ${agentId}`);

    let interruptedActiveRun = false;
    if (agent.isRunning) {
      this.interruptAgentRun(agentId);
      interruptedActiveRun = true;
    }

    const before = this.inspectContext(agentId, false);
    const entries = this.db.getTranscriptTail(agentId, undefined, 500).entries;
    let summary = `Compacted ${entries.length} entries (${before.usedTokens} tokens).`;

    if (!this.isDemoLlmMode() && entries.length > 0) {
      try {
        const snippetLines: string[] = [];
        for (const e of entries.slice(-80)) {
          if (e.kind === 'message') {
            const m = e as { role?: string; content?: string };
            if (m.content) snippetLines.push(`${m.role ?? 'user'}: ${m.content.slice(0, 500)}`);
          } else if (e.kind === 'send-message') {
            const sm = e as { message?: { content?: string; text?: string } };
            const t = sm.message?.content ?? sm.message?.text;
            if (t) snippetLines.push(`assistant: ${t.slice(0, 500)}`);
          } else if (e.kind === 'tool-call') {
            const tc = e as { name?: string };
            if (tc.name) snippetLines.push(`tool-call: ${tc.name}`);
          }
        }
        if (snippetLines.length > 0) {
          let llmSummary = '';
          for await (const { event } of this.router.streamWithFallback(
            agentId,
            {
              messages: [
                {
                  role: 'system',
                  content:
                    'Summarize the conversation below into a concise structured handoff note covering: (1) user goals & preferences, (2) key decisions & verified facts/paths, (3) open tasks or blockers. Preserve the user language.',
                },
                { role: 'user', content: snippetLines.join('\n').slice(0, 24_000) },
              ],
              signal: AbortSignal.timeout(15_000),
              metadata: { agentId, scenario: 'compaction' },
            },
            'compaction',
          )) {
            if (event.type === 'text') llmSummary += event.delta;
          }
          if (llmSummary.trim()) {
            summary = llmSummary.trim();
          }
        }
      } catch {
        // Fall back gracefully when offline or compaction LLM fails
      }
    }

    const tokensAfter = Math.max(200, Math.ceil(summary.length / 4) + 180);

    const entry = this.db.appendTranscriptEntry(agentId, {
      kind: 'context-compaction',
      id: `cmp-${uuid().slice(0, 12)}`,
      summary,
      compactedEntriesCount: entries.length,
      tokensBefore: before.usedTokens,
      tokensAfter,
      forced: force,
      timestampMs: now,
    });
    this.bus.publish(
      'transcript',
      { type: 'appended', agentId, entry },
      { ownerUserId: agent.ownerUserId, agentId },
    );

    const snapshot = this.inspectContext(agentId, false);
    return {
      ok: true,
      compacted: true,
      interruptedActiveRun,
      snapshot,
      message: summary,
    };
  }
}
