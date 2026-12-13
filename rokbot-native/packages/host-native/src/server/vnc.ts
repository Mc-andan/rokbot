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

const VNC_EMBED_STYLE = `<style id="rokbot-vnc-embed-style">
html, body, #noVNC_container, #noVNC_screen {
  margin: 0 !important;
  padding: 0 !important;
  width: 100% !important;
  height: 100% !important;
  overflow: hidden !important;
  background: #0B1120 !important;
  border-radius: 0 !important;
}
#noVNC_container > div,
#noVNC_screen > div {
  margin: 0 !important;
  padding: 0 !important;
  width: 100% !important;
  height: 100% !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  overflow: hidden !important;
  background: #0B1120 !important;
}
html[data-rokbot-fit="off"] #noVNC_container > div,
html[data-rokbot-fit="off"] #noVNC_screen > div {
  overflow: auto !important;
}
html[data-rokbot-fit="scale"] #noVNC_container canvas,
html[data-rokbot-fit="scale"] #noVNC_screen canvas {
  max-width: 100% !important;
  max-height: 100% !important;
  object-fit: contain !important;
  margin: auto !important;
}
#noVNC_control_bar_anchor,
#noVNC_hint_anchor,
#noVNC_control_bar_hint,
#noVNC_status,
#noVNC_transition,
#noVNC_connect_dlg {
  position: fixed !important;
  left: -9999px !important;
  top: -9999px !important;
  width: 1px !important;
  height: 1px !important;
  opacity: 0 !important;
  pointer-events: none !important;
  overflow: hidden !important;
}
</style>`;

