import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  DesktopPlatform,
  DesktopUpdateInfo,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  DesktopUpdateTrack,
} from '../shared/desktop-bridge.js';
import type { HostBridge } from './host-bridge.js';

export const DEFAULT_CF_UPDATES_BASE = 'https://updates.rokbot.cosfoc.com';

export interface UpdateDeltaEntry {
  format?: string;
  fromVersion?: string;
  fromSha256?: string;
  baseSha256?: string;
  sha256: string;
  size: number;
  url: string;
}

export interface UpdateManifest {
  ok?: boolean;
  disabled?: boolean;
  version?: string;
  versionName?: string;
  notes?: string;
  releaseNotes?: string;
  url?: string;
  downloadUrl?: string;
  dmgUrl?: string;
  zipUrl?: string;
  exeUrl?: string;
  installerUrl?: string;
  portableUrl?: string;
  sha256?: string;
  size?: number;
  notarized?: boolean;
  teamId?: string;
  pubDate?: string;
  track?: DesktopUpdateTrack;
  deltas?: UpdateDeltaEntry[];
}

const RBDELTA_MAGIC = Buffer.from('RBDELTA1', 'ascii');
const GBDELTA_MAGIC = Buffer.from('GBDELTA1', 'ascii');

/** Pure-Node RBDELTA1 patch applier matching publish-cf-release.mjs & Android DeltaPatcher.java. */
export function applyRbDeltaBuffer(baseBuf: Buffer, deltaGzipBuf: Buffer): Buffer {
  const raw = zlib.gunzipSync(deltaGzipBuf);
  if (raw.length < 45) throw new Error('Delta stream truncated');
  const magic = raw.subarray(0, 8);
  if (!magic.equals(RBDELTA_MAGIC) && !magic.equals(GBDELTA_MAGIC)) {
    throw new Error('Invalid RBDELTA1 magic header');
  }
  const baseSize = Number(raw.readBigUInt64BE(8));
  const targetSize = Number(raw.readBigUInt64BE(16));
  if (baseSize !== baseBuf.length) {
    throw new Error(`Delta base size mismatch: expected ${baseSize}, got ${baseBuf.length}`);
  }
  if (targetSize < 0 || targetSize > 512 * 1024 * 1024) {
    throw new Error(`Invalid delta target size: ${targetSize}`);
  }
  const out = Buffer.allocUnsafe(targetSize);
  let inPos = 44;
  let outPos = 0;
  let sawEof = false;
  while (inPos < raw.length) {
    const op = raw[inPos++];
    if (op === 0x00) {
      sawEof = true;
      break;
    }
    if (op === 0x01) {
      if (inPos + 12 > raw.length) throw new Error('Truncated OP_COPY');
      const baseOff = Number(raw.readBigUInt64BE(inPos));
      inPos += 8;
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (baseOff < 0 || baseOff + len > baseBuf.length || outPos + len > targetSize) {
        throw new Error('OP_COPY bounds violation');
      }
      baseBuf.copy(out, outPos, baseOff, baseOff + len);
      outPos += len;
    } else if (op === 0x02) {
      if (inPos + 4 > raw.length) throw new Error('Truncated OP_INSERT header');
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (inPos + len > raw.length || outPos + len > targetSize) {
        throw new Error('OP_INSERT bounds violation');
      }
      raw.copy(out, outPos, inPos, inPos + len);
      inPos += len;
      outPos += len;
    } else {
      throw new Error(`Unknown delta opcode: 0x${(op ?? 0).toString(16)}`);
    }
  }
  if (!sawEof || outPos !== targetSize) {
    throw new Error('Incomplete RBDELTA1 reconstruction');
  }
  return out;
}

