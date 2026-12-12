import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HostDatabase } from '../storage/db.js';
import type { EventBus } from '../events/bus.js';
import { newToken, uuid } from '../util/ids.js';

function parseCronField(field: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) return null;
    const [rangePart, stepPart] = trimmed.split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step <= 0) return null;

    let start = min;
    let end = max;
    if (rangePart !== '*') {
      if (rangePart!.includes('-')) {
        const [a, b] = rangePart!.split('-').map(Number);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a! < min || b! > max || a! > b!) return null;
        start = a!;
        end = b!;
      } else {
        const n = Number(rangePart);
        if (!Number.isInteger(n) || n < min || n > max) return null;
        start = n;
        end = stepPart ? max : n;
      }
    }
    for (let v = start; v <= end; v += step) out.add(v);
  }
  return out.size > 0 ? out : null;
}

export function isValidCron(expr: string): boolean {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return Boolean(
    parseCronField(fields[0]!, 0, 59) &&
      parseCronField(fields[1]!, 0, 23) &&
      parseCronField(fields[2]!, 1, 31) &&
      parseCronField(fields[3]!, 1, 12) &&
      parseCronField(fields[4]!, 0, 6),
  );
}

export function computeNextCronRunMs(expr: string, fromMs = Date.now()): number | null {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const mins = parseCronField(fields[0]!, 0, 59);
  const hours = parseCronField(fields[1]!, 0, 23);
  const dom = parseCronField(fields[2]!, 1, 31);
  const months = parseCronField(fields[3]!, 1, 12);
  const dow = parseCronField(fields[4]!, 0, 6);
  if (!mins || !hours || !dom || !months || !dow) return null;

  // Scan minute by minute up to 32 days ahead
  let t = Math.floor(fromMs / 60_000) * 60_000 + 60_000;
  const limit = t + 32 * 24 * 60 * 60_000;
  while (t <= limit) {
    const d = new Date(t);
    if (
      mins.has(d.getUTCMinutes()) &&
      hours.has(d.getUTCHours()) &&
      dom.has(d.getUTCDate()) &&
      months.has(d.getUTCMonth() + 1) &&
      dow.has(d.getUTCDay())
    ) {
      return t;
    }
    t += 60_000;
  }
  return null;
}

