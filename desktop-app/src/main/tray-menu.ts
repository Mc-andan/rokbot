import { app, BrowserWindow, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import type { DesktopMenuCommand } from '../shared/desktop-bridge.js';

export type TrayStatus = 'connected' | 'updating' | 'attention';

export interface TrayAttentionBot {
  id: string;
  name: string;
  label: string;
}

export type TrayLanguage = 'zh' | 'en';

export interface TrayStateSnapshot {
  status: TrayStatus;
  detail?: string;
  updateAvailable?: boolean;
  updateReadyToInstall?: boolean;
  badgeCount?: number;
  attentionBots?: TrayAttentionBot[];
  language?: TrayLanguage;
}

export interface TrackedTrayAgent {
  id: string;
  name: string;
  hasUnread?: boolean;
  unreadCount?: number;
  pendingApproval?: boolean;
  pendingAction?: unknown;
  awaitingUserResponse?: boolean;
  isHiddenFromSidebar?: boolean;
  updatedAt?: string | number;
  updatedAtMs?: number;
}

export function toTrackedTrayAgent(raw: unknown): TrackedTrayAgent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id) return null;
  const updatedAtMs =
    typeof obj.updatedAtMs === 'number'
      ? obj.updatedAtMs
      : typeof obj.updatedAt === 'number' || typeof obj.updatedAt === 'string'
        ? obj.updatedAt
        : undefined;
  return {
    id: obj.id,
    name: typeof obj.name === 'string' && obj.name ? obj.name : obj.id,
    hasUnread: Boolean(obj.hasUnread),
    unreadCount: typeof obj.unreadCount === 'number' ? obj.unreadCount : 0,
    pendingApproval: Boolean(obj.pendingAction || obj.awaitingUserResponse || obj.pendingApproval),
    isHiddenFromSidebar: Boolean(obj.isHiddenFromSidebar),
    updatedAt: updatedAtMs,
  };
}

export function deriveTrayAttentionBots(
  agents: Iterable<TrackedTrayAgent>,
  max = 3,
  language: TrayLanguage = 'en',
): TrayAttentionBot[] {
  const isZh = language === 'zh';
  const candidates: Array<{
    bot: TrayAttentionBot;
    pending: number;
    unread: number;
    updatedMs: number;
  }> = [];
  for (const a of agents) {
    if (!a || !a.id || a.isHiddenFromSidebar) continue;
    const pending = a.pendingApproval || a.pendingAction || a.awaitingUserResponse ? 1 : 0;
    const unread = typeof a.unreadCount === 'number' && a.unreadCount > 0 ? Math.floor(a.unreadCount) : a.hasUnread ? 1 : 0;
    if (!pending && unread <= 0) continue;
    const rawUpdated = a.updatedAtMs !== undefined ? a.updatedAtMs : a.updatedAt;
    const updatedMs =
      typeof rawUpdated === 'number'
        ? rawUpdated
        : typeof rawUpdated === 'string'
          ? Date.parse(rawUpdated) || 0
          : 0;
    const label = pending
      ? isZh
        ? '待审批'
        : 'Approval'
      : unread > 1
        ? isZh
          ? `${unread} 条未读`
          : `${unread} unread`
        : isZh
          ? '未读'
          : 'Unread';
    candidates.push({
      bot: { id: a.id, name: a.name || a.id, label },
      pending,
      unread,
      updatedMs,
    });
  }
  candidates.sort((x, y) => {
    if (y.pending !== x.pending) return y.pending - x.pending;
    if (y.unread !== x.unread) return y.unread - x.unread;
    return y.updatedMs - x.updatedMs;
  });
  return candidates.slice(0, Math.max(0, max)).map((c) => c.bot);
}

export class TrayBadgeCoordinator {
  private rendererCount: number | null = null;
  private sseAgentCount = 0;
  private sseActivityCount = 0;
  private sseNotifCount = 0;
  private lastSource: 'renderer' | 'sse' | null = null;

  private static normalize(n: number): number {
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }

