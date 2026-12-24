import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { buildCodexOAuthHeaders } from '../kernel/model-catalog.js';
import type { FetchLike } from '../kernel/providers/types.js';
import { isBlockedIpv4, isBlockedIpv6 } from './link-preview.js';

export type ExternalOAuthResolver = (accountId: string) => Promise<{
  token: string;
  oauthProviderId: string;
  chatgptAccountId?: string | null;
}>;

const oauthResolvers = new Map<string, ExternalOAuthResolver>();

export function registerExternalOAuthResolver(dataDir: string, resolver: ExternalOAuthResolver): void {
  oauthResolvers.set(path.resolve(dataDir), resolver);
}

export function unregisterExternalOAuthResolver(dataDir: string): void {
  oauthResolvers.delete(path.resolve(dataDir));
}

function getExternalOAuthResolver(dataDir: string): ExternalOAuthResolver | undefined {
  return oauthResolvers.get(path.resolve(dataDir));
}

interface CachedJsonEntry<T> {
  mtimeMs: number;
  size: number;
  value: T;
}

const configCache = new Map<string, CachedJsonEntry<unknown>>();

function readJsonCached<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) {
      configCache.delete(filePath);
      return fallback;
    }
    const stat = fs.statSync(filePath);
    const cached = configCache.get(filePath) as CachedJsonEntry<T> | undefined;
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.value;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as T;
    configCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, value: parsed });
    return parsed;
  } catch {
    return fallback;
  }
}

export function clearExternalServiceConfigCache(): void {
  configCache.clear();
}

/* -------------------------------------------------------------------------- */
/*                                 voice.json                                 */
/* -------------------------------------------------------------------------- */

export interface VoiceCandidateConfig {
  id: string;
  name: string;
  provider?: string;
  referenceId?: string;
  voice?: string;
  keywords?: string[];
  languages?: string[];
}

export interface VoiceFileConfig {
  version?: number;
  enabled?: boolean;
  tts?: {
    provider?: string;
    endpoint?: string;
    model?: string;
    referenceId?: string;
    voice?: string;
    apiKeySource?: string;
    apiKey?: string;
    providerId?: string;
    oauthAccountId?: string;
    speed?: number;
    latency?: string;
    timeoutMs?: number;
  };
  selection?: {
    enabled?: boolean;
    candidates?: VoiceCandidateConfig[];
  };
}

export interface VoiceOptionItem {
  id: string;
  name: string;
  language?: string;
  keywords?: string[];
  referenceId?: string;
  voice?: string;
  previewText: string;
}

const DEFAULT_VOICE_OPTIONS: VoiceOptionItem[] = [
  { id: 'alloy', name: 'Alloy', language: 'en', previewText: 'Hello, I am Alloy.' },
  { id: 'nova', name: 'Nova', language: 'en', previewText: 'Hi there, I am Nova.' },
  { id: 'shimmer', name: 'Shimmer', language: 'zh', previewText: '你好，我是 Shimmer。' },
  { id: 'echo', name: 'Echo', language: 'en', previewText: 'Echo ready for voice chat.' },
];

export function readVoiceConfig(dataDir: string): VoiceFileConfig | null {
  return readJsonCached<VoiceFileConfig | null>(path.join(dataDir, 'voice.json'), null);
}

export function isVoiceCallsEnabled(dataDir: string): boolean {
  return readVoiceConfig(dataDir)?.enabled === true;
}

