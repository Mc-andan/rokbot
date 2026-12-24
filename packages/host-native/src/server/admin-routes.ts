import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hashPassword } from '../auth/passwords.js';
import { ADMIN_COOKIE_NAME, type AuthService } from '../auth/service.js';
import os from 'node:os';
import { SUPPORTED_LOCALES, normalizeLocaleCode, isSupportedLocale } from '@rokbot/protocol';
import type { BoxManager } from '../box/client.js';
import type { ConnectorsManager } from '../connectors/manager.js';
import { handleConnectorRoutes } from '../connectors/routes.js';
import type { EventBus } from '../events/bus.js';
import type { CuaRelay } from '../kernel/cua-relay.js';
import { deliverOutboundWebhook, type AgentKernel } from '../kernel/kernel.js';
import { FREE_MODEL_PRESETS, quickConnectPreset, type QuickConnectBody } from '../kernel/model-presets.js';
import { sanitizeOAuthErrorMessage, type ModelOAuthManager } from '../kernel/oauth-providers.js';
import type { ModelRouter } from '../kernel/router.js';
import { isValidCron, type AutomationScheduler } from '../kernel/scheduler.js';
import type { HostDatabase, UserRole } from '../storage/db.js';
import { buildUsageOverview, buildUsageReport } from '../storage/usage.js';
import {
  assertSafeMutationOrigin,
  badRequest,
  cookie,
  forbidden,
  HttpError,
  isHttpsRequest,
  notFound,
  readJson,
  sendJson,
} from '../util/http.js';
import { RateLimiter } from '../util/rate-limit.js';

const adminRateLimiter = new RateLimiter();
import { newToken, uuid } from '../util/ids.js';
import type { HotReloadResult, HotReloadScope } from './app.js';
import { clearExternalServiceConfigCache } from './external-services.js';
import type { AttachmentService } from './attachments.js';
import {
  buildLegacyMigrationPreview,
  globalLegacyMigrationStaging,
  importLegacyHostBundle,
  LEGACY_CONFIG_BACKUP_KIND,
  LEGACY_EXPORT_SCHEMA,
  parseLegacyArchiveFile,
  parseLegacyBundleJson,
  parseLegacyDataDirectory,
  pullFromLegacyHost,
  type LegacyConflictStrategy,
} from './legacy-migrate.js';
import { HOST_VERSION } from './rpc.js';
import type { HostUpdatesService } from './updates.js';

export interface AdminDeps {
  db: HostDatabase;
  auth: AuthService;
  bus: EventBus;
  router: ModelRouter;
  kernel?: AgentKernel;
  modelOAuth?: ModelOAuthManager;
  hotReloadConfig?: (scope: HotReloadScope, changedAgentId?: string) => HotReloadResult;
  boxManager: BoxManager;
  scheduler: AutomationScheduler;
  connectors: ConnectorsManager;
  cuaRelay: CuaRelay;
  updates?: HostUpdatesService;
  attachments?: AttachmentService;
  origin?: string;
  webDistDir?: string;
}

