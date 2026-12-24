import dns from 'node:dns/promises';
import net from 'node:net';

const PREVIEW_TTL_MS = 15 * 60_000;
const MAX_CACHE_ENTRIES = 200;
const MAX_HTML_BYTES = 256 * 1024;
const MAX_FAVICON_BYTES = 192 * 1024;
const MAX_IMAGE_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36 RokBotPreview/1.0';

const previewCache = new Map();

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(rawIp) {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
  }
  if (/^fc|^fd|^fe8|^fe9|^fea|^feb/.test(ip)) return true;
  return false;
}

function isBlockedIpAddress(ip) {
  const clean = ip.replace(/^\[|\]$/g, '');
  const kind = net.isIP(clean);
  if (kind === 4) return isPrivateIpv4(clean);
  if (kind === 6) return isPrivateIpv6(clean);
  return true;
}

async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return null;
  }
  if (net.isIP(host)) {
    return isBlockedIpAddress(host) ? null : parsed;
  }
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records.length) return null;
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function readBodyCapped(resp, maxBytes) {
  const cl = Number(resp.headers.get('content-length') || 0);
  if (cl > maxBytes) {
    await resp.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = resp.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
    }
  } catch {
    return chunks.length ? Buffer.concat(chunks) : null;
  }
  return Buffer.concat(chunks);
}

async function fetchSafeWithRedirects(initialUrl, timeoutMs, maxBytes, accept) {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const safeUrl = await assertSafePublicUrl(current);
    if (!safeUrl) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept,
          'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        await resp.body?.cancel().catch(() => undefined);
        if (!loc || hop === MAX_REDIRECTS) return null;
        current = new URL(loc, safeUrl).toString();
        continue;
      }
      if (!resp.ok) {
        await resp.body?.cancel().catch(() => undefined);
        return null;
      }
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      const buffer = await readBodyCapped(resp, maxBytes);
      if (!buffer) return null;
      return { finalUrl: safeUrl.toString(), contentType, buffer };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

function decodeHtmlEntities(raw) {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function resolveMaybeUrl(candidate, baseUrl) {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return undefined;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return undefined;
    return resolved.toString();
  } catch {
    return undefined;
  }
}

async function fetchImageAsDataUrl(url, maxBytes) {
  const fetched = await fetchSafeWithRedirects(url, 3000, maxBytes, 'image/*,*/*;q=0.5');
  if (!fetched || fetched.buffer.length === 0) return undefined;
  let mime = fetched.contentType.split(';')[0]?.trim() || '';
  if (!mime.startsWith('image/')) {
    if (/\.ico(\?|$)/i.test(fetched.finalUrl)) mime = 'image/x-icon';
    else if (/\.png(\?|$)/i.test(fetched.finalUrl)) mime = 'image/png';
    else if (/\.jpe?g(\?|$)/i.test(fetched.finalUrl)) mime = 'image/jpeg';
    else if (/\.webp(\?|$)/i.test(fetched.finalUrl)) mime = 'image/webp';
    else if (/\.svg(\?|$)/i.test(fetched.finalUrl)) mime = 'image/svg+xml';
    else return undefined;
  }
  if (mime === 'image/svg+xml') {
    const text = fetched.buffer.toString('utf8');
    if (/<script\b/i.test(text)) return undefined;
  }
  return `data:${mime};base64,${fetched.buffer.toString('base64')}`;
}

function putCache(url, value) {
  if (previewCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = previewCache.keys().next().value;
    if (oldest) previewCache.delete(oldest);
  }
  previewCache.set(url, { expiresAt: Date.now() + PREVIEW_TTL_MS, value });
}