  setFromRenderer(count: number): number {
    const safe = TrayBadgeCoordinator.normalize(count);
    this.rendererCount = safe;
    this.lastSource = 'renderer';
    this.sseAgentCount = Math.min(this.sseAgentCount, safe);
    this.sseActivityCount = Math.min(this.sseActivityCount, safe);
    this.sseNotifCount = Math.min(this.sseNotifCount, safe);
    return this.getEffectiveBadgeCount();
  }

  setFromSseAgents(attentionCount: number): number {
    this.sseAgentCount = TrayBadgeCoordinator.normalize(attentionCount);
    this.lastSource = 'sse';
    return this.getEffectiveBadgeCount();
  }

  setFromSseActivity(unreadCount: number): number {
    this.sseActivityCount = TrayBadgeCoordinator.normalize(unreadCount);
    this.lastSource = 'sse';
    return this.getEffectiveBadgeCount();
  }

  bumpFromSseNotification(): number {
    this.sseNotifCount += 1;
    this.lastSource = 'sse';
    return this.getEffectiveBadgeCount();
  }

  clearFromSseNotificationsRead(): number {
    this.sseNotifCount = 0;
    this.lastSource = 'sse';
    return this.getEffectiveBadgeCount();
  }

  reset(): number {
    this.rendererCount = null;
    this.sseAgentCount = 0;
    this.sseActivityCount = 0;
    this.sseNotifCount = 0;
    this.lastSource = null;
    return 0;
  }

  getEffectiveBadgeCount(): number {
    const sseTotal = Math.max(this.sseAgentCount, this.sseActivityCount, this.sseNotifCount);
    if (this.rendererCount === null) return sseTotal;
    if (this.lastSource === 'renderer') return this.rendererCount;
    return Math.max(this.rendererCount, sseTotal);
  }
}

export interface TrayAndMenuDeps {
  iconPath: string;
  attentionIconPath?: string;
  updatingIconPath?: string;
  onShowWindow: () => void;
  onToggleSpotlight?: () => void;
  onCheckForUpdates?: () => void;
  onMenuCommand: (cmd: DesktopMenuCommand) => void;
  onOpenAgent?: (agentId: string) => void;
  onOpenHostAdmin?: () => void;
  onCuaEmergencyStop?: () => void;
  onQuit: () => void;
}

export interface TrayController {
  readonly tray: Tray;
  getState(): TrayStateSnapshot;
  setStatus(status: TrayStatus, detail?: string): void;
  updateState(patch: Partial<TrayStateSnapshot>): void;
  destroy(): void;
}

export function formatTrayStatusLabel(state: TrayStateSnapshot): string {
  const isZh = state.language === 'zh';
  const base =
    state.status === 'updating'
      ? isZh
        ? '状态：正在更新…'
        : 'Status: Updating…'
      : state.status === 'attention'
        ? isZh
          ? '状态：有待处理事项'
          : 'Status: Attention Needed'
        : isZh
          ? '状态：已连接'
          : 'Status: Connected';
  return state.detail ? `${base} (${state.detail})` : base;
}

export function formatTrayTooltip(state: TrayStateSnapshot): string {
  const isZh = state.language === 'zh';
  const suffix =
    state.status === 'updating'
      ? isZh
        ? '正在更新…'
        : 'Updating…'
      : state.status === 'attention'
        ? isZh
          ? '有待处理事项'
          : 'Attention Needed'
        : isZh
          ? '已连接'
          : 'Connected';
  return state.detail ? `RokBot — ${suffix} (${state.detail})` : `RokBot — ${suffix}`;
}

