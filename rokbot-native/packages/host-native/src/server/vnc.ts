import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import type { BoxManager } from '../box/client.js';
import { cookie, parseCookies } from '../util/http.js';

const VNC_SAFE_CHARS_RE = /^[a-zA-Z0-9_.@/-]+$/;
const VNC_STATIC_EXT_RE =
  '(?:html|js|mjs|css|json|svg|png|gif|jpg|jpeg|webp|ico|woff|woff2|ttf|otf|mp3|ogg|oga|wav|map)';
const VNC_ASSET_RE = new RegExp(
  `^(?:[a-zA-Z0-9_.-]+\\.(?:html|json)|(?:app|core|vendor|include|utils)\\/.+\\.${VNC_STATIC_EXT_RE})$`,
);

const MIME_BY_EXT: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  mjs: 'application/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
  map: 'application/json',
};

export function parseVncPath(rawPathname: string): { slot: 'desktop' | 'fork'; asset: string; isWs: boolean } | null {
  // Normalize legacy double-slash //vnc/...
  const pathname = rawPathname.replace(/^\/+/, '/');
  const m = /^\/vnc\/(desktop|fork)\/(.+)$/.exec(pathname);
  if (!m) return null;
  const slot = m[1] as 'desktop' | 'fork';
  const asset = m[2]!;
  if (asset.includes('..') || asset.includes('\\') || !VNC_SAFE_CHARS_RE.test(asset)) return null;
  const segments = asset.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
  if (asset === 'websockify') return { slot, asset, isWs: true };
  if (!VNC_ASSET_RE.test(asset)) return null;
  return { slot, asset, isWs: false };
}

export class VncProxy {
  constructor(private readonly boxManager: BoxManager) {}

  async handleHttp(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const parsed = parseVncPath(url.pathname);
    if (!parsed || parsed.isWs) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid vnc path' }));
      return true;
    }

    const cookies = parseCookies(req.headers.cookie);
    const ticket = url.searchParams.get('ticket') ?? cookies[`rokbot_vnc_${parsed.slot}`];

    // Extract ticket from `path` query if embedded in vnc.html?path=vnc/desktop/websockify%3Fticket%3D...
    let effectiveTicket = ticket;
    const nestedPath = url.searchParams.get('path');
    if (!effectiveTicket && nestedPath) {
      const qIdx = nestedPath.indexOf('?');
      if (qIdx >= 0) {
        const sp = new URLSearchParams(nestedPath.slice(qIdx + 1));
        effectiveTicket = sp.get('ticket') ?? undefined;
      }
    }

    const valid = this.boxManager.validateVncTicket(effectiveTicket);
    if (effectiveTicket && !valid) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid or expired vnc ticket' }));
      return true;
    }

    const remoteOrigin = this.boxManager.getRemoteVncOrigin(parsed.slot);
    if (remoteOrigin) {
      try {
        const target = new URL(`${remoteOrigin.replace(/\/+$/, '')}/${parsed.asset}${url.search}`);
        const upstream = await fetch(target, { headers: { Accept: req.headers.accept ?? '*/*' } });
        const buf = Buffer.from(await upstream.arrayBuffer());
        const headers: Record<string, string | string[]> = {
          'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        };
        if (effectiveTicket && valid) {
          headers['Set-Cookie'] = cookie(`rokbot_vnc_${parsed.slot}`, effectiveTicket, {
            path: `/vnc/${parsed.slot}`,
            maxAgeSec: 1800,
          });
        }
        res.writeHead(upstream.status, headers);
        res.end(buf);
        return true;
      } catch {
        // Fall through to cleanroom built-in viewer when remote noVNC is not running
      }
    }

    if (parsed.asset.endsWith('.html')) {
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>RokBot Box Viewer (${parsed.slot})</title>
<style>body{margin:0;background:#111318;color:#e5e7eb;font:14px/1.5 system-ui,sans-serif;display:grid;place-items:center;height:100vh}
.card{padding:24px 28px;border:1px solid #2a2f3a;border-radius:14px;background:#1a1e26;max-width:460px;text-align:center}
code{background:#0f1217;padding:2px 6px;border-radius:6px}</style></head>
<body><div class="card"><h2>RokBot Computer (${parsed.slot})</h2>
<p>VNC proxy slot <code>${parsed.slot}</code> is active.</p>
<p>Start <code>boxd</code> with noVNC or configure <code>ROKBOT_BOX_VNC_URL</code> for live framebuffer streaming.</p></div></body></html>`;
      const headers: Record<string, string> = {
        'Content-Type': MIME_BY_EXT.html!,
        'Cache-Control': 'no-store',
      };
      if (effectiveTicket && valid) {
        headers['Set-Cookie'] = cookie(`rokbot_vnc_${parsed.slot}`, effectiveTicket, {
          path: `/vnc/${parsed.slot}`,
          maxAgeSec: 1800,
        });
      }
      res.writeHead(200, headers);
      res.end(html);
      return true;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'vnc asset unavailable' }));
    return true;
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, url: URL): void {
    const parsed = parseVncPath(url.pathname);
    if (!parsed || !parsed.isWs) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const cookies = parseCookies(req.headers.cookie);
    const ticket = url.searchParams.get('ticket') ?? cookies[`rokbot_vnc_${parsed.slot}`];
    const valid = this.boxManager.validateVncTicket(ticket);
    if (!valid) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const remoteOrigin = this.boxManager.getRemoteVncOrigin(parsed.slot);
    if (!remoteOrigin) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const targetUrl = new URL(remoteOrigin);
    const port = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80));
    const tokenParam = url.searchParams.get('token') ?? valid.token;
    const upstreamPath =
      parsed.slot === 'desktop'
        ? '/websockify'
        : `/websockify${tokenParam ? `?token=${encodeURIComponent(tokenParam)}` : ''}`;

    const upstreamHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      const lk = k.toLowerCase();
      if (lk === 'host' || lk === 'origin' || lk === 'cookie') continue;
      upstreamHeaders[k] = v;
    }
    upstreamHeaders.host = targetUrl.host;
    upstreamHeaders.origin = targetUrl.origin;

    const requester = targetUrl.protocol === 'https:' ? https : http;
    const upstreamReq = requester.request({
      host: targetUrl.hostname,
      port,
      path: upstreamPath,
      method: 'GET',
      headers: upstreamHeaders,
    });

    upstreamReq.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
      const headers = [
        `HTTP/1.1 101 Switching Protocols`,
        ...Object.entries(upstreamRes.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`),
        '',
        '',
      ].join('\r\n');
      socket.write(headers);
      if (upstreamHead.length > 0) socket.write(upstreamHead);
      if (head.length > 0) upstreamSocket.write(head);
      upstreamSocket.pipe(socket);
      socket.pipe(upstreamSocket);
      socket.on('error', () => upstreamSocket.destroy());
      upstreamSocket.on('error', () => socket.destroy());
    });

    upstreamReq.on('response', (upstreamRes) => {
      socket.write(`HTTP/1.1 ${upstreamRes.statusCode ?? 502} Bad Gateway\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    });

    upstreamReq.on('error', () => {
      if (socket instanceof net.Socket && !socket.destroyed) {
        socket.write('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
        socket.destroy();
      }
    });

    upstreamReq.end();
  }
}
