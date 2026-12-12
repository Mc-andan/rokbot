import type {
  CuaActionResult,
  CuaDisplayInfo,
  CuaPermissionStatus,
  RegisteredDesktopComputer,
} from '@rokbot/protocol';
import { CUA_DRIVER_TOOLS } from '../connectors/catalog.js';
import type { HostDatabase } from '../storage/db.js';
import { HttpError } from '../util/http.js';
import { uuid } from '../util/ids.js';

export interface PendingCuaCommand {
  requestId: string;
  computerId: string;
  action: string;
  args: Record<string, unknown>;
  createdAtMs: number;
  expiresAtMs: number;
}

interface InFlightCommand {
  command: PendingCuaCommand;
  resolve: (res: CuaActionResult) => void;
  timer: NodeJS.Timeout;
}

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface ExtendedDesktopComputer extends RegisteredDesktopComputer {
  cuaEnabled: boolean;
  tools: typeof CUA_DRIVER_TOOLS;
}

export class CuaRelay {
  private readonly pendingByComputer = new Map<string, PendingCuaCommand[]>();
  private readonly inflightByRequestId = new Map<string, InFlightCommand>();

  constructor(private readonly db: HostDatabase) {}

  isCuaPluginEnabled(): boolean {
    const row = this.db.db.prepare('SELECT enabled FROM plugins WHERE id = ?').get('cua-driver') as
      | { enabled: number }
      | undefined;
    // Default enabled if row missing
    return row ? Boolean(row.enabled) : true;
  }

  registerComputer(
    input: {
      id?: string;
      label?: string;
      hostname?: string;
      platform?: string;
      arch?: string;
      cuaEnabled?: boolean;
      cuaReady?: boolean;
      capabilities?: string[];
      displays?: CuaDisplayInfo[];
      permissions?: CuaPermissionStatus;
      tools?: typeof CUA_DRIVER_TOOLS;
    },
    userId?: string,
  ): ExtendedDesktopComputer {
    const now = Date.now();
    const id = (input.id?.trim() || `desk-${uuid().slice(0, 10)}`).replace(/[^A-Za-z0-9._-]/g, '-');
    const existing = this.getComputer(id);
    const label = input.label?.trim() || input.hostname?.trim() || existing?.label || 'Desktop Computer';
    const platform = input.platform?.trim() || existing?.platform || process.platform;
    const cuaEnabled = input.cuaEnabled !== undefined ? input.cuaEnabled : true;
    const cuaReady = input.cuaReady !== undefined ? input.cuaReady : cuaEnabled;
    const capabilities = input.capabilities ?? ['cua', 'screen', 'input', 'accessibility'];
    const displays = input.displays ?? [];
    const permissions: CuaPermissionStatus = input.permissions ?? {
      accessibility: 'granted',
      screenRecording: 'granted',
      platform,
      canPrompt: true,
    };
    const tools = Array.isArray(input.tools) && input.tools.length > 0 ? input.tools : CUA_DRIVER_TOOLS;

    this.db.db
      .prepare(
        `INSERT INTO registered_computers (
           id, user_id, label, hostname, platform, arch, connected, cua_enabled, cua_ready,
           capabilities_json, displays_json, permissions_json, tools_json, last_seen_at_ms, created_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = COALESCE(excluded.user_id, registered_computers.user_id),
           label = excluded.label,
           hostname = COALESCE(excluded.hostname, registered_computers.hostname),
           platform = excluded.platform,
           arch = COALESCE(excluded.arch, registered_computers.arch),
           connected = 1,
           cua_enabled = excluded.cua_enabled,
           cua_ready = excluded.cua_ready,
           capabilities_json = excluded.capabilities_json,
           displays_json = excluded.displays_json,
           permissions_json = excluded.permissions_json,
           tools_json = excluded.tools_json,
           last_seen_at_ms = excluded.last_seen_at_ms`,
      )
      .run(
        id,
        userId ?? null,
        label,
        input.hostname ?? null,
        platform,
        input.arch ?? null,
        cuaEnabled ? 1 : 0,
        cuaReady ? 1 : 0,
        JSON.stringify(capabilities),
        JSON.stringify(displays),
        JSON.stringify(permissions),
        JSON.stringify(tools),
        now,
        now,
      );

    return this.getComputer(id)!;
  }

