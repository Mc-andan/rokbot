import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  DesktopPlatform,
  DesktopUpdateInfo,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  DesktopUpdateTrack,
} from '../shared/desktop-bridge.js';
import type { HostBridge } from './host-bridge.js';

export interface UpdateManifest {
  version: string;
  notes?: string;
  url?: string;
  downloadUrl?: string;
  pubDate?: string;
  track?: DesktopUpdateTrack;
}

export const DEFAULT_UPDATER_PREFS: DesktopUpdatePreferences = {
  track: 'stable',
  autoUpdateWhenIdle: false,
};

export function compareSemver(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      ?.split('.')
      .map((n) => Number.parseInt(n, 10) || 0) ?? [0, 0, 0];

  const pa = clean(a);
  const pb = clean(b);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export function updatePlatformSlug(platform: DesktopPlatform): string {
  if (platform === 'darwin') return 'mac';
  if (platform === 'win32') return 'win';
  return 'linux';
}

export class UpdaterPreferencesStore {
  private readonly filePath: string;
  private prefs: DesktopUpdatePreferences = { ...DEFAULT_UPDATER_PREFS };
  private loaded = false;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async load(): Promise<DesktopUpdatePreferences> {
    if (this.loaded) return { ...this.prefs };
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DesktopUpdatePreferences>;
      if (parsed && typeof parsed === 'object') {
        this.prefs = {
          track: parsed.track === 'beta' ? 'beta' : 'stable',
          autoUpdateWhenIdle: Boolean(parsed.autoUpdateWhenIdle),
        };
      }
    } catch {
      // Ignore missing/corrupt file and use defaults.
    }
    this.loaded = true;
    return { ...this.prefs };
  }

  async update(patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdatePreferences> {
    await this.load();
    this.prefs = {
      track: patch.track === 'beta' || patch.track === 'stable' ? patch.track : this.prefs.track,
      autoUpdateWhenIdle:
        typeof patch.autoUpdateWhenIdle === 'boolean' ? patch.autoUpdateWhenIdle : this.prefs.autoUpdateWhenIdle,
    };
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(tmp, JSON.stringify(this.prefs, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, this.filePath);
    return { ...this.prefs };
  }
}

/**
 * Checks `/local/updates/:platform.json` (or track-specific query/path) on the paired Host
 * (or an explicit `manifestUrl` override) and compares semantic versions cleanly.
 */
export async function checkUpdateManifest(options: {
  currentVersion: string;
  platform: DesktopPlatform;
  hostBridge: HostBridge;
  track?: DesktopUpdateTrack;
  manifestUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<DesktopUpdateInfo> {
  const slug = updatePlatformSlug(options.platform);
  const track: DesktopUpdateTrack = options.track === 'beta' ? 'beta' : 'stable';
  let manifest: UpdateManifest | null = null;

  if (options.manifestUrl) {
    const f = options.fetchImpl ?? globalThis.fetch;
    const urlObj = new URL(options.manifestUrl);
    if (track === 'beta' && !urlObj.searchParams.has('track')) {
      urlObj.searchParams.set('track', 'beta');
    }
    const res = await f(urlObj.toString(), { headers: { Accept: 'application/json' } });
    if (res.ok) {
      manifest = (await res.json()) as UpdateManifest;
    }
  } else {
    try {
      const candidatePaths =
        track === 'beta'
          ? [`/local/updates/${slug}.json?track=beta`, `/local/updates/${slug}.json`]
          : [`/local/updates/${slug}.json`];

      for (const candidatePath of candidatePaths) {
        const resp = await options.hostBridge.request({
          method: 'GET',
          path: candidatePath,
          responseType: 'json',
        });
        if (resp.status >= 200 && resp.status < 300 && resp.body && typeof resp.body === 'object') {
          manifest = resp.body as UpdateManifest;
          break;
        }
      }
    } catch {
      // Host unpaired or unreachable; report no update without crashing.
    }
  }

  if (!manifest || typeof manifest.version !== 'string') {
    return { available: false, currentVersion: options.currentVersion, track, status: 'idle' };
  }

  const newer = compareSemver(manifest.version, options.currentVersion) > 0;
  return {
    available: newer,
    currentVersion: options.currentVersion,
    latestVersion: manifest.version,
    notes: manifest.notes,
    downloadUrl: manifest.downloadUrl ?? manifest.url,
    track,
    status: newer ? 'available' : 'idle',
  };
}

/**
 * Staged desktop updater lifecycle controller (`idle | checking | available | downloading | downloaded | error`)
 * supporting `stable | beta` update tracks and `autoUpdateWhenIdle`.
 */
export class UpdaterController {
  private readonly prefsStore: UpdaterPreferencesStore;
  private readonly currentVersion: string;
  private readonly platform: DesktopPlatform;
  private readonly hostBridge: HostBridge;
  private readonly manifestUrl?: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly onOpenDownload?: (url: string) => Promise<void>;
  private readonly onRelaunch?: () => void;

  private status: DesktopUpdateStatus = 'idle';
  private lastInfo: DesktopUpdateInfo;
  private restartDismissed = false;

  constructor(options: {
    prefsFilePath: string;
    currentVersion: string;
    platform: DesktopPlatform;
    hostBridge: HostBridge;
    manifestUrl?: string;
    fetchImpl?: typeof fetch;
    onOpenDownload?: (url: string) => Promise<void>;
    onRelaunch?: () => void;
  }) {
    this.prefsStore = new UpdaterPreferencesStore(options.prefsFilePath);
    this.currentVersion = options.currentVersion;
    this.platform = options.platform;
    this.hostBridge = options.hostBridge;
    this.manifestUrl = options.manifestUrl;
    this.fetchImpl = options.fetchImpl;
    this.onOpenDownload = options.onOpenDownload;
    this.onRelaunch = options.onRelaunch;
    this.lastInfo = {
      available: false,
      currentVersion: options.currentVersion,
      track: 'stable',
      status: 'idle',
    };
  }

  getState(): DesktopUpdateInfo {
    return { ...this.lastInfo, status: this.status };
  }

  async getPreferences(): Promise<DesktopUpdatePreferences> {
    return this.prefsStore.load();
  }

  async setPreferences(patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdatePreferences> {
    const next = await this.prefsStore.update(patch);
    this.lastInfo = { ...this.lastInfo, track: next.track };
    return next;
  }

  async checkForUpdates(): Promise<DesktopUpdateInfo> {
    const prefs = await this.prefsStore.load();
    this.status = 'checking';
    try {
      const info = await checkUpdateManifest({
        currentVersion: this.currentVersion,
        platform: this.platform,
        hostBridge: this.hostBridge,
        track: prefs.track,
        manifestUrl: this.manifestUrl,
        fetchImpl: this.fetchImpl,
      });
      this.status = info.available ? 'available' : 'idle';
      this.lastInfo = { ...info, track: prefs.track, status: this.status };
      if (info.available) {
        this.restartDismissed = false;
      }
      return this.getState();
    } catch (err) {
      this.status = 'error';
      this.lastInfo = {
        available: false,
        currentVersion: this.currentVersion,
        track: prefs.track,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      };
      return this.getState();
    }
  }

  async installUpdate(): Promise<void> {
    const info = this.lastInfo.available ? this.lastInfo : await this.checkForUpdates();
    if (info.available && info.downloadUrl) {
      this.status = 'downloading';
      await this.onOpenDownload?.(info.downloadUrl);
      this.status = 'downloaded';
      this.lastInfo = { ...info, status: 'downloaded' };
    }
  }

  dismissRestart(): void {
    this.restartDismissed = true;
  }

  isRestartDismissed(): boolean {
    return this.restartDismissed;
  }

  async quitAndInstall(): Promise<void> {
    if (this.lastInfo.available && this.lastInfo.downloadUrl && this.status !== 'downloaded') {
      await this.installUpdate();
    }
    this.onRelaunch?.();
  }

  /** Called when the app transitions to background/idle; applies update if `autoUpdateWhenIdle` is enabled. */
  async onAppIdle(): Promise<boolean> {
    const prefs = await this.prefsStore.load();
    if (!prefs.autoUpdateWhenIdle || this.restartDismissed) return false;
    if (this.status === 'downloaded') {
      this.onRelaunch?.();
      return true;
    }
    return false;
  }
}
