import { randomBytes } from 'node:crypto';
import * as esbuild from 'esbuild';

/**
 * Cleanroom `.canvas.tsx` compiler & two-layer sandboxed canvas shell renderer.
 *
 * Uses `esbuild` to transpile interactive React/TSX canvas apps with an embedded
 * virtual `rokbot/canvas` runtime SDK (theme, resize, postMessage bridge, card helpers)
 * into a self-contained script inside a CSP-nonced `sandbox allow-scripts` iframe.
 */

const VIRTUAL_ROKBOT_CANVAS_SDK = `
const state = {
  theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  canvasId: document.documentElement.dataset.canvasId || '',
};

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function onThemeChange(cb) {
  const handler = (ev) => {
    if (ev && ev.data && ev.data.type === 'rokbot:canvas:theme') {
      const next = ev.data.theme === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.theme = next;
      state.theme = next;
      cb(next);
    }
  };
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}

export function emitEvent(name, payload = {}) {
  try {
    window.parent.postMessage({ type: 'rokbot:canvas:event', canvasId: state.canvasId, name, payload }, '*');
  } catch {}
}

export function setTitle(title) {
  document.title = String(title || 'Canvas');
  emitEvent('title', { title: document.title });
}

export function h(tag, props, ...children) {
  if (typeof tag === 'function') return tag({ ...(props || {}), children });
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === 'style' && v && typeof v === 'object') {
        Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'className') {
        el.className = String(v);
      } else if (v !== false && v !== null && v !== undefined) {
        el.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  const flat = children.flat(Infinity);
  for (const c of flat) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const Fragment = ({ children }) => {
  const frag = document.createDocumentFragment();
  for (const c of (children || []).flat(Infinity)) {
    if (c !== null && c !== undefined && c !== false) {
      frag.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  return frag;
};

export function mount(rootSelectorOrEl, nodeOrFn) {
  const root = typeof rootSelectorOrEl === 'string'
    ? document.querySelector(rootSelectorOrEl)
    : rootSelectorOrEl;
  if (!root) return;
  const render = () => {
    root.innerHTML = '';
    const vnode = typeof nodeOrFn === 'function' ? nodeOrFn() : nodeOrFn;
    if (vnode instanceof Node) root.appendChild(vnode);
    else if (vnode != null) root.textContent = String(vnode);
  };
  render();
  onThemeChange(() => render());
}

export default { getTheme, onThemeChange, emitEvent, setTitle, h, Fragment, mount };
`;

const VIRTUAL_REACT_RUNTIME = `
export { h, Fragment, mount } from 'rokbot/canvas';
export function useState(init) {
  let v = typeof init === 'function' ? init() : init;
  return [v, (next) => { v = typeof next === 'function' ? next(v) : next; }];
}
export function useEffect() {}
export function useMemo(fn) { return fn(); }
export function useRef(init) { return { current: init }; }
`;

export async function compileCanvasTsx(source: string, title = 'Interactive Canvas'): Promise<{
  html: string;
  js: string;
  warnings: string[];
}> {
  const result = await esbuild.build({
    stdin: {
      contents: source,
      loader: 'tsx',
      resolveDir: process.cwd(),
      sourcefile: 'App.canvas.tsx',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    plugins: [
      {
        name: 'rokbot-canvas-virtual',
        setup(build) {
          build.onResolve({ filter: /^(rokbot\/canvas|react|react-dom)$/ }, (args) => ({
            path: args.path,
            namespace: 'rokbot-canvas-sdk',
          }));
          build.onLoad({ filter: /.*/, namespace: 'rokbot-canvas-sdk' }, (args) => {
            if (args.path === 'rokbot/canvas') {
              return { contents: VIRTUAL_ROKBOT_CANVAS_SDK, loader: 'js' };
            }
            return { contents: VIRTUAL_REACT_RUNTIME, loader: 'js' };
          });
        },
      },
    ],
  });

  const js = result.outputFiles?.[0]?.text ?? '';
  const safeTitle = escapeHtml(title);
  const injectedJs = `import { h, Fragment } from 'rokbot/canvas';\n`;
  void injectedJs;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  html,body{margin:0;padding:0;min-height:100%;font-family:system-ui,-apple-system,sans-serif;}
  html[data-theme="dark"],html[data-theme="dark"] body{background:#141414;color:#F5F5F7;}
  html[data-theme="light"],html[data-theme="light"] body{background:#FCFCFC;color:#141414;}
</style>
</head>
<body>
<div id="root"></div>
<script>${js.replace(/<\/script>/gi, '<\\/script>')}</script>
</body>
</html>`;

  return {
    html,
    js,
    warnings: result.warnings.map((w) => w.text),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[<>&"]/g, (ch) =>
    ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : '&quot;',
  );
}

/** Inner sandboxed frame HTML + CSP header (`sandbox allow-scripts`, per-render nonce). */
export function renderSandboxedCanvasFrame(
  rawHtml: string,
  title: string,
  theme: 'light' | 'dark',
  canvasId = '',
): { html: string; csp: string } {
  const nonce = randomBytes(16).toString('base64');
  const withNonce = rawHtml.replace(/<script\b(?![^>]*\bnonce=)([^>]*)>/gi, `<script nonce="${nonce}"$1>`);
  const safeTitle = escapeHtml(title);
  const safeId = escapeHtml(canvasId);
  const bg = theme === 'dark' ? '#141414' : '#FCFCFC';
  const fg = theme === 'dark' ? '#F5F5F7' : '#141414';
  const hasDocShell = /<!doctype|<html\b/i.test(withNonce);
  const html = hasDocShell
    ? withNonce.replace(/<html\b([^>]*)>/i, `<html$1 data-theme="${theme}" data-canvas-id="${safeId}">`)
    : `<!doctype html>
<html lang="en" data-theme="${theme}" data-canvas-id="${safeId}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>html,body{margin:0;padding:0;background:${bg};color:${fg};font-family:system-ui,-apple-system,sans-serif;}</style>
</head>
<body>${withNonce}</body>
</html>`;
  const csp =
    `sandbox allow-scripts; default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; ` +
    `img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; ` +
    `base-uri 'none'; frame-ancestors 'self'`;
  return { html, csp };
}

/** Two-layer outer shell HTML that hosts `<iframe sandbox="allow-scripts" src=".../frame">`. */
export function renderCanvasShellHtml(params: {
  title: string;
  frameSrc: string;
  theme: 'light' | 'dark';
  version?: number;
}): string {
  const safeTitle = escapeHtml(params.title || 'Canvas');
  const safeSrc = escapeHtml(params.frameSrc);
  const bg = params.theme === 'dark' ? '#0e0f12' : '#f7f8fa';
  const border = params.theme === 'dark' ? '#262932' : '#e5e7eb';
  const fg = params.theme === 'dark' ? '#f3f4f6' : '#111827';
  const verBadge = params.version ? `v${params.version}` : '';
  return `<!doctype html>
<html lang="en" data-theme="${params.theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  html,body{margin:0;padding:0;height:100%;display:flex;flex-direction:column;background:${bg};color:${fg};font-family:system-ui,-apple-system,sans-serif}
  header{display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-bottom:1px solid ${border};font-size:13px;font-weight:600}
  iframe{flex:1;width:100%;border:0;display:block}
</style>
</head>
<body>
<header><span>${safeTitle}</span><span>${escapeHtml(verBadge)}</span></header>
<iframe sandbox="allow-scripts" src="${safeSrc}" title="${safeTitle}"></iframe>
</body>
</html>`;
}
