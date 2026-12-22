import type { ModelProfile, ModelProvider, ModelRoutingConfig } from '@rokbot/protocol';
import type { HostDatabase } from '../storage/db.js';
import { badRequest, notFound } from '../util/http.js';

export interface FreeModelPreset {
  id: string;
  name: string;
  apiFormat: 'openai';
  baseUrl: string;
  requiresKey: boolean;
  models: string[];
  badge: string;
  description: string;
  descriptionZh: string;
  docsUrl: string;
}

export const FREE_MODEL_PRESETS: readonly FreeModelPreset[] = [
  {
    id: 'openrouter-free',
    name: 'OpenRouter Free',
    apiFormat: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    requiresKey: true,
    models: [
      'deepseek/deepseek-r1:free',
      'google/gemini-2.5-flash-exp:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'qwen/qwen3-235b-a22b:free',
    ],
    badge: 'Free :free',
    description: 'Zero-cost community models via OpenRouter :free endpoints.',
    descriptionZh: '通过 OpenRouter :free 路由免费调用 DeepSeek R1、Gemini、Llama 与 Qwen3。',
    docsUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'groq-free',
    name: 'Groq Free Tier',
    apiFormat: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    requiresKey: true,
    models: ['llama-3.3-70b-versatile', 'qwen-qwq-32b'],
    badge: 'Ultra Fast',
    description: 'High-speed LPU inference free tier for Llama 3.3 and Qwen QwQ.',
    descriptionZh: 'Groq LPU 超高速推理免费额度，支持 Llama 3.3 70B 与 Qwen QwQ 32B。',
    docsUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'github-models',
    name: 'GitHub Models Free',
    apiFormat: 'openai',
    baseUrl: 'https://models.inference.ai.azure.com',
    requiresKey: true,
    models: ['gpt-4o-mini', 'DeepSeek-R1'],
    badge: 'GitHub PAT',
    description: 'Connect with a GitHub Personal Access Token for GPT-4o-mini & DeepSeek-R1.',
    descriptionZh: '使用 GitHub PAT 免费接入 GPT-4o-mini 与 DeepSeek-R1。',
    docsUrl: 'https://github.com/marketplace/models',
  },
  {
    id: 'gemini-free',
    name: 'Google AI Studio',
    apiFormat: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresKey: true,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    badge: 'Gemini Free',
    description: 'Google AI Studio OpenAI-compatible endpoint for Gemini 2.5 Flash & Pro.',
    descriptionZh: 'Google AI Studio OpenAI 兼容接口，免费接入 Gemini 2.5 Flash / Pro。',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'siliconflow-free',
    name: 'SiliconFlow 硅基流动免费区',
    apiFormat: 'openai',
    baseUrl: 'https://api.siliconflow.cn/v1',
    requiresKey: true,
    models: [
      'Qwen/Qwen2.5-7B-Instruct',
      'THUDM/glm-4-9b-chat',
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
    ],
    badge: '国内直连',
    description: 'SiliconFlow free inference tier for Qwen2.5, GLM-4 and DeepSeek R1 Distill.',
    descriptionZh: '硅基流动免费推理专区，支持 Qwen2.5-7B、GLM-4-9B 与 DeepSeek-R1 蒸馏版。',
    docsUrl: 'https://cloud.siliconflow.cn/account/ak',
  },
  {
    id: 'cerebras-free',
    name: 'Cerebras Free',
    apiFormat: 'openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    requiresKey: true,
    models: ['llama-3.3-70b', 'qwen-3-32b'],
    badge: 'Wafer Speed',
    description: 'Cerebras Cloud free tier for ultra-low-latency Llama & Qwen inference.',
    descriptionZh: 'Cerebras 晶圆级超低延迟免费推理接口，支持 Llama 3.3 70B 与 Qwen 3 32B。',
    docsUrl: 'https://cloud.cerebras.ai/',
  },
  {
    id: 'deepseek-official',
    name: 'DeepSeek 官方',
    apiFormat: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    requiresKey: true,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    badge: 'Official',
    description: 'Official DeepSeek V3 (deepseek-chat) and R1 (deepseek-reasoner) API.',
    descriptionZh: 'DeepSeek 官方 API，支持 deepseek-chat (V3) 与 deepseek-reasoner (R1)。',
    docsUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'ollama-local',
    name: 'Ollama 本地模型',
    apiFormat: 'openai',
    baseUrl: 'http://host.docker.internal:11434/v1',
    requiresKey: false,
    models: ['qwen2.5:7b', 'llama3.2'],
    badge: 'Local · No Key',
    description: 'Local Ollama server via host.docker.internal:11434 (no API key needed).',
    descriptionZh: '本地 Ollama 服务（免 API Key），默认连接 host.docker.internal:11434。',
    docsUrl: 'https://ollama.com/',
  },
  {
    id: 'lmstudio-local',
    name: 'LM Studio 本地',
    apiFormat: 'openai',
    baseUrl: 'http://host.docker.internal:1234/v1',
    requiresKey: false,
    models: ['local-model'],
    badge: 'Local · No Key',
    description: 'Local LM Studio OpenAI-compatible server on port 1234 (no API key needed).',
    descriptionZh: '本地 LM Studio 服务（免 API Key），默认连接 host.docker.internal:1234。',
    docsUrl: 'https://lmstudio.ai/',
  },
];

