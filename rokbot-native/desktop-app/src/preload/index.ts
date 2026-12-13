import { contextBridge, ipcRenderer } from 'electron';
import {
  DESKTOP_BRIDGE_VERSION,
  type CuaDriverSnapshot,
  type DesktopAccount,
  type DesktopDeepLink,
  type DesktopMenuCommand,
  type DesktopPlatform,
  type HostConnectionState,
  type HostEvent,
  type RokBotDesktopBridge,
  type SoundName,
  type Unsub,
} from '../shared/desktop-bridge.js';
import { IPC } from '../shared/ipc-channels.js';

type StreamKind = 'events' | 'notifications';

let cachedActiveAccountId: string | null = null;
try {
  const initial = ipcRenderer.sendSync(IPC.ACCOUNTS_ACTIVE_ID_SYNC) as unknown;
  cachedActiveAccountId = typeof initial === 'string' ? initial : null;
} catch {
  cachedActiveAccountId = null;
}

const accountListeners = new Set<(active: DesktopAccount | null) => void>();
const streamListeners: Record<StreamKind, Set<(e: HostEvent) => void>> = {
  events: new Set(),
  notifications: new Set(),
};
const connListeners = new Set<(s: HostConnectionState) => void>();
const focusListeners = new Set<(focused: boolean) => void>();
const deepLinkListeners = new Set<(l: DesktopDeepLink) => void>();
const menuListeners = new Set<(c: DesktopMenuCommand) => void>();
const cuaStatusListeners = new Set<(s: CuaDriverSnapshot) => void>();

// Play notification sounds via WebAudio in the renderer context using WAV bytes from main.
let sharedAudioCtx: AudioContext | null = null;
async function playBase64Wav(base64: string): Promise<void> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    await sharedAudioCtx.resume().catch(() => {});
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const decoded = await sharedAudioCtx.decodeAudioData(bytes.buffer.slice(0));
  const src = sharedAudioCtx.createBufferSource();
  src.buffer = decoded;
  src.connect(sharedAudioCtx.destination);
  src.start();
}

ipcRenderer.on(IPC.ACCOUNTS_CHANGED, (_event, active: DesktopAccount | null) => {
  cachedActiveAccountId = active?.id ?? null;
  for (const cb of accountListeners) cb(active);
});

ipcRenderer.on(IPC.HOST_STREAM_EVENT, (_event, payload: { stream: StreamKind; event: HostEvent }) => {
  const set = streamListeners[payload.stream];
  if (!set) return;
  for (const cb of set) cb(payload.event);
});

ipcRenderer.on(IPC.HOST_CONNECTION_STATE, (_event, state: HostConnectionState) => {
  for (const cb of connListeners) cb(state);
});

ipcRenderer.on(IPC.WINDOW_FOCUS_CHANGED, (_event, focused: boolean) => {
  for (const cb of focusListeners) cb(focused);
});

ipcRenderer.on(IPC.NAV_DEEP_LINK, (_event, link: DesktopDeepLink) => {
  for (const cb of deepLinkListeners) cb(link);
});

ipcRenderer.on(IPC.NAV_MENU_COMMAND, (_event, cmd: DesktopMenuCommand) => {
  for (const cb of menuListeners) cb(cmd);
});

ipcRenderer.on(IPC.CUA_STATUS_CHANGED, (_event, status: CuaDriverSnapshot) => {
  for (const cb of cuaStatusListeners) cb(status);
});

ipcRenderer.on(IPC.NOTIFY_SOUND_RENDERER_PLAY, (_event, base64: string) => {
  void playBase64Wav(base64).catch(() => {});
});

function addListener<T>(set: Set<T>, cb: T): Unsub {
  set.add(cb);
  return () => {
    set.delete(cb);
  };
}

const platform: DesktopPlatform =
  process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'win32' : 'linux';

