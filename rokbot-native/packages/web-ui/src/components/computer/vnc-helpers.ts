import type { ForeverBoxStatusResponse } from '@rokbot/protocol';
import { api } from '@/transport';

/**
 * Resolves a raw host-relative `/vnc/...` path (or absolute VNC URL) through the
 * active transport so embedded noVNC iframes connect without Bearer headers.
 */
export async function resolveBoxVncBaseUrl(rawUrl: string | null | undefined): Promise<string> {
  if (!rawUrl) return '';
  try {
    if (typeof api.transport.resolveVncUrl === 'function') {
      const resolved = await api.transport.resolveVncUrl(rawUrl);
      if (resolved) return resolved;
    }
  } catch {
    // Fall back to assetUrl when host VNC resolution throws
  }
  return api.transport.assetUrl(rawUrl);
}

/**
 * Merges query parameters into a resolved relative or absolute VNC URL while
 * preserving existing ticket / path query parameters.
 */
export function withVncQueryParams(
  resolvedUrl: string,
  params: Record<string, string | number | boolean | undefined>,
): string {
  if (!resolvedUrl) return '';
  const isRelative = !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(resolvedUrl);
  try {
    const u = isRelative
      ? new URL(resolvedUrl, 'http://local.rokbot.invalid')
      : new URL(resolvedUrl);
    for (const [key, val] of Object.entries(params)) {
      if (val === undefined) continue;
      u.searchParams.set(key, String(val));
    }
    return isRelative ? `${u.pathname}${u.search}${u.hash}` : u.toString();
  } catch {
    const entries = Object.entries(params).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return resolvedUrl;
    const sep = resolvedUrl.includes('?') ? '&' : '?';
    const qs = entries
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    return `${resolvedUrl}${sep}${qs}`;
  }
}

/**
 * Selects the VNC URL for the requested windowIndex (or primary desktop).
 */
export function pickWindowVncUrl(
  box: ForeverBoxStatusResponse | null | undefined,
  windowIndex?: number,
): string | null {
  if (!box || box.state !== 'running') return null;
  if (windowIndex !== undefined && Array.isArray(box.windows) && box.windows.length > 0) {
    const match = box.windows.find((w) => w.windowIndex === windowIndex);
    if (match?.vncUrl) return match.vncUrl;
  }
  return box.vncUrl ?? box.windows?.[0]?.vncUrl ?? null;
}
