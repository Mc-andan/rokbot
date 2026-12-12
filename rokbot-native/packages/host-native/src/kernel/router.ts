import type { EffortLevel, ModelRoutingConfig, ModelRoute, ScenarioKey, ScenarioRoute } from '@rokbot/protocol';
import type { HostDatabase } from '../storage/db.js';
import { HttpError } from '../util/http.js';
import { DemoLlmProvider } from './providers/demo.js';
import { createProvider } from './providers/index.js';
import { ProviderError, type FetchLike, type LlmProvider, type StreamEvent, type StreamRequest } from './providers/types.js';

export interface ResolvedCandidate {
  providerId: string;
  profileId: string;
  model: string;
  effort: string;
  contextWindowTokens: number;
  summaryThresholdTokens: number;
  provider: LlmProvider;
}

export interface RoutingLogEntry {
  atMs: number;
  agentId: string;
  scenario?: string;
  profileId: string;
  providerId: string;
  model: string;
  attempt: number;
  ok: boolean;
  error?: string;
}

export class ModelRouter {
  private readonly routingLog: RoutingLogEntry[] = [];
  private readonly demoProvider = new DemoLlmProvider('prov-demo');

  constructor(
    private readonly db: HostDatabase,
    private readonly opts: { forceDemo?: boolean; fetchImpl?: FetchLike } = {},
  ) {}

  isDemoForced(): boolean {
    if (this.opts.forceDemo) return true;
    return process.env.ROKBOT_DEMO_LLM === '1';
  }

  hasRealConfiguredKey(): boolean {
    const { config } = this.db.getModelConfigRow();
    return config.providers.some(
      (p) => p.baseUrl !== 'demo://local' && typeof p.apiKey === 'string' && p.apiKey.trim().length > 0,
    );
  }

  needsModel(): boolean {
    if (this.isDemoForced()) return false;
    // Demo provider is ready out of the box when prov-demo is default
    const { config } = this.db.getModelConfigRow();
    return !config.defaultRoute || config.profiles.length === 0;
  }

  getPublicResponse(canConfigureModel: boolean) {
    const row = this.db.getModelConfigRow();
    const publicConfig = {
      version: 1 as const,
      providers: row.config.providers.map((p) => ({
        id: p.id,
        name: p.name,
        apiFormat: p.apiFormat,
        baseUrl: p.baseUrl,
        hasApiKey: p.baseUrl === 'demo://local' ? true : Boolean(p.apiKey && p.apiKey.length > 0),
      })),
      profiles: row.config.profiles,
      defaultRoute: row.config.defaultRoute,
      botRoutes: row.config.botRoutes,
      scenarioRoutes: row.config.scenarioRoutes,
    };
    return {
      ok: true,
      config: publicConfig,
      configured: Boolean(row.config.defaultRoute),
      needsModel: this.needsModel(),
      routingMigrated: true,
      reload: {
        revision: String(row.revision),
        status: row.status === 'ok' ? 'applied' : row.status,
        error: row.error,
        updatedAt: row.updatedAt,
      },
      canConfigureModel,
    };
  }

  updateConfig(incoming: unknown, migrateLegacyRouting = false): ReturnType<ModelRouter['getPublicResponse']> {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      throw new HttpError(400, 'invalid model config');
    }
    const raw = incoming as Record<string, unknown>;
    if ('legacyRouting' in raw && !migrateLegacyRouting) {
      throw new HttpError(409, 'legacy routing requires migrateLegacyRouting: true');
    }
    if (raw.version !== 1) {
      throw new HttpError(400, 'model config version must be 1');
    }
    if (!Array.isArray(raw.providers) || raw.providers.length === 0) {
      throw new HttpError(400, 'providers must have at least 1 entry');
    }
    if (!Array.isArray(raw.profiles) || raw.profiles.length === 0) {
      throw new HttpError(400, 'profiles must have at least 1 entry');
    }

