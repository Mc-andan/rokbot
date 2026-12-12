import crypto from 'node:crypto';
import type {
  DesktopAccount,
  DesktopPairRequest,
  DesktopPlatform,
  HostConnectionState,
  HostEvent,
  HostRequest,
  HostResponse,
  HostRpcError,
} from '../shared/desktop-bridge.js';
import type { CredentialStore } from './credential-store.js';

export interface HostSseFrame {
  id?: string;
  event?: string;
  data: string;
  retry?: number;
}

export interface HostBridgeOptions {
  store: CredentialStore;
  platform: DesktopPlatform;
  clientDeviceId: string;
  bundleId?: string;
  clientVersion?: string;
  fetchImpl?: typeof fetch;
  sleepFn?: (ms: number, signal: AbortSignal) => Promise<void>;
  onConnectionChange?: (state: HostConnectionState) => void;
  onEvent?: (stream: 'events' | 'notifications', event: HostEvent) => void;
  onAuthInvalid?: (accountId: string) => void;
}

export function normalizeGatewayUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  const u = new URL(trimmed);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported gateway protocol: ${u.protocol}`);
  }
  return u.origin;
}

export function normalizePairingKey(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]+/g, '');
}

export class HostBridgeError extends Error implements HostRpcError {
  readonly status: number;
  readonly body?: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'HostBridgeError';
    this.status = status;
    this.body = body;
  }
}

export function buildRpcError(status: number, body: unknown, fallbackMessage: string): HostBridgeError {
  let message = fallbackMessage;
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    if (typeof obj.error === 'string' && obj.error.trim()) {
      message = obj.error;
    } else if (obj.error && typeof obj.error === 'object') {
      const nested = (obj.error as Record<string, unknown>).error;
      if (typeof nested === 'string' && nested.trim()) {
        message = nested;
      }
    } else if (typeof obj.message === 'string' && obj.message.trim()) {
      message = obj.message;
    }
  }
  return new HostBridgeError(status, message, body);
}

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function defaultClientKind(platform: DesktopPlatform): string {
  if (platform === 'darwin') return 'mac';
  if (platform === 'win32') return 'windows';
  return 'linux';
}

class ManagedSseStream {
  readonly stream: 'events' | 'notifications';
  private readonly getTarget: () => Promise<{ url: string; token: string; accountId: string } | null>;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepFn: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly onEvent: (e: HostEvent) => void;
  private readonly onState: (s: HostConnectionState) => void;
  private readonly onUnauthorized: (accountId: string) => void;
  private readonly extraHeaders: Record<string, string>;
  private lastEventId: string | undefined;
  private baseRetryMs = 1000;
  private readonly maxRetryMs = 30_000;
  private readonly silenceTimeoutMs = 45_000;
  private readonly healthyResetMs = 60_000;
  private controller: AbortController | null = null;
  private attemptController: AbortController | null = null;
  private running = false;

  constructor(opts: {
    stream: 'events' | 'notifications';
    extraHeaders?: Record<string, string>;
    getTarget: () => Promise<{ url: string; token: string; accountId: string } | null>;
    fetchImpl: typeof fetch;
    sleepFn: (ms: number, signal: AbortSignal) => Promise<void>;
    onEvent: (e: HostEvent) => void;
    onState: (s: HostConnectionState) => void;
    onUnauthorized: (accountId: string) => void;
  }) {
    this.stream = opts.stream;
    this.extraHeaders = opts.extraHeaders ?? {};
    this.getTarget = opts.getTarget;
    this.fetchImpl = opts.fetchImpl;
    this.sleepFn = opts.sleepFn;
    this.onEvent = opts.onEvent;
    this.onState = opts.onState;
    this.onUnauthorized = opts.onUnauthorized;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.controller = new AbortController();
    void this.loop(this.controller.signal);
  }

  restart(): void {
    if (!this.running) return;
    this.attemptController?.abort();
  }

  stop(): void {
    this.running = false;
    this.attemptController?.abort();
    this.controller?.abort();
    this.controller = null;
    this.attemptController = null;
    this.onState({ stream: this.stream, state: 'closed' });
  }

  private async loop(outerSignal: AbortSignal): Promise<void> {
    let attempt = 0;
    while (!outerSignal.aborted) {
      const target = await this.getTarget();
      if (!target) {
        this.onState({ stream: this.stream, state: 'closed' });
        await this.sleepFn(1500, outerSignal);
        continue;
      }

      this.attemptController = new AbortController();
      const attemptSignal = this.attemptController.signal;
      const onOuterAbort = () => this.attemptController?.abort();
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });

      const openedAt = Date.now();
      let silenceTimer: ReturnType<typeof setTimeout> | null = null;
      const resetSilenceTimer = () => {
        if (silenceTimer) clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => {
          this.attemptController?.abort();
        }, this.silenceTimeoutMs);
      };

      try {
        this.onState({ stream: this.stream, state: 'connecting' });
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${target.token}`,
          'x-sand-slim-avatars': '1',
          ...this.extraHeaders,
        };
        if (this.lastEventId) {
          headers['Last-Event-ID'] = this.lastEventId;
        }

        const res = await this.fetchImpl(target.url, {
          method: 'GET',
          headers,
          signal: attemptSignal,
        });

        if (res.status === 401) {
          this.onUnauthorized(target.accountId);
          this.onState({ stream: this.stream, state: 'closed' });
          break;
        }
        if (!res.ok || !res.body) {
          throw new Error(`SSE HTTP ${res.status}`);
        }

        this.onState({ stream: this.stream, state: 'open' });
        resetSilenceTimer();

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let curId: string | undefined;
        let curEvent: string | undefined;
        let curData: string[] = [];

        const dispatchFrame = () => {
          if (curData.length === 0 && curId === undefined && curEvent === undefined) return;
          const dataStr = curData.join('\n');
          if (curId !== undefined) this.lastEventId = curId;
          if (dataStr) {
            try {
              const parsed = JSON.parse(dataStr) as Record<string, unknown>;
              if (this.stream === 'events' && parsed && typeof parsed === 'object' && 'channel' in parsed) {
                this.onEvent({
                  id: curId,
                  channel: typeof parsed.channel === 'string' ? parsed.channel : undefined,
                  event: curEvent,
                  payload: parsed.payload,
                });
              } else {
                this.onEvent({
                  id: curId,
                  event: curEvent,
                  payload: parsed,
                });
              }
            } catch {
              this.onEvent({ id: curId, event: curEvent, payload: dataStr });
            }
          }
          curId = undefined;
          curEvent = undefined;
          curData = [];
        };

        while (!attemptSignal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          resetSilenceTimer();
          if (Date.now() - openedAt >= this.healthyResetMs) {
            attempt = 0;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            if (line === '') {
              dispatchFrame();
              continue;
            }
            if (line.startsWith(':')) {
              // Keepalive comment resets silence timer via read() above.
              continue;
            }
            const colon = line.indexOf(':');
            const field = colon === -1 ? line : line.slice(0, colon);
            let val = colon === -1 ? '' : line.slice(colon + 1);
            if (val.startsWith(' ')) val = val.slice(1);

            if (field === 'id' && !val.includes('\0')) {
              curId = val;
            } else if (field === 'event') {
              curEvent = val;
            } else if (field === 'data') {
              curData.push(val);
            } else if (field === 'retry') {
              const ms = Number(val);
              if (Number.isInteger(ms) && ms > 0) {
                this.baseRetryMs = ms;
              }
            }
          }
        }
      } catch {
        // Reconnect below unless aborted by stop().
      } finally {
        if (silenceTimer) clearTimeout(silenceTimer);
        outerSignal.removeEventListener('abort', onOuterAbort);
        this.attemptController = null;
      }

      if (outerSignal.aborted) break;

      if (Date.now() - openedAt >= this.healthyResetMs) {
        attempt = 0;
      }
      const cap = Math.min(this.maxRetryMs, this.baseRetryMs * Math.pow(2, attempt));
      const delayMs = Math.max(100, Math.floor(Math.random() * cap));
      attempt += 1;
      this.onState({ stream: this.stream, state: 'connecting', retryInMs: delayMs });
      await this.sleepFn(delayMs, outerSignal);
    }
  }
}