export interface QuickConnectBody {
  presetId?: string;
  id?: string;
  apiKey?: string;
  model?: string;
  models?: string[];
  baseUrl?: string;
  name?: string;
  providerId?: string;
  setAsDefault?: boolean;
}

export interface SanitizedModelConfigSummary {
  version: 1;
  providers: Array<{
    id: string;
    name: string;
    apiFormat: string;
    baseUrl: string;
    hasApiKey: boolean;
    authType?: ModelProvider['authType'];
    oauthProviderId?: string;
    oauthAccountId?: string;
    accountLabel?: string;
    oauthStatus?: ModelProvider['oauthStatus'];
    oauthExpiresAtMs?: number;
  }>;
  profiles: ModelProfile[];
  defaultRoute: ModelRoutingConfig['defaultRoute'];
  botRoutes: ModelRoutingConfig['botRoutes'];
  scenarioRoutes: ModelRoutingConfig['scenarioRoutes'];
}

export interface QuickConnectResult {
  ok: true;
  presetId: string;
  providerId: string;
  profileId: string;
  profileIds: string[];
  defaultRouteChanged: boolean;
  config: SanitizedModelConfigSummary;
  configured: boolean;
  reload: {
    revision: string;
    status: string;
    error: string | null;
    updatedAt: string;
  };
}

function slugifyModel(model: string): string {
  const s = model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'model';
}

function makeUniqueProfileId(presetId: string, model: string, existingIds: Set<string>): string {
  const base = `prof-${presetId}-${slugifyModel(model)}`.slice(0, 64);
  if (!existingIds.has(base)) {
    existingIds.add(base);
    return base;
  }
  let idx = 2;
  while (existingIds.has(`${base}-${idx}`)) idx += 1;
  const candidate = `${base}-${idx}`;
  existingIds.add(candidate);
  return candidate;
}

export function sanitizeModelConfig(config: ModelRoutingConfig): SanitizedModelConfigSummary {
  return {
    version: 1,
    providers: config.providers.map((p) => ({
      id: p.id,
      name: p.name,
      apiFormat: p.apiFormat,
      baseUrl: p.baseUrl,
      hasApiKey:
        p.baseUrl === 'demo://local'
          ? true
          : p.authType === 'oauth'
            ? Boolean(p.oauthAccountId && p.oauthStatus !== 'expired')
            : Boolean(p.apiKey && p.apiKey.length > 0),
      ...(p.authType !== undefined ? { authType: p.authType } : {}),
      ...(p.oauthProviderId !== undefined ? { oauthProviderId: p.oauthProviderId } : {}),
      ...(p.oauthAccountId !== undefined ? { oauthAccountId: p.oauthAccountId } : {}),
      ...(p.accountLabel !== undefined ? { accountLabel: p.accountLabel } : {}),
      ...(p.oauthStatus !== undefined ? { oauthStatus: p.oauthStatus } : {}),
      ...(p.oauthExpiresAtMs !== undefined ? { oauthExpiresAtMs: p.oauthExpiresAtMs } : {}),
    })),
    profiles: config.profiles,
    defaultRoute: config.defaultRoute,
    botRoutes: config.botRoutes ?? {},
    scenarioRoutes: config.scenarioRoutes ?? {},
  };
}

export function getPresetById(presetId: string): FreeModelPreset | undefined {
  return FREE_MODEL_PRESETS.find((p) => p.id === presetId);
}

/**
 * Connect a curated free/local model preset into `model_config`.
 * Preserves existing `defaultRoute` unless `body.setAsDefault === true`.
 */