    const existing = this.db.getModelConfigRow().config;
    const oldKeys = new Map<string, string>();
    for (const p of existing.providers) {
      if (p.apiKey) oldKeys.set(p.id, p.apiKey);
    }

    const providers = raw.providers.map((item) => {
      const p = item as Record<string, unknown>;
      const id = String(p.id ?? '').trim();
      const name = String(p.name ?? id).trim();
      const apiFormat = String(p.apiFormat ?? 'openai') as 'openai' | 'openai-responses' | 'anthropic';
      const baseUrl = String(p.baseUrl ?? '').trim();
      if (!id || !baseUrl || !['openai', 'openai-responses', 'anthropic'].includes(apiFormat)) {
        throw new HttpError(400, `invalid provider entry: ${id || 'missing id'}`);
      }
      // Write-only apiKey: preserve existing key if omitted
      const incomingKey = typeof p.apiKey === 'string' && p.apiKey.length > 0 ? p.apiKey : undefined;
      const apiKey = incomingKey ?? oldKeys.get(id);
      return { id, name, apiFormat, baseUrl, ...(apiKey ? { apiKey } : {}) };
    });

    const providerIds = new Set(providers.map((p) => p.id));
    const profiles = raw.profiles.map((item) => {
      const pr = item as Record<string, unknown>;
      const id = String(pr.id ?? '').trim();
      const name = String(pr.name ?? id).trim();
      const providerId = String(pr.providerId ?? '').trim();
      const model = String(pr.model ?? '').trim();
      if (!id || !providerIds.has(providerId) || !model) {
        throw new HttpError(400, `invalid profile entry: ${id || 'missing id'}`);
      }
      return {
        id,
        name,
        providerId,
        model,
        ...(Array.isArray(pr.efforts) ? { efforts: pr.efforts.map((e) => String(e) as EffortLevel) } : {}),
        ...(typeof pr.contextWindowTokens === 'number' ? { contextWindowTokens: pr.contextWindowTokens } : {}),
        ...(typeof pr.summaryThresholdTokens === 'number' ? { summaryThresholdTokens: pr.summaryThresholdTokens } : {}),
      };
    });

    const profileIds = new Set(profiles.map((p) => p.id));
    const defaultRoute = raw.defaultRoute as ModelRoute | null;
    if (!defaultRoute || typeof defaultRoute.profileId !== 'string' || !profileIds.has(defaultRoute.profileId)) {
      throw new HttpError(400, 'defaultRoute.profileId must reference a valid profile');
    }

    const validateRoute = (r: ModelRoute): ModelRoute => {
      if (!profileIds.has(r.profileId)) throw new HttpError(400, `unknown profileId: ${r.profileId}`);
      const fallbacks = Array.isArray(r.fallbacks) ? r.fallbacks.slice(0, 8) : [];
      for (const fb of fallbacks) {
        if (!profileIds.has(fb.profileId)) throw new HttpError(400, `unknown fallback profileId: ${fb.profileId}`);
      }
      return {
        profileId: r.profileId,
        effort: (r.effort || 'default') as EffortLevel,
        fallbacks: fallbacks.map((fb) => ({
          profileId: fb.profileId,
          effort: (fb.effort || 'default') as EffortLevel,
          ...(fb.order !== undefined ? { order: fb.order } : {}),
        })),
      };
    };

    const botRoutes: Record<string, ModelRoute> = {};
    if (raw.botRoutes && typeof raw.botRoutes === 'object') {
      for (const [k, v] of Object.entries(raw.botRoutes as Record<string, ModelRoute>)) {
        if (v) botRoutes[k] = validateRoute(v);
      }
    }

    const scenarioRoutes: Partial<Record<ScenarioKey, ScenarioRoute>> = {};
    if (raw.scenarioRoutes && typeof raw.scenarioRoutes === 'object') {
      for (const [k, v] of Object.entries(raw.scenarioRoutes as Record<string, ScenarioRoute>)) {
        if (v && profileIds.has(v.profileId)) {
          scenarioRoutes[k as ScenarioKey] = {
            profileId: v.profileId,
            effort: (v.effort || 'default') as EffortLevel,
          };
        }
      }
    }

