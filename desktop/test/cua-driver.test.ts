import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CredentialStore, type SafeCipher } from '../src/main/credential-store.js';
import {
  CUA_PLUGIN_ID,
  CuaDriver,
  CuaHostRelay,
  type CuaPlatformAdapter,
} from '../src/main/cua-driver.js';
import { HostBridge } from '../src/main/host-bridge.js';

const tempDirs: string[] = [];
async function makeStore(): Promise<CredentialStore> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rokbot-cua-'));
  tempDirs.push(dir);
  const cipher: SafeCipher = {
    isEncryptionAvailable: () => false,
    encryptString: (s) => Buffer.from(s, 'utf8'),
    decryptString: (b) => b.toString('utf8'),
  };
  return new CredentialStore({ filePath: path.join(dir, 'accounts.json'), cipher, allowUnencryptedFallback: true });
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function createMockAdapter(): {
  adapter: CuaPlatformAdapter;
  calls: Array<{ fn: string; args: unknown[] }>;
} {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  let clip = 'initial-clip';

  const adapter: CuaPlatformAdapter = {
    platform: 'darwin',
    getDisplays: () => [
      {
        id: 'disp-1',
        name: 'Built-in Retina',
        width: 1728,
        height: 1117,
        scaleFactor: 2,
        x: 0,
        y: 0,
        isPrimary: true,
      },
    ],
    getPermissions: () => ({
      accessibility: 'granted',
      screenRecording: 'granted',
      canPrompt: true,
    }),
    openPermissionSettings: async (kind) => {
      calls.push({ fn: 'openPermissionSettings', args: [kind] });
      return true;
    },
    captureScreen: async (opts) => {
      calls.push({ fn: 'captureScreen', args: [opts] });
      return {
        base64: 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAE0lEQVR42mP8z8BQzwAEjDAGAAAGggG/W8kRswAAAABJRU5ErkJggg==',
        width: 3456,
        height: 2234,
        mimeType: opts.format === 'jpeg' ? 'image/jpeg' : 'image/png',
      };
    },
    getActiveWindow: async () => ({
      id: 'w1',
      title: 'Editor',
      appName: 'Code',
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
      isFocused: true,
      isMinimized: false,
    }),
    listWindows: async () => [
      {
        id: 'w1',
        title: 'Editor',
        appName: 'Code',
        bounds: { x: 0, y: 0, width: 1200, height: 800 },
        isFocused: true,
        isMinimized: false,
      },
    ],
    focusWindow: async (target) => {
      calls.push({ fn: 'focusWindow', args: [target] });
      return true;
    },
    launchApp: async (target) => {
      calls.push({ fn: 'launchApp', args: [target] });
      return { launched: true, appName: target.appName };
    },
    getUiTree: async (opts) => {
      calls.push({ fn: 'getUiTree', args: [opts] });
      return {
        appName: 'Code',
        windowTitle: 'Editor',
        nodes: [{ role: 'AXButton', title: 'Save' }],
      };
    },
    mouseMove: async (x, y) => {
      calls.push({ fn: 'mouseMove', args: [x, y] });
    },
    mouseClick: async (x, y, button, clickCount) => {
      calls.push({ fn: 'mouseClick', args: [x, y, button, clickCount] });
    },
    mouseDrag: async (fx, fy, tx, ty, button, durationMs) => {
      calls.push({ fn: 'mouseDrag', args: [fx, fy, tx, ty, button, durationMs] });
    },
    mouseScroll: async (x, y, dx, dy) => {
      calls.push({ fn: 'mouseScroll', args: [x, y, dx, dy] });
    },
    typeText: async (text, delayMs) => {
      calls.push({ fn: 'typeText', args: [text, delayMs] });
    },
    hotkey: async (keys) => {
      calls.push({ fn: 'hotkey', args: [keys] });
    },
    clipboardRead: async () => clip,
    clipboardWrite: async (text) => {
      clip = text;
      calls.push({ fn: 'clipboardWrite', args: [text] });
    },
  };

  return { adapter, calls };
}

