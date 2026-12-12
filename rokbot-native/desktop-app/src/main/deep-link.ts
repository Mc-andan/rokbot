import { parseRokBotConnectUri } from '@rokbot/protocol';
import type { DesktopDeepLink } from '../shared/desktop-bridge.js';

const LEGACY_ANCHOR_ALIASES: Record<string, string> = {
  'usage-and-billing': 'usage',
  'usage-breakdown': 'usage',
  'personal-usage': 'usage',
  plan: 'usage',
  billing: 'usage',
  'update-status': 'updates',
  'update-channel': 'updates',
  'automatic-updates': 'updates',
  computer: 'computers',
  'remote-desktop': 'computers',
  'bot-computer': 'computers',
  'local-execution': 'computers',
  egress: 'computers',
  'coding-agents': 'plugins',
  'cua-driver': 'plugins',
};

const VALID_AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/;

function parseQuery(url: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of url.searchParams.entries()) {
    out[k] = v;
  }
  return out;
}

/**
 * Parses `rokbot-local://connect?...`, `rokbot-local://agent/<id>`,
 * `rokbot-local://settings/<anchor>?...`, and legacy `grokbot://` / `sand://` URLs.
 */
export function parseDeepLink(raw: string): DesktopDeepLink | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (/(?:^|[\\/])\.\.(?:[\\/?#]|$)/.test(trimmed) || trimmed.includes('\\')) return null;

  const connect = parseRokBotConnectUri(trimmed);
  if (connect) {
    return { kind: 'connect', ...connect };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const scheme = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname
    .split('/')
    .map((s) => decodeURIComponent(s))
    .filter(Boolean);

  if (scheme === 'rokbot-local:') {
    if (host === 'agent' && segments.length >= 1) {
      const agentId = segments[0] ?? '';
      if (!VALID_AGENT_ID.test(agentId)) return null;
      return { kind: 'agent', agentId };
    }
    if (host === 'settings') {
      const rawAnchor = (segments[0] ?? 'general').toLowerCase();
      const anchor = LEGACY_ANCHOR_ALIASES[rawAnchor] ?? rawAnchor;
      const query = parseQuery(parsed);
      return { kind: 'settings', anchor, query };
    }
    return null;
  }

  if (scheme === 'grokbot:' || scheme === 'sand:') {
    if (host === 'app' && segments[0] === 'v1' && segments[1] === 'settings') {
      const query = parseQuery(parsed);
      const rawAnchor = (query.id ?? 'general').toLowerCase();
      const anchor = LEGACY_ANCHOR_ALIASES[rawAnchor] ?? rawAnchor;
      delete query.id;
      return { kind: 'settings', anchor, query };
    }
    return null;
  }

  return null;
}

/**
 * Extracts the first supported deep-link URL from CLI argv (Windows / Linux single-instance handoff).
 */
export function findDeepLinkInArgv(argv: readonly string[]): string | null {
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    if (/^(rokbot-local|grokbot|sand):\/\//i.test(arg.trim())) {
      return arg.trim();
    }
  }
  return null;
}