export function getVoiceOptions(dataDir: string): {
  automatic: boolean;
  voices: VoiceOptionItem[];
  speed: { min: number; max: number; default: number };
  speeds: number[];
  defaults: { voiceId: string; speed: number };
} {
  const cfg = readVoiceConfig(dataDir);
  const candidates = Array.isArray(cfg?.selection?.candidates) ? cfg!.selection!.candidates! : [];
  const rawDefaultSpeed =
    typeof cfg?.tts?.speed === 'number' && Number.isFinite(cfg.tts.speed)
      ? Math.round(Math.max(0.5, Math.min(2.0, cfg.tts.speed)) * 100) / 100
      : 1.0;

  if (candidates.length > 0) {
    const voices: VoiceOptionItem[] = candidates
      .filter((c) => c && typeof c.id === 'string' && c.id.trim().length > 0)
      .map((c) => {
        const lang = Array.isArray(c.languages) && c.languages[0] ? String(c.languages[0]) : undefined;
        const name = String(c.name || c.id).trim();
        const isZh = lang ? lang.toLowerCase().startsWith('zh') : /[\u4e00-\u9fff]/.test(name);
        return {
          id: c.id.trim(),
          name,
          ...(lang ? { language: lang } : {}),
          ...(Array.isArray(c.keywords) && c.keywords.length > 0 ? { keywords: c.keywords } : {}),
          ...(typeof c.referenceId === 'string' && c.referenceId ? { referenceId: c.referenceId } : {}),
          ...(typeof c.voice === 'string' && c.voice ? { voice: c.voice } : {}),
          previewText: isZh ? `你好，我是${name}。` : `Hello, I am ${name}.`,
        };
      });

    if (voices.length > 0) {
      const configuredRef = cfg?.tts?.referenceId?.trim() || cfg?.tts?.voice?.trim() || '';
      const matchedDefault = configuredRef
        ? voices.find((v) => v.id === configuredRef || v.referenceId === configuredRef || v.voice === configuredRef)
        : undefined;
      return {
        automatic: cfg?.selection?.enabled !== false,
        voices,
        speed: { min: 0.5, max: 2.0, default: rawDefaultSpeed },
        speeds: [0.75, 1.0, 1.25, 1.5],
        defaults: {
          voiceId: matchedDefault?.id ?? voices[0]!.id,
          speed: rawDefaultSpeed,
        },
      };
    }
  }

  const fallbackDefault = cfg?.tts?.voice?.trim() || cfg?.tts?.referenceId?.trim() || 'alloy';
  return {
    automatic: cfg?.selection?.enabled !== false,
    voices: DEFAULT_VOICE_OPTIONS,
    speed: { min: 0.5, max: 2.0, default: rawDefaultSpeed },
    speeds: [0.75, 1.0, 1.25, 1.5],
    defaults: { voiceId: fallbackDefault, speed: rawDefaultSpeed },
  };
}

function resolveTtsApiKey(dataDir: string, cfg: VoiceFileConfig): string {
  const tts = cfg.tts;
  if (!tts) return '';
  if (tts.apiKeySource === 'speech') {
    const speech = readSpeechConfig(dataDir);
    if (!speech?.apiKey || !speech.endpoint || !tts.endpoint) return '';
    try {
      return new URL(tts.endpoint).origin === new URL(speech.endpoint).origin ? speech.apiKey : '';
    } catch {
      return '';
    }
  }
  return typeof tts.apiKey === 'string' ? tts.apiKey.trim() : '';
}

const GENERIC_VOICE_ALIASES = new Set([
  'alloy',
  'echo',
  'fable',
  'onyx',
  'nova',
  'shimmer',
  'gentle-female',
  'calm-narrator',
  'crisp-studio',
  'zh-cn-xiaoxiaoneural',
  'zh-cn-yunxineural',
]);

function resolveVoiceTarget(
  cfg: VoiceFileConfig,
  requestedVoice?: string,
): { provider: string; referenceId: string; voice: string } {
  const tts = cfg.tts ?? {};
  const defaultProvider = (tts.provider ?? 'openai').trim().toLowerCase();
  const candidates = Array.isArray(cfg.selection?.candidates) ? cfg.selection!.candidates! : [];
  const needle = (requestedVoice ?? '').trim();
  const hasConfiguredTarget = Boolean(tts.voice?.trim() || tts.referenceId?.trim() || candidates.length > 0);

  if (needle && needle.toLowerCase() !== 'auto') {
    const match = candidates.find(
      (c) =>
        c.id === needle ||
        c.referenceId === needle ||
        c.voice === needle ||
        c.name === needle,
    );
    if (match) {
      return {
        provider: (match.provider ?? defaultProvider).trim().toLowerCase(),
        referenceId: match.referenceId?.trim() || '',
        voice: match.voice?.trim() || match.referenceId?.trim() || match.id,
      };
    }
    if (!(GENERIC_VOICE_ALIASES.has(needle.toLowerCase()) && hasConfiguredTarget)) {
      return {
        provider: defaultProvider,
        referenceId: defaultProvider === 'fish' ? needle : (tts.referenceId?.trim() || ''),
        voice: needle,
      };
    }
  }

  const first = candidates[0];
  if (first && !tts.referenceId && !tts.voice) {
    return {
      provider: (first.provider ?? defaultProvider).trim().toLowerCase(),
      referenceId: first.referenceId?.trim() || '',
      voice: first.voice?.trim() || first.referenceId?.trim() || first.id,
    };
  }

  return {
    provider: defaultProvider,
    referenceId: tts.referenceId?.trim() || '',
    voice: tts.voice?.trim() || tts.referenceId?.trim() || 'alloy',
  };
}

