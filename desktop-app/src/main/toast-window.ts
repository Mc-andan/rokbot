import { app, BrowserWindow, ipcMain, nativeTheme, screen } from 'electron';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import { getDesktopBcp47, isDesktopRtl, normalizeDesktopLang, tMain, type DesktopLang } from './i18n.js';
import path from 'node:path';

export interface ToastNotificationPayload {
  id?: string;
  title: string;
  body: string;
  agentId?: string;
  avatarDataUrl?: string | null;
  appIconPath?: string;
  onClick?: () => void;
}

interface InternalToastItem {
  id: string;
  title: string;
  body: string;
  agentId?: string;
  avatarDataUrl?: string | null;
  timestamp: number;
  onClick?: () => void;
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAtMs: number;
  paused: boolean;
}

const MAX_TOASTS = 3;
const AUTO_DISMISS_MS = 5500;
const TOAST_WIN_WIDTH = 368;
const TOAST_WIN_HEIGHT = 360;
const MARGIN_RIGHT = 16;
const MARGIN_BOTTOM = 16;

function buildToastHtml(appIconDataUrl: string): string {
  const safeIcon = JSON.stringify(appIconDataUrl);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  :root {
    color-scheme: light dark;
    --card-bg: rgba(255, 255, 255, 0.94);
    --card-border: rgba(17, 18, 22, 0.09);
    --card-shadow: 0 14px 36px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.06);
    --fg: #141416;
    --fg-body: #3c3c43;
    --muted: #8e8e93;
    --close-bg: rgba(0, 0, 0, 0.06);
    --close-hover: rgba(0, 0, 0, 0.12);
    --bar-track: rgba(17, 18, 22, 0.06);
    --bar-fill: #1084fe;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --card-bg: rgba(28, 28, 32, 0.94);
      --card-border: rgba(255, 255, 255, 0.12);
      --card-shadow: 0 18px 42px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.25);
      --fg: #f5f5f7;
      --fg-body: #d1d1d6;
      --muted: #8e8e93;
      --close-bg: rgba(255, 255, 255, 0.09);
      --close-hover: rgba(255, 255, 255, 0.18);
      --bar-track: rgba(255, 255, 255, 0.08);
      --bar-fill: #4b9eff;
    }
  }
  html.dark {
    --card-bg: rgba(28, 28, 32, 0.94);
    --card-border: rgba(255, 255, 255, 0.12);
    --card-shadow: 0 18px 42px rgba(0, 0, 0, 0.48), 0 2px 10px rgba(0, 0, 0, 0.25);
    --fg: #f5f5f7;
    --fg-body: #d1d1d6;
    --muted: #8e8e93;
    --close-bg: rgba(255, 255, 255, 0.09);
    --close-hover: rgba(255, 255, 255, 0.18);
    --bar-track: rgba(255, 255, 255, 0.08);
    --bar-fill: #4b9eff;
  }
  html.light {
    --card-bg: rgba(255, 255, 255, 0.94);
    --card-border: rgba(17, 18, 22, 0.09);
    --card-shadow: 0 14px 36px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.06);
    --fg: #141416;
    --fg-body: #3c3c43;
    --muted: #8e8e93;
    --close-bg: rgba(0, 0, 0, 0.06);
    --close-hover: rgba(0, 0, 0, 0.12);
    --bar-track: rgba(17, 18, 22, 0.06);
    --bar-fill: #1084fe;
  }
  * { box-sizing: border-box; user-select: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #stack {
    position: fixed;
    inset: 0;
    padding: 12px 12px 6px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 10px;
    pointer-events: none;
  }
  .card {
    pointer-events: auto;
    position: relative;
    overflow: hidden;
    background: var(--card-bg);
    backdrop-filter: blur(12px) saturate(1.25);
    -webkit-backdrop-filter: blur(12px) saturate(1.25);
    border: 1px solid var(--card-border);
    border-radius: 18px;
    box-shadow: var(--card-shadow);
    padding: 12px 12px 14px 12px;
    display: flex;
    align-items: flex-start;
    gap: 11px;
    cursor: pointer;
    transform: translateY(14px) scale(0.97);
    opacity: 0;
    animation: toast-in 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    transition: transform 160ms ease, opacity 180ms ease;
  }
  .card:hover {
    transform: translateY(-1px) scale(1);
  }
  .card.leaving {
    opacity: 0;
    transform: translateX(28px) scale(0.96);
  }
  @keyframes toast-in {
    to { transform: translateY(0) scale(1); opacity: 1; }
  }
  .avatar-wrap {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(128, 128, 134, 0.08);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  }
  .avatar-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .content {
    flex: 1;
    min-width: 0;
    padding-right: 18px;
  }
  .meta-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    margin-bottom: 2px;
  }
  .title {
    font-size: 13.5px;
    font-weight: 650;
    color: var(--fg);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand-tag {
    font-size: 10.5px;
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
    flex-shrink: 0;
  }
  .body {
    font-size: 12.5px;
    line-height: 1.42;
    color: var(--fg-body);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }
  .close-btn {
    position: absolute;
    top: 9px;
    right: 9px;
    width: 20px;
    height: 20px;
    border-radius: 999px;
    border: none;
    background: var(--close-bg);
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    line-height: 1;
    cursor: pointer;
    opacity: 0;
    transition: opacity 150ms ease, background 150ms ease, color 150ms ease;
    padding: 0;
  }
  .card:hover .close-btn { opacity: 1; }
  .close-btn:hover { background: var(--close-hover); color: var(--fg); }
  .progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--bar-track);
  }
  .progress-fill {
    height: 100%;
    width: 100%;
    background: var(--bar-fill);
    opacity: 0.72;
    transform-origin: left center;
    animation: toast-shrink ${AUTO_DISMISS_MS}ms linear forwards;
  }
  .card:hover .progress-fill {
    animation-play-state: paused;
  }
  @keyframes toast-shrink {
    from { transform: scaleX(1); }
    to { transform: scaleX(0); }
  }