/**
 * Main-process Host bridge: performs pairing, attaches Bearer tokens from `CredentialStore`,
 * proxies `/api/*` and `/local/*`, and owns SSE stream lifecycles.
 */
export class HostBridge {
  private readonly store: CredentialStore;
  private readonly platform: DesktopPlatform;
  private readonly clientDeviceId: string;
  private readonly bundleId: string;
  private readonly clientVersion: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepFn: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly onConnectionChange?: (state: HostConnectionState) => void;
  private readonly onEvent?: (stream: 'events' | 'notifications', event: HostEvent) => void;
  private readonly onAuthInvalid?: (accountId: string) => void;
  private readonly streams = new Map<'events' | 'notifications', ManagedSseStream>();
  private subscribedChannels = new Set<string>();
  private foreground = true;

  constructor(options: HostBridgeOptions) {
    this.store = options.store;
    this.platform = options.platform;
    this.clientDeviceId = options.clientDeviceId;
    this.bundleId = options.bundleId ?? 'dev.rokbot.app';
    this.clientVersion = options.clientVersion ?? '0.1.0';
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.onConnectionChange = options.onConnectionChange;
    this.onEvent = options.onEvent;
    this.onAuthInvalid = options.onAuthInvalid;
  }

  setForeground(focused: boolean): void {
    this.foreground = focused;
  }