export async function synthesizeSpeechFromConfig(
  dataDir: string,
  opts: {
    text: string;
    voice?: string;
    speed?: number;
    signal?: AbortSignal;
    fetchImpl?: FetchLike;
  },
): Promise<{ buffer: Buffer; contentType: string; isFallback: false } | null> {
  const cfg = readVoiceConfig(dataDir);
  const endpoint = cfg?.tts?.endpoint?.trim();
  if (!cfg || !endpoint || cfg.enabled === false) {
    return null;
  }
  if (opts.signal?.aborted) return null;

  const fetchFn: FetchLike = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  let apiKey = resolveTtsApiKey(dataDir, cfg);
  if (!apiKey && cfg.tts?.oauthAccountId) {
    const resolver = getExternalOAuthResolver(dataDir);
    if (resolver) {
      try {
        const resolved = await resolver(cfg.tts.oauthAccountId);
        apiKey = resolved.token;
      } catch {
        return null;
      }
    }
  }
  const target = resolveVoiceTarget(cfg, opts.voice);
  const speed =
    typeof opts.speed === 'number' && Number.isFinite(opts.speed)
      ? Math.round(Math.max(0.5, Math.min(2.0, opts.speed)) * 100) / 100
      : typeof cfg.tts?.speed === 'number' && Number.isFinite(cfg.tts.speed)
        ? Math.round(Math.max(0.5, Math.min(2.0, cfg.tts.speed)) * 100) / 100
        : 1.0;
  const timeoutMs = typeof cfg.tts?.timeoutMs === 'number' && cfg.tts.timeoutMs >= 1000 ? cfg.tts.timeoutMs : 20_000;
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([timeoutSig, opts.signal]) : timeoutSig;

  const isFish =
    target.provider === 'fish' ||
    (/fish\.audio/i.test(endpoint) && !endpoint.includes('/v1/audio/speech')) ||
    endpoint.endsWith('/v1/tts');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
  if (isFish && cfg.tts?.model) {
    headers.model = cfg.tts.model;
  }

  const fishRefId = target.referenceId || (isFish && target.voice ? target.voice : '');
  const body = isFish
    ? JSON.stringify({
        text: opts.text,
        format: 'mp3',
        latency: cfg.tts?.latency ?? 'balanced',
        prosody: { speed },
        ...(fishRefId ? { reference_id: fishRefId } : {}),
      })
    : JSON.stringify({
        model: cfg.tts?.model || 'tts-1',
        input: opts.text,
        voice: target.voice || target.referenceId || 'alloy',
        speed,
        response_format: 'mp3',
      });

  try {
    const resp = await fetchFn(endpoint, { method: 'POST', headers, body, signal });
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    const rawCt = (resp.headers.get('content-type') ?? '').toLowerCase();
    if (buf.length === 0 || rawCt.includes('application/json') || rawCt.includes('text/')) {
      return null;
    }
    const contentType = rawCt.includes('wav')
      ? 'audio/wav'
      : rawCt.includes('audio/')
        ? rawCt.split(';')[0]!.trim()
        : 'audio/mpeg';
    return { buffer: buf, contentType, isFallback: false };
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                                 speech.json                                */
/* -------------------------------------------------------------------------- */

export interface SpeechFileConfig {
  version?: number;
  enabled?: boolean;
  provider?: string;
  providerId?: string;
  oauthAccountId?: string;
  endpoint?: string;
  apiKey?: string;
  model?: string;
  language?: string;
  timeoutMs?: number;
}

export function readSpeechConfig(dataDir: string): SpeechFileConfig | null {
  return readJsonCached<SpeechFileConfig | null>(path.join(dataDir, 'speech.json'), null);
}

const MIME_TO_EXT: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
};

export function cleanSttTranscript(text: unknown): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<\|[^|<>]*\|>/g, ' ')
    .replace(/\[(?:电话中的声音|混响|背景音乐|音乐|掌声|笑声|咳嗽|呼吸|噪音|噪声|静音|杂音|环境音)\]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export async function transcribeAudio(
  dataDir: string,
  opts: {
    audio: Buffer;
    mimeType?: string;
    filename?: string;
    language?: string;
    signal?: AbortSignal;
    fetchImpl?: FetchLike;
    resolveOAuthToken?: ExternalOAuthResolver;
  },
): Promise<{ text: string; language?: string; provider: string } | null> {
  const cfg = readSpeechConfig(dataDir);
  const endpoint = cfg?.endpoint?.trim();
  if (!cfg || cfg.enabled === false || !endpoint) {
    return null;
  }
  if (opts.audio.length === 0 || opts.signal?.aborted) {
    return null;
  }

  const fetchFn: FetchLike = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const mimeType = (opts.mimeType ?? 'audio/wav').split(';')[0]!.trim().toLowerCase() || 'audio/wav';
  const ext = MIME_TO_EXT[mimeType] ?? 'wav';
  const filename = opts.filename?.trim() || `recording.${ext}`;
  const language = (opts.language ?? cfg.language ?? '').trim();

  const isCodexDictation =
    cfg.provider === 'openai-codex' ||
    cfg.model === 'codex-transcribe' ||
    endpoint.toLowerCase().includes('chatgpt.com/backend-api');

  let authToken = cfg.apiKey?.trim() || '';
  let chatgptAccountId: string | null = null;
  if (!authToken && cfg.oauthAccountId) {
    const resolver = opts.resolveOAuthToken ?? getExternalOAuthResolver(dataDir);
    if (!resolver) return null;
    try {
      const resolved = await resolver(cfg.oauthAccountId);
      authToken = resolved.token;
      chatgptAccountId = resolved.chatgptAccountId ?? null;
    } catch {
      return null;
    }
  }

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(opts.audio)], { type: mimeType }), isCodexDictation ? `audio.${ext}` : filename);
  if (!isCodexDictation && cfg.model?.trim()) {
    form.append('model', cfg.model.trim());
  }
  if (language && language.toLowerCase() !== 'auto') {
    form.append('language', language);
  }
  if (!isCodexDictation) {
    form.append('response_format', 'json');
  }

  const timeoutMs = typeof cfg.timeoutMs === 'number' && cfg.timeoutMs >= 1000 ? cfg.timeoutMs : 30_000;
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([timeoutSig, opts.signal]) : timeoutSig;

  const targetEndpoint = isCodexDictation
    ? endpoint.replace(/\/codex\/?$/i, '').replace(/\/+$/, '').endsWith('/transcribe')
      ? endpoint
      : 'https://chatgpt.com/backend-api/transcribe'
    : endpoint;

  const headers: Record<string, string> = isCodexDictation && authToken
    ? buildCodexOAuthHeaders(authToken, chatgptAccountId)
    : {
        Accept: 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      };

  try {
    const resp = await fetchFn(targetEndpoint, {
      method: 'POST',
      headers,
      body: form as unknown as RequestInit['body'],
      signal,
    });
    if (!resp.ok) return null;
    const rawText = await resp.text();
    let parsedText = rawText;
    let detectedLang: string | undefined = language || undefined;
    try {
      const json = JSON.parse(rawText) as { text?: unknown; language?: unknown };
      if (typeof json.text === 'string') parsedText = json.text;
      if (typeof json.language === 'string' && json.language.trim()) detectedLang = json.language.trim();
    } catch {
      // treat as plain text transcript
    }
    const cleaned = cleanSttTranscript(parsedText);
    return {
      text: cleaned,
      ...(detectedLang ? { language: detectedLang } : {}),
      provider: cfg.provider || 'openai',
    };
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*                                 media.json                                 */
/* -------------------------------------------------------------------------- */

export interface MediaProviderConfig {
  id: string;
  name?: string;
  adapter: string;
  baseUrl: string;
  enabled?: boolean;
  apiKey?: string;
  oauthAccountId?: string;
}

export interface MediaModelConfig {
  id: string;
  providerId: string;
  model: string;
  kind: string;
  enabled?: boolean;
  name?: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface MediaFileConfig {
  version?: number;
  providers?: MediaProviderConfig[];
  models?: MediaModelConfig[];
  defaults?: {
    image?: string;
    video?: string;
    watchVideo?: string;
    videoReview?: string;
  };
}

export function readMediaConfig(dataDir: string): MediaFileConfig | null {
  return readJsonCached<MediaFileConfig | null>(path.join(dataDir, 'media.json'), null);
}

function isUnreachableLocalSidecarUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.hostname.toLowerCase() === 'host.docker.internal' && u.port === '18765';
  } catch {
    return true;
  }
}

