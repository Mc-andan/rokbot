import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  screen,
  shell,
  systemPreferences,
  type WebContents,
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  DesktopAppCommand,
  DesktopBootSnapshot,
  DesktopDeepLink,
  DesktopMenuCommand,
  DesktopNotificationPreferences,
  DesktopPlatform,
  DesktopSwipeDirection,
  DesktopUpdatePreferences,
  WindowStateSnapshot,
} from '../shared/desktop-bridge.js';
import { IPC } from '../shared/ipc-channels.js';
import { serializeRpcFailure } from '../shared/ipc-envelope.js';
import { handleCanvasProtocolRequest, mimeTypeForPath } from './canvas-protocol.js';
import { probeCodexCli } from './codex-bridge.js';
import { attachWebContentsContextMenu, showProgrammaticContextMenu } from './context-menu.js';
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
import { createSecureIpcRegistrar, IPC_ARG_SCHEMAS, type SenderValidationOptions } from './ipc-security.js';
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
import {
  buildDockMenuTemplate,
  createTrayController,
  deriveTrayAttentionBots,
  installApplicationMenu,
  resolveIconAsset,
  toTrackedTrayAgent,
  TrayBadgeCoordinator,
  type TrackedTrayAgent,
  type TrayAttentionBot,
  type TrayController,
} from './tray-menu.js';
import { UPDATE_CHECK_INTERVAL_MS, UpdaterController } from './updater.js';
import {
  buildFramelessChromeOptions,
  buildPopoutWindowOptions,
  buildRendererAppUrl,
  buildSpotlightWindowOptions,
  getSurfaceBackgroundColor,
  getTitleBarOverlayOptions,
  WindowStateStore,
} from './window-state.js';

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

function getActiveDisplayWorkArea() {
  try {
    const pt = screen.getCursorScreenPoint();
    return screen.getDisplayNearestPoint(pt).workArea;
  } catch {
    return screen.getPrimaryDisplay().workArea;
  }
}

