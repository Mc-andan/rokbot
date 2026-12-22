import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DesktopRuntimePreferences } from '../shared/desktop-bridge.js';

export const DEFAULT_RUNTIME_PREFERENCES: DesktopRuntimePreferences = {
  spellCheckEnabled: true,
  hardwareAccelerationEnabled: true,
};

/**
 * Synchronously reads `desktop-settings.json` before `app.whenReady()` so
 * `app.disableHardwareAcceleration()` can be applied prior to Chromium GPU init.
 */
export function readRuntimePreferencesSync(filePath: string): DesktopRuntimePreferences {
  try {
    const raw = fsSync.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopRuntimePreferences>;
    return {
      spellCheckEnabled:
        typeof parsed.spellCheckEnabled === 'boolean'
          ? parsed.spellCheckEnabled
          : DEFAULT_RUNTIME_PREFERENCES.spellCheckEnabled,
      hardwareAccelerationEnabled:
        typeof parsed.hardwareAccelerationEnabled === 'boolean'
          ? parsed.hardwareAccelerationEnabled
          : DEFAULT_RUNTIME_PREFERENCES.hardwareAccelerationEnabled,
    };
  } catch {
    return { ...DEFAULT_RUNTIME_PREFERENCES };
  }
}

export type DesktopThemeSource = 'system' | 'light' | 'dark';

function parseThemeSource(raw: unknown): DesktopThemeSource | undefined {
  return raw === 'system' || raw === 'light' || raw === 'dark' ? raw : undefined;
}

export class DesktopRuntimeSettingsStore {
  private readonly filePath: string;
  private prefs: DesktopRuntimePreferences;
  private openAtLogin = false;
  private tailcatEnabled = true;
  private themeSource: DesktopThemeSource | undefined;
  private initialHardwareAccel: boolean;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.prefs = readRuntimePreferencesSync(filePath);
    try {
      const raw = fsSync.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as {
        openAtLogin?: unknown;
        tailcatEnabled?: unknown;
        themeSource?: unknown;
      };
      this.openAtLogin = typeof parsed.openAtLogin === 'boolean' ? parsed.openAtLogin : false;
      this.tailcatEnabled = typeof parsed.tailcatEnabled === 'boolean' ? parsed.tailcatEnabled : true;
      this.themeSource = parseThemeSource(parsed.themeSource);
    } catch {
      this.openAtLogin = false;
      this.tailcatEnabled = true;
      this.themeSource = undefined;
    }
    this.initialHardwareAccel = this.prefs.hardwareAccelerationEnabled;
  }

  get(): DesktopRuntimePreferences {
    return {
      ...this.prefs,
      restartRequired: this.prefs.hardwareAccelerationEnabled !== this.initialHardwareAccel,
    };
  }

  getOpenAtLogin(): boolean {
    return this.openAtLogin;
  }

  async setOpenAtLogin(enabled: boolean): Promise<boolean> {
    this.openAtLogin = Boolean(enabled);
    await this.persist();
    return this.openAtLogin;
  }

  getTailcatEnabled(): boolean {
    return this.tailcatEnabled;
  }

  async setTailcatEnabled(enabled: boolean): Promise<boolean> {
    this.tailcatEnabled = Boolean(enabled);
    await this.persist();
    return this.tailcatEnabled;
  }

  async setSpellCheckEnabled(enabled: boolean): Promise<DesktopRuntimePreferences> {
    this.prefs = { ...this.prefs, spellCheckEnabled: Boolean(enabled) };
    await this.persist();
    return this.get();
  }

  async setHardwareAccelerationEnabled(enabled: boolean): Promise<DesktopRuntimePreferences> {
    this.prefs = { ...this.prefs, hardwareAccelerationEnabled: Boolean(enabled) };
    await this.persist();
    return this.get();
  }

  getThemeSource(): DesktopThemeSource | undefined {
    return this.themeSource;
  }

  async setThemeSource(source: DesktopThemeSource): Promise<DesktopThemeSource> {
    this.themeSource = parseThemeSource(source) ?? 'system';
    await this.persist();
    return this.themeSource;
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(
      tmp,
      JSON.stringify(
        {
          spellCheckEnabled: this.prefs.spellCheckEnabled,
          hardwareAccelerationEnabled: this.prefs.hardwareAccelerationEnabled,
          openAtLogin: this.openAtLogin,
          tailcatEnabled: this.tailcatEnabled,
          ...(this.themeSource ? { themeSource: this.themeSource } : {}),
        },
        null,
        2,
      ),
      { encoding: 'utf8', mode: 0o600 },
    );
    await fs.rename(tmp, this.filePath);
  }
}