  async pair(req: DesktopPairRequest): Promise<DesktopAccount> {
    const gatewayUrl = normalizeGatewayUrl(req.gatewayUrl);
    const hasKey = typeof req.pairingKey === 'string' && req.pairingKey.trim().length > 0;
    const hasPass = typeof req.password === 'string' && req.password.length > 0;
    if (hasKey === hasPass) {
      throw buildRpcError(400, { error: 'Provide either pairingKey or password' }, 'Provide either pairingKey or password');
    }

    const body: Record<string, unknown> = {
      deviceName: req.deviceName?.trim() || `RokBot Desktop (${this.platform})`,
      platform: 'desktop',
      clientKind: defaultClientKind(this.platform),
      clientDeviceId: this.clientDeviceId,
      bundleId: this.bundleId,
    };

    if (hasKey) {
      body.pairingKey = normalizePairingKey(req.pairingKey!);
    } else {
      body.password = req.password;
      if (req.username?.trim()) {
        body.username = req.username.trim();
      }
    }

    const res = await this.fetchImpl(`${gatewayUrl}/connect/pair`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-rokbot-client': `rokbot-desktop/${this.clientVersion}`,
      },
      body: JSON.stringify(body),
    });

    const parsed = await res.json().catch(() => null);
    if (!res.ok) {
      throw buildRpcError(res.status, parsed, `Pairing failed (${res.status})`);
    }

    const reply = parsed as {
      deviceId: string;
      token: string;
      gatewayUrl?: string;
      user?: { id: string; username: string; displayName: string; role: 'admin' | 'member' } | null;
    };
    const canonicalGateway = normalizeGatewayUrl(reply.gatewayUrl || gatewayUrl);
    const hostLabel = new URL(canonicalGateway).host;
    const label = reply.user?.displayName ? `${reply.user.displayName} @ ${hostLabel}` : hostLabel;

    const account = await this.store.upsertAccount({
      gatewayUrl: canonicalGateway,
      deviceId: reply.deviceId,
      clientDeviceId: this.clientDeviceId,
      token: reply.token,
      label,
      user: reply.user ?? null,
      adminTrusted: hasPass && (!reply.user || reply.user.role === 'admin'),
      makeActive: true,
    });

    this.restartStreams();
    return account;
  }

  async request(req: HostRequest): Promise<HostResponse> {
    const creds = await this.store.getCredentials();
    if (!creds) {
      throw buildRpcError(401, { error: 'Not paired with a RokBot Host' }, 'Not paired with a RokBot Host');
    }

    const relPath = req.path.startsWith('/') ? req.path : `/${req.path}`;
    const targetUrl = new URL(relPath, creds.account.gatewayUrl).toString();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${creds.token}`,
      'x-rokbot-client': `rokbot-desktop/${this.clientVersion}`,
      'x-sand-slim-avatars': '1',
      ...(req.headers ?? {}),
    };

    let bodyInit: string | undefined;
    if (req.body !== undefined && req.method !== 'GET') {
      if (typeof req.body === 'string') {
        bodyInit = req.body;
      } else {
        bodyInit = JSON.stringify(req.body);
        if (!headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const controller = new AbortController();
    const timeoutMs = req.timeoutMs ?? 30_000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await this.fetchImpl(targetUrl, {
        method: req.method,
        headers,
        body: bodyInit,
        signal: controller.signal,
      });

      if (res.status === 401) {
        this.onAuthInvalid?.(creds.account.id);
      }

      const respHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        respHeaders[k.toLowerCase()] = v;
      });

      const contentType = respHeaders['content-type'] ?? '';
      const mode = req.responseType ?? 'auto';
      let body: unknown;
      let bodyEncoding: HostResponse['bodyEncoding'];

      if (mode === 'base64') {
        const buf = Buffer.from(await res.arrayBuffer());
        body = buf.toString('base64');
        bodyEncoding = 'base64';
      } else if (mode === 'text') {
        body = await res.text();
        bodyEncoding = 'text';
      } else if (mode === 'json' || (mode === 'auto' && contentType.includes('application/json'))) {
        const text = await res.text();
        try {
          body = text ? JSON.parse(text) : null;
          bodyEncoding = 'json';
        } catch {
          body = text;
          bodyEncoding = 'text';
        }
      } else if (mode === 'auto' && /^(image|audio|video|application\/octet-stream|application\/zip)/i.test(contentType)) {
        const buf = Buffer.from(await res.arrayBuffer());
        body = buf.toString('base64');
        bodyEncoding = 'base64';
      } else {
        body = await res.text();
        bodyEncoding = 'text';
      }

      return {
        status: res.status,
        headers: respHeaders,
        body,
        bodyEncoding,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async rpc<T = unknown>(method: string, args: unknown = {}): Promise<T> {
    if (!/^[A-Za-z0-9_.-]+$/.test(method)) {
      throw buildRpcError(400, { error: `Invalid RPC method: ${method}` }, `Invalid RPC method: ${method}`);
    }
    const resp = await this.request({
      method: 'POST',
      path: `/api/${method}`,
      body: args ?? {},
      responseType: 'json',
    });
    if (resp.status < 200 || resp.status >= 300) {
      throw buildRpcError(resp.status, resp.body, `RPC ${method} failed (${resp.status})`);
    }
    return resp.body as T;
  }

  ensureStream(stream: 'events' | 'notifications', channels?: string[]): void {
    if (stream === 'events' && Array.isArray(channels)) {
      for (const ch of channels) {
        if (ch) this.subscribedChannels.add(ch);
      }
    }
    let existing = this.streams.get(stream);
    if (!existing) {
      existing = new ManagedSseStream({
        stream,
        extraHeaders: stream === 'notifications' && this.foreground ? { 'x-rokbot-foreground': '1' } : undefined,
        getTarget: async () => {
          const creds = await this.store.getCredentials();
          if (!creds) return null;
          const base = creds.account.gatewayUrl;
          if (stream === 'notifications') {
            return { url: `${base}/notifications/events`, token: creds.token, accountId: creds.account.id };
          }
          const q =
            this.subscribedChannels.size > 0
              ? `?channels=${encodeURIComponent(Array.from(this.subscribedChannels).join(','))}`
              : '';
          return { url: `${base}/events${q}`, token: creds.token, accountId: creds.account.id };
        },
        fetchImpl: this.fetchImpl,
        sleepFn: this.sleepFn,
        onEvent: (ev) => this.onEvent?.(stream, ev),
        onState: (st) => this.onConnectionChange?.(st),
        onUnauthorized: (accountId) => this.onAuthInvalid?.(accountId),
      });
      this.streams.set(stream, existing);
      existing.start();
    } else if (stream === 'events' && Array.isArray(channels) && channels.length > 0) {
      existing.restart();
    }
  }

  stopStream(stream: 'events' | 'notifications'): void {
    const s = this.streams.get(stream);
    if (s) {
      s.stop();
      this.streams.delete(stream);
    }
  }

  restartStreams(): void {
    for (const s of this.streams.values()) {
      s.restart();
    }
  }

  stopAllStreams(): void {
    for (const s of this.streams.values()) {
      s.stop();
    }
    this.streams.clear();
  }

  /** Resolves `rokbot-host://<accountId>/<path>` into an upstream Host URL + Bearer token. */
  async resolveAssetRequest(rawUrl: string): Promise<{ targetUrl: string; token: string } | null> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'rokbot-host:') return null;
    const accountId = parsed.hostname === 'active' ? undefined : parsed.hostname;
    const creds = await this.store.getCredentials(accountId);
    if (!creds) return null;
    const upstreamPath = `${parsed.pathname}${parsed.search}`;
    return {
      targetUrl: new URL(upstreamPath || '/', creds.account.gatewayUrl).toString(),
      token: creds.token,
    };
  }
}

export function createClientDeviceId(seedPath?: string): string {
  if (seedPath) {
    return crypto.createHash('sha256').update(seedPath).digest('hex').slice(0, 32);
  }
  return crypto.randomUUID();
}
