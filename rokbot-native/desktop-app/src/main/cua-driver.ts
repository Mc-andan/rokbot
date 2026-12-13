import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CuaActionLogEntry,
  CuaDisplayDescriptor,
  CuaDriverSnapshot,
  CuaPermissionsDescriptor,
  DesktopPlatform,
} from '../shared/desktop-bridge.js';
import type { CredentialStore } from './credential-store.js';
import type { HostBridge } from './host-bridge.js';
import { MUTATING_CUA_ACTIONS, type LocalPermissionStore } from './local-permissions.js';

const execFileAsync = promisify(execFile);

export const CUA_PLUGIN_ID = 'cua-driver' as const;
export const CUA_CAPABILITIES = [
  'cua',
  'screen',
  'input',
  'accessibility',
  'clipboard',
  'windows',
] as const;

export const CUA_TOOL_NAMES = [
  'cua_displays',
  'cua_active_window',
  'cua_list_windows',
  'cua_focus_window',
  'cua_launch_app',
  'cua_screenshot',
  'cua_permissions',
  'cua_ui_tree',
  'cua_mouse_move',
  'cua_click',
  'cua_drag',
  'cua_scroll',
  'cua_type_text',
  'cua_hotkey',
  'cua_clipboard_read',
  'cua_clipboard_write',
  'cua_wait',
] as const;

export interface CuaWindowDescriptor {
  id: string;
  title: string;
  appName: string;
  pid?: number;
  bounds: { x: number; y: number; width: number; height: number };
  isFocused: boolean;
  isMinimized: boolean;
}

export interface CuaUiNode {
  role: string;
  title?: string;
  value?: string;
  bounds?: { x: number; y: number; width: number; height: number };
  children?: CuaUiNode[];
}

export interface CuaScreenshotResult {
  ok: boolean;
  action: 'screenshot';
  screenshotBase64: string;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  scaleFactor: number;
  displayId: string;
  durationMs: number;
}

export interface CuaPlatformAdapter {
  platform: DesktopPlatform;
  getDisplays(): Promise<CuaDisplayDescriptor[]> | CuaDisplayDescriptor[];
  getPermissions(): Promise<CuaPermissionsDescriptor> | CuaPermissionsDescriptor;
  openPermissionSettings(kind: 'screenRecording' | 'accessibility'): Promise<boolean>;
  captureScreen(opts: {
    display?: CuaDisplayDescriptor;
    format: 'png' | 'jpeg';
    quality: number;
  }): Promise<{ base64: string; width: number; height: number; mimeType: 'image/png' | 'image/jpeg' }>;
  getActiveWindow(): Promise<CuaWindowDescriptor | null>;
  listWindows(): Promise<CuaWindowDescriptor[]>;
  focusWindow(target: { windowId?: string; appName?: string; title?: string }): Promise<boolean>;
  launchApp(target: { appName?: string; path?: string; args?: string[] }): Promise<{ launched: boolean; appName?: string }>;
  getUiTree(opts: { maxDepth: number; maxNodes: number }): Promise<{ appName: string; windowTitle: string; nodes: CuaUiNode[] }>;
  mouseMove(x: number, y: number): Promise<void>;
  mouseClick(x: number, y: number, button: 'left' | 'right' | 'middle', clickCount: 1 | 2 | 3): Promise<void>;
  mouseDrag(fromX: number, fromY: number, toX: number, toY: number, button: 'left' | 'right', durationMs: number): Promise<void>;
  mouseScroll(x: number, y: number, deltaX: number, deltaY: number): Promise<void>;
  typeText(text: string, delayMs: number): Promise<void>;
  hotkey(keys: string[]): Promise<void>;
  clipboardRead(): Promise<string>;
  clipboardWrite(text: string): Promise<void>;
}

export interface CuaDriverOptions {
  platform?: DesktopPlatform;
  machineId?: string;
  version?: string;
  enabled?: boolean;
  maxActionLog?: number;
  maxTextLength?: number;
  adapter?: CuaPlatformAdapter;
  permissionStore?: LocalPermissionStore;
  onStatusChange?: (snapshot: CuaDriverSnapshot) => void;
}

const DEFAULT_DISPLAY: CuaDisplayDescriptor = {
  id: 'display-1',
  name: 'Primary Display',
  width: 1440,
  height: 900,
  scaleFactor: 1,
  x: 0,
  y: 0,
  isPrimary: true,
};

const BLOCKED_HOTKEY_COMBOS = new Set([
  'cmd+q',
  'meta+q',
  'alt+f4',
  'ctrl+alt+delete',
  'ctrl+alt+del',
]);

async function runExecFile(
  file: string,
  args: string[],
  timeoutMs = 8000,
): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync(file, args, {
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
  });
  return { stdout: String(stdout ?? ''), stderr: String(stderr ?? '') };
}

function normalizeHotkeyCombo(keys: string[]): string {
  return keys
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .map((k) => (k === 'command' || k === 'super' ? 'cmd' : k === 'control' ? 'ctrl' : k))
    .join('+');
}

