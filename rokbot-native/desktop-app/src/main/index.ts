import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  Notification,
  protocol,
  safeStorage,
  screen,
  shell,
  systemPreferences,
  type Tray,
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  DesktopDeepLink,
  DesktopMenuCommand,
  DesktopPairRequest,
  DesktopPlatform,
  HostRequest,
  SoundName,
} from '../shared/desktop-bridge.js';
import { IPC } from '../shared/ipc-channels.js';
import { handleCanvasProtocolRequest, mimeTypeForPath } from './canvas-protocol.js';
import { probeCodexCli } from './codex-bridge.js';
import { CredentialStore } from './credential-store.js';
import {
  CUA_PLUGIN_ID,
  createElectronPlatformAdapter,
  CuaDriver,
  CuaHostRelay,
} from './cua-driver.js';
import { findDeepLinkInArgv, parseDeepLink } from './deep-link.js';
import { createClientDeviceId, HostBridge } from './host-bridge.js';
import { executeLocalCommand } from './local-exec.js';
import { PluginHost } from './plugin-sdk.js';
import { readSoundBase64 } from './sound-assets.js';
import { TailcatManager } from './tailcat.js';
import { createTrayController, installApplicationMenu, resolveIconAsset } from './tray-menu.js';
import { checkUpdateManifest } from './updater.js';
import { WindowStateStore } from './window-state.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'rokbot-app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: 'rokbot-host',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: 'rokbot-canvas',
    privileges: { standard: true, secure: true, supportFetchAPI: false, allowServiceWorkers: false },
  },
]);

const isHeadlessSmoke = process.env.ROKBOT_HEADLESS_SMOKE === '1' || process.argv.includes('--headless-smoke');

function desktopPlatform(): DesktopPlatform {
  if (process.platform === 'darwin') return 'darwin';
  if (process.platform === 'win32') return 'win32';
  return 'linux';
}

function resolveAssetsRoot(): string {
  const candidates = [
    path.join(app.getAppPath(), 'assets'),
    path.join(__dirname, '..', '..', 'assets'),
    path.join(__dirname, '..', '..', '..', 'packages', 'design-tokens', 'assets'),
  ];
  return process.env.ROKBOT_ASSETS_DIR || candidates[0]!;
}

async function resolveExistingDir(candidates: string[]): Promise<string | null> {
  for (const dir of candidates) {
    try {
      const st = await fs.stat(dir);
      if (st.isDirectory()) return dir;
    } catch {
      // try next
    }
  }
  return null;
}

async function resolveWebDistDir(): Promise<string> {
  if (process.env.ROKBOT_WEB_DIST?.trim()) {
    return path.resolve(process.env.ROKBOT_WEB_DIST.trim());
  }
  const found = await resolveExistingDir([
    path.join(app.getAppPath(), 'web-dist'),
    path.join(__dirname, '..', 'web-dist'),
    path.join(__dirname, '..', '..', '..', 'packages', 'web-ui', 'dist'),
    path.join(__dirname, '..', '..', 'stub-web'),
  ]);
  return found ?? path.join(__dirname, '..', '..', 'stub-web');
}

function isAllowedExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  if (process.env.ROKBOT_USER_DATA_DIR?.trim()) {
    app.setPath('userData', path.resolve(process.env.ROKBOT_USER_DATA_DIR.trim()));
  }

  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }

  app.setAsDefaultProtocolClient('rokbot-local');

  let mainWindow: BrowserWindow | null = null;
  let tray: Tray | null = null;
  let isQuitting = false;
  let pendingDeepLink: DesktopDeepLink | null = null;

  const initialArgLink = findDeepLinkInArgv(process.argv);
  if (initialArgLink) {
    pendingDeepLink = parseDeepLink(initialArgLink);
  }

  app.on('open-url', (event, url) => {
    event.preventDefault();
    const parsed = parseDeepLink(url);
    if (!parsed) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      showAndFocusMainWindow();
      mainWindow.webContents.send(IPC.NAV_DEEP_LINK, parsed);
    } else {
      pendingDeepLink = parsed;
    }
  });

  app.on('second-instance', (_event, argv) => {
    showAndFocusMainWindow();
    const raw = findDeepLinkInArgv(argv);
    if (raw) {
      const parsed = parseDeepLink(raw);
      if (parsed && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.NAV_DEEP_LINK, parsed);
      }
    }
  });

  const userDataDir = app.getPath('userData');
  const assetsDir =
    (await resolveExistingDir([
      process.env.ROKBOT_ASSETS_DIR ?? '',
      path.join(app.getAppPath(), 'assets'),
      path.join(__dirname, '..', '..', 'assets'),
      path.join(__dirname, '..', '..', '..', 'packages', 'design-tokens', 'assets'),
    ])) ?? resolveAssetsRoot();

  const soundsDir = path.join(assetsDir, 'sounds');
  const credentialStore = new CredentialStore({
    filePath: path.join(userDataDir, 'accounts.json'),
    cipher: safeStorage,
    allowUnencryptedFallback: true,
  });
  await credentialStore.load();

  const windowStateStore = new WindowStateStore(path.join(userDataDir, 'window-state.json'));
  const pluginHost = new PluginHost(path.join(userDataDir, 'plugins'));
  const clientDeviceId = createClientDeviceId(userDataDir);
  const tailcat = new TailcatManager({
    binaryPath: process.env.ROKBOT_TAILCAT_BIN,
    stateDir: path.join(userDataDir, 'tailcat'),
  });

  const hostBridge = new HostBridge({
    store: credentialStore,
    platform: desktopPlatform(),
    clientDeviceId,
    clientVersion: app.getVersion(),
    onConnectionChange: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.HOST_CONNECTION_STATE, state);
      }
    },
    onEvent: (stream, event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.HOST_STREAM_EVENT, { stream, event });
      }
    },
    onAuthInvalid: () => {
      // Renderer observes 401 via host.request / host.rpc or connection state; keep credentials intact until user removes.
    },
  });

  const showAndFocusMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };

  await app.whenReady();

  const cuaDriver = new CuaDriver({
    platform: desktopPlatform(),
    machineId: clientDeviceId,
    version: app.getVersion(),
    enabled: true,
    adapter: createElectronPlatformAdapter({
      platform: desktopPlatform(),
      screen,
      desktopCapturer,
      systemPreferences,
      clipboard,
      shell,
    }),
    onStatusChange: (snap) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC.CUA_STATUS_CHANGED, snap);
      }
    },
  });

  const cuaRelay = new CuaHostRelay({
    driver: cuaDriver,
    hostBridge,
    store: credentialStore,
    machineId: clientDeviceId,
  });

  const webDistDir = await resolveWebDistDir();

  // Register rokbot-app:// for packaged/local web UI dist assets.
  protocol.handle('rokbot-app', async (request) => {
    const u = new URL(request.url);
    const relRaw = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const safeRel = path.posix.normalize(relRaw);
    if (safeRel.startsWith('..') || path.posix.isAbsolute(safeRel)) {
      return new Response('Forbidden', { status: 403 });
    }
    let target = path.resolve(webDistDir, safeRel);
    const relCheck = path.relative(webDistDir, target);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const buf = await fs.readFile(target);
      return new Response(buf, {
        status: 200,
        headers: { 'Content-Type': mimeTypeForPath(target) },
      });
    } catch {
      // SPA fallback to index.html for unknown routes without file extension.
      if (!path.extname(safeRel)) {
        try {
          target = path.join(webDistDir, 'index.html');
          const buf = await fs.readFile(target);
          return new Response(buf, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        } catch {
          // ignore
        }
      }
      return new Response('Not found', { status: 404 });
    }
  });

  // Register rokbot-host:// to stream authenticated Host media/avatars/VNC without exposing Bearer tokens.
  protocol.handle('rokbot-host', async (request) => {
    const resolved = await hostBridge.resolveAssetRequest(request.url);
    if (!resolved) {
      return new Response('Unauthorized', { status: 401 });
    }
    const headers = new Headers();
    headers.set('Authorization', `Bearer ${resolved.token}`);
    headers.set('x-sand-slim-avatars', '1');
    const accept = request.headers.get('accept');
    if (accept) headers.set('Accept', accept);

    const upstream = await fetch(resolved.targetUrl, {
      method: request.method,
      headers,
    });

    const respHeaders = new Headers();
    const ct = upstream.headers.get('content-type');
    if (ct) respHeaders.set('Content-Type', ct);
    const cc = upstream.headers.get('cache-control');
    if (cc) respHeaders.set('Cache-Control', cc);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  });

  // Register rokbot-canvas:// sandboxed canvas handler.
  protocol.handle('rokbot-canvas', async (request) =>
    handleCanvasProtocolRequest(request.url, {
      hostBridge,
      localCanvasesDir: path.join(userDataDir, 'canvases'),
    }),
  );

  // Wire IPC handlers before creating the window.
  ipcMain.handle(IPC.APP_INFO, () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    locale: app.getLocale(),
  }));

  ipcMain.handle(IPC.APP_CHECK_UPDATES, () =>
    checkUpdateManifest({
      currentVersion: app.getVersion(),
      platform: desktopPlatform(),
      hostBridge,
      manifestUrl: process.env.ROKBOT_UPDATE_MANIFEST_URL,
    }),
  );

  ipcMain.handle(IPC.APP_INSTALL_UPDATE, async () => {
    const info = await checkUpdateManifest({
      currentVersion: app.getVersion(),
      platform: desktopPlatform(),
      hostBridge,
      manifestUrl: process.env.ROKBOT_UPDATE_MANIFEST_URL,
    });
    if (info.available && info.downloadUrl && isAllowedExternalUrl(info.downloadUrl)) {
      await shell.openExternal(info.downloadUrl);
    }
  });

  ipcMain.handle(IPC.APP_OPEN_EXTERNAL, async (_event, rawUrl: string) => {
    if (!isAllowedExternalUrl(rawUrl)) {
      throw new Error('Only http(s) URLs may be opened externally');
    }
    await shell.openExternal(rawUrl);
  });

  ipcMain.on(IPC.ACCOUNTS_ACTIVE_ID_SYNC, (event) => {
    event.returnValue = credentialStore.getActiveAccountIdSync();
  });

  ipcMain.handle(IPC.ACCOUNTS_LIST, () => credentialStore.listAccounts());
  ipcMain.handle(IPC.ACCOUNTS_ACTIVE, () => credentialStore.getActiveAccount());

  ipcMain.handle(IPC.ACCOUNTS_PAIR, async (_event, req: DesktopPairRequest) => {
    const account = await hostBridge.pair(req);
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, account);
    void cuaRelay.registerNow().catch(() => undefined);
    cuaRelay.start();
    return account;
  });

  ipcMain.handle(IPC.ACCOUNTS_SWITCH, async (_event, id: string) => {
    const account = await credentialStore.switchActive(id);
    hostBridge.restartStreams();
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, account);
    void cuaRelay.registerNow().catch(() => undefined);
    cuaRelay.start();
    return account;
  });

  ipcMain.handle(IPC.ACCOUNTS_REMOVE, async (_event, id: string) => {
    const nextActive = await credentialStore.removeAccount(id);
    hostBridge.restartStreams();
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, nextActive);
    if (!nextActive) cuaRelay.stop();
  });

  ipcMain.handle(IPC.HOST_REQUEST, (_event, req: HostRequest) => hostBridge.request(req));
  ipcMain.handle(IPC.HOST_RPC, (_event, method: string, args: unknown) => hostBridge.rpc(method, args));

  ipcMain.handle(IPC.HOST_STREAM_SUBSCRIBE, (_event, args: { stream: 'events' | 'notifications'; channels?: string[] }) => {
    hostBridge.ensureStream(args.stream, args.channels);
  });
  ipcMain.handle(IPC.HOST_STREAM_UNSUBSCRIBE, (_event, args: { stream: 'events' | 'notifications' }) => {
    hostBridge.stopStream(args.stream);
  });

  ipcMain.handle(
    IPC.NOTIFY_SHOW,
    async (_event, n: { title: string; body?: string; agentId?: string; sound?: SoundName | null; silent?: boolean }) => {
      if (Notification.isSupported()) {
        const icon = nativeImage.createFromPath(resolveIconAsset(assetsDir, 'rokbot-icon-128.png'));
        const notif = new Notification({
          title: n.title,
          body: n.body ?? '',
          silent: n.silent ?? Boolean(n.sound),
          icon: icon.isEmpty() ? undefined : icon,
        });
        notif.on('click', () => {
          showAndFocusMainWindow();
          if (n.agentId && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC.NAV_DEEP_LINK, { kind: 'agent', agentId: n.agentId } satisfies DesktopDeepLink);
          }
        });
        notif.show();
      }
      if (!n.silent && n.sound && mainWindow && !mainWindow.isDestroyed()) {
        const b64 = await readSoundBase64(soundsDir, n.sound).catch(() => '');
        if (b64) {
          mainWindow.webContents.send(IPC.NOTIFY_SOUND_RENDERER_PLAY, b64);
        }
      }
    },
  );

  ipcMain.handle(IPC.NOTIFY_PLAY_SOUND, async (_event, name: SoundName) => readSoundBase64(soundsDir, name));

  ipcMain.handle(IPC.NOTIFY_SET_BADGE, (_event, count: number) => {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (process.platform === 'darwin' || process.platform === 'linux') {
      app.setBadgeCount(safeCount);
    }
    if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOverlayIcon(null, safeCount > 0 ? String(safeCount) : '');
    }
  });

  ipcMain.on(IPC.WINDOW_MINIMIZE, () => mainWindow?.minimize());
  ipcMain.on(IPC.WINDOW_TOGGLE_MAXIMIZE, () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on(IPC.WINDOW_CLOSE, () => mainWindow?.close());
  ipcMain.on(IPC.WINDOW_SET_THEME_SOURCE, (_event, source: 'light' | 'dark' | 'system') => {
    if (source === 'light' || source === 'dark' || source === 'system') {
      nativeTheme.themeSource = source;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#141414' : '#FCFCFC');
      }
    }
  });

  ipcMain.handle(
    IPC.FILES_SAVE,
    async (_event, req: { defaultName: string; dataBase64: string; filters?: { name: string; extensions: string[] }[] }) => {
      if (!mainWindow || mainWindow.isDestroyed()) return null;
      const result = await dialog.showSaveDialog(mainWindow, {
        defaultPath: req.defaultName,
        filters: req.filters,
      });
      if (result.canceled || !result.filePath) return null;
      await fs.writeFile(result.filePath, Buffer.from(req.dataBase64, 'base64'));
      return result.filePath;
    },
  );

  ipcMain.handle(IPC.EXEC_RUN, (_event, req) =>
    executeLocalCommand(req, { userDataDir }),
  );

  ipcMain.handle(IPC.PLUGINS_LIST, () => [
    cuaDriver.listPluginDescriptor(),
    ...pluginHost.listPublic(),
  ]);
  ipcMain.handle(IPC.PLUGINS_CALL_TOOL, (_event, pluginId: string, tool: string, input: unknown) => {
    if (pluginId === CUA_PLUGIN_ID) {
      return cuaDriver.executeCommand(tool, (input && typeof input === 'object' ? input : {}) as Record<string, unknown>);
    }
    return pluginHost.callTool(pluginId, tool, input);
  });
  ipcMain.handle(IPC.PLUGINS_RUN_ACTION, (_event, pluginId: string, actionId: string, payload?: unknown) => {
    if (pluginId === CUA_PLUGIN_ID) {
      if (actionId === 'emergency-stop') return cuaDriver.emergencyStop('plugin-action');
      if (actionId === 'reset-emergency-stop') return cuaDriver.resetEmergencyStop();
      if (actionId === 'toggle') {
        const next = Boolean((payload as { enabled?: boolean } | undefined)?.enabled);
        return cuaDriver.setEnabled(next);
      }
      return cuaDriver.getStatus();
    }
    return pluginHost.runAction(pluginId, actionId, payload);
  });

  ipcMain.handle(IPC.CUA_STATUS, () => cuaDriver.getStatus());
  ipcMain.handle(IPC.CUA_SET_ENABLED, async (_event, enabled: boolean) => {
    const snap = await cuaDriver.setEnabled(enabled);
    void cuaRelay.registerNow().catch(() => undefined);
    return snap;
  });
  ipcMain.handle(IPC.CUA_DISPLAYS, () => cuaDriver.getDisplays());
  ipcMain.handle(IPC.CUA_PERMISSIONS, () => cuaDriver.getPermissions());
  ipcMain.handle(IPC.CUA_OPEN_PERMISSION_SETTINGS, (_event, kind: 'screenRecording' | 'accessibility') =>
    cuaDriver.openPermissionSettings(kind),
  );
  ipcMain.handle(IPC.CUA_EXECUTE, (_event, actionOrTool: string, args?: Record<string, unknown>) =>
    cuaDriver.executeCommand(actionOrTool, args ?? {}),
  );
  ipcMain.handle(IPC.CUA_SCREENSHOT, (_event, opts?: Record<string, unknown>) =>
    cuaDriver.executeCommand('cua_screenshot', opts ?? {}),
  );
  ipcMain.handle(IPC.CUA_UI_TREE, (_event, opts?: Record<string, unknown>) =>
    cuaDriver.executeCommand('cua_ui_tree', opts ?? {}),
  );
  ipcMain.handle(IPC.CUA_ACTION_LOG, () => cuaDriver.getActionLog());
  ipcMain.handle(IPC.CUA_EMERGENCY_STOP, (_event, reason?: string) => cuaDriver.emergencyStop(reason));
  ipcMain.handle(IPC.CUA_RESET_EMERGENCY_STOP, () => cuaDriver.resetEmergencyStop());

  ipcMain.handle(IPC.CODEX_STATUS, () => probeCodexCli());

  await pluginHost.reload();
  await tailcat.start();

  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const bounds = await windowStateStore.load(displays);
  const windowIcon = nativeImage.createFromPath(resolveIconAsset(assetsDir, 'rokbot-icon-256.png'));

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 520,
    minHeight: 480,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#FCFCFC',
    title: 'RokBot',
    icon: windowIcon.isEmpty() ? undefined : windowIcon,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  nativeTheme.on('updated', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#141414' : '#FCFCFC');
    }
  });

  if (bounds.isMaximized) {
    mainWindow.maximize();
  }

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMaximized = mainWindow.isMaximized();
    const b = mainWindow.getNormalBounds();
    void windowStateStore.save({ ...b, isMaximized }).catch(() => {});
  };

  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleBoundsSave = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(persistBounds, 250);
  };

  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('focus', () => {
    hostBridge.setForeground(true);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, true);
  });
  mainWindow.on('blur', () => {
    hostBridge.setForeground(false);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, false);
  });

  // Tray residency: closing the window hides to tray unless quitting (disabled in smoke mode).
  mainWindow.on('close', (event) => {
    persistBounds();
    if (!isQuitting && !isHeadlessSmoke && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const emitMenuCommand = (cmd: DesktopMenuCommand) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.NAV_MENU_COMMAND, cmd);
    }
  };

  const quitApp = () => {
    isQuitting = true;
    app.quit();
  };

  const triggerCuaEmergencyStop = () => {
    void cuaDriver.emergencyStop('shortcut-or-tray').then(() => {
      emitMenuCommand('cua-emergency-stop');
    });
  };

  if (!isHeadlessSmoke) {
    tray = createTrayController({
      iconPath: resolveIconAsset(assetsDir, process.platform === 'darwin' ? 'rokbot-icon-32.png' : 'rokbot-icon-64.png'),
      onShowWindow: showAndFocusMainWindow,
      onMenuCommand: emitMenuCommand,
      onCuaEmergencyStop: triggerCuaEmergencyStop,
      onQuit: quitApp,
    });
    try {
      globalShortcut.register('CmdOrCtrl+Shift+.', triggerCuaEmergencyStop);
    } catch {
      // ignore if shortcut already bound by OS
    }
  }

  installApplicationMenu(emitMenuCommand, quitApp, triggerCuaEmergencyStop);

  mainWindow.once('ready-to-show', () => {
    if (!isHeadlessSmoke) {
      mainWindow?.show();
    }
    if (pendingDeepLink && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.NAV_DEEP_LINK, pendingDeepLink);
      pendingDeepLink = null;
    }
    if (isHeadlessSmoke) {
      // Allow preload + window load to verify cleanly, then exit 0.
      setTimeout(() => {
        isQuitting = true;
        app.quit();
      }, 300);
    }
  });

  const devUrl = process.env.ROKBOT_WEB_URL?.trim();
  if (devUrl && isAllowedExternalUrl(devUrl)) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadURL('rokbot-app://app/index.html');
  }

  if (!isHeadlessSmoke) {
    void credentialStore.getActiveAccount().then((acc) => {
      if (acc) {
        void cuaRelay.registerNow().catch(() => undefined);
        cuaRelay.start();
      }
    });
  }

  app.on('activate', () => {
    showAndFocusMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    cuaRelay.stop();
    hostBridge.stopAllStreams();
    void pluginHost.closeAll();
    void tailcat.stop();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (isHeadlessSmoke || process.platform !== 'darwin' || !tray) {
      app.quit();
    }
  });
}

void main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('RokBot desktop startup error:', err);
  app.exit(1);
});