const bridge: RokBotDesktopBridge = {
  version: DESKTOP_BRIDGE_VERSION,
  platform,

  app: {
    info: () => ipcRenderer.invoke(IPC.APP_INFO),
    checkForUpdates: () => ipcRenderer.invoke(IPC.APP_CHECK_UPDATES),
    installUpdate: () => ipcRenderer.invoke(IPC.APP_INSTALL_UPDATE),
    getUpdatePreferences: () => ipcRenderer.invoke(IPC.APP_GET_UPDATE_PREFS),
    setUpdatePreferences: (patch) => ipcRenderer.invoke(IPC.APP_SET_UPDATE_PREFS, patch),
    dismissUpdateRestart: () => ipcRenderer.invoke(IPC.APP_DISMISS_UPDATE_RESTART),
    quitAndInstallUpdate: () => ipcRenderer.invoke(IPC.APP_QUIT_AND_INSTALL_UPDATE),
    getRuntimePreferences: () => ipcRenderer.invoke(IPC.APP_GET_RUNTIME_PREFS),
    setSpellCheckEnabled: (enabled) => ipcRenderer.invoke(IPC.APP_SET_SPELLCHECK, enabled),
    setHardwareAccelerationEnabled: (enabled) => ipcRenderer.invoke(IPC.APP_SET_HW_ACCEL, enabled),
    relaunchDesktop: () => ipcRenderer.invoke(IPC.APP_RELAUNCH),
    openHostAdmin: () => ipcRenderer.invoke(IPC.APP_OPEN_HOST_ADMIN),
    openExternal: (url) => ipcRenderer.invoke(IPC.APP_OPEN_EXTERNAL, url),
  },

  accounts: {
    list: () => ipcRenderer.invoke(IPC.ACCOUNTS_LIST),
    active: () => ipcRenderer.invoke(IPC.ACCOUNTS_ACTIVE),
    pair: async (req) => {
      const account = (await ipcRenderer.invoke(IPC.ACCOUNTS_PAIR, req)) as DesktopAccount;
      cachedActiveAccountId = account.id;
      return account;
    },
    switchTo: async (id) => {
      const account = (await ipcRenderer.invoke(IPC.ACCOUNTS_SWITCH, id)) as DesktopAccount;
      cachedActiveAccountId = account.id;
      return account;
    },
    remove: (id) => ipcRenderer.invoke(IPC.ACCOUNTS_REMOVE, id),
    onChanged: (cb) => addListener(accountListeners, cb),
  },

  host: {
    request: (req) => ipcRenderer.invoke(IPC.HOST_REQUEST, req),
    abort: (requestId) => ipcRenderer.invoke(IPC.HOST_ABORT, requestId),
    runNetworkDiagnostics: () => ipcRenderer.invoke(IPC.HOST_NETWORK_DIAGNOSTICS),
    rpc: (method, args) => ipcRenderer.invoke(IPC.HOST_RPC, method, args),
    events: (stream, cb, opts) => {
      const set = streamListeners[stream];
      set.add(cb);
      void ipcRenderer.invoke(IPC.HOST_STREAM_SUBSCRIBE, { stream, channels: opts?.channels });
      return () => {
        set.delete(cb);
        if (set.size === 0) {
          void ipcRenderer.invoke(IPC.HOST_STREAM_UNSUBSCRIBE, { stream });
        }
      };
    },
    onConnection: (cb) => addListener(connListeners, cb),
    assetUrl: (rawPath) => {
      const accountHost = cachedActiveAccountId || 'active';
      const cleaned = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
      return `rokbot-host://${accountHost}${cleaned}`;
    },
    resolveVncUrl: (rawPath) => ipcRenderer.invoke(IPC.HOST_RESOLVE_VNC_URL, rawPath),
  },

  notify: {
    show: (n) => ipcRenderer.invoke(IPC.NOTIFY_SHOW, n),
    playSound: async (name: SoundName) => {
      const b64 = (await ipcRenderer.invoke(IPC.NOTIFY_PLAY_SOUND, name)) as string;
      if (b64) {
        await playBase64Wav(b64).catch(() => {});
      }
    },
    setBadge: (count) => ipcRenderer.invoke(IPC.NOTIFY_SET_BADGE, count),
    getPreferences: () => ipcRenderer.invoke(IPC.NOTIFY_GET_PREFS),
    setPreferences: (patch) => ipcRenderer.invoke(IPC.NOTIFY_SET_PREFS, patch),
    getPermission: () => ipcRenderer.invoke(IPC.NOTIFY_GET_PERMISSION),
    requestPermission: () => ipcRenderer.invoke(IPC.NOTIFY_REQUEST_PERMISSION),
    openSettings: () => ipcRenderer.invoke(IPC.NOTIFY_OPEN_SETTINGS),
  },

  window: {
    minimize: () => ipcRenderer.send(IPC.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.send(IPC.WINDOW_TOGGLE_MAXIMIZE),
    close: () => ipcRenderer.send(IPC.WINDOW_CLOSE),
    onFocus: (cb) => addListener(focusListeners, cb),
    setThemeSource: (source) => ipcRenderer.send(IPC.WINDOW_SET_THEME_SOURCE, source),
    setTitleBarOverlayTone: (tone) => ipcRenderer.send(IPC.WINDOW_SET_TITLEBAR_OVERLAY_TONE, tone),
    setViewingAgent: (agentId) => ipcRenderer.send(IPC.WINDOW_SET_VIEWING_AGENT, agentId),
  },

  navigation: {
    onDeepLink: (cb) => addListener(deepLinkListeners, cb),
    consumePendingDeepLink: () => ipcRenderer.invoke(IPC.NAV_CONSUME_DEEP_LINK),
    onMenuCommand: (cb) => addListener(menuListeners, cb),
  },

  files: {
    save: (req) => ipcRenderer.invoke(IPC.FILES_SAVE, req),
  },

  exec: {
    run: (r) => ipcRenderer.invoke(IPC.EXEC_RUN, r),
    getLocalToolPermission: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_GET_PERMISSION),
    setLocalToolPermission: (mode) => ipcRenderer.invoke(IPC.LOCAL_TOOL_SET_PERMISSION, mode),
    recordLocalToolApproval: (input) => ipcRenderer.invoke(IPC.LOCAL_TOOL_RECORD_APPROVAL, input),
    clearLocalToolApprovals: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_CLEAR_APPROVALS),
    listStandingGrants: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_LIST_STANDING_GRANTS),
  },

  getLocalToolPermission: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_GET_PERMISSION),
  setLocalToolPermission: (mode) => ipcRenderer.invoke(IPC.LOCAL_TOOL_SET_PERMISSION, mode),
  recordLocalToolApproval: (input) => ipcRenderer.invoke(IPC.LOCAL_TOOL_RECORD_APPROVAL, input),
  clearLocalToolApprovals: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_CLEAR_APPROVALS),
  listStandingGrants: () => ipcRenderer.invoke(IPC.LOCAL_TOOL_LIST_STANDING_GRANTS),

  plugins: {
    list: () => ipcRenderer.invoke(IPC.PLUGINS_LIST),
    callTool: (pluginId, tool, input) => ipcRenderer.invoke(IPC.PLUGINS_CALL_TOOL, pluginId, tool, input),
    runAction: (pluginId, actionId, payload) => ipcRenderer.invoke(IPC.PLUGINS_RUN_ACTION, pluginId, actionId, payload),
  },

  cua: {
    status: () => ipcRenderer.invoke(IPC.CUA_STATUS),
    setEnabled: (enabled) => ipcRenderer.invoke(IPC.CUA_SET_ENABLED, enabled),
    displays: () => ipcRenderer.invoke(IPC.CUA_DISPLAYS),
    permissions: () => ipcRenderer.invoke(IPC.CUA_PERMISSIONS),
    openPermissionSettings: (kind) => ipcRenderer.invoke(IPC.CUA_OPEN_PERMISSION_SETTINGS, kind),
    execute: (actionOrTool, args) => ipcRenderer.invoke(IPC.CUA_EXECUTE, actionOrTool, args),
    screenshot: (opts) => ipcRenderer.invoke(IPC.CUA_SCREENSHOT, opts),
    uiTree: (opts) => ipcRenderer.invoke(IPC.CUA_UI_TREE, opts),
    actionLog: () => ipcRenderer.invoke(IPC.CUA_ACTION_LOG),
    emergencyStop: (reason) => ipcRenderer.invoke(IPC.CUA_EMERGENCY_STOP, reason),
    resetEmergencyStop: () => ipcRenderer.invoke(IPC.CUA_RESET_EMERGENCY_STOP),
    onStatusChanged: (cb) => addListener(cuaStatusListeners, cb),
  },

  codex: {
    status: () => ipcRenderer.invoke(IPC.CODEX_STATUS),
  },

  canvas: {
    urlFor: (agentId, canvasId) => `rokbot-canvas://${encodeURIComponent(agentId)}/${encodeURIComponent(canvasId)}/index.html`,
  },
};

contextBridge.exposeInMainWorld('rokbot', bridge);