function normalizeActionName(raw: string): string {
  let clean = raw.trim().toLowerCase();
  if (clean.startsWith('plg_cua_driver_')) {
    clean = clean.slice('plg_cua_driver_'.length);
  }
  const map: Record<string, string> = {
    displays: 'cua_displays',
    cua_displays: 'cua_displays',
    active_window: 'cua_active_window',
    cua_active_window: 'cua_active_window',
    list_windows: 'cua_list_windows',
    cua_list_windows: 'cua_list_windows',
    focus_window: 'cua_focus_window',
    cua_focus_window: 'cua_focus_window',
    launch_app: 'cua_launch_app',
    cua_launch_app: 'cua_launch_app',
    screenshot: 'cua_screenshot',
    cua_screenshot: 'cua_screenshot',
    permissions: 'cua_permissions',
    cua_permissions: 'cua_permissions',
    ui_tree: 'cua_ui_tree',
    cua_ui_tree: 'cua_ui_tree',
    move: 'cua_mouse_move',
    mouse_move: 'cua_mouse_move',
    cua_mouse_move: 'cua_mouse_move',
    click: 'cua_click',
    cua_click: 'cua_click',
    drag: 'cua_drag',
    cua_drag: 'cua_drag',
    scroll: 'cua_scroll',
    cua_scroll: 'cua_scroll',
    type: 'cua_type_text',
    type_text: 'cua_type_text',
    cua_type_text: 'cua_type_text',
    key: 'cua_hotkey',
    hotkey: 'cua_hotkey',
    cua_hotkey: 'cua_hotkey',
    clipboard_read: 'cua_clipboard_read',
    cua_clipboard_read: 'cua_clipboard_read',
    clipboard_write: 'cua_clipboard_write',
    cua_clipboard_write: 'cua_clipboard_write',
    wait: 'cua_wait',
    cua_wait: 'cua_wait',
  };
  return map[clean] ?? clean;
}

export class CuaDriver {
  readonly pluginId = CUA_PLUGIN_ID;
  private readonly platform: DesktopPlatform;
  private readonly machineId: string;
  private readonly version: string;
  private readonly maxActionLog: number;
  private readonly maxTextLength: number;
  private readonly adapter: CuaPlatformAdapter;
  private readonly permissionStore?: LocalPermissionStore;
  private readonly onStatusChange?: (snapshot: CuaDriverSnapshot) => void;

  private enabled: boolean;
  private emergencyStopped = false;
  private runningCount = 0;
  private updatedAtMs = Date.now();
  private readonly logs: CuaActionLogEntry[] = [];
  private activeAbortControllers = new Set<AbortController>();

  constructor(options: CuaDriverOptions = {}) {
    this.platform =
      options.platform ??
      (process.platform === 'darwin' ? 'darwin' : process.platform === 'win32' ? 'win32' : 'linux');
    this.machineId = options.machineId ?? os.hostname() ?? 'desktop-local';
    this.version = options.version ?? '0.1.1';
    this.enabled = options.enabled ?? true;
    this.maxActionLog = Math.max(10, options.maxActionLog ?? 200);
    this.maxTextLength = Math.max(64, options.maxTextLength ?? 10_000);
    this.onStatusChange = options.onStatusChange;
    this.permissionStore = options.permissionStore;
    this.adapter = options.adapter ?? createNullSafeAdapter(this.platform);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  async setEnabled(enabled: boolean): Promise<CuaDriverSnapshot> {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.abortInFlight();
    }
    this.updatedAtMs = Date.now();
    const snap = await this.getStatus();
    this.onStatusChange?.(snap);
    return snap;
  }

  async emergencyStop(reason = 'user-requested'): Promise<CuaDriverSnapshot> {
    this.emergencyStopped = true;
    this.abortInFlight();
    this.appendLog({
      id: `cua-${Date.now()}-stop`,
      action: 'emergency_stop',
      timestampMs: Date.now(),
      ok: true,
      durationMs: 0,
      summary: `Emergency stop triggered (${reason})`,
    });
    this.updatedAtMs = Date.now();
    const snap = await this.getStatus();
    this.onStatusChange?.(snap);
    return snap;
  }

  async resetEmergencyStop(): Promise<CuaDriverSnapshot> {
    this.emergencyStopped = false;
    this.updatedAtMs = Date.now();
    const snap = await this.getStatus();
    this.onStatusChange?.(snap);
    return snap;
  }

  getActionLog(): CuaActionLogEntry[] {
    return [...this.logs];
  }

  async getDisplays(): Promise<CuaDisplayDescriptor[]> {
    const list = await this.adapter.getDisplays();
    return list.length > 0 ? list : [DEFAULT_DISPLAY];
  }

  async getPermissions(): Promise<CuaPermissionsDescriptor> {
    return this.adapter.getPermissions();
  }

  async openPermissionSettings(kind: 'screenRecording' | 'accessibility'): Promise<boolean> {
    return this.adapter.openPermissionSettings(kind);
  }

  async getStatus(): Promise<CuaDriverSnapshot> {
    const [displays, permissions] = await Promise.all([
      this.getDisplays().catch(() => [DEFAULT_DISPLAY]),
      this.getPermissions().catch(
        (): CuaPermissionsDescriptor => ({
          accessibility: 'not-determined',
          screenRecording: 'not-determined',
          canPrompt: true,
        }),
      ),
    ]);
    return {
      pluginId: CUA_PLUGIN_ID,
      enabled: this.enabled,
      available: true,
      running: this.runningCount > 0,
      emergencyStopped: this.emergencyStopped,
      platform: this.platform,
      machineId: this.machineId,
      version: this.version,
      capabilities: [...CUA_CAPABILITIES],
      permissions,
      displays,
      actionLogCount: this.logs.length,
      updatedAtMs: this.updatedAtMs,
    };
  }