    const nextConfig: ModelRoutingConfig = {
      version: 1,
      providers,
      profiles,
      defaultRoute: validateRoute(defaultRoute),
      botRoutes,
      scenarioRoutes,
    };
    this.db.saveModelConfig(nextConfig, 'ok', null);
    return this.getPublicResponse(true);
  }

  resolveCandidates(agentId: string, scenario?: ScenarioKey): ResolvedCandidate[] {
    const { config } = this.db.getModelConfigRow();
    const scRoute = scenario ? config.scenarioRoutes?.[scenario] : undefined;
    const route = scRoute
      ? { profileId: scRoute.profileId, effort: scRoute.effort, fallbacks: [] }
      : config.botRoutes?.[agentId] ?? config.defaultRoute;

    if (!route) {
      return [
        {
          providerId: 'prov-demo',
          profileId: 'prof-demo',
          model: 'rokbot-demo-1',
          effort: 'default',
          contextWindowTokens: 128_000,
          summaryThresholdTokens: 96_000,
          provider: this.demoProvider,
        },
      ];
    }

    const ordered: { profileId: string; effort: string }[] = [
      { profileId: route.profileId, effort: route.effort || 'default' },
      ...(route.fallbacks ?? []).map((f) => ({ profileId: f.profileId, effort: f.effort || route.effort || 'default' })),
    ];

    const out: ResolvedCandidate[] = [];
    for (const item of ordered) {
      const profile = config.profiles.find((p) => p.id === item.profileId);
      if (!profile) continue;
      const provCfg = config.providers.find((p) => p.id === profile.providerId);
      if (!provCfg) continue;

      const useDemo =
        this.isDemoForced() ||
        provCfg.baseUrl === 'demo://local' ||
        (!provCfg.apiKey && provCfg.id === 'prov-demo');

      const provider = useDemo
        ? new DemoLlmProvider(provCfg.id)
        : createProvider(
            {
              id: provCfg.id,
              name: provCfg.name,
              apiFormat: provCfg.apiFormat,
              baseUrl: provCfg.baseUrl,
              apiKey: provCfg.apiKey,
            },
            this.opts.fetchImpl,
          );

      out.push({
        providerId: provCfg.id,
        profileId: profile.id,
        model: profile.model,
        effort: item.effort,
        contextWindowTokens: profile.contextWindowTokens ?? 128_000,
        summaryThresholdTokens: profile.summaryThresholdTokens ?? 96_000,
        provider,
      });
    }

    if (out.length === 0) {
      out.push({
        providerId: 'prov-demo',
        profileId: 'prof-demo',
        model: 'rokbot-demo-1',
        effort: 'default',
        contextWindowTokens: 128_000,
        summaryThresholdTokens: 96_000,
        provider: this.demoProvider,
      });
    }
    return out;
  }

  async *streamWithFallback(
    agentId: string,
    req: Omit<StreamRequest, 'model' | 'effort'>,
    scenario?: ScenarioKey,
  ): AsyncGenerator<{ event: StreamEvent; candidate: ResolvedCandidate }, void, void> {
    const candidates = this.resolveCandidates(agentId, scenario);
    let lastError: unknown;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i]!;
      let emittedAny = false;
      try {
        for await (const event of cand.provider.stream({
          ...req,
          model: cand.model,
          effort: cand.effort,
        })) {
          emittedAny = true;
          yield { event, candidate: cand };
        }
        this.recordLog({
          atMs: Date.now(),
          agentId,
          scenario,
          profileId: cand.profileId,
          providerId: cand.providerId,
          model: cand.model,
          attempt: i + 1,
          ok: true,
        });
        return;
      } catch (err) {
        lastError = err;
        this.recordLog({
          atMs: Date.now(),
          agentId,
          scenario,
          profileId: cand.profileId,
          providerId: cand.providerId,
          model: cand.model,
          attempt: i + 1,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
        const retryable = err instanceof ProviderError ? err.retryable : false;
        if (!emittedAny && retryable && i + 1 < candidates.length && !req.signal?.aborted) {
          continue;
        }
        throw err;
      }
    }

    if (lastError) throw lastError;
  }

  private recordLog(entry: RoutingLogEntry): void {
    this.routingLog.push(entry);
    if (this.routingLog.length > 200) this.routingLog.shift();
  }

  getRoutingLog(): RoutingLogEntry[] {
    return [...this.routingLog];
  }

  async testProfile(profileId?: string): Promise<{
    ok: boolean;
    profileId: string;
    model: string;
    reply: string;
    latencyMs: number;
    message: string;
  }> {
    const start = Date.now();
    const { config } = this.db.getModelConfigRow();
    const pid = profileId ?? config.defaultRoute?.profileId ?? config.profiles[0]?.id ?? 'prof-demo';
    const profile = config.profiles.find((p) => p.id === pid);
    if (!profile) throw new HttpError(404, `unknown profile: ${pid}`);
    const provCfg = config.providers.find((p) => p.id === profile.providerId);
    if (!provCfg) throw new HttpError(404, `unknown provider: ${profile.providerId}`);

    const useDemo = this.isDemoForced() || provCfg.baseUrl === 'demo://local' || !provCfg.apiKey;
    const provider = useDemo
      ? new DemoLlmProvider(provCfg.id, 0)
      : createProvider(
          {
            id: provCfg.id,
            name: provCfg.name,
            apiFormat: provCfg.apiFormat,
            baseUrl: provCfg.baseUrl,
            apiKey: provCfg.apiKey,
          },
          this.opts.fetchImpl,
        );

    let reply = '';
    for await (const ev of provider.stream({
      model: profile.model,
      messages: [{ role: 'user', content: 'ping' }],
      maxOutputTokens: 32,
    })) {
      if (ev.type === 'text') reply += ev.delta;
    }

    return {
      ok: true,
      profileId: profile.id,
      model: profile.model,
      reply,
      latencyMs: Date.now() - start,
      message: 'Connection verified',
    };
  }

  listCatalog() {
    const { config } = this.db.getModelConfigRow();
    const models: {
      id: string;
      efforts: EffortLevel[];
      source: 'provider' | 'reference';
      contextWindowTokens: number;
      summaryThresholdTokens: number;
    }[] = config.profiles.map((p) => ({
      id: p.model,
      efforts: p.efforts ?? (['default', 'low', 'medium', 'high'] as EffortLevel[]),
      source: 'provider' as const,
      contextWindowTokens: p.contextWindowTokens ?? 128_000,
      summaryThresholdTokens: p.summaryThresholdTokens ?? 96_000,
    }));
    const reference: {
      id: string;
      efforts: EffortLevel[];
      source: 'reference';
      contextWindowTokens: number;
      summaryThresholdTokens: number;
    }[] = [
      { id: 'rokbot-demo-1', efforts: ['default', 'low', 'medium', 'high'], source: 'reference', contextWindowTokens: 128_000, summaryThresholdTokens: 96_000 },
      { id: 'gpt-4.1', efforts: ['default', 'low', 'medium', 'high'], source: 'reference', contextWindowTokens: 128_000, summaryThresholdTokens: 96_000 },
      { id: 'claude-sonnet-4-20250514', efforts: ['default', 'low', 'medium', 'high'], source: 'reference', contextWindowTokens: 200_000, summaryThresholdTokens: 150_000 },
    ];
    for (const r of reference) {
      if (!models.some((m) => m.id === r.id)) models.push(r);
    }
    return { ok: true, models };
  }
}
