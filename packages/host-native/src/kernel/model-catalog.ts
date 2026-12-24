/**
 * Multi-modal model catalog classification, Codex OAuth headers/parsers,
 * and built-in media model discovery modeled after yetone/magpie.
 */

import type { ModelModality, SyncedModelEntry } from '@rokbot/protocol';
import { findCommonProviderByBaseUrl } from './provider-catalog.js';

/**
 * Codex client version reported to ChatGPT backend (/backend-api/codex/models).
 * ChatGPT gates newer models behind minimal_client_version (e.g. 0.177.0+).
 */
export const CODEX_CLIENT_VERSION = '0.177.0';

function decodeJwtPayload(token?: string | null): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (b64.length % 4)) % 4;
    const raw = Buffer.from(b64 + '='.repeat(padLen), 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function extractChatGptAccountIdFromToken(token?: string | null): string | null {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  const authNs = payload['https://api.openai.com/auth'];
  if (authNs && typeof authNs === 'object' && !Array.isArray(authNs)) {
    const id = (authNs as Record<string, unknown>).chatgpt_account_id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  if (typeof payload.chatgpt_account_id === 'string' && payload.chatgpt_account_id.trim()) {
    return payload.chatgpt_account_id.trim();
  }
  if (typeof payload.account_id === 'string' && payload.account_id.trim()) {
    return payload.account_id.trim();
  }
  return null;
}

export function formatPlanTypeLabel(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  const known: Record<string, string> = {
    free: 'Free',
    free_workspace: 'Free',
    plus: 'Plus',
    pro: 'Pro',
    prolite: 'Pro 100',
    pro_100: 'Pro 100',
    pro100: 'Pro 100',
    pro_200: 'Pro 200',
    pro200: 'Pro 200',
    promax: 'Pro 500',
    team: 'Team',
    business: 'Business',
    self_serve_business_prolite: 'Business',
    self_serve_business_usage_based: 'Business',
    enterprise: 'Enterprise',
    ent26: 'Enterprise',
    edu: 'Education',
    education: 'Education',
    edu_plus: 'Edu Plus',
    edu_pro: 'Edu Pro',
    max: 'Max',
    individual: 'Pro',
    individual_pro: 'Pro',
    pro_plus: 'Pro+',
  };
  if (known[cleaned]) return known[cleaned]!;
  return cleaned
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function extractChatGptPlanFromToken(token?: string | null): string | null {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  const authNs = payload['https://api.openai.com/auth'];
  if (authNs && typeof authNs === 'object' && !Array.isArray(authNs)) {
    const plan = (authNs as Record<string, unknown>).chatgpt_plan_type;
    if (typeof plan === 'string' && plan.trim()) return formatPlanTypeLabel(plan);
  }
  if (typeof payload.chatgpt_plan_type === 'string' && payload.chatgpt_plan_type.trim()) {
    return formatPlanTypeLabel(payload.chatgpt_plan_type);
  }
  return null;
}

export function buildCodexOAuthHeaders(
  accessToken: string,
  chatgptAccountId?: string | null,
  opts?: { stream?: boolean },
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    originator: 'codex_cli_rs',
    version: CODEX_CLIENT_VERSION,
    'User-Agent': `codex_cli_rs/${CODEX_CLIENT_VERSION} (${process.platform}; ${process.arch})`,
    Accept: opts?.stream ? 'text/event-stream' : 'application/json',
  };
  const acctId = chatgptAccountId?.trim() || extractChatGptAccountIdFromToken(accessToken);
  if (acctId) {
    headers['chatgpt-account-id'] = acctId;
  }
  return headers;
}

function bareModelId(id: string): string {
  const low = id.trim().toLowerCase();
  const slash = low.lastIndexOf('/');
  return slash >= 0 ? low.slice(slash + 1) : low;
}

export function classifyModelModality(
  id: string,
  hints?: { outputModalities?: string[]; type?: string },
): ModelModality {
  const t = hints?.type?.trim().toLowerCase();
  if (t === 'image' || t === 'image_generation') return 'image';
  if (t === 'transcription' || t === 'stt' || t === 'asr') return 'stt';
  if (t === 'speech' || t === 'tts') return 'tts';
  if (t === 'realtime') return 'realtime';
  if (t === 'embedding' || t === 'rerank') return 'embedding';
  if (t === 'video') return 'video';

  const bare = bareModelId(id);

  if (
    bare.startsWith('gpt-live-') ||
    bare.startsWith('gpt-realtime-') ||
    bare.includes('realtime') ||
    bare.includes('-live') ||
    bare.includes('native-audio')
  ) {
    return 'realtime';
  }

  if (
    bare.includes('rerank') ||
    bare.includes('embed') ||
    bare.startsWith('bge-') ||
    bare.startsWith('voyage-') ||
    bare.startsWith('text-embedding')
  ) {
    return 'embedding';
  }

  if (
    bare === 'codex-transcribe' ||
    bare === 'asr' ||
    bare.includes('whisper') ||
    bare.includes('transcribe') ||
    bare.includes('sensevoice') ||
    bare.includes('paraformer') ||
    bare.startsWith('scribe_') ||
    bare === 'nova-3' ||
    bare === 'nova-2' ||
    bare.endsWith('-asr') ||
    bare.includes('-asr-')
  ) {
    return 'stt';
  }

  if (
    bare.startsWith('tts-') ||
    bare.includes('-tts') ||
    bare.includes('fish-speech') ||
    bare.startsWith('s3-pro') ||
    bare.startsWith('s2.1-pro') ||
    bare.startsWith('s2-pro') ||
    bare.startsWith('speech-1.6') ||
    bare === 's1' ||
    bare.includes('cosyvoice') ||
    bare.includes('kokoro') ||
    bare.startsWith('eleven_') ||
    bare.startsWith('aura-') ||
    bare.includes('speech-0')
  ) {
    return 'tts';
  }

  if (
    bare.includes('sora') ||
    bare.includes('veo') ||
    bare.includes('kling') ||
    bare.includes('wan2') ||
    bare.includes('seedance') ||
    bare.includes('video')
  ) {
    return 'video';
  }

  const imageKeywords = [
    'gpt-image',
    'chatgpt-image',
    'dall-e',
    'imagen',
    'imagine',
    'flux',
    'seedream',
    'cogview',
    'stable-diffusion',
    'sdxl',
    'wanx',
    'kolors',
    'hidream',
    'qwen-image',
    'z-image',
    'banana',
    'sensenova-u1',
    'hy-image',
    'image-gen',
  ];
  const outputs = (hints?.outputModalities ?? []).map((x) => x.toLowerCase());
  if (
    imageKeywords.some((kw) => bare.includes(kw)) ||
    (bare.includes('image') && !bare.includes('vision')) ||
    (outputs.includes('image') && !outputs.includes('text'))
  ) {
    return 'image';
  }

  return 'chat';
}

export function extractModelFamily(id: string): string {
  const bare = bareModelId(id)
    .replace(/-\d{8}$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
    .replace(/-preview.*$/, '')
    .replace(/-latest$/, '');

  // e.g. gpt-6.3-astra / gpt-6.2-astra -> gpt-6-astra
  const gptMatch = /^(gpt-\d+)(?:\.\d+)?(-[a-z][a-z-]*)?/.exec(bare);
  if (gptMatch) {
    return `${gptMatch[1]}${gptMatch[2] ?? ''}`;
  }
  // e.g. claude-sonnet-4-6 / claude-sonnet-4-5 -> claude-sonnet
  const claudeMatch = /^(claude-(?:opus|sonnet|haiku|mythos|fable))/.exec(bare);
  if (claudeMatch) return claudeMatch[1]!;
  // e.g. gemini-2.5-pro -> gemini-pro
  const geminiMatch = /^(gemini)-[\d.]+-(pro|flash|ultra|lite)/.exec(bare);
  if (geminiMatch) return `${geminiMatch[1]}-${geminiMatch[2]}`;
  // e.g. o3-mini / o4-mini -> o-mini
  const oMatch = /^(o\d+)(?:-(mini|pro))?$/.exec(bare);
  if (oMatch) return oMatch[2] ? `${oMatch[1]}-${oMatch[2]}` : oMatch[1]!;
  // fallback: strip numeric version segments
  return bare.replace(/\d+(?:\.\d+)*/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '') || bare;
}

export function inferModelContextWindow(id: string, rawContext?: number): number {
  if (typeof rawContext === 'number' && Number.isFinite(rawContext) && rawContext >= 1024) {
    return Math.round(rawContext);
  }
  const bare = bareModelId(id);
  if (bare.includes('gemini-2') || bare.includes('gemini-1.5')) return 1_000_000;
  if (bare.includes('gpt-6') || bare.includes('gpt-5')) return 400_000;
  if (bare.includes('gpt-4.1')) return 1_000_000;
  if (bare.includes('claude')) return 200_000;
  if (bare.includes('o3') || bare.includes('o4') || bare.includes('o1')) return 200_000;
  if (bare.includes('deepseek')) return 128_000;
  if (bare.includes('qwen3')) return 131_072;
  return 128_000;
}

export function inferModelDisplayName(id: string, rawDisplayName?: string): string {
  if (typeof rawDisplayName === 'string' && rawDisplayName.trim()) {
    return rawDisplayName.trim();
  }
  const trimmed = id.trim();
  if (trimmed === 'gpt-image-1') return 'GPT Image';
  if (trimmed === 'codex-transcribe') return 'Dictation';
  return trimmed;
}

export function builtinMediaModelsForProvider(provider: {
  oauthProviderId?: string;
  apiFormat?: string;
  baseUrl?: string;
}): SyncedModelEntry[] {
  const oauthId = (provider.oauthProviderId ?? '').toLowerCase();
  const base = (provider.baseUrl ?? '').toLowerCase();

  if (oauthId === 'openai-codex' || base.includes('chatgpt.com/backend-api/codex')) {
    return [
      { id: 'gpt-image-1', displayName: 'GPT Image', modality: 'image', family: 'gpt-image', source: 'builtin' },
      { id: 'codex-transcribe', displayName: 'Dictation (ChatGPT STT)', modality: 'stt', family: 'codex-transcribe', source: 'builtin' },
    ];
  }

  const matchedPreset = findCommonProviderByBaseUrl(provider.baseUrl);
  if (matchedPreset?.mediaModels && matchedPreset.mediaModels.length > 0) {
    return matchedPreset.mediaModels.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      modality: m.modality,
      family: extractModelFamily(m.id),
      source: 'builtin' as const,
    }));
  }

  if (oauthId === 'google-gemini') {
    return [
      { id: 'imagen-3.0-generate-002', displayName: 'Imagen 3', modality: 'image', family: 'imagen', source: 'builtin' },
      { id: 'gemini-2.5-flash-image', displayName: 'Gemini 2.5 Flash Image', modality: 'image', family: 'gemini-image', source: 'builtin' },
      { id: 'gemini-2.5-flash-preview-tts', displayName: 'Gemini 2.5 Flash TTS', modality: 'tts', family: 'gemini-tts', source: 'builtin' },
    ];
  }

  return [];
}

