import type { BoxClientLike } from '../box/client.js';

export type BoxBrowserAction = 'navigate' | 'snapshot' | 'act' | 'eval';

const ALLOWED_NAV_PROTOCOLS = new Set(['http:', 'https:', 'about:']);

/** Validate a URL passed to `box_browser_navigate` (rejects `file://`, `javascript:`, etc.). */
export function validateBrowserUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error('url is required');
  if (trimmed === 'about:blank') return 'about:blank';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid browser URL: ${trimmed}`);
  }
  if (!ALLOWED_NAV_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
    throw new Error(`Blocked browser URL protocol: ${parsed.protocol} (only http/https/about:blank allowed)`);
  }
  return parsed.toString();
}

const PYTHON_CDP_DRIVER = String.raw`
import base64
import hashlib
import json
import os
import socket
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request

CDP_HTTP = "http://127.0.0.1:9222"
PROFILE_DIR = "/home/box/.config/chromium-box/disp-1"

def http_json(path, method="GET", timeout=3.0):
    req = urllib.request.Request(CDP_HTTP + path, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {}

def cdp_ready():
    try:
        data = http_json("/json/list", timeout=1.5)
        return isinstance(data, list)
    except Exception:
        return False

def ensure_browser():
    if cdp_ready():
        return
    # Remove stale profile lock artifacts so Chromium never blocks on xmessage dialog.
    for fn in ("SingletonLock", "SingletonSocket", "SingletonCookie"):
        fp = os.path.join(PROFILE_DIR, fn)
        try:
            if os.path.lexists(fp):
                os.unlink(fp)
        except Exception:
            pass
    env = os.environ.copy()
    env.setdefault("DISPLAY", ":1")
    env["CHROMIUM_CDP_PORT"] = "9222"
    os.makedirs(PROFILE_DIR, exist_ok=True)
    log_f = open("/tmp/chromium-cdp.log", "ab")
    subprocess.Popen(
        ["/usr/local/bin/chromium-box", "about:blank"],
        env=env,
        stdout=log_f,
        stderr=log_f,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
    )
    deadline = time.time() + 10.0
    while time.time() < deadline:
        if cdp_ready():
            return
        time.sleep(0.25)
    raise RuntimeError("Chromium CDP did not start on 127.0.0.1:9222 within 10s")

def get_page_ws_url():
    targets = http_json("/json/list", timeout=3.0)
    pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]
    if not pages:
        try:
            created = http_json("/json/new?about:blank", method="PUT", timeout=3.0)
        except Exception:
            created = http_json("/json/new?about:blank", method="GET", timeout=3.0)
        if created.get("webSocketDebuggerUrl"):
            return created["webSocketDebuggerUrl"]
        targets = http_json("/json/list", timeout=3.0)
        pages = [t for t in targets if t.get("type") == "page" and t.get("webSocketDebuggerUrl")]
    if not pages:
        raise RuntimeError("No debuggable Chromium page target available")
    return pages[0]["webSocketDebuggerUrl"]

class MiniWS:
    def __init__(self, url, timeout=20.0):
        u = urllib.parse.urlparse(url)
        host = u.hostname or "127.0.0.1"
        port = u.port or 9222
        path = (u.path or "/") + (("?" + u.query) if u.query else "")
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("WebSocket handshake closed unexpectedly")
            buf += chunk
        header, rest = buf.split(b"\r\n\r\n", 1)
        if b"101" not in header.split(b"\r\n", 1)[0]:
            raise RuntimeError("WebSocket handshake rejected: " + header.decode("latin1", errors="replace")[:200])
        self._buf = bytearray(rest)
        self._next_id = 1

    def _read_exact(self, n):
        while len(self._buf) < n:
            chunk = self.sock.recv(max(4096, n - len(self._buf)))
            if not chunk:
                raise RuntimeError("WebSocket EOF")
            self._buf.extend(chunk)
        out = bytes(self._buf[:n])
        del self._buf[:n]
        return out

    def _send_frame(self, payload, opcode=1):
        data = payload.encode("utf-8") if isinstance(payload, str) else payload
        mask = os.urandom(4)
        length = len(data)
        header = bytearray([0x80 | opcode])
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
        self.sock.sendall(bytes(header) + masked)

    def _recv_message(self):
        chunks = []
        while True:
            b1, b2 = self._read_exact(2)
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if masked else None
            payload = self._read_exact(length)
            if mask is not None:
                payload = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
            if opcode == 9:  # ping
                self._send_frame(payload, opcode=10)
                continue
            if opcode == 10:  # pong
                continue
            if opcode == 8:  # close
                raise RuntimeError("WebSocket closed by browser")
            chunks.append(payload)
            if fin:
                return b"".join(chunks).decode("utf-8", errors="replace")

    def call(self, method, params=None, timeout=20.0):
        self.sock.settimeout(timeout)
        cid = self._next_id
        self._next_id += 1
        msg = {"id": cid, "method": method}
        if params is not None:
            msg["params"] = params
        self._send_frame(json.dumps(msg))
        deadline = time.time() + timeout
        while time.time() < deadline:
            raw = self._recv_message()
            obj = json.loads(raw)
            if obj.get("id") == cid:
                if "error" in obj:
                    raise RuntimeError(f"CDP {method} error: {obj['error']}")
                return obj.get("result") or {}
        raise RuntimeError(f"CDP {method} timed out")

    def eval_js(self, expression, timeout=15.0):
        res = self.call(
            "Runtime.evaluate",
            {"expression": expression, "awaitPromise": True, "returnByValue": True},
            timeout=timeout,
        )
        if res.get("exceptionDetails"):
            ex = res["exceptionDetails"]
            desc = (ex.get("exception") or {}).get("description") or ex.get("text") or "JS exception"
            raise RuntimeError(desc)
        return (res.get("result") or {}).get("value")

    def close(self):
        try:
            self.sock.close()
        except Exception:
            pass