/** Stages a desktop update package using RBDELTA1 when a matching baseline buffer is provided. */
export async function stageDesktopUpdatePackage(options: {
  manifest: UpdateManifest;
  baselinePath?: string;
  outPath: string;
  fetchImpl?: typeof fetch;
}): Promise<{ usedDelta: boolean; downloadBytes: number; sha256: string; outPath: string }> {
  const f = options.fetchImpl ?? globalThis.fetch;
  const targetSha = options.manifest.sha256?.toLowerCase();
  if (options.baselinePath && targetSha && Array.isArray(options.manifest.deltas)) {
    try {
      const baseBuf = await fs.readFile(options.baselinePath);
      const baseSha = crypto.createHash('sha256').update(baseBuf).digest('hex');
      const match = options.manifest.deltas.find(
        (d) => (d.fromSha256 ?? d.baseSha256 ?? '').toLowerCase() === baseSha && Boolean(d.url),
      );
      if (match) {
        const res = await f(match.url);
        if (res.ok) {
          const deltaBuf = Buffer.from(await res.arrayBuffer());
          const deltaSha = crypto.createHash('sha256').update(deltaBuf).digest('hex');
          if (!match.sha256 || deltaSha === match.sha256.toLowerCase()) {
            const recon = applyRbDeltaBuffer(baseBuf, deltaBuf);
            const reconSha = crypto.createHash('sha256').update(recon).digest('hex');
            if (reconSha === targetSha) {
              await fs.mkdir(path.dirname(options.outPath), { recursive: true });
              await fs.writeFile(options.outPath, recon);
              return { usedDelta: true, downloadBytes: deltaBuf.length, sha256: reconSha, outPath: options.outPath };
            }
          }
        }
      }
    } catch {
      // Fall through cleanly to full download
    }
  }
  const fullUrl =
    options.manifest.zipUrl ??
    options.manifest.dmgUrl ??
    options.manifest.installerUrl ??
    options.manifest.exeUrl ??
    options.manifest.portableUrl ??
    options.manifest.downloadUrl ??
    options.manifest.url;
  if (!fullUrl) throw new Error('Update manifest has no download URL');
  const fullRes = await f(fullUrl);
  if (!fullRes.ok) throw new Error(`HTTP ${fullRes.status} downloading update`);
  const fullBuf = Buffer.from(await fullRes.arrayBuffer());
  const fullSha = crypto.createHash('sha256').update(fullBuf).digest('hex');
  if (targetSha && fullSha !== targetSha) {
    throw new Error('Downloaded update SHA-256 mismatch');
  }
  await fs.mkdir(path.dirname(options.outPath), { recursive: true });
  await fs.writeFile(options.outPath, fullBuf);
  return { usedDelta: false, downloadBytes: fullBuf.length, sha256: fullSha, outPath: options.outPath };
}

