import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { AuthContext } from '../auth/service.js';
import type { EventBus } from '../events/bus.js';
import type { HostDatabase } from '../storage/db.js';
import type { PluginEngine } from './engine.js';

export const AGY_REMOTE_PLUGIN_ID = 'agy-remote';
export const AGY_REMOTE_MOUNT_PREFIX = '/plugins/agy-remote';
export const AGY_REMOTE_SESSION_COOKIE = 'rokbot_agy_session';

const DEFAULT_CANDIDATES = ['http://127.0.0.1:55999', 'http://host.docker.internal:55999'];
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const HEALTH_CACHE_TTL_MS = 10_000;
const PROBE_TIMEOUT_MS = 1_500;

export interface AgyRemoteHealth {
  online: boolean;
  upstreamUrl: string | null;
  hubOnline: boolean;
  hubPid: number | null;
  runningCount: number;
  caffeinate: { enabled: boolean; pid: number | null; since: number | null };
  version: string | null;
  error?: string;
}

export interface AgyRemotePortEntry {
  port: number;
  host: string;
  command: string;
  label: string;
  detail: string;
  url: string;
}

let cachedUpstream: { key: string; url: string; exp: number } | null = null;

export function invalidateAgyUpstreamCache(): void {
  cachedUpstream = null;
}

function getSessionSecret(db: HostDatabase): string {
  const existing = db.getJsonScope<string | null>('agy_remote_session_secret', null);
  if (typeof existing === 'string' && existing.length >= 32) return existing;
  const fresh = crypto.randomBytes(32).toString('hex');
  db.setJsonScope('agy_remote_session_secret', fresh);
  return fresh;
}

