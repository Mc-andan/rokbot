import { app, BrowserWindow, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import type { DesktopMenuCommand } from '../shared/desktop-bridge.js';

export type TrayStatus = 'connected' | 'updating' | 'attention';

export interface TrayStateSnapshot {
  status: TrayStatus;
  detail?: string;
  updateAvailable?: boolean;
  updateReadyToInstall?: boolean;
  badgeCount?: number;
}

export interface TrayAndMenuDeps {
  iconPath: string;
  attentionIconPath?: string;
  updatingIconPath?: string;
  onShowWindow: () => void;
  onToggleSpotlight?: () => void;
  onCheckForUpdates?: () => void;
  onMenuCommand: (cmd: DesktopMenuCommand) => void;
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
  const base =
    state.status === 'updating'
      ? 'Status: Updating…'
      : state.status === 'attention'
        ? 'Status: Attention Needed'
        : 'Status: Connected';
  return state.detail ? `${base} (${state.detail})` : base;
}

export function formatTrayTooltip(state: TrayStateSnapshot): string {
  const suffix =
    state.status === 'updating'
      ? 'Updating…'
      : state.status === 'attention'
        ? 'Attention Needed'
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
    | 'onOpenHostAdmin'
    | 'onCuaEmergencyStop'
    | 'onQuit'
  >,
): MenuItemConstructorOptions[] {
  const updateLabel = state.updateReadyToInstall
    ? 'Restart to Install Update'
    : state.updateAvailable
      ? 'Download Available Update…'
      : 'Check for Updates…';

  return [
    { label: formatTrayStatusLabel(state), enabled: false },
    { type: 'separator' },
    { label: 'Show Main Window', click: () => deps.onShowWindow() },
    {
      label: 'Spotlight',
      accelerator: 'CmdOrCtrl+Shift+Space',
      click: () => deps.onToggleSpotlight?.(),
    },
    {
      label: 'New Chat',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('new-bot');
      },
    },
    {
      label: 'New Group',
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
      label: 'Settings…',
      click: () => {
        deps.onShowWindow();
        deps.onMenuCommand('settings');
      },
    },
    {
      label: 'Open Host Admin Console',
      click: () => {
        if (deps.onOpenHostAdmin) deps.onOpenHostAdmin();
        else deps.onMenuCommand('open-host-admin');
      },
    },
    { type: 'separator' },
    {
      label: 'CUA Emergency Stop',
      accelerator: 'CmdOrCtrl+Shift+.',
      click: () => {
        if (deps.onCuaEmergencyStop) deps.onCuaEmergencyStop();
        else deps.onMenuCommand('cua-emergency-stop');
      },
    },
    { type: 'separator' },
    { label: 'Quit RokBot', click: () => deps.onQuit() },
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

export function installApplicationMenu(
  onMenuCommand: (cmd: DesktopMenuCommand) => void,
  onQuit: () => void,
  onCuaEmergencyStop?: () => void,
  onOpenHostAdmin?: () => void,
  onToggleSpotlight?: () => void,
  onCheckForUpdates?: () => void,
): void {
  const isMac = process.platform === 'darwin';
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
              { role: 'about' as const },
              {
                label: 'Check for Updates…',
                click: () => onCheckForUpdates?.(),
              },
              { type: 'separator' as const },
              { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: 'Open Host Admin Console',
                click: () => {
                  if (onOpenHostAdmin) onOpenHostAdmin();
                  else onMenuCommand('open-host-admin');
                },
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { label: 'Quit RokBot', accelerator: 'CmdOrCtrl+Q', click: onQuit },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Bot', accelerator: 'CmdOrCtrl+N', click: send('new-bot') },
        { label: 'New Group', accelerator: 'CmdOrCtrl+Shift+N', click: send('new-group') },
        ...(!isMac
          ? [
              { type: 'separator' as const },
              { label: 'Check for Updates…', click: () => onCheckForUpdates?.() },
              { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: 'Open Host Admin Console',
                click: () => {
                  if (onOpenHostAdmin) onOpenHostAdmin();
                  else onMenuCommand('open-host-admin');
                },
              },
              { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: onQuit },
            ]
          : []),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Search', accelerator: 'CmdOrCtrl+K', click: send('search') },
        {
          label: 'Spotlight',
          accelerator: 'CmdOrCtrl+Shift+Space',
          click: () => onToggleSpotlight?.(),
        },
        { label: 'Toggle Detail Panel', accelerator: 'CmdOrCtrl+\\', click: send('toggle-right-panel') },
        { type: 'separator' },
        { label: 'Previous Conversation', accelerator: 'CmdOrCtrl+[', click: send('prev-chat') },
        { label: 'Next Conversation', accelerator: 'CmdOrCtrl+]', click: send('next-chat') },
        { label: 'Stop Run', accelerator: 'CmdOrCtrl+.', click: send('stop-run') },
        {
          label: 'CUA Emergency Stop',
          accelerator: 'CmdOrCtrl+Shift+.',
          click: () => {
            if (onCuaEmergencyStop) onCuaEmergencyStop();
            else onMenuCommand('cua-emergency-stop');
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

export function resolveIconAsset(assetsDir: string, filename: string): string {
  return path.join(assetsDir, 'logo', filename);
}