const VNC_EMBED_SCRIPT = `<script id="rokbot-vnc-embed-bridge">
(function () {
  if (window.__rokbotVncBridgeInstalled) return;
  window.__rokbotVncBridgeInstalled = true;

  var docEl = document.documentElement;
  var params = new URLSearchParams(window.location.search || '');
  var resizeParam = params.get('resize');
  var viewOnlyParamRaw = params.get('view_only');
  var desiredViewOnly =
    viewOnlyParamRaw === 'true' || viewOnlyParamRaw === '1'
      ? true
      : viewOnlyParamRaw === 'false' || viewOnlyParamRaw === '0'
        ? false
        : null;
  var desiredResizeMode =
    resizeParam === 'off' ? 'off' : resizeParam === 'remote' ? 'remote' : 'scale';

  function applyFitAttr(mode) {
    docEl.setAttribute('data-rokbot-fit', mode === 'off' ? 'off' : mode === 'remote' ? 'remote' : 'scale');
  }
  applyFitAttr(desiredResizeMode);

  function getCanvas() {
    return document.querySelector('#noVNC_container canvas, #noVNC_screen canvas');
  }
  function getViewOnlyInput() {
    return document.getElementById('noVNC_setting_view_only') || document.getElementById('noVNC_view_only_input');
  }
  function getResizeSelect() {
    return document.getElementById('noVNC_setting_resize');
  }
  function getClipboardInput() {
    return document.getElementById('noVNC_clipboard_text');
  }
  function getKeyboardInput() {
    return document.getElementById('noVNC_keyboardinput');
  }
  function getCtrlAltDelButton() {
    return document.getElementById('noVNC_send_ctrl_alt_del_button') || document.getElementById('noVNC_ctrl_alt_del_button');
  }

  var controlsSyncedOnce = false;

  function isConnected() {
    return docEl.classList.contains('noVNC_connected');
  }
  function getViewOnly() {
    if (desiredViewOnly !== null && !controlsSyncedOnce) return desiredViewOnly;
    var input = getViewOnlyInput();
    if (input && typeof input.checked === 'boolean') return input.checked;
    return desiredViewOnly === true;
  }
  function getResizeMode() {
    var sel = getResizeSelect();
    if (sel && sel.value) return sel.value;
    return desiredResizeMode;
  }

  var hasConnectedOnce = isConnected();
  var lastConnected = hasConnectedOnce;
  var currentPhase = hasConnectedOnce ? 'connected' : 'disconnected';

  function buildState() {
    var canvas = getCanvas();
    var width = canvas && canvas.width ? canvas.width : 0;
    var height = canvas && canvas.height ? canvas.height : 0;
    return {
      rokbotVnc: 1,
      phase: currentPhase,
      connected: isConnected(),
      width: width,
      height: height,
      viewOnly: getViewOnly(),
      resizeMode: getResizeMode(),
    };
  }

  function emitState() {
    if (!controlsSyncedOnce && (getViewOnlyInput() || getResizeSelect())) {
      syncControls();
    }
    var state = buildState();
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(state, '*');
      }
    } catch (_e) {}
    try {
      if (window.RokBotVncBridge && typeof window.RokBotVncBridge.onState === 'function') {
        window.RokBotVncBridge.onState(JSON.stringify(state));
      }
    } catch (_e) {}
    try {
      if (
        window.webkit &&
        window.webkit.messageHandlers &&
        window.webkit.messageHandlers.rokbotVnc &&
        typeof window.webkit.messageHandlers.rokbotVnc.postMessage === 'function'
      ) {
        window.webkit.messageHandlers.rokbotVnc.postMessage(state);
      }
    } catch (_e) {}
    return state;
  }

  function focusCanvas() {
    if (getViewOnly()) return false;
    var canvas = getCanvas();
    if (!canvas) return false;
    try {
      canvas.focus({ preventScroll: true });
    } catch (_e) {
      try { canvas.focus(); } catch (_e2) {}
    }
    return true;
  }

  function syncControls() {
    var vo = getViewOnlyInput();
    if (desiredViewOnly !== null && vo) {
      if (vo.checked !== desiredViewOnly) {
        vo.checked = desiredViewOnly;
        vo.dispatchEvent(new Event('change', { bubbles: true }));
      }
      controlsSyncedOnce = true;
    } else if (desiredViewOnly === null && vo) {
      controlsSyncedOnce = true;
    }
    var rs = getResizeSelect();
    if (rs && rs.value !== desiredResizeMode) {
      rs.value = desiredResizeMode;
      rs.dispatchEvent(new Event('change', { bubbles: true }));
    }
    applyFitAttr(desiredResizeMode);
  }

  function resolveKeyCode(key, explicitCode) {
    if (explicitCode) return explicitCode;
    var map = {
      Escape: 'Escape',
      Tab: 'Tab',
      Enter: 'Enter',
      Backspace: 'Backspace',
      Delete: 'Delete',
      Space: 'Space',
      ' ': 'Space',
      ArrowUp: 'ArrowUp',
      ArrowDown: 'ArrowDown',
      ArrowLeft: 'ArrowLeft',
      ArrowRight: 'ArrowRight',
      Home: 'Home',
      End: 'End',
      PageUp: 'PageUp',
      PageDown: 'PageDown',
      Control: 'ControlLeft',
      Alt: 'AltLeft',
      Shift: 'ShiftLeft',
      Meta: 'MetaLeft',
    };
    if (map[key]) return map[key];
    if (typeof key === 'string' && key.length === 1) {
      var up = key.toUpperCase();
      if (up >= 'A' && up <= 'Z') return 'Key' + up;
      if (key >= '0' && key <= '9') return 'Digit' + key;
    }
    return '';
  }

  function dispatchKeyEvt(target, type, opts) {
    var evt = new KeyboardEvent(type, {
      key: opts.key,
      code: opts.code || '',
      ctrlKey: Boolean(opts.ctrlKey),
      altKey: Boolean(opts.altKey),
      shiftKey: Boolean(opts.shiftKey),
      metaKey: Boolean(opts.metaKey),
      bubbles: true,
      cancelable: true,
    });
    return target.dispatchEvent(evt);
  }

  function sendKey(cmd) {
    var key = typeof cmd.key === 'string' ? cmd.key : '';
    if (!key) return { ok: false };
    var target = getCanvas() || getKeyboardInput() || document;
    var code = resolveKeyCode(key, cmd.code);
    var mods = [];
    if (cmd.ctrl && key !== 'Control') mods.push({ key: 'Control', code: 'ControlLeft' });
    if (cmd.alt && key !== 'Alt') mods.push({ key: 'Alt', code: 'AltLeft' });
    if (cmd.shift && key !== 'Shift') mods.push({ key: 'Shift', code: 'ShiftLeft' });
    if (cmd.meta && key !== 'Meta') mods.push({ key: 'Meta', code: 'MetaLeft' });

    for (var i = 0; i < mods.length; i++) {
      dispatchKeyEvt(target, 'keydown', {
        key: mods[i].key,
        code: mods[i].code,
        ctrlKey: cmd.ctrl,
        altKey: cmd.alt,
        shiftKey: cmd.shift,
        metaKey: cmd.meta,
      });
    }
    dispatchKeyEvt(target, 'keydown', {
      key: key,
      code: code,
      ctrlKey: cmd.ctrl,
      altKey: cmd.alt,
      shiftKey: cmd.shift,
      metaKey: cmd.meta,
    });
    dispatchKeyEvt(target, 'keyup', {
      key: key,
      code: code,
      ctrlKey: cmd.ctrl,
      altKey: cmd.alt,
      shiftKey: cmd.shift,
      metaKey: cmd.meta,
    });
    for (var j = mods.length - 1; j >= 0; j--) {
      dispatchKeyEvt(target, 'keyup', {
        key: mods[j].key,
        code: mods[j].code,
        ctrlKey: cmd.ctrl,
        altKey: cmd.alt,
        shiftKey: cmd.shift,
        metaKey: cmd.meta,
      });
    }
    emitState();
    return { ok: true };
  }

  function typeText(cmd) {
    var text = typeof cmd.text === 'string' ? cmd.text : String(cmd.text == null ? '' : cmd.text);
    if (!text) return { ok: true, length: 0 };
    var canvas = getCanvas();
    var kbi = getKeyboardInput();
    if (canvas) {
      var chars = Array.from(text);
      for (var i = 0; i < chars.length; i++) {
        var ch = chars[i];
        if (ch === '\\n' || ch === '\\r') {
          dispatchKeyEvt(canvas, 'keydown', { key: 'Enter', code: 'Enter' });
          dispatchKeyEvt(canvas, 'keyup', { key: 'Enter', code: 'Enter' });
        } else if (ch === '\\t') {
          dispatchKeyEvt(canvas, 'keydown', { key: 'Tab', code: 'Tab' });
          dispatchKeyEvt(canvas, 'keyup', { key: 'Tab', code: 'Tab' });
        } else {
          dispatchKeyEvt(canvas, 'keydown', { key: ch, code: '' });
          dispatchKeyEvt(canvas, 'keyup', { key: ch, code: '' });
        }
      }
    } else if (kbi) {
      kbi.value = (kbi.value || '') + text;
      kbi.dispatchEvent(new Event('input', { bubbles: true }));
    }
    emitState();
    return { ok: Boolean(canvas || kbi), length: text.length };
  }

  window.__rokbotVncExec = function (cmd) {
    if (!cmd || typeof cmd !== 'object') return { ok: false };
    var action = cmd.rokbotVncCmd || cmd.cmd || cmd.type;
    switch (action) {
      case 'setViewOnly': {
        desiredViewOnly = Boolean(cmd.value);
        var vo = getViewOnlyInput();
        if (vo) {
          vo.checked = desiredViewOnly;
          vo.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (!desiredViewOnly) focusCanvas();
        return emitState();
      }
      case 'setResizeMode': {
        var normalized = cmd.mode === 'off' ? 'off' : cmd.mode === 'remote' ? 'remote' : 'scale';
        desiredResizeMode = normalized;
        applyFitAttr(normalized);
        var rs = getResizeSelect();
        if (rs) {
          rs.value = normalized;
          rs.dispatchEvent(new Event('change', { bubbles: true }));
        }
        try { window.dispatchEvent(new Event('resize')); } catch (_e) {}
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(function () {
            try { window.dispatchEvent(new Event('resize')); } catch (_e) {}
            emitState();
          });
        }
        return emitState();
      }
      case 'sendClipboard': {
        var str = typeof cmd.text === 'string' ? cmd.text : String(cmd.text == null ? '' : cmd.text);
        var cb = getClipboardInput();
        if (cb) {
          cb.value = str;
          cb.dispatchEvent(new Event('input', { bubbles: true }));
          cb.dispatchEvent(new Event('change', { bubbles: true }));
        }
        emitState();
        return { ok: Boolean(cb), length: str.length };
      }
      case 'sendCtrlAltDel': {
        var btn = getCtrlAltDelButton();
        if (btn) {
          btn.click();
          emitState();
          return { ok: true };
        }
        return sendKey({ key: 'Delete', code: 'Delete', ctrl: true, alt: true });
      }
      case 'focus': {
        var focused = focusCanvas();
        emitState();
        return { ok: focused };
      }
      case 'typeText':
        return typeText(cmd);
      case 'sendKey':
        return sendKey(cmd);
      case 'getState':
        return buildState();
      default:
        return { ok: false, error: 'unknown command' };
    }
  };

  window.addEventListener('message', function (e) {
    var data = e && e.data;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (_e) { return; }
    }
    if (data && data.rokbotVncCmd) {
      window.__rokbotVncExec(data);
    }
  });

  function schedulePostConnectAdjust() {
    var delays = [80, 250, 600];
    for (var i = 0; i < delays.length; i++) {
      setTimeout(function () {
        syncControls();
        try { window.dispatchEvent(new Event('resize')); } catch (_e) {}
        focusCanvas();
        emitState();
      }, delays[i]);
    }
  }

  var observedCanvas = null;
  var resizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(function () {
        try { window.dispatchEvent(new Event('resize')); } catch (_e) {}
        if (document.readyState !== 'loading' || isConnected()) {
          emitState();
        }
      })
    : null;

  if (resizeObserver) {
    resizeObserver.observe(docEl);
  }

  function ensureCanvasObserved() {
    if (!resizeObserver) return;
    var canvas = getCanvas();
    if (canvas && canvas !== observedCanvas) {
      observedCanvas = canvas;
      resizeObserver.observe(canvas);
    }
  }

  var classObserver = new MutationObserver(function () {
    var nowConnected = isConnected();
    if (nowConnected !== lastConnected) {
      lastConnected = nowConnected;
      if (nowConnected) {
        currentPhase = hasConnectedOnce ? 'reconnected' : 'connected';
        hasConnectedOnce = true;
        syncControls();
        ensureCanvasObserved();
        schedulePostConnectAdjust();
      } else {
        currentPhase = 'disconnected';
      }
      emitState();
    }
  });
  classObserver.observe(docEl, { attributes: true, attributeFilter: ['class'] });

  function onReady() {
    syncControls();
    ensureCanvasObserved();
    if (document.body) {
      var domObserver = new MutationObserver(function () {
        ensureCanvasObserved();
      });
      domObserver.observe(document.body, { childList: true, subtree: true });
    }
    if (isConnected()) {
      schedulePostConnectAdjust();
      emitState();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
</script>`;

