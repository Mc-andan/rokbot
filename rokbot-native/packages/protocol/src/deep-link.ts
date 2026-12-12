export interface RokBotConnectUriParams {
  url: string;
  username?: string;
  password?: string;
  token?: string;
  auto?: boolean;
  tab?: string;
  theme?: 'light' | 'dark';
}

function parseOptionalBoolean(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '' || normalized === '1' || normalized === 'true' || normalized === 'yes') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no') {
    return false;
  }
  return undefined;
}

/**
 * Parses a `rokbot-local://connect?...` deep link into connection parameters.
 * Returns `null` for unrecognized schemes, non-connect routes, or missing/invalid `url`.
 */
export function parseRokBotConnectUri(rawUri: string): RokBotConnectUriParams | null {
  if (typeof rawUri !== 'string') return null;
  const trimmed = rawUri.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol.toLowerCase() !== 'rokbot-local:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
  const isConnectRoute =
    host === 'connect' && (path === '' || path === '/')
      ? true
      : host === '' && path === '/connect';
  if (!isConnectRoute) {
    return null;
  }

  const rawTargetUrl = parsed.searchParams.get('url')?.trim();
  if (!rawTargetUrl) {
    return null;
  }

  let validatedTarget: URL;
  try {
    validatedTarget = new URL(rawTargetUrl);
  } catch {
    return null;
  }
  if (validatedTarget.protocol !== 'http:' && validatedTarget.protocol !== 'https:') {
    return null;
  }

  const result: RokBotConnectUriParams = {
    url: rawTargetUrl,
  };

  const username = parsed.searchParams.get('username')?.trim();
  if (username) result.username = username;

  const password = parsed.searchParams.get('password')?.trim();
  if (password) result.password = password;

  const token = parsed.searchParams.get('token')?.trim();
  if (token) result.token = token;

  if (parsed.searchParams.has('auto')) {
    const auto = parseOptionalBoolean(parsed.searchParams.get('auto'));
    if (auto !== undefined) result.auto = auto;
  }

  const tab = parsed.searchParams.get('tab')?.trim();
  if (tab) result.tab = tab;

  const theme = parsed.searchParams.get('theme')?.trim().toLowerCase();
  if (theme === 'light' || theme === 'dark') {
    result.theme = theme;
  }

  return result;
}