def wait_for_load(ws, wait_ms=600):
    deadline = time.time() + 12.0
    while time.time() < deadline:
        try:
            st = ws.eval_js("document.readyState", timeout=5.0)
            if st in ("complete", "interactive"):
                break
        except Exception:
            pass
        time.sleep(0.2)
    if wait_ms > 0:
        time.sleep(min(wait_ms, 5000) / 1000.0)

SNAPSHOT_JS = """((maxText, maxEls) => {
  const isVis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const candidates = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="link"],[contenteditable="true"]'));
  const elements = [];
  let idx = 1;
  for (const el of candidates) {
    if (!isVis(el)) continue;
    const ref = 'e' + idx++;
    el.setAttribute('data-rok-ref', ref);
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || '';
    const txt = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    const rec = { ref, tag };
    if (role) rec.role = role;
    if (txt) rec.text = txt;
    if (tag === 'a' && el.href) rec.href = String(el.href).slice(0, 240);
    if (el.getAttribute('placeholder')) rec.placeholder = el.getAttribute('placeholder').slice(0, 80);
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (el.type) rec.type = el.type;
      if (typeof el.value === 'string' && el.value) rec.value = el.value.slice(0, 80);
    }
    elements.push(rec);
    if (elements.length >= maxEls) break;
  }
  const bodyText = (document.body ? (document.body.innerText || '') : '').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, maxText);
  return {
    url: location.href,
    title: document.title || '',
    text: bodyText,
    interactiveCount: elements.length,
    elements,
  };
})"""

