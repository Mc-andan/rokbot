/**
 * RokBot desktop bridge — synced with desktop-app/src/shared/desktop-bridge.ts.
 */

export const DESKTOP_BRIDGE_VERSION = 1 as const;

export type Unsub = () => void;
export type DesktopPlatform = 'darwin' | 'win32' | 'linux';
export type SoundName =
  | 'ping-1-open-blip'
  | 'ping-2-tick'
  | 'ping-3-double-tick'
  | 'ping-4-chime-a'
  | 'ping-5-chime-b';

export interface DesktopAccount {
  id: string;
  gatewayUrl: string;
  deviceId: string;
  label: string;
  user?: { id: string; username: string; displayName: string; role: 'admin' | 'member' } | null;
  adminTrusted?: boolean;
  active: boolean;
  pairedAt: number;
}

export interface DesktopPairRequest {
  gatewayUrl: string;
  username?: string;
  password: string;
  deviceName?: string;
}

export interface HostRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseType?: 'auto' | 'json' | 'text' | 'base64';
}

export interface HostResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
  bodyEncoding: 'json' | 'text' | 'base64';
}

export interface HostRpcError {
  status: number;
  message: string;
  body?: unknown;
}

export interface HostEvent {
  id?: string;
  channel?: string;
  event?: string;
  payload: unknown;
}

export interface HostConnectionState {
  stream: 'events' | 'notifications';
  state: 'connecting' | 'open' | 'closed';
  retryInMs?: number;
}

export type DesktopDeepLink =
  | { kind: 'agent'; agentId: string }
  | { kind: 'settings'; anchor: string; query: Record<string, string> }
  | {
      kind: 'connect';
      url: string;
      username?: string;
      password?: string;
      auto?: boolean;
      tab?: string;
      theme?: 'light' | 'dark';
    };

export type DesktopMenuCommand =
  | 'new-bot'
  | 'new-group'
  | 'search'
  | 'prev-chat'
  | 'next-chat'
  | 'stop-run'
  | 'cua-emergency-stop'
  | 'settings'
  | 'toggle-right-panel';

export interface DesktopUpdateInfo {
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
  downloadUrl?: string;
}

export interface CuaDisplayDescriptor {
  id: string;
  name?: string;
  width: number;
  height: number;
  scaleFactor: number;
  x: number;
  y: number;
  isPrimary: boolean;
}

export interface CuaPermissionsDescriptor {
  accessibility: 'granted' | 'denied' | 'not-determined' | 'unsupported';
  screenRecording: 'granted' | 'denied' | 'not-determined' | 'unsupported';
  canPrompt: boolean;
}

export interface CuaActionLogEntry {
  id: string;
  action: string;
  timestampMs: number;
  ok: boolean;
  durationMs: number;
  summary?: string;
  error?: string | null;
}

export interface CuaDriverSnapshot {
  pluginId: 'cua-driver';
  enabled: boolean;
  available: boolean;
  running: boolean;
  emergencyStopped: boolean;
  platform: DesktopPlatform;
  machineId: string;
  version: string;
  capabilities: string[];
  permissions: CuaPermissionsDescriptor;
  displays: CuaDisplayDescriptor[];
  actionLogCount: number;
  updatedAtMs: number;
}

export interface DesktopCuaBridge {
  status(): Promise<CuaDriverSnapshot>;
  setEnabled(enabled: boolean): Promise<CuaDriverSnapshot>;
  displays(): Promise<CuaDisplayDescriptor[]>;
  permissions(): Promise<CuaPermissionsDescriptor>;
  openPermissionSettings(kind: 'screenRecording' | 'accessibility'): Promise<boolean>;
  execute(actionOrTool: string, args?: Record<string, unknown>): Promise<Record<string, unknown>>;
  screenshot(opts?: {
    displayId?: string;
    format?: 'png' | 'jpeg';
    quality?: number;
  }): Promise<Record<string, unknown>>;
  uiTree(opts?: { maxDepth?: number; maxNodes?: number }): Promise<Record<string, unknown>>;
  actionLog(): Promise<CuaActionLogEntry[]>;
  emergencyStop(reason?: string): Promise<CuaDriverSnapshot>;
  resetEmergencyStop(): Promise<CuaDriverSnapshot>;
  onStatusChanged(cb: (status: CuaDriverSnapshot) => void): Unsub;
}

export interface RokBotDesktopBridge {
  readonly version: typeof DESKTOP_BRIDGE_VERSION;
  readonly platform: DesktopPlatform;

  app: {
    info(): Promise<{ version: string; platform: string; arch: string; locale: string }>;
    checkForUpdates(): Promise<DesktopUpdateInfo>;
    installUpdate?(): Promise<void>;
    openExternal(url: string): Promise<void>;
  };

  accounts: {
    list(): Promise<DesktopAccount[]>;
    active(): Promise<DesktopAccount | null>;
    pair(req: DesktopPairRequest): Promise<DesktopAccount>;
    switchTo(id: string): Promise<DesktopAccount>;
    remove(id: string): Promise<void>;
    onChanged(cb: (active: DesktopAccount | null) => void): Unsub;
  };

  host: {
    request(req: HostRequest): Promise<HostResponse>;
    rpc<T = unknown>(method: string, args?: unknown): Promise<T>;
    events(stream: 'events' | 'notifications', cb: (e: HostEvent) => void, opts?: { channels?: string[] }): Unsub;
    onConnection(cb: (s: HostConnectionState) => void): Unsub;
    assetUrl(path: string): string;
    resolveVncUrl?(path: string): Promise<string>;
  };

  notify: {
    show(n: { title: string; body?: string; agentId?: string; sound?: SoundName | null; silent?: boolean }): Promise<void>;
    playSound(name: SoundName): Promise<void>;
    setBadge(count: number): Promise<void>;
  };

  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    onFocus(cb: (focused: boolean) => void): Unsub;
    setThemeSource?(source: 'light' | 'dark' | 'system'): void;
  };

  navigation: {
    onDeepLink(cb: (l: DesktopDeepLink) => void): Unsub;
    consumePendingDeepLink?(): Promise<DesktopDeepLink | null>;
    onMenuCommand(cb: (c: DesktopMenuCommand) => void): Unsub;
  };

  files: {
    save(req: { defaultName: string; dataBase64: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null>;
  };

  exec: {
    run(r: { command: string; args?: string[]; cwd?: string; timeoutMs?: number }): Promise<{
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
      truncated: boolean;
    }>;
  };

  plugins: {
    list(): Promise<unknown[]>;
    callTool(pluginId: string, tool: string, input: unknown): Promise<unknown>;
    runAction(pluginId: string, actionId: string, payload?: unknown): Promise<unknown>;
  };

  cua?: DesktopCuaBridge;

  codex: {
    status(): Promise<{ available: boolean; path?: string; version?: string }>;
  };

  canvas: {
    urlFor(agentId: string, canvasId: string): string;
  };
}

declare global {
  interface Window {
    rokbot?: RokBotDesktopBridge;
  }
}

export function getDesktopBridge(): RokBotDesktopBridge | null {
  if (typeof window === 'undefined') return null;
  const b = window.rokbot;
  if (!b || typeof b !== 'object' || b.version !== DESKTOP_BRIDGE_VERSION) return null;
  return b;
}