export function buildTrayMenuTemplate(
  state: TrayStateSnapshot,
  deps: Pick<
    TrayAndMenuDeps,
    | 'onShowWindow'
    | 'onToggleSpotlight'
    | 'onCheckForUpdates'
    | 'onMenuCommand'
    | 'onOpenAgent'
    | 'onOpenHostAdmin'
    | 'onCuaEmergencyStop'
    | 'onQuit'
  >,
): MenuItemConstructorOptions[] {
  const isZh = state.language === 'zh';
  const updateLabel = state.updateReadyToInstall
    ? isZh
      ? '重启以安装更新'
      : 'Restart to Install Update'
    : state.updateAvailable
      ? isZh
        ? '下载可用更新…'
        : 'Download Available Update…'
      : isZh
        ? '检查更新…'
        : 'Check for Updates…';
  const attentionBots = (state.attentionBots ?? []).slice(0, 3);

  return [
    { label: formatTrayStatusLabel(state), enabled: false },
    { type: 'separator' },
    ...(attentionBots.length > 0
      ? [
          { label: isZh ? '待处理' : 'Needs Attention', enabled: false } as MenuItemConstructorOptions,
          ...attentionBots.map((bot) => ({
            label: bot.label ? `${bot.name} — ${bot.label}` : bot.name,
            click: () => {
              deps.onShowWindow();
              deps.onOpenAgent?.(bot.id);
            },
          })),
          { type: 'separator' as const },
        ]
      : []),
    { label: isZh ? '显示主窗口' : 'Show Main Window', click: () => deps.onShowWindow() },
    {
      label: isZh ? '快捷唤起 (Spotlight)' : 'Spotlight',
      accelerator: 'CmdOrCtrl+Shift+Space',
      click: () => deps.onToggleSpotlight?.(),
    },
    {
      label: isZh ? '新建对话' : 'New Chat',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('new-bot');
      },
    },
    {
      label: isZh ? '新建群聊' : 'New Group',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('new-group');
      },
    },
    { type: 'separator' },
    {
      label: updateLabel,
      click: () => deps.onCheckForUpdates?.(),
    },
    {
      label: isZh ? '设置…' : 'Settings…',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('settings');
      },
    },
    {
      label: isZh ? '打开 Host 管理后台' : 'Open Host Admin Console',
      click: () => {
        if (deps.onOpenHostAdmin) deps.onOpenHostAdmin();
        else deps.onMenuCommand('open-host-admin');
      },
    },
    { type: 'separator' },
    {
      label: isZh ? 'CUA 紧急停止' : 'CUA Emergency Stop',
      accelerator: 'CmdOrCtrl+Shift+.',
      click: () => {
        if (deps.onCuaEmergencyStop) deps.onCuaEmergencyStop();
        else deps.onMenuCommand('cua-emergency-stop');
      },
    },
    { type: 'separator' },
    { label: isZh ? '退出 RokBot' : 'Quit RokBot', click: () => deps.onQuit() },
  ];
}

function loadTrayImage(iconPath: string | undefined): Electron.NativeImage {
  if (!iconPath) return nativeImage.createEmpty();
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) {
    return nativeImage.createEmpty();
  }
  if (process.platform === 'darwin') {
    img = img.resize({ width: 18, height: 18 });
    if (iconPath.includes('Template')) {
      img.setTemplateImage(true);
    }
  }
  return img;
}

export function createTrayController(deps: TrayAndMenuDeps): TrayController {
  const baseImg = loadTrayImage(deps.iconPath);
  const attentionImg = deps.attentionIconPath ? loadTrayImage(deps.attentionIconPath) : baseImg;
  const updatingImg = deps.updatingIconPath ? loadTrayImage(deps.updatingIconPath) : baseImg;

  let state: TrayStateSnapshot = { status: 'connected' };

  const tray = new Tray(baseImg);

  const applyState = () => {
    tray.setToolTip(formatTrayTooltip(state));
    const nextImg =
      state.status === 'attention' && !attentionImg.isEmpty()
        ? attentionImg
        : state.status === 'updating' && !updatingImg.isEmpty()
          ? updatingImg
          : baseImg;
    if (!nextImg.isEmpty()) {
      tray.setImage(nextImg);
    }
    if (process.platform === 'darwin') {
      const badge = state.badgeCount && state.badgeCount > 0 ? String(state.badgeCount > 99 ? '99+' : state.badgeCount) : '';
      tray.setTitle(badge ? ` ${badge}` : '');
    }
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenuTemplate(state, deps)));
  };

  applyState();
  tray.on('click', () => deps.onShowWindow());
  tray.on('double-click', () => deps.onShowWindow());

  return {
    tray,
    getState: () => ({ ...state }),
    setStatus(status, detail) {
      state = { ...state, status, detail };
      applyState();
    },
    updateState(patch) {
      state = { ...state, ...patch };
      applyState();
    },
    destroy() {
      if (!tray.isDestroyed()) {
        tray.destroy();
      }
    },
  };
}

