import os from 'node:os';
import path from 'node:path';
import type { BoxMode } from '@rokbot/protocol';
import type { HostDatabase } from '../storage/db.js';
import { HttpError } from '../util/http.js';
import { newToken, sha256Hex, uuid } from '../util/ids.js';
import { HostLocalBoxClient, type BoxClientLike } from './host-local-box.js';

export type { BoxMode, BoxClientLike };

export interface BoxRuntimeConfig {
  mode: BoxMode;
  remoteExecUrl: string;
  remoteWindowUrl: string;
  remoteVncUrl: string;
  remoteDesktopVncUrl: string;
  remoteToken: string;
  hostWorkspaceDir: string;
  hostAllowedRoots: string[];
  hostFullFs: boolean;
  hostGuiEnabled: boolean;
  hostVncUrl: string;
}

export interface PublicBoxRuntimeConfig extends Omit<BoxRuntimeConfig, 'remoteToken'> {
  hasRemoteToken: boolean;
}

export interface BoxdEndpoint {
  execBaseUrl: string;
  windowBaseUrl: string;
  vncBaseUrl?: string;
  desktopVncBaseUrl?: string;
  token: string;
}

export interface BoxdExecRequest {
  cmd: string | string[];
  cwd?: string;
  env?: Record<string, string>;
  stdin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  id?: string;
  interactive?: boolean;
}

export interface BoxdExecResult {
  id: string;
  stdout: string;
  stderr: string;
  stdoutBase64: boolean;
  stderrBase64: boolean;
  exitCode: number;
  signal: string | null;
  timedOut: boolean;
  cancelled: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface BoxdFork {
  id: number;
  name?: string;
  port: number;
  display: string | null;
  vncToken: string | null;
  cwd: string;
  gui: boolean;
  createdAtMs: number;
}

export interface ForeverBoxStatus {
  agentId: string;
  state: 'running' | 'starting' | 'stopped' | 'error' | 'disabled';
  mode?: BoxMode;
  workspaceRoot?: string;
  hostname?: string;
  guiAvailable?: boolean;
  vncAvailable?: boolean;
  reason?: string;
  vncUrl: string;
  windows: { windowIndex: number; vncUrl: string; width?: number; height?: number }[];
  imageUpdateAvailable: boolean;
  hostVersion: string;
  hostUpdateAvailable: boolean;
  handoff: Record<string, unknown> | null;
}

export class BoxdError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BoxdError';
  }
}