</style>
</head>
<body>
<div id="stack"></div>
<script>
  const APP_ICON = ${safeIcon};
  const stack = document.getElementById('stack');
  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  window.__setTheme = (isDark) => {
    document.documentElement.classList.toggle('dark', Boolean(isDark));
    document.documentElement.classList.toggle('light', !isDark);
  };
  let __lang = 'zh-CN';
  let __brandTag = 'RokBot · 刚刚';
  let __dismissLabel = '关闭';
  window.__setLocaleMeta = (meta) => {
    if (!meta || typeof meta !== 'object') return;
    __lang = meta.lang || __lang;
    __brandTag = meta.brandTag || __brandTag;
    __dismissLabel = meta.dismissLabel || __dismissLabel;
    document.documentElement.lang = meta.bcp47 || 'en-US';
    document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
    for (const card of Array.from(stack.children)) {
      const tag = card.querySelector('.brand-tag');
      if (tag) tag.textContent = __brandTag;
      const btn = card.querySelector('.close-btn');
      if (btn) btn.setAttribute('aria-label', __dismissLabel);
    }
  };
  window.__setLanguage = (lang) => {
    window.__setLocaleMeta({
      lang,
      bcp47: lang === 'en' ? 'en-US' : 'zh-CN',
      rtl: lang === 'ar' || lang === 'he' || lang === 'ur',
      brandTag: lang === 'en' ? 'RokBot · Just now' : 'RokBot · 刚刚',
      dismissLabel: lang === 'en' ? 'Dismiss' : '关闭',
    });
  };
  window.__renderToasts = (items) => {
    const existing = new Map();
    for (const el of Array.from(stack.children)) {
      existing.set(el.dataset.id, el);
    }
    const nextIds = new Set(items.map((i) => i.id));
    for (const [id, el] of existing) {
      if (!nextIds.has(id)) el.remove();
    }
    for (const item of items) {
      if (existing.has(item.id)) continue;
      const card = document.createElement('div');
      card.className = 'card';
      card.dataset.id = item.id;
      const src = item.avatarDataUrl || APP_ICON;
      const iconHtml = src
        ? '<img src="' + esc(src) + '" alt="" />'
        : '<span style="font-weight:700;font-size:16px;color:var(--fg)">R</span>';
      card.innerHTML =
        '<div class="avatar-wrap">' + iconHtml + '</div>' +
        '<div class="content">' +
          '<div class="meta-row">' +
            '<span class="title">' + esc(item.title) + '</span>' +
            '<span class="brand-tag">' + esc(__brandTag) + '</span>' +
          '</div>' +
          '<div class="body">' + esc(item.body) + '</div>' +
        '</div>' +
        '<button type="button" class="close-btn" aria-label="' + esc(__dismissLabel) + '">×</button>' +
        '<div class="progress"><div class="progress-fill"></div></div>';
      let acted = false;
      const fireClick = (e) => {
        if (e.target && e.target.closest('.close-btn')) return;
        if (e.type === 'mousedown' && e.button !== 0) return;
        if (acted) return;
        acted = true;
        if (window.rokbotToast && typeof window.rokbotToast.action === 'function') {
          window.rokbotToast.action('click', item.id);
        } else {
          console.log('ROKBOT_TOAST_ACTION:click:' + item.id);
        }
      };
      card.addEventListener('mousedown', fireClick);
      card.addEventListener('click', fireClick);
      let closed = false;
      const fireClose = (e) => {
        e.stopPropagation();
        if (e.type === 'mousedown' && e.button !== 0) return;
        if (closed) return;
        closed = true;
        if (window.rokbotToast && typeof window.rokbotToast.action === 'function') {
          window.rokbotToast.action('close', item.id);
        } else {
          console.log('ROKBOT_TOAST_ACTION:close:' + item.id);
        }
      };
      card.querySelector('.close-btn').addEventListener('mousedown', fireClose);
      card.querySelector('.close-btn').addEventListener('click', fireClose);
      card.addEventListener('mouseenter', () => {
        if (window.rokbotToast && typeof window.rokbotToast.action === 'function') {
          window.rokbotToast.action('pause', item.id);
        } else {
          console.log('ROKBOT_TOAST_ACTION:pause:' + item.id);
        }
      });
      card.addEventListener('mouseleave', () => {
        if (window.rokbotToast && typeof window.rokbotToast.action === 'function') {
          window.rokbotToast.action('resume', item.id);
        } else {
          console.log('ROKBOT_TOAST_ACTION:resume:' + item.id);
        }
      });
      stack.appendChild(card);
    }
  };