export function signWebhookHmac(secret: string, body: string | Buffer): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function verifyWebhookHmac(secret: string, body: string | Buffer, headerValue: string | undefined): boolean {
  if (!headerValue) return false;
  const cleaned = headerValue.startsWith('sha256=') ? headerValue.slice(7).trim() : headerValue.trim();
  const expected = signWebhookHmac(secret, body);
  const a = Buffer.from(cleaned, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export type AutomationTriggerFn = (agentId: string, prompt: string, automationId: string) => Promise<void>;

export class AutomationScheduler {
  private timer: NodeJS.Timeout | null = null;
  private triggerFn: AutomationTriggerFn | null = null;

  constructor(
    private readonly db: HostDatabase,
    private readonly bus: EventBus,
  ) {}

  setTriggerHandler(fn: AutomationTriggerFn): void {
    this.triggerFn = fn;
  }

  start(intervalMs = 15_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now = Date.now()): Promise<number> {
    const due = this.db.db
      .prepare('SELECT * FROM automations WHERE enabled = 1 AND next_run_at_ms IS NOT NULL AND next_run_at_ms <= ?')
      .all(now) as Record<string, unknown>[];

    let ran = 0;
    for (const row of due) {
      const id = String(row.id);
      const agentId = String(row.agent_id);
      const cron = String(row.cron);
      const prompt = String(row.prompt);
      const nextRunAtMs = computeNextCronRunMs(cron, now);
      this.db.db
        .prepare('UPDATE automations SET last_run_at_ms = ?, next_run_at_ms = ?, updated_at_ms = ? WHERE id = ?')
        .run(now, nextRunAtMs, now, id);
      this.bus.publish('automations', { agentId, automationId: id, lastRunAt: now, nextRunAt: nextRunAtMs }, { agentId });
      ran++;
      if (this.triggerFn) {
        void this.triggerFn(agentId, prompt, id).catch(() => {});
      }
    }
    return ran;
  }

  listForAgent(agentId: string) {
    const rows = this.db.db
      .prepare('SELECT * FROM automations WHERE agent_id = ? ORDER BY created_at_ms ASC')
      .all(agentId) as Record<string, unknown>[];
    return rows.map((r) => this.mapAutomation(r));
  }

  listAll(ownerUserId?: string) {
    const rows = ownerUserId
      ? (this.db.db
          .prepare(
            'SELECT a.* FROM automations a JOIN agents g ON g.id = a.agent_id WHERE g.owner_user_id = ? ORDER BY a.created_at_ms ASC',
          )
          .all(ownerUserId) as Record<string, unknown>[])
      : (this.db.db.prepare('SELECT * FROM automations ORDER BY created_at_ms ASC').all() as Record<string, unknown>[]);
    return rows.map((r) => this.mapAutomation(r));
  }

  createAutomation(agentId: string, input: { name: string; cron: string; prompt: string; enabled?: boolean }) {
    const now = Date.now();
    const id = uuid();
    const webhookId = uuid();
    const secret = newToken();
    const nextRunAtMs = computeNextCronRunMs(input.cron, now);
    const enabled = input.enabled !== false;

    const tx = this.db.db.transaction(() => {
      this.db.db
        .prepare(
          `INSERT INTO webhooks (id, agent_id, automation_id, name, target_url, secret, enabled, created_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .run(webhookId, agentId, id, `${input.name} webhook`, '', secret, now);
      this.db.db
        .prepare(
          `INSERT INTO automations (id, agent_id, name, cron, enabled, prompt, last_run_at_ms, next_run_at_ms, webhook_id, created_at_ms, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        )
        .run(id, agentId, input.name, input.cron, enabled ? 1 : 0, input.prompt, nextRunAtMs, webhookId, now, now);
    });
    tx();

    const created = this.getAutomation(agentId, id)!;
    this.bus.publish('automations', { agentId, automationId: id }, { agentId });
    return created;
  }

  updateAutomation(
    agentId: string,
    automationId: string,
    patch: { name?: string; cron?: string; prompt?: string; enabled?: boolean },
  ) {
    const cur = this.getAutomation(agentId, automationId);
    if (!cur) return null;
    const now = Date.now();
    const nextCron = patch.cron ?? cur.cron;
    const nextEnabled = patch.enabled !== undefined ? patch.enabled : cur.enabled;
    const nextRunAtMs = patch.cron ? computeNextCronRunMs(nextCron, now) : cur.nextRunAt ?? null;
    this.db.db
      .prepare(
        `UPDATE automations SET name = ?, cron = ?, prompt = ?, enabled = ?, next_run_at_ms = ?, updated_at_ms = ?
         WHERE id = ? AND agent_id = ?`,
      )
      .run(
        patch.name ?? cur.name,
        nextCron,
        patch.prompt ?? cur.prompt,
        nextEnabled ? 1 : 0,
        nextRunAtMs,
        now,
        automationId,
        agentId,
      );
    this.bus.publish('automations', { agentId, automationId }, { agentId });
    return this.getAutomation(agentId, automationId);
  }

  deleteAutomation(agentId: string, automationId: string): boolean {
    const res = this.db.db.prepare('DELETE FROM automations WHERE id = ? AND agent_id = ?').run(automationId, agentId);
    if (res.changes > 0) {
      this.bus.publish('automations', { agentId, automationId, deleted: true }, { agentId });
      return true;
    }
    return false;
  }

  getAutomation(agentId: string, automationId: string) {
    const r = this.db.db
      .prepare('SELECT * FROM automations WHERE id = ? AND agent_id = ?')
      .get(automationId, agentId) as Record<string, unknown> | undefined;
    return r ? this.mapAutomation(r) : null;
  }

  getWebhookCredential(agentId: string, automationId: string): { url: string; secret: string } | null {
    const row = this.db.db
      .prepare(
        'SELECT w.id, w.secret FROM webhooks w JOIN automations a ON a.webhook_id = w.id WHERE a.agent_id = ? AND a.id = ?',
      )
      .get(agentId, automationId) as { id: string; secret: string } | undefined;
    if (!row) return null;
    return {
      url: `/webhooks/trigger/${row.id}`,
      secret: row.secret,
    };
  }

  async triggerNow(agentId: string, automationId: string): Promise<boolean> {
    const auto = this.getAutomation(agentId, automationId);
    if (!auto) return false;
    const now = Date.now();
    this.db.db
      .prepare('UPDATE automations SET last_run_at_ms = ?, updated_at_ms = ? WHERE id = ?')
      .run(now, now, automationId);
    if (this.triggerFn) {
      await this.triggerFn(agentId, auto.prompt, automationId);
    }
    this.bus.publish('automations', { agentId, automationId, lastRunAt: now }, { agentId });
    return true;
  }

  async deliverOutboundWebhook(webhookId: string, eventName: string, payload: unknown): Promise<{ delivered: boolean; status?: number }> {
    const row = this.db.db.prepare('SELECT * FROM webhooks WHERE id = ?').get(webhookId) as
      | Record<string, unknown>
      | undefined;
    if (!row || !row.enabled || !row.target_url) return { delivered: false };
    const body = JSON.stringify({ event: eventName, payload, timestampMs: Date.now() });
    const sig = signWebhookHmac(String(row.secret), body);
    try {
      const res = await fetch(String(row.target_url), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-rokbot-signature-256': `sha256=${sig}`,
        },
        body,
      });
      this.db.db
        .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = ? WHERE id = ?')
        .run(Date.now(), res.status, webhookId);
      return { delivered: res.ok, status: res.status };
    } catch {
      this.db.db
        .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = ? WHERE id = ?')
        .run(Date.now(), 0, webhookId);
      return { delivered: false, status: 0 };
    }
  }

  private mapAutomation(r: Record<string, unknown>) {
    return {
      id: String(r.id),
      agentId: String(r.agent_id),
      name: String(r.name),
      cron: String(r.cron),
      enabled: Boolean(r.enabled),
      prompt: String(r.prompt),
      ...(r.last_run_at_ms !== null && r.last_run_at_ms !== undefined ? { lastRunAt: Number(r.last_run_at_ms) } : {}),
      ...(r.next_run_at_ms !== null && r.next_run_at_ms !== undefined ? { nextRunAt: Number(r.next_run_at_ms) } : {}),
      webhook: r.webhook_id ? { id: String(r.webhook_id) } : undefined,
    };
  }
}