export async function generateMediaImage(
  dataDir: string,
  opts: {
    prompt: string;
    size?: string;
    signal?: AbortSignal;
    fetchImpl?: FetchLike;
    resolveOAuthToken?: ExternalOAuthResolver;
  },
): Promise<{ buffer: Buffer; mimeType: string; model: string; providerId: string } | null> {
  const cfg = readMediaConfig(dataDir);
  if (!cfg || !Array.isArray(cfg.providers) || !Array.isArray(cfg.models)) {
    return null;
  }
  const providersById = new Map<string, MediaProviderConfig>();
  for (const p of cfg.providers) {
    if (!p || typeof p.id !== 'string') continue;
    if (p.enabled === false) continue;
    if (p.adapter !== 'openai-images' && p.adapter !== 'chatgpt-codex-images') continue;
    if (!p.baseUrl || isUnreachableLocalSidecarUrl(p.baseUrl)) continue;
    providersById.set(p.id, p);
  }
  if (providersById.size === 0) return null;

  const eligibleModels = cfg.models.filter(
    (m) => m && m.enabled !== false && m.kind === 'image' && providersById.has(m.providerId),
  );
  if (eligibleModels.length === 0) return null;

  const defaultId = cfg.defaults?.image?.trim();
  const ordered = defaultId
    ? [
        ...eligibleModels.filter((m) => m.id === defaultId),
        ...eligibleModels.filter((m) => m.id !== defaultId),
      ]
    : eligibleModels;

  const fetchFn: FetchLike = opts.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const timeoutSig = AbortSignal.timeout(45_000);
  const signal = opts.signal ? AbortSignal.any([timeoutSig, opts.signal]) : timeoutSig;

  for (const model of ordered) {
    const provider = providersById.get(model.providerId);
    if (!provider) continue;
    const base = provider.baseUrl.replace(/\/+$/, '');

    let authToken = provider.apiKey?.trim() || '';
    let chatgptAccountId: string | null = null;
    if (!authToken && provider.oauthAccountId) {
      const resolver = opts.resolveOAuthToken ?? getExternalOAuthResolver(dataDir);
      if (!resolver) continue;
      try {
        const resolved = await resolver(provider.oauthAccountId);
        authToken = resolved.token;
        chatgptAccountId = resolved.chatgptAccountId ?? null;
      } catch {
        continue;
      }
    }

    if (provider.adapter === 'chatgpt-codex-images') {
      if (!authToken) continue;
      try {
        const resp = await fetchFn(`${base}/responses`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...buildCodexOAuthHeaders(authToken, chatgptAccountId, { stream: true }),
          },
          body: JSON.stringify({
            model: 'gpt-5.4',
            store: false,
            stream: true,
            instructions: 'Generate the requested image using the image_generation tool.',
            input: [{ role: 'user', content: opts.prompt }],
            tools: [{ type: 'image_generation', ...(opts.size ? { size: opts.size } : {}) }],
          }),
          signal,
        });
        if (!resp.ok) continue;
        const sseText = await resp.text();
        let b64Result = '';
        for (const line of sseText.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const ev = JSON.parse(dataStr) as {
              type?: string;
              result?: string;
              item?: { type?: string; result?: string };
              response?: { output?: Array<{ type?: string; result?: string }> };
            };
            if (ev.item?.type === 'image_generation_call' && typeof ev.item.result === 'string' && ev.item.result.trim()) {
              b64Result = ev.item.result.trim();
            } else if (ev.type?.includes('image_generation_call') && typeof ev.result === 'string' && ev.result.trim()) {
              b64Result = ev.result.trim();
            } else if (Array.isArray(ev.response?.output)) {
              for (const out of ev.response.output) {
                if (out?.type === 'image_generation_call' && typeof out.result === 'string' && out.result.trim()) {
                  b64Result = out.result.trim();
                }
              }
            }
          } catch {
            // ignore non-JSON SSE lines
          }
        }
        if (b64Result) {
          const buffer = Buffer.from(b64Result, 'base64');
          if (buffer.length > 0) {
            return { buffer, mimeType: detectImageMime(buffer), model: model.model, providerId: provider.id };
          }
        }
      } catch {
        // try next eligible provider/model
      }
      continue;
    }

    const endpoint = `${base}/images/generations`;
    const bodyObj: Record<string, unknown> = {
      ...(model.parameters ?? {}),
      model: model.model,
      prompt: opts.prompt,
      n: 1,
      ...(opts.size ? { size: opts.size } : {}),
    };
    try {
      const resp = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(bodyObj),
        signal,
      });
      if (!resp.ok) continue;
      const json = (await resp.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const first = Array.isArray(json?.data) ? json.data[0] : undefined;
      if (!first) continue;

      if (typeof first.b64_json === 'string' && first.b64_json.trim()) {
        const buffer = Buffer.from(first.b64_json.trim(), 'base64');
        if (buffer.length > 0) {
          const mimeType = detectImageMime(buffer);
          return { buffer, mimeType, model: model.model, providerId: provider.id };
        }
      }
      if (typeof first.url === 'string' && first.url.trim()) {
        const imgRes = await fetchFn(first.url.trim(), { method: 'GET', signal });
        if (imgRes.ok) {
          const buffer = Buffer.from(await imgRes.arrayBuffer());
          if (buffer.length > 0) {
            const ct = (imgRes.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
            const mimeType = ct.startsWith('image/') ? ct : detectImageMime(buffer);
            return { buffer, mimeType, model: model.model, providerId: provider.id };
          }
        }
      }
    } catch {
      // try next eligible provider/model
    }
  }
  return null;
}