  listPluginDescriptor() {
    return {
      id: CUA_PLUGIN_ID,
      name: 'CUA 图形驱动 / CUA GUI Driver',
      description: 'Built-in cleanroom desktop screen, accessibility tree, pointer, keyboard & clipboard driver.',
      version: this.version,
      enabled: this.enabled,
      running: !this.emergencyStopped && this.enabled,
      hasUi: false,
      capabilities: [...CUA_CAPABILITIES],
      tools: CUA_TOOL_NAMES.map((name) => ({
        name,
        namespacedName: `plg_cua_driver_${name}`,
        description: `Desktop CUA action ${name}`,
        inputSchema: { type: 'object' },
      })),
    };
  }

  async executeCommand(
    toolOrAction: string,
    rawArgs: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const action = normalizeActionName(toolOrAction);
    const startedAt = Date.now();

    // Read-only status/permission queries are allowed even when emergencyStopped is true.
    const isReadOnlyMeta = action === 'cua_permissions' || action === 'cua_displays';
    if (!this.enabled && !isReadOnlyMeta) {
      throw new Error('CUA driver is disabled');
    }
    if (this.emergencyStopped && !isReadOnlyMeta) {
      throw new Error('CUA driver halted by emergency stop');
    }

    if (this.permissionStore) {
      const appName = typeof rawArgs.appName === 'string' ? rawArgs.appName.trim() : undefined;
      const target =
        appName ||
        (typeof rawArgs.path === 'string' ? rawArgs.path.trim() : undefined) ||
        (typeof rawArgs.title === 'string' ? rawArgs.title.trim() : undefined);
      await this.permissionStore.checkAndConsume({
        tool: action,
        target,
        appName,
        approvalId: typeof rawArgs.approvalId === 'string' ? rawArgs.approvalId : undefined,
        isReadOnlyMeta,
        isMutating: MUTATING_CUA_ACTIONS.has(action),
      });
    }

    const controller = new AbortController();
    this.activeAbortControllers.add(controller);
    this.runningCount += 1;

    try {
      const result = await this.dispatchAction(action, rawArgs, controller.signal);
      const durationMs = Math.max(0, Date.now() - startedAt);
      this.appendLog({
        id: `cua-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
        action,
        timestampMs: startedAt,
        ok: true,
        durationMs,
        summary: summarizeAction(action, rawArgs),
      });
      this.updatedAtMs = Date.now();
      return { ok: true, action, durationMs, ...result };
    } catch (err) {
      const durationMs = Math.max(0, Date.now() - startedAt);
      const message = err instanceof Error ? err.message : String(err);
      this.appendLog({
        id: `cua-${startedAt}-${Math.random().toString(36).slice(2, 7)}`,
        action,
        timestampMs: startedAt,
        ok: false,
        durationMs,
        summary: summarizeAction(action, rawArgs),
        error: message,
      });
      this.updatedAtMs = Date.now();
      throw err;
    } finally {
      this.runningCount = Math.max(0, this.runningCount - 1);
      this.activeAbortControllers.delete(controller);
    }
  }

  private abortInFlight(): void {
    for (const ctrl of this.activeAbortControllers) {
      ctrl.abort();
    }
    this.activeAbortControllers.clear();
  }

  private appendLog(entry: CuaActionLogEntry): void {
    this.logs.push(entry);
    if (this.logs.length > this.maxActionLog) {
      this.logs.splice(0, this.logs.length - this.maxActionLog);
    }
  }

  private async assertValidCoordinates(x: unknown, y: unknown): Promise<{ x: number; y: number }> {
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
      throw new Error(`Invalid pointer coordinates: (${String(x)}, ${String(y)})`);
    }
    const displays = await this.getDisplays();
    const insideAny = displays.some(
      (d) =>
        nx >= d.x - 16 &&
        ny >= d.y - 16 &&
        nx <= d.x + d.width + 16 &&
        ny <= d.y + d.height + 16,
    );
    if (!insideAny) {
      throw new Error(`Pointer coordinates (${nx}, ${ny}) fall outside available display bounds`);
    }
    return { x: Math.round(nx), y: Math.round(ny) };
  }

  private async dispatchAction(
    action: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (signal.aborted) {
      throw new Error('CUA action aborted');
    }

    switch (action) {
      case 'cua_displays': {
        const displays = await this.getDisplays();
        return { displays };
      }

      case 'cua_permissions': {
        const permissions = await this.getPermissions();
        return { permissions };
      }

      case 'cua_active_window': {
        const window = await this.adapter.getActiveWindow();
        return { window };
      }

      case 'cua_list_windows': {
        const windows = await this.adapter.listWindows();
        return { windows };
      }

      case 'cua_focus_window': {
        const windowId = typeof args.windowId === 'string' ? args.windowId : undefined;
        const appName = typeof args.appName === 'string' ? args.appName : undefined;
        const title = typeof args.title === 'string' ? args.title : undefined;
        if (!windowId && !appName && !title) {
          throw new Error('focus_window requires windowId, appName, or title');
        }
        const focused = await this.adapter.focusWindow({ windowId, appName, title });
        return { focused };
      }

      case 'cua_launch_app': {
        const appName = typeof args.appName === 'string' ? args.appName.trim() : undefined;
        const appPath = typeof args.path === 'string' ? args.path.trim() : undefined;
        const launchArgs = Array.isArray(args.args)
          ? args.args.filter((a): a is string => typeof a === 'string')
          : undefined;
        if (!appName && !appPath) {
          throw new Error('launch_app requires appName or path');
        }
        const res = await this.adapter.launchApp({ appName, path: appPath, args: launchArgs });
        return res;
      }

      case 'cua_screenshot': {
        const displays = await this.getDisplays();
        const displayId = typeof args.displayId === 'string' ? args.displayId : undefined;
        const display = (displayId ? displays.find((d) => d.id === displayId) : undefined) ??
          displays.find((d) => d.isPrimary) ??
          displays[0] ??
          DEFAULT_DISPLAY;
        const format = args.format === 'jpeg' ? 'jpeg' : 'png';
        const quality =
          typeof args.quality === 'number' && Number.isFinite(args.quality)
            ? Math.min(100, Math.max(10, Math.round(args.quality)))
            : 90;
        const shot = await this.adapter.captureScreen({ display, format, quality });
        const dataUrl = `data:${shot.mimeType};base64,${shot.base64}`;
        return {
          screenshotBase64: shot.base64,
          dataUrl,
          mimeType: shot.mimeType,
          width: shot.width,
          height: shot.height,
          scaleFactor: display.scaleFactor,
          displayId: display.id,
        };
      }

      case 'cua_ui_tree': {
        const maxDepth =
          typeof args.maxDepth === 'number' && Number.isFinite(args.maxDepth)
            ? Math.min(8, Math.max(1, Math.round(args.maxDepth)))
            : 4;
        const maxNodes =
          typeof args.maxNodes === 'number' && Number.isFinite(args.maxNodes)
            ? Math.min(500, Math.max(10, Math.round(args.maxNodes)))
            : 120;
        const tree = await this.adapter.getUiTree({ maxDepth, maxNodes });
        return tree;
      }

      case 'cua_mouse_move': {
        const { x, y } = await this.assertValidCoordinates(args.x, args.y);
        await this.adapter.mouseMove(x, y);
        return { x, y };
      }

      case 'cua_click': {
        const { x, y } = await this.assertValidCoordinates(args.x, args.y);
        const button =
          args.button === 'right' ? 'right' : args.button === 'middle' ? 'middle' : 'left';
        const clickCountRaw = Number(args.clickCount ?? 1);
        const clickCount: 1 | 2 | 3 = clickCountRaw >= 3 ? 3 : clickCountRaw === 2 ? 2 : 1;
        await this.adapter.mouseClick(x, y, button, clickCount);
        return { x, y, button, clickCount };
      }

      case 'cua_drag': {
        const from = await this.assertValidCoordinates(args.fromX, args.fromY);
        const to = await this.assertValidCoordinates(args.toX, args.toY);
        const button = args.button === 'right' ? 'right' : 'left';
        const durationMs =
          typeof args.durationMs === 'number' && Number.isFinite(args.durationMs)
            ? Math.min(5000, Math.max(0, Math.round(args.durationMs)))
            : 250;
        await this.adapter.mouseDrag(from.x, from.y, to.x, to.y, button, durationMs);
        return { fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, button, durationMs };
      }

      case 'cua_scroll': {
        const { x, y } = await this.assertValidCoordinates(args.x ?? 0, args.y ?? 0);
        const deltaX = Number.isFinite(Number(args.deltaX)) ? Math.round(Number(args.deltaX)) : 0;
        const deltaY = Number.isFinite(Number(args.deltaY)) ? Math.round(Number(args.deltaY)) : -120;
        await this.adapter.mouseScroll(x, y, deltaX, deltaY);
        return { x, y, deltaX, deltaY };
      }

      case 'cua_type_text': {
        const text = typeof args.text === 'string' ? args.text : '';
        if (!text) {
          throw new Error('type_text requires non-empty text');
        }
        if (text.length > this.maxTextLength) {
          throw new Error(`Text length ${text.length} exceeds safety limit (${this.maxTextLength})`);
        }
        const delayMs =
          typeof args.delayMs === 'number' && Number.isFinite(args.delayMs)
            ? Math.min(200, Math.max(0, Math.round(args.delayMs)))
            : 0;
        await this.adapter.typeText(text, delayMs);
        return { typedLength: text.length };
      }

      case 'cua_hotkey': {
        let keys: string[] = [];
        if (Array.isArray(args.keys)) {
          keys = args.keys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0);
        } else if (typeof args.key === 'string' && args.key.trim()) {
          const mods = Array.isArray(args.modifiers)
            ? args.modifiers.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
            : [];
          keys = [...mods, args.key.trim()];
        }
        if (keys.length === 0) {
          throw new Error('hotkey requires non-empty keys');
        }
        const combo = normalizeHotkeyCombo(keys);
        if (BLOCKED_HOTKEY_COMBOS.has(combo) && args.allowDangerous !== true) {
          throw new Error(`Safety guard blocked dangerous hotkey: ${combo}`);
        }
        await this.adapter.hotkey(keys);
        return { keys };
      }

      case 'cua_clipboard_read': {
        const text = await this.adapter.clipboardRead();
        return { text };
      }

      case 'cua_clipboard_write': {
        const text = typeof args.text === 'string' ? args.text : '';
        if (text.length > this.maxTextLength * 10) {
          throw new Error('Clipboard text exceeds safety limit');
        }
        await this.adapter.clipboardWrite(text);
        return { length: text.length };
      }

      case 'cua_wait': {
        const durationMs = Math.min(30_000, Math.max(0, Math.round(Number(args.durationMs ?? 500))));
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          }, durationMs);
          const onAbort = () => {
            clearTimeout(timer);
            reject(new Error('CUA wait aborted by emergency stop'));
          };
          signal.addEventListener('abort', onAbort, { once: true });
        });
        return { waitedMs: durationMs };
      }

      default:
        throw new Error(`Unsupported CUA action: ${action}`);
    }
  }
}

function summarizeAction(action: string, args: Record<string, unknown>): string {
  switch (action) {
    case 'cua_click':
      return `click (${String(args.x)}, ${String(args.y)}) ${String(args.button ?? 'left')}`;
    case 'cua_mouse_move':
      return `move (${String(args.x)}, ${String(args.y)})`;
    case 'cua_type_text':
      return `type ${String(typeof args.text === 'string' ? args.text.length : 0)} chars`;
    case 'cua_hotkey':
      return `hotkey ${Array.isArray(args.keys) ? args.keys.join('+') : String(args.key ?? '')}`;
    case 'cua_screenshot':
      return `screenshot ${String(args.displayId ?? 'primary')}`;
    default:
      return action;
  }
}

export function createNullSafeAdapter(platform: DesktopPlatform = 'darwin'): CuaPlatformAdapter {
  let clip = '';
  return {
    platform,
    getDisplays: () => [DEFAULT_DISPLAY],
    getPermissions: () => ({
      accessibility: 'granted',
      screenRecording: 'granted',
      canPrompt: false,
    }),
    openPermissionSettings: async () => false,
    captureScreen: async ({ display, format }) => ({
      base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      width: display?.width ?? 1440,
      height: display?.height ?? 900,
      mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
    }),
    getActiveWindow: async () => ({
      id: 'win-1',
      title: 'RokBot',
      appName: 'RokBot',
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      isFocused: true,
      isMinimized: false,
    }),
    listWindows: async () => [
      {
        id: 'win-1',
        title: 'RokBot',
        appName: 'RokBot',
        bounds: { x: 0, y: 0, width: 1200, height: 800 },
        isFocused: true,
        isMinimized: false,
      },
    ],
    focusWindow: async () => true,
    launchApp: async ({ appName }) => ({ launched: true, appName }),
    getUiTree: async () => ({ appName: 'RokBot', windowTitle: 'RokBot', nodes: [] }),
    mouseMove: async () => undefined,
    mouseClick: async () => undefined,
    mouseDrag: async () => undefined,
    mouseScroll: async () => undefined,
    typeText: async () => undefined,
    hotkey: async () => undefined,
    clipboardRead: async () => clip,
    clipboardWrite: async (text) => {
      clip = text;
    },
  };
}

export interface ElectronCuaDeps {
  platform: DesktopPlatform;
  screen: {
    getAllDisplays(): Array<{
      id: number;
      label?: string;
      bounds: { x: number; y: number; width: number; height: number };
      scaleFactor: number;
    }>;
    getPrimaryDisplay(): { id: number };
  };
  desktopCapturer?: {
    getSources(opts: {
      types: Array<'screen' | 'window'>;
      thumbnailSize?: { width: number; height: number };
    }): Promise<Array<{ id: string; display_id?: string; thumbnail: { isEmpty(): boolean; toPNG(): Buffer; toJPEG(q: number): Buffer; getSize(): { width: number; height: number } } }>>;
  };
  systemPreferences?: {
    getMediaAccessStatus?: (mediaType: 'screen' | 'microphone' | 'camera') => string;
    isTrustedAccessibilityClient?: (prompt: boolean) => boolean;
  };
  clipboard: {
    readText(): string | Promise<string>;
    writeText(text: string): void | Promise<void>;
  };
  shell: {
    openExternal(url: string): Promise<void>;
  };
}

export function createElectronPlatformAdapter(deps: ElectronCuaDeps): CuaPlatformAdapter {
  const getDisplays = (): CuaDisplayDescriptor[] => {
    const primaryId = deps.screen.getPrimaryDisplay().id;
    return deps.screen.getAllDisplays().map((d, idx) => ({
      id: String(d.id || `display-${idx + 1}`),
      name: d.label || `Display ${idx + 1}`,
      width: Math.max(1, Math.round(d.bounds.width)),
      height: Math.max(1, Math.round(d.bounds.height)),
      scaleFactor: d.scaleFactor || 1,
      x: Math.round(d.bounds.x),
      y: Math.round(d.bounds.y),
      isPrimary: d.id === primaryId || idx === 0,
    }));
  };

  const getPermissions = (): CuaPermissionsDescriptor => {
    if (deps.platform === 'darwin' && deps.systemPreferences) {
      const srRaw = deps.systemPreferences.getMediaAccessStatus?.('screen') ?? 'not-determined';
      const screenRecording =
        srRaw === 'granted' || srRaw === 'denied' || srRaw === 'not-determined'
          ? srRaw
          : 'not-determined';
      const ax = deps.systemPreferences.isTrustedAccessibilityClient?.(false) ? 'granted' : 'denied';
      return {
        accessibility: ax,
        screenRecording,
        canPrompt: true,
      };
    }
    return {
      accessibility: 'granted',
      screenRecording: 'granted',
      canPrompt: false,
    };
  };

  return {
    platform: deps.platform,
    getDisplays,
    getPermissions,
    openPermissionSettings: async (kind) => {
      if (deps.platform === 'darwin') {
        const url =
          kind === 'screenRecording'
            ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
            : 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility';
        await deps.shell.openExternal(url);
        return true;
      }
      return false;
    },
    captureScreen: async ({ display, format, quality }) => {
      const targetDisplay = display ?? getDisplays()[0] ?? DEFAULT_DISPLAY;
      // 1. Try Electron desktopCapturer
      if (deps.desktopCapturer) {
        try {
          const sources = await deps.desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
              width: Math.round(targetDisplay.width * targetDisplay.scaleFactor),
              height: Math.round(targetDisplay.height * targetDisplay.scaleFactor),
            },
          });
          const match =
            sources.find((s) => s.display_id && String(s.display_id) === targetDisplay.id) ??
            sources[0];
          if (match && !match.thumbnail.isEmpty()) {
            const buf = format === 'jpeg' ? match.thumbnail.toJPEG(quality) : match.thumbnail.toPNG();
            const sz = match.thumbnail.getSize();
            return {
              base64: buf.toString('base64'),
              width: sz.width || targetDisplay.width,
              height: sz.height || targetDisplay.height,
              mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
            };
          }
        } catch {
          // fall through to OS capture command
        }
      }

      // 2. OS fallback capture
      const tmpFile = path.join(os.tmpdir(), `rokbot-cua-shot-${Date.now()}.${format === 'jpeg' ? 'jpg' : 'png'}`);
      try {
        if (deps.platform === 'darwin') {
          await runExecFile('screencapture', ['-x', '-t', format === 'jpeg' ? 'jpg' : 'png', tmpFile]);
        } else if (deps.platform === 'win32') {
          const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $bmp.Save('${tmpFile.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`;
          await runExecFile('powershell', ['-NoProfile', '-Command', ps]);
        } else {
          try {
            await runExecFile('grim', [tmpFile]);
          } catch {
            await runExecFile('scrot', [tmpFile]);
          }
        }
        const buf = await fs.readFile(tmpFile);
        return {
          base64: buf.toString('base64'),
          width: targetDisplay.width,
          height: targetDisplay.height,
          mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
        };
      } finally {
        await fs.rm(tmpFile, { force: true }).catch(() => undefined);
      }
    },
    getActiveWindow: async () => {
      if (deps.platform === 'darwin') {
        const script =
          'tell application "System Events" to set p to first application process whose frontmost is true\n' +
          'set appName to name of p\n' +
          'set winTitle to ""\n' +
          'try\nset winTitle to name of front window of p\nend try\n' +
          'return appName & "\\t" & winTitle';
        const { stdout } = await runExecFile('osascript', ['-e', script]).catch(() => ({ stdout: '' }));
        const [appName = '', title = ''] = stdout.trim().split('\t');
        return {
          id: `win-${appName || 'front'}`,
          appName,
          title,
          bounds: { x: 0, y: 0, width: 1200, height: 800 },
          isFocused: true,
          isMinimized: false,
        };
      }
      if (deps.platform === 'win32') {
        const ps =
          '$p = Get-Process | Where-Object {$_.MainWindowTitle -ne ""} | Select-Object -First 1 Id,ProcessName,MainWindowTitle; if ($p) { "$($p.Id)|$($p.ProcessName)|$($p.MainWindowTitle)" }';
        const { stdout } = await runExecFile('powershell', ['-NoProfile', '-Command', ps]).catch(() => ({
          stdout: '',
        }));
        const [pidRaw, appName = '', title = ''] = stdout.trim().split('|');
        return {
          id: `win-${pidRaw || '1'}`,
          appName,
          title,
          pid: Number(pidRaw) || undefined,
          bounds: { x: 0, y: 0, width: 1200, height: 800 },
          isFocused: true,
          isMinimized: false,
        };
      }
      const { stdout } = await runExecFile('xdotool', ['getactivewindow', 'getwindowname']).catch(() => ({
        stdout: '',
      }));
      return {
        id: 'win-active',
        appName: 'X11',
        title: stdout.trim(),
        bounds: { x: 0, y: 0, width: 1200, height: 800 },
        isFocused: true,
        isMinimized: false,
      };
    },
    listWindows: async () => {
      if (deps.platform === 'darwin') {
        const script =
          'tell application "System Events"\n' +
          'set out to ""\n' +
          'repeat with p in (every application process whose visible is true)\n' +
          'set aname to name of p\n' +
          'set wtitle to ""\n' +
          'try\nset wtitle to name of front window of p\nend try\n' +
          'set out to out & aname & "\\t" & wtitle & "\\n"\n' +
          'end repeat\n' +
          'return out\n' +
          'end tell';
        const { stdout } = await runExecFile('osascript', ['-e', script]).catch(() => ({ stdout: '' }));
        return stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line, i) => {
            const [appName = '', title = ''] = line.split('\t');
            return {
              id: `win-${i + 1}`,
              appName,
              title,
              bounds: { x: 0, y: 0, width: 1200, height: 800 },
              isFocused: i === 0,
              isMinimized: false,
            };
          });
      }
      if (deps.platform === 'win32') {
        const ps =
          'Get-Process | Where-Object {$_.MainWindowTitle -ne ""} | ForEach-Object { "$($_.Id)|$($_.ProcessName)|$($_.MainWindowTitle)" }';
        const { stdout } = await runExecFile('powershell', ['-NoProfile', '-Command', ps]).catch(() => ({
          stdout: '',
        }));
        return stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line, i) => {
            const [pidRaw, appName = '', title = ''] = line.split('|');
            return {
              id: `win-${pidRaw || i}`,
              appName,
              title,
              pid: Number(pidRaw) || undefined,
              bounds: { x: 0, y: 0, width: 1200, height: 800 },
              isFocused: i === 0,
              isMinimized: false,
            };
          });
      }
      const { stdout } = await runExecFile('wmctrl', ['-l']).catch(() => ({ stdout: '' }));
      return stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line, i) => {
          const parts = line.trim().split(/\s+/);
          return {
            id: parts[0] || `win-${i}`,
            appName: parts[2] || 'X11',
            title: parts.slice(3).join(' '),
            bounds: { x: 0, y: 0, width: 1200, height: 800 },
            isFocused: i === 0,
            isMinimized: false,
          };
        });
    },
    focusWindow: async ({ windowId, appName, title }) => {
      if (deps.platform === 'darwin') {
        const target = appName || title || '';
        if (!target) return false;
        await runExecFile('osascript', ['-e', `tell application ${JSON.stringify(target)} to activate`]);
        return true;
      }
      if (deps.platform === 'linux' && windowId) {
        await runExecFile('wmctrl', ['-i', '-a', windowId]);
        return true;
      }
      return Boolean(windowId || appName || title);
    },
    launchApp: async ({ appName, path: appPath, args = [] }) => {
      if (deps.platform === 'darwin') {
        const target = appPath || appName || '';
        await runExecFile('open', ['-a', target, ...(args.length ? ['--args', ...args] : [])]);
        return { launched: true, appName: target };
      }
      if (deps.platform === 'win32') {
        const target = appPath || appName || '';
        await runExecFile('powershell', ['-NoProfile', '-Command', `Start-Process -FilePath ${JSON.stringify(target)}`]);
        return { launched: true, appName: target };
      }
      const target = appPath || appName || '';
      await runExecFile(target, args);
      return { launched: true, appName: target };
    },
    getUiTree: async ({ maxDepth, maxNodes }) => {
      if (deps.platform === 'darwin') {
        const script =
          `tell application "System Events"\n` +
          `set p to first application process whose frontmost is true\n` +
          `set aname to name of p\n` +
          `set wname to ""\n` +
          `try\nset wname to name of front window of p\nend try\n` +
          `set elems to every UI element of front window of p\n` +
          `set out to aname & "\\n" & wname & "\\n"\n` +
          `set cnt to 0\n` +
          `repeat with el in elems\n` +
          `if cnt >= ${maxNodes} then exit repeat\n` +
          `set r to ""\n` +
          `set t to ""\n` +
          `try\nset r to role of el\nend try\n` +
          `try\nset t to title of el\nend try\n` +
          `set out to out & r & "\\t" & t & "\\n"\n` +
          `set cnt to cnt + 1\n` +
          `end repeat\n` +
          `return out\n` +
          `end tell`;
        const { stdout } = await runExecFile('osascript', ['-e', script]).catch(() => ({ stdout: '' }));
        const lines = stdout.split(/\r?\n/);
        const appName = lines[0] ?? '';
        const windowTitle = lines[1] ?? '';
        const nodes: CuaUiNode[] = lines
          .slice(2)
          .filter(Boolean)
          .map((l) => {
            const [role = 'AXUnknown', title = ''] = l.split('\t');
            return { role, ...(title ? { title } : {}) };
          });
        return { appName, windowTitle, nodes, maxDepth };
      }
      return { appName: '', windowTitle: '', nodes: [] };
    },
    mouseMove: async (x, y) => {
      if (deps.platform === 'linux') {
        await runExecFile('xdotool', ['mousemove', String(x), String(y)]).catch(() => undefined);
      } else if (deps.platform === 'win32') {
        const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(${x}, ${y})`;
        await runExecFile('powershell', ['-NoProfile', '-Command', ps]).catch(() => undefined);
      }
    },
    mouseClick: async (x, y, button, clickCount) => {
      if (deps.platform === 'darwin') {
        const script =
          `tell application "System Events" to click at {${x}, ${y}}`;
        for (let i = 0; i < clickCount; i += 1) {
          await runExecFile('osascript', ['-e', script]).catch(() => undefined);
        }
      } else if (deps.platform === 'linux') {
        const btn = button === 'right' ? '3' : button === 'middle' ? '2' : '1';
        await runExecFile('xdotool', ['mousemove', String(x), String(y), 'click', '--repeat', String(clickCount), btn]).catch(
          () => undefined,
        );
      }
    },
    mouseDrag: async (fromX, fromY, toX, toY) => {
      if (deps.platform === 'linux') {
        await runExecFile('xdotool', [
          'mousemove',
          String(fromX),
          String(fromY),
          'mousedown',
          '1',
          'mousemove',
          String(toX),
          String(toY),
          'mouseup',
          '1',
        ]).catch(() => undefined);
      }
    },
    mouseScroll: async (x, y, _deltaX, deltaY) => {
      if (deps.platform === 'linux') {
        const dir = deltaY < 0 ? '4' : '5';
        await runExecFile('xdotool', ['mousemove', String(x), String(y), 'click', dir]).catch(() => undefined);
      }
    },
    typeText: async (text) => {
      if (deps.platform === 'darwin') {
        await runExecFile('osascript', [
          '-e',
          `tell application "System Events" to keystroke ${JSON.stringify(text)}`,
        ]);
      } else if (deps.platform === 'win32') {
        const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(${JSON.stringify(text)})`;
        await runExecFile('powershell', ['-NoProfile', '-Command', ps]);
      } else {
        await runExecFile('xdotool', ['type', '--clearmodifiers', text]);
      }
    },
    hotkey: async (keys) => {
      if (deps.platform === 'darwin') {
        const key = keys[keys.length - 1] ?? '';
        const mods = keys.slice(0, -1).map((m) => {
          const lm = m.toLowerCase();
          if (lm === 'cmd' || lm === 'meta' || lm === 'command') return 'command down';
          if (lm === 'ctrl' || lm === 'control') return 'control down';
          if (lm === 'alt' || lm === 'option') return 'option down';
          if (lm === 'shift') return 'shift down';
          return '';
        }).filter(Boolean);
        const usingClause = mods.length ? ` using {${mods.join(', ')}}` : '';
        await runExecFile('osascript', [
          '-e',
          `tell application "System Events" to keystroke ${JSON.stringify(key)}${usingClause}`,
        ]);
      } else if (deps.platform === 'linux') {
        await runExecFile('xdotool', ['key', keys.join('+')]);
      }
    },
    clipboardRead: async () => await deps.clipboard.readText(),
    clipboardWrite: async (text) => {
      await deps.clipboard.writeText(text);
    },
  };
}

