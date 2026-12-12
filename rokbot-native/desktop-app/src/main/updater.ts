import type { DesktopPlatform, DesktopUpdateInfo } from '../shared/desktop-bridge.js';
import type { HostBridge } from './host-bridge.js';

export interface UpdateManifest {
  version: string;
  notes?: string;
  url?: string;
  downloadUrl?: string;
  pubDate?: string;
}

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

/**
 * Checks `/local/updates/:platform.json` on the paired Host (or an explicit `manifestUrl` override)
 * and compares semantic versions cleanly.
 */
export async function checkUpdateManifest(options: {
  currentVersion: string;
  platform: DesktopPlatform;
  hostBridge: HostBridge;
  manifestUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<DesktopUpdateInfo> {
  const slug = updatePlatformSlug(options.platform);
  let manifest: UpdateManifest | null = null;

  if (options.manifestUrl) {
    const f = options.fetchImpl ?? globalThis.fetch;
    const res = await f(options.manifestUrl, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      manifest = (await res.json()) as UpdateManifest;
    }
  } else {
    try {
      const resp = await options.hostBridge.request({
        method: 'GET',
        path: `/local/updates/${slug}.json`,
        responseType: 'json',
      });
      if (resp.status >= 200 && resp.status < 300 && resp.body && typeof resp.body === 'object') {
        manifest = resp.body as UpdateManifest;
      }
    } catch {
      // Host unpaired or unreachable; report no update without crashing.
    }
  }

  if (!manifest || typeof manifest.version !== 'string') {
    return { available: false, currentVersion: options.currentVersion };
  }

  const newer = compareSemver(manifest.version, options.currentVersion) > 0;
  return {
    available: newer,
    currentVersion: options.currentVersion,
    latestVersion: manifest.version,
    notes: manifest.notes,
    downloadUrl: manifest.downloadUrl ?? manifest.url,
  };
}