export interface DockMenuDeps {
  onShowWindow: () => void;
  onToggleSpotlight?: () => void;
  onMenuCommand: (cmd: DesktopMenuCommand) => void;
  onOpenAgent?: (agentId: string) => void;
  onOpenHostAdmin?: () => void;
  attentionBots?: TrayAttentionBot[];
  language?: 'zh' | 'en';
}

export function buildDockMenuTemplate(deps: DockMenuDeps): MenuItemConstructorOptions[] {
  const isZh = deps.language === 'zh';
  const attentionBots = (deps.attentionBots ?? []).slice(0, 3);
  return [
    ...(attentionBots.length > 0
      ? [
          { label: isZh ? '待关注' : 'Needs Attention', enabled: false } as MenuItemConstructorOptions,
          ...attentionBots.map((bot) => ({
            label: bot.label ? `${bot.name} — ${bot.label}` : bot.name,
            click: () => {
              deps.onShowWindow();
              deps.onOpenAgent?.(bot.id);
            },
          })),
          { type: 'separator' as const },
        ]
      : []),
    {
      label: isZh ? '新建 Bot' : 'New Bot',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('new-bot');
      },
    },
    {
      label: isZh ? '新建群聊' : 'New Group',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('new-group');
      },
    },
    {
      label: isZh ? '快捷搜索' : 'Spotlight',
      click: () => deps.onToggleSpotlight?.(),
    },
    { type: 'separator' },
    {
      label: isZh ? '设置…' : 'Settings…',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('settings');
      },
    },
    {
      label: isZh ? '打开 Host 管理台' : 'Open Host Admin Console',
      click: () => {
        if (deps.onOpenHostAdmin) deps.onOpenHostAdmin();
        else deps.onMenuCommand('open-host-admin');
      },
    },
  ];
}