export function quickConnectPreset(db: HostDatabase, body: QuickConnectBody): QuickConnectResult {
  const rawPresetId =
    typeof body.presetId === 'string'
      ? body.presetId.trim()
      : typeof body.id === 'string'
        ? body.id.trim()
        : '';
  if (!rawPresetId) {
    throw badRequest('presetId is required');
  }
  const preset = getPresetById(rawPresetId);
  if (!preset) {
    throw notFound(`unknown model preset: ${rawPresetId}`);
  }

  const row = db.getModelConfigRow();
  const curPre = row.config;

  const providerId =
    typeof body.providerId === 'string' && body.providerId.trim()
      ? body.providerId.trim()
      : `prov-${preset.id}`;

  const existingProviderPre = curPre.providers.find((p) => p.id === providerId);
  const incomingKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const effectiveKeyCheck = incomingKey || existingProviderPre?.apiKey || '';

  if (preset.requiresKey && !effectiveKeyCheck) {
    throw badRequest(`apiKey is required for preset: ${preset.id}`);
  }

  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim() : preset.baseUrl;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw badRequest('invalid baseUrl');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw badRequest('baseUrl must use http or https');
  }

  const providerName =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim() : preset.name;

  let requestedModels: string[] = [];
  if (Array.isArray(body.models)) {
    requestedModels = body.models
      .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
      .map((m) => m.trim());
  }
  if (requestedModels.length === 0 && typeof body.model === 'string' && body.model.trim()) {
    requestedModels = [body.model.trim()];
  }
  if (requestedModels.length === 0) {
    requestedModels = [...preset.models];
  }

  const setAsDefault = body.setAsDefault === true;
  const normalizedBaseUrl = parsedUrl.toString().replace(/\/+$/, '');

  const mutated = db.mutateModelConfig<{
    primaryProfileId: string;
    connectedProfileIds: string[];
  }>((cur) => {
    const existingProvider = cur.providers.find((p) => p.id === providerId);
    const effectiveKey = incomingKey || existingProvider?.apiKey || '';
    const nextProvider: ModelProvider = {
      id: providerId,
      name: providerName,
      apiFormat: preset.apiFormat,
      baseUrl: normalizedBaseUrl,
      ...(effectiveKey ? { apiKey: effectiveKey } : {}),
    };

    const providers: ModelProvider[] = existingProvider
      ? cur.providers.map((p) => (p.id === providerId ? nextProvider : p))
      : [...cur.providers, nextProvider];

    const profiles: ModelProfile[] = [...cur.profiles];
    const existingProfileIds = new Set(profiles.map((p) => p.id));
    const connectedProfileIds: string[] = [];

    for (const modelName of requestedModels) {
      const existing = profiles.find((p) => p.providerId === providerId && p.model === modelName);
      if (existing) {
        connectedProfileIds.push(existing.id);
        continue;
      }
      const id = makeUniqueProfileId(preset.id, modelName, existingProfileIds);
      profiles.push({
        id,
        name: `${providerName} · ${modelName}`,
        providerId,
        model: modelName,
        efforts: ['default', 'low', 'medium', 'high'],
        contextWindowTokens: 128_000,
        summaryThresholdTokens: 96_000,
      });
      connectedProfileIds.push(id);
    }

    const primaryProfileId = connectedProfileIds[0]!;
    const nextDefaultRoute = setAsDefault
      ? {
          profileId: primaryProfileId,
          effort: cur.defaultRoute?.effort ?? ('default' as const),
          fallbacks: cur.defaultRoute?.fallbacks ?? [],
        }
      : cur.defaultRoute;

    return {
      config: {
        version: 1,
        providers,
        profiles,
        defaultRoute: nextDefaultRoute,
        botRoutes: cur.botRoutes ?? {},
        scenarioRoutes: cur.scenarioRoutes ?? {},
        ...(cur.adaptiveRouting ? { adaptiveRouting: cur.adaptiveRouting } : {}),
      },
      result: { primaryProfileId, connectedProfileIds },
    };
  });

  const { primaryProfileId, connectedProfileIds } = mutated.result;

  return {
    ok: true,
    presetId: preset.id,
    providerId,
    profileId: primaryProfileId,
    profileIds: connectedProfileIds,
    defaultRouteChanged: setAsDefault,
    config: sanitizeModelConfig(mutated.config),
    configured: Boolean(mutated.config.defaultRoute),
    reload: {
      revision: String(mutated.revision),
      status: mutated.status === 'ok' ? 'applied' : mutated.status,
      error: mutated.error,
      updatedAt: mutated.updatedAt,
    },
  };
}
