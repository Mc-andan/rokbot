import { app, BrowserWindow, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import type { DesktopMenuCommand } from '../shared/desktop-bridge.js';

export interface TrayAndMenuDeps {
  iconPath: string;
  onShowWindow: () => void;
  onMenuCommand: (cmd: DesktopMenuCommand) => void;
  onOpenHostAdmin?: () => void;
  onCuaEmergencyStop?: () => void;
  onQuit: () => void;
}

export function createTrayController(deps: TrayAndMenuDeps): Tray | null {
  let img = nativeImage.createFromPath(deps.iconPath);
  if (img.isEmpty()) {
    // Fall back to a 16x16 empty image in headless tests without asset bundle.
    img = nativeImage.createEmpty();
  } else if (process.platform === 'darwin') {
    img = img.resize({ width: 18, height: 18 });
  }

  const tray = new Tray(img);
  tray.setToolTip('RokBot');

  const menu = Menu.buildFromTemplate([
    { label: 'Show RokBot', click: () => deps.onShowWindow() },
    { type: 'separator' },
    { label: 'New Bot', click: () => { deps.onShowWindow(); deps.onMenuCommand('new-bot'); } },
    { label: 'New Group', click: () => { deps.onShowWindow(); deps.onMenuCommand('new-group'); } },
    { label: 'Settings…', click: () => { deps.onShowWindow(); deps.onMenuCommand('settings'); } },
    {
      label: 'Open Host Admin Console',
      click: () => {
        deps.onOpenHostAdmin?.();
        deps.onMenuCommand('open-host-admin');
      },
    },
    { type: 'separator' },
    {
      label: 'CUA Emergency Stop (⌘⇧.)',
      click: () => {
        deps.onCuaEmergencyStop?.();
        deps.onMenuCommand('cua-emergency-stop');
      },
    },
    { type: 'separator' },
    { label: 'Quit RokBot', click: () => deps.onQuit() },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => deps.onShowWindow());
  tray.on('double-click', () => deps.onShowWindow());
  return tray;
}

export function installApplicationMenu(
  onMenuCommand: (cmd: DesktopMenuCommand) => void,
  onQuit: () => void,
  onCuaEmergencyStop?: () => void,
  onOpenHostAdmin?: () => void,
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
              { type: 'separator' as const },
              { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: 'Open Host Admin Console',
                click: () => {
                  onOpenHostAdmin?.();
                  onMenuCommand('open-host-admin');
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
              { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: send('settings') },
              {
                label: 'Open Host Admin Console',
                click: () => {
                  onOpenHostAdmin?.();
                  onMenuCommand('open-host-admin');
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
        { label: 'Toggle Detail Panel', accelerator: 'CmdOrCtrl+\\', click: send('toggle-right-panel') },
        { type: 'separator' },
        { label: 'Previous Conversation', accelerator: 'CmdOrCtrl+[', click: send('prev-chat') },
        { label: 'Next Conversation', accelerator: 'CmdOrCtrl+]', click: send('next-chat') },
        { label: 'Stop Run', accelerator: 'CmdOrCtrl+.', click: send('stop-run') },
        {
          label: 'CUA Emergency Stop',
          accelerator: 'CmdOrCtrl+Shift+.',
          click: () => {
            onCuaEmergencyStop?.();
            onMenuCommand('cua-emergency-stop');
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