function navigateWebContentsHistory(contents: WebContents, direction: 'back' | 'forward'): boolean {
  if (contents.isDestroyed()) return false;
  const navHist = (contents as unknown as {
    navigationHistory?: {
      canGoBack?: () => boolean;
      canGoForward?: () => boolean;
      goBack?: () => void;
      goForward?: () => void;
    };
  }).navigationHistory;

  if (direction === 'back') {
    if (navHist?.canGoBack?.()) {
      navHist.goBack?.();
      return true;
    }
    if (contents.canGoBack()) {
      contents.goBack();
      return true;
    }
    return false;
  }

  if (navHist?.canGoForward?.()) {
    navHist.goForward?.();
    return true;
  }
  if (contents.canGoForward()) {
    contents.goForward();
    return true;
  }
  return false;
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
  app.setAsDefaultProtocolClient('rokbot');

  let mainWindow: BrowserWindow | null = null;
  let spotlightWindow: BrowserWindow | null = null;
  const popoutWindows = new Map<string, BrowserWindow>();
  let trayController: TrayController | null = null;
  let isQuitting = false;
  let pendingDeepLink: DesktopDeepLink | null = null;
  let currentBadgeCount = 0;
  let currentViewingAgentId: string | null = null;
  let latestHostStreamOpen = true;
  let blurIdleTimer: ReturnType<typeof setTimeout> | null = null;
  const trayBadgeCoordinator = new TrayBadgeCoordinator();
  const trackedTrayAgents = new Map<string, TrackedTrayAgent>();
  let currentAttentionBots: TrayAttentionBot[] = [];

  const initialArgLink = findDeepLinkInArgv(process.argv);
  if (initialArgLink) {
    pendingDeepLink = parseDeepLink(initialArgLink);
  }

  const broadcastToAllRenderers = (channel: string, ...args: unknown[]) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(channel, ...args);
      }
    }
  };

  const getWindowStateSnapshot = (win: BrowserWindow | null): WindowStateSnapshot => ({
    isMaximized: win && !win.isDestroyed() ? win.isMaximized() : false,
    isFullscreen: win && !win.isDestroyed() ? win.isFullScreen() : false,
    isFocused: win && !win.isDestroyed() ? win.isFocused() : false,
    platform: desktopPlatform(),
  });

  const pushWindowState = (win: BrowserWindow | null) => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send(IPC.WINDOW_STATE_CHANGED, getWindowStateSnapshot(win));
  };

  const showAndFocusMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  };

  app.on('open-url', (event, url) => {
    event.preventDefault();
    const parsed = parseDeepLink(url);
    if (!parsed) return;
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
      showAndFocusMainWindow();
      mainWindow.webContents.send(IPC.NAV_DEEP_LINK, parsed);
    } else {
      if (mainWindow && !mainWindow.isDestroyed()) showAndFocusMainWindow();
      pendingDeepLink = parsed;
    }
  });

  app.on('second-instance', (_event, argv) => {
    const raw = findDeepLinkInArgv(argv);
    const parsed = raw ? parseDeepLink(raw) : null;
    if (parsed) {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
        showAndFocusMainWindow();
        mainWindow.webContents.send(IPC.NAV_DEEP_LINK, parsed);
      } else {
        if (mainWindow && !mainWindow.isDestroyed()) showAndFocusMainWindow();
        pendingDeepLink = parsed;
      }
    } else {
      showAndFocusMainWindow();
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
  // Fail-closed safeStorage credential store (no plaintext fallback in production).
  const credentialStore = new CredentialStore({
    filePath: path.join(userDataDir, 'accounts.json'),
    cipher: safeStorage,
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
    enabled: runtimeSettingsStore.getTailcatEnabled(),
    extraCandidatePaths: [
      path.join(assetsDir, 'bin', 'rokbot-tailcat'),
    ],
  });

  const activeNotifications = new Set<Notification>();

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
      activeNotifications.add(notif);
      const releaseNotif = () => {
        activeNotifications.delete(notif);
      };
      notif.on('close', releaseNotif);
      notif.on('failed', releaseNotif);
      notif.on('click', () => {
        releaseNotif();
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

  let cuaDriverRef: CuaDriver | null = null;
  let cuaRelayRef: CuaHostRelay | null = null;
  let updaterRef: UpdaterController | null = null;

  const openAgentInMainWindow = (agentId: string) => {
    showAndFocusMainWindow();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
      mainWindow.webContents.send(IPC.NAV_DEEP_LINK, {
        kind: 'agent',
        agentId,
      } satisfies DesktopDeepLink);
    } else {
      pendingDeepLink = { kind: 'agent', agentId };
    }
  };

  let dockMenuSyncedRef: (() => void) | null = null;

  const syncTrayStatus = () => {
    if (!trayController) return;
    const updState = updaterRef?.getState();
    const cuaStopped = cuaDriverRef?.isEmergencyStopped() ?? false;
    const isUpdating = updState?.status === 'checking' || updState?.status === 'downloading';
    const needsAttention =
      cuaStopped ||
      currentBadgeCount > 0 ||
      currentAttentionBots.length > 0 ||
      updState?.status === 'available' ||
      updState?.status === 'downloaded' ||
      updState?.status === 'error' ||
      !latestHostStreamOpen;

    const status = isUpdating ? 'updating' : needsAttention ? 'attention' : 'connected';
    let detail: string | undefined;
    if (updState?.status === 'downloading') detail = 'Downloading update';
    else if (updState?.status === 'downloaded') detail = `Ready: v${updState.latestVersion ?? ''}`.trim();
    else if (updState?.status === 'available') detail = `Update v${updState.latestVersion ?? ''}`.trim();
    else if (cuaStopped) detail = 'CUA Halted';
    else if (!latestHostStreamOpen) detail = 'Reconnecting';
    else if (currentAttentionBots.length > 0) detail = `${currentAttentionBots.length} active`;

    trayController.updateState({
      status,
      detail,
      updateAvailable: Boolean(updState?.available),
      updateReadyToInstall: updState?.status === 'downloaded',
      badgeCount: currentBadgeCount,
      attentionBots: currentAttentionBots,
    });
    dockMenuSyncedRef?.();
  };

  const syncTrackedAgentAttention = () => {
    currentAttentionBots = deriveTrayAttentionBots(trackedTrayAgents.values(), 3);
    let attentionCount = 0;
    for (const a of trackedTrayAgents.values()) {
      if (a.isHiddenFromSidebar) continue;
      if (a.pendingApproval || a.hasUnread || (a.unreadCount ?? 0) > 0) {
        attentionCount += 1;
      }
    }
    applyBadgeCount(trayBadgeCoordinator.setFromSseAgents(attentionCount));
  };

  const resetAccountTrayState = () => {
    notificationDecider.resetAccountState();
    trayBadgeCoordinator.reset();
    trackedTrayAgents.clear();
    currentAttentionBots = [];
    applyBadgeCount(0);
  };

  const hostBridge = new HostBridge({
    store: credentialStore,
    platform: desktopPlatform(),
    clientDeviceId,
    clientVersion: app.getVersion(),
    getTailcatBaseUrl: () => tailcat.getLocalBaseUrl(),
    getTailcatStatus: () => tailcat.getStatus(),
    requiredEventChannels: [
      'agents',
      'agent-upserted',
      'agent-deleted',
      'activity-inbox',
      'notifications-read',
      'voice-call-nudge',
      'app-update',
    ],
    onConnectionChange: (state) => {
      if (state.stream === 'events') {
        latestHostStreamOpen = state.state === 'open';
        syncTrayStatus();
      }
      broadcastToAllRenderers(IPC.HOST_CONNECTION_STATE, state);
    },
    onEvent: (stream, event) => {
      broadcastToAllRenderers(IPC.HOST_STREAM_EVENT, { stream, event });
      if (stream === 'events' && event.channel === 'agents' && event.payload && typeof event.payload === 'object') {
        const list = (event.payload as { agents?: unknown[] }).agents;
        if (Array.isArray(list)) {
          trackedTrayAgents.clear();
          for (const raw of list) {
            const item = toTrackedTrayAgent(raw);
            if (item) trackedTrayAgents.set(item.id, item);
          }
          syncTrackedAgentAttention();
        }
      } else if (
        stream === 'events' &&
        event.channel === 'agent-upserted' &&
        event.payload &&
        typeof event.payload === 'object'
      ) {
        const item = toTrackedTrayAgent((event.payload as { agent?: unknown }).agent);
        if (item) {
          trackedTrayAgents.set(item.id, item);
          syncTrackedAgentAttention();
        }
      } else if (
        stream === 'events' &&
        event.channel === 'agent-deleted' &&
        event.payload &&
        typeof event.payload === 'object'
      ) {
        const id = (event.payload as { id?: unknown }).id;
        if (typeof id === 'string' && trackedTrayAgents.delete(id)) {
          syncTrackedAgentAttention();
        }
      } else if (stream === 'events' && event.channel === 'activity-inbox') {
        const action = (event.payload as { action?: unknown } | undefined)?.action;
        if (action === 'read-all') {
          applyBadgeCount(trayBadgeCoordinator.setFromSseActivity(0));
        } else {
          void hostBridge
            .request({ method: 'GET', path: '/local/activity-inbox?status=unread&limit=50', responseType: 'json' })
            .then((res) => {
              if (res.status >= 200 && res.status < 300) {
                const items = Array.isArray(res.body)
                  ? res.body
                  : res.body && typeof res.body === 'object' && Array.isArray((res.body as { items?: unknown[] }).items)
                    ? (res.body as { items: unknown[] }).items
                    : [];
                applyBadgeCount(trayBadgeCoordinator.setFromSseActivity(items.length));
              }
            })
            .catch(() => undefined);
        }
      } else if (stream === 'events' && event.channel === 'notifications-read') {
        applyBadgeCount(trayBadgeCoordinator.clearFromSseNotificationsRead());
      } else if (stream === 'notifications') {
        applyBadgeCount(trayBadgeCoordinator.bumpFromSseNotification());
        const nType = (event.payload as { type?: unknown } | undefined)?.type;
        if (nType === 'update') {
          void updater.checkForUpdates().catch(() => undefined);
        }
      } else if (stream === 'events' && event.channel === 'app-update') {
        void updater.checkForUpdates().catch(() => undefined);
      }
      if (stream === 'events' && event.channel === 'host-settings' && event.payload && typeof event.payload === 'object') {
        const payload = event.payload as { localToolPermission?: unknown; fields?: unknown };
        const applyPermissionMode = (mode: unknown) => {
          if (mode === 'ask' || mode === 'always' || mode === 'never') {
            void localPermissions
              .setPermission(mode)
              .then(async () => {
                if (mode === 'never') {
                  cuaRelayRef?.stop();
                } else if (await credentialStore.getActiveAccount()) {
                  void cuaRelayRef?.registerNow().catch(() => undefined);
                  cuaRelayRef?.start();
                }
              })
              .catch(() => undefined);
          }
        };
        if (payload.localToolPermission !== undefined) {
          applyPermissionMode(payload.localToolPermission);
        } else if ('fields' in payload) {
          void hostBridge
            .rpc<{ localToolPermission?: unknown }>('getHostSettings', {})
            .then((s) => applyPermissionMode(s?.localToolPermission))
            .catch(() => undefined);
        }
      }
      if (!isHeadlessSmoke) {
        const decisions = notificationDecider.evaluateHostEvent(stream, event);
        for (const decision of decisions) {
          void dispatchNativeNotification(decision).catch(() => undefined);
        }
      }
    },
    startTailcatForward: (link) => tailcat.startForward(link),
    onAuthInvalid: (accountId) => {
      latestHostStreamOpen = false;
      broadcastToAllRenderers(IPC.HOST_AUTH_INVALID, accountId);
      syncTrayStatus();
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
    onStateChange: (info) => {
      broadcastToAllRenderers(IPC.APP_UPDATE_STATE_CHANGED, info);
      syncTrayStatus();
    },
  });
  updaterRef = updater;
  await updater.getPreferences();

  const openHostAdminConsole = async (): Promise<boolean> => {
    const active = await credentialStore.getActiveAccount();
    if (!active) return false;
    const adminUrl = `${active.gatewayUrl.replace(/\/+$/, '')}/admin/`;
    if (!isAllowedExternalUrl(adminUrl)) return false;
    await shell.openExternal(adminUrl);
    return true;
  };

  const getOpenAtLogin = (): boolean => {
    try {
      const info = app.getLoginItemSettings();
      if (typeof info?.openAtLogin === 'boolean') {
        return info.openAtLogin;
      }
    } catch {
      // fallback to stored pref
    }
    return runtimeSettingsStore.getOpenAtLogin();
  };

  const setOpenAtLogin = async (enabled: boolean): Promise<boolean> => {
    const next = await runtimeSettingsStore.setOpenAtLogin(enabled);
    try {
      app.setLoginItemSettings({ openAtLogin: next });
    } catch {
      // ignore on unsupported platforms/headless environments
    }
    return next;
  };

  const applyBadgeCount = (count: number) => {
    const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    currentBadgeCount = safeCount;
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
    syncTrayStatus();
  };

  const applyTitleBarOverlayToneToWindow = (win: BrowserWindow | null, tone: 'light' | 'dark') => {
    if (!win || win.isDestroyed()) return;
    const overlay = getTitleBarOverlayOptions(tone === 'dark');
    win.setBackgroundColor(overlay.color);
    const maybeOverlay = win as unknown as {
      setTitleBarOverlay?: (opts: { color: string; symbolColor: string; height: number }) => void;
    };
    if (typeof maybeOverlay.setTitleBarOverlay === 'function') {
      try {
        maybeOverlay.setTitleBarOverlay(overlay);
      } catch {
        // Ignore on platforms where titleBarOverlay is not enabled.
      }
    }
  };

  const applyTitleBarOverlayTone = (tone: 'light' | 'dark') => {
    applyTitleBarOverlayToneToWindow(mainWindow, tone);
    for (const popout of popoutWindows.values()) {
      applyTitleBarOverlayToneToWindow(popout, tone);
    }
    if (spotlightWindow && !spotlightWindow.isDestroyed()) {
      spotlightWindow.setBackgroundColor(getSurfaceBackgroundColor(tone === 'dark'));
    }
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
      broadcastToAllRenderers(IPC.CUA_STATUS_CHANGED, snap);
      syncTrayStatus();
    },
  });
  cuaDriverRef = cuaDriver;

  const cuaRelay = new CuaHostRelay({
    driver: cuaDriver,
    hostBridge,
    store: credentialStore,
    machineId: clientDeviceId,
    permissionStore: localPermissions,
  });
  cuaRelayRef = cuaRelay;

  const webDistDir = await resolveWebDistDir();

  const resolveBaseAppUrl = (): string => {
    const devUrl = process.env.ROKBOT_WEB_URL?.trim();
    if (devUrl && isAllowedExternalUrl(devUrl)) {
      return devUrl;
    }
    return 'rokbot-app://app/index.html';
  };

  const getSenderOptions = (): SenderValidationOptions => ({
    devUrl: process.env.ROKBOT_WEB_URL?.trim() || null,
  });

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

  const preloadPath = path.join(__dirname, '..', 'preload', 'index.cjs');
  const windowIcon = nativeImage.createFromPath(
    resolveIconAsset(assetsDir, process.platform === 'darwin' ? 'rokbot-icon-mac-256.png' : 'rokbot-icon-256.png'),
  );
  if (process.platform === 'darwin' && !windowIcon.isEmpty()) {
    app.dock?.setIcon(windowIcon);
  }

  const isAllowedMainAppNavigation = (rawUrl: string): boolean => {
    if (rawUrl.startsWith('rokbot-app://') || rawUrl.startsWith('rokbot-canvas://')) {
      return true;
    }
    const devUrl = process.env.ROKBOT_WEB_URL?.trim();
    if (devUrl && isAllowedExternalUrl(devUrl)) {
      try {
        return new URL(rawUrl).origin === new URL(devUrl).origin;
      } catch {
        return false;
      }
    }
    return false;
  };

  const attachWindowNavigationAndState = (win: BrowserWindow) => {
    win.on('maximize', () => pushWindowState(win));
    win.on('unmaximize', () => pushWindowState(win));
    win.on('enter-full-screen', () => pushWindowState(win));
    win.on('leave-full-screen', () => pushWindowState(win));
    win.on('focus', () => pushWindowState(win));
    win.on('blur', () => pushWindowState(win));

    // macOS 3-finger horizontal trackpad swipe navigation (renderer-owned)
    win.on('swipe', (_event, direction) => {
      if (win.isDestroyed()) return;
      const dir = direction as DesktopSwipeDirection;
      win.webContents.send(IPC.NAV_SWIPE, dir);
    });

    // Windows/Linux mouse back/forward buttons (renderer-owned)
    win.on('app-command', (_event, cmd) => {
      if (win.isDestroyed()) return;
      if (cmd === 'browser-backward' || cmd === 'browser-forward') {
        win.webContents.send(IPC.NAV_APP_COMMAND, cmd as DesktopAppCommand);
      }
    });

    win.webContents.on('will-navigate', (event, url) => {
      if (isAllowedMainAppNavigation(url)) return;
      event.preventDefault();
      if (isAllowedExternalUrl(url)) {
        void shell.openExternal(url);
      }
    });

    win.webContents.on('will-frame-navigate', (details) => {
      if (details.isMainFrame) {
        if (!isAllowedMainAppNavigation(details.url)) {
          details.preventDefault();
          if (isAllowedExternalUrl(details.url)) {
            void shell.openExternal(details.url);
          }
        }
        return;
      }
      const allowedSubframe =
        details.url === 'about:blank' ||
        details.url.startsWith('rokbot-canvas://') ||
        details.url.startsWith('rokbot-app://') ||
        details.url.startsWith('rokbot-host://') ||
        isAllowedExternalUrl(details.url);
      if (!allowedSubframe) {
        details.preventDefault();
      }
    });

    win.webContents.setWindowOpenHandler(({ url, frameName }) => {
      try {
        const parsed = new URL(url);
        const canvasMatch = /^\/canvas\/app\/([^/?#]+)/i.exec(parsed.pathname);
        if (canvasMatch?.[1]) {
          const canvasWin = new BrowserWindow({
            width: 960,
            height: 720,
            title: `RokBot Canvas — ${decodeURIComponent(canvasMatch[1])}`,
            icon: windowIcon.isEmpty() ? undefined : windowIcon,
            backgroundColor: getSurfaceBackgroundColor(nativeTheme.shouldUseDarkColors),
            webPreferences: {
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          });
          const canvasTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
          void canvasWin.loadURL(
            `rokbot-canvas://app/${encodeURIComponent(canvasMatch[1])}/frame?theme=${canvasTheme}`,
          );
          return { action: 'deny' };
        }
      } catch {
        // ignore URL parse errors and fall through
      }
      if (url.startsWith('rokbot-host://')) {
        win.webContents.downloadURL(url);
        return { action: 'deny' };
      }
      if (frameName === 'rokbot-oauth' && isAllowedExternalUrl(url)) {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 560,
            height: 720,
            autoHideMenuBar: true,
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
              sandbox: true,
              partition: 'ephemeral-oauth',
            },
          },
        };
      }
      if (isAllowedExternalUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });
  };

  const openPopoutWindow = async (agentId: string): Promise<boolean> => {
    const cleanId = agentId.trim();
    if (!cleanId) return false;

    const existing = popoutWindows.get(cleanId);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.show();
      existing.focus();
      return true;
    }

    const opts = buildPopoutWindowOptions(
      desktopPlatform(),
      nativeTheme.shouldUseDarkColors,
      getActiveDisplayWorkArea(),
    );

    const popout = new BrowserWindow({
      ...opts,
      title: `RokBot — ${cleanId}`,
      icon: windowIcon.isEmpty() ? undefined : windowIcon,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: runtimeSettingsStore.get().spellCheckEnabled,
      },
    });

    popoutWindows.set(cleanId, popout);
    popout.webContents.session.setSpellCheckerEnabled(runtimeSettingsStore.get().spellCheckEnabled);
    attachWindowNavigationAndState(popout);

    popout.once('ready-to-show', () => {
      if (!popout.isDestroyed() && !isHeadlessSmoke) {
        popout.show();
        popout.focus();
      }
    });

    popout.on('closed', () => {
      popoutWindows.delete(cleanId);
    });

    const url = buildRendererAppUrl(resolveBaseAppUrl(), { popout: '1', agentId: cleanId });
    await popout.loadURL(url);
    return true;
  };

  const ensureSpotlightWindow = async (): Promise<BrowserWindow> => {
    if (spotlightWindow && !spotlightWindow.isDestroyed()) {
      return spotlightWindow;
    }

    const opts = buildSpotlightWindowOptions(nativeTheme.shouldUseDarkColors, getActiveDisplayWorkArea());
    const win = new BrowserWindow({
      ...opts,
      title: 'RokBot Spotlight',
      icon: windowIcon.isEmpty() ? undefined : windowIcon,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: runtimeSettingsStore.get().spellCheckEnabled,
      },
    });

    spotlightWindow = win;
    attachWindowNavigationAndState(win);

    win.on('blur', () => {
      if (!win.isDestroyed() && win.isVisible()) {
        win.hide();
      }
    });

    win.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      if (spotlightWindow === win) {
        spotlightWindow = null;
      }
    });

    const url = buildRendererAppUrl(resolveBaseAppUrl(), { spotlight: '1' });
    await win.loadURL(url);
    return win;
  };

  const toggleSpotlight = async (): Promise<boolean> => {
    if (spotlightWindow && !spotlightWindow.isDestroyed() && spotlightWindow.isVisible()) {
      spotlightWindow.hide();
      return false;
    }
    const win = await ensureSpotlightWindow();
    const centered = buildSpotlightWindowOptions(nativeTheme.shouldUseDarkColors, getActiveDisplayWorkArea());
    win.setBounds({ x: centered.x, y: centered.y, width: centered.width, height: centered.height });
    win.show();
    win.focus();
    return true;
  };

  const hideSpotlight = (): boolean => {
    if (spotlightWindow && !spotlightWindow.isDestroyed() && spotlightWindow.isVisible()) {
      spotlightWindow.hide();
      return true;
    }
    return false;
  };

  // Global native right-click context menu on all non-canvas webContents.
  app.on('web-contents-created', (_event, contents) => {
    attachWebContentsContextMenu(contents, {
      getActiveAgentId: (wc) => {
        for (const [aid, pw] of popoutWindows.entries()) {
          if (!pw.isDestroyed() && pw.webContents === wc) return aid;
        }
        return currentViewingAgentId;
      },
      onOpenPopout: (agentId) => {
        void openPopoutWindow(agentId).catch(() => undefined);
      },
      onReload: (wc) => {
        if (!wc.isDestroyed()) wc.reload();
      },
      onOpenSettings: () => {
        showAndFocusMainWindow();
        emitMenuCommand('settings');
      },
      onToggleSpotlight: () => {
        void toggleSpotlight().catch(() => undefined);
      },
      allowInspect: !app.isPackaged || process.env.ROKBOT_ENABLE_INSPECT === '1',
    });
  });

  // Wire sender-validated + Zod-validated IPC handlers before creating windows.
  const secureIpc = createSecureIpcRegistrar(ipcMain, getSenderOptions);

  secureIpc.onSync(IPC.BOOT_SNAPSHOT_SYNC, (event): DesktopBootSnapshot => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    let windowRole: 'main' | 'popout' | 'spotlight' = 'main';
    let popoutAgentId: string | null = null;
    if (senderWin && senderWin === spotlightWindow) {
      windowRole = 'spotlight';
    } else if (senderWin) {
      for (const [aid, pw] of popoutWindows.entries()) {
        if (!pw.isDestroyed() && pw === senderWin) {
          windowRole = 'popout';
          popoutAgentId = aid;
          break;
        }
      }
    }

    return {
      windowState: getWindowStateSnapshot(senderWin ?? mainWindow),
      appVersion: app.getVersion(),
      platform: desktopPlatform(),
      updateState: updater.getState(),
      preferences: {
        runtime: runtimeSettingsStore.get(),
        notifications: notificationDecider.getPreferences(),
        update: updater.getPreferencesSync(),
        openAtLogin: getOpenAtLogin(),
      },
      activeAccountId: credentialStore.getActiveAccountIdSync(),
      windowRole,
      popoutAgentId,
    };
  });

  secureIpc.handle(IPC.NAV_CONSUME_DEEP_LINK, () => {
    const link = pendingDeepLink;
    pendingDeepLink = null;
    return link;
  });
  secureIpc.handle(IPC.NAV_GO_BACK, (event) => navigateWebContentsHistory(event.sender, 'back'));
  secureIpc.handle(IPC.NAV_GO_FORWARD, (event) => navigateWebContentsHistory(event.sender, 'forward'));

  secureIpc.handle(IPC.APP_INFO, () => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    locale: app.getLocale(),
  }));

  secureIpc.handle(IPC.APP_CHECK_UPDATES, () => updater.checkForUpdates());
  secureIpc.handle(IPC.APP_DOWNLOAD_UPDATE, () => updater.downloadUpdate());
  secureIpc.handle(IPC.APP_INSTALL_UPDATE, () => updater.installUpdate());
  secureIpc.handle(IPC.APP_GET_UPDATE_STATE, () => updater.getState());
  secureIpc.handle(IPC.APP_GET_UPDATE_PREFS, () => updater.getPreferences());
  secureIpc.handleValidated(
    IPC.APP_SET_UPDATE_PREFS,
    IPC_ARG_SCHEMAS[IPC.APP_SET_UPDATE_PREFS],
    (_event, patch: Partial<DesktopUpdatePreferences>) => updater.setPreferences(patch),
  );
  secureIpc.handle(IPC.APP_DISMISS_UPDATE_RESTART, () => {
    updater.dismissRestart();
  });
  secureIpc.handle(IPC.APP_QUIT_AND_INSTALL_UPDATE, () => updater.quitAndInstall());

  secureIpc.handle(IPC.APP_GET_RUNTIME_PREFS, () => runtimeSettingsStore.get());
  secureIpc.handleValidated(
    IPC.APP_SET_SPELLCHECK,
    IPC_ARG_SCHEMAS[IPC.APP_SET_SPELLCHECK],
    async (_event, enabled: boolean) => {
      const next = await runtimeSettingsStore.setSpellCheckEnabled(enabled);
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.session.setSpellCheckerEnabled(next.spellCheckEnabled);
        }
      }
      return next;
    },
  );
  secureIpc.handleValidated(
    IPC.APP_SET_HW_ACCEL,
    IPC_ARG_SCHEMAS[IPC.APP_SET_HW_ACCEL],
    (_event, enabled: boolean) => runtimeSettingsStore.setHardwareAccelerationEnabled(enabled),
  );
  secureIpc.handle(IPC.APP_GET_OPEN_AT_LOGIN, () => getOpenAtLogin());
  secureIpc.handleValidated(
    IPC.APP_SET_OPEN_AT_LOGIN,
    IPC_ARG_SCHEMAS[IPC.APP_SET_OPEN_AT_LOGIN],
    (_event, enabled: boolean) => setOpenAtLogin(enabled),
  );
  secureIpc.handle(IPC.APP_RELAUNCH, () => {
    relaunchDesktop();
  });
  secureIpc.handle(IPC.APP_OPEN_HOST_ADMIN, () => openHostAdminConsole());
  secureIpc.handleValidated(
    IPC.APP_OPEN_EXTERNAL,
    IPC_ARG_SCHEMAS[IPC.APP_OPEN_EXTERNAL],
    async (_event, rawUrl: string) => {
      if (!isAllowedExternalUrl(rawUrl)) {
        throw new Error('Only http(s) URLs may be opened externally');
      }
      await shell.openExternal(rawUrl);
    },
  );

  secureIpc.onSync(IPC.ACCOUNTS_ACTIVE_ID_SYNC, () => credentialStore.getActiveAccountIdSync());
  secureIpc.handle(IPC.ACCOUNTS_LIST, () => credentialStore.listAccounts());
  secureIpc.handle(IPC.ACCOUNTS_ACTIVE, () => credentialStore.getActiveAccount());

  secureIpc.handleValidated(
    IPC.ACCOUNTS_PAIR,
    IPC_ARG_SCHEMAS[IPC.ACCOUNTS_PAIR],
    async (_event, req) => {
      try {
        const account = await hostBridge.pair(req);
        if (!account.tailcatLink) {
          void hostBridge
            .discoverTailcatLink()
            .then(async (discovered) => {
              if (discovered) {
                const refreshed = await credentialStore.getActiveAccount();
                await tailcat.syncAccount(refreshed);
              }
            })
            .catch(() => undefined);
        }
        await tailcat.syncAccount(account).catch(() => undefined);
        resetAccountTrayState();
        broadcastToAllRenderers(IPC.ACCOUNTS_CHANGED, account);
        if ((await localPermissions.getPermission()) !== 'never') {
          void cuaRelay.registerNow().catch(() => undefined);
          cuaRelay.start();
        }
        return { ok: true, value: account };
      } catch (err) {
        return serializeRpcFailure(err);
      }
    },
  );

  secureIpc.handleValidated(
    IPC.ACCOUNTS_SWITCH,
    IPC_ARG_SCHEMAS[IPC.ACCOUNTS_SWITCH],
    async (_event, id) => {
      const account = await credentialStore.switchActive(id);
      await tailcat.syncAccount(account).catch(() => undefined);
      resetAccountTrayState();
      hostBridge.restartStreams();
      broadcastToAllRenderers(IPC.ACCOUNTS_CHANGED, account);
      if ((await localPermissions.getPermission()) !== 'never') {
        void cuaRelay.registerNow().catch(() => undefined);
        cuaRelay.start();
      }
      return account;
    },
  );

  secureIpc.handleValidated(
    IPC.ACCOUNTS_REMOVE,
    IPC_ARG_SCHEMAS[IPC.ACCOUNTS_REMOVE],
    async (_event, id) => {
      const nextActive = await credentialStore.removeAccount(id);
      await tailcat.syncAccount(nextActive).catch(() => undefined);
      resetAccountTrayState();
      hostBridge.restartStreams();
      broadcastToAllRenderers(IPC.ACCOUNTS_CHANGED, nextActive);
      if (!nextActive) cuaRelay.stop();
    },
  );

  secureIpc.handleValidated(IPC.HOST_REQUEST, IPC_ARG_SCHEMAS[IPC.HOST_REQUEST], (_event, req) =>
    hostBridge.request(req),
  );
  secureIpc.handleValidated(IPC.HOST_ABORT, IPC_ARG_SCHEMAS[IPC.HOST_ABORT], (_event, requestId) =>
    hostBridge.abortRequest(requestId),
  );
  secureIpc.handleValidatedTuple(IPC.HOST_RPC, IPC_ARG_SCHEMAS[IPC.HOST_RPC], async (_event, method, args) => {
    try {
      const value = await hostBridge.rpc(method, args);
      return { ok: true, value };
    } catch (err) {
      return serializeRpcFailure(err);
    }
  });
  secureIpc.handleValidated(
    IPC.HOST_RESOLVE_VNC_URL,
    IPC_ARG_SCHEMAS[IPC.HOST_RESOLVE_VNC_URL],
    (_event, vncPath) => hostBridge.resolveVncUrl(vncPath),
  );
  secureIpc.handleValidated(
    IPC.HOST_RESOLVE_VOICE_WS_URL,
    IPC_ARG_SCHEMAS[IPC.HOST_RESOLVE_VOICE_WS_URL],
    (_event, rawUrl) => hostBridge.resolveVoiceWsUrl(rawUrl),
  );
  secureIpc.handle(IPC.HOST_NETWORK_DIAGNOSTICS, () => hostBridge.runNetworkDiagnostics());

  const streamSubscribers = new Map<'events' | 'notifications', Set<number>>([
    ['events', new Set()],
    ['notifications', new Set()],
  ]);
  const streamCleanupAttached = new Map<'events' | 'notifications', Set<number>>([
    ['events', new Set()],
    ['notifications', new Set()],
  ]);
  const releaseStreamSubscriber = (stream: 'events' | 'notifications', senderId: number) => {
    const subs = streamSubscribers.get(stream);
    if (!subs) return;
    subs.delete(senderId);
    if (subs.size === 0) {
      hostBridge.stopStream(stream);
    }
  };

  secureIpc.handleValidated(
    IPC.HOST_STREAM_SUBSCRIBE,
    IPC_ARG_SCHEMAS[IPC.HOST_STREAM_SUBSCRIBE],
    (event, args) => {
      const senderId = event.sender.id;
      const subs = streamSubscribers.get(args.stream);
      const attached = streamCleanupAttached.get(args.stream);
      if (subs && attached) {
        subs.add(senderId);
        if (!attached.has(senderId)) {
          attached.add(senderId);
          event.sender.once('destroyed', () => {
            attached.delete(senderId);
            releaseStreamSubscriber(args.stream, senderId);
          });
        }
      }
      hostBridge.ensureStream(args.stream, args.channels);
    },
  );
  secureIpc.handleValidated(
    IPC.HOST_STREAM_UNSUBSCRIBE,
    IPC_ARG_SCHEMAS[IPC.HOST_STREAM_UNSUBSCRIBE],
    (event, args) => {
      releaseStreamSubscriber(args.stream, event.sender.id);
    },
  );

  secureIpc.handleValidated(IPC.NOTIFY_SHOW, IPC_ARG_SCHEMAS[IPC.NOTIFY_SHOW], async (_event, n) => {
    const decision = notificationDecider.decide({
      kind: 'notification',
      agentId: n.agentId,
      messageId: n.messageId,
      title: n.title,
      body: n.body,
      soundOverride: n.sound,
      forceSilent: n.silent === true,
    });
    if (!decision) return;
    await dispatchNativeNotification(decision);
  });

  secureIpc.handleValidated(IPC.NOTIFY_PLAY_SOUND, IPC_ARG_SCHEMAS[IPC.NOTIFY_PLAY_SOUND], async (_event, name) => {
    const playedNative = await playSoundNative(soundsDir, name, desktopPlatform()).catch(() => false);
    if (playedNative) return '';
    return readSoundBase64(soundsDir, name);
  });

  secureIpc.handleValidated(IPC.NOTIFY_SET_BADGE, IPC_ARG_SCHEMAS[IPC.NOTIFY_SET_BADGE], (_event, count) => {
    applyBadgeCount(trayBadgeCoordinator.setFromRenderer(count));
  });

  secureIpc.handle(IPC.NOTIFY_GET_PREFS, () => notificationPrefsStore.load());
  secureIpc.handleValidated(
    IPC.NOTIFY_SET_PREFS,
    IPC_ARG_SCHEMAS[IPC.NOTIFY_SET_PREFS],
    async (_event, patch: Partial<DesktopNotificationPreferences>) => {
      const next = await notificationPrefsStore.update(patch);
      notificationDecider.setPreferences(next);
      broadcastToAllRenderers(IPC.NOTIFY_PREFS_CHANGED, next);
      return next;
    },
  );
  secureIpc.handle(IPC.NOTIFY_GET_PERMISSION, () => (Notification.isSupported() ? 'granted' : 'denied'));
  secureIpc.handle(IPC.NOTIFY_REQUEST_PERMISSION, () => (Notification.isSupported() ? 'granted' : 'denied'));
  secureIpc.handle(IPC.NOTIFY_OPEN_SETTINGS, async () => {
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

  secureIpc.on(IPC.WINDOW_MINIMIZE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    win?.minimize();
  });
  secureIpc.on(IPC.WINDOW_TOGGLE_MAXIMIZE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  secureIpc.on(IPC.WINDOW_CLOSE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    win?.close();
  });
  secureIpc.on(IPC.WINDOW_SHOW, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
  });
  secureIpc.on(IPC.WINDOW_HIDE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return;
    win.hide();
  });
  secureIpc.on(IPC.WINDOW_FOCUS, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  secureIpc.onValidated(
    IPC.WINDOW_SET_FULLSCREEN,
    IPC_ARG_SCHEMAS[IPC.WINDOW_SET_FULLSCREEN],
    (event, fullscreen) => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
      if (!win || win.isDestroyed()) return;
      win.setFullScreen(fullscreen);
    },
  );
  secureIpc.handle(IPC.WINDOW_GET_STATE, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    return getWindowStateSnapshot(win);
  });
  secureIpc.onValidated(
    IPC.WINDOW_SET_THEME_SOURCE,
    IPC_ARG_SCHEMAS[IPC.WINDOW_SET_THEME_SOURCE],
    (_event, source) => {
      nativeTheme.themeSource = source;
      void runtimeSettingsStore.setThemeSource(source).catch(() => undefined);
      applyTitleBarOverlayTone(nativeTheme.shouldUseDarkColors ? 'dark' : 'light');
    },
  );
  secureIpc.onValidated(
    IPC.WINDOW_SET_TITLEBAR_OVERLAY_TONE,
    IPC_ARG_SCHEMAS[IPC.WINDOW_SET_TITLEBAR_OVERLAY_TONE],
    (_event, tone) => {
      applyTitleBarOverlayTone(tone);
    },
  );
  secureIpc.onValidated(
    IPC.WINDOW_SET_VIEWING_AGENT,
    IPC_ARG_SCHEMAS[IPC.WINDOW_SET_VIEWING_AGENT],
    (_event, agentId) => {
      currentViewingAgentId = agentId;
      notificationDecider.setViewingAgent(agentId);
    },
  );
  secureIpc.handleValidated(IPC.WINDOW_OPEN_POPOUT, IPC_ARG_SCHEMAS[IPC.WINDOW_OPEN_POPOUT], (_event, agentId) =>
    openPopoutWindow(agentId),
  );
  secureIpc.handle(IPC.WINDOW_TOGGLE_SPOTLIGHT, () => toggleSpotlight());
  secureIpc.handle(IPC.WINDOW_HIDE_SPOTLIGHT, () => hideSpotlight());
  secureIpc.handleValidated(
    IPC.WINDOW_SHOW_CONTEXT_MENU,
    IPC_ARG_SCHEMAS[IPC.WINDOW_SHOW_CONTEXT_MENU],
    (event, req) =>
      showProgrammaticContextMenu(event.sender, req, {
        getActiveAgentId: () => currentViewingAgentId,
        onOpenPopout: (agentId) => {
          void openPopoutWindow(agentId).catch(() => undefined);
        },
        allowInspect: !app.isPackaged || process.env.ROKBOT_ENABLE_INSPECT === '1',
      }),
  );

  secureIpc.handleValidated(IPC.FILES_SAVE, IPC_ARG_SCHEMAS[IPC.FILES_SAVE], async (event, req) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return null;
    const result = await dialog.showSaveDialog(win, {
      defaultPath: req.defaultName,
      filters: req.filters,
    });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, Buffer.from(req.dataBase64, 'base64'));
    return result.filePath;
  });

  secureIpc.handleValidated(IPC.EXEC_RUN, IPC_ARG_SCHEMAS[IPC.EXEC_RUN], (_event, req) =>
    executeLocalCommand(req, { userDataDir, permissionStore: localPermissions }),
  );

  secureIpc.handle(IPC.LOCAL_TOOL_GET_PERMISSION, () => localPermissions.getPermission());
  secureIpc.handleValidated(
    IPC.LOCAL_TOOL_SET_PERMISSION,
    IPC_ARG_SCHEMAS[IPC.LOCAL_TOOL_SET_PERMISSION],
    async (_event, mode) => {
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
    },
  );
  secureIpc.handleValidated(
    IPC.LOCAL_TOOL_RECORD_APPROVAL,
    IPC_ARG_SCHEMAS[IPC.LOCAL_TOOL_RECORD_APPROVAL],
    (_event, input) => localPermissions.recordApproval(input),
  );
  secureIpc.handle(IPC.LOCAL_TOOL_CLEAR_APPROVALS, () => localPermissions.clearApprovals());
  secureIpc.handle(IPC.LOCAL_TOOL_LIST_STANDING_GRANTS, () => localPermissions.listStandingGrants());

  secureIpc.handle(IPC.PLUGINS_LIST, () => [cuaDriver.listPluginDescriptor(), ...pluginHost.listPublic()]);
  secureIpc.handleValidatedTuple(
    IPC.PLUGINS_CALL_TOOL,
    IPC_ARG_SCHEMAS[IPC.PLUGINS_CALL_TOOL],
    (_event, pluginId, tool, input) => {
      if (pluginId === CUA_PLUGIN_ID) {
        return cuaDriver.executeCommand(tool, (input && typeof input === 'object' ? input : {}) as Record<string, unknown>);
      }
      return pluginHost.callTool(pluginId, tool, input);
    },
  );
  secureIpc.handleValidatedTuple(
    IPC.PLUGINS_RUN_ACTION,
    IPC_ARG_SCHEMAS[IPC.PLUGINS_RUN_ACTION],
    (_event, pluginId, actionId, payload) => {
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
    },
  );

  secureIpc.handle(IPC.CUA_STATUS, () => cuaDriver.getStatus());
  secureIpc.handleValidated(IPC.CUA_SET_ENABLED, IPC_ARG_SCHEMAS[IPC.CUA_SET_ENABLED], async (_event, enabled) => {
    const snap = await cuaDriver.setEnabled(enabled);
    void cuaRelay.registerNow().catch(() => undefined);
    return snap;
  });
  secureIpc.handle(IPC.CUA_DISPLAYS, () => cuaDriver.getDisplays());
  secureIpc.handle(IPC.CUA_PERMISSIONS, () => cuaDriver.getPermissions());
  secureIpc.handleValidated(
    IPC.CUA_OPEN_PERMISSION_SETTINGS,
    IPC_ARG_SCHEMAS[IPC.CUA_OPEN_PERMISSION_SETTINGS],
    (_event, kind) => cuaDriver.openPermissionSettings(kind),
  );
  secureIpc.handleValidatedTuple(
    IPC.CUA_EXECUTE,
    IPC_ARG_SCHEMAS[IPC.CUA_EXECUTE],
    (_event, actionOrTool, args) => cuaDriver.executeCommand(actionOrTool, args ?? {}),
  );
  secureIpc.handleValidated(IPC.CUA_SCREENSHOT, IPC_ARG_SCHEMAS[IPC.CUA_SCREENSHOT], (_event, opts) =>
    cuaDriver.executeCommand('cua_screenshot', opts ?? {}),
  );
  secureIpc.handleValidated(IPC.CUA_UI_TREE, IPC_ARG_SCHEMAS[IPC.CUA_UI_TREE], (_event, opts) =>
    cuaDriver.executeCommand('cua_ui_tree', opts ?? {}),
  );
  secureIpc.handle(IPC.CUA_ACTION_LOG, () => cuaDriver.getActionLog());
  secureIpc.handleValidated(IPC.CUA_EMERGENCY_STOP, IPC_ARG_SCHEMAS[IPC.CUA_EMERGENCY_STOP], (_event, reason) =>
    cuaDriver.emergencyStop(reason),
  );
  secureIpc.handle(IPC.CUA_RESET_EMERGENCY_STOP, () => cuaDriver.resetEmergencyStop());

  secureIpc.handle(IPC.CODEX_STATUS, () => probeCodexCli());
  secureIpc.handle(IPC.TAILCAT_STATUS, () => tailcat.getStatus());
  secureIpc.handleValidated(
    IPC.TAILCAT_SET_ENABLED,
    IPC_ARG_SCHEMAS[IPC.TAILCAT_SET_ENABLED],
    async (_event, enabled: boolean) => {
      await runtimeSettingsStore.setTailcatEnabled(enabled);
      const next = await tailcat.setEnabled(enabled);
      if (enabled) {
        const active = await credentialStore.getActiveAccount();
        await tailcat.syncAccount(active).catch(() => undefined);
      }
      hostBridge.restartStreams();
      return tailcat.getStatus() ?? next;
    },
  );

  tailcat.setOnReady(() => {
    hostBridge.restartStreams();
  });

  await pluginHost.reload();
  await tailcat.start();
  void credentialStore
    .getActiveAccount()
    .then((active) => tailcat.syncAccount(active))
    .catch(() => undefined);

  // Multi-display bounds clamping via screen.getAllDisplays() on restore.
  const savedThemeSource = runtimeSettingsStore.getThemeSource();
  if (savedThemeSource) {
    nativeTheme.themeSource = savedThemeSource;
  }
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const bounds = await windowStateStore.load(displays);
  const chromeOpts = buildFramelessChromeOptions(desktopPlatform(), nativeTheme.shouldUseDarkColors);

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 520,
    minHeight: 480,
    show: false,
    title: 'RokBot',
    icon: windowIcon.isEmpty() ? undefined : windowIcon,
    ...chromeOpts,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: runtimeSettingsStore.get().spellCheckEnabled,
    },
  });

  mainWindow.webContents.session.setSpellCheckerEnabled(runtimeSettingsStore.get().spellCheckEnabled);

  // Strip X-Frame-Options for active Host / Tailcat /vnc/* subFrames.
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
          const tailcatLocal = tailcat.getLocalBaseUrl();
          const tailcatOrigin = tailcatLocal ? new URL(tailcatLocal).origin : null;
          const originAllowed = target.origin === gatewayOrigin || (tailcatOrigin !== null && target.origin === tailcatOrigin);
          if (!originAllowed || !target.pathname.startsWith('/vnc/')) {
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

  // Rewrite Origin header for /local/voice/ WebSockets so Legacy Host accepts Electron desktop connections
  // (host/server/voice.mjs allows `file://` or `null` for desktop platform, rejecting `rokbot-app://app` with 403).
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ['ws://*/*', 'wss://*/*', 'http://*/*', 'https://*/*'] },
    (details, callback) => {
      try {
        const parsed = new URL(details.url);
        if (parsed.pathname.includes('/local/voice/')) {
          const requestHeaders = { ...details.requestHeaders };
          for (const key of Object.keys(requestHeaders)) {
            if (key.toLowerCase() === 'origin') {
              requestHeaders[key] = 'file://';
            }
          }
          callback({ requestHeaders });
          return;
        }
      } catch {
        // ignore invalid URL
      }
      callback({ requestHeaders: details.requestHeaders });
    },
  );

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
  attachWindowNavigationAndState(mainWindow);

  mainWindow.on('focus', () => {
    if (blurIdleTimer) {
      clearTimeout(blurIdleTimer);
      blurIdleTimer = null;
    }
    hostBridge.setForeground(true);
    notificationDecider.setWindowFocused(true);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, true);
  });

  mainWindow.on('blur', () => {
    hostBridge.setForeground(false);
    notificationDecider.setWindowFocused(false);
    mainWindow?.webContents.send(IPC.WINDOW_FOCUS_CHANGED, false);
    // Debounced idle guard: do not trigger update relaunch when switching to Spotlight/Popout/dialogs.
    if (blurIdleTimer) clearTimeout(blurIdleTimer);
    blurIdleTimer = setTimeout(() => {
      blurIdleTimer = null;
      const anyFocused = BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.isFocused());
      if (!anyFocused) {
        void updater.onAppIdle().catch(() => undefined);
      }
    }, 1500);
    blurIdleTimer.unref?.();
  });

  // Tray residency: closing the window hides to tray unless quitting (disabled in smoke mode).
  mainWindow.on('close', (event) => {
    persistBounds();
    if (!isQuitting && !isHeadlessSmoke && trayController) {
      event.preventDefault();
      mainWindow?.hide();
    }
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

  const triggerCheckForUpdates = () => {
    const state = updater.getState();
    if (state.status === 'downloaded') {
      void updater.quitAndInstall();
    } else if (state.available && state.downloadUrl) {
      void updater.downloadUpdate();
    } else {
      void updater.checkForUpdates();
    }
  };

  if (!isHeadlessSmoke) {
    trayController = createTrayController({
      iconPath: resolveIconAsset(assetsDir, process.platform === 'darwin' ? 'trayTemplate.png' : 'rokbot-icon-64.png'),
      attentionIconPath: process.platform === 'darwin' ? resolveIconAsset(assetsDir, 'trayAttentionTemplate.png') : undefined,
      updatingIconPath: process.platform === 'darwin' ? resolveIconAsset(assetsDir, 'trayUpdatingTemplate.png') : undefined,
      onShowWindow: showAndFocusMainWindow,
      onToggleSpotlight: () => {
        void toggleSpotlight().catch(() => undefined);
      },
      onCheckForUpdates: triggerCheckForUpdates,
      onMenuCommand: emitMenuCommand,
      onOpenAgent: openAgentInMainWindow,
      onOpenHostAdmin: () => {
        void openHostAdminConsole().catch(() => undefined);
      },
      onCuaEmergencyStop: triggerCuaEmergencyStop,
      onQuit: quitApp,
    });
    if (process.platform === 'darwin' && app.dock?.setMenu) {
      dockMenuSyncedRef = () => {
        app.dock?.setMenu(
          Menu.buildFromTemplate(
            buildDockMenuTemplate({
              onShowWindow: showAndFocusMainWindow,
              onToggleSpotlight: () => {
                void toggleSpotlight().catch(() => undefined);
              },
              onMenuCommand: emitMenuCommand,
              onOpenAgent: openAgentInMainWindow,
              onOpenHostAdmin: () => {
                void openHostAdminConsole().catch(() => undefined);
              },
              attentionBots: currentAttentionBots,
            }),
          ),
        );
      };
      dockMenuSyncedRef();
    }
    syncTrayStatus();

    try {
      globalShortcut.register('CmdOrCtrl+Shift+.', triggerCuaEmergencyStop);
    } catch {
      // ignore if shortcut already bound by OS
    }
    try {
      globalShortcut.register('CmdOrCtrl+Shift+Space', () => {
        void toggleSpotlight().catch(() => undefined);
      });
    } catch {
      // ignore if shortcut already bound by OS
    }

    // Start 3600s (1h) periodic update check interval.
    updater.startPeriodicChecks(UPDATE_CHECK_INTERVAL_MS);
  }

  installApplicationMenu(
    emitMenuCommand,
    quitApp,
    triggerCuaEmergencyStop,
    () => {
      void openHostAdminConsole().catch(() => undefined);
    },
    () => {
      void toggleSpotlight().catch(() => undefined);
    },
    triggerCheckForUpdates,
  );

  // Wake SSE/daemon connections immediately on system resume or screen unlock.
  const handlePowerWake = () => {
    broadcastToAllRenderers(IPC.POWER_RESUME);
    hostBridge.restartStreams();
    void credentialStore.getActiveAccount().then(async (acc) => {
      if (acc && (await localPermissions.getPermission()) !== 'never') {
        void cuaRelay.registerNow().catch(() => undefined);
      }
    });
  };
  try {
    powerMonitor.on('resume', handlePowerWake);
    powerMonitor.on('unlock-screen', handlePowerWake);
  } catch {
    // ignore in headless/non-supported test environments
  }

  mainWindow.once('ready-to-show', () => {
    if (!isHeadlessSmoke) {
      mainWindow?.show();
    }
  });

  if (isHeadlessSmoke) {
    mainWindow.webContents.once('did-fail-load', (_e, code, desc) => {
      console.error(`[headless-smoke] did-fail-load (${code}): ${desc}`);
      process.exitCode = 1;
      isQuitting = true;
      app.quit();
    });
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void (async () => {
          try {
            if (!mainWindow || mainWindow.isDestroyed()) {
              throw new Error('MainWindow destroyed before smoke check');
            }
            const res = (await mainWindow.webContents.executeJavaScript(`(() => {
              const bridgeOk = Boolean(window.rokbot && window.rokbot.version === 1);
              const rootEl = document.getElementById('root');
              const rootChildren = rootEl ? rootEl.childElementCount : 0;
              const isStub = Boolean(document.getElementById('app') && document.body?.textContent?.includes('RokBot Desktop Shell'));
              return { bridgeOk, rootChildren, isStub, url: window.location.href };
            })()`)) as { bridgeOk: boolean; rootChildren: number; isStub: boolean; url: string };
            if (!res.bridgeOk) {
              throw new Error(`window.rokbot bridge missing or invalid: ${JSON.stringify(res)}`);
            }
            if (res.isStub || res.rootChildren === 0) {
              throw new Error(`Renderer DOM check failed (expected mounted #root): ${JSON.stringify(res)}`);
            }
            console.log(`[headless-smoke] Verified bridge v1 + mounted #root (${res.rootChildren} nodes) at ${res.url}`);
          } catch (err) {
            console.error('[headless-smoke] Verification failed:', err);
            process.exitCode = 1;
          } finally {
            isQuitting = true;
            app.quit();
          }
        })();
      }, 450);
    });
  }

  await mainWindow.loadURL(resolveBaseAppUrl());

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
    if (blurIdleTimer) {
      clearTimeout(blurIdleTimer);
      blurIdleTimer = null;
    }
    updater.stopPeriodicChecks();
    cuaRelay.stop();
    hostBridge.stopAllStreams();
    void pluginHost.closeAll();
    void tailcat.stop();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (isHeadlessSmoke || process.platform !== 'darwin' || !trayController) {
      app.quit();
    }
  });
}

void main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('RokBot desktop startup error:', err);
  app.exit(1);
});