function detectImageMime(buf: Buffer): string {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return 'image/png';
}

/* -------------------------------------------------------------------------- */
/*                              web-services.json                             */
/* -------------------------------------------------------------------------- */

export interface WebProviderConfig {
  id: string;
  name?: string;
  adapter: string;
  baseUrl: string;
  apiKey?: string;
  enabled?: boolean;
  model?: string;
}

export interface WebServicesFileConfig {
  version?: number;
  providers?: WebProviderConfig[];
  defaults?: {
    search?: string;
    fetch?: string;
  };
  models?: Array<{ model: string; search?: string; fetch?: string }>;
}

export function readWebServicesConfig(dataDir: string): WebServicesFileConfig | null {
  return readJsonCached<WebServicesFileConfig | null>(path.join(dataDir, 'web-services.json'), null);
}

function resolveWebProvider(
  cfg: WebServicesFileConfig | null,
  kind: 'search' | 'fetch',
): WebProviderConfig | null {
  if (!cfg || !Array.isArray(cfg.providers)) return null;
  const enabled = cfg.providers.filter((p) => p && p.enabled !== false && p.baseUrl);
  const preferredId = cfg.defaults?.[kind]?.trim();
  if (preferredId) {
    const found = enabled.find((p) => p.id === preferredId);
    if (found) return found;
  }
  if (kind === 'fetch') {
    return enabled.find((p) => p.adapter !== 'responses-search') ?? null;
  }
  return enabled[0] ?? null;
}

