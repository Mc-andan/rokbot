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
  DesktopNotificationPreferences,
  DesktopPairRequest,
  DesktopPlatform,
  DesktopUpdatePreferences,
  HostRequest,
  LocalToolPermissionMode,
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
import { DesktopRuntimeSettingsStore } from './desktop-settings.js';
import { createClientDeviceId, HostBridge } from './host-bridge.js';
import { executeLocalCommand } from './local-exec.js';
import { LocalPermissionStore } from './local-permissions.js';
import {
  NotificationDecider,
  NotificationPreferencesStore,
  playSoundNative,
  renderWindowsBadgeOverlayPng,
  type NotificationDecision,
} from './notifications.js';
import { PluginHost } from './plugin-sdk.js';
import { readSoundBase64 } from './sound-assets.js';
import { TailcatManager } from './tailcat.js';
import { createTrayController, installApplicationMenu, resolveIconAsset } from './tray-menu.js';
import { UpdaterController } from './updater.js';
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

  // Read runtime preferences synchronously before app.whenReady() so hardware acceleration can be disabled cleanly.
  const preReadyUserDataDir = app.getPath('userData');
  const runtimeSettingsStore = new DesktopRuntimeSettingsStore(
    path.join(preReadyUserDataDir, 'desktop-settings.json'),
  );
  if (!runtimeSettingsStore.get().hardwareAccelerationEnabled) {
    app.disableHardwareAcceleration();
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

  const localPermissions = new LocalPermissionStore({
    baseDir: path.join(userDataDir, 'local-exec'),
    defaultPermission: 'ask',
  });
  await localPermissions.load();

  const notificationPrefsStore = new NotificationPreferencesStore(path.join(userDataDir, 'notifications.json'));
  const initialNotifPrefs = await notificationPrefsStore.load();
  const notificationDecider = new NotificationDecider({ prefs: initialNotifPrefs });

  const windowStateStore = new WindowStateStore(path.join(userDataDir, 'window-state.json'));
  const pluginHost = new PluginHost(path.join(userDataDir, 'plugins'));
  const clientDeviceId = createClientDeviceId(userDataDir);
  const tailcat = new TailcatManager({
    binaryPath: process.env.ROKBOT_TAILCAT_BIN,
    stateDir: path.join(userDataDir, 'tailcat'),
  });

  const dispatchNativeNotification = async (decision: NotificationDecision): Promise<void> => {
    if (Notification.isSupported()) {
      const icon = nativeImage.createFromPath(resolveIconAsset(assetsDir, 'rokbot-icon-128.png'));
      const notif = new Notification({
        title: decision.title,
        body: decision.body,
        silent: true,
        urgency: decision.urgency,
        icon: icon.isEmpty() ? undefined : icon,
      });
      notif.on('click', () => {
        showAndFocusMainWindow();
        if (decision.agentId && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send(IPC.NAV_DEEP_LINK, {
            kind: 'agent',
            agentId: decision.agentId,
          } satisfies DesktopDeepLink);
        }
      });
      notif.show();
    }
    if (decision.playSound) {
      const playedNative = await playSoundNative(soundsDir, decision.sound, desktopPlatform()).catch(() => false);
      if (!playedNative && mainWindow && !mainWindow.isDestroyed()) {
        const b64 = await readSoundBase64(soundsDir, decision.sound).catch(() => '');
        if (b64) {
          mainWindow.webContents.send(IPC.NOTIFY_SOUND_RENDERER_PLAY, b64);
        }
      }
    }
  };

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
      if (!isHeadlessSmoke) {
        const decisions = notificationDecider.evaluateHostEvent(stream, event);
        for (const decision of decisions) {
          void dispatchNativeNotification(decision).catch(() => undefined);
        }
      }
    },
    onAuthInvalid: () => {
      // Renderer observes 401 via host.request / host.rpc or connection state; keep credentials intact until user removes.
    },
  });

  const relaunchDesktop = () => {
    isQuitting = true;
    app.relaunch();
    app.quit();
  };

  const updater = new UpdaterController({
    prefsFilePath: path.join(userDataDir, 'updater-prefs.json'),
    currentVersion: app.getVersion(),
    platform: desktopPlatform(),
    hostBridge,
    manifestUrl: process.env.ROKBOT_UPDATE_MANIFEST_URL,
    onOpenDownload: async (downloadUrl) => {
      if (isAllowedExternalUrl(downloadUrl)) {
        await shell.openExternal(downloadUrl);
      }
    },
    onRelaunch: relaunchDesktop,
  });

  const openHostAdminConsole = async (): Promise<boolean> => {
    const active = await credentialStore.getActiveAccount();
    if (!active) return false;
    const adminUrl = `${active.gatewayUrl.replace(/\/+$/, '')}/admin/`;
    if (!isAllowedExternalUrl(adminUrl)) return false;
    await shell.openExternal(adminUrl);
    return true;
  };

  const applyBadgeCount = (count: number) => {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (process.platform === 'darwin') {
      app.setBadgeCount(safeCount);
      app.dock?.setBadge(safeCount > 0 ? (safeCount > 99 ? '99+' : String(safeCount)) : '');
    } else if (process.platform === 'linux') {
      app.setBadgeCount(safeCount);
    } else if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
      const png = renderWindowsBadgeOverlayPng(safeCount);
      const img = png ? nativeImage.createFromBuffer(png) : null;
      mainWindow.setOverlayIcon(img, safeCount > 0 ? String(safeCount) : '');
    }
  };

  const applyTitleBarOverlayTone = (tone: 'light' | 'dark') => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bg = tone === 'dark' ? '#141414' : '#FCFCFC';
    const fg = tone === 'dark' ? '#F5F5F7' : '#141414';
    mainWindow.setBackgroundColor(bg);
    const maybeOverlay = mainWindow as unknown as {
      setTitleBarOverlay?: (opts: { color: string; symbolColor: string }) => void;
    };
    if (typeof maybeOverlay.setTitleBarOverlay === 'function') {
      try {
        maybeOverlay.setTitleBarOverlay({ color: bg, symbolColor: fg });
      } catch {
        // Ignore on platforms where titleBarOverlay is not enabled.
      }
    }
  };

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
    permissionStore: localPermissions,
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
    permissionStore: localPermissions,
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
    for (const reqHeader of ['accept', 'range', 'if-range', 'if-none-match', 'if-modified-since']) {
      const val = request.headers.get(reqHeader);
      if (val) headers.set(reqHeader, val);
    }

    const upstream = await fetch(resolved.targetUrl, {
      method: request.method,
      headers,
    });

    const respHeaders = new Headers();
    for (const resHeader of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'content-disposition',
      'cache-control',
      'etag',
      'last-modified',
    ]) {
      const val = upstream.headers.get(resHeader);
      if (val) respHeaders.set(resHeader, val);
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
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
  ipcMain.handle(IPC.NAV_CONSUME_DEEP_LINK, () => {
    const link = pendingDeepLink;
    pendingDeepLink = null;
    return link;
  });

  ipcMain.handle(IPC.APP_INFO, () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    locale: app.getLocale(),
  }));

  ipcMain.handle(IPC.APP_CHECK_UPDATES, () => updater.checkForUpdates());
  ipcMain.handle(IPC.APP_INSTALL_UPDATE, () => updater.installUpdate());
  ipcMain.handle(IPC.APP_GET_UPDATE_PREFS, () => updater.getPreferences());
  ipcMain.handle(IPC.APP_SET_UPDATE_PREFS, (_event, patch: Partial<DesktopUpdatePreferences>) =>
    updater.setPreferences(patch ?? {}),
  );
  ipcMain.handle(IPC.APP_DISMISS_UPDATE_RESTART, () => {
    updater.dismissRestart();
  });
  ipcMain.handle(IPC.APP_QUIT_AND_INSTALL_UPDATE, () => updater.quitAndInstall());

  ipcMain.handle(IPC.APP_GET_RUNTIME_PREFS, () => runtimeSettingsStore.get());
  ipcMain.handle(IPC.APP_SET_SPELLCHECK, async (_event, enabled: boolean) => {
    const next = await runtimeSettingsStore.setSpellCheckEnabled(Boolean(enabled));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.session.setSpellCheckerEnabled(next.spellCheckEnabled);
    }
    return next;
  });
  ipcMain.handle(IPC.APP_SET_HW_ACCEL, (_event, enabled: boolean) =>
    runtimeSettingsStore.setHardwareAccelerationEnabled(Boolean(enabled)),
  );
  ipcMain.handle(IPC.APP_RELAUNCH, () => {
    relaunchDesktop();
  });
  ipcMain.handle(IPC.APP_OPEN_HOST_ADMIN, () => openHostAdminConsole());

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
    notificationDecider.resetAccountState();
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, account);
    if ((await localPermissions.getPermission()) !== 'never') {
      void cuaRelay.registerNow().catch(() => undefined);
      cuaRelay.start();
    }
    return account;
  });

  ipcMain.handle(IPC.ACCOUNTS_SWITCH, async (_event, id: string) => {
    const account = await credentialStore.switchActive(id);
    notificationDecider.resetAccountState();
    applyBadgeCount(0);
    hostBridge.restartStreams();
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, account);
    if ((await localPermissions.getPermission()) !== 'never') {
      void cuaRelay.registerNow().catch(() => undefined);
      cuaRelay.start();
    }
    return account;
  });

  ipcMain.handle(IPC.ACCOUNTS_REMOVE, async (_event, id: string) => {
    const nextActive = await credentialStore.removeAccount(id);
    notificationDecider.resetAccountState();
    applyBadgeCount(0);
    hostBridge.restartStreams();
    mainWindow?.webContents.send(IPC.ACCOUNTS_CHANGED, nextActive);
    if (!nextActive) cuaRelay.stop();
  });

  ipcMain.handle(IPC.HOST_REQUEST, (_event, req: HostRequest) => hostBridge.request(req));
  ipcMain.handle(IPC.HOST_ABORT, (_event, requestId: string) => hostBridge.abortRequest(requestId));
  ipcMain.handle(IPC.HOST_RPC, (_event, method: string, args: unknown) => hostBridge.rpc(method, args));
  ipcMain.handle(IPC.HOST_RESOLVE_VNC_URL, (_event, vncPath: string) => hostBridge.resolveVncUrl(vncPath));
  ipcMain.handle(IPC.HOST_NETWORK_DIAGNOSTICS, () => hostBridge.runNetworkDiagnostics());

  ipcMain.handle(IPC.HOST_STREAM_SUBSCRIBE, (_event, args: { stream: 'events' | 'notifications'; channels?: string[] }) => {
    hostBridge.ensureStream(args.stream, args.channels);
  });
  ipcMain.handle(IPC.HOST_STREAM_UNSUBSCRIBE, (_event, args: { stream: 'events' | 'notifications' }) => {
    hostBridge.stopStream(args.stream);
  });

  ipcMain.handle(
    IPC.NOTIFY_SHOW,
    async (_event, n: { title: string; body?: string; agentId?: string; sound?: SoundName | null; silent?: boolean }) => {
      const decision = notificationDecider.decide({
        kind: 'notification',
        agentId: n.agentId,
        title: n.title,
        body: n.body,
        soundOverride: n.sound,
        forceSilent: n.silent === true,
      });
      if (!decision) return;
      await dispatchNativeNotification(decision);
    },
  );

  ipcMain.handle(IPC.NOTIFY_PLAY_SOUND, async (_event, name: SoundName) => {
    const playedNative = await playSoundNative(soundsDir, name, desktopPlatform()).catch(() => false);
    if (playedNative) return '';
    return readSoundBase64(soundsDir, name);
  });

  ipcMain.handle(IPC.NOTIFY_SET_BADGE, (_event, count: number) => {
    applyBadgeCount(count);
  });

  ipcMain.handle(IPC.NOTIFY_GET_PREFS, () => notificationPrefsStore.load());
  ipcMain.handle(IPC.NOTIFY_SET_PREFS, async (_event, patch: Partial<DesktopNotificationPreferences>) => {
    const next = await notificationPrefsStore.update(patch ?? {});
    notificationDecider.setPreferences(next);
    return next;
  });
  ipcMain.handle(IPC.NOTIFY_GET_PERMISSION, () => (Notification.isSupported() ? 'granted' : 'denied'));
  ipcMain.handle(IPC.NOTIFY_REQUEST_PERMISSION, () => (Notification.isSupported() ? 'granted' : 'denied'));
  ipcMain.handle(IPC.NOTIFY_OPEN_SETTINGS, async () => {
    if (process.platform === 'darwin') {
      await shell.openExternal('x-apple.systempreferences:com.apple.Notifications-Settings.extension');
      return true;
    }
    if (process.platform === 'win32') {
      await shell.openExternal('ms-settings:notifications');
      return true;
    }
    return false;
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
      applyTitleBarOverlayTone(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
    }
  });
  ipcMain.on(IPC.WINDOW_SET_TITLEBAR_OVERLAY_TONE, (_event, tone: 'light' | 'dark') => {
    if (tone === 'light' || tone === 'dark') {
      applyTitleBarOverlayTone(tone);
    }
  });
  ipcMain.on(IPC.WINDOW_SET_VIEWING_AGENT, (_event, agentId: string | null) => {
    notificationDecider.setViewingAgent(typeof agentId === 'string' ? agentId : null);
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
    executeLocalCommand(req, { userDataDir, permissionStore: localPermissions }),
  );

  ipcMain.handle(IPC.LOCAL_TOOL_GET_PERMISSION, () => localPermissions.getPermission());
  ipcMain.handle(IPC.LOCAL_TOOL_SET_PERMISSION, async (_event, mode: LocalToolPermissionMode) => {
    const next = await localPermissions.setPermission(mode);
    if (next === 'never') {
      cuaRelay.stop();
    } else if (await credentialStore.getActiveAccount()) {
      void cuaRelay.registerNow().catch(() => undefined);
      cuaRelay.start();
    }
    void hostBridge
      .rpc('setHostSettings', { localToolPermission: next, localToolPermissionMachineId: clientDeviceId })
      .catch(() => undefined);
    return next;
  });
  ipcMain.handle(IPC.LOCAL_TOOL_RECORD_APPROVAL, (_event, input) => localPermissions.recordApproval(input));
  ipcMain.handle(IPC.LOCAL_TOOL_CLEAR_APPROVALS, () => localPermissions.clearApprovals());
  ipcMain.handle(IPC.LOCAL_TOOL_LIST_STANDING_GRANTS, () => localPermissions.listStandingGrants());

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
      spellcheck: runtimeSettingsStore.get().spellCheckEnabled,
    },
  });

  mainWindow.webContents.session.setSpellCheckerEnabled(runtimeSettingsStore.get().spellCheckEnabled);

  // Ensure reverse proxies in front of the active Host cannot block embedded /vnc/* noVNC iframes
  // with X-Frame-Options while keeping framing protection intact for all other origins/paths.
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = details.responseHeaders;
    if (details.resourceType !== 'subFrame' || !responseHeaders) {
      callback({ responseHeaders });
      return;
    }
    void credentialStore
      .getActiveAccount()
      .then((active) => {
        if (!active) {
          callback({ responseHeaders });
          return;
        }
        try {
          const target = new URL(details.url);
          const gatewayOrigin = new URL(active.gatewayUrl).origin;
          if (target.origin !== gatewayOrigin || !target.pathname.startsWith('/vnc/')) {
            callback({ responseHeaders });
            return;
          }
          const filtered: Record<string, string[]> = {};
          for (const [k, v] of Object.entries(responseHeaders)) {
            if (k.toLowerCase() === 'x-frame-options') continue;
            filtered[k] = v;
          }
          callback({ responseHeaders: filtered });
        } catch {
          callback({ responseHeaders });
        }
      })
      .catch(() => callback({ responseHeaders }));
  });

  nativeTheme.on('updated', () => {
    applyTitleBarOverlayTone(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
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
    notificationDecider.setWindowFocused(true);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, true);
  });
  mainWindow.on('blur', () => {
    hostBridge.setForeground(false);
    notificationDecider.setWindowFocused(false);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, false);
    void updater.onAppIdle().catch(() => undefined);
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
      onOpenHostAdmin: () => {
        void openHostAdminConsole().catch(() => undefined);
      },
      onCuaEmergencyStop: triggerCuaEmergencyStop,
      onQuit: quitApp,
    });
    try {
      globalShortcut.register('CmdOrCtrl+Shift+.', triggerCuaEmergencyStop);
    } catch {
      // ignore if shortcut already bound by OS
    }
  }

  installApplicationMenu(emitMenuCommand, quitApp, triggerCuaEmergencyStop, () => {
    void openHostAdminConsole().catch(() => undefined);
  });

  mainWindow.once('ready-to-show', () => {
    if (!isHeadlessSmoke) {
      mainWindow?.show();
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