function signSessionCookieValue(db: HostDatabase, userId: string): string {
  const secret = getSessionSecret(db);
  const payload = Buffer.from(
    JSON.stringify({ userId, exp: Date.now() + SESSION_TTL_MS }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAgySessionCookie(
  db: HostDatabase,
  cookieHeader: string | undefined,
): { userId: string } | null {
  if (!cookieHeader) return null;
  const match = cookieHeader.match(/(?:^|;\s*)rokbot_agy_session=([^;\s]+)/);
  if (!match?.[1]) return null;
  const raw = decodeURIComponent(match[1]);
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!payload || !sig) return null;
  const secret = getSessionSecret(db);
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      userId?: string;
      exp?: number;
    };
    if (!parsed.userId || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return { userId: parsed.userId };
  } catch {
    return null;
  }
}

function isAllowedUpstreamUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed.toLowerCase() === 'auto') return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    const allowed =
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === '::1' ||
      host === 'host.docker.internal' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) ||
      /\.(?:local|lan)$/i.test(host);
    if (!allowed) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function httpGetJson(baseUrl: string, reqPath: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: 'GET',
        timeout: timeoutMs,
        headers: { Accept: 'application/json' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            resolve({ status: res.statusCode ?? 0, data: parsed });
          } catch {
            reject(new Error(`Invalid JSON from ${u.toString()}`));
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('probe timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

function httpPostJson(
  baseUrl: string,
  reqPath: string,
  bodyObj: Record<string, unknown>,
  timeoutMs = 3_000,
): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const payload = Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: 'POST',
        timeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Content-Length': String(payload.length),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            resolve({ status: res.statusCode ?? 0, data: parsed });
          } catch {
            resolve({ status: res.statusCode ?? 0, data: { raw: text } });
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

export async function resolveAgyUpstreamUrl(config: Record<string, unknown>): Promise<string | null> {
  const configuredRaw = typeof config.upstreamUrl === 'string' ? config.upstreamUrl.trim() : '';
  const explicit = configuredRaw && configuredRaw.toLowerCase() !== 'auto' ? isAllowedUpstreamUrl(configuredRaw) : null;
  if (configuredRaw && configuredRaw.toLowerCase() !== 'auto') {
    return explicit;
  }
  const envUrl = process.env.ROKBOT_AGY_REMOTE_URL?.trim();
  if (envUrl) {
    const allowed = isAllowedUpstreamUrl(envUrl);
    if (allowed) return allowed;
  }

  const cacheKey = 'auto';
  if (cachedUpstream && cachedUpstream.key === cacheKey && cachedUpstream.exp > Date.now()) {
    return cachedUpstream.url;
  }

  for (const candidate of DEFAULT_CANDIDATES) {
    try {
      const res = await httpGetJson(candidate, '/__agy_health', PROBE_TIMEOUT_MS);
      if (res.status >= 200 && res.status < 300 && res.data.ok === true) {
        cachedUpstream = { key: cacheKey, url: candidate, exp: Date.now() + HEALTH_CACHE_TTL_MS };
        return candidate;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function fetchAgyHealth(config: Record<string, unknown>): Promise<AgyRemoteHealth> {
  const upstreamUrl = await resolveAgyUpstreamUrl(config);
  if (!upstreamUrl) {
    return {
      online: false,
      upstreamUrl: null,
      hubOnline: false,
      hubPid: null,
      runningCount: 0,
      caffeinate: { enabled: false, pid: null, since: null },
      version: null,
      error: 'agy-remote proxy not reachable (expected 127.0.0.1:55999 or host.docker.internal:55999)',
    };
  }
  try {
    const res = await httpGetJson(upstreamUrl, '/__agy_health', 2_500);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    const caff = (res.data.caffeinate ?? {}) as Record<string, unknown>;
    return {
      online: true,
      upstreamUrl,
      hubOnline: Boolean(res.data.hubOnline),
      hubPid: typeof res.data.hubPid === 'number' ? res.data.hubPid : null,
      runningCount: typeof res.data.runningCount === 'number' ? res.data.runningCount : 0,
      caffeinate: {
        enabled: Boolean(caff.enabled),
        pid: typeof caff.pid === 'number' ? caff.pid : null,
        since: typeof caff.since === 'number' ? caff.since : null,
      },
      version: typeof res.data.version === 'string' ? res.data.version : null,
    };
  } catch (err) {
    invalidateAgyUpstreamCache();
    return {
      online: false,
      upstreamUrl,
      hubOnline: false,
      hubPid: null,
      runningCount: 0,
      caffeinate: { enabled: false, pid: null, since: null },
      version: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function toggleAgyCaffeinate(
  config: Record<string, unknown>,
  enabled?: boolean,
): Promise<{ ok: boolean; enabled: boolean; pid: number | null; since: number | null; error?: string }> {
  const upstreamUrl = await resolveAgyUpstreamUrl(config);
  if (!upstreamUrl) {
    return { ok: false, enabled: false, pid: null, since: null, error: 'agy-remote proxy unreachable' };
  }
  try {
    let nextEnabled = enabled;
    if (nextEnabled === undefined) {
      const cur = await httpGetJson(upstreamUrl, '/__agy_caffeinate', 2_500);
      nextEnabled = !Boolean(cur.data.enabled);
    }
    const res = await httpPostJson(upstreamUrl, '/__agy_caffeinate', { enabled: nextEnabled });
    return {
      ok: res.status >= 200 && res.status < 300,
      enabled: Boolean(res.data.enabled),
      pid: typeof res.data.pid === 'number' ? res.data.pid : null,
      since: typeof res.data.since === 'number' ? res.data.since : null,
    };
  } catch (err) {
    invalidateAgyUpstreamCache();
    return {
      ok: false,
      enabled: false,
      pid: null,
      since: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function discoverAgyLanPorts(
  config: Record<string, unknown>,
): Promise<{ ok: boolean; ports: AgyRemotePortEntry[]; error?: string }> {
  const upstreamUrl = await resolveAgyUpstreamUrl(config);
  if (!upstreamUrl) {
    return { ok: false, ports: [], error: 'agy-remote proxy unreachable' };
  }
  try {
    const res = await httpGetJson(upstreamUrl, '/__agy_lan/ports', 3_000);
    const ports = Array.isArray(res.data.ports) ? (res.data.ports as AgyRemotePortEntry[]) : [];
    return { ok: res.status >= 200 && res.status < 300, ports };
  } catch (err) {
    return { ok: false, ports: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export async function testAgyPush(
  config: Record<string, unknown>,
): Promise<{ ok: boolean; data?: Record<string, unknown>; error?: string }> {
  const upstreamUrl = await resolveAgyUpstreamUrl(config);
  if (!upstreamUrl) {
    return { ok: false, error: 'agy-remote proxy unreachable' };
  }
  try {
    const res = await httpPostJson(upstreamUrl, '/__agy_push/test', {});
    return { ok: res.status >= 200 && res.status < 300, data: res.data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function buildAgyMountShimScript(
  mountPrefix = AGY_REMOTE_MOUNT_PREFIX,
  defaultLang = 'zh',
): string {
  const safePrefix = JSON.stringify(mountPrefix);
  const safeLang = JSON.stringify(defaultLang === 'en' ? 'en' : 'zh');
  return `<script>(function(){
  if (window.__rokbotAgyMountShim) return;
  window.__rokbotAgyMountShim = true;
  var BASE = ${safePrefix};
  var DEFAULT_LANG = ${safeLang};

  // Seed default language cookie if unset
  try {
    if (!/(?:^|;\\s*)agy_lang=(?:en|zh)\\b/.test(document.cookie || '')) {
      document.cookie = 'agy_lang=' + DEFAULT_LANG + '; Path=' + BASE + '; SameSite=Lax; Max-Age=31536000';
      document.cookie = 'agy_lang=' + DEFAULT_LANG + '; Path=/; SameSite=Lax; Max-Age=31536000';
    }
  } catch (e) {}

  // Strip one-time ?ticket=... from the visible URL bar cleanly
  try {
    var cur = new URL(location.href);
    if (cur.searchParams.has('ticket')) {
      cur.searchParams.delete('ticket');
      var clean = cur.pathname + (cur.search || '') + (cur.hash || '');
      if (window.history && window.history.replaceState) {
        window.history.replaceState(window.history.state, '', clean);
      }
    }
  } catch (e) {}

  function prefixPath(p) {
    if (typeof p !== 'string' || !p) return p;
    if (p.charAt(0) !== '/' || p.indexOf('//') === 0) return p;
    if (p === BASE || p.indexOf(BASE + '/') === 0 || p.indexOf(BASE + '?') === 0) return p;
    return BASE + p;
  }

  function mapUrl(u) {
    try {
      if (typeof u !== 'string' || !u) return null;
      if (/^(?:data:|blob:|mailto:|tel:|javascript:|#)/i.test(u)) return null;
      if (u.charAt(0) === '/' && u.indexOf('//') !== 0) {
        var np = prefixPath(u);
        return np !== u ? np : null;
      }
      var abs = new URL(u, location.href);
      if (abs.origin === location.origin) {
        var mapped = prefixPath(abs.pathname + abs.search + abs.hash);
        if (mapped !== abs.pathname + abs.search + abs.hash) {
          return location.origin + mapped;
        }
      }
    } catch (e) {}
    return null;
  }

  function mapWsUrl(u) {
    try {
      var abs = new URL(String(u), location.href);
      if ((abs.protocol === 'ws:' || abs.protocol === 'wss:') && abs.host === location.host) {
        var mapped = prefixPath(abs.pathname + abs.search + abs.hash);
        if (mapped !== abs.pathname + abs.search + abs.hash) {
          return abs.protocol + '//' + abs.host + mapped;
        }
      }
    } catch (e) {}
    return null;
  }

  function patchSrcdoc(v) {
    try {
      var s = typeof v === 'string' ? v : String(v || '');
      return s
        .replace(/(["'])\\/__agy_brain\\//g, '$1' + BASE + '/__agy_brain/')
        .replace(/(["'])\\/__lan\\//g, '$1' + BASE + '/__lan/');
    } catch (e) {
      return v;
    }
  }

  function patchProp(Ctor, prop, transform) {
    try {
      if (!Ctor || !Ctor.prototype) return;
      var d = Object.getOwnPropertyDescriptor(Ctor.prototype, prop);
      if (!d || !d.set) return;
      Object.defineProperty(Ctor.prototype, prop, {
        get: d.get,
        set: function (v) {
          return d.set.call(this, transform(v));
        },
        configurable: true
      });
    } catch (e) {}
  }

  var rewriteVal = function (v) { var n = mapUrl(String(v)); return n || v; };
  patchProp(window.HTMLImageElement, 'src', rewriteVal);
  patchProp(window.HTMLScriptElement, 'src', rewriteVal);
  patchProp(window.HTMLLinkElement, 'href', rewriteVal);
  patchProp(window.HTMLMediaElement, 'src', rewriteVal);
  patchProp(window.HTMLSourceElement, 'src', rewriteVal);
  patchProp(window.HTMLIFrameElement, 'src', rewriteVal);
  patchProp(window.HTMLTrackElement, 'src', rewriteVal);
  patchProp(window.HTMLObjectElement, 'data', rewriteVal);
  patchProp(window.HTMLEmbedElement, 'src', rewriteVal);
  patchProp(window.HTMLIFrameElement, 'srcdoc', patchSrcdoc);

  try {
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (k, v) {
      var kl = String(k).toLowerCase();
      if (kl === 'srcdoc') return origSetAttr.call(this, k, patchSrcdoc(v));
      if (kl === 'src' || kl === 'href' || kl === 'poster' || kl === 'data' || kl === 'action') {
        var n = mapUrl(String(v));
        if (n) v = n;
      }
      return origSetAttr.call(this, k, v);
    };
  } catch (e) {}

  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') {
          var nf = mapUrl(input);
          if (nf) return origFetch.call(window, nf, init);
        } else if (typeof Request !== 'undefined' && input instanceof Request) {
          var nr = mapUrl(input.url);
          if (nr) return origFetch.call(window, new Request(nr, input), init);
        }
      } catch (e) {}
      return origFetch.apply(window, arguments);
    };
  }

  var OrigXHR = window.XMLHttpRequest;
  if (OrigXHR && OrigXHR.prototype && OrigXHR.prototype.open) {
    var origOpen = OrigXHR.prototype.open;
    OrigXHR.prototype.open = function () {
      try {
        if (typeof arguments[1] === 'string') {
          var nx = mapUrl(arguments[1]);
          if (nx) arguments[1] = nx;
        }
      } catch (e) {}
      return origOpen.apply(this, arguments);
    };
  }

  var OrigES = window.EventSource;
  if (OrigES) {
    var WrappedES = function (url, conf) {
      try {
        var nes = mapUrl(String(url));
        if (nes) url = nes;
      } catch (e) {}
      return conf !== undefined ? new OrigES(url, conf) : new OrigES(url);
    };
    WrappedES.prototype = OrigES.prototype;
    WrappedES.CONNECTING = OrigES.CONNECTING;
    WrappedES.OPEN = OrigES.OPEN;
    WrappedES.CLOSED = OrigES.CLOSED;
    window.EventSource = WrappedES;
  }

  var OrigWS = window.WebSocket;
  if (OrigWS) {
    var WrappedWS = function (url, protos) {
      try {
        var nw = mapWsUrl(url);
        if (nw) url = nw;
      } catch (e) {}
      return protos !== undefined ? new OrigWS(url, protos) : new OrigWS(url);
    };
    WrappedWS.prototype = OrigWS.prototype;
    WrappedWS.CONNECTING = OrigWS.CONNECTING;
    WrappedWS.OPEN = OrigWS.OPEN;
    WrappedWS.CLOSING = OrigWS.CLOSING;
    WrappedWS.CLOSED = OrigWS.CLOSED;
    window.WebSocket = WrappedWS;
  }

  if (navigator.serviceWorker && navigator.serviceWorker.register) {
    var origSwReg = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = function (scriptUrl, opts) {
      try {
        var mappedScript = mapUrl(String(scriptUrl)) || scriptUrl;
        var nextOpts = opts ? Object.assign({}, opts) : {};
        nextOpts.scope = BASE + '/';
        return origSwReg(mappedScript, nextOpts);
      } catch (e) {
        return origSwReg(scriptUrl, opts);
      }
    };
  }

  try {
    ['pushState', 'replaceState'].forEach(function (fn) {
      var orig = window.history && window.history[fn];
      if (!orig) return;
      window.history[fn] = function (state, title, url) {
        if (url !== undefined && url !== null) {
          var s = String(url);
          var mapped = mapUrl(s);
          if (mapped) url = mapped;
        }
        return orig.call(this, state, title, url);
      };
    });
  } catch (e) {}

  try {
    var origWinOpen = window.open;
    if (origWinOpen) {
      window.open = function (u, t, f) {
        var mapped = typeof u === 'string' ? mapUrl(u) : null;
        return origWinOpen.call(window, mapped || u, t, f);
      };
    }
  } catch (e) {}

  try {
    document.addEventListener('submit', function (ev) {
      var form = ev.target;
      if (!form || form.tagName !== 'FORM') return;
      var act = form.getAttribute('action');
      if (act && act.charAt(0) === '/') {
        var mapped = prefixPath(act);
        if (mapped !== act) form.setAttribute('action', mapped);
      }
    }, true);
  } catch (e) {}
})();</script>`;
}

export function rewriteAgyHtml(
  html: string,
  mountPrefix = AGY_REMOTE_MOUNT_PREFIX,
  defaultLang = 'zh',
): string {
  const escapedPrefix = mountPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^\\\//, '');
  const attrRe = new RegExp(`(\\b(?:src|href|action|poster|data-src)\\s*=\\s*)(["'])\\/(?!\\/|${escapedPrefix}\\/)([^"']*)\\2`, 'gi');
  let out = html.replace(attrRe, (_m, attr: string, quote: string, rest: string) => {
    return `${attr}${quote}${mountPrefix}/${rest}${quote}`;
  });
  out = out.replace(/url\((["']?)\/(?!\/|plugins\/agy-remote\/)([^)"']+)\1\)/gi, (_m, q: string, rest: string) => {
    return `url(${q}${mountPrefix}/${rest}${q})`;
  });
  const shim = buildAgyMountShimScript(mountPrefix, defaultLang);
  const headMatch = /<head[^>]*>/i.exec(out);
  if (headMatch) {
    const idx = headMatch.index + headMatch[0].length;
    out = out.slice(0, idx) + shim + out.slice(idx);
  } else {
    out = shim + out;
  }
  return out;
}

function rewriteManifestJson(raw: string, mountPrefix = AGY_REMOTE_MOUNT_PREFIX): string {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const fixPath = (val: unknown): unknown => {
      if (typeof val !== 'string' || !val.startsWith('/') || val.startsWith('//')) return val;
      if (val === mountPrefix || val.startsWith(`${mountPrefix}/`)) return val;
      return `${mountPrefix}${val}`;
    };
    if (obj.start_url !== undefined) obj.start_url = fixPath(obj.start_url);
    if (obj.scope !== undefined) obj.scope = `${mountPrefix}/`;
    if (Array.isArray(obj.icons)) {
      obj.icons = obj.icons.map((ic) => {
        if (ic && typeof ic === 'object') {
          const copy = { ...(ic as Record<string, unknown>) };
          if (copy.src !== undefined) copy.src = fixPath(copy.src);
          return copy;
        }
        return ic;
      });
    }
    return JSON.stringify(obj);
  } catch {
    return raw;
  }
}

function renderAgyOfflineHtml(error?: string): string {
  const safeErr = error ? String(error).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '';
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>反重力远程 · 未连接</title>
<style>
  :root{color-scheme:light dark}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font:14px/1.6 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;background:#f5f5f7;color:#111}
  .card{max-width:420px;width:100%;background:#fff;border:1px solid #e5e5ea;border-radius:18px;padding:28px 24px;text-align:center}
  h1{margin:0 0 8px;font-size:18px}
  p{margin:0 0 16px;color:#666;font-size:13px}
  code{font-family:ui-monospace,Menlo,monospace;font-size:12px;background:#f0f0f3;padding:2px 6px;border-radius:6px}
  button{height:38px;padding:0 18px;border:none;border-radius:999px;background:#111;color:#fff;font-weight:600;cursor:pointer}
  @media (prefers-color-scheme:dark){
    body{background:#0c0c0e;color:#f5f5f7}
    .card{background:#16161a;border-color:#2a2a30}
    p{color:#9ca3af}
    code{background:#232329}
    button{background:#f5f5f7;color:#111}
  }
</style>
</head>
<body>
  <div class="card">
    <h1>暂时无法连接到 agy-remote</h1>
    <p>RokBot Host 未检测到运行中的 <code>agy-remote</code> 反代（默认探测 <code>127.0.0.1:55999</code> 与 <code>host.docker.internal:55999</code>）。</p>
    ${safeErr ? `<p style="font-size:12px;opacity:.75">${safeErr}</p>` : ''}
    <button onclick="location.reload()">重新检测</button>
  </div>
</body>
</html>`;
}

function stripTicketFromPath(rawUrl: string): string {
  const qIdx = rawUrl.indexOf('?');
  const basePath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  let stripped = basePath;
  if (stripped === AGY_REMOTE_MOUNT_PREFIX) {
    stripped = '/';
  } else if (stripped.startsWith(`${AGY_REMOTE_MOUNT_PREFIX}/`)) {
    stripped = stripped.slice(AGY_REMOTE_MOUNT_PREFIX.length);
  }
  if (!stripped.startsWith('/')) stripped = `/${stripped}`;
  if (qIdx < 0) return stripped;
  const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
  params.delete('ticket');
  const qs = params.toString();
  return qs ? `${stripped}?${qs}` : stripped;
}

function rewriteHeaderUrl(raw: string | undefined, upstreamUrl: string): string | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    const up = new URL(upstreamUrl);
    let p = parsed.pathname;
    if (p.startsWith(AGY_REMOTE_MOUNT_PREFIX)) {
      p = p.slice(AGY_REMOTE_MOUNT_PREFIX.length) || '/';
    }
    return `${up.protocol}//${up.host}${p}${parsed.search}`;
  } catch {
    return upstreamUrl;
  }
}

export interface AgyRemoteHttpDeps {
  db: HostDatabase;
  engine: PluginEngine;
  bus: EventBus;
}

function checkAgyAuth(
  req: IncomingMessage,
  url: URL,
  auth: AuthContext | null,
  deps: AgyRemoteHttpDeps,
): { ok: true; setCookieValue?: string } | { ok: false } {
  if (auth) {
    return {
      ok: true,
      setCookieValue: verifyAgySessionCookie(deps.db, req.headers.cookie)
        ? undefined
        : signSessionCookieValue(deps.db, auth.user.id),
    };
  }
  const ticket = url.searchParams.get('ticket');
  if (ticket && deps.engine.verifyUiTicket(AGY_REMOTE_PLUGIN_ID, ticket)) {
    return {
      ok: true,
      setCookieValue: signSessionCookieValue(deps.db, 'ticket'),
    };
  }
  const sess = verifyAgySessionCookie(deps.db, req.headers.cookie);
  if (sess) {
    return { ok: true };
  }
  return { ok: false };
}

export async function handleAgyRemoteHttp(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  auth: AuthContext | null,
  deps: AgyRemoteHttpDeps,
): Promise<boolean> {
  const pathname = url.pathname;
  if (pathname !== AGY_REMOTE_MOUNT_PREFIX && !pathname.startsWith(`${AGY_REMOTE_MOUNT_PREFIX}/`)) {
    return false;
  }

  const plugin = deps.engine.getInstalled(AGY_REMOTE_PLUGIN_ID);
  if (!plugin || !plugin.enabled) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: false, error: 'agy-remote plugin is not enabled' }));
    return true;
  }

  const authCheck = checkAgyAuth(req, url, auth, deps);
  if (!authCheck.ok) {
    const wantsHtml = String(req.headers.accept ?? '').includes('text/html');
    if (wantsHtml) {
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:40px;text-align:center"><h2>需要登录 RokBot</h2><p>请从 RokBot 插件市场或快捷入口打开反重力远程。</p></body>');
    } else {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ ok: false, error: 'authentication required for agy-remote' }));
    }
    return true;
  }

  const setCookieHeader = authCheck.setCookieValue
    ? `${AGY_REMOTE_SESSION_COOKIE}=${encodeURIComponent(authCheck.setCookieValue)}; Path=${AGY_REMOTE_MOUNT_PREFIX}; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    : undefined;

  if (pathname === AGY_REMOTE_MOUNT_PREFIX) {
    const headers: Record<string, string> = {
      Location: `${AGY_REMOTE_MOUNT_PREFIX}/${url.search}`,
      'Cache-Control': 'no-store',
    };
    if (setCookieHeader) headers['Set-Cookie'] = setCookieHeader;
    res.writeHead(302, headers);
    res.end();
    return true;
  }

  const upstreamUrl = await resolveAgyUpstreamUrl(plugin.config);
  if (!upstreamUrl) {
    const wantsHtml = String(req.headers.accept ?? '').includes('text/html');
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (setCookieHeader) headers['Set-Cookie'] = setCookieHeader;
    if (wantsHtml) {
      headers['Content-Type'] = 'text/html; charset=utf-8';
      res.writeHead(502, headers);
      res.end(renderAgyOfflineHtml());
    } else {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      res.writeHead(502, headers);
      res.end(JSON.stringify({ ok: false, error: 'agy-remote upstream unreachable' }));
    }
    return true;
  }

  const up = new URL(upstreamUrl);
  const upstreamPath = stripTicketFromPath(req.url || `${pathname}${url.search}`);
  const forwardHeaders: Record<string, string | string[] | undefined> = { ...req.headers };
  forwardHeaders.host = up.host;
  if (typeof req.headers.origin === 'string') {
    forwardHeaders.origin = rewriteHeaderUrl(req.headers.origin, upstreamUrl);
  }
  if (typeof req.headers.referer === 'string') {
    forwardHeaders.referer = rewriteHeaderUrl(req.headers.referer, upstreamUrl);
  }
  // Ask upstream for uncompressed HTML/manifest so rewriting is clean & reliable.
  const isLikelyRewrite =
    req.method === 'GET' &&
    (upstreamPath === '/' ||
      upstreamPath.startsWith('/c/') ||
      upstreamPath.startsWith('/__lan/') ||
      upstreamPath.startsWith('/__agy_manifest.webmanifest') ||
      String(req.headers.accept ?? '').includes('text/html'));
  if (isLikelyRewrite) {
    forwardHeaders['accept-encoding'] = 'identity';
  }
  delete forwardHeaders['authorization'];
  delete forwardHeaders['x-forwarded-host'];
  delete forwardHeaders['x-forwarded-proto'];

  const defaultLang = plugin.config.defaultLang === 'en' ? 'en' : 'zh';
  const mod = up.protocol === 'https:' ? https : http;

  await new Promise<void>((resolve) => {
    const proxyReq = mod.request(
      {
        hostname: up.hostname,
        port: up.port || (up.protocol === 'https:' ? 443 : 80),
        method: req.method,
        path: upstreamPath,
        headers: forwardHeaders,
      },
      (proxyRes) => {
        const ct = String(proxyRes.headers['content-type'] ?? '').toLowerCase();
        const outHeaders: Record<string, string | string[] | undefined> = { ...proxyRes.headers };
        delete outHeaders['content-security-policy'];
        delete outHeaders['content-security-policy-report-only'];
        delete outHeaders['x-frame-options'];
        delete outHeaders['strict-transport-security'];

        if (typeof outHeaders.location === 'string') {
          const loc = outHeaders.location;
          if (loc.startsWith('/') && !loc.startsWith('//') && !loc.startsWith(`${AGY_REMOTE_MOUNT_PREFIX}/`)) {
            outHeaders.location = `${AGY_REMOTE_MOUNT_PREFIX}${loc}`;
          }
        }
        if (setCookieHeader) {
          const prev = outHeaders['set-cookie'];
          outHeaders['set-cookie'] = Array.isArray(prev)
            ? [...prev, setCookieHeader]
            : prev
              ? [prev, setCookieHeader]
              : [setCookieHeader];
        }

        const isHtml = ct.includes('text/html') && !proxyRes.headers['content-encoding'];
        const isManifest =
          upstreamPath.split('?')[0] === '/__agy_manifest.webmanifest' &&
          !proxyRes.headers['content-encoding'];

        if (isHtml || isManifest) {
          const chunks: Buffer[] = [];
          proxyRes.on('data', (c: Buffer) => chunks.push(c));
          proxyRes.on('end', () => {
            const rawText = Buffer.concat(chunks).toString('utf8');
            const rewritten = isHtml
              ? rewriteAgyHtml(rawText, AGY_REMOTE_MOUNT_PREFIX, defaultLang)
              : rewriteManifestJson(rawText, AGY_REMOTE_MOUNT_PREFIX);
            const buf = Buffer.from(rewritten, 'utf8');
            outHeaders['content-length'] = String(buf.length);
            delete outHeaders['transfer-encoding'];
            delete outHeaders['content-encoding'];
            if (!res.headersSent) {
              res.writeHead(proxyRes.statusCode ?? 200, outHeaders as http.OutgoingHttpHeaders);
            }
            res.end(buf);
            resolve();
          });
          proxyRes.on('error', () => {
            if (!res.headersSent) res.writeHead(502);
            res.end();
            resolve();
          });
          return;
        }

        if (ct.includes('text/event-stream')) {
          outHeaders['cache-control'] = 'no-cache, no-transform';
          outHeaders['x-accel-buffering'] = 'no';
        }
        delete outHeaders['content-length'];
        if (proxyRes.headers['content-length'] && !ct.includes('text/event-stream')) {
          outHeaders['content-length'] = proxyRes.headers['content-length'];
        }
        if (!res.headersSent) {
          res.writeHead(proxyRes.statusCode ?? 200, outHeaders as http.OutgoingHttpHeaders);
        }
        proxyRes.pipe(res);
        proxyRes.on('end', resolve);
        proxyRes.on('close', resolve);
        res.on('close', () => {
          proxyReq.destroy();
          resolve();
        });
      },
    );

    proxyReq.on('error', (err) => {
      invalidateAgyUpstreamCache();
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(renderAgyOfflineHtml(err.message));
      } else {
        res.end();
      }
      resolve();
    });

    req.pipe(proxyReq);
  });

  return true;
}

export async function handleAgyRemoteUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  url: URL,
  deps: AgyRemoteHttpDeps & { authenticate?: (req: IncomingMessage) => AuthContext | null },
): Promise<boolean> {
  if (!url.pathname.startsWith(`${AGY_REMOTE_MOUNT_PREFIX}/`)) {
    return false;
  }
  const plugin = deps.engine.getInstalled(AGY_REMOTE_PLUGIN_ID);
  if (!plugin || !plugin.enabled) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return true;
  }
  const authCtx = deps.authenticate ? deps.authenticate(req) : null;
  const authCheck = checkAgyAuth(req, url, authCtx, deps);
  if (!authCheck.ok) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return true;
  }
  const upstreamUrl = await resolveAgyUpstreamUrl(plugin.config);
  if (!upstreamUrl) {
    socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return true;
  }
  const up = new URL(upstreamUrl);
  const port = Number(up.port || (up.protocol === 'https:' ? 443 : 80));
  const upstreamPath = stripTicketFromPath(req.url || `${url.pathname}${url.search}`);

  const backend = net.connect(port, up.hostname, () => {
    const headers: Record<string, string | string[] | undefined> = { ...req.headers };
    headers.host = up.host;
    if (typeof req.headers.origin === 'string') {
      headers.origin = rewriteHeaderUrl(req.headers.origin, upstreamUrl);
    }
    if (typeof req.headers.referer === 'string') {
      headers.referer = rewriteHeaderUrl(req.headers.referer, upstreamUrl);
    }
    delete headers['authorization'];
    let raw = `${req.method || 'GET'} ${upstreamPath} HTTP/1.1\r\n`;
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        for (const item of v) raw += `${k}: ${item}\r\n`;
      } else {
        raw += `${k}: ${v}\r\n`;
      }
    }
    raw += '\r\n';
    backend.write(raw);
    if (head && head.length > 0) backend.write(head);
    backend.pipe(socket);
    socket.pipe(backend);
  });
  backend.on('error', () => {
    invalidateAgyUpstreamCache();
    socket.destroy();
  });
  socket.on('error', () => backend.destroy());
  return true;
}

/**
 * Optional SSE bridge forwarding `task_done` events from local agy-remote into
 * RokBot's native notifications feed & SSE bus.
 */
export class AgyRemoteEventBridge {
  private stopped = true;
  private req: http.ClientRequest | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private backoffMs = 3_000;

  constructor(
    private readonly db: HostDatabase,
    private readonly bus: EventBus,
    private readonly engine: PluginEngine,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.req) {
      try {
        this.req.destroy();
      } catch {
        // ignore
      }
      this.req = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(30_000, Math.round(this.backoffMs * 1.6));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
    this.retryTimer.unref?.();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    const plugin = this.engine.getInstalled(AGY_REMOTE_PLUGIN_ID);
    if (!plugin || !plugin.enabled || plugin.config.forwardNotificationsToRokBot === false) {
      this.scheduleReconnect();
      return;
    }
    const upstreamUrl = await resolveAgyUpstreamUrl(plugin.config);
    if (!upstreamUrl || this.stopped) {
      this.scheduleReconnect();
      return;
    }
    const u = new URL('/__agy_events', upstreamUrl);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname,
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          this.scheduleReconnect();
          return;
        }
        this.backoffMs = 3_000;
        let buf = '';
        let eventName = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buf += chunk;
          let idx: number;
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx).replace(/\r$/, '');
            buf = buf.slice(idx + 1);
            if (!line) {
              eventName = '';
              continue;
            }
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:') && eventName === 'task_done') {
              try {
                const parsed = JSON.parse(line.slice(5).trim()) as { id?: string; title?: string; elapsedSec?: number };
                this.broadcastTaskDone(parsed);
              } catch {
                // ignore malformed SSE JSON
              }
            }
          }
        });
        res.on('end', () => this.scheduleReconnect());
        res.on('close', () => this.scheduleReconnect());
      },
    );
    req.on('error', () => this.scheduleReconnect());
    req.end();
    this.req = req;
  }

  private broadcastTaskDone(info: { id?: string; title?: string; elapsedSec?: number }): void {
    const title = '反重力 · 任务完成';
    const body = info.title ? `${info.title}${info.elapsedSec ? ` (${info.elapsedSec}s)` : ''}` : 'Antigravity 对话任务已完成';
    const now = Date.now();
    const users = this.db.db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
    for (const u of users) {
      const id = `agy-done-${crypto.randomUUID()}`;
      try {
        this.db.db
          .prepare(
            `INSERT INTO notifications (id, user_id, agent_id, type, title, body, deep_link, read, created_at_ms)
             VALUES (?, ?, ?, 'plugin', ?, ?, 'rokbot://plugins/agy-remote', 0, ?)`,
          )
          .run(id, u.id, 'main', title, body, now);
      } catch {
        // tolerate schema variations in older DBs
      }
      this.bus.publishNotification(u.id, {
        id,
        type: 'plugin',
        agentId: 'main',
        title,
        body,
        deepLink: 'rokbot://plugins/agy-remote',
        createdAt: new Date(now).toISOString(),
        read: false,
      });
    }
  }
}
