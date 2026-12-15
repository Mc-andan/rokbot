import type { HostDatabase } from '../storage/db.js';

/**
 * Cleanroom Proactive Outreach Engine.
 *
 * Periodically evaluates enabled per-bot proactive configurations, respects
 * user quiet hours (in user timezone) and per-bot cooldown windows, and invokes
 * a hidden outreach turn when eligible.
 */

export class ProactiveEngine {
  private timer: ReturnType<typeof setInterval> | null = null;
  private onTrigger: ((agentId: string, userId: string, promptHint: string) => Promise<void>) | null = null;

  constructor(private readonly db: HostDatabase) {}

  setTriggerHandler(fn: (agentId: string, userId: string, promptHint: string) => Promise<void>): void {
    this.onTrigger = fn;
  }

  start(pollIntervalMs = 60_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, pollIntervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  isInQuietHours(userId: string, nowMs = Date.now(), tz = 'UTC'): boolean {
    const settings = this.db.getHostSettings(userId) as Record<string, unknown>;
    if (!settings.quietHoursEnabled) return false;
    const startHour = typeof settings.quietHoursStartHour === 'number' ? settings.quietHoursStartHour : 23;
    const endHour = typeof settings.quietHoursEndHour === 'number' ? settings.quietHoursEndHour : 8;
    let currentHour = new Date(nowMs).getUTCHours();
    try {
      const hrStr = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date(nowMs));
      const parsed = Number(hrStr);
      if (Number.isFinite(parsed)) currentHour = parsed % 24;
    } catch {
      // use UTC fallback
    }
    if (startHour === endHour) return false;
    if (startHour < endHour) {
      return currentHour >= startHour && currentHour < endHour;
    }
    return currentHour >= startHour || currentHour < endHour;
  }

  async tick(nowMs = Date.now()): Promise<number> {
    if (!this.onTrigger) return 0;
    const rows = this.db.db
      .prepare('SELECT * FROM proactive_configs WHERE enabled = 1')
      .all() as Array<Record<string, unknown>>;
    let triggered = 0;

    for (const r of rows) {
      const agentId = String(r.agent_id);
      const ag = this.db.getAgentRecord(agentId);
      if (!ag || ag.isRunning) continue;

      const cooldownMin = Math.max(5, Number(r.cooldown_minutes ?? 60));
      const lastSent = Number(r.last_sent_at_ms ?? 0);
      if (nowMs - lastSent < cooldownMin * 60_000) continue;

      const quietMode = String(r.quiet_hours_mode ?? 'inherit');
      if (quietMode !== 'ignore') {
        const tz = String((this.db.getHostSettings(ag.ownerUserId) as Record<string, unknown>).timeZone ?? 'UTC');
        if (this.isInQuietHours(ag.ownerUserId, nowMs, tz)) continue;
      }

      const hint = String(r.custom_hint ?? r.prompt_hint ?? '').trim() || 'Proactive check-in with user based on recent context and tasks';
      this.db.db.prepare('UPDATE proactive_configs SET last_sent_at_ms = ? WHERE agent_id = ?').run(nowMs, agentId);
      try {
        await this.onTrigger(agentId, ag.ownerUserId, hint);
        triggered += 1;
      } catch {
        // non-fatal
      }
    }
    return triggered;
  }
}