def main():
    payload = json.loads(base64.b64decode(sys.argv[1]).decode("utf-8"))
    op = payload.get("op")
    args = payload.get("args") or {}

    ensure_browser()
    ws_url = get_page_ws_url()
    ws = MiniWS(ws_url, timeout=25.0)
    try:
        ws.call("Page.enable")
        ws.call("Runtime.enable")

        if op == "navigate":
            nav_action = (args.get("action") or "goto").lower()
            wait_ms = int(args.get("waitMs") or 600)
            if nav_action == "goto":
                url = args.get("url") or "about:blank"
                ws.call("Page.navigate", {"url": url})
            elif nav_action == "reload":
                ws.call("Page.reload")
            elif nav_action in ("back", "forward"):
                hist = ws.call("Page.getNavigationHistory")
                entries = hist.get("entries") or []
                cur_idx = int(hist.get("currentIndex") or 0)
                target_idx = cur_idx - 1 if nav_action == "back" else cur_idx + 1
                if 0 <= target_idx < len(entries):
                    ws.call("Page.navigateToHistoryEntry", {"entryId": entries[target_idx]["id"]})
            wait_for_load(ws, wait_ms)
            snap = ws.eval_js(f"{SNAPSHOT_JS}(1200, 30)")
            print(json.dumps({
                "ok": True,
                "url": snap.get("url", ""),
                "title": snap.get("title", ""),
                "textPreview": snap.get("text", ""),
                "interactiveCount": snap.get("interactiveCount", 0),
            }, ensure_ascii=False))
            return

        if op == "snapshot":
            max_text = max(200, min(16000, int(args.get("maxTextChars") or 6000)))
            max_els = max(1, min(120, int(args.get("maxElements") or 60)))
            snap = ws.eval_js(f"{SNAPSHOT_JS}({max_text}, {max_els})")
            print(json.dumps({"ok": True, **snap}, ensure_ascii=False))
            return

        if op == "act":
            act = (args.get("action") or "click").lower()
            ref = args.get("ref") or ""
            selector = args.get("selector") or (f'[data-rok-ref="{ref}"]' if ref else "")
            if act == "wait":
                wait_ms = max(50, min(10000, int(args.get("waitMs") or 500)))
                time.sleep(wait_ms / 1000.0)
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"waited {wait_ms}ms", **info}, ensure_ascii=False))
                return
            if act == "scroll":
                dy = int(args.get("deltaY") or 600)
                ws.eval_js(f"window.scrollBy(0, {dy})")
                time.sleep(0.25)
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"scrolled {dy}px", **info}, ensure_ascii=False))
                return
            if act == "press":
                key = str(args.get("key") or "Enter")
                ws.call("Input.dispatchKeyEvent", {"type": "keyDown", "key": key, "text": "\r" if key == "Enter" else ""})
                ws.call("Input.dispatchKeyEvent", {"type": "keyUp", "key": key})
                time.sleep(0.3)
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"pressed {key}", **info}, ensure_ascii=False))
                return
            if not selector:
                raise RuntimeError(f"action '{act}' requires ref or selector")
            sel_js = json.dumps(selector)
            if act == "click":
                res = ws.eval_js(f"""(() => {{
                  const el = document.querySelector({sel_js});
                  if (!el) return {{ found: false }};
                  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
                  el.click();
                  return {{ found: true, tag: el.tagName.toLowerCase(), text: (el.innerText || '').trim().slice(0, 80) }};
                }})()""")
                if not res.get("found"):
                    raise RuntimeError(f"Element not found for {selector}")
                time.sleep(min(int(args.get("waitMs") or 400), 5000) / 1000.0)
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"clicked {res.get('tag')} {res.get('text', '')}".strip(), **info}, ensure_ascii=False))
                return
            if act == "type":
                text_js = json.dumps(str(args.get("text") or ""))
                clear_js = "true" if args.get("clear", True) else "false"
                res = ws.eval_js(f"""(() => {{
                  const el = document.querySelector({sel_js});
                  if (!el) return {{ found: false }};
                  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
                  el.focus();
                  if (el.isContentEditable) {{
                    if ({clear_js}) el.innerText = '';
                    el.innerText += {text_js};
                  }} else {{
                    if ({clear_js}) el.value = '';
                    el.value += {text_js};
                  }}
                  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                  return {{ found: true, tag: el.tagName.toLowerCase() }};
                }})()""")
                if not res.get("found"):
                    raise RuntimeError(f"Element not found for {selector}")
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"typed into {res.get('tag')}", **info}, ensure_ascii=False))
                return
            if act == "select":
                val_js = json.dumps(str(args.get("value") if args.get("value") is not None else args.get("text") or ""))
                res = ws.eval_js(f"""(() => {{
                  const el = document.querySelector({sel_js});
                  if (!el) return {{ found: false }};
                  el.value = {val_js};
                  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                  return {{ found: true, value: el.value }};
                }})()""")
                if not res.get("found"):
                    raise RuntimeError(f"Element not found for {selector}")
                info = ws.eval_js("({url: location.href, title: document.title || ''})")
                print(json.dumps({"ok": True, "action": act, "detail": f"selected {res.get('value')}", **info}, ensure_ascii=False))
                return
            raise RuntimeError(f"Unsupported browser action: {act}")

        if op == "eval":
            expr = str(args.get("expression") or "").strip()
            if not expr:
                raise RuntimeError("expression is required")
            val = ws.eval_js(expr, timeout=15.0)
            out_json = json.dumps({"ok": True, "value": val}, ensure_ascii=False)
            if len(out_json) > 16384:
                print(json.dumps({"ok": True, "value": json.dumps(val, ensure_ascii=False)[:15000], "truncated": True}, ensure_ascii=False))
            else:
                print(out_json)
            return

        raise RuntimeError(f"Unknown browser op: {op}")
    finally:
        ws.close()

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        sys.exit(1)
`;

export async function runBoxBrowserAction(
  boxClient: BoxClientLike,
  op: BoxBrowserAction,
  args: Record<string, unknown>,
): Promise<{ output: unknown; isError?: boolean }> {
  const sanitizedArgs: Record<string, unknown> = { ...args };
  if (op === 'navigate') {
    const navAction = String(args.action ?? 'goto').toLowerCase();
    if (navAction === 'goto') {
      sanitizedArgs.url = validateBrowserUrl(String(args.url ?? ''));
    }
  }
  const encodedPayload = Buffer.from(JSON.stringify({ op, args: sanitizedArgs }), 'utf8').toString('base64');
  const encodedScript = Buffer.from(PYTHON_CDP_DRIVER, 'utf8').toString('base64');
  const cmd = `python3 -c "import base64,sys; exec(base64.b64decode('${encodedScript}').decode('utf-8'))" "${encodedPayload}"`;

  const res = await boxClient.exec({ cmd, timeoutMs: 30_000, maxOutputBytes: 128 * 1024 });
  const rawOut = (res.stdout || '').trim();
  const lastLine = rawOut.split('\n').filter(Boolean).pop() ?? '';
  if (lastLine) {
    try {
      const parsed = JSON.parse(lastLine) as Record<string, unknown>;
      return { output: parsed, isError: parsed.ok === false || res.exitCode !== 0 };
    } catch {
      // fall through
    }
  }
  return {
    output: {
      ok: false,
      error: (res.stderr || res.stdout || `box browser exited with code ${res.exitCode}`).slice(0, 800),
    },
    isError: true,
  };
}