  listComputers(): ExtendedDesktopComputer[] {
    const rows = this.db.db
      .prepare('SELECT * FROM registered_computers ORDER BY last_seen_at_ms DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapComputer(r));
  }

  getComputer(id: string): ExtendedDesktopComputer | null {
    const r = this.db.db.prepare('SELECT * FROM registered_computers WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return r ? this.mapComputer(r) : null;
  }

  resolveTargetComputer(preferredId?: string): ExtendedDesktopComputer | null {
    if (preferredId && preferredId !== 'local' && preferredId !== 'local-virtual') {
      return this.getComputer(preferredId);
    }
    const all = this.listComputers();
    return all.find((c) => c.connected && c.cuaEnabled) ?? all[0] ?? null;
  }

  private mapComputer(r: Record<string, unknown>): ExtendedDesktopComputer {
    return {
      id: String(r.id),
      label: String(r.label),
      hostname: r.hostname ? String(r.hostname) : undefined,
      platform: String(r.platform),
      arch: r.arch ? String(r.arch) : undefined,
      connected: Boolean(r.connected),
      cuaEnabled: Boolean(r.cua_enabled),
      cuaReady: Boolean(r.cua_ready),
      capabilities: safeJson<string[]>(r.capabilities_json, []),
      displays: safeJson<CuaDisplayInfo[]>(r.displays_json, []),
      permissions: safeJson<CuaPermissionStatus>(r.permissions_json, {
        accessibility: 'not-determined',
        screenRecording: 'not-determined',
        canPrompt: true,
      }),
      tools: safeJson<typeof CUA_DRIVER_TOOLS>(r.tools_json, CUA_DRIVER_TOOLS),
      lastSeenAtMs: Number(r.last_seen_at_ms),
    };
  }

  dispatchCommand(
    computerId: string,
    action: string,
    args: Record<string, unknown> = {},
    timeoutMs = 15_000,
  ): Promise<CuaActionResult> {
    if (!this.isCuaPluginEnabled()) {
      throw new HttpError(403, 'cua-driver plugin is disabled');
    }
    const target = this.resolveTargetComputer(computerId);
    if (!target) {
      if (computerId === 'local' || computerId === 'local-virtual') {
        return Promise.resolve({
          ok: false,
          action,
          error: 'No CUA-enabled desktop computer is currently connected',
        });
      }
      throw new HttpError(404, `computer not found: ${computerId}`);
    }
    if (!target.cuaEnabled) {
      throw new HttpError(403, `CUA is disabled on computer ${target.id}`);
    }

    const requestId = `cua-${uuid().slice(0, 12)}`;
    const now = Date.now();
    const effectiveTimeout = Math.max(50, Math.min(120_000, timeoutMs));
    const cmd: PendingCuaCommand = {
      requestId,
      computerId: target.id,
      action,
      args,
      createdAtMs: now,
      expiresAtMs: now + effectiveTimeout,
    };

    return new Promise<CuaActionResult>((resolve) => {
      const timer = setTimeout(() => {
        this.inflightByRequestId.delete(requestId);
        const queue = this.pendingByComputer.get(target.id);
        if (queue) {
          this.pendingByComputer.set(
            target.id,
            queue.filter((c) => c.requestId !== requestId),
          );
        }
        resolve({
          ok: false,
          action,
          durationMs: Date.now() - now,
          error: `CUA command timed out after ${effectiveTimeout}ms`,
        });
      }, effectiveTimeout);
      timer.unref();

      this.inflightByRequestId.set(requestId, { command: cmd, resolve, timer });
      const queue = this.pendingByComputer.get(target.id) ?? [];
      queue.push(cmd);
      this.pendingByComputer.set(target.id, queue);
    });
  }

  pullPending(computerId: string): PendingCuaCommand[] {
    const now = Date.now();
    this.db.db.prepare('UPDATE registered_computers SET last_seen_at_ms = ?, connected = 1 WHERE id = ?').run(now, computerId);
    const queue = this.pendingByComputer.get(computerId) ?? [];
    if (queue.length === 0) return [];
    this.pendingByComputer.set(computerId, []);
    return queue.filter((c) => c.expiresAtMs > now);
  }

  submitResult(computerId: string, requestId: string, rawResult: Record<string, unknown>): { ok: true; matched: boolean } {
    this.db.db
      .prepare('UPDATE registered_computers SET last_seen_at_ms = ?, connected = 1 WHERE id = ?')
      .run(Date.now(), computerId);

    const inflight = this.inflightByRequestId.get(requestId);
    if (!inflight || inflight.command.computerId !== computerId) {
      return { ok: true, matched: false };
    }
    clearTimeout(inflight.timer);
    this.inflightByRequestId.delete(requestId);

    const result: CuaActionResult = {
      ok: rawResult.ok !== false,
      action: typeof rawResult.action === 'string' ? rawResult.action : inflight.command.action,
      ...(typeof rawResult.durationMs === 'number'
        ? { durationMs: rawResult.durationMs }
        : { durationMs: Date.now() - inflight.command.createdAtMs }),
      ...(typeof rawResult.screenshotBase64 === 'string' ? { screenshotBase64: rawResult.screenshotBase64 } : {}),
      ...(typeof rawResult.mimeType === 'string' ? { mimeType: rawResult.mimeType } : {}),
      ...(typeof rawResult.width === 'number' ? { width: rawResult.width } : {}),
      ...(typeof rawResult.height === 'number' ? { height: rawResult.height } : {}),
      ...(typeof rawResult.error === 'string' ? { error: rawResult.error } : {}),
      ...(rawResult.metadata && typeof rawResult.metadata === 'object'
        ? { metadata: rawResult.metadata as Record<string, unknown> }
        : {}),
      ...(rawResult.data !== undefined ? { data: rawResult.data } : {}),
    };
    inflight.resolve(result);
    return { ok: true, matched: true };
  }
}