interface RawCodexModel {
  slug?: unknown;
  id?: unknown;
  display_name?: unknown;
  name?: unknown;
  visibility?: unknown;
  priority?: unknown;
  input_modalities?: unknown;
  output_modalities?: unknown;
  supported_reasoning_levels?: unknown;
  context_window?: unknown;
  max_context_window?: unknown;
  max_output_tokens?: unknown;
}

export function parseCodexModelsPayload(json: unknown): SyncedModelEntry[] {
  const root = json && typeof json === 'object' ? (json as { models?: unknown; data?: unknown }) : null;
  const rawList = Array.isArray(root?.models)
    ? (root!.models as RawCodexModel[])
    : Array.isArray(root?.data)
      ? (root!.data as RawCodexModel[])
      : [];

  const sorted = rawList
    .map((item, idx) => ({ item, idx, prio: typeof item?.priority === 'number' ? item.priority : 9999 }))
    .sort((a, b) => a.prio - b.prio || a.idx - b.idx);

  const seen = new Set<string>();
  const out: SyncedModelEntry[] = [];

  for (const { item } of sorted) {
    if (!item || typeof item !== 'object') continue;
    const slug =
      typeof item.slug === 'string' && item.slug.trim()
        ? item.slug.trim()
        : typeof item.id === 'string' && item.id.trim()
          ? item.id.trim()
          : '';
    if (!slug) continue;
    if (item.visibility === 'hide') continue;
    if (seen.has(slug)) continue;
    seen.add(slug);

    const inputModalities = Array.isArray(item.input_modalities)
      ? item.input_modalities.filter((x): x is string => typeof x === 'string')
      : undefined;
    const outputModalities = Array.isArray(item.output_modalities)
      ? item.output_modalities.filter((x): x is string => typeof x === 'string')
      : undefined;

    const efforts = Array.isArray(item.supported_reasoning_levels)
      ? (item.supported_reasoning_levels as Array<{ effort?: unknown }>)
          .map((l) => (typeof l?.effort === 'string' ? l.effort.trim() : ''))
          .filter(Boolean)
      : undefined;

    const rawCtx =
      typeof item.max_context_window === 'number' && item.max_context_window > 0
        ? item.max_context_window
        : typeof item.context_window === 'number' && item.context_window > 0
          ? item.context_window
          : undefined;
    const maxOut =
      typeof item.max_output_tokens === 'number' && item.max_output_tokens > 0
        ? Math.round(item.max_output_tokens)
        : undefined;

    const displayName = inferModelDisplayName(
      slug,
      typeof item.display_name === 'string'
        ? item.display_name
        : typeof item.name === 'string'
          ? item.name
          : undefined,
    );
    const modality = classifyModelModality(slug, { outputModalities });
    const entry: SyncedModelEntry = {
      id: slug,
      displayName,
      modality,
      contextWindowTokens: inferModelContextWindow(slug, rawCtx),
      ...(maxOut ? { maxOutputTokens: maxOut } : {}),
      ...(efforts && efforts.length > 0 ? { efforts } : {}),
      ...(inputModalities && inputModalities.length > 0 ? { inputModalities } : {}),
      family: extractModelFamily(slug),
      source: 'live',
    };
    out.push(entry);
  }

  for (const builtin of builtinMediaModelsForProvider({ oauthProviderId: 'openai-codex' })) {
    if (!seen.has(builtin.id)) {
      seen.add(builtin.id);
      out.push(builtin);
    }
  }

  return out;
}

export function mergeBuiltinMediaModels(
  entries: SyncedModelEntry[],
  provider: { oauthProviderId?: string; apiFormat?: string; baseUrl?: string },
): SyncedModelEntry[] {
  const seen = new Set(entries.map((e) => e.id.toLowerCase()));
  const out = [...entries];
  for (const builtin of builtinMediaModelsForProvider(provider)) {
    if (!seen.has(builtin.id.toLowerCase())) {
      seen.add(builtin.id.toLowerCase());
      out.push(builtin);
    }
  }
  return out;
}

export function countModelsByModality(entries: SyncedModelEntry[]): Record<ModelModality, number> {
  const counts: Record<ModelModality, number> = {
    chat: 0,
    image: 0,
    stt: 0,
    tts: 0,
    realtime: 0,
    embedding: 0,
    video: 0,
  };
  for (const e of entries) {
    if (e.hidden) continue;
    counts[e.modality] = (counts[e.modality] ?? 0) + 1;
  }
  return counts;
}