const ADMIN_BUILTIN_PLUGIN_CATALOG = [
  {
    id: 'coding-workbench',
    name: { zh: '编码工作台', en: 'Coding Workbench' },
    description: {
      zh: '在本机并行驱动 Codex、Claude Code 编码会话：Git Worktree 隔离、实时流式输出、审批与 Diff 审查。需在桌面端使用。',
      en: 'Run local Codex and Claude Code sessions in parallel with Git worktree isolation, live streaming, approvals, and diff review. Requires the desktop app.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    icon: 'terminal',
    category: 'development',
    slots: [],
  },
  {
    id: 'markdown-exporter',
    name: { zh: '对话 Markdown 导出', en: 'Markdown Exporter' },
    description: { zh: '在聊天顶栏添加一键导出干净 Markdown 对话记录按钮。', en: 'Adds chat.header.actions button to export clean Markdown transcripts.' },
    version: '1.0.0',
    author: 'RokBot Official',
    icon: 'file',
    category: 'productivity',
    slots: ['chat.header.actions'],
  },
  {
    id: 'webhook-automator',
    name: { zh: 'Webhook 自动化触发器', en: 'Webhook Automator' },
    description: { zh: '提供 composer 快捷触发按钮与 plugin_fire_webhook 工具。', en: 'Adds chat.composer.actions trigger button and SSRF-guarded plugin_fire_webhook tool.' },
    version: '1.0.0',
    author: 'RokBot Official',
    icon: 'webhook',
    category: 'automation',
    slots: ['chat.composer.actions'],
  },
  {
    id: 'agy-remote',
    name: { zh: '反重力远程 (Antigravity Remote)', en: 'Antigravity Remote' },
    description: {
      zh: '通过 RokBot 内网穿透/Host 通道直接转发本机 Antigravity 桌面端界面。',
      en: 'Proxies your local Antigravity Desktop UI through RokBot Host / Tailcat tunnel.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    icon: 'monitor',
    category: 'development',
    slots: ['home.banner', 'settings.panel'],
  },
];

function sanitizePluginHtml(raw: string): string {
  return raw
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

function getPluginTableColumns(deps: AdminDeps): Set<string> {
  const cols = deps.db.db.prepare('PRAGMA table_info(plugins)').all() as { name: string }[];
  return new Set(cols.map((c) => c.name));
}

function isMcpConnectorId(deps: AdminDeps, id: string): boolean {
  if (id === 'cua-driver') return false;
  if (id.startsWith('mcp-')) return true;
  return deps.connectors.listCatalog().some((c) => c.id === id);
}

export async function handleAdminApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  deps: AdminDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const sub = url.pathname.slice('/admin/api'.length);

  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    assertSafeMutationOrigin(req);
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      throw forbidden('cross-site admin mutation forbidden');
    }
  }

  /* -------------------------- Public Admin Routes -------------------------- */
  if (sub === '/status' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      initialized: deps.auth.isInitialized(),
      hostVersion: HOST_VERSION,
      demoLlm: deps.router.isDemoForced() || !deps.router.hasRealConfiguredKey(),
    });
    return true;
  }

  if (sub === '/locales' && method === 'GET') {
    sendJson(res, 200, { ok: true, locales: SUPPORTED_LOCALES });
    return true;
  }

  const localeMatch = /^\/locales\/([^/]+)$/.exec(sub);
  if (localeMatch && method === 'GET') {
    const rawCode = decodeURIComponent(localeMatch[1]!);
    const code = isSupportedLocale(rawCode) ? rawCode : normalizeLocaleCode(rawCode);
    if (code === 'en' || code === 'zh-CN') {
      sendJson(res, 200, { ok: true, code, messages: {} });
      return true;
    }
    const candidates = [
      path.resolve(process.cwd(), 'packages/host-native/locales', `${code}.json`),
      path.resolve(process.cwd(), 'locales', `${code}.json`),
      path.resolve(path.dirname(new URL(import.meta.url).pathname), '../locales', `${code}.json`),
      path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../locales', `${code}.json`),
    ];
    for (const file of candidates) {
      if (fs.existsSync(file)) {
        try {
          const messages = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
          sendJson(res, 200, { ok: true, code, messages });
          return true;
        } catch {
          // try next candidate
        }
      }
    }
    sendJson(res, 200, { ok: true, code, messages: {} });
    return true;
  }

  if (sub === '/setup' && method === 'POST') {
    if (req.headers['x-rokbot-csrf'] !== '1') {
      throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
    }
    const remoteIp = req.socket.remoteAddress ?? '127.0.0.1';
    adminRateLimiter.consumeOrThrow(`admin-setup:${remoteIp}`, 15, 60_000, 'too many setup attempts; retry later');
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const user = deps.auth.setupFirstRun({
      username: typeof body.username === 'string' ? body.username : 'admin',
      displayName: typeof body.displayName === 'string' ? body.displayName : 'Admin',
      password: String(body.password ?? ''),
    });
    deps.db.recordSecurityAudit({
      eventType: 'admin_setup',
      actorUserId: user.id,
      targetId: user.id,
      remoteIp,
      outcome: 'allowed',
      detail: { username: user.username },
    });
    const { sessionId } = deps.auth.createAdminSession(user.username, String(body.password ?? ''));
    sendJson(
      res,
      201,
      {
        ok: true,
        initialized: true,
        user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
      },
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, sessionId, { maxAgeSec: 7 * 86400, sameSite: 'Strict', secure: isHttpsRequest(req) }) },
    );
    return true;
  }

  if (sub === '/login' && method === 'POST') {
    if (req.headers['x-rokbot-csrf'] !== '1') {
      throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
    }
    const remoteIp = req.socket.remoteAddress ?? '127.0.0.1';
    adminRateLimiter.consumeOrThrow(`admin-login:${remoteIp}`, 25, 60_000, 'too many admin login attempts; retry later');
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const { sessionId, user } = deps.auth.createAdminSession(
      typeof body.username === 'string' ? body.username : undefined,
      String(body.password ?? ''),
    );
    deps.db.recordSecurityAudit({
      eventType: 'admin_login',
      actorUserId: user.id,
      targetId: user.id,
      remoteIp,
      outcome: 'allowed',
      detail: { username: user.username },
    });
    sendJson(
      res,
      200,
      {
        ok: true,
        user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
      },
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, sessionId, { maxAgeSec: 7 * 86400, sameSite: 'Strict', secure: isHttpsRequest(req) }) },
    );
    return true;
  }

  if (sub === '/logout' && method === 'POST') {
    if (req.headers['x-rokbot-csrf'] !== '1') {
      throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
    }
    deps.auth.destroyAdminSession(req);
    sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, '', { maxAgeSec: 0, sameSite: 'Strict', secure: isHttpsRequest(req) }) },
    );
    return true;
  }

  if (sub === '/session' && method === 'GET') {
    const publicUrl = deps.origin ?? `${url.protocol}//${url.host}`;
    const webLoginUrl = `${publicUrl}/web/login`;
    const webClientAvailable = Boolean(
      deps.webDistDir && fs.existsSync(path.join(deps.webDistDir, 'index.html')),
    );
    try {
      const auth = deps.auth.authenticateAdminSession(req, false);
      sendJson(res, 200, {
        authenticated: true,
        initialized: deps.auth.isInitialized(),
        publicUrl,
        webLoginUrl,
        webClientAvailable,
        user: {
          id: auth.user.id,
          username: auth.user.username,
          displayName: auth.user.displayName,
          role: auth.user.role,
        },
      });
    } catch {
      sendJson(res, 200, {
        authenticated: false,
        initialized: deps.auth.isInitialized(),
        publicUrl,
        webLoginUrl,
        webClientAvailable,
        user: null,
      });
    }
    return true;
  }

  /* ---------------------- Authenticated Admin Routes ---------------------- */
  const auth = deps.auth.authenticateAdminSession(req, true);

  if (sub === '/pairing-keys' || /^\/pairing-keys\/[^/]+$/.test(sub)) {
    throw new HttpError(410, 'pairing-code authentication has been removed; sign in with username and password');
  }

  if (sub === '/users' && method === 'GET') {
    const users = deps.db.listUsers().map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      createdAtMs: u.createdAtMs,
    }));
    sendJson(res, 200, { ok: true, users });
    return true;
  }

  if (sub === '/users' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const user = deps.auth.createUser({
      username: String(body.username ?? ''),
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
      password: String(body.password ?? ''),
      role: body.role === 'admin' ? 'admin' : 'member',
    });
    sendJson(res, 201, {
      ok: true,
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
    });
    return true;
  }

  const userPwMatch = /^\/users\/([^/]+)\/password$/.exec(sub);
  if (userPwMatch && method === 'POST') {
    const targetId = decodeURIComponent(userPwMatch[1]!);
    const existing = deps.db.getUserById(targetId);
    if (!existing) throw notFound(`user not found: ${targetId}`);
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) {
      throw badRequest('password must be 8..128 characters');
    }
    deps.db.updateUserPassword(targetId, hashPassword(password));
    deps.db.recordSecurityAudit({
      eventType: 'admin_user_password_reset',
      actorUserId: auth.user.id,
      targetId,
      outcome: 'allowed',
      detail: { revokeDevices: body.revokeDevices === true },
    });
    let revokedDevices = 0;
    if (body.revokeDevices === true) {
      for (const dev of deps.db.listDevices()) {
        if (dev.userId === targetId && !dev.revokedAtMs) {
          deps.db.revokeDevice(dev.id);
          deps.boxManager.revokeTicketsForDevice(dev.id);
          revokedDevices += 1;
        }
      }
      deps.boxManager.revokeTicketsForUser(targetId);
    }
    sendJson(res, 200, { ok: true, id: targetId, revokedDevices });
    return true;
  }

  const userItemMatch = /^\/users\/([^/]+)$/.exec(sub);
  if (userItemMatch) {
    const targetId = decodeURIComponent(userItemMatch[1]!);
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const existing = deps.db.getUserById(targetId);
      if (!existing) throw notFound(`user not found: ${targetId}`);
      const nextRole: UserRole | undefined =
        body.role === 'admin' || body.role === 'member' ? body.role : undefined;
      if (existing.role === 'admin' && nextRole === 'member') {
        const admins = deps.db.listUsers().filter((u) => u.role === 'admin');
        if (admins.length <= 1) throw badRequest('cannot demote the last admin user');
      }
      if (typeof body.password === 'string' && body.password.length > 0) {
        if (body.password.length < 8 || body.password.length > 128) {
          throw badRequest('password must be 8..128 characters');
        }
        deps.db.updateUserPassword(targetId, hashPassword(body.password));
      }
      const updated = deps.db.updateUserAdmin(targetId, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        role: nextRole,
      })!;
      sendJson(res, 200, {
        ok: true,
        user: { id: updated.id, username: updated.username, displayName: updated.displayName, role: updated.role },
      });
      return true;
    }
    if (method === 'DELETE') {
      const existing = deps.db.getUserById(targetId);
      if (!existing) throw notFound(`user not found: ${targetId}`);
      if (existing.role === 'admin') {
        const admins = deps.db.listUsers().filter((u) => u.role === 'admin');
        if (admins.length <= 1) throw badRequest('cannot delete the last admin user');
      }
      deps.db.deleteUser(targetId);
      sendJson(res, 200, { ok: true, id: targetId });
      return true;
    }
  }

  if (sub === '/devices' && method === 'GET') {
    const userById = new Map(deps.db.listUsers().map((u) => [u.id, u]));
    const devices = deps.db.listDevices().map((d) => {
      const owner = userById.get(d.userId);
      return {
        id: d.id,
        userId: d.userId,
        username: owner?.username ?? null,
        displayName: owner?.displayName ?? null,
        ownerUsername: owner?.username ?? null,
        ownerDisplayName: owner?.displayName ?? null,
        deviceName: d.deviceName,
        platform: d.platform,
        clientKind: d.clientKind,
        revokedAtMs: d.revokedAtMs,
        lastSeenAtMs: d.lastSeenAtMs,
      };
    });
    sendJson(res, 200, { ok: true, devices });
    return true;
  }

  const devDelMatch = /^\/devices\/([^/]+)\/revoke$/.exec(sub);
  if (devDelMatch && method === 'POST') {
    const devId = decodeURIComponent(devDelMatch[1]!);
    deps.db.revokeDevice(devId);
    deps.boxManager.revokeTicketsForDevice(devId);
    deps.db.recordSecurityAudit({
      eventType: 'admin_device_revoked',
      actorUserId: auth.user.id,
      targetId: devId,
      outcome: 'allowed',
    });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (sub === '/overview' && method === 'GET') {
    const tz = url.searchParams.get('timeZone') || 'UTC';
    const agents = deps.db.listAgentRecordsForUser(auth.user.id, 'admin').map((r) => deps.db.toAgentSummary(r, true));
    const usage = buildUsageOverview(deps.db, auth.user.id, 'admin', tz, '7d');
    const todayPeriod = usage.periods.find((p) => p.id === 'today');
    const d7Period = usage.periods.find((p) => p.id === '7d');
    const d30Period = usage.periods.find((p) => p.id === '30d');
    const computers = deps.cuaRelay.listComputers();
    const installedConns = deps.connectors.listInstalled();
    sendJson(res, 200, {
      ok: true,
      initialized: deps.auth.isInitialized(),
      hostVersion: HOST_VERSION,
      demoLlm: deps.router.isDemoForced() || !deps.router.hasRealConfiguredKey(),
      activeBotsCount: agents.filter((a) => a.isRunning).length,
      totalBotsCount: agents.length,
      agents,
      bots: agents,
      tokenUsage: {
        today: todayPeriod,
        d7: d7Period,
        d30: d30Period,
        hourlyBuckets: todayPeriod?.buckets ?? [],
        dailyBuckets: d30Period?.buckets ?? [],
        byModel: d30Period?.models ?? [],
      },
      computers,
      connectedDesktopsCount: computers.filter((c) => c.connected).length,
      connectorsSummary: {
        total: installedConns.length,
        connected: installedConns.filter((c) => c.status === 'connected').length,
        cuaEnabled: deps.cuaRelay.isCuaPluginEnabled(),
      },
      devicesCount: deps.db.countActiveDevices(),
      usersCount: deps.db.countUsers(),
    });
    return true;
  }

  if (sub === '/model' && method === 'GET') {
    sendJson(res, 200, deps.router.getPublicResponse(true));
    return true;
  }

  if (sub === '/model' && method === 'PUT') {
    const body = (await readJson(req, 512 * 1024)) as Record<string, unknown>;
    const updated = deps.router.updateConfig(body, Boolean(body.migrateLegacyRouting));
    const reloaded = deps.hotReloadConfig?.('models');
    sendJson(res, 200, {
      ...updated,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/model/catalog' && method === 'POST') {
    await readJson(req, 32 * 1024);
    sendJson(res, 200, deps.router.listCatalog());
    return true;
  }

  if (sub === '/model/sync' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const result = await deps.router.syncCatalog({
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      apiFormat:
        body.apiFormat === 'openai' || body.apiFormat === 'openai-responses' || body.apiFormat === 'anthropic'
          ? body.apiFormat
          : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
    });
    sendJson(res, 200, result);
    return true;
  }

  if (sub === '/model/reload' && method === 'POST') {
    await readJson(req, 16 * 1024).catch(() => ({}));
    const reloaded = deps.hotReloadConfig?.('models');
    const modelResp = deps.router.getPublicResponse(true);
    sendJson(res, 200, {
      ...modelResp,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/reload' && method === 'POST') {
    const body = (await readJson(req, 16 * 1024).catch(() => ({}))) as Record<string, unknown>;
    const rawScope = typeof body.scope === 'string' ? body.scope.trim() : 'all';
    const scope: HotReloadScope =
      rawScope === 'models' || rawScope === 'api' || rawScope === 'media' || rawScope === 'all'
        ? rawScope
        : (() => {
            throw badRequest(`invalid reload scope: ${rawScope}`);
          })();
    const changedAgentId = typeof body.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : undefined;
    if (deps.hotReloadConfig) {
      sendJson(res, 200, deps.hotReloadConfig(scope, changedAgentId));
    } else {
      const modelRes = scope === 'models' || scope === 'all' ? deps.router.reloadFromDb(changedAgentId ? { agentId: changedAgentId } : undefined) : undefined;
      if (scope === 'media' || scope === 'all') clearExternalServiceConfigCache();
      sendJson(res, 200, {
        ok: true,
        pid: process.pid,
        uptimeSec: Math.round(process.uptime()),
        scope,
        ...(modelRes ? { reload: modelRes.reload } : {}),
      });
    }
    return true;
  }

  /* -------------------------- Model OAuth Routes -------------------------- */
  if (sub === '/model/oauth/catalog' && method === 'GET') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    sendJson(res, 200, { ok: true, ...deps.modelOAuth.listCatalog() });
    return true;
  }

  if (sub === '/model/oauth/accounts' && method === 'GET') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    sendJson(res, 200, { ok: true, accounts: deps.modelOAuth.listAccounts() });
    return true;
  }

  if (sub === '/model/oauth/start' && method === 'POST') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const oauthProviderId = typeof body.oauthProviderId === 'string' ? body.oauthProviderId.trim() : '';
    if (!oauthProviderId) throw badRequest('oauthProviderId is required');
    const origin = deps.origin ?? `${url.protocol}//${url.host}`;
    const result = await deps.modelOAuth.startSession({
      oauthProviderId,
      adminUserId: auth.user.id,
      origin,
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      providerName: typeof body.providerName === 'string' ? body.providerName : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiFormat: typeof body.apiFormat === 'string' ? body.apiFormat : undefined,
      clientId: typeof body.clientId === 'string' ? body.clientId : undefined,
      clientSecret: typeof body.clientSecret === 'string' ? body.clientSecret : undefined,
      authUrl: typeof body.authUrl === 'string' ? body.authUrl : undefined,
      tokenUrl: typeof body.tokenUrl === 'string' ? body.tokenUrl : undefined,
      exchangeUrl: typeof body.exchangeUrl === 'string' ? body.exchangeUrl : undefined,
      flowType: body.flowType === 'device' || body.flowType === 'pkce' ? body.flowType : undefined,
      scopes: Array.isArray(body.scopes) ? body.scopes.map(String) : undefined,
      redirectUri: typeof body.redirectUri === 'string' ? body.redirectUri : undefined,
      autoCreateProfiles: typeof body.autoCreateProfiles === 'boolean' ? body.autoCreateProfiles : undefined,
      models: Array.isArray(body.models) ? body.models.map(String) : undefined,
    });
    sendJson(res, 200, result);
    return true;
  }

  const oauthSessMatch = /^\/model\/oauth\/sessions\/([^/]+)$/.exec(sub);
  if (oauthSessMatch && method === 'GET') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    const sessionId = decodeURIComponent(oauthSessMatch[1]!);
    const statusRes = await deps.modelOAuth.getSessionStatus(sessionId);
    if (statusRes.newlyCompleted) {
      deps.hotReloadConfig?.('models');
    }
    sendJson(res, 200, statusRes);
    return true;
  }

  if (sub === '/model/oauth/complete' && method === 'POST') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const result = await deps.modelOAuth.completeCallbackOrManual({
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
      state: typeof body.state === 'string' ? body.state : undefined,
      code: typeof body.code === 'string' ? body.code : undefined,
      callbackUrl: typeof body.callbackUrl === 'string' ? body.callbackUrl : undefined,
      token: typeof body.token === 'string' ? body.token : undefined,
      accountLabel: typeof body.accountLabel === 'string' ? body.accountLabel : undefined,
      adminUserId: auth.user.id,
      models: Array.isArray(body.models) ? body.models.map(String) : undefined,
    });
    const reloaded = deps.hotReloadConfig?.('models');
    sendJson(res, 200, {
      ...result,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/model/oauth/refresh-all' && method === 'POST') {
    if (!deps.modelOAuth) {
      sendJson(res, 503, { error: 'model OAuth manager unavailable' });
      return true;
    }
    await readJson(req, 16 * 1024).catch(() => ({}));
    const accounts = deps.modelOAuth.listAccounts();
    const results: Array<{
      id: string;
      providerId: string;
      accountLabel: string;
      ok: boolean;
      status?: string;
      expiresAtMs?: number | null;
      error?: string;
    }> = [];
    let refreshed = 0;
    let failed = 0;
    for (const acc of accounts) {
      try {
        const updated = await deps.modelOAuth.refreshAccount(acc.id);
        refreshed += 1;
        results.push({
          id: updated.id,
          providerId: updated.providerId,
          accountLabel: updated.accountLabel,
          ok: true,
          status: updated.status,
          expiresAtMs: updated.expiresAtMs,
        });
      } catch (err) {
        failed += 1;
        results.push({
          id: acc.id,
          providerId: acc.providerId,
          accountLabel: acc.accountLabel,
          ok: false,
          status: 'error',
          error: sanitizeOAuthErrorMessage(err),
        });
      }
    }
    const reloaded = refreshed > 0 ? deps.hotReloadConfig?.('models') : undefined;
    sendJson(res, 200, {
      ok: true,
      refreshed,
      failed,
      results,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  const oauthRefreshMatch = /^\/model\/oauth\/accounts\/([^/]+)\/refresh$/.exec(sub);
  if (oauthRefreshMatch && method === 'POST') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    await readJson(req, 16 * 1024).catch(() => ({}));
    const accountId = decodeURIComponent(oauthRefreshMatch[1]!);
    let account;
    try {
      account = await deps.modelOAuth.refreshAccount(accountId);
    } catch (err) {
      const safeMsg = sanitizeOAuthErrorMessage(err);
      if (err instanceof HttpError) {
        throw new HttpError(err.status, safeMsg);
      }
      throw new HttpError(502, safeMsg);
    }
    const reloaded = deps.hotReloadConfig?.('models');
    sendJson(res, 200, {
      ok: true,
      account,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  const oauthDelMatch = /^\/model\/oauth\/accounts\/([^/]+)$/.exec(sub);
  if (oauthDelMatch && method === 'DELETE') {
    if (!deps.modelOAuth) throw notFound('model OAuth manager unavailable');
    const accountId = decodeURIComponent(oauthDelMatch[1]!);
    const removeProvider = url.searchParams.get('removeProvider') === '1' || url.searchParams.get('removeProvider') === 'true';
    const result = deps.modelOAuth.deleteAccount(accountId, removeProvider);
    const reloaded = deps.hotReloadConfig?.('models');
    sendJson(res, 200, {
      ...result,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/model/routing-log' && method === 'GET') {
    sendJson(res, 200, { ok: true, entries: deps.router.getRoutingLog() });
    return true;
  }

  if (sub === '/model/test' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const result = await deps.router.testProfile({
      profileId: typeof body.profileId === 'string' ? body.profileId : undefined,
      providerId: typeof body.providerId === 'string' ? body.providerId : undefined,
      apiFormat:
        body.apiFormat === 'openai' ||
        body.apiFormat === 'openai-responses' ||
        body.apiFormat === 'anthropic' ||
        body.apiFormat === 'demo'
          ? body.apiFormat
          : undefined,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      model: typeof body.model === 'string' ? body.model : undefined,
    });
    sendJson(res, 200, result);
    return true;
  }

  if (sub === '/models/presets' && method === 'GET') {
    sendJson(res, 200, { ok: true, presets: FREE_MODEL_PRESETS });
    return true;
  }

  if (sub === '/models/quick-connect' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as QuickConnectBody;
    const result = quickConnectPreset(deps.db, body);
    const reloaded = deps.hotReloadConfig?.('models');
    if (!reloaded) deps.router.reloadFromDb();
    sendJson(res, 200, {
      ...result,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/plugins' && method === 'GET') {
    const rows = deps.db.db.prepare('SELECT * FROM plugins ORDER BY name ASC').all() as Record<string, unknown>[];
    const plugins = rows
      .filter((r) => !isMcpConnectorId(deps, String(r.id)))
      .map((r) => {
        let manifest: Record<string, unknown> | null = null;
        if (typeof r.manifest_json === 'string' && r.manifest_json.trim() && r.manifest_json !== '{}') {
          try {
            manifest = JSON.parse(r.manifest_json) as Record<string, unknown>;
          } catch {
            manifest = null;
          }
        }
        let capabilities: string[] = [];
        try {
          capabilities = JSON.parse(String(r.capabilities_json ?? '[]')) as string[];
        } catch {
          capabilities = [];
        }
        return {
          id: String(r.id),
          name: String(r.name),
          description: String(r.description ?? ''),
          icon: String(r.icon ?? 'puzzle'),
          category: String(r.category ?? 'general'),
          version: String(r.version ?? '0.1.0'),
          removable: Boolean(r.removable ?? 1),
          enabled: Boolean(r.enabled),
          running: Boolean(r.running),
          hasUi: Boolean(r.has_ui),
          source: typeof r.source === 'string' ? r.source : 'marketplace',
          capabilities,
          ...(manifest ? { manifest } : {}),
        };
      });
    sendJson(res, 200, { ok: true, plugins });
    return true;
  }

  if (sub === '/plugins/marketplace' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const cat = (url.searchParams.get('category') ?? 'all').trim().toLowerCase();
    const installedRows = deps.db.db.prepare('SELECT * FROM plugins').all() as Record<string, unknown>[];
    const installedById = new Map(installedRows.map((r) => [String(r.id), r]));

    const items = ADMIN_BUILTIN_PLUGIN_CATALOG.filter((item) => {
      if (isMcpConnectorId(deps, item.id)) return false;
      if (cat && cat !== 'all' && item.category !== cat) return false;
      if (q) {
        const hay = `${item.id} ${item.name.en} ${item.name.zh} ${item.description.en} ${item.description.zh}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).map((item) => {
      const inst = installedById.get(item.id);
      return {
        ...item,
        installed: Boolean(inst),
        enabled: inst ? Boolean(inst.enabled) : false,
      };
    });

    sendJson(res, 200, {
      ok: true,
      items,
      categories: ['all', 'ui', 'productivity', 'development', 'automation', 'ai'],
    });
    return true;
  }

  if ((sub === '/plugins/install' || sub === '/plugins/custom') && method === 'POST') {
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
    const rawManifest =
      body.manifest && typeof body.manifest === 'object' && !Array.isArray(body.manifest)
        ? (body.manifest as Record<string, unknown>)
        : body;
    const isCustom = sub === '/plugins/custom' || Boolean(body.manifest);
    const pluginId = String(rawManifest.id ?? body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('plugin id is required');
    if (isMcpConnectorId(deps, pluginId)) {
      throw badRequest('MCP connectors belong in Connectors & CUA, not Plugins Marketplace');
    }

    const catEntry = ADMIN_BUILTIN_PLUGIN_CATALOG.find((c) => c.id === pluginId);
    const nameObj = rawManifest.name && typeof rawManifest.name === 'object' ? (rawManifest.name as Record<string, unknown>) : null;
    const descObj =
      rawManifest.description && typeof rawManifest.description === 'object'
        ? (rawManifest.description as Record<string, unknown>)
        : null;
    const pluginName =
      typeof rawManifest.name === 'string'
        ? rawManifest.name.trim()
        : nameObj
          ? String(nameObj.zh ?? nameObj.en ?? pluginId)
          : catEntry
            ? catEntry.name.zh
            : pluginId;
    const pluginDesc =
      typeof rawManifest.description === 'string'
        ? rawManifest.description.trim()
        : descObj
          ? String(descObj.zh ?? descObj.en ?? '')
          : catEntry
            ? catEntry.description.zh
            : 'Custom RokBot plugin';
    const version = typeof rawManifest.version === 'string' && rawManifest.version.trim() ? rawManifest.version.trim() : '1.0.0';
    const category =
      typeof rawManifest.category === 'string' && rawManifest.category.trim()
        ? rawManifest.category.trim()
        : catEntry?.category ?? 'ui';
    const icon = typeof rawManifest.icon === 'string' && rawManifest.icon.trim() ? rawManifest.icon.trim() : catEntry?.icon ?? 'puzzle';

    const sanitizedManifest: Record<string, unknown> = { ...rawManifest, id: pluginId };
    if (sanitizedManifest.ui && typeof sanitizedManifest.ui === 'object' && !Array.isArray(sanitizedManifest.ui)) {
      const uiObj = { ...(sanitizedManifest.ui as Record<string, unknown>) };
      if (typeof uiObj.panelHtml === 'string') {
        uiObj.panelHtml = sanitizePluginHtml(uiObj.panelHtml);
      }
      sanitizedManifest.ui = uiObj;
    }

    const uiRaw = sanitizedManifest.ui as Record<string, unknown> | undefined;
    const hasUi = Boolean(uiRaw && (uiRaw.slots || uiRaw.themeTokens || uiRaw.panelHtml));
    const caps: string[] = [];
    if (uiRaw?.slots && Array.isArray(uiRaw.slots)) caps.push('ui-slots');
    if (uiRaw?.themeTokens) caps.push('theme-tokens');
    if (Array.isArray(sanitizedManifest.tools) && sanitizedManifest.tools.length > 0) caps.push('tools');
    if (Array.isArray(sanitizedManifest.slashCommands) && sanitizedManifest.slashCommands.length > 0) {
      caps.push('slash-commands');
    }

    const now = Date.now();
    const cols = getPluginTableColumns(deps);
    if (cols.has('manifest_json') && cols.has('source')) {
      deps.db.db
        .prepare(
          `INSERT INTO plugins (id, machine_id, name, description, icon, category, version, removable, enabled, available, running, has_ui, ui_json, capabilities_json, manifest_json, source, created_at_ms, updated_at_ms)
           VALUES (?, 'local', ?, ?, ?, ?, ?, 1, 1, 1, 1, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             description = excluded.description,
             category = excluded.category,
             version = excluded.version,
             enabled = 1,
             has_ui = excluded.has_ui,
             ui_json = excluded.ui_json,
             capabilities_json = excluded.capabilities_json,
             manifest_json = excluded.manifest_json,
             source = excluded.source,
             updated_at_ms = excluded.updated_at_ms`,
        )
        .run(
          pluginId,
          pluginName,
          pluginDesc,
          icon,
          category,
          version,
          hasUi ? 1 : 0,
          uiRaw ? JSON.stringify(uiRaw) : null,
          JSON.stringify(caps),
          JSON.stringify(sanitizedManifest),
          isCustom ? 'custom' : 'marketplace',
          now,
          now,
        );
    } else {
      deps.db.db
        .prepare(
          `INSERT INTO plugins (id, machine_id, name, description, icon, category, version, removable, enabled, available, running, has_ui, ui_json, capabilities_json, created_at_ms)
           VALUES (?, 'local', ?, ?, ?, ?, ?, 1, 1, 1, 1, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             description = excluded.description,
             category = excluded.category,
             version = excluded.version,
             enabled = 1,
             has_ui = excluded.has_ui,
             ui_json = excluded.ui_json,
             capabilities_json = excluded.capabilities_json`,
        )
        .run(
          pluginId,
          pluginName,
          pluginDesc,
          icon,
          category,
          version,
          hasUi ? 1 : 0,
          uiRaw ? JSON.stringify(uiRaw) : null,
          JSON.stringify(caps),
          now,
        );
    }

    deps.bus.publishPluginEvent({ ok: true, installed: pluginId });
    sendJson(res, 200, { ok: true, id: pluginId, manifest: sanitizedManifest });
    return true;
  }

  if (sub === '/plugins/toggle' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId is required');
    const enabled = body.enabled ? 1 : 0;
    const upd = deps.db.db.prepare('UPDATE plugins SET enabled = ? WHERE id = ?').run(enabled, pluginId);
    if (upd.changes === 0) throw notFound(`plugin not found: ${pluginId}`);
    deps.bus.publishPluginEvent({ ok: true, toggled: pluginId, enabled: Boolean(enabled) });
    sendJson(res, 200, { ok: true, id: pluginId, enabled: Boolean(enabled) });
    return true;
  }

  if (sub === '/plugins/uninstall' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId is required');
    deps.db.db.prepare('DELETE FROM plugins WHERE id = ? AND removable = 1').run(pluginId);
    deps.bus.publishPluginEvent({ ok: true, uninstalled: pluginId });
    sendJson(res, 200, { ok: true, id: pluginId });
    return true;
  }

  if (sub === '/connectors' || sub.startsWith('/connectors/')) {
    const connSub = sub.slice('/connectors'.length);
    const handled = await handleConnectorRoutes(req, res, url, connSub, deps.connectors, deps.cuaRelay);
    if (handled) return true;
  }

  const agentPermMatch = /^\/agents\/([^/]+)\/tool-permissions$/.exec(sub);
  if (agentPermMatch) {
    const agentId = decodeURIComponent(agentPermMatch[1]!);
    if (!deps.db.getAgentRecord(agentId)) throw notFound(`agent not found: ${agentId}`);
    if (method === 'GET') {
      sendJson(res, 200, deps.connectors.getBotToolPermissions(agentId));
      return true;
    }
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      sendJson(
        res,
        200,
        deps.connectors.setBotToolPermissions(
          agentId,
          body as Parameters<ConnectorsManager['setBotToolPermissions']>[1],
        ),
      );
      return true;
    }
  }

  if (sub === '/auto-approve' && (method === 'GET' || method === 'PUT')) {
    if (method === 'GET') {
      const settings = deps.db.getHostSettings(auth.user.id);
      sendJson(res, 200, {
        ok: true,
        enabled: Boolean(settings.autoReviewInstructions?.isEnabled),
        allowInstructions: settings.autoReviewInstructions?.allowInstructions ?? [],
        blockInstructions: settings.autoReviewInstructions?.blockInstructions ?? [],
        rules: deps.connectors.listAutoApproveRules(),
        audit: deps.connectors.listAutoApproveAudit(undefined, 100),
      });
      return true;
    }
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const cur = deps.db.getHostSettings(auth.user.id);
    const nextAuto = {
      isEnabled: body.enabled !== undefined ? Boolean(body.enabled) : Boolean(cur.autoReviewInstructions?.isEnabled),
      allowInstructions: Array.isArray(body.allowInstructions)
        ? body.allowInstructions.map(String)
        : cur.autoReviewInstructions?.allowInstructions ?? [],
      blockInstructions: Array.isArray(body.blockInstructions)
        ? body.blockInstructions.map(String)
        : cur.autoReviewInstructions?.blockInstructions ?? [],
    };
    deps.db.setHostSettings(auth.user.id, 'admin', { autoReviewInstructions: nextAuto });
    sendJson(res, 200, {
      ok: true,
      enabled: nextAuto.isEnabled,
      allowInstructions: nextAuto.allowInstructions,
      blockInstructions: nextAuto.blockInstructions,
      rules: deps.connectors.listAutoApproveRules(),
    });
    return true;
  }

  if (sub === '/auto-approve/rules' && (method === 'GET' || method === 'POST')) {
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, rules: deps.connectors.listAutoApproveRules() });
      return true;
    }
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const action = body.action === 'block' || body.action === 'ask' ? body.action : 'allow';
    const instruction = String(body.instruction ?? '').trim();
    if (!instruction) throw badRequest('instruction is required');
    const rule = deps.connectors.createAutoApproveRule({
      name: typeof body.name === 'string' && body.name.trim() ? body.name : `${action} rule`,
      enabled: body.enabled !== false,
      action,
      instruction,
      agentIds: Array.isArray(body.agentIds) ? body.agentIds.map(String) : undefined,
      toolNames: Array.isArray(body.toolNames) ? body.toolNames.map(String) : undefined,
      priority: typeof body.priority === 'number' ? body.priority : 0,
    });
    sendJson(res, 201, { ok: true, rule });
    return true;
  }

  const aaRuleMatch = /^\/auto-approve\/rules\/([^/]+)$/.exec(sub);
  if (aaRuleMatch) {
    const ruleId = decodeURIComponent(aaRuleMatch[1]!);
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const rule = deps.connectors.updateAutoApproveRule(
        ruleId,
        body as Parameters<ConnectorsManager['updateAutoApproveRule']>[1],
      );
      sendJson(res, 200, { ok: true, rule });
      return true;
    }
    if (method === 'DELETE') {
      const deleted = deps.connectors.deleteAutoApproveRule(ruleId);
      if (!deleted) throw notFound(`rule not found: ${ruleId}`);
      sendJson(res, 200, { ok: true, id: ruleId });
      return true;
    }
  }

  if (sub === '/auto-approve/audit' && method === 'GET') {
    const agentId = url.searchParams.get('agentId') ?? undefined;
    const limit = Number(url.searchParams.get('limit') ?? '100') || 100;
    sendJson(res, 200, { ok: true, entries: deps.connectors.listAutoApproveAudit(agentId, limit) });
    return true;
  }

  if (sub === '/media-config' && (method === 'GET' || method === 'PUT' || method === 'POST')) {
    const defaultMedia = {
      realtimeVoice: { enabled: true, url: '', apiKey: '', model: 'gpt-4o-realtime-preview', voice: 'alloy' },
      stt: { provider: 'host-native', model: 'whisper-1', language: 'auto' },
      tts: { provider: 'host-native', model: 'tts-1', voice: 'alloy', speed: 1.0 },
      imageGen: { enabled: true, provider: 'demo', model: 'gpt-image-1', size: '1024x1024' },
      webSearch: { enabled: true, provider: 'duckduckgo', maxResults: 5 },
    };
    const cur = deps.db.getJsonScope<Record<string, unknown>>('media_config', defaultMedia);
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, config: cur });
      return true;
    }
    const patch = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const payload = patch.config && typeof patch.config === 'object' ? (patch.config as Record<string, unknown>) : patch;
    const next: Record<string, unknown> = { ...cur, ...payload, updatedAtMs: Date.now() };
    deps.db.setJsonScope('media_config', next);

    // Sync Admin Media Config changes to voice.json / speech.json so external-services.ts picks them up live.
    const dataDir = deps.db.dataDir;
    const syncJsonFile = (filename: string, mutator: (obj: Record<string, unknown>) => void) => {
      try {
        const fp = path.join(dataDir, filename);
        const existing = fs.existsSync(fp) ? (JSON.parse(fs.readFileSync(fp, 'utf8')) as Record<string, unknown>) : {};
        mutator(existing);
        fs.writeFileSync(fp, JSON.stringify(existing, null, 2), 'utf8');
      } catch {
        // non-fatal if read-only or malformed
      }
    };
    const sttCfg = next.stt && typeof next.stt === 'object' ? (next.stt as Record<string, unknown>) : null;
    if (sttCfg && (typeof sttCfg.endpoint === 'string' || typeof sttCfg.model === 'string')) {
      syncJsonFile('speech.json', (obj) => {
        if (typeof sttCfg.provider === 'string') obj.provider = sttCfg.provider;
        if (typeof sttCfg.model === 'string') obj.model = sttCfg.model;
        if (typeof sttCfg.language === 'string') obj.language = sttCfg.language;
        if (typeof sttCfg.endpoint === 'string' && sttCfg.endpoint.trim()) obj.endpoint = sttCfg.endpoint.trim();
        if (typeof sttCfg.apiKey === 'string' && sttCfg.apiKey.trim()) obj.apiKey = sttCfg.apiKey.trim();
      });
    }
    const ttsCfg = next.tts && typeof next.tts === 'object' ? (next.tts as Record<string, unknown>) : null;
    const rtCfg = next.realtimeVoice && typeof next.realtimeVoice === 'object' ? (next.realtimeVoice as Record<string, unknown>) : null;
    if (ttsCfg || rtCfg) {
      syncJsonFile('voice.json', (obj) => {
        if (rtCfg && typeof rtCfg.enabled === 'boolean') obj.enabled = rtCfg.enabled;
        const ttsObj = obj.tts && typeof obj.tts === 'object' ? (obj.tts as Record<string, unknown>) : {};
        if (ttsCfg) {
          if (typeof ttsCfg.provider === 'string') ttsObj.provider = ttsCfg.provider;
          if (typeof ttsCfg.model === 'string') ttsObj.model = ttsCfg.model;
          if (typeof ttsCfg.voice === 'string') ttsObj.voice = ttsCfg.voice;
          if (typeof ttsCfg.speed === 'number') ttsObj.speed = ttsCfg.speed;
          if (typeof ttsCfg.endpoint === 'string' && ttsCfg.endpoint.trim()) ttsObj.endpoint = ttsCfg.endpoint.trim();
          if (typeof ttsCfg.apiKey === 'string' && ttsCfg.apiKey.trim()) ttsObj.apiKey = ttsCfg.apiKey.trim();
        }
        obj.tts = ttsObj;
      });
    }
    const reloaded = deps.hotReloadConfig?.('media');
    if (!reloaded) clearExternalServiceConfigCache();

    sendJson(res, 200, {
      ok: true,
      config: next,
      pid: reloaded?.pid ?? process.pid,
      uptimeSec: reloaded?.uptimeSec ?? Math.round(process.uptime()),
    });
    return true;
  }

  if (sub === '/backup/export' && (method === 'GET' || method === 'POST')) {
    let includeCreds =
      url.searchParams.get('includeCredentials') === '1' ||
      url.searchParams.get('includeCredentials') === 'true';
    if (method === 'POST') {
      const body = (await readJson(req, 32 * 1024).catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.includeCredentials === 'boolean') {
        includeCreds = body.includeCredentials;
      }
    }

    const agentRecords = deps.db.listAgentRecordsForUser(auth.user.id, 'admin');
    const agents = agentRecords.map((a) => ({
      id: a.id,
      name: a.name,
      title: a.title,
      description: a.description,
      role: a.role,
      avatarShape: a.avatarShape,
      avatarColor: a.avatarColor,
      avatarStyle: a.avatarStyle ?? 'orb',
      isGroup: a.isGroup,
      notificationsEnabled: a.notificationsEnabled,
      notifyOnUpdatesEnabled: a.notifyOnUpdatesEnabled,
      isHiddenFromSidebar: a.isHiddenFromSidebar,
      voice: a.voice ?? {},
    }));
    const settings = deps.db.getHostSettings(auth.user.id) as Record<string, unknown>;
    const modelRouting = includeCreds
      ? deps.db.getModelConfigRow().config
      : deps.router.getPublicResponse(true).config;
    const connectors = deps.connectors.listInstalled().map((c) => ({
      id: c.id,
      catalogId: c.catalogId,
      name: c.name,
      kind: c.kind,
      category: c.category,
      url: c.url,
      enabled: c.enabled,
      disabledTools: c.disabledTools,
      config: includeCreds
        ? c.config
        : Object.fromEntries(
            Object.entries(c.config ?? {}).filter(([k]) => !/token|secret|key|password/i.test(k)),
          ),
    }));
    const skills = deps.db.db
      .prepare('SELECT id, agent_id, name, description, content, published FROM skills')
      .all() as Record<string, unknown>[];
    const automations = deps.scheduler.listAll() as Record<string, unknown>[];
    const autoApproveRules = deps.connectors.listAutoApproveRules();
    const webhookRows = deps.db.db
      .prepare('SELECT id, agent_id, automation_id, name, target_url, secret, enabled, created_at_ms FROM webhooks ORDER BY created_at_ms DESC')
      .all() as Record<string, unknown>[];
    const webhooks = webhookRows.map((w) => ({
      id: String(w.id),
      agentId: w.agent_id ? String(w.agent_id) : null,
      automationId: w.automation_id ? String(w.automation_id) : null,
      name: String(w.name),
      targetUrl: String(w.target_url ?? ''),
      enabled: Boolean(w.enabled),
      createdAtMs: Number(w.created_at_ms),
      ...(includeCreds && typeof w.secret === 'string' ? { secret: w.secret } : {}),
    }));
    const botToolPermissions: Record<string, unknown> = {};
    for (const a of agentRecords) {
      botToolPermissions[a.id] = deps.connectors.getBotToolPermissions(a.id);
    }

    const sections = {
      agents,
      settings,
      modelRouting,
      connectors,
      skills,
      automations,
      autoApproveRules,
      webhooks,
      botToolPermissions,
    };
    const checksumSha256 = createHash('sha256').update(JSON.stringify(sections)).digest('hex');
    sendJson(res, 200, {
      version: 1,
      exportedAt: new Date().toISOString(),
      hostVersion: HOST_VERSION,
      agentsCount: agents.length,
      includesCredentials: includeCreds,
      credentialsPolicy: includeCreds ? 'included-explicit' : 'redacted',
      sections,
      checksumSha256,
    });
    return true;
  }

  if (sub === '/backup/summary' && method === 'GET') {
    const agentRecords = deps.db.listAgentRecordsForUser(auth.user.id, 'admin');
    const skillsCnt = (deps.db.db.prepare('SELECT COUNT(*) AS c FROM skills').get() as { c: number }).c;
    const webhooksCnt = (deps.db.db.prepare('SELECT COUNT(*) AS c FROM webhooks').get() as { c: number }).c;
    sendJson(res, 200, {
      ok: true,
      counts: {
        agents: agentRecords.length,
        connectors: deps.connectors.listInstalled().length,
        skills: skillsCnt,
        automations: deps.scheduler.listAll().length,
        autoApproveRules: deps.connectors.listAutoApproveRules().length,
        webhooks: webhooksCnt,
        users: deps.db.countUsers(),
      },
    });
    return true;
  }

  if (sub === '/usage/export.csv' && method === 'GET') {
    const tz = url.searchParams.get('timeZone') || 'UTC';
    const range = url.searchParams.get('range') || '30d';
    const report = buildUsageReport(deps.db, auth.user.id, 'admin', {
      timeZone: tz,
      range,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      scope: 'all',
      filters: {},
      offset: 0,
      limit: 5000,
    });
    const lines = ['id,agentId,providerId,profileId,model,input,output,cached,reasoning,durationMs,status,createdAtMs'];
    for (const r of report.items) {
      lines.push(
        [r.id, r.agentId, r.providerId, r.profileId, r.model, r.input, r.output, r.cached, r.reasoning, r.durationMs ?? '', r.status, r.createdAtMs]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(','),
      );
    }
    const csv = lines.join('\n');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="usage-admin-export.csv"',
    });
    res.end(csv);
    return true;
  }

  if ((sub === '/backup/preview' || sub === '/backup/restore' || sub === '/backup/import') && method === 'POST') {
    const body = (await readJson(req, 32 * 1024 * 1024)) as Record<string, unknown>;
    // Auto-detect legacy Host formats (rokbot-legacy-host-bundle/v1 or rokbot-host-config-backup)
    if (body.schema === LEGACY_EXPORT_SCHEMA || body.kind === LEGACY_CONFIG_BACKUP_KIND) {
      const legacyBundle = parseLegacyBundleJson(body);
      if (sub === '/backup/preview') {
        const preview = buildLegacyMigrationPreview('inline-backup', legacyBundle);
        sendJson(res, 200, { ok: true, valid: true, legacyFormat: true, preview, summary: preview.counts });
        return true;
      }
      const resLegacy = importLegacyHostBundle(deps, auth.user.id, legacyBundle, {
        selectedSections: Array.isArray(body.selectedSections) ? body.selectedSections.map(String) : undefined,
        conflictStrategy:
          body.conflictStrategy === 'overwrite' || body.conflictStrategy === 'skip'
            ? body.conflictStrategy
            : 'merge',
        apiKeyOverrides:
          body.apiKeyOverrides && typeof body.apiKeyOverrides === 'object' && !Array.isArray(body.apiKeyOverrides)
            ? (body.apiKeyOverrides as Record<string, string>)
            : undefined,
        pauseImportedAutomations: body.pauseImportedAutomations !== false,
      });
      sendJson(res, 200, { legacyFormat: true, ...resLegacy });
      return true;
    }
    const rawSections = (body.sections && typeof body.sections === 'object' ? body.sections : body) as Record<string, unknown>;
    if (sub !== '/backup/import' && typeof body.checksumSha256 === 'string' && body.checksumSha256.trim()) {
      const actual = createHash('sha256').update(JSON.stringify(rawSections)).digest('hex');
      if (actual !== body.checksumSha256.trim()) {
        throw badRequest('backup checksumSha256 mismatch');
      }
    }
    const onlySections = Array.isArray(body.selectedSections)
      ? new Set(body.selectedSections.map(String))
      : null;
    const sectionSummary = {
      settings: Boolean(rawSections.settings && (!onlySections || onlySections.has('settings'))),
      modelRouting: Boolean(rawSections.modelRouting && (!onlySections || onlySections.has('modelRouting'))),
      agents: !onlySections || onlySections.has('agents') ? (Array.isArray(rawSections.agents) ? rawSections.agents.length : 0) : 0,
      connectors: !onlySections || onlySections.has('connectors') ? (Array.isArray(rawSections.connectors) ? rawSections.connectors.length : 0) : 0,
      skills: !onlySections || onlySections.has('skills') ? (Array.isArray(rawSections.skills) ? rawSections.skills.length : 0) : 0,
      automations: !onlySections || onlySections.has('automations') ? (Array.isArray(rawSections.automations) ? rawSections.automations.length : 0) : 0,
      autoApproveRules: !onlySections || onlySections.has('autoApproveRules') ? (Array.isArray(rawSections.autoApproveRules) ? rawSections.autoApproveRules.length : 0) : 0,
      webhooks: !onlySections || onlySections.has('webhooks') ? (Array.isArray(rawSections.webhooks) ? rawSections.webhooks.length : 0) : 0,
      botToolPermissions:
        !onlySections || onlySections.has('botToolPermissions')
          ? rawSections.botToolPermissions && typeof rawSections.botToolPermissions === 'object' && !Array.isArray(rawSections.botToolPermissions)
            ? Object.keys(rawSections.botToolPermissions).length
            : 0
          : 0,
    };
    if (sub === '/backup/preview') {
      sendJson(res, 200, { ok: true, valid: true, summary: sectionSummary });
      return true;
    }
    const sections: Record<string, unknown> = {};
    for (const k of Object.keys(rawSections)) {
      if (!onlySections || onlySections.has(k)) {
        sections[k] = rawSections[k];
      }
    }
    const restored = {
      settings: 0,
      modelRouting: 0,
      agents: 0,
      connectors: 0,
      skills: 0,
      automations: 0,
      autoApproveRules: 0,
      webhooks: 0,
      botToolPermissions: 0,
    };
    const now = Date.now();

    if (sections.settings && typeof sections.settings === 'object') {
      deps.db.setHostSettings(auth.user.id, 'admin', sections.settings as Record<string, unknown>);
      restored.settings = 1;
    }

    if (sections.modelRouting && typeof sections.modelRouting === 'object' && !Array.isArray(sections.modelRouting)) {
      const mr = sections.modelRouting as Record<string, unknown>;
      if (mr.version === 1 && Array.isArray(mr.providers) && mr.providers.length > 0 && Array.isArray(mr.profiles) && mr.profiles.length > 0) {
        deps.router.updateConfig(mr, false);
        deps.modelOAuth?.syncMissingAccountsInModelConfig();
        deps.hotReloadConfig?.('models');
        restored.modelRouting = 1;
      }
    }

    if (Array.isArray(sections.agents)) {
      const parseAvatarStyle = (v: unknown): 'orb' | 'chassis' | 'antenna' | 'visor' | 'pixel' | undefined => {
        if (v === 'orb' || v === 'chassis' || v === 'antenna' || v === 'visor' || v === 'pixel') return v;
        if (v === 'official') return 'orb';
        return undefined;
      };
      for (const item of sections.agents as Record<string, unknown>[]) {
        if (!item || typeof item.id !== 'string' || !item.id.trim() || typeof item.name !== 'string') continue;
        const agId = item.id.trim();
        const existing = deps.db.getAgentRecord(agId);
        const parsedStyle = parseAvatarStyle(item.avatarStyle);
        if (existing) {
          deps.db.updateAgentFields(agId, {
            name: item.name,
            title: typeof item.title === 'string' ? item.title : existing.title,
            description: typeof item.description === 'string' ? item.description : existing.description,
            avatarShape: typeof item.avatarShape === 'string' ? item.avatarShape : existing.avatarShape,
            avatarColor: typeof item.avatarColor === 'string' ? item.avatarColor : existing.avatarColor,
            avatarStyle: parsedStyle ?? existing.avatarStyle,
            notificationsEnabled:
              typeof item.notificationsEnabled === 'boolean'
                ? item.notificationsEnabled
                : existing.notificationsEnabled,
            notifyOnUpdatesEnabled:
              typeof item.notifyOnUpdatesEnabled === 'boolean'
                ? item.notifyOnUpdatesEnabled
                : existing.notifyOnUpdatesEnabled,
            isHiddenFromSidebar:
              typeof item.isHiddenFromSidebar === 'boolean'
                ? item.isHiddenFromSidebar
                : existing.isHiddenFromSidebar,
          });
        } else {
          deps.db.insertAgent({
            id: agId,
            ownerUserId: auth.user.id,
            name: item.name,
            title: typeof item.title === 'string' ? item.title : '',
            description: typeof item.description === 'string' ? item.description : '',
            role: typeof item.role === 'string' ? item.role : 'assistant',
            avatarPath: null,
            avatarVersion: 1,
            avatarShape: typeof item.avatarShape === 'string' ? item.avatarShape : 'circle',
            avatarColor: typeof item.avatarColor === 'string' ? item.avatarColor : 'blue',
            avatarStyle: parsedStyle ?? 'orb',
            isActive: false,
            isRunning: false,
            isComposingMessage: false,
            hasUnread: false,
            unreadCount: 0,
            lastViewedAtMs: now,
            lastActivityAtMs: now,
            awaitingUserResponse: null,
            activeProgress: null,
            notificationsEnabled: item.notificationsEnabled !== false,
            notifyOnUpdatesEnabled: item.notifyOnUpdatesEnabled !== false,
            isHiddenFromSidebar: Boolean(item.isHiddenFromSidebar),
            origin: 'backup',
            isGroup: Boolean(item.isGroup),
            voice: item.voice && typeof item.voice === 'object' ? (item.voice as Record<string, unknown>) : {},
            createdAtMs: now,
            updatedAtMs: now,
          });
        }
        restored.agents++;
      }
    }

    if (Array.isArray(sections.connectors)) {
      for (const c of sections.connectors) {
        if (c && typeof c === 'object') {
          deps.connectors.installConnector(c as Parameters<ConnectorsManager['installConnector']>[0]);
          restored.connectors++;
        }
      }
    }
    if (Array.isArray(sections.skills)) {
      for (const s of sections.skills as Record<string, unknown>[]) {
        if (!s || typeof s.name !== 'string') continue;
        const sid = typeof s.id === 'string' && s.id ? s.id : uuid();
        const agentId = typeof s.agent_id === 'string' ? s.agent_id : typeof s.agentId === 'string' ? s.agentId : null;
        if (agentId && !deps.db.getAgentRecord(agentId)) continue;
        deps.db.db
          .prepare(
            `INSERT INTO skills (id, agent_id, name, description, content, published_by_user_id, published, created_at_ms, updated_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, content = excluded.content, updated_at_ms = excluded.updated_at_ms`,
          )
          .run(sid, agentId, s.name, String(s.description ?? ''), String(s.content ?? ''), auth.user.id, s.published ? 1 : 0, now, now);
        restored.skills++;
      }
    }
    if (Array.isArray(sections.automations)) {
      const existingAutos = deps.scheduler.listAll() as Array<{ agentId?: string; name?: string; cron?: string }>;
      for (const a of sections.automations as Record<string, unknown>[]) {
        if (!a || typeof a.name !== 'string' || typeof a.cron !== 'string' || typeof a.prompt !== 'string') continue;
        const agId = typeof a.agentId === 'string' ? a.agentId : 'main';
        if (!deps.db.getAgentRecord(agId) || !isValidCron(a.cron)) continue;
        const duplicate = existingAutos.some((e) => e.agentId === agId && e.name === a.name && e.cron === a.cron);
        if (!duplicate) {
          deps.scheduler.createAutomation(agId, { name: a.name, cron: a.cron, prompt: a.prompt, enabled: Boolean(a.enabled) });
          restored.automations++;
        }
      }
    }
    if (Array.isArray(sections.autoApproveRules)) {
      const existingRules = new Map(deps.connectors.listAutoApproveRules().map((r) => [r.id, r]));
      for (const r of sections.autoApproveRules as Record<string, unknown>[]) {
        if (!r || typeof r.instruction !== 'string' || !r.instruction.trim()) continue;
        const action = r.action === 'block' || r.action === 'ask' ? r.action : 'allow';
        const rid = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : undefined;
        if (rid && existingRules.has(rid)) {
          deps.connectors.updateAutoApproveRule(rid, {
            name: typeof r.name === 'string' ? r.name : undefined,
            enabled: typeof r.enabled === 'boolean' ? r.enabled : undefined,
            action,
            instruction: r.instruction.trim(),
            agentIds: Array.isArray(r.agentIds) ? r.agentIds.map(String) : undefined,
            toolNames: Array.isArray(r.toolNames) ? r.toolNames.map(String) : undefined,
            priority: typeof r.priority === 'number' ? r.priority : undefined,
          });
        } else {
          deps.connectors.createAutoApproveRule({
            name: typeof r.name === 'string' && r.name.trim() ? r.name : `${action} rule`,
            enabled: r.enabled !== false,
            action,
            instruction: r.instruction.trim(),
            agentIds: Array.isArray(r.agentIds) ? r.agentIds.map(String) : undefined,
            toolNames: Array.isArray(r.toolNames) ? r.toolNames.map(String) : undefined,
            priority: typeof r.priority === 'number' ? r.priority : 0,
          });
        }
        restored.autoApproveRules++;
      }
    }
    if (Array.isArray(sections.webhooks)) {
      for (const w of sections.webhooks as Record<string, unknown>[]) {
        if (!w || typeof w.name !== 'string') continue;
        const wid = typeof w.id === 'string' && w.id.trim() ? w.id.trim() : uuid();
        const agentId = typeof w.agentId === 'string' ? w.agentId : typeof w.agent_id === 'string' ? w.agent_id : null;
        const safeAgentId = agentId && deps.db.getAgentRecord(agentId) ? agentId : null;
        const targetUrl = typeof w.targetUrl === 'string' ? w.targetUrl : typeof w.target_url === 'string' ? w.target_url : '';
        const secret = typeof w.secret === 'string' && w.secret ? w.secret : newToken();
        const enabled = w.enabled !== false ? 1 : 0;
        deps.db.db
          .prepare(
            `INSERT INTO webhooks (id, agent_id, name, target_url, secret, enabled, created_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               agent_id = excluded.agent_id,
               name = excluded.name,
               target_url = excluded.target_url,
               enabled = excluded.enabled`,
          )
          .run(wid, safeAgentId, w.name, targetUrl, secret, enabled, now);
        restored.webhooks++;
      }
    }
    if (sections.botToolPermissions && typeof sections.botToolPermissions === 'object' && !Array.isArray(sections.botToolPermissions)) {
      for (const [agId, permVal] of Object.entries(sections.botToolPermissions as Record<string, unknown>)) {
        if (!permVal || typeof permVal !== 'object' || !deps.db.getAgentRecord(agId)) continue;
        deps.connectors.setBotToolPermissions(
          agId,
          permVal as Parameters<ConnectorsManager['setBotToolPermissions']>[1],
        );
        restored.botToolPermissions++;
      }
    }

    sendJson(res, 200, { ok: true, restored });
    return true;
  }

  if (sub === '/computers' && method === 'GET') {
    sendJson(res, 200, { ok: true, computers: deps.cuaRelay.listComputers() });
    return true;
  }

  const computerItemMatch = /^\/computers\/([^/]+)$/.exec(sub);
  if (computerItemMatch) {
    const compId = decodeURIComponent(computerItemMatch[1]!);
    if (method === 'PATCH' || method === 'PUT') {
      const existing = deps.cuaRelay.getComputer(compId);
      if (!existing) throw notFound(`computer not found: ${compId}`);
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const nextLabel = typeof body.label === 'string' && body.label.trim() ? body.label.trim() : existing.label;
      const nextCuaEnabled = typeof body.cuaEnabled === 'boolean' ? (body.cuaEnabled ? 1 : 0) : existing.cuaEnabled ? 1 : 0;
      const nextCuaReady = nextCuaEnabled ? (existing.connected ? 1 : 0) : 0;
      deps.db.db
        .prepare('UPDATE registered_computers SET label = ?, cua_enabled = ?, cua_ready = ? WHERE id = ?')
        .run(nextLabel, nextCuaEnabled, nextCuaReady, compId);
      sendJson(res, 200, { ok: true, computer: deps.cuaRelay.getComputer(compId) });
      return true;
    }
    if (method === 'DELETE') {
      const resDel = deps.db.db.prepare('DELETE FROM registered_computers WHERE id = ?').run(compId);
      if (resDel.changes === 0) throw notFound(`computer not found: ${compId}`);
      sendJson(res, 200, { ok: true, id: compId });
      return true;
    }
  }

  const adminCuaMatch = /^\/computers\/([^/]+)\/cua$/.exec(sub);
  if (adminCuaMatch && method === 'POST') {
    const compId = decodeURIComponent(adminCuaMatch[1]!);
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const action = String(body.action ?? body.command ?? 'screenshot');
    const result = await deps.cuaRelay.dispatchCommand(compId, action, body, typeof body.timeoutMs === 'number' ? body.timeoutMs : 15_000);
    sendJson(res, 200, result);
    return true;
  }

  if (sub === '/boxes' && method === 'GET') {
    sendJson(res, 200, { ok: true, mode: deps.boxManager.getMode(), boxes: deps.boxManager.listBoxes() });
    return true;
  }

  if (sub === '/box/config' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      mode: deps.boxManager.getMode(),
      config: deps.boxManager.getPublicConfig(),
      runtime: {
        hostname: os.hostname(),
        platform: process.platform,
        arch: process.arch,
      },
    });
    return true;
  }

  if (sub === '/box/config' && (method === 'PUT' || method === 'POST')) {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const next = deps.boxManager.updateConfig(body as Parameters<typeof deps.boxManager.updateConfig>[0]);
    deps.bus.publish('host-settings', { fields: ['boxMode', 'boxConfig'] });
    deps.bus.publish('forever-box', { mode: next.mode, updatedAtMs: Date.now() });
    deps.db.recordSecurityAudit({
      eventType: 'admin_box_config_updated',
      actorUserId: auth.user.id,
      targetId: next.mode,
      outcome: 'allowed',
      detail: { mode: next.mode, hostFullFs: next.hostFullFs, hostGuiEnabled: next.hostGuiEnabled },
    });
    sendJson(res, 200, {
      ok: true,
      mode: deps.boxManager.getMode(),
      config: deps.boxManager.getPublicConfig(),
    });
    return true;
  }

  if (sub === '/box/doctor' && method === 'POST') {
    const body = (await readJson(req, 16 * 1024).catch(() => ({}))) as Record<string, unknown>;
    const agentId = typeof body.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : 'main';
    const doctor = await deps.boxManager.doctor(agentId);
    sendJson(res, 200, { ok: true, mode: deps.boxManager.getMode(), doctor });
    return true;
  }

  if (sub === '/webhooks' && method === 'GET') {
    const rows = deps.db.db
      .prepare('SELECT id, agent_id, automation_id, name, direction, target_url, events_json, enabled, last_delivery_at_ms, last_status, created_at_ms FROM webhooks ORDER BY created_at_ms DESC')
      .all();
    sendJson(res, 200, { ok: true, webhooks: rows });
    return true;
  }

  if (sub === '/webhooks' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const id = uuid();
    const secret = newToken();
    const name = String(body.name ?? 'Webhook');
    const targetUrl = String(body.targetUrl ?? '');
    const agentId = typeof body.agentId === 'string' && body.agentId ? body.agentId : null;
    const direction =
      body.direction === 'outbound' || body.direction === 'inbound' || body.direction === 'both'
        ? body.direction
        : targetUrl
          ? 'both'
          : 'inbound';
    const eventsJson = Array.isArray(body.events)
      ? JSON.stringify(body.events.map(String))
      : JSON.stringify(['*']);
    deps.db.db
      .prepare('INSERT INTO webhooks (id, agent_id, name, direction, target_url, events_json, secret, enabled, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)')
      .run(id, agentId, name, direction, targetUrl, eventsJson, secret, Date.now());
    sendJson(res, 201, { ok: true, id, secret });
    return true;
  }

  const webhookLogsMatch = /^\/webhooks\/([^/]+)\/logs$/.exec(sub);
  if (webhookLogsMatch && method === 'GET') {
    const webhookId = decodeURIComponent(webhookLogsMatch[1]!);
    const hook = deps.db.db.prepare('SELECT id FROM webhooks WHERE id = ?').get(webhookId);
    if (!hook) throw notFound(`webhook not found: ${webhookId}`);
    const rows = deps.db.db
      .prepare('SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY received_at_ms DESC LIMIT 100')
      .all(webhookId) as Record<string, unknown>[];
    sendJson(res, 200, {
      ok: true,
      logs: rows.map((r) => ({
        id: String(r.id),
        webhookId: String(r.webhook_id),
        automationId: r.automation_id ? String(r.automation_id) : null,
        statusCode: Number(r.status_code),
        ok: Boolean(r.ok),
        sourceIp: r.source_ip ? String(r.source_ip) : null,
        signatureValid: r.signature_valid !== null && r.signature_valid !== undefined ? Boolean(r.signature_valid) : null,
        latencyMs: r.latency_ms !== null && r.latency_ms !== undefined ? Number(r.latency_ms) : null,
        error: r.error ? String(r.error) : null,
        receivedAtMs: Number(r.received_at_ms),
      })),
    });
    return true;
  }

  const webhookTestMatch = /^\/webhooks\/([^/]+)\/test$/.exec(sub);
  if (webhookTestMatch && method === 'POST') {
    const webhookId = decodeURIComponent(webhookTestMatch[1]!);
    const hook = deps.db.db.prepare('SELECT * FROM webhooks WHERE id = ?').get(webhookId) as
      | Record<string, unknown>
      | undefined;
    if (!hook) throw notFound(`webhook not found: ${webhookId}`);
    if (hook.target_url) {
      const delivery = await deliverOutboundWebhook(
        deps.db,
        {
          id: webhookId,
          automation_id: hook.automation_id,
          target_url: String(hook.target_url),
          secret: String(hook.secret),
        },
        'test',
        { test: true },
      );
      sendJson(res, 200, { ok: delivery.ok, delivery });
      return true;
    }
    const start = Date.now();
    deps.db.db
      .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = 200 WHERE id = ?')
      .run(start, webhookId);
    const deliveryId = uuid();
    deps.db.db
      .prepare(
        `INSERT INTO webhook_deliveries (id, webhook_id, automation_id, status_code, ok, signature_valid, latency_ms, error, received_at_ms)
         VALUES (?, ?, ?, 200, 1, 1, 1, NULL, ?)`,
      )
      .run(deliveryId, webhookId, hook.automation_id ? String(hook.automation_id) : null, start);
    sendJson(res, 200, { ok: true, delivery: { id: deliveryId, webhookId, statusCode: 200, ok: true, latencyMs: 1, error: null } });
    return true;
  }

  const webhookItemMatch = /^\/webhooks\/([^/]+)$/.exec(sub);
  if (webhookItemMatch) {
    const webhookId = decodeURIComponent(webhookItemMatch[1]!);
    if (method === 'PATCH' || method === 'PUT') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const cur = deps.db.db.prepare('SELECT * FROM webhooks WHERE id = ?').get(webhookId) as Record<string, unknown> | undefined;
      if (!cur) throw notFound(`webhook not found: ${webhookId}`);
      deps.db.db
        .prepare('UPDATE webhooks SET name = ?, target_url = ?, enabled = ? WHERE id = ?')
        .run(
          typeof body.name === 'string' ? body.name : String(cur.name),
          typeof body.targetUrl === 'string' ? body.targetUrl : String(cur.target_url),
          body.enabled !== undefined ? (body.enabled ? 1 : 0) : Number(cur.enabled),
          webhookId,
        );
      sendJson(res, 200, { ok: true, id: webhookId });
      return true;
    }
    if (method === 'DELETE') {
      const resDel = deps.db.db.prepare('DELETE FROM webhooks WHERE id = ?').run(webhookId);
      if (resDel.changes === 0) throw notFound(`webhook not found: ${webhookId}`);
      sendJson(res, 200, { ok: true, id: webhookId });
      return true;
    }
  }

  if (sub === '/diagnostics' && method === 'GET') {
    const accounts = deps.modelOAuth?.listAccounts() ?? [];
    const oauthHealth = {
      total: accounts.length,
      connected: accounts.filter((a) => a.status === 'connected' || a.status === 'expiring').length,
      expired: accounts.filter((a) => a.status === 'expired').length,
      error: accounts.filter((a) => a.status === 'error').length,
    };
    sendJson(res, 200, {
      ok: true,
      hostVersion: HOST_VERSION,
      nodeVersion: process.version,
      pid: process.pid,
      uptimeSec: Math.round(process.uptime()),
      users: deps.db.countUsers(),
      activeDevices: deps.db.countActiveDevices(),
      demoLlm: deps.router.isDemoForced() || !deps.router.hasRealConfiguredKey(),
      boxMode: deps.boxManager.getMode(),
      oauthHealth,
    });
    return true;
  }

  if (sub === '/tenant-settings' && (method === 'GET' || method === 'PUT')) {
    if (method === 'GET') {
      sendJson(res, 200, deps.db.getHostSettings(auth.user.id));
      return true;
    }
    const patch = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const { settings, fields } = deps.db.setHostSettings(auth.user.id, 'admin', patch);
    deps.bus.publish('host-settings', { fields });
    deps.hotReloadConfig?.('api');
    sendJson(res, 200, settings);
    return true;
  }

  if (sub === '/agents' && method === 'GET') {
    const recs = deps.db.listAgentRecordsForUser(auth.user.id, 'admin');
    sendJson(res, 200, { ok: true, agents: recs.map((r) => deps.db.toAgentSummary(r, true)) });
    return true;
  }

  if (sub === '/vnc/viewer' && method === 'GET') {
    sendJson(res, 200, { ok: true, viewers: deps.boxManager.listVncViewers() });
    return true;
  }

  if (sub === '/security/audit' && method === 'GET') {
    const limitRaw = Number(url.searchParams.get('limit') ?? '100');
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, limitRaw)) : 100;
    sendJson(res, 200, { ok: true, entries: deps.db.listSecurityAuditLogs(limit) });
    return true;
  }

  if (sub === '/invites' && method === 'GET') {
    const invites = deps.db.getJsonScope<Record<string, unknown>[]>('invite_tokens', []);
    sendJson(res, 200, { ok: true, invites });
    return true;
  }

  if (sub === '/invites' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024).catch(() => ({}))) as Record<string, unknown>;
    const invites = deps.db.getJsonScope<Record<string, unknown>[]>('invite_tokens', []);
    const id = `inv-${uuid().slice(0, 10)}`;
    const token = newToken();
    const now = Date.now();
    const ttlHours = typeof body.ttlHours === 'number' && body.ttlHours > 0 ? Math.min(720, body.ttlHours) : 72;
    const item = {
      id,
      token,
      label: typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Account Invite',
      role: body.role === 'admin' ? 'admin' : 'member',
      maxUses: typeof body.maxUses === 'number' && body.maxUses > 0 ? Math.floor(body.maxUses) : 1,
      uses: 0,
      createdByUserId: auth.user.id,
      createdAtMs: now,
      expiresAtMs: now + ttlHours * 3600_000,
      revokedAtMs: null,
    };
    invites.unshift(item);
    deps.db.setJsonScope('invite_tokens', invites);
    deps.db.recordSecurityAudit({
      eventType: 'admin_invite_created',
      actorUserId: auth.user.id,
      targetId: id,
      outcome: 'allowed',
      detail: { role: item.role, maxUses: item.maxUses },
    });
    const publicBase = deps.origin ?? `${url.protocol}//${url.host}`;
    sendJson(res, 201, { ok: true, invite: item, inviteUrl: `${publicBase}/invite/${token}` });
    return true;
  }

  const inviteDelMatch = /^\/invites\/([^/]+)$/.exec(sub);
  if (inviteDelMatch && method === 'DELETE') {
    const targetId = decodeURIComponent(inviteDelMatch[1]!);
    const invites = deps.db.getJsonScope<Record<string, unknown>[]>('invite_tokens', []);
    const next = invites.map((i) => (i.id === targetId ? { ...i, revokedAtMs: Date.now() } : i));
    deps.db.setJsonScope('invite_tokens', next);
    sendJson(res, 200, { ok: true, id: targetId });
    return true;
  }

  if (sub === '/updates/config' && method === 'GET') {
    if (!deps.updates) throw new HttpError(503, 'updates service unavailable');
    sendJson(res, 200, {
      ok: true,
      canEdit: true,
      config: deps.updates.getConfig(),
      status: deps.updates.getStatus(),
    });
    return true;
  }

  if (sub === '/updates/config' && (method === 'PUT' || method === 'POST')) {
    if (!deps.updates) throw new HttpError(503, 'updates service unavailable');
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const config = deps.updates.updateConfig(body ?? {});
    sendJson(res, 200, {
      ok: true,
      canEdit: true,
      config,
      status: deps.updates.getStatus(),
    });
    return true;
  }

  if (sub === '/updates/sync' && method === 'POST') {
    if (!deps.updates) throw new HttpError(503, 'updates service unavailable');
    const body = (await readJson(req, 16 * 1024).catch(() => ({}))) as Record<string, unknown>;
    const result = await deps.updates.syncNow({
      notify: body.notify === true,
      platforms: Array.isArray(body.platforms)
        ? body.platforms.filter((p): p is string => typeof p === 'string' && Boolean(p.trim()))
        : undefined,
    });
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (sub === '/updates/notify' && method === 'POST') {
    if (!deps.updates) throw new HttpError(503, 'updates service unavailable');
    const body = (await readJson(req, 16 * 1024).catch(() => ({}))) as Record<string, unknown>;
    const platform = typeof body.platform === 'string' && body.platform.trim() ? body.platform.trim() : 'all';
    const result = await deps.updates.broadcastUpdateNotification(platform, undefined, { force: body.force !== false });
    sendJson(res, 200, { ok: true, ...result, status: deps.updates.getStatus() });
    return true;
  }

  /* -------------------- Legacy Host One-Click Migration -------------------- */
  if (sub.startsWith('/migrate/legacy/') && method === 'POST') {
    const MAX_ARCHIVE_UPLOAD_BYTES = 512 * 1024 * 1024;
    const parseImportOpts = (b: Record<string, unknown>) => ({
      selectedSections: Array.isArray(b.selectedSections) ? b.selectedSections.map(String) : undefined,
      selectedBotIds: Array.isArray(b.selectedBotIds) ? b.selectedBotIds.map(String) : undefined,
      conflictStrategy: (b.conflictStrategy === 'overwrite' || b.conflictStrategy === 'skip'
        ? b.conflictStrategy
        : 'merge') as LegacyConflictStrategy,
      apiKeyOverrides:
        b.apiKeyOverrides && typeof b.apiKeyOverrides === 'object' && !Array.isArray(b.apiKeyOverrides)
          ? (b.apiKeyOverrides as Record<string, string>)
          : undefined,
      pauseImportedAutomations: b.pauseImportedAutomations !== false,
    });

    if (sub === '/migrate/legacy/remote/preview') {
      if (!adminRateLimiter.check(`legacy-mig-remote:${auth.user.id}`, 10, 60_000).ok) {
        throw new HttpError(429, 'too many migration requests, please retry shortly');
      }
      const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      const baseUrl = String(body.baseUrl ?? '').trim();
      const password = String(body.password ?? '');
      const username = typeof body.username === 'string' ? body.username : undefined;
      if (!baseUrl || !password) throw badRequest('请填写旧版 Host 地址与管理员密码');
      const { bundle, tempDirs } = await pullFromLegacyHost({
        baseUrl,
        username,
        password,
        includeCredentials: body.includeCredentials !== false,
        includeTranscripts: body.includeTranscripts !== false,
        includeAttachments: body.includeAttachments !== false,
        includeUsage: Boolean(body.includeUsage),
      });
      const previewId = globalLegacyMigrationStaging.put(auth.user.id, bundle, tempDirs);
      sendJson(res, 200, { ok: true, preview: buildLegacyMigrationPreview(previewId, bundle) });
      return true;
    }

    if (sub === '/migrate/legacy/remote/execute') {
      if (!adminRateLimiter.check(`legacy-mig-remote:${auth.user.id}`, 10, 60_000).ok) {
        throw new HttpError(429, 'too many migration requests, please retry shortly');
      }
      const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
      const previewId = typeof body.previewId === 'string' ? body.previewId.trim() : '';
      if (previewId) {
        const staged = globalLegacyMigrationStaging.get(previewId, auth.user.id);
        if (!staged) throw badRequest('迁移预览已过期或不存在，请重新连接并预览');
        try {
          const result = importLegacyHostBundle(deps, auth.user.id, staged.bundle, parseImportOpts(body));
          sendJson(res, 200, result);
          return true;
        } finally {
          globalLegacyMigrationStaging.remove(previewId);
        }
      }
      const baseUrl = String(body.baseUrl ?? '').trim();
      const password = String(body.password ?? '');
      const username = typeof body.username === 'string' ? body.username : undefined;
      if (!baseUrl || !password) throw badRequest('请填写旧版 Host 地址与管理员密码');
      const { bundle, tempDirs } = await pullFromLegacyHost({
        baseUrl,
        username,
        password,
        includeCredentials: body.includeCredentials !== false,
        includeTranscripts: body.includeTranscripts !== false,
        includeAttachments: body.includeAttachments !== false,
        includeUsage: Boolean(body.includeUsage),
      });
      try {
        const result = importLegacyHostBundle(deps, auth.user.id, bundle, parseImportOpts(body));
        sendJson(res, 200, result);
        return true;
      } finally {
        for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true });
      }
    }

    if (sub === '/migrate/legacy/archive/preview') {
      if (!adminRateLimiter.check(`legacy-mig-archive:${auth.user.id}`, 10, 60_000).ok) {
        throw new HttpError(429, 'too many migration uploads, please retry shortly');
      }
      const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
      if (contentType.startsWith('application/json')) {
        const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
        const localPath = String(body.localPath ?? '').trim();
        if (!localPath) throw badRequest('请提供有效的备份文件路径或数据目录路径');
        const resolved = path.resolve(localPath);
        if (!fs.existsSync(resolved)) throw badRequest(`路径不存在: ${resolved}`);
        const st = fs.statSync(resolved);
        const tempDirs: string[] = [];
        const bundle = st.isDirectory()
          ? await parseLegacyDataDirectory(resolved, {
              includeTranscripts: body.includeTranscripts !== false,
              includeAttachments: body.includeAttachments !== false,
              includeUsage: Boolean(body.includeUsage),
              tempDirsToCleanup: tempDirs,
            })
          : await (async () => {
              const r = await parseLegacyArchiveFile(resolved, path.basename(resolved), {
                includeTranscripts: body.includeTranscripts !== false,
                includeAttachments: body.includeAttachments !== false,
                includeUsage: Boolean(body.includeUsage),
              });
              tempDirs.push(...r.tempDirs);
              return r.bundle;
            })();
        const previewId = globalLegacyMigrationStaging.put(auth.user.id, bundle, tempDirs);
        sendJson(res, 200, { ok: true, preview: buildLegacyMigrationPreview(previewId, bundle) });
        return true;
      }

      const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-mig-upload-'));
      let uploadedFilename = url.searchParams.get('filename') || 'legacy-backup.tgz';
      const uploadFile = path.join(uploadDir, 'upload.bin');
      try {
        const chunks: Buffer[] = [];
        let total = 0;
        const outStream = contentType.startsWith('multipart/form-data') ? null : fs.createWriteStream(uploadFile);
        for await (const chunk of req) {
          const buf = chunk as Buffer;
          total += buf.length;
          if (total > MAX_ARCHIVE_UPLOAD_BYTES) {
            outStream?.destroy();
            throw new HttpError(413, '上传文件超过 512 MiB 限制，请使用服务端本地路径导入');
          }
          if (outStream) {
            if (!outStream.write(buf)) {
              await new Promise<void>((resolve) => outStream.once('drain', resolve));
            }
          } else {
            chunks.push(buf);
          }
        }
        if (outStream) {
          await new Promise<void>((resolve, reject) => {
            outStream.end(() => resolve());
            outStream.on('error', reject);
          });
        } else {
          const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(req.headers['content-type'] ?? ''));
          if (!boundaryMatch) throw badRequest('缺少 multipart boundary');
          const marker = Buffer.from(`--${boundaryMatch[1] ?? boundaryMatch[2]!.trim()}`);
          const full = Buffer.concat(chunks);
          let found = false;
          for (let at = full.indexOf(marker); at >= 0; ) {
            const next = full.indexOf(marker, at + marker.length);
            if (next < 0) break;
            const part = full.subarray(at + marker.length, next);
            const split = part.indexOf('\r\n\r\n');
            if (split > 0) {
              const hdr = part.subarray(0, split).toString('utf8');
              const fnMatch = /filename="([^"]+)"/i.exec(hdr);
              if (fnMatch) uploadedFilename = path.basename(fnMatch[1]!);
              if (/content-disposition:[^\r\n]*\b(?:filename=|name="(?:file|bundle|data)")/i.test(hdr)) {
                fs.writeFileSync(uploadFile, part.subarray(split + 4, part.length - 2));
                found = true;
                break;
              }
            }
            at = next;
          }
          if (!found) throw badRequest('表单中未找到备份文件');
        }

        const { bundle, tempDirs } = await parseLegacyArchiveFile(uploadFile, uploadedFilename, {
          includeTranscripts: url.searchParams.get('includeTranscripts') !== '0',
          includeAttachments: url.searchParams.get('includeAttachments') !== '0',
          includeUsage: url.searchParams.get('includeUsage') === '1',
        });
        const previewId = globalLegacyMigrationStaging.put(auth.user.id, bundle, [uploadDir, ...tempDirs]);
        sendJson(res, 200, { ok: true, preview: buildLegacyMigrationPreview(previewId, bundle) });
        return true;
      } catch (err) {
        fs.rmSync(uploadDir, { recursive: true, force: true });
        throw err;
      }
    }

    if (sub === '/migrate/legacy/archive/execute') {
      const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
      const previewId = typeof body.previewId === 'string' ? body.previewId.trim() : '';
      if (!previewId) throw badRequest('缺少 previewId，请先上传或解析备份文件');
      const staged = globalLegacyMigrationStaging.get(previewId, auth.user.id);
      if (!staged) throw badRequest('迁移预览已过期或不存在，请重新上传或解析');
      try {
        const result = importLegacyHostBundle(deps, auth.user.id, staged.bundle, parseImportOpts(body));
        sendJson(res, 200, result);
        return true;
      } finally {
        globalLegacyMigrationStaging.remove(previewId);
      }
    }
  }

  void badRequest;
  throw notFound(`unknown admin route: ${sub}`);
}
