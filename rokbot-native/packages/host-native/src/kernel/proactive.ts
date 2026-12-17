import type { HostDatabase } from '../storage/db.js';

/**
 * Cleanroom Proactive Outreach Engine.
 *
 * Periodically evaluates enabled per-bot proactive configurations, respects
 * user quiet hours (in user timezone) and per-bot cooldown windows, and invokes
 * a hidden outreach turn when eligible.
 */

function parseClockMinutes(raw: unknown, fallbackMinutes: number): number {
  if (typeof raw !== 'string') return fallbackMinutes;
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return fallbackMinutes;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallbackMinutes;
  }
  return hh * 60 + mm;
}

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

  isInQuietHours(
    userId: string,
    nowMs = Date.now(),
    tz = 'UTC',
    overrideWindow?: { start?: string; end?: string },
  ): boolean {
    const defaults = this.db.getJsonScope<{
      quietHours?: { enabled?: boolean; start?: string; end?: string };
    }>(`proactive_defaults:${userId}`, {});
    const settings = this.db.getHostSettings(userId) as Record<string, unknown>;
    const quietEnabled =
      overrideWindow !== undefined
        ? true
        : defaults.quietHours?.enabled ?? Boolean(settings.quietHoursEnabled);
    if (!quietEnabled) return false;

    const fallbackStartMin =
      typeof settings.quietHoursStartHour === 'number' ? settings.quietHoursStartHour * 60 : 23 * 60;
    const fallbackEndMin =
      typeof settings.quietHoursEndHour === 'number' ? settings.quietHoursEndHour * 60 : 7 * 60;
    const startMin = parseClockMinutes(overrideWindow?.start ?? defaults.quietHours?.start, fallbackStartMin);
    const endMin = parseClockMinutes(overrideWindow?.end ?? defaults.quietHours?.end, fallbackEndMin);
    if (startMin === endMin) return false;

    let currentMin = new Date(nowMs).getUTCHours() * 60 + new Date(nowMs).getUTCMinutes();
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date(nowMs));
      const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
      const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
      if (Number.isFinite(hh) && Number.isFinite(mm)) {
        currentMin = (hh % 24) * 60 + mm;
      }
    } catch {
      // use UTC fallback
    }
    if (startMin < endMin) {
      return currentMin >= startMin && currentMin < endMin;
    }
    return currentMin >= startMin || currentMin < endMin;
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

      const defaults = this.db.getJsonScope<{
        enabled?: boolean;
        mode?: string;
        maxDailyPerBot?: number;
      }>(`proactive_defaults:${ag.ownerUserId}`, {});
      if (defaults.enabled === false) continue;

      const cooldownMin = Math.max(5, Number(r.cooldown_minutes ?? 60));
      const lastSent = Number(r.last_sent_at_ms ?? 0);
      if (nowMs - lastSent < cooldownMin * 60_000) continue;

      const maxDaily = Number(r.max_daily_messages ?? defaults.maxDailyPerBot ?? 0);
      if (maxDaily > 0) {
        const startOfDay = new Date(nowMs);
        startOfDay.setHours(0, 0, 0, 0);
        const history = this.db.getJsonScope<Array<{ agentId?: string; decision?: string; atMs?: number }>>(
          `proactive_history:${ag.ownerUserId}`,
          [],
        );
        const todaySent = history.filter(
          (h) => h.agentId === agentId && h.decision === 'sent' && Number(h.atMs ?? 0) >= startOfDay.getTime(),
        ).length;
        if (todaySent >= maxDaily) continue;
      }

      const quietMode = String(r.quiet_hours_mode ?? 'inherit');
      if (quietMode !== 'ignore' && quietMode !== 'off') {
        const hostSettings = this.db.getHostSettings(ag.ownerUserId) as Record<string, unknown>;
        const tz = String(hostSettings.userTimeZone ?? hostSettings.timeZone ?? 'UTC');
        const overrideWindow =
          quietMode === 'custom'
            ? {
                start: typeof r.quiet_hours_start === 'string' ? r.quiet_hours_start : undefined,
                end: typeof r.quiet_hours_end === 'string' ? r.quiet_hours_end : undefined,
              }
            : undefined;
        if (this.isInQuietHours(ag.ownerUserId, nowMs, tz, overrideWindow)) continue;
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