describe('CuaDriver', () => {
  it('is enabled by default with pluginId cua-driver and exposes displays, permissions, screenshot, and UI tree', async () => {
    const { adapter } = createMockAdapter();
    const driver = new CuaDriver({ adapter, machineId: 'mac-test-1' });

    expect(driver.pluginId).toBe(CUA_PLUGIN_ID);
    expect(driver.isEnabled()).toBe(true);

    const status = await driver.getStatus();
    expect(status.enabled).toBe(true);
    expect(status.emergencyStopped).toBe(false);
    expect(status.displays[0]?.scaleFactor).toBe(2);
    expect(status.permissions.screenRecording).toBe('granted');

    const shot = await driver.executeCommand('cua_screenshot', {});
    expect(shot.ok).toBe(true);
    expect(shot.mimeType).toBe('image/png');
    expect(shot.scaleFactor).toBe(2);
    expect(String(shot.dataUrl)).toMatch(/^data:image\/png;base64,/);

    const tree = await driver.executeCommand('plg_cua_driver_cua_ui_tree', { maxDepth: 3 });
    expect(tree.appName).toBe('Code');
    expect(Array.isArray(tree.nodes)).toBe(true);
  });

  it('executes pointer, keyboard, window, and clipboard commands and enforces safety guards', async () => {
    const { adapter, calls } = createMockAdapter();
    const driver = new CuaDriver({ adapter, maxActionLog: 10 });

    await driver.executeCommand('cua_mouse_move', { x: 100, y: 200 });
    await driver.executeCommand('cua_click', { x: 120, y: 240, button: 'right', clickCount: 2 });
    await driver.executeCommand('cua_drag', { fromX: 10, fromY: 10, toX: 200, toY: 200 });
    await driver.executeCommand('cua_scroll', { x: 300, y: 300, deltaY: -240 });
    await driver.executeCommand('cua_type_text', { text: 'Hello RokBot' });
    await driver.executeCommand('cua_hotkey', { keys: ['cmd', 'c'] });
    await driver.executeCommand('cua_clipboard_write', { text: 'copied-value' });
    const readRes = await driver.executeCommand('cua_clipboard_read');
    expect(readRes.text).toBe('copied-value');

    expect(calls.some((c) => c.fn === 'mouseClick' && c.args[2] === 'right' && c.args[3] === 2)).toBe(true);
    expect(calls.some((c) => c.fn === 'hotkey')).toBe(true);

    // Safety guard: out-of-bounds pointer
    await expect(driver.executeCommand('cua_click', { x: 9999, y: 9999 })).rejects.toThrow(
      /outside available display bounds/i,
    );

    // Safety guard: dangerous hotkey blocked
    await expect(driver.executeCommand('cua_hotkey', { keys: ['Cmd', 'Q'] })).rejects.toThrow(
      /blocked dangerous hotkey/i,
    );

    // Bounded action log caps at maxActionLog (10)
    for (let i = 0; i < 6; i += 1) {
      await driver.executeCommand('cua_mouse_move', { x: 50 + i, y: 50 });
    }
    expect(driver.getActionLog().length).toBe(10);
  });

  it('halts in-flight wait and blocks further actions on emergencyStop until reset', async () => {
    const { adapter } = createMockAdapter();
    const statusEvents: boolean[] = [];
    const driver = new CuaDriver({
      adapter,
      onStatusChange: (s) => statusEvents.push(s.emergencyStopped),
    });

    const waitPromise = driver.executeCommand('cua_wait', { durationMs: 5000 });
    await driver.emergencyStop('shortcut');

    await expect(waitPromise).rejects.toThrow(/emergency stop/i);
    await expect(driver.executeCommand('cua_click', { x: 10, y: 10 })).rejects.toThrow(
      /emergency stop/i,
    );
    expect(statusEvents).toContain(true);

    await driver.resetEmergencyStop();
    const res = await driver.executeCommand('cua_click', { x: 10, y: 10 });
    expect(res.ok).toBe(true);
  });

  it('registers desktop computer and relays pending CUA commands with HostBridge', async () => {
    const store = await makeStore();
    await store.upsertAccount({
      gatewayUrl: 'http://127.0.0.1:18995',
      deviceId: 'dev-cua-1',
      clientDeviceId: 'mac-cua-1',
      token: 'T'.repeat(43),
      label: 'Test Host',
      makeActive: true,
    });

    const postedResults: Array<Record<string, unknown>> = [];
    const registeredPayloads: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/local/computers/register')) {
        registeredPayloads.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/cua/pending')) {
        return new Response(
          JSON.stringify({
            commands: [{ commandId: 'cmd-1', action: 'cua_screenshot', args: {} }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/cua/result')) {
        postedResults.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    };

    const hostBridge = new HostBridge({
      store,
      platform: 'darwin',
      clientDeviceId: 'mac-cua-1',
      fetchImpl: mockFetch,
    });
    const { adapter } = createMockAdapter();
    const driver = new CuaDriver({ adapter, machineId: 'mac-cua-1' });
    const relay = new CuaHostRelay({
      driver,
      hostBridge,
      store,
      machineId: 'mac-cua-1',
    });

    const processed = await relay.pollOnce();
    expect(processed).toBe(1);
    expect(registeredPayloads[0]?.cuaEnabled).toBe(true);
    expect(postedResults).toHaveLength(1);
    expect(postedResults[0]?.commandId).toBe('cmd-1');
    expect(postedResults[0]?.ok).toBe(true);
    expect(postedResults[0]?.mimeType).toBe('image/png');
    expect(typeof postedResults[0]?.screenshotBase64).toBe('string');
    relay.stop();
  });
});