export function installApplicationMenu(
  onMenuCommand: (cmd: DesktopMenuCommand) => void,
  onQuit: () => void,
  onCuaEmergencyStop?: () => void,
  onOpenHostAdmin?: () => void,
  onToggleSpotlight?: () => void,
  onCheckForUpdates?: () => void,
  language: 'zh' | 'en' = 'en',
): void {
  const isMac = process.platform === 'darwin';
  const isZh = language === 'zh';
  const send = (cmd: DesktopMenuCommand) => () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
    }
    onMenuCommand(cmd);
  };

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: isZh ? '关于 RokBot' : 'About RokBot' },
              {
                label: isZh ? '检查更新…' : 'Check for Updates…',
                click: () => onCheckForUpdates?.(),
              },
              { type: 'separator' as const },
              { label: isZh ? '设置…' : 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: isZh ? '打开 Host 管理台' : 'Open Host Admin Console',
                click: () => {
                  if (onOpenHostAdmin) onOpenHostAdmin();
                  else onMenuCommand('open-host-admin');
                },
              },
              { type: 'separator' as const },
              { role: 'hide' as const, label: isZh ? '隐藏 RokBot' : 'Hide RokBot' },
              { role: 'hideOthers' as const, label: isZh ? '隐藏其他' : 'Hide Others' },
              { role: 'unhide' as const, label: isZh ? '全部显示' : 'Show All' },
              { type: 'separator' as const },
              { label: isZh ? '退出 RokBot' : 'Quit RokBot', accelerator: 'CmdOrCtrl+Q', click: onQuit },
            ],
          },
        ]
      : []),
    {
      label: isZh ? '文件' : 'File',
      submenu: [
        { label: isZh ? '新建 Bot' : 'New Bot', accelerator: 'CmdOrCtrl+N', click: send('new-bot') },
        { label: isZh ? '新建群聊' : 'New Group', accelerator: 'CmdOrCtrl+Shift+N', click: send('new-group') },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              { label: isZh ? '检查更新…' : 'Check for Updates…', click: () => onCheckForUpdates?.() },
              { label: isZh ? '设置…' : 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: isZh ? '打开 Host 管理台' : 'Open Host Admin Console',
                click: () => {
                  if (onOpenHostAdmin) onOpenHostAdmin();
                  else onMenuCommand('open-host-admin');
                },
              },
              { label: isZh ? '退出' : 'Quit', accelerator: 'CmdOrCtrl+Q', click: onQuit },
            ]
          : []),
      ],
    },
    {
      label: isZh ? '编辑' : 'Edit',
      submenu: [
        { role: 'undo', label: isZh ? '撤销' : 'Undo' },
        { role: 'redo', label: isZh ? '重做' : 'Redo' },
        { type: 'separator' },
        { role: 'cut', label: isZh ? '剪切' : 'Cut' },
        { role: 'copy', label: isZh ? '拷贝' : 'Copy' },
        { role: 'paste', label: isZh ? '粘贴' : 'Paste' },
        { role: 'selectAll', label: isZh ? '全选' : 'Select All' },
      ],
    },
    {
      label: isZh ? '显示' : 'View',
      submenu: [
        { label: isZh ? '搜索' : 'Search', accelerator: 'CmdOrCtrl+K', click: send('search') },
        {
          label: isZh ? '快捷搜索' : 'Spotlight',
          accelerator: 'CmdOrCtrl+Shift+Space',
          click: () => onToggleSpotlight?.(),
        },
        { label: isZh ? '切换详情面板' : 'Toggle Detail Panel', accelerator: 'CmdOrCtrl+\\', click: send('toggle-right-panel') },
        { label: isZh ? '键盘快捷键' : 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: send('shortcuts') },
        { type: 'separator' },
        { role: 'resetZoom', label: isZh ? '实际大小' : 'Actual Size' },
        { role: 'zoomIn', label: isZh ? '放大' : 'Zoom In' },
        { role: 'zoomOut', label: isZh ? '缩小' : 'Zoom Out' },
        { type: 'separator' },
        { label: isZh ? '上一会话' : 'Previous Conversation', accelerator: 'CmdOrCtrl+[', click: send('prev-chat') },
        { label: isZh ? '下一会话' : 'Next Conversation', accelerator: 'CmdOrCtrl+]', click: send('next-chat') },
        { label: isZh ? '停止运行' : 'Stop Run', accelerator: 'CmdOrCtrl+.', click: send('stop-run') },
        {
          label: isZh ? 'CUA 紧急停止' : 'CUA Emergency Stop',
          accelerator: 'CmdOrCtrl+Shift+.',
          click: () => {
            if (onCuaEmergencyStop) onCuaEmergencyStop();
            else onMenuCommand('cua-emergency-stop');
          },
        },
        { type: 'separator' },
        { role: 'reload', label: isZh ? '重新加载' : 'Reload' },
        { role: 'toggleDevTools', label: isZh ? '切换开发者工具' : 'Toggle Developer Tools' },
        { role: 'togglefullscreen', label: isZh ? '进入/退出全屏' : 'Toggle Full Screen' },
      ],
    },
    {
      label: isZh ? '窗口' : 'Window',
      submenu: [
        { role: 'minimize', label: isZh ? '最小化' : 'Minimize' },
        { role: 'zoom', label: isZh ? '缩放' : 'Zoom' },
        { role: 'close', label: isZh ? '关闭' : 'Close' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

export function resolveIconAsset(assetsDir: string, filename: string): string {
  return path.join(assetsDir, 'logo', filename);
}