export class BoxdClient implements BoxClientLike {
  constructor(
    private readonly endpoint: BoxdEndpoint,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: `Bearer ${this.endpoint.token}`,
      ...extra,
    };
  }

  private async requestJson<T>(base: string, path: string, init: RequestInit = {}): Promise<T> {
    const url = `${base.replace(/\/+$/, '')}${path}`;
    const res = await this.fetchImpl(url, {
      ...init,
      headers: {
        ...this.authHeaders(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new BoxdError(
        res.status,
        errObj?.code ?? 'internal',
        errObj?.message ?? `boxd HTTP ${res.status}`,
      );
    }
    return parsed as T;
  }

  async health(authenticated = true, timeoutMs = 2500): Promise<Record<string, unknown>> {
    const url = `${this.endpoint.execBaseUrl.replace(/\/+$/, '')}/health`;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await this.fetchImpl(url, {
        headers: authenticated ? this.authHeaders() : {},
        signal: ac.signal,
      });
      if (!res.ok) throw new BoxdError(res.status, 'unavailable', `health HTTP ${res.status}`);
      return (await res.json()) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
    }
  }

  async exec(req: BoxdExecRequest): Promise<BoxdExecResult> {
    return this.requestJson<BoxdExecResult>(this.endpoint.execBaseUrl, '/v1/exec', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  async *execStream(req: BoxdExecRequest, signal?: AbortSignal): AsyncIterable<Record<string, unknown>> {
    const url = `${this.endpoint.execBaseUrl.replace(/\/+$/, '')}/v1/exec/stream`;
    const res = await this.fetchImpl(url, {
      method: 'POST',
      headers: this.authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new BoxdError(res.status, 'internal', `exec/stream HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) yield JSON.parse(line) as Record<string, unknown>;
      }
    }
    if (buf.trim()) yield JSON.parse(buf.trim()) as Record<string, unknown>;
  }

  async cancelExec(id: string, signal: 'TERM' | 'KILL' = 'TERM'): Promise<{ ok: boolean }> {
    return this.requestJson(this.endpoint.execBaseUrl, `/v1/exec/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ signal }),
    });
  }

  async statFile(filePath: string, hash = false): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams({ path: filePath, ...(hash ? { hash: '1' } : {}) });
    return this.requestJson(this.endpoint.execBaseUrl, `/v1/files/stat?${qs}`);
  }

  async listFiles(dirPath: string, hidden = false): Promise<Record<string, unknown>> {
    const qs = new URLSearchParams({ path: dirPath, ...(hidden ? { hidden: '1' } : {}) });
    return this.requestJson(this.endpoint.execBaseUrl, `/v1/files/list?${qs}`);
  }

  async readFileChunk(filePath: string, offset = 0, length = 1048576): Promise<{
    path: string;
    offset: number;
    length: number;
    size: number;
    eof: boolean;
    data: string;
    sha256: string;
  }> {
    return this.requestJson(this.endpoint.execBaseUrl, '/v1/files/read', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, offset, length }),
    });
  }

  async writeFileChunk(params: {
    path: string;
    offset: number;
    data: string;
    sha256?: string;
    truncate?: boolean;
    mkdirs?: boolean;
    final?: boolean;
    fileSha256?: string;
  }): Promise<Record<string, unknown>> {
    const chunkSha = params.sha256 ?? sha256Hex(Buffer.from(params.data, 'base64'));
    return this.requestJson(this.endpoint.execBaseUrl, '/v1/files/write', {
      method: 'POST',
      body: JSON.stringify({ ...params, sha256: chunkSha }),
    });
  }

  async screenshot(format: 'png' | 'jpeg' = 'png', quality = 80, scale = 1): Promise<{
    bytes: Buffer;
    contentType: string;
    width: number;
    height: number;
  }> {
    const qs = new URLSearchParams({
      format,
      quality: String(quality),
      scale: String(scale),
    });
    const url = `${this.endpoint.windowBaseUrl.replace(/\/+$/, '')}/v1/screenshot?${qs}`;
    const res = await this.fetchImpl(url, { headers: this.authHeaders() });
    if (!res.ok) throw new BoxdError(res.status, 'unavailable', `screenshot HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    return {
      bytes,
      contentType: res.headers.get('content-type') ?? `image/${format}`,
      width: Number(res.headers.get('x-screen-width') ?? '1280'),
      height: Number(res.headers.get('x-screen-height') ?? '800'),
    };
  }

  async windowAction(route: string, body?: Record<string, unknown>, method?: 'GET' | 'POST'): Promise<Record<string, unknown>> {
    return this.requestJson(this.endpoint.windowBaseUrl, route, {
      method: method ?? (body ? 'POST' : 'GET'),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async screenInfo(): Promise<{ display: string; width: number; height: number }> {
    return this.requestJson<{ display: string; width: number; height: number }>(
      this.endpoint.windowBaseUrl,
      '/v1/screen',
    );
  }

  async listWindows(): Promise<{ windows: Record<string, unknown>[] }> {
    return this.requestJson<{ windows: Record<string, unknown>[] }>(this.endpoint.windowBaseUrl, '/v1/windows');
  }

  async focusWindow(id: string): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(
      this.endpoint.windowBaseUrl,
      `/v1/windows/${encodeURIComponent(id)}/focus`,
      { method: 'POST' },
    );
  }

  async mkdir(dirPath: string, parents = true): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(this.endpoint.execBaseUrl, '/v1/files/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path: dirPath, parents }),
    });
  }

  async removeFile(filePath: string, recursive = false): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(this.endpoint.execBaseUrl, '/v1/files/remove', {
      method: 'POST',
      body: JSON.stringify({ path: filePath, recursive }),
    });
  }

  async createFork(opts: { name?: string; gui?: boolean; width?: number; height?: number } = {}): Promise<BoxdFork> {
    return this.requestJson<BoxdFork>(this.endpoint.execBaseUrl, '/v1/forks', {
      method: 'POST',
      body: JSON.stringify(opts),
    });
  }

  async listForks(): Promise<{ forks: BoxdFork[] }> {
    return this.requestJson<{ forks: BoxdFork[] }>(this.endpoint.execBaseUrl, '/v1/forks');
  }

  async deleteFork(id: number, purge = false): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(
      this.endpoint.execBaseUrl,
      `/v1/forks/${id}${purge ? '?purge=1' : ''}`,
      { method: 'DELETE' },
    );
  }

  async parkFork(id: number, parked = true): Promise<BoxdFork & { parked?: boolean }> {
    return this.requestJson<BoxdFork & { parked?: boolean }>(
      this.endpoint.execBaseUrl,
      `/v1/forks/${id}/park`,
      { method: 'POST', body: JSON.stringify({ parked }) },
    );
  }

  async clipboardGet(): Promise<{ text: string }> {
    return this.requestJson<{ text: string }>(this.endpoint.windowBaseUrl, '/v1/clipboard');
  }

  async clipboardSet(text: string): Promise<{ ok: boolean }> {
    return this.requestJson<{ ok: boolean }>(this.endpoint.windowBaseUrl, '/v1/clipboard', {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  }

  async setTimezone(timezone: string): Promise<{ ok: boolean; timezone: string }> {
    return this.requestJson<{ ok: boolean; timezone: string }>(this.endpoint.execBaseUrl, '/v1/system/timezone', {
      method: 'POST',
      body: JSON.stringify({ timezone }),
    });
  }

  async doctor(): Promise<Record<string, unknown>> {
    return this.requestJson<Record<string, unknown>>(this.endpoint.execBaseUrl, '/v1/doctor');
  }
}

const VNC_TICKET_TTL_MS = 10 * 60 * 1000;

interface VncTicketEntry {
  agentId: string;
  slot: 'desktop' | 'fork';
  token: string;
  deviceId?: string;
  userId?: string;
  expiresAtMs: number;
}

export interface VncViewerRecord {
  id: string;
  agentId: string;
  slot: 'desktop' | 'fork';
  userId?: string;
  deviceId?: string;
  connectedAtMs: number;
  remoteAddr?: string;
}

export type ScreenSeatMode = 'agent' | 'user' | 'shared';

export class BoxManager {
  private readonly vncTickets = new Map<string, VncTicketEntry>();
  private readonly vncViewers = new Map<string, VncViewerRecord>();
  private readonly screenSeats = new Map<string, ScreenSeatMode>();
  private readonly bootstrappedForks = new Set<number>();
  private readonly hostClients = new Map<string, HostLocalBoxClient>();

  private async bootstrapForkDesktop(forkId: number, forkClient: BoxdClient): Promise<void> {
    if (this.bootstrappedForks.has(forkId)) return;
    this.bootstrappedForks.add(forkId);
    const script = [
      'D="${DISPLAY:-:1}"',
      '(feh --no-fehbg --bg-scale /usr/share/rokbot/wallpaper.png 2>/dev/null || xsetroot -solid "#1e293b" 2>/dev/null || true)',
      'has_tint2=0; for p in /proc/[0-9]*; do if [ "$(cat "$p/comm" 2>/dev/null)" = "tint2" ] && tr "\\0" "\\n" <"$p/environ" 2>/dev/null | grep -qx "DISPLAY=${D}"; then has_tint2=1; break; fi; done',
      'if [ "$has_tint2" = "0" ]; then nohup tint2 -c /etc/xdg/tint2/tint2rc >/tmp/tint2-"${D#:}".log 2>&1 </dev/null & fi',
    ].join('; ');
    try {
      await forkClient.exec({ cmd: ['sh', '-lc', script], timeoutMs: 4000 });
    } catch {
      this.bootstrappedForks.delete(forkId);
    }
  }

  constructor(
    private readonly db: HostDatabase,
    private readonly opts: {
      boxMode?: BoxMode;
      defaultExecUrl?: string;
      defaultWindowUrl?: string;
      defaultVncUrl?: string;
      defaultDesktopVncUrl?: string;
      defaultBoxToken?: string;
      hostWorkspaceDir?: string;
      hostAllowedRoots?: string[];
      hostFullFs?: boolean;
      hostGuiEnabled?: boolean;
      hostVncUrl?: string;
      hostVersion?: string;
    } = {},
  ) {}

  private static normalizeMode(raw: unknown): BoxMode | null {
    if (typeof raw !== 'string') return null;
    const v = raw.trim().toLowerCase();
    if (v === 'remote' || v === 'host' || v === 'none') return v;
    if (v === 'disabled' || v === 'off' || v === 'no-box' || v === 'nobox') return 'none';
    if (v === 'local' || v === 'self') return 'host';
    return null;
  }

  getConfig(): BoxRuntimeConfig {
    const stored = this.db.getJsonScope<Partial<BoxRuntimeConfig> | null>('box_config', null) ?? {};
    const envMode = BoxManager.normalizeMode(process.env.ROKBOT_BOX_MODE);
    const storedMode = BoxManager.normalizeMode(stored.mode);
    const optMode = BoxManager.normalizeMode(this.opts.boxMode);
    const mode: BoxMode = storedMode ?? optMode ?? envMode ?? 'remote';

    const envRoots = (process.env.ROKBOT_HOST_BOX_ROOTS ?? '')
      .split(path.delimiter)
      .map((s) => s.trim())
      .filter(Boolean);
    const hostAllowedRoots = Array.isArray(stored.hostAllowedRoots)
      ? stored.hostAllowedRoots.map(String).filter(Boolean)
      : this.opts.hostAllowedRoots ?? envRoots;

    const envFullFs = process.env.ROKBOT_HOST_BOX_FULL_FS === '1' || process.env.ROKBOT_HOST_BOX_FULL_FS === 'true';
    const envGuiRaw = (process.env.ROKBOT_HOST_BOX_GUI ?? '').trim().toLowerCase();
    const envGuiEnabled = envGuiRaw ? envGuiRaw !== '0' && envGuiRaw !== 'false' && envGuiRaw !== 'off' : true;

    return {
      mode,
      remoteExecUrl: typeof stored.remoteExecUrl === 'string'
        ? stored.remoteExecUrl
        : (this.opts.defaultExecUrl ?? process.env.ROKBOT_BOX_EXEC_URL ?? ''),
      remoteWindowUrl: typeof stored.remoteWindowUrl === 'string'
        ? stored.remoteWindowUrl
        : (this.opts.defaultWindowUrl ?? process.env.ROKBOT_BOX_WINDOW_URL ?? ''),
      remoteVncUrl: typeof stored.remoteVncUrl === 'string'
        ? stored.remoteVncUrl
        : (this.opts.defaultVncUrl ?? process.env.ROKBOT_BOX_VNC_URL ?? process.env.ROKBOT_BOX_NOVNC_URL ?? ''),
      remoteDesktopVncUrl: typeof stored.remoteDesktopVncUrl === 'string'
        ? stored.remoteDesktopVncUrl
        : (this.opts.defaultDesktopVncUrl ?? process.env.ROKBOT_BOX_DESKTOP_VNC_URL ?? ''),
      remoteToken: typeof stored.remoteToken === 'string'
        ? stored.remoteToken
        : (this.opts.defaultBoxToken ?? process.env.ROKBOT_BOX_TOKEN ?? ''),
      hostWorkspaceDir: (typeof stored.hostWorkspaceDir === 'string' && stored.hostWorkspaceDir.trim())
        ? stored.hostWorkspaceDir.trim()
        : (this.opts.hostWorkspaceDir || process.env.ROKBOT_HOST_BOX_WORKSPACE || path.join(this.db.dataDir, 'host-workspace')),
      hostAllowedRoots,
      hostFullFs: typeof stored.hostFullFs === 'boolean'
        ? stored.hostFullFs
        : (this.opts.hostFullFs ?? envFullFs),
      hostGuiEnabled: typeof stored.hostGuiEnabled === 'boolean'
        ? stored.hostGuiEnabled
        : (this.opts.hostGuiEnabled ?? envGuiEnabled),
      hostVncUrl: typeof stored.hostVncUrl === 'string'
        ? stored.hostVncUrl.trim()
        : (this.opts.hostVncUrl ?? process.env.ROKBOT_HOST_BOX_VNC_URL ?? '').trim(),
    };
  }

  getPublicConfig(): PublicBoxRuntimeConfig {
    const { remoteToken, ...rest } = this.getConfig();
    return {
      ...rest,
      hasRemoteToken: Boolean(remoteToken),
    };
  }

  updateConfig(patch: Partial<BoxRuntimeConfig>): BoxRuntimeConfig {
    const current = this.getConfig();
    const nextMode = patch.mode !== undefined ? BoxManager.normalizeMode(patch.mode) : current.mode;
    if (!nextMode) {
      throw new HttpError(400, 'Invalid box mode (expected remote, host, or none)');
    }
    const nextToken =
      typeof patch.remoteToken === 'string' &&
      patch.remoteToken.trim() !== '' &&
      patch.remoteToken.trim() !== '••••••••'
        ? patch.remoteToken
        : current.remoteToken;

    const next: BoxRuntimeConfig = {
      mode: nextMode,
      remoteExecUrl: typeof patch.remoteExecUrl === 'string' ? patch.remoteExecUrl.trim() : current.remoteExecUrl,
      remoteWindowUrl: typeof patch.remoteWindowUrl === 'string' ? patch.remoteWindowUrl.trim() : current.remoteWindowUrl,
      remoteVncUrl: typeof patch.remoteVncUrl === 'string' ? patch.remoteVncUrl.trim() : current.remoteVncUrl,
      remoteDesktopVncUrl:
        typeof patch.remoteDesktopVncUrl === 'string' ? patch.remoteDesktopVncUrl.trim() : current.remoteDesktopVncUrl,
      remoteToken: nextToken,
      hostWorkspaceDir:
        typeof patch.hostWorkspaceDir === 'string' && patch.hostWorkspaceDir.trim()
          ? patch.hostWorkspaceDir.trim()
          : current.hostWorkspaceDir,
      hostAllowedRoots: Array.isArray(patch.hostAllowedRoots)
        ? patch.hostAllowedRoots.map((s) => String(s).trim()).filter(Boolean)
        : current.hostAllowedRoots,
      hostFullFs: typeof patch.hostFullFs === 'boolean' ? patch.hostFullFs : current.hostFullFs,
      hostGuiEnabled: typeof patch.hostGuiEnabled === 'boolean' ? patch.hostGuiEnabled : current.hostGuiEnabled,
      hostVncUrl: typeof patch.hostVncUrl === 'string' ? patch.hostVncUrl.trim() : current.hostVncUrl,
    };

    this.db.setJsonScope('box_config', next);
    this.hostClients.clear();
    return next;
  }

  getMode(): BoxMode {
    return this.getConfig().mode;
  }

  isBoxDisabled(): boolean {
    return this.getMode() === 'none';
  }

  isHostMode(): boolean {
    return this.getMode() === 'host';
  }

  private getOrCreateHostClient(agentId: string): HostLocalBoxClient {
    const existing = this.hostClients.get(agentId);
    if (existing) return existing;
    const cfg = this.getConfig();
    const workspaceRoot = path.resolve(cfg.hostWorkspaceDir);
    const agentHomeDir = path.join(this.db.agentsDir, agentId, 'host-home');
    const client = new HostLocalBoxClient({
      agentId,
      workspaceRoot,
      agentHomeDir,
      allowedRoots: cfg.hostAllowedRoots,
      fullFs: cfg.hostFullFs,
      guiEnabled: cfg.hostGuiEnabled,
      vncAvailable: Boolean(cfg.hostVncUrl),
      blockedPaths: [],
      hostDataDir: this.db.dataDir,
    });
    this.hostClients.set(agentId, client);
    return client;
  }

  getDefaultEndpoint(): BoxdEndpoint | null {
    const cfg = this.getConfig();
    if (cfg.mode !== 'remote') return null;
    const execUrl = cfg.remoteExecUrl;
    const windowUrl = cfg.remoteWindowUrl;
    const token = cfg.remoteToken;
    if (!execUrl) return null;
    const derivedWindow =
      windowUrl ||
      (/:1337(\/|$)/.test(execUrl) ? execUrl.replace(/:1337(\/|$)/, ':1339$1') : execUrl);
    const derivedVnc =
      cfg.remoteVncUrl ||
      (/:1337(\/|$)/.test(execUrl) ? execUrl.replace(/:1337(\/|$)/, ':6081$1') : '');
    const derivedDesktopVnc = cfg.remoteDesktopVncUrl || '';
    return {
      execBaseUrl: execUrl,
      windowBaseUrl: derivedWindow,
      vncBaseUrl: derivedVnc,
      ...(derivedDesktopVnc ? { desktopVncBaseUrl: derivedDesktopVnc } : {}),
      token,
    };
  }

  getClientForAgent(agentId: string): BoxClientLike | null {
    const mode = this.getMode();
    if (mode === 'none') return null;
    if (mode === 'host') return this.getOrCreateHostClient(agentId);
    const row = this.db.db.prepare('SELECT * FROM boxes WHERE agent_id = ?').get(agentId) as
      | Record<string, unknown>
      | undefined;
    if (row && String(row.exec_url) && String(row.exec_url) !== 'host://local') {
      const def = this.getDefaultEndpoint();
      const cfg = this.getConfig();
      return new BoxdClient({
        execBaseUrl: String(row.exec_url),
        windowBaseUrl: String(row.gui_url || String(row.exec_url).replace(':1337', ':1339')),
        vncBaseUrl: String(row.vnc_url || def?.vncBaseUrl || String(row.exec_url).replace(':1337', ':6081')),
        ...(def?.desktopVncBaseUrl ? { desktopVncBaseUrl: def.desktopVncBaseUrl } : {}),
        token: String(row.token || cfg.remoteToken || ''),
      });
    }
    const def = this.getDefaultEndpoint();
    return def ? new BoxdClient(def) : null;
  }

  private pruneExpiredVncTickets(now = Date.now()): void {
    for (const [k, entry] of this.vncTickets) {
      if (entry.expiresAtMs <= now) {
        this.vncTickets.delete(k);
      }
    }
  }

  issueVncTicket(
    agentId: string,
    slot: 'desktop' | 'fork' = 'desktop',
    vncToken = '1',
    binding?: { deviceId?: string; userId?: string },
  ): string {
    this.pruneExpiredVncTickets();
    const ticket = newToken();
    this.vncTickets.set(ticket, {
      agentId,
      slot,
      token: vncToken,
      ...(binding?.deviceId ? { deviceId: binding.deviceId } : {}),
      ...(binding?.userId ? { userId: binding.userId } : {}),
      expiresAtMs: Date.now() + VNC_TICKET_TTL_MS,
    });
    return ticket;
  }

  validateVncTicket(
    ticket: string | null | undefined,
  ): { agentId: string; slot: 'desktop' | 'fork'; token: string; userId?: string; deviceId?: string } | null {
    if (!ticket) return null;
    const now = Date.now();
    this.pruneExpiredVncTickets(now);
    const entry = this.vncTickets.get(ticket);
    if (!entry) return null;
    if (entry.expiresAtMs <= now) {
      this.vncTickets.delete(ticket);
      return null;
    }
    entry.expiresAtMs = now + VNC_TICKET_TTL_MS;
    return {
      agentId: entry.agentId,
      slot: entry.slot,
      token: entry.token,
      ...(entry.userId ? { userId: entry.userId } : {}),
      ...(entry.deviceId ? { deviceId: entry.deviceId } : {}),
    };
  }

  revokeTicketsForDevice(deviceId: string): number {
    let removed = 0;
    for (const [k, v] of this.vncTickets) {
      if (v.deviceId === deviceId) {
        this.vncTickets.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  revokeTicketsForUser(userId: string): number {
    let removed = 0;
    for (const [k, v] of this.vncTickets) {
      if (v.userId === userId) {
        this.vncTickets.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  registerVncViewer(rec: VncViewerRecord): void {
    this.vncViewers.set(rec.id, rec);
  }

  unregisterVncViewer(id: string): void {
    this.vncViewers.delete(id);
  }

  listVncViewers(): VncViewerRecord[] {
    return [...this.vncViewers.values()];
  }

  getScreenSeat(agentId: string): ScreenSeatMode {
    return this.screenSeats.get(agentId) ?? 'agent';
  }

  setScreenSeat(agentId: string, seat: ScreenSeatMode): ScreenSeatMode {
    this.screenSeats.set(agentId, seat);
    return seat;
  }

  private buildVncUrl(ticket: string, slot: 'desktop' | 'fork' = 'desktop', vncToken?: string): string {
    const wsPath =
      slot === 'fork' && vncToken
        ? `vnc/${slot}/websockify?ticket=${encodeURIComponent(ticket)}&token=${encodeURIComponent(vncToken)}`
        : `vnc/${slot}/websockify?ticket=${encodeURIComponent(ticket)}`;
    return `/vnc/${slot}/vnc.html?path=${encodeURIComponent(wsPath)}&autoconnect=true&resize=scale`;
  }

  async getStatus(agentId: string, binding?: { deviceId?: string; userId?: string }): Promise<ForeverBoxStatus> {
    const mode = this.getMode();
    const hostVersion = this.opts.hostVersion ?? '0.0.0';
    if (mode === 'none') {
      return {
        agentId,
        state: 'disabled',
        mode: 'none',
        guiAvailable: false,
        vncAvailable: false,
        reason: 'Box is disabled on this Host (mode=none)',
        vncUrl: '',
        windows: [],
        imageUpdateAvailable: false,
        hostVersion,
        hostUpdateAvailable: false,
        handoff: null,
      };
    }

    if (mode === 'host') {
      const cfg = this.getConfig();
      const client = this.getOrCreateHostClient(agentId);
      const gui = client.getGuiCapability();
      const vncAvailable = Boolean(cfg.hostVncUrl);
      const ticket = vncAvailable ? this.issueVncTicket(agentId, 'desktop', '1', binding) : '';
      const vncUrl = vncAvailable ? this.buildVncUrl(ticket, 'desktop') : '';
      const row = this.db.db.prepare('SELECT handoff_json FROM boxes WHERE agent_id = ?').get(agentId) as
        | { handoff_json?: string | null }
        | undefined;
      return {
        agentId,
        state: 'running',
        mode: 'host',
        workspaceRoot: client.getWorkspaceRoot(),
        hostname: os.hostname(),
        guiAvailable: gui.available,
        vncAvailable,
        vncUrl,
        windows: vncAvailable ? [{ windowIndex: 1, vncUrl, width: 1280, height: 800 }] : [],
        imageUpdateAvailable: false,
        hostVersion: this.opts.hostVersion ?? '0.0.0',
        hostUpdateAvailable: false,
        handoff: row?.handoff_json ? (JSON.parse(String(row.handoff_json)) as Record<string, unknown>) : null,
      };
    }

    const row = this.db.db.prepare('SELECT * FROM boxes WHERE agent_id = ?').get(agentId) as
      | Record<string, unknown>
      | undefined;
    const slot: 'desktop' | 'fork' = row?.fork_id ? 'fork' : 'desktop';
    const vncToken = row?.vnc_token ? String(row.vnc_token) : '1';
    const ticket = this.issueVncTicket(agentId, slot, vncToken, binding);
    const vncUrl = this.buildVncUrl(ticket, slot, slot === 'fork' ? vncToken : undefined);

    const client = this.getClientForAgent(agentId);
    let state: ForeverBoxStatus['state'] = (row?.state as ForeverBoxStatus['state']) ?? 'stopped';
    if (client) {
      try {
        const h = await client.health(false, 2500);
        state = h.ready ? 'running' : 'starting';
        if (state === 'running' && row?.fork_id && client instanceof BoxdClient) {
          void this.bootstrapForkDesktop(Number(row.fork_id), client);
        }
      } catch {
        state = row?.state === 'running' ? 'error' : 'stopped';
      }
    }

    return {
      agentId,
      state,
      mode: 'remote',
      vncAvailable: Boolean(this.getRemoteVncOrigin(slot)),
      vncUrl,
      windows: [{ windowIndex: 1, vncUrl, width: 1280, height: 800 }],
      imageUpdateAvailable: false,
      hostVersion: this.opts.hostVersion ?? '0.0.0',
      hostUpdateAvailable: false,
      handoff: row?.handoff_json ? (JSON.parse(String(row.handoff_json)) as Record<string, unknown>) : null,
    };
  }

  async ensureBox(agentId: string, binding?: { deviceId?: string; userId?: string }): Promise<ForeverBoxStatus> {
    const mode = this.getMode();
    const hostVersion = this.opts.hostVersion ?? '0.0.0';
    if (mode === 'none') {
      return {
        agentId,
        state: 'disabled',
        mode: 'none',
        guiAvailable: false,
        vncAvailable: false,
        reason: 'Box is disabled on this Host (mode=none)',
        vncUrl: '',
        windows: [],
        imageUpdateAvailable: false,
        hostVersion,
        hostUpdateAvailable: false,
        handoff: null,
      };
    }

    const now = Date.now();
    const existing = this.db.db.prepare('SELECT * FROM boxes WHERE agent_id = ?').get(agentId) as
      | Record<string, unknown>
      | undefined;

    if (mode === 'host') {
      const cfg = this.getConfig();
      const client = this.getOrCreateHostClient(agentId);
      const workspaceRoot = client.getWorkspaceRoot();
      const gui = client.getGuiCapability();
      const vncAvailable = Boolean(cfg.hostVncUrl);
      this.db.db
        .prepare(
          `INSERT INTO boxes (id, agent_id, name, exec_url, gui_url, vnc_url, token, state, fork_id, fork_port, vnc_token, handoff_json, updated_at_ms)
           VALUES (?, ?, ?, 'host://local', 'host://local', ?, '', 'running', NULL, NULL, '1', NULL, ?)
           ON CONFLICT(agent_id) DO UPDATE SET
             exec_url = 'host://local',
             gui_url = 'host://local',
             vnc_url = excluded.vnc_url,
             token = '',
             state = 'running',
             fork_id = NULL,
             fork_port = NULL,
             vnc_token = '1',
             updated_at_ms = excluded.updated_at_ms`,
        )
        .run(existing?.id ? String(existing.id) : uuid(), agentId, `host-${agentId}`, cfg.hostVncUrl, now);

      const ticket = vncAvailable ? this.issueVncTicket(agentId, 'desktop', '1', binding) : '';
      const vncUrl = vncAvailable ? this.buildVncUrl(ticket, 'desktop') : '';
      return {
        agentId,
        state: 'running',
        mode: 'host',
        workspaceRoot,
        hostname: os.hostname(),
        guiAvailable: gui.available,
        vncAvailable,
        vncUrl,
        windows: vncAvailable ? [{ windowIndex: 1, vncUrl, width: 1280, height: 800 }] : [],
        imageUpdateAvailable: false,
        hostVersion: this.opts.hostVersion ?? '0.0.0',
        hostUpdateAvailable: false,
        handoff: existing?.handoff_json ? (JSON.parse(String(existing.handoff_json)) as Record<string, unknown>) : null,
      };
    }

    const def = this.getDefaultEndpoint();

    let state: ForeverBoxStatus['state'] = 'running';
    let execUrl = def?.execBaseUrl ?? '';
    let guiUrl = def?.windowBaseUrl ?? '';
    const vncUrlBase = def?.vncBaseUrl ?? '';
    let forkId: number | null = existing?.fork_id ? Number(existing.fork_id) : null;
    let forkPort: number | null = existing?.fork_port ? Number(existing.fork_port) : null;
    let vncToken: string | null = existing?.vnc_token ? String(existing.vnc_token) : '1';

    if (def) {
      const client = new BoxdClient(def);
      try {
        await client.health(false, 2500);
        if (agentId !== 'main' && forkId && existing?.exec_url && String(existing.exec_url) !== def.execBaseUrl) {
          const existingForkExec = String(existing.exec_url);
          const existingForkGui = String(existing.gui_url || existingForkExec);
          try {
            const forkClient = new BoxdClient({
              execBaseUrl: existingForkExec,
              windowBaseUrl: existingForkGui,
              token: def.token,
            });
            await forkClient.health(false, 1500);
            execUrl = existingForkExec;
            guiUrl = existingForkGui;
            await this.bootstrapForkDesktop(forkId, forkClient);
          } catch {
            this.bootstrappedForks.delete(forkId);
            forkId = null;
            forkPort = null;
            vncToken = '1';
          }
        }
        // Create an isolated fork for non-main bots if boxd supports forks and fork port is reachable
        if (agentId !== 'main' && !forkId) {
          try {
            const fork = await client.createFork({ name: agentId, gui: true });
            const u = new URL(def.execBaseUrl);
            u.port = String(fork.port);
            const forkExecUrl = u.toString().replace(/\/+$/, '');
            try {
              const newForkClient = new BoxdClient({
                execBaseUrl: forkExecUrl,
                windowBaseUrl: forkExecUrl,
                token: def.token,
              });
              await newForkClient.health(false, 1500);
              forkId = fork.id;
              forkPort = fork.port;
              vncToken = fork.vncToken ?? String(10 + fork.id);
              execUrl = forkExecUrl;
              guiUrl = forkExecUrl;
              await this.bootstrapForkDesktop(fork.id, newForkClient);
            } catch {
              // Fork port (e.g. 14001) isn't published to Host — fall back cleanly to desktop slot
              try {
                await client.deleteFork(fork.id, true);
              } catch {
                // ignore cleanup failure
              }
              forkId = null;
              forkPort = null;
              vncToken = '1';
              execUrl = def.execBaseUrl;
              guiUrl = def.windowBaseUrl;
            }
          } catch {
            // Fall back to main box if fork creation fails or limit reached
          }
        }
        state = 'running';
      } catch {
        state = 'error';
      }
    } else {
      // Built-in local virtual box state when no external boxd daemon is attached
      state = 'running';
    }

    this.db.db
      .prepare(
        `INSERT INTO boxes (id, agent_id, name, exec_url, gui_url, vnc_url, token, state, fork_id, fork_port, vnc_token, handoff_json, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
         ON CONFLICT(agent_id) DO UPDATE SET
           exec_url = excluded.exec_url,
           gui_url = excluded.gui_url,
           vnc_url = excluded.vnc_url,
           token = excluded.token,
           state = excluded.state,
           fork_id = excluded.fork_id,
           fork_port = excluded.fork_port,
           vnc_token = excluded.vnc_token,
           updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        existing?.id ? String(existing.id) : uuid(),
        agentId,
        `box-${agentId}`,
        execUrl,
        guiUrl,
        vncUrlBase,
        def?.token ?? '',
        state,
        forkId,
        forkPort,
        vncToken,
        now,
      );

    const slot: 'desktop' | 'fork' = forkId ? 'fork' : 'desktop';
    const ticket = this.issueVncTicket(agentId, slot, vncToken ?? '1', binding);
    const vncUrl = this.buildVncUrl(ticket, slot, slot === 'fork' ? (vncToken ?? undefined) : undefined);

    return {
      agentId,
      state,
      mode: 'remote',
      vncAvailable: Boolean(this.getRemoteVncOrigin(slot)),
      vncUrl,
      windows: [{ windowIndex: 1, vncUrl, width: 1280, height: 800 }],
      imageUpdateAvailable: false,
      hostVersion: this.opts.hostVersion ?? '0.0.0',
      hostUpdateAvailable: false,
      handoff: existing?.handoff_json ? (JSON.parse(String(existing.handoff_json)) as Record<string, unknown>) : null,
    };
  }

  setHandoff(agentId: string, handoff: Record<string, unknown> | null): void {
    const existing = this.db.db.prepare('SELECT id FROM boxes WHERE agent_id = ?').get(agentId);
    if (!existing) {
      this.db.db
        .prepare(
          'INSERT INTO boxes (id, agent_id, name, state, handoff_json, updated_at_ms) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(uuid(), agentId, `box-${agentId}`, 'running', handoff ? JSON.stringify(handoff) : null, Date.now());
    } else {
      this.db.db
        .prepare('UPDATE boxes SET handoff_json = ?, updated_at_ms = ? WHERE agent_id = ?')
        .run(handoff ? JSON.stringify(handoff) : null, Date.now(), agentId);
    }
  }

  listBoxes(): Record<string, unknown>[] {
    return this.db.db.prepare('SELECT * FROM boxes ORDER BY updated_at_ms DESC').all() as Record<string, unknown>[];
  }

  getRemoteVncOrigin(slot: 'desktop' | 'fork'): string | null {
    const cfg = this.getConfig();
    if (cfg.mode === 'none') return null;
    if (cfg.mode === 'host') {
      return cfg.hostVncUrl ? cfg.hostVncUrl.replace(/\/+$/, '') : null;
    }
    const def = this.getDefaultEndpoint();
    if (slot === 'desktop') {
      const explicitDesktop =
        def?.desktopVncBaseUrl ?? cfg.remoteDesktopVncUrl ?? '';
      if (explicitDesktop) return explicitDesktop.replace(/\/+$/, '');
      if (!def?.vncBaseUrl) return null;
      try {
        const u = new URL(def.vncBaseUrl);
        if (u.port === '6081') {
          u.port = '6080';
        } else if (u.port === '16081') {
          u.port = '16080';
        } else if (u.port) {
          const p = Number(u.port);
          if (Number.isFinite(p) && p > 1) {
            u.port = String(p - 1);
          }
        }
        return u.toString().replace(/\/+$/, '');
      } catch {
        return def.vncBaseUrl.replace(/:6081(\/|$)/, ':6080$1').replace(/:16081(\/|$)/, ':16080$1');
      }
    }
    return def?.vncBaseUrl ? def.vncBaseUrl.replace(/\/+$/, '') : null;
  }

  async doctor(agentId = 'main'): Promise<Record<string, unknown>> {
    const mode = this.getMode();
    if (mode === 'none') {
      return {
        ok: true,
        mode: 'none',
        message: 'Box is disabled on this Host (mode=none). Cloud computer tools are hidden.',
      };
    }
    if (mode === 'host') {
      return this.getOrCreateHostClient(agentId).doctor();
    }
    const client = this.getClientForAgent(agentId);
    if (!client) {
      return {
        ok: false,
        mode: 'remote',
        error: 'Remote boxd is not configured (set ROKBOT_BOX_EXEC_URL or switch to host/none mode).',
      };
    }
    try {
      const health = await client.health(true, 3000);
      return { ok: true, mode: 'remote', health, vncOrigin: this.getRemoteVncOrigin('desktop') };
    } catch (err) {
      return {
        ok: false,
        mode: 'remote',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  assertBoxToken(token: string | undefined): void {
    if (!token) throw new HttpError(401, 'missing box token');
  }

  async syncTimezone(agentId: string, timezone: string): Promise<{ ok: boolean; timezone: string }> {
    const client = this.getClientForAgent(agentId);
    if (!client) return { ok: true, timezone };
    return client.setTimezone(timezone);
  }

  async parkFork(
    agentId: string,
    parked = true,
  ): Promise<(BoxdFork & { parked?: boolean }) | { ok: boolean; parked: boolean }> {
    const row = this.db.db.prepare('SELECT fork_id FROM boxes WHERE agent_id = ?').get(agentId) as
      | { fork_id?: number | null }
      | undefined;
    const client = this.getClientForAgent(agentId);
    if (!client || !row?.fork_id) {
      return { ok: true, parked: false };
    }
    return client.parkFork(Number(row.fork_id), parked);
  }
}