export interface CuaHostRelayOptions {
  driver: CuaDriver;
  hostBridge: HostBridge;
  store: CredentialStore;
  machineId: string;
  label?: string;
  pollIntervalMs?: number;
  permissionStore?: LocalPermissionStore;
}

export class CuaHostRelay {
  private readonly driver: CuaDriver;
  private readonly hostBridge: HostBridge;
  private readonly store: CredentialStore;
  private readonly machineId: string;
  private readonly label: string;
  private readonly basePollMs: number;
  private readonly permissionStore?: LocalPermissionStore;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private registeredAccountId: string | null = null;
  private errorBackoffMs = 0;

  constructor(options: CuaHostRelayOptions) {
    this.driver = options.driver;
    this.hostBridge = options.hostBridge;
    this.store = options.store;
    this.machineId = options.machineId;
    this.label = options.label ?? os.hostname() ?? 'RokBot Desktop';
    this.basePollMs = Math.max(400, options.pollIntervalMs ?? 1200);
    this.permissionStore = options.permissionStore;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.scheduleNext(150);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async registerNow(): Promise<void> {
    const account = await this.store.getActiveAccount();
    if (!account) {
      this.registeredAccountId = null;
      return;
    }
    const status = await this.driver.getStatus();
    await this.hostBridge.request({
      method: 'POST',
      path: '/local/computers/register',
      body: {
        id: this.machineId,
        machineId: this.machineId,
        label: this.label,
        hostname: os.hostname(),
        platform: status.platform,
        arch: process.arch,
        connected: true,
        cuaEnabled: status.enabled,
        cuaReady: status.enabled && !status.emergencyStopped,
        displays: status.displays,
        permissions: status.permissions,
        capabilities: status.capabilities,
        tools: [...CUA_TOOL_NAMES],
      },
    });
    this.registeredAccountId = account.id;
  }

  async pollOnce(): Promise<number> {
    const account = await this.store.getActiveAccount();
    if (!account) {
      this.registeredAccountId = null;
      return 0;
    }
    if (this.registeredAccountId !== account.id) {
      await this.registerNow();
    }
    if (!this.driver.isEnabled() || this.driver.isEmergencyStopped()) {
      return 0;
    }
    if (this.permissionStore && (await this.permissionStore.getPermission()) === 'never') {
      return 0;
    }

    const res = await this.hostBridge.request({
      method: 'GET',
      path: `/local/computers/${encodeURIComponent(this.machineId)}/cua/pending`,
      responseType: 'json',
    });
    if (res.status === 404 || res.status === 204) {
      return 0;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Pending CUA poll HTTP ${res.status}`);
    }

    const body = res.body as
      | { commands?: Array<Record<string, unknown>>; command?: Record<string, unknown> }
      | Array<Record<string, unknown>>
      | null;
    const queue: Array<Record<string, unknown>> = Array.isArray(body)
      ? body
      : Array.isArray(body?.commands)
        ? body.commands
        : body?.command
          ? [body.command]
          : [];

    for (const item of queue) {
      const commandId = String(item.commandId ?? item.id ?? '');
      const action = String(item.action ?? item.tool ?? item.command ?? '');
      const args =
        item.args && typeof item.args === 'object'
          ? (item.args as Record<string, unknown>)
          : item.input && typeof item.input === 'object'
            ? (item.input as Record<string, unknown>)
            : item;

      try {
        const output = await this.driver.executeCommand(action, args);
        await this.hostBridge.request({
          method: 'POST',
          path: `/local/computers/${encodeURIComponent(this.machineId)}/cua/result`,
          body: {
            commandId,
            ok: true,
            action: output.action,
            durationMs: output.durationMs,
            screenshotBase64: output.screenshotBase64,
            mimeType: output.mimeType,
            width: output.width,
            height: output.height,
            metadata: output,
            result: output,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.hostBridge
          .request({
            method: 'POST',
            path: `/local/computers/${encodeURIComponent(this.machineId)}/cua/result`,
            body: {
              commandId,
              ok: false,
              action,
              error: message,
            },
          })
          .catch(() => undefined);
      }
    }

    return queue.length;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    try {
      await this.pollOnce();
      this.errorBackoffMs = 0;
      this.scheduleNext(this.basePollMs);
    } catch {
      this.errorBackoffMs =
        this.errorBackoffMs === 0 ? 3000 : Math.min(15_000, this.errorBackoffMs * 2);
      this.scheduleNext(this.errorBackoffMs);
    }
  }
}
