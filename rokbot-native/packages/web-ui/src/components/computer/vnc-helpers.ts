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

export type VncPointerMode = 'trackpad' | 'direct';

export const VNC_POINTER_MODE_STORAGE_KEY = 'rokbot.vncPointerMode';
export const VNC_MIN_ZOOM = 1.0;
export const VNC_MAX_ZOOM = 4.0;
export const VNC_ZOOM_STEP = 0.25;

export interface VncStickyModifiers {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

export function clampVncZoom(scale: number): number {
  if (!Number.isFinite(scale)) return VNC_MIN_ZOOM;
  return Math.round(Math.max(VNC_MIN_ZOOM, Math.min(VNC_MAX_ZOOM, scale)) * 100) / 100;
}

export function formatVncZoomPercent(scale: number): string {
  return `${Math.round(clampVncZoom(scale) * 100)}%`;
}

export function detectDefaultPointerMode(): VncPointerMode {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return 'trackpad';
  }
  if (typeof window !== 'undefined' && 'ontouchstart' in window) {
    return 'trackpad';
  }
  return 'direct';
}

export function readLocalPointerMode(): VncPointerMode {
  try {
    const saved = window.localStorage.getItem(VNC_POINTER_MODE_STORAGE_KEY);
    if (saved === 'trackpad' || saved === 'direct') return saved;
  } catch {
    // ignore storage failures in restricted contexts
  }
  return detectDefaultPointerMode();
}

export function saveLocalPointerMode(mode: VncPointerMode): void {
  try {
    window.localStorage.setItem(VNC_POINTER_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage failures in restricted contexts
  }
}