export const UPDATE_CHECK_INTERVAL_MS = 3600 * 1000;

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

  getPreferencesSync(): DesktopUpdatePreferences {
    return { ...this.prefs };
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
  disableFallback?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<DesktopUpdateInfo> {
  const slug = updatePlatformSlug(options.platform);
  const track: DesktopUpdateTrack = options.track === 'beta' ? 'beta' : 'stable';
  let manifest: UpdateManifest | null = null;
  let explicitlyDisabled = false;
  const f = options.fetchImpl ?? globalThis.fetch;

  if (options.manifestUrl) {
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
      const fallbackSlugs =
        slug === 'mac'
          ? ['mac', 'macos', 'darwin-arm64']
          : slug === 'win'
            ? ['win', 'windows', 'win32-x64']
            : [slug, 'linux-x64'];
      const candidatePaths: string[] = [];
      for (const s of fallbackSlugs) {
        if (track === 'beta') {
          candidatePaths.push(`/local/updates/${s}.json?track=beta`, `/local/updates/${s}-nightly.json`);
        }
        candidatePaths.push(`/local/updates/${s}.json`);
      }

      for (const candidatePath of candidatePaths) {
        const resp = await options.hostBridge.request({
          method: 'GET',
          path: candidatePath,
          responseType: 'json',
        });
        if (resp.status >= 200 && resp.status < 300 && resp.body && typeof resp.body === 'object') {
          const parsed = resp.body as UpdateManifest;
          if (parsed.disabled === true) {
            explicitlyDisabled = true;
          }
          manifest = parsed;
          break;
        }
      }
    } catch {
      // Host unpaired or unreachable; fall back cleanly to CF unless disabled.
    }

    if (!manifest && !explicitlyDisabled && !options.disableFallback) {
      try {
        const cfUrl = new URL(`${DEFAULT_CF_UPDATES_BASE}/${slug}.json`);
        if (track === 'beta') cfUrl.searchParams.set('track', 'beta');
        const res = await f(cfUrl.toString(), { headers: { Accept: 'application/json' } });
        if (res.ok) {
          manifest = (await res.json()) as UpdateManifest;
        }
      } catch {
        // Offline / CF unreachable
      }
    }
  }

  const resolvedVersion = manifest?.version ?? manifest?.versionName;
  if (!manifest || manifest.disabled === true || typeof resolvedVersion !== 'string' || !resolvedVersion.trim()) {
    return { available: false, currentVersion: options.currentVersion, track, status: 'idle' };
  }

  const newer = compareSemver(resolvedVersion, options.currentVersion) > 0;
  return {
    available: newer,
    currentVersion: options.currentVersion,
    latestVersion: resolvedVersion,
    notes: manifest.notes ?? manifest.releaseNotes,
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
  private readonly onStateChange?: (info: DesktopUpdateInfo) => void;

  private status: DesktopUpdateStatus = 'idle';
  private lastInfo: DesktopUpdateInfo;
  private restartDismissed = false;
  private inFlightCheck: Promise<DesktopUpdateInfo> | null = null;
  private inFlightDownload: Promise<DesktopUpdateInfo> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: {
    prefsFilePath: string;
    currentVersion: string;
    platform: DesktopPlatform;
    hostBridge: HostBridge;
    manifestUrl?: string;
    fetchImpl?: typeof fetch;
    onOpenDownload?: (url: string) => Promise<void>;
    onRelaunch?: () => void;
    onStateChange?: (info: DesktopUpdateInfo) => void;
  }) {
    this.prefsStore = new UpdaterPreferencesStore(options.prefsFilePath);
    this.currentVersion = options.currentVersion;
    this.platform = options.platform;
    this.hostBridge = options.hostBridge;
    this.manifestUrl = options.manifestUrl;
    this.fetchImpl = options.fetchImpl;
    this.onOpenDownload = options.onOpenDownload;
    this.onRelaunch = options.onRelaunch;
    this.onStateChange = options.onStateChange;
    this.lastInfo = {
      available: false,
      currentVersion: options.currentVersion,
      track: 'stable',
      status: 'idle',
    };
  }

  private emitState(): void {
    this.onStateChange?.(this.getState());
  }

  getState(): DesktopUpdateInfo {
    return { ...this.lastInfo, status: this.status };
  }

  getPreferencesSync(): DesktopUpdatePreferences {
    return this.prefsStore.getPreferencesSync();
  }

  startPeriodicChecks(intervalMs: number = UPDATE_CHECK_INTERVAL_MS): void {
    this.stopPeriodicChecks();
    const boundedMs = Math.max(60_000, Math.round(intervalMs));
    const initial = setTimeout(() => {
      void this.checkForUpdates().catch(() => undefined);
    }, 5_000);
    initial.unref?.();
    this.periodicTimer = setInterval(() => {
      void this.checkForUpdates().catch(() => undefined);
    }, boundedMs);
    this.periodicTimer.unref?.();
  }

  stopPeriodicChecks(): void {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  async getPreferences(): Promise<DesktopUpdatePreferences> {
    return this.prefsStore.load();
  }

  async setPreferences(patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdatePreferences> {
    const next = await this.prefsStore.update(patch);
    this.lastInfo = { ...this.lastInfo, track: next.track };
    this.emitState();
    return next;
  }

  async checkForUpdates(): Promise<DesktopUpdateInfo> {
    if (this.inFlightCheck) {
      return this.inFlightCheck;
    }

    this.inFlightCheck = (async () => {
      const prefs = await this.prefsStore.load();
      this.status = 'checking';
      this.lastInfo = { ...this.lastInfo, track: prefs.track, status: 'checking', error: undefined };
      this.emitState();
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
        this.emitState();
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
        this.emitState();
        return this.getState();
      } finally {
        this.inFlightCheck = null;
      }
    })();

    return this.inFlightCheck;
  }

  async downloadUpdate(): Promise<DesktopUpdateInfo> {
    if (this.inFlightDownload) {
      return this.inFlightDownload;
    }

    this.inFlightDownload = (async () => {
      const info = this.lastInfo.available ? this.lastInfo : await this.checkForUpdates();
      if (info.available && info.downloadUrl) {
        this.status = 'downloading';
        this.lastInfo = { ...info, status: 'downloading' };
        this.emitState();
        try {
          await this.onOpenDownload?.(info.downloadUrl);
          this.status = 'downloaded';
          this.lastInfo = { ...info, status: 'downloaded' };
          this.emitState();
        } catch (err) {
          this.status = 'error';
          this.lastInfo = {
            ...info,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
          this.emitState();
          throw err;
        }
      }
      return this.getState();
    })();

    try {
      return await this.inFlightDownload;
    } finally {
      this.inFlightDownload = null;
    }
  }

  async installUpdate(): Promise<void> {
    await this.downloadUpdate();
  }

  dismissRestart(): void {
    this.restartDismissed = true;
  }

  isRestartDismissed(): boolean {
    return this.restartDismissed;
  }

  async quitAndInstall(): Promise<void> {
    if (this.lastInfo.available && this.lastInfo.downloadUrl && this.status !== 'downloaded') {
      await this.downloadUpdate();
    }
    this.onRelaunch?.();
  }

  /** Called when the app transitions to background/idle; applies update if `autoUpdateWhenIdle` is enabled. */
  async onAppIdle(): Promise<boolean> {
    if (this.inFlightCheck || this.inFlightDownload) return false;
    const prefs = await this.prefsStore.load();
    if (!prefs.autoUpdateWhenIdle || this.restartDismissed) return false;
    if (this.status === 'downloaded') {
      this.onRelaunch?.();
      return true;
    }
    return false;
  }
}
