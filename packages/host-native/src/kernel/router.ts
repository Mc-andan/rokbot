import type {
  EffortLevel,
  ModelCatalogSyncResult,
  ModelProvider,
  ModelRoutingConfig,
  ModelRoute,
  ModelTestResult,
  ScenarioKey,
  ScenarioRoute,
} from '@rokbot/protocol';
import type { HostDatabase } from '../storage/db.js';
import { HttpError } from '../util/http.js';
import type { ModelOAuthManager } from './oauth-providers.js';
import { DemoLlmProvider } from './providers/demo.js';
import { createProvider } from './providers/index.js';
import { joinUrl } from './providers/sse-lines.js';
import { ProviderError, type FetchLike, type LlmProvider, type StreamEvent, type StreamRequest } from './providers/types.js';

export interface ResolvedCandidate {
  providerId: string;
  profileId: string;
  model: string;
  effort: string;
  contextWindowTokens: number;
  summaryThresholdTokens: number;
  provider: LlmProvider;
  providerConfig?: ModelProvider;
}

export interface TurnRouteSnapshot {
  agentId: string;
  scenario?: ScenarioKey;
  revision: number;
  orderedItems: { profileId: string; effort: string }[];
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
  private readonly providerCooldownUntil = new Map<string, number>();
  private readonly pinnedCandidate = new Map<string, { profileId: string; primaryProfileId: string; expiresAtMs: number }>();
  private oauthManager?: ModelOAuthManager;

  constructor(
    private readonly db: HostDatabase,
    private readonly opts: { forceDemo?: boolean; fetchImpl?: FetchLike; oauthManager?: ModelOAuthManager } = {},
  ) {
    this.oauthManager = opts.oauthManager;
  }

  setOAuthManager(oauthManager: ModelOAuthManager): void {
    this.oauthManager = oauthManager;
  }

  isDemoForced(): boolean {
    if (this.opts.forceDemo) return true;
    return process.env.ROKBOT_DEMO_LLM === '1';
  }

  private isOAuthProviderConnected(p: ModelProvider): boolean {
    if (p.authType !== 'oauth' || !p.oauthAccountId) return false;
    if (this.oauthManager) {
      return this.oauthManager.hasConnectedAccount(p.oauthAccountId);
    }
    return p.oauthStatus !== 'expired' && p.oauthStatus !== 'error';
  }