export function injectVncEmbedBridge(html: string): string {
  const payload = `${VNC_EMBED_STYLE}\n${VNC_EMBED_SCRIPT}`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, (match) => `${payload}\n${match}`);
  }
  return `${payload}\n${html}`;
}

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
    // Extract query ticket (direct `?ticket=` or nested inside `?path=vnc/...?ticket=...`)
    // BEFORE falling back to cookies so a stale cookie never overrides a fresh URL ticket.
    let queryTicket = url.searchParams.get('ticket') ?? undefined;
    const nestedPath = url.searchParams.get('path');
    if (!queryTicket && nestedPath) {
      const qIdx = nestedPath.indexOf('?');
      if (qIdx >= 0) {
        const sp = new URLSearchParams(nestedPath.slice(qIdx + 1));
        queryTicket = sp.get('ticket') ?? undefined;
      }
    }
    const effectiveTicket = queryTicket ?? cookies[`rokbot_vnc_${parsed.slot}`];

    const valid = this.boxManager.validateVncTicket(effectiveTicket);
    if (effectiveTicket && !valid) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid or expired vnc ticket' }));
      return true;
    }

    const isHtmlAsset = parsed.asset.endsWith('.html');
    const shouldInjectBridge = isHtmlAsset && url.searchParams.get('raw') !== '1';

    const remoteOrigin = this.boxManager.getRemoteVncOrigin(parsed.slot);
    if (remoteOrigin) {
      try {
        const target = new URL(`${remoteOrigin.replace(/\/+$/, '')}/${parsed.asset}${url.search}`);
        const upstream = await fetch(target, { headers: { Accept: req.headers.accept ?? '*/*' } });
        let buf = Buffer.from(await upstream.arrayBuffer());
        const ext = parsed.asset.split('.').pop() ?? '';
        const contentType = upstream.headers.get('content-type') ?? MIME_BY_EXT[ext] ?? 'application/octet-stream';
        if (shouldInjectBridge && upstream.status >= 200 && upstream.status < 300) {
          buf = Buffer.from(injectVncEmbedBridge(buf.toString('utf8')), 'utf8');
        }
        const headers: Record<string, string | string[]> = {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
          'Content-Length': String(buf.length),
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
      const baseHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>RokBot Box Viewer (${parsed.slot})</title>
<style>body{margin:0;background:#111318;color:#e5e7eb;font:14px/1.5 system-ui,sans-serif;display:grid;place-items:center;height:100vh}
.card{padding:24px 28px;border:1px solid #2a2f3a;border-radius:14px;background:#1a1e26;max-width:460px;text-align:center}
code{background:#0f1217;padding:2px 6px;border-radius:6px}</style></head>
<body><div class="card"><h2>RokBot Computer (${parsed.slot})</h2>
<p>VNC proxy slot <code>${parsed.slot}</code> is active.</p>
<p>Start <code>boxd</code> with noVNC or configure <code>ROKBOT_BOX_VNC_URL</code> for live framebuffer streaming.</p></div></body></html>`;
      const html = shouldInjectBridge ? injectVncEmbedBridge(baseHtml) : baseHtml;
      const htmlBuf = Buffer.from(html, 'utf8');
      const headers: Record<string, string> = {
        'Content-Type': MIME_BY_EXT.html!,
        'Cache-Control': 'no-store',
        'Content-Length': String(htmlBuf.length),
      };
      if (effectiveTicket && valid) {
        headers['Set-Cookie'] = cookie(`rokbot_vnc_${parsed.slot}`, effectiveTicket, {
          path: `/vnc/${parsed.slot}`,
          maxAgeSec: 1800,
        });
      }
      res.writeHead(200, headers);
      res.end(htmlBuf);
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