export async function runWebSearch(
  dataDir: string,
  query: string,
  maxResults = 8,
  fetchImpl?: FetchLike,
): Promise<{
  ok: boolean;
  answer?: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  error?: string;
}> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { ok: false, results: [], error: 'query is required' };
  }
  const cfg = readWebServicesConfig(dataDir);
  const provider = resolveWebProvider(cfg, 'search');
  if (!provider) {
    return { ok: false, results: [], error: 'Web search is not configured in web-services.json' };
  }

  const fetchFn: FetchLike = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const base = provider.baseUrl.replace(/\/+$/, '');
  const signal = AbortSignal.timeout(45_000);

  try {
    if (provider.adapter === 'responses-search') {
      const resp = await fetchFn(`${base}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.apiKey?.trim() ? { Authorization: `Bearer ${provider.apiKey.trim()}` } : {}),
        },
        body: JSON.stringify({
          model: provider.model || 'gpt-4o-mini',
          tools: [{ type: 'web_search' }],
          tool_choice: 'required',
          store: false,
          input: `Search the web for the following query. Return a concise factual answer with source citations.\n${cleanQuery}`,
        }),
        signal,
      });
      if (!resp.ok) {
        return { ok: false, results: [], error: `Web search HTTP ${resp.status}` };
      }
      const data = (await resp.json()) as {
        output?: Array<{
          type?: string;
          content?: Array<{
            type?: string;
            text?: string;
            annotations?: Array<{ type?: string; url?: string; title?: string }>;
          }>;
        }>;
      };
      const output = Array.isArray(data.output) ? data.output : [];
      const contentItems = output.flatMap((o) => (o.type === 'message' && Array.isArray(o.content) ? o.content : []));
      const answer = contentItems
        .filter((c) => c.type === 'output_text' && typeof c.text === 'string')
        .map((c) => c.text!)
        .join('\n')
        .trim();
      const citations = contentItems
        .flatMap((c) => (Array.isArray(c.annotations) ? c.annotations : []))
        .filter((a) => a.type === 'url_citation' && typeof a.url === 'string');
      const results = citations.slice(0, maxResults).map((c) => ({
        title: String(c.title || c.url),
        url: String(c.url),
        snippet: '',
      }));
      return { ok: true, ...(answer ? { answer } : {}), results };
    }

    if (provider.adapter === 'anthropic-tools') {
      const resp = await fetchFn(`${base}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...(provider.apiKey?.trim() ? { 'x-api-key': provider.apiKey.trim() } : {}),
        },
        body: JSON.stringify({
          model: provider.model || 'claude-sonnet-4-20250514',
          max_tokens: 4096,
          tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1 }],
          tool_choice: { type: 'auto' },
          messages: [{ role: 'user', content: `Use web_search to search and summarize: ${cleanQuery}` }],
        }),
        signal,
      });
      if (!resp.ok) return { ok: false, results: [], error: `Web search HTTP ${resp.status}` };
      const json = (await resp.json()) as {
        content?: Array<{ type?: string; text?: string; content?: Array<{ title?: string; url?: string }> }>;
      };
      const items = Array.isArray(json.content) ? json.content : [];
      const answer = items.filter((i) => i.type === 'text' && i.text).map((i) => i.text!).join('\n').trim();
      const refs = items
        .filter((i) => i.type === 'web_search_tool_result' && Array.isArray(i.content))
        .flatMap((i) => i.content!);
      return {
        ok: true,
        ...(answer ? { answer } : {}),
        results: refs.slice(0, maxResults).map((r) => ({
          title: String(r.title || r.url || ''),
          url: String(r.url || ''),
          snippet: '',
        })),
      };
    }

    const endpointPath = provider.adapter === 'deepseek-tools' ? '/v1/tools/search' : '/search';
    const resp = await fetchFn(`${base}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(provider.apiKey?.trim() ? { Authorization: `Bearer ${provider.apiKey.trim()}` } : {}),
      },
      body: JSON.stringify({ query: cleanQuery, count: maxResults, need_content: true }),
      signal,
    });
    if (!resp.ok) return { ok: false, results: [], error: `Web search HTTP ${resp.status}` };
    const json = (await resp.json()) as {
      answer?: string;
      results?: Array<{ title?: string; url?: string; text?: string; content?: string; snippet?: string; summary?: string }>;
      documents?: Array<{ title?: string; url?: string; text?: string; content?: string; snippet?: string; summary?: string }>;
    };
    const rawList = Array.isArray(json.results) ? json.results : Array.isArray(json.documents) ? json.documents : [];
    return {
      ok: true,
      ...(typeof json.answer === 'string' && json.answer.trim() ? { answer: json.answer.trim() } : {}),
      results: rawList.slice(0, maxResults).map((item) => ({
        title: String(item.title ?? item.url ?? ''),
        url: String(item.url ?? ''),
        snippet: String(item.snippet ?? item.summary ?? item.text ?? item.content ?? '').slice(0, 2000),
      })),
    };
  } catch (err) {
    return { ok: false, results: [], error: err instanceof Error ? err.message : String(err) };
  }
}

async function assertSafePublicUrl(rawUrl: string, skipDns: boolean): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata' ||
    host.startsWith('metadata.')
  ) {
    throw new Error(`Blocked private or local hostname: ${host}`);
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4 && isBlockedIpv4(host)) {
    throw new Error(`Blocked private IPv4 address: ${host}`);
  }
  if (ipVer === 6 && isBlockedIpv6(host)) {
    throw new Error(`Blocked private IPv6 address: ${host}`);
  }
  if (ipVer === 0 && !skipDns) {
    const addrs = await dns.promises.lookup(host, { all: true });
    for (const a of addrs) {
      if (a.family === 4 && isBlockedIpv4(a.address)) {
        throw new Error(`Blocked resolved private IPv4 address for ${host}`);
      }
      if (a.family === 6 && isBlockedIpv6(a.address)) {
        throw new Error(`Blocked resolved private IPv6 address for ${host}`);
      }
    }
  }
  return parsed;
}

function htmlToCleanText(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1]!.replace(/\s+/g, ' ').trim() : '';
  const stripped = html
    .replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: stripped };
}

export async function runWebFetch(
  dataDir: string,
  rawUrl: string,
  maxChars = 20_000,
  fetchImpl?: FetchLike,
): Promise<{ ok: boolean; url: string; title?: string; content: string; truncated?: boolean; error?: string }> {
  let targetUrl: URL;
  try {
    targetUrl = await assertSafePublicUrl(rawUrl, Boolean(fetchImpl));
  } catch (err) {
    return { ok: false, url: rawUrl, content: '', error: err instanceof Error ? err.message : String(err) };
  }

  const fetchFn: FetchLike = fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const cfg = readWebServicesConfig(dataDir);
  const provider = resolveWebProvider(cfg, 'fetch');
  const signal = AbortSignal.timeout(30_000);

  if (provider && (provider.adapter === 'deepseek-tools' || provider.adapter === 'http-json')) {
    try {
      const base = provider.baseUrl.replace(/\/+$/, '');
      const endpointPath = provider.adapter === 'deepseek-tools' ? '/v1/tools/fetch' : '/fetch';
      const resp = await fetchFn(`${base}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.apiKey?.trim() ? { Authorization: `Bearer ${provider.apiKey.trim()}` } : {}),
        },
        body: JSON.stringify({ url: targetUrl.toString() }),
        signal,
      });
      if (resp.ok) {
        const json = (await resp.json()) as { content?: string; title?: string };
        if (typeof json.content === 'string') {
          const truncated = json.content.length > maxChars;
          return {
            ok: true,
            url: targetUrl.toString(),
            title: typeof json.title === 'string' ? json.title : undefined,
            content: json.content.slice(0, maxChars),
            truncated,
          };
        }
      }
    } catch {
      // fall back to direct fetch
    }
  }

  try {
    let current = targetUrl;
    let resp: Response | null = null;
    for (let hops = 0; hops < 4; hops++) {
      resp = await fetchFn(current.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': 'RokBot-Host/1.0',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
        signal,
      });
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get('location');
        if (!loc) break;
        current = await assertSafePublicUrl(new URL(loc, current).toString(), Boolean(fetchImpl));
        continue;
      }
      break;
    }
    if (!resp || !resp.ok) {
      return { ok: false, url: current.toString(), content: '', error: `HTTP ${resp?.status ?? 0}` };
    }
    const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
    const raw = (await resp.text()).slice(0, 1024 * 1024);
    const { title, text } = ct.includes('html') ? htmlToCleanText(raw) : { title: '', text: raw.trim() };
    const truncated = text.length > maxChars;
    return {
      ok: true,
      url: current.toString(),
      ...(title ? { title } : {}),
      content: text.slice(0, maxChars),
      truncated,
    };
  } catch (err) {
    return { ok: false, url: targetUrl.toString(), content: '', error: err instanceof Error ? err.message : String(err) };
  }
}