  hasRealConfiguredKey(): boolean {
    const { config } = this.db.getModelConfigRow();
    const defProfile = config.defaultRoute
      ? config.profiles.find((p) => p.id === config.defaultRoute?.profileId)
      : undefined;
    const defProvider = defProfile
      ? config.providers.find((p) => p.id === defProfile.providerId)
      : undefined;
    if (defProvider && defProvider.baseUrl !== 'demo://local') {
      if (defProvider.authType === 'oauth') {
        if (this.isOAuthProviderConnected(defProvider)) return true;
      } else {
        return true;
      }
    }
    return config.providers.some((p) => {
      if (p.baseUrl === 'demo://local') return false;
      if (p.authType === 'oauth') return this.isOAuthProviderConnected(p);
      return typeof p.apiKey === 'string' && p.apiKey.trim().length > 0;
    });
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
      providers: row.config.providers.map((p) => {
        const acct = p.oauthAccountId && this.oauthManager ? this.oauthManager.getAccountSummary(p.oauthAccountId) : null;
        const oauthStatus = acct
          ? acct.status === 'expiring'
            ? 'connected'
            : acct.status
          : p.oauthStatus;
        const oauthExpiresAtMs = acct?.expiresAtMs ?? p.oauthExpiresAtMs;
        const hasKey =
          p.baseUrl === 'demo://local'
            ? true
            : p.authType === 'oauth'
              ? this.isOAuthProviderConnected(p)
              : Boolean(p.apiKey && p.apiKey.length > 0);
        return {
          id: p.id,
          name: p.name,
          apiFormat: p.apiFormat,
          baseUrl: p.baseUrl,
          hasApiKey: hasKey,
          ...(p.authType !== undefined ? { authType: p.authType } : {}),
          ...(p.oauthProviderId !== undefined ? { oauthProviderId: p.oauthProviderId } : {}),
          ...(p.oauthAccountId !== undefined ? { oauthAccountId: p.oauthAccountId } : {}),
          ...(acct?.accountLabel !== undefined
            ? { accountLabel: acct.accountLabel }
            : p.accountLabel !== undefined
              ? { accountLabel: p.accountLabel }
              : {}),
          ...(oauthStatus !== undefined ? { oauthStatus } : {}),
          ...(oauthExpiresAtMs !== undefined ? { oauthExpiresAtMs } : {}),
        };
      }),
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
    const oldProviders = new Map<string, ModelProvider>();
    for (const p of existing.providers) {
      oldProviders.set(p.id, p);
    }

    const providers: ModelProvider[] = raw.providers.map((item) => {
      const p = item as Record<string, unknown>;
      const id = String(p.id ?? '').trim();
      const name = String(p.name ?? id).trim();
      const rawFmt = String(p.apiFormat ?? 'openai').trim();
      const apiFormat = (rawFmt === 'openai-chat' ? 'openai' : rawFmt) as 'openai' | 'openai-responses' | 'anthropic';
      const baseUrl = String(p.baseUrl ?? '').trim();
      if (!id || !baseUrl || !['openai', 'openai-responses', 'anthropic'].includes(apiFormat)) {
        throw new HttpError(400, `invalid provider entry: ${id || 'missing id'}`);
      }
      const prev = oldProviders.get(id);
      // Write-only apiKey: preserve existing key if omitted
      const incomingKey = typeof p.apiKey === 'string' && p.apiKey.length > 0 ? p.apiKey : undefined;
      const apiKey = incomingKey ?? prev?.apiKey;
      const authType =
        p.authType === 'api-key' || p.authType === 'oauth' || p.authType === 'none'
          ? p.authType
          : prev?.authType;
      const oauthProviderId =
        typeof p.oauthProviderId === 'string' && p.oauthProviderId.trim()
          ? p.oauthProviderId.trim()
          : prev?.oauthProviderId;
      const oauthAccountId =
        typeof p.oauthAccountId === 'string' && p.oauthAccountId.trim()
          ? p.oauthAccountId.trim()
          : prev?.oauthAccountId;
      const accountLabel =
        typeof p.accountLabel === 'string' ? p.accountLabel : prev?.accountLabel;
      const oauthStatus =
        p.oauthStatus === 'connected' || p.oauthStatus === 'expired' || p.oauthStatus === 'error'
          ? p.oauthStatus
          : prev?.oauthStatus;
      const oauthExpiresAtMs =
        typeof p.oauthExpiresAtMs === 'number' && Number.isFinite(p.oauthExpiresAtMs)
          ? p.oauthExpiresAtMs
          : prev?.oauthExpiresAtMs;

      return {
        id,
        name,
        apiFormat,
        baseUrl,
        ...(apiKey ? { apiKey } : {}),
        ...(authType !== undefined ? { authType } : {}),
        ...(oauthProviderId !== undefined ? { oauthProviderId } : {}),
        ...(oauthAccountId !== undefined ? { oauthAccountId } : {}),
        ...(accountLabel !== undefined ? { accountLabel } : {}),
        ...(oauthStatus !== undefined ? { oauthStatus } : {}),
        ...(oauthExpiresAtMs !== undefined ? { oauthExpiresAtMs } : {}),
      };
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
      ...(raw.adaptiveRouting !== undefined
        ? { adaptiveRouting: raw.adaptiveRouting as ModelRoutingConfig['adaptiveRouting'] }
        : existing.adaptiveRouting !== undefined
          ? { adaptiveRouting: existing.adaptiveRouting }
          : {}),
    };
    this.db.saveModelConfig(nextConfig, 'ok', null);
    this.providerCooldownUntil.clear();
    this.pinnedCandidate.clear();
    return this.getPublicResponse(true);
  }

  reloadFromDb(opts?: { agentId?: string }): ReturnType<ModelRouter['getPublicResponse']> {
    if (opts?.agentId) {
      const prefix = `${opts.agentId}:`;
      for (const key of this.pinnedCandidate.keys()) {
        if (key.startsWith(prefix)) {
          this.pinnedCandidate.delete(key);
        }
      }
    } else {
      this.providerCooldownUntil.clear();
      this.pinnedCandidate.clear();
    }
    const row = this.db.getModelConfigRow();
    if (!opts?.agentId) {
      this.db.saveModelConfig(row.config, 'ok', null);
    }
    return this.getPublicResponse(true);
  }

  snapshotRoute(agentId: string, scenario?: ScenarioKey): TurnRouteSnapshot {
    const { config, revision } = this.db.getModelConfigRow();
    const scRoute = scenario ? config.scenarioRoutes?.[scenario] : undefined;
    const baseRoute = config.botRoutes?.[agentId] ?? config.defaultRoute;
    const route = scRoute
      ? {
          profileId: scRoute.profileId,
          effort: scRoute.effort,
          fallbacks: baseRoute ? [{ profileId: baseRoute.profileId, effort: baseRoute.effort }, ...(baseRoute.fallbacks ?? [])] : [],
        }
      : baseRoute;

    const seenProfile = new Set<string>();
    const orderedItems: { profileId: string; effort: string }[] = [];
    if (route) {
      const pushOrdered = (profileId: string, effort: string) => {
        if (seenProfile.has(profileId)) return;
        seenProfile.add(profileId);
        orderedItems.push({ profileId, effort });
      };
      pushOrdered(route.profileId, route.effort || 'default');
      for (const f of route.fallbacks ?? []) {
        pushOrdered(f.profileId, f.effort || route.effort || 'default');
      }
    }
    return { agentId, scenario, revision, orderedItems };
  }

  resolveCandidates(agentId: string, scenario?: ScenarioKey, snapshot?: TurnRouteSnapshot): ResolvedCandidate[] {
    const { config } = this.db.getModelConfigRow();
    const ordered = snapshot ? snapshot.orderedItems : this.snapshotRoute(agentId, scenario).orderedItems;

    if (ordered.length === 0) {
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

    const now = Date.now();
    const healthy: ResolvedCandidate[] = [];
    const cooled: ResolvedCandidate[] = [];
    for (const item of ordered) {
      const profile = config.profiles.find((p) => p.id === item.profileId);
      if (!profile) continue;
      const provCfg = config.providers.find((p) => p.id === profile.providerId);
      if (!provCfg) continue;

      const useDemo =
        this.isDemoForced() ||
        provCfg.baseUrl === 'demo://local' ||
        (!provCfg.apiKey && provCfg.authType !== 'oauth' && provCfg.id === 'prov-demo');

      const provider = useDemo
        ? new DemoLlmProvider(provCfg.id)
        : createProvider(
            {
              id: provCfg.id,
              name: provCfg.name,
              apiFormat: provCfg.apiFormat,
              baseUrl: provCfg.baseUrl,
              apiKey: provCfg.apiKey,
              authMode: provCfg.authType === 'oauth' ? 'oauth' : 'api-key',
            },
            this.opts.fetchImpl,
          );

      const cand: ResolvedCandidate = {
        providerId: provCfg.id,
        profileId: profile.id,
        model: profile.model,
        effort: item.effort,
        contextWindowTokens: profile.contextWindowTokens ?? 128_000,
        summaryThresholdTokens: profile.summaryThresholdTokens ?? 96_000,
        provider,
        providerConfig: provCfg,
      };
      const coolUntil = this.providerCooldownUntil.get(provCfg.id) ?? 0;
      if (coolUntil > now) {
        cooled.push(cand);
      } else {
        healthy.push(cand);
      }
    }

    const out = healthy.length > 0 ? [...healthy, ...cooled] : cooled;
    const pinKey = `${agentId}:${scenario ?? 'chat'}`;
    const pinned = this.pinnedCandidate.get(pinKey);
    const primaryProfileId = ordered[0]?.profileId ?? '';
    if (pinned && pinned.expiresAtMs > now && pinned.primaryProfileId === primaryProfileId) {
      const idx = out.findIndex((c) => c.profileId === pinned.profileId);
      if (idx > 0 && (this.providerCooldownUntil.get(out[idx]!.providerId) ?? 0) <= now) {
        const [chosen] = out.splice(idx, 1);
        if (chosen) out.unshift(chosen);
      }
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

  private buildOAuthHeaders(oauthProviderId?: string): Record<string, string> | undefined {
    if (oauthProviderId === 'github-copilot') {
      return {
        'Editor-Version': 'vscode/1.99.3',
        'Editor-Plugin-Version': 'copilot-chat/0.26.7',
        'User-Agent': 'GitHubCopilotChat/0.26.7',
        'Copilot-Integration-Id': 'vscode-chat',
        'Openai-Intent': 'conversation-panel',
        'X-GitHub-Api-Version': '2025-04-01',
      };
    }
    return undefined;
  }

  private async buildProviderForCandidate(
    cand: ResolvedCandidate,
    forceRefresh = false,
  ): Promise<LlmProvider> {
    const provCfg = cand.providerConfig;
    if (
      !this.isDemoForced() &&
      provCfg &&
      provCfg.baseUrl !== 'demo://local' &&
      provCfg.authType === 'oauth' &&
      provCfg.oauthAccountId &&
      this.oauthManager
    ) {
      let token: string;
      try {
        token = await this.oauthManager.resolveAccessToken(provCfg.oauthAccountId, { forceRefresh });
      } catch (err) {
        if (err instanceof ProviderError) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        throw new ProviderError(msg, 401, false, provCfg.id);
      }
      const oauthHeaders = this.buildOAuthHeaders(provCfg.oauthProviderId);
      return createProvider(
        {
          id: provCfg.id,
          name: provCfg.name,
          apiFormat: provCfg.apiFormat,
          baseUrl: provCfg.baseUrl,
          apiKey: token,
          authMode: 'oauth',
          ...(oauthHeaders ? { headers: oauthHeaders } : {}),
        },
        this.opts.fetchImpl,
      );
    }
    return cand.provider;
  }

  async *streamWithFallback(
    agentId: string,
    req: Omit<StreamRequest, 'model' | 'effort'>,
    scenario?: ScenarioKey,
    snapshot?: TurnRouteSnapshot,
  ): AsyncGenerator<{ event: StreamEvent; candidate: ResolvedCandidate }, void, void> {
    const candidates = this.resolveCandidates(agentId, scenario, snapshot);
    const pinKey = `${agentId}:${scenario ?? 'chat'}`;
    let lastError: unknown;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i]!;
      let emittedAny = false;
      let strippedParams = false;
      let retriedOAuth = false;
      let activeProvider: LlmProvider | null = null;
      attemptLoop: while (true) {
        try {
          if (!activeProvider) {
            activeProvider = await this.buildProviderForCandidate(cand, false);
          }
          for await (const event of activeProvider.stream({
            ...req,
            model: cand.model,
            effort: strippedParams ? 'default' : cand.effort,
            ...(strippedParams ? { temperature: undefined } : {}),
          })) {
            emittedAny = true;
            yield { event, candidate: cand };
          }
          this.providerCooldownUntil.delete(cand.providerId);
          this.pinnedCandidate.set(pinKey, {
            profileId: cand.profileId,
            primaryProfileId: candidates[0]?.profileId ?? cand.profileId,
            expiresAtMs: Date.now() + 5 * 60_000,
          });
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
          const errMsg = err instanceof Error ? err.message : String(err);
          const status = err instanceof ProviderError ? err.status : null;
          // OAuth 401 forced refresh + retry once before streaming output starts
          if (
            activeProvider !== null &&
            !emittedAny &&
            !retriedOAuth &&
            status === 401 &&
            !this.isDemoForced() &&
            cand.providerConfig?.authType === 'oauth' &&
            cand.providerConfig?.oauthAccountId &&
            this.oauthManager
          ) {
            retriedOAuth = true;
            try {
              activeProvider = await this.buildProviderForCandidate(cand, true);
              continue attemptLoop;
            } catch (refreshErr) {
              lastError = refreshErr;
            }
          }
          // Adaptive unsupported-param drop (e.g. reasoning_effort / temperature unsupported)
          if (
            !emittedAny &&
            !strippedParams &&
            status === 400 &&
            /(?:unsupported|unknown|invalid).*(?:effort|reasoning|temperature|parameter)/i.test(errMsg)
          ) {
            strippedParams = true;
            continue attemptLoop;
          }

          const isQuotaErr = /quota|billing|insufficient_quota|credit balance/i.test(errMsg);
          if (isQuotaErr) {
            this.providerCooldownUntil.set(cand.providerId, Date.now() + 5 * 60_000);
          } else if (status === 429 || (status !== null && status >= 500)) {
            this.providerCooldownUntil.set(cand.providerId, Date.now() + 15_000);
          } else if (status === 401 || status === 402 || status === 403) {
            this.providerCooldownUntil.set(cand.providerId, Date.now() + 60_000);
          }

          this.recordLog({
            atMs: Date.now(),
            agentId,
            scenario,
            profileId: cand.profileId,
            providerId: cand.providerId,
            model: cand.model,
            attempt: i + 1,
            ok: false,
            error: errMsg,
          });
          const retryable = err instanceof ProviderError ? err.retryable : false;
          const canFallback =
            retryable ||
            isQuotaErr ||
            status === 401 ||
            status === 402 ||
            status === 403 ||
            status === 404;
          if (!emittedAny && canFallback && i + 1 < candidates.length && !req.signal?.aborted) {
            const backoffMs = Math.min(250, 30 * 2 ** i);
            await new Promise((r) => setTimeout(r, backoffMs));
            break attemptLoop;
          }
          throw lastError;
        }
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

  async testProfile(
    input?:
      | string
      | {
          profileId?: string;
          providerId?: string;
          apiFormat?: 'openai' | 'openai-responses' | 'anthropic' | 'demo';
          baseUrl?: string;
          apiKey?: string;
          model?: string;
        },
  ): Promise<
    ModelTestResult & {
      replyPreview: string;
      statusCode?: number;
      message: string;
    }
  > {
    const start = Date.now();
    const { config } = this.db.getModelConfigRow();
    const opts = typeof input === 'string' ? { profileId: input } : input ?? {};

    let pid = opts.profileId ?? config.defaultRoute?.profileId ?? config.profiles[0]?.id ?? 'prof-demo';
    const savedProfile = config.profiles.find((p) => p.id === pid);
    const savedProvider =
      (opts.providerId ? config.providers.find((p) => p.id === opts.providerId) : undefined) ??
      (savedProfile ? config.providers.find((p) => p.id === savedProfile.providerId) : undefined);

    if (!opts.baseUrl && !opts.apiFormat && !savedProfile) {
      throw new HttpError(404, `unknown profile: ${pid}`);
    }
    if (!opts.baseUrl && opts.apiFormat !== 'demo' && !savedProvider) {
      throw new HttpError(404, `unknown provider: ${savedProfile?.providerId ?? opts.providerId ?? 'unknown'}`);
    }

    const baseUrl = opts.baseUrl?.trim() || savedProvider?.baseUrl || 'demo://local';
    const apiFormat = opts.apiFormat || (baseUrl === 'demo://local' ? 'demo' : savedProvider?.apiFormat ?? 'openai');
    const isOAuth =
      !opts.apiKey &&
      savedProvider?.authType === 'oauth' &&
      Boolean(savedProvider.oauthAccountId) &&
      Boolean(this.oauthManager);
    let apiKey = opts.apiKey !== undefined && opts.apiKey !== '' ? opts.apiKey : savedProvider?.apiKey;
    if (isOAuth && savedProvider?.oauthAccountId && this.oauthManager) {
      try {
        apiKey = await this.oauthManager.resolveAccessToken(savedProvider.oauthAccountId);
      } catch (err) {
        const latencyMs = Date.now() - start;
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          profileId: pid,
          providerId: savedProvider.id,
          model: opts.model?.trim() || savedProfile?.model || 'rokbot-demo-1',
          reply: '',
          replyPreview: '',
          latencyMs,
          error: msg,
          message: msg,
          testedAtMs: Date.now(),
        };
      }
    }
    const model = opts.model?.trim() || savedProfile?.model || 'rokbot-demo-1';
    const providerId = savedProvider?.id || opts.providerId || 'inline-test';
    if (!opts.profileId && opts.baseUrl) pid = 'inline-profile';

    const useDemo = baseUrl === 'demo://local' || apiFormat === 'demo';
    const oauthHeaders = isOAuth ? this.buildOAuthHeaders(savedProvider?.oauthProviderId) : undefined;
    const buildTestProvider = (tok?: string) =>
      useDemo
        ? new DemoLlmProvider(providerId, 0)
        : createProvider(
            {
              id: providerId,
              name: savedProvider?.name ?? 'Inline Test',
              apiFormat: apiFormat as 'openai' | 'openai-responses' | 'anthropic',
              baseUrl,
              ...(tok ? { apiKey: tok } : {}),
              ...(isOAuth ? { authMode: 'oauth' as const } : {}),
              ...(oauthHeaders ? { headers: oauthHeaders } : {}),
            },
            this.opts.fetchImpl,
          );

    try {
      let reply = '';
      let ttftMs: number | undefined;
      let provider = buildTestProvider(apiKey);
      let retriedOAuth = false;
      while (true) {
        try {
          reply = '';
          ttftMs = undefined;
          for await (const ev of provider.stream({
            model,
            messages: [{ role: 'user', content: 'Reply with a short hello and confirm connectivity.' }],
            maxOutputTokens: 32,
          })) {
            if (ev.type === 'text') {
              if (ttftMs === undefined) ttftMs = Date.now() - start;
              reply += ev.delta;
            }
          }
          break;
        } catch (innerErr) {
          const st = innerErr instanceof ProviderError ? innerErr.status : null;
          if (
            !retriedOAuth &&
            !reply &&
            st === 401 &&
            isOAuth &&
            savedProvider?.oauthAccountId &&
            this.oauthManager
          ) {
            retriedOAuth = true;
            const refreshed = await this.oauthManager.resolveAccessToken(savedProvider.oauthAccountId, {
              forceRefresh: true,
            });
            provider = buildTestProvider(refreshed);
            continue;
          }
          throw innerErr;
        }
      }
      const latencyMs = Date.now() - start;
      return {
        ok: true,
        profileId: pid,
        providerId,
        model,
        reply,
        replyPreview: reply.slice(0, 200),
        latencyMs,
        ...(ttftMs !== undefined ? { ttftMs } : {}),
        statusCode: 200,
        error: null,
        message: 'Connection verified',
        testedAtMs: Date.now(),
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const statusCode = err instanceof ProviderError && err.status !== null ? err.status : undefined;
      const error = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        profileId: pid,
        providerId,
        model,
        reply: '',
        replyPreview: '',
        latencyMs,
        ...(statusCode !== undefined ? { statusCode } : {}),
        error,
        message: error,
        testedAtMs: Date.now(),
      };
    }
  }

  async syncCatalog(
    input:
      | string
      | {
          providerId?: string;
          apiFormat?: 'openai' | 'openai-responses' | 'anthropic';
          baseUrl?: string;
          apiKey?: string;
        },
  ): Promise<ModelCatalogSyncResult> {
    const { config } = this.db.getModelConfigRow();
    const opts = typeof input === 'string' ? { providerId: input } : input ?? {};
    const provider = opts.providerId
      ? config.providers.find((p) => p.id === opts.providerId)
      : config.providers.find((p) => p.baseUrl !== 'demo://local') ?? config.providers[0];

    const providerId = provider?.id ?? opts.providerId ?? 'prov-demo';
    const baseUrl = opts.baseUrl?.trim() || provider?.baseUrl || 'demo://local';
    const apiFormat = opts.apiFormat || provider?.apiFormat || 'openai';
    const isOAuth =
      !opts.apiKey &&
      provider?.authType === 'oauth' &&
      Boolean(provider.oauthAccountId) &&
      Boolean(this.oauthManager);
    let apiKey = opts.apiKey || provider?.apiKey;
    const syncedAtMs = Date.now();

    if (baseUrl === 'demo://local') {
      const ids = ['rokbot-demo-1'];
      return {
        ok: true,
        providerId,
        syncedAtMs,
        addedCount: 0,
        updatedCount: 0,
        totalCount: ids.length,
        modelIds: ids,
        error: null,
      };
    }

    try {
      if (isOAuth && provider?.oauthAccountId && this.oauthManager) {
        apiKey = await this.oauthManager.resolveAccessToken(provider.oauthAccountId);
      }
      const fetchFn = this.opts.fetchImpl ?? (globalThis.fetch as FetchLike);
      const url = (() => {
        const trimmed = baseUrl.replace(/\/+$/, '');
        if (apiFormat === 'anthropic') {
          if (trimmed.endsWith('/models')) return trimmed;
          try {
            const parsed = new URL(trimmed);
            if (parsed.pathname === '' || parsed.pathname === '/') {
              return `${trimmed}/v1/models`;
            }
          } catch {
            // non-URL relative base path
          }
        }
        return joinUrl(trimmed, '/models');
      })();
      const oauthHeaders = isOAuth ? this.buildOAuthHeaders(provider?.oauthProviderId) : undefined;
      const buildHeaders = (tok?: string): Record<string, string> => {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (apiFormat === 'anthropic') {
          headers['anthropic-version'] = '2023-06-01';
          if (isOAuth) {
            if (tok) headers.Authorization = `Bearer ${tok}`;
            headers['anthropic-beta'] = 'oauth-2025-04-20';
          } else if (tok) {
            headers['x-api-key'] = tok;
          }
        } else if (tok) {
          headers.Authorization = `Bearer ${tok}`;
        }
        if (oauthHeaders) {
          Object.assign(headers, oauthHeaders);
        }
        return headers;
      };

      let resp = await fetchFn(url, { method: 'GET', headers: buildHeaders(apiKey) });
      if (resp.status === 401 && isOAuth && provider?.oauthAccountId && this.oauthManager) {
        apiKey = await this.oauthManager.resolveAccessToken(provider.oauthAccountId, { forceRefresh: true });
        resp = await fetchFn(url, { method: 'GET', headers: buildHeaders(apiKey) });
      }
      if (!resp.ok) {
        const txt = await resp.text();
        return {
          ok: false,
          providerId,
          syncedAtMs,
          addedCount: 0,
          updatedCount: 0,
          totalCount: 0,
          modelIds: [],
          error: `HTTP ${resp.status}: ${txt.slice(0, 200)}`,
        };
      }
      const json = (await resp.json()) as { data?: { id?: string }[]; models?: ({ id?: string } | string)[] };
      const rawList = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
      const modelIds = rawList
        .map((item) => (typeof item === 'string' ? item : String(item?.id ?? '')))
        .filter((id) => id.length > 0);

      const existingSynced = this.db.getJsonScope<Record<string, string[]>>('model_catalog_synced', {});
      const prevIds = new Set(existingSynced[providerId] ?? []);
      const addedCount = modelIds.filter((id) => !prevIds.has(id)).length;
      const updatedCount = modelIds.length - addedCount;
      existingSynced[providerId] = modelIds;
      this.db.setJsonScope('model_catalog_synced', existingSynced);

      return {
        ok: true,
        providerId,
        syncedAtMs,
        addedCount,
        updatedCount,
        totalCount: modelIds.length,
        modelIds,
        error: null,
      };
    } catch (err) {
      return {
        ok: false,
        providerId,
        syncedAtMs,
        addedCount: 0,
        updatedCount: 0,
        totalCount: 0,
        modelIds: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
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
    const syncedMap = this.db.getJsonScope<Record<string, string[]>>('model_catalog_synced', {});
    for (const ids of Object.values(syncedMap)) {
      for (const id of ids) {
        if (!models.some((m) => m.id === id)) {
          models.push({
            id,
            efforts: ['default', 'low', 'medium', 'high'],
            source: 'provider',
            contextWindowTokens: 128_000,
            summaryThresholdTokens: 96_000,
          });
        }
      }
    }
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