</script>
</body>
</html>`;
}

export class ToastWindowManager {
  private win: BrowserWindow | null = null;
  private ready = false;
  private items: InternalToastItem[] = [];
  private seq = 0;
  private appIconDataUrl = '';
  private appIconPath: string;
  private language: DesktopLang = 'zh-CN';
  private destroyed = false;
  private readonly onIpcAction = (
    event: Electron.IpcMainEvent,
    payload: { type?: string; id?: string } | undefined,
  ) => {
    if (!this.win || this.win.isDestroyed() || event.sender !== this.win.webContents) return;
    if (!payload || typeof payload.type !== 'string' || typeof payload.id !== 'string') return;
    this.handleAction(payload.type, payload.id);
  };

  constructor(options: { appIconPath: string }) {
    this.appIconPath = options.appIconPath;
    this.loadIconDataUrl();
    ipcMain.removeHandler('rokbot:toast-noop');
    ipcMain.on('rokbot:toast-action', this.onIpcAction);
  }

  private handleAction(action: string, id: string): void {
    const target = this.items.find((i) => i.id === id);
    if (!target) return;
    if (action === 'click') {
      this.dismiss(id);
      target.onClick?.();
    } else if (action === 'close') {
      this.dismiss(id);
    } else if (action === 'pause') {
      this.pause(id);
    } else if (action === 'resume') {
      this.resume(id);
    }
  }

  private loadIconDataUrl(): void {
    if (!this.appIconPath) return;
    const iconPath = this.appIconPath;
    void fs
      .readFile(iconPath)
      .then((buf) => {
        this.appIconDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      })
      .catch(() => {
        this.appIconDataUrl = '';
      });
  }

  private buildLocaleMeta() {
    return {
      lang: this.language,
      bcp47: getDesktopBcp47(this.language),
      rtl: isDesktopRtl(this.language),
      brandTag: tMain('RokBot · 刚刚', 'RokBot · Just now', this.language),
      dismissLabel: tMain('关闭', 'Dismiss', this.language),
    };
  }

  setLanguage(lang: string): void {
    this.language = normalizeDesktopLang(lang);
    if (this.ready && this.win && !this.win.isDestroyed()) {
      void this.win.webContents
        .executeJavaScript(`window.__setLocaleMeta(${JSON.stringify(this.buildLocaleMeta())});`)
        .catch(() => undefined);
    }
  }

  private positionWindow(): void {
    if (!this.win || this.win.isDestroyed()) return;
    const workArea = screen.getPrimaryDisplay().workArea;
    const dynamicH = Math.min(TOAST_WIN_HEIGHT, Math.max(96, this.items.length * 102 + 16));
    const x = Math.round(workArea.x + workArea.width - TOAST_WIN_WIDTH - MARGIN_RIGHT);
    const y = Math.round(workArea.y + workArea.height - dynamicH - MARGIN_BOTTOM);
    this.win.setBounds({ x, y, width: TOAST_WIN_WIDTH, height: dynamicH });
  }

  private ensureWindow(): BrowserWindow | null {
    if (this.destroyed) return null;
    if (this.win && !this.win.isDestroyed()) return this.win;

    const preloadCandidate = path.join(__dirname, '..', 'preload', 'toast-preload.cjs');
    const hasPreload = fsSync.existsSync(preloadCandidate);

    const win = new BrowserWindow({
      width: TOAST_WIN_WIDTH,
      height: TOAST_WIN_HEIGHT,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      hasShadow: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        ...(hasPreload ? { preload: preloadCandidate } : {}),
      },
    });
    win.setAlwaysOnTop(true, 'floating');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    // Compatibility fallback for both legacy (event, level, message) and Electron 35+/45+ object signature.
    win.webContents.on('console-message', (event, _level, message) => {
      const rawMsg =
        typeof message === 'string'
          ? message
          : typeof (event as unknown as { message?: unknown })?.message === 'string'
            ? (event as unknown as { message: string }).message
            : '';
      if (!rawMsg.startsWith('ROKBOT_TOAST_ACTION:')) return;
      const parts = rawMsg.slice('ROKBOT_TOAST_ACTION:'.length).split(':');
      const action = parts[0] ?? '';
      const id = parts.slice(1).join(':');
      this.handleAction(action, id);
    });

    win.webContents.once('did-finish-load', () => {
      this.ready = true;
      this.syncRenderer();
    });

    win.once('closed', () => {
      if (this.win === win) {
        this.win = null;
        this.ready = false;
      }
    });

    this.win = win;
    this.positionWindow();
    const html = buildToastHtml(this.appIconDataUrl);
    const userDataDir = typeof app?.getPath === 'function' ? app.getPath('userData') : '';
    if (userDataDir) {
      const htmlFilePath = path.join(userDataDir, 'toast-overlay.html');
      void fs
        .mkdir(userDataDir, { recursive: true })
        .then(() => fs.writeFile(htmlFilePath, html, 'utf8'))
        .then(() => {
          if (!win.isDestroyed()) {
            void win.loadFile(htmlFilePath);
          }
        })
        .catch(() => {
          if (!win.isDestroyed()) {
            void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
          }
        });
    } else {
      void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    }
    return win;
  }

  private scheduleTimer(item: InternalToastItem): void {
    if (item.timer) clearTimeout(item.timer);
    item.startedAtMs = Date.now();
    item.paused = false;
    item.timer = setTimeout(() => {
      this.dismiss(item.id);
    }, Math.max(400, item.remainingMs));
  }

  private pause(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.paused) return;
    item.paused = true;
    if (item.timer) {
      clearTimeout(item.timer);
      item.timer = null;
    }
    const elapsed = Math.max(0, Date.now() - item.startedAtMs);
    item.remainingMs = Math.max(600, item.remainingMs - elapsed);
  }

  private resume(id: string): void {
    const item = this.items.find((i) => i.id === id);
    if (!item || !item.paused) return;
    this.scheduleTimer(item);
  }

  private syncRenderer(): void {
    if (!this.win || this.win.isDestroyed()) return;
    if (this.items.length === 0) {
      this.win.hide();
      return;
    }
    this.positionWindow();
    if (!this.ready) return;
    const isDark = nativeTheme.shouldUseDarkColors;
    const publicItems = this.items.map((it) => ({
      id: it.id,
      title: it.title,
      body: it.body,
      avatarDataUrl: it.avatarDataUrl ?? null,
    }));
    void this.win.webContents
      .executeJavaScript(
        `window.__setTheme(${JSON.stringify(isDark)});window.__setLocaleMeta(${JSON.stringify(this.buildLocaleMeta())});window.__renderToasts(${JSON.stringify(publicItems)});`,
      )
      .catch(() => undefined);
    if (!this.win.isVisible()) {
      this.win.showInactive();
    }
  }

  show(payload: ToastNotificationPayload): string {
    if (payload.appIconPath && payload.appIconPath !== this.appIconPath) {
      this.appIconPath = payload.appIconPath;
      this.loadIconDataUrl();
    }
    const id = payload.id || `toast-${Date.now()}-${++this.seq}`;
    const item: InternalToastItem = {
      id,
      title: payload.title || 'RokBot',
      body: payload.body || '',
      agentId: payload.agentId,
      avatarDataUrl: payload.avatarDataUrl ?? null,
      timestamp: Date.now(),
      onClick: payload.onClick,
      timer: null,
      remainingMs: AUTO_DISMISS_MS,
      startedAtMs: Date.now(),
      paused: false,
    };

    // Deduplicate same id if present
    this.dismiss(id, false);
    this.items.push(item);
    while (this.items.length > MAX_TOASTS) {
      const removed = this.items.shift();
      if (removed?.timer) clearTimeout(removed.timer);
    }
    this.scheduleTimer(item);
    this.ensureWindow();
    this.syncRenderer();
    return id;
  }

  dismiss(id: string, sync = true): void {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const [removed] = this.items.splice(idx, 1);
    if (removed?.timer) clearTimeout(removed.timer);
    if (sync) this.syncRenderer();
  }

  dismissByAgent(agentId: string): void {
    if (!agentId) return;
    const before = this.items.length;
    this.items = this.items.filter((it) => {
      if (it.agentId === agentId) {
        if (it.timer) clearTimeout(it.timer);
        return false;
      }
      return true;
    });
    if (this.items.length !== before) this.syncRenderer();
  }

  dismissByTitle(title: string): void {
    const norm = title.trim().toLowerCase();
    if (!norm) return;
    const before = this.items.length;
    this.items = this.items.filter((it) => {
      const t = it.title.trim().toLowerCase();
      if (t === norm || t.startsWith(`${norm} `) || t.startsWith(`${norm}·`) || t.startsWith(`${norm}:`) || t.startsWith(`${norm}-`)) {
        if (it.timer) clearTimeout(it.timer);
        return false;
      }
      return true;
    });
    if (this.items.length !== before) this.syncRenderer();
  }

  destroy(): void {
    this.destroyed = true;
    ipcMain.removeListener('rokbot:toast-action', this.onIpcAction);
    for (const item of this.items) {
      if (item.timer) clearTimeout(item.timer);
    }
    this.items = [];
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
    this.ready = false;
  }
}

export function getToastWindowMetadata(): {
  width: number;
  height: number;
  maxToasts: number;
  autoDismissMs: number;
  relativePath: string;
} {
  return {
    width: TOAST_WIN_WIDTH,
    height: TOAST_WIN_HEIGHT,
    maxToasts: MAX_TOASTS,
    autoDismissMs: AUTO_DISMISS_MS,
    relativePath: path.join('src', 'main', 'toast-window.ts'),
  };
}
