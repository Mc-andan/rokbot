import {
  ConnectPairResponseSchema,
  HostSseEnvelopeSchema,
  NotificationItemSchema,
  SseStreamClient,
  type HostSseEnvelope,
  type NotificationItem,
} from '@rokbot/protocol';
import {
  computeHostId,
  generateAccountClientDeviceId,
  loadBrowserAccounts,
  loadLastAccountId,
  saveBrowserAccounts,
  saveLastAccountId,
  type StoredBrowserAccount,
} from '@/storage/local-cache';
import type { HostConnectionState, Unsub } from './desktop-bridge';
import {
  extractApiError,
  TransportError,
  type PairParams,
  type RokBotTransport,
  type TransportAccount,
  type TransportRequestOptions,
  type TransportResponse,
} from './transport';

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function isSameOriginUrl(gatewayUrl: string): boolean {
  if (typeof window === 'undefined') return true;
  if (!gatewayUrl) return true;
  try {
    return new URL(gatewayUrl, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class BrowserTransport implements RokBotTransport {
  readonly mode = 'browser' as const;
  private accounts: StoredBrowserAccount[] = [];
  private activeAccount: StoredBrowserAccount | null = null;
  private adminPassword: string | undefined;
  private _lastEventId: string | undefined;
  private _routeType: 'direct' | 'relay' | null = null;

  constructor(private readonly fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)) {}

  get lastEventId(): string | undefined {
    return this._lastEventId;
  }

  get routeType(): 'direct' | 'relay' | null {
    return this._routeType;
  }

  setAdminPassword(password: string | undefined): void {
    this.adminPassword = password;
  }

  private getBaseUrl(overrideUrl?: string): string {
    if (overrideUrl) return stripTrailingSlash(overrideUrl);
    if (this.activeAccount?.gatewayUrl) return stripTrailingSlash(this.activeAccount.gatewayUrl);
    if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
      return window.location.origin;
    }
    return 'http://192.168.31.169:18990';
  }

  private resolveUrl(path: string, baseOverride?: string): string {
    if (/^https?:\/\//i.test(path)) return path;
    const base = this.getBaseUrl(baseOverride);
    const normPath = path.startsWith('/') ? path : `/${path}`;
    return `${base}${normPath}`;
  }

  async init(): Promise<TransportAccount | null> {
    this.accounts = loadBrowserAccounts();
    const lastId = loadLastAccountId();
    const matched = lastId ? this.accounts.find((a) => a.id === lastId) : undefined;
    this.activeAccount = matched ?? this.accounts[0] ?? null;

    // Check cookie-authenticated same-origin session (`/web/api/session`) per host-native #23
    try {
      const res = await this.request<{
        authenticated?: boolean;
        deviceId?: string;
        user?: { id: string; username: string; displayName: string; role: 'admin' | 'member' } | null;
      }>({
        method: 'GET',
        path: '/web/api/session',
        timeoutMs: 5000,
      });
      if (res.data?.authenticated && res.data.deviceId) {
        const origin = this.getBaseUrl();
        const hostId = computeHostId(origin, res.data.deviceId);
        const existing = this.accounts.find((a) => a.id === hostId);
        if (existing) {
          existing.user = res.data.user ?? existing.user;
          this.activeAccount = existing;
          saveBrowserAccounts(this.accounts);
          saveLastAccountId(existing.id);
          return existing;
        }
        const created: StoredBrowserAccount = {
          id: hostId,
          gatewayUrl: origin,
          deviceId: res.data.deviceId,
          label: res.data.user?.displayName || new URL(origin).host || 'RokBot Host',
          user: res.data.user ?? null,
          pairedAt: Date.now(),
        };
        this.accounts = [created, ...this.accounts];
        this.activeAccount = created;
        saveBrowserAccounts(this.accounts);
        saveLastAccountId(created.id);
        return created;
      }
    } catch {
      // Fall back to stored account list (supports offline cold start + bearer multi-account)
    }

    return this.activeAccount;
  }

  async listAccounts(): Promise<TransportAccount[]> {
    return [...this.accounts];
  }

  async getActiveAccount(): Promise<TransportAccount | null> {
    return this.activeAccount;
  }

  async pair(params: PairParams): Promise<TransportAccount> {
    const rawGateway = (params.gatewayUrl || '').trim();
    if (/^tailcat:\/\/connect\//i.test(rawGateway) || /^tc[A-Za-z0-9_-]{30,16384}$/.test(rawGateway)) {
      throw new TransportError(
        '纯浏览器模式暂不支持直接建立 Tailcat 隧道，请使用 RokBot 桌面端/移动端，或填写 HTTP/HTTPS Host 地址。 / Browser mode cannot open a Tailcat tunnel directly. Use RokBot Desktop/Mobile or an HTTP(S) Host URL.',
        400,
      );
    }
    const gatewayUrl = stripTrailingSlash(rawGateway || this.getBaseUrl());
    // Generate a fresh unique per-account clientDeviceId (web-acct-<24hex>) so multiple accounts
    // on the same Host never collide or overwrite each other's device record.
    const clientDeviceId = generateAccountClientDeviceId();
    const deviceName =
      params.deviceName?.trim() ||
      (typeof navigator !== 'undefined' ? `RokBot Web (${navigator.platform || 'Browser'})` : 'RokBot Web');

    const isPairingKey = Boolean(params.pairingKey?.trim());
    const body: Record<string, unknown> = {
      deviceName,
      platform: isPairingKey ? 'desktop' : 'web',
      clientKind: 'web',
      clientDeviceId,
      bundleId: 'dev.rokbot.web',
      ...(isPairingKey
        ? { pairingKey: params.pairingKey!.trim() }
        : {
            password: params.password ?? '',
            ...(params.username?.trim() ? { username: params.username.trim() } : {}),
          }),
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-rokbot-web': '1',
      'x-rokbot-client': 'rokbot-web/0.1.0',
    };

    const primaryPath = isPairingKey ? '/connect/pair' : '/connect/login';
    let res = await this.fetchImpl(this.resolveUrl(primaryPath, gatewayUrl), {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
    });

    if (res.status === 404 && !isPairingKey) {
      res = await this.fetchImpl(this.resolveUrl('/connect/pair', gatewayUrl), {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ ...body, platform: 'desktop' }),
      });
    }

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const err = extractApiError(parsed, res.status);
      throw new TransportError(err.message, res.status, { code: err.code, body: parsed });
    }

    const paired = ConnectPairResponseSchema.parse(parsed);
    const canonicalGateway = stripTrailingSlash(paired.gatewayUrl || gatewayUrl);
    const identityKey = paired.user?.id || paired.user?.username || paired.deviceId;
    const id = computeHostId(canonicalGateway, `${identityKey}:${paired.deviceId}`);
    let hostname = canonicalGateway;
    try {
      hostname = new URL(canonicalGateway).host;
    } catch {
      // ignore
    }

    const account: StoredBrowserAccount = {
      id,
      gatewayUrl: canonicalGateway,
      deviceId: paired.deviceId,
      clientDeviceId,
      token: paired.token,
      label: paired.user?.displayName || hostname,
      user: paired.user ?? null,
      adminTrusted: Boolean(params.password) || paired.user?.role === 'admin',
      pairedAt: Date.now(),
    };

    // Deduplicate by same canonical gateway + user identity (or exact id) while preserving other users on same Host
    this.accounts = [
      account,
      ...this.accounts.filter((a) => {
        if (a.id === id) return false;
        if (
          a.gatewayUrl === canonicalGateway &&
          paired.user?.id &&
          a.user?.id &&
          a.user.id === paired.user.id
        ) {
          return false;
        }
        return true;
      }),
    ];
    this.activeAccount = account;
    this._lastEventId = undefined;
    saveBrowserAccounts(this.accounts);
    saveLastAccountId(id);
    return account;
  }

  async switchAccount(id: string): Promise<TransportAccount> {
    const found = this.accounts.find((a) => a.id === id);
    if (!found) throw new TransportError('Account not found', 404);
    this.activeAccount = found;
    this._lastEventId = undefined;
    saveLastAccountId(found.id);
    return found;
  }

  async removeAccount(id: string): Promise<void> {
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.activeAccount?.id === id) {
      this.activeAccount = this.accounts[0] ?? null;
      this._lastEventId = undefined;
      saveLastAccountId(this.activeAccount?.id ?? null);
    }
    saveBrowserAccounts(this.accounts);
  }

  async request<T = unknown>(opts: TransportRequestOptions): Promise<TransportResponse<T>> {
    const headers: Record<string, string> = {
      Accept: opts.responseType === 'text' ? 'text/plain' : 'application/json',
      'x-rokbot-web': '1',
      'x-rokbot-client': 'rokbot-web/0.1.0',
      'x-sand-slim-avatars': '1',
      ...(opts.headers ?? {}),
    };

    if (opts.auth !== false && this.activeAccount?.token) {
      headers.Authorization = `Bearer ${this.activeAccount.token}`;
    }
    if (this.adminPassword) {
      headers['x-rokbot-admin-password'] = this.adminPassword;
    }

    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    }

    const timeoutMs = opts.timeoutMs ?? 30_000;
    const timeoutSignal = timeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
    const signal =
      opts.signal && timeoutSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([opts.signal, timeoutSignal])
        : opts.signal ?? timeoutSignal;

    const res = await this.fetchImpl(this.resolveUrl(opts.path), {
      method: opts.method,
      credentials: 'include',
      headers,
      body,
      signal,
    });

    const headerMap: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      headerMap[k.toLowerCase()] = v;
    });
    const routeHeader = headerMap['x-rokbot-route'];
    if (routeHeader === 'direct' || routeHeader === 'relay') {
      this._routeType = routeHeader;
    }

    if (opts.responseType === 'base64') {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!res.ok) {
        throw new TransportError(`HTTP ${res.status}`, res.status);
      }
      return { status: res.status, headers: headerMap, data: uint8ToBase64(buf) as T };
    }

    const text = await res.text();
    let parsed: unknown = null;
    if (opts.responseType === 'text') {
      parsed = text;
    } else if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!res.ok) {
      const err = extractApiError(parsed, res.status);
      throw new TransportError(err.message, res.status, { code: err.code, body: parsed });
    }

    return { status: res.status, headers: headerMap, data: parsed as T };
  }

  async rpc<T = unknown>(
    method: string,
    args: unknown = {},
    opts?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<T> {
    const res = await this.request<T>({
      method: 'POST',
      path: `/api/${method}`,
      body: args ?? {},
      timeoutMs: opts?.timeoutMs,
      signal: opts?.signal,
    });
    return res.data;
  }

  subscribeEvents(
    handlers: {
      onEvent: (env: HostSseEnvelope, id?: string) => void;
      onNotification?: (n: NotificationItem, id?: string) => void;
      onConnection?: (s: HostConnectionState) => void;
      onAuthError?: (status: number) => void;
    },
    opts?: { channels?: string[]; foreground?: boolean },
  ): Unsub {
    const base = this.getBaseUrl();
    const token = this.activeAccount?.token;

    const commonHeaders: Record<string, string> = {
      'x-rokbot-web': '1',
      'x-rokbot-client': 'rokbot-web/0.1.0',
      'x-sand-slim-avatars': '1',
    };

    const cookieFetch: typeof fetch = (input, init) =>
      this.fetchImpl(input, { ...init, credentials: 'include' });

    handlers.onConnection?.({ stream: 'events', state: 'connecting' });
    const eventsClient = new SseStreamClient({
      url: `${base}/events`,
      token,
      channels: opts?.channels,
      headers: commonHeaders,
      initialLastEventId: this._lastEventId,
      fetchImpl: cookieFetch,
      stopOnAuthError: true,
      onOpen: () => {
        handlers.onConnection?.({ stream: 'events', state: 'open' });
      },
      onFrame: (frame) => {
        if (frame.id) this._lastEventId = frame.id;
      },
      onEvent: (env, frame) => {
        if (frame.id) this._lastEventId = frame.id;
        handlers.onEvent(env, frame.id);
      },
      onError: (err, _attempt, nextDelayMs) => {
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403) {
          handlers.onConnection?.({ stream: 'events', state: 'closed' });
          handlers.onAuthError?.(status);
          return;
        }
        handlers.onConnection?.({ stream: 'events', state: 'connecting', retryInMs: nextDelayMs });
      },
      onClose: () => {
        handlers.onConnection?.({ stream: 'events', state: 'closed' });
      },
    });

    const notifClient = new SseStreamClient({
      url: `${base}/notifications/events`,
      token,
      headers: {
        ...commonHeaders,
        ...(opts?.foreground !== false ? { 'x-rokbot-foreground': '1' } : {}),
      },
      fetchImpl: cookieFetch,
      stopOnAuthError: true,
      onOpen: () => {
        handlers.onConnection?.({ stream: 'notifications', state: 'open' });
      },
      onFrame: (frame) => {
        if (!handlers.onNotification) return;
        try {
          const parsed = NotificationItemSchema.safeParse(JSON.parse(frame.data));
          if (parsed.success) {
            handlers.onNotification(parsed.data, frame.id);
          }
        } catch {
          // ignore malformed notification frame
        }
      },
      onEvent: (env) => {
        // Fallback if Host wraps notification in envelope
        const parsed = HostSseEnvelopeSchema.safeParse(env);
        if (parsed.success) handlers.onEvent(parsed.data);
      },
      onError: (_err, _attempt, nextDelayMs) => {
        handlers.onConnection?.({
          stream: 'notifications',
          state: 'connecting',
          retryInMs: nextDelayMs,
        });
      },
      onClose: () => {
        handlers.onConnection?.({ stream: 'notifications', state: 'closed' });
      },
    });

    const onOnline = () => {
      eventsClient.triggerReconnect();
      notifClient.triggerReconnect();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
    }

    void eventsClient.start();
    void notifClient.start();

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
      eventsClient.stop();
      notifClient.stop();
    };
  }

  assetUrl(path: string): string {
    if (!path) return '';
    if (/^(https?:|data:|blob:)/i.test(path)) return path;
    const base = this.getBaseUrl();
    const norm = path.startsWith('/') ? path : `/${path}`;
    if (isSameOriginUrl(base)) return norm;
    return `${base}${norm}`;
  }

  resolveVncUrl(path: string): Promise<string> {
    return Promise.resolve(this.assetUrl(path));
  }

  async saveFile(defaultName: string, data: Uint8Array, mimeType = 'application/octet-stream'): Promise<string | null> {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    const blob = new Blob([data.slice()], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = defaultName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 1000);
    return defaultName;
  }
}