export async function fetchLegacyLinkPreview(rawUrl, opts = {}) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) return { ok: false, cached: false, preview: null };

  const cached = previewCache.get(trimmed);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.value, cached: true };
  }
  if (opts.cacheOnly) {
    return { ok: false, cached: false, preview: null };
  }

  const safeTarget = await assertSafePublicUrl(trimmed);
  if (!safeTarget) {
    return { ok: false, cached: false, preview: null };
  }

  const hostname = safeTarget.hostname.replace(/^www\./i, '');
  const htmlFetch = await fetchSafeWithRedirects(
    safeTarget.toString(),
    4500,
    MAX_HTML_BYTES,
    'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
  );
  if (!htmlFetch) {
    const val = { ok: false, preview: null };
    putCache(trimmed, val);
    return { ...val, cached: false };
  }

  const ct = htmlFetch.contentType;
  if (ct.startsWith('image/') && htmlFetch.buffer.length <= MAX_IMAGE_BYTES) {
    const mime = ct.split(';')[0]?.trim() || 'image/png';
    if (mime === 'image/svg+xml' && /<script\b/i.test(htmlFetch.buffer.toString('utf8'))) {
      return { ok: false, cached: false, preview: null };
    }
    const preview = {
      url: trimmed,
      canonicalUrl: htmlFetch.finalUrl,
      title: hostname,
      hostname,
      imageDataUrl: `data:${mime};base64,${htmlFetch.buffer.toString('base64')}`,
      fetchedAt: Date.now(),
    };
    const val = { ok: true, preview };
    putCache(trimmed, val);
    return { ...val, cached: false };
  }

  const html = htmlFetch.buffer.toString('utf8');
  const headMatch = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html);
  const headHtml = headMatch ? headMatch[1] : html.slice(0, 64 * 1024);

  const meta = {};
  const metaRe = /<meta\b[^>]*>/gi;
  let mm;
  while ((mm = metaRe.exec(headHtml)) !== null) {
    const attrs = parseAttributes(mm[0]);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !meta[key]) {
      meta[key] = attrs.content;
    }
  }

  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(headHtml);
  const titleTag = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')) : undefined;
  const title = (meta['og:title'] || meta['twitter:title'] || titleTag || hostname).slice(0, 200);
  const description = (meta['og:description'] || meta['twitter:description'] || meta.description || '').slice(0, 400) || undefined;
  const siteName = (meta['og:site_name'] || meta['application-name'] || hostname).slice(0, 120);

  let canonicalUrl = htmlFetch.finalUrl;
  let iconUrl;
  const linkRe = /<link\b[^>]*>/gi;
  let lm;
  while ((lm = linkRe.exec(headHtml)) !== null) {
    const attrs = parseAttributes(lm[0]);
    const rel = (attrs.rel || '').toLowerCase();
    const tokens = rel.split(/\s+/);
    if (tokens.includes('canonical') && attrs.href) {
      canonicalUrl = resolveMaybeUrl(attrs.href, htmlFetch.finalUrl) || canonicalUrl;
    }
    if (!iconUrl && (tokens.includes('icon') || tokens.includes('shortcut') || tokens.includes('apple-touch-icon'))) {
      iconUrl = resolveMaybeUrl(attrs.href, htmlFetch.finalUrl);
    }
  }
  const ogImageUrl = resolveMaybeUrl(meta['og:image:secure_url'] || meta['og:image'] || meta['twitter:image'], htmlFetch.finalUrl);
  const fallbackIconUrl = (() => {
    try {
      return `${new URL(htmlFetch.finalUrl).origin}/favicon.ico`;
    } catch {
      return undefined;
    }
  })();

  const [imageDataUrl, faviconDataUrl] = await Promise.all([
    ogImageUrl ? fetchImageAsDataUrl(ogImageUrl, MAX_IMAGE_BYTES) : Promise.resolve(undefined),
    fetchImageAsDataUrl(iconUrl || fallbackIconUrl, MAX_FAVICON_BYTES).then(async (res) => {
      if (res) return res;
      if (iconUrl && fallbackIconUrl && iconUrl !== fallbackIconUrl) {
        return fetchImageAsDataUrl(fallbackIconUrl, MAX_FAVICON_BYTES);
      }
      return undefined;
    }),
  ]);

  const preview = {
    url: trimmed,
    canonicalUrl,
    title,
    ...(description ? { description } : {}),
    siteName,
    hostname,
    ...(imageDataUrl ? { imageDataUrl } : {}),
    ...(faviconDataUrl ? { faviconDataUrl } : {}),
    fetchedAt: Date.now(),
  };
  const val = { ok: true, preview };
  putCache(trimmed, val);
  return { ...val, cached: false };
}
