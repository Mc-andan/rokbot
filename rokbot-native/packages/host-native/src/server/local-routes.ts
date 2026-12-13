import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isEntryDeletable, type TolerantTranscriptEntry } from '@rokbot/protocol';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import type { AuthContext, AuthService } from '../auth/service.js';
import type { BoxManager } from '../box/client.js';
import type { ConnectorsManager } from '../connectors/manager.js';
import { handleConnectorRoutes } from '../connectors/routes.js';
import type { EventBus } from '../events/bus.js';
import type { CuaRelay } from '../kernel/cua-relay.js';
import type { AgentKernel } from '../kernel/kernel.js';
import type { ModelRouter } from '../kernel/router.js';
import { isValidCron, type AutomationScheduler } from '../kernel/scheduler.js';
import { normalizeAvatarStyle, type AgentRecord, type HostDatabase } from '../storage/db.js';
import { buildUsageOverview, buildUsageReport } from '../storage/usage.js';
import { badRequest, forbidden, HttpError, notFound, readBody, readJson, sendJson } from '../util/http.js';
import { newToken, uuid } from '../util/ids.js';
import { generateArtisticAvatarPng, makeDemoPng } from '../util/png.js';
import type { AttachmentService } from './attachments.js';
import { HOST_VERSION, type RpcRouter } from './rpc.js';
import type { VoiceGateway } from './voice.js';

export interface LocalDeps {
  db: HostDatabase;
  auth: AuthService;
  bus: EventBus;
  router: ModelRouter;
  kernel: AgentKernel;
  boxManager: BoxManager;
  connectors: ConnectorsManager;
  cuaRelay: CuaRelay;
  scheduler: AutomationScheduler;
  attachments: AttachmentService;
  voice: VoiceGateway;
  rpc: RpcRouter;
}

function normalizeDeletableText(entry: TolerantTranscriptEntry): {
  role: 'user' | 'assistant';
  text: string;
} {
  let role: 'user' | 'assistant' = 'assistant';
  let text = '';
  if (entry.kind === 'message') {
    role = (entry as { role?: string }).role === 'user' ? 'user' : 'assistant';
    text = String((entry as { content?: string }).content ?? '');
  } else if (entry.kind === 'send-message') {
    const msg = (entry as { message?: Record<string, unknown> }).message ?? {};
    const t = String(msg.type ?? 'text');
    if (t === 'image') text = `[图片] ${String(msg.content ?? msg.caption ?? '')}`.trim();
    else text = String(msg.content ?? msg.text ?? msg.title ?? '');
  } else if (entry.kind === 'agent-message') {
    text = String((entry as { content?: string }).content ?? '');
  } else if (entry.kind === 'user-attachment') {
    role = 'user';
    const fn = String((entry as { file_name?: string }).file_name ?? 'file');
    const mime = String((entry as { mimeType?: string }).mimeType ?? '');
    const tag = mime.startsWith('image/')
      ? '[图片]'
      : mime.startsWith('video/')
        ? '[视频]'
        : mime.startsWith('audio/')
          ? '[语音]'
          : '[附件]';
    text = `${tag} ${fn}`;
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  return { role, text: (normalized || '[消息]').slice(0, 500) };
}

function validateTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export async function handleLocalRoute(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  auth: AuthContext,
  deps: LocalDeps,
  origin: string,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const pathname = url.pathname;

  /* ---------------------------- 1. Status ---------------------------- */
  if (pathname === '/local/status' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      initialized: deps.auth.isInitialized(),
      needsModel: deps.router.needsModel(),
      canConfigureModel: auth.hasAdminStepUp,
      hostVersion: HOST_VERSION,
      defaultMachineId: 'local',
    });
    return true;
  }

  /* ---------------------------- 2-6. Model ---------------------------- */
  if (pathname === '/local/model' && method === 'GET') {
    if (!auth.hasAdminStepUp) throw forbidden('admin authorization required');
    sendJson(res, 200, deps.router.getPublicResponse(true));
    return true;
  }

  if (pathname === '/local/model' && method === 'PUT') {
    if (!auth.hasAdminStepUp) throw forbidden('admin authorization required');
    const body = (await readJson(req, 512 * 1024)) as Record<string, unknown>;
    const migrate = Boolean(body?.migrateLegacyRouting);
    const updated = deps.router.updateConfig(body, migrate);
    sendJson(res, 200, updated);
    return true;
  }

  if (pathname === '/local/model/catalog' && method === 'POST') {
    await readJson(req, 64 * 1024);
    sendJson(res, 200, deps.router.listCatalog());
    return true;
  }

  if (pathname === '/local/model/sync' && method === 'POST') {
    if (!auth.hasAdminStepUp) throw forbidden('admin authorization required');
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

  if (pathname === '/local/model/test' && method === 'POST') {
    if (!auth.hasAdminStepUp) throw forbidden('admin authorization required');
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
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

  if (pathname === '/local/model/reload/force' && method === 'POST') {
    deps.auth.assertAdmin(auth);
    await readJson(req, 32 * 1024);
    const row = deps.db.getModelConfigRow();
    const reload = deps.db.saveModelConfig(row.config, 'ok', null);
    sendJson(res, 202, { ok: true, reload });
    return true;
  }

  /* ---------------------------- 7-9. Context ---------------------------- */
  if (pathname === '/local/context/overview' && method === 'GET') {
    sendJson(res, 200, deps.rpc.internalLocalApplicationRpc('rokbot.context.overview', {}, auth));
    return true;
  }

  const ctxMatch = /^\/local\/context\/([^/]+)(\/compact)?$/.exec(pathname);
  if (ctxMatch) {
    const agentId = decodeURIComponent(ctxMatch[1]!);
    if (ctxMatch[2] === '/compact' && method === 'POST') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      sendJson(
        res,
        200,
        deps.rpc.internalLocalApplicationRpc('rokbot.context.compact', { agentId, force: body.force !== false }, auth),
      );
      return true;
    }
    if (!ctxMatch[2] && method === 'GET') {
      const includeItems = url.searchParams.get('includeItems') === '1';
      const category = url.searchParams.get('category') ?? 'all';
      sendJson(
        res,
        200,
        deps.rpc.internalLocalApplicationRpc('rokbot.context.inspect', { agentId, includeItems, category }, auth),
      );
      return true;
    }
  }

  /* ------------------------- 10-21. Suggestions ------------------------- */
  if (pathname === '/local/suggestions' && method === 'POST') {
    const body = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    if (agentId) deps.auth.assertAgentAccess(auth, agentId);
    const requestId = typeof body.requestId === 'string' ? body.requestId : uuid();
    if (body.prefetch === true) {
      sendJson(res, 202, { accepted: true, agentId, requestId });
      return true;
    }
    const cfg = deps.db.getJsonScope<Record<string, unknown>>('suggestions', {
      enabled: true,
      aiEnabled: true,
      completionEnabled: true,
      learningEnabled: true,
      localCompletionEnabled: true,
      quickPhrases: [],
    });
    const phrases = Array.isArray(cfg.quickPhrases)
      ? (cfg.quickPhrases as { id: string; text: string }[])
      : [];
    const aiSuggestions = cfg.aiEnabled
      ? ['Summarize our progress', 'Show a status table', 'Run a quick check']
      : [];
    const items = [
      ...phrases.map((p) => ({ type: 'phrase' as const, id: p.id, text: p.text })),
      ...aiSuggestions.map((t) => ({ type: 'ai' as const, text: t })),
    ];
    sendJson(res, 200, {
      enabled: Boolean(cfg.enabled),
      aiEnabled: Boolean(cfg.aiEnabled),
      quickPhrases: phrases,
      aiSuggestions,
      frequentSuggestions: [],
      completionCandidates: [],
      learningEnabled: Boolean(cfg.learningEnabled),
      localCompletionEnabled: Boolean(cfg.localCompletionEnabled),
      suggestions: items.map((i) => i.text),
      items,
      source: cfg.enabled ? (cfg.aiEnabled ? 'model' : 'phrases-only') : 'disabled',
      cached: false,
      lang: typeof body.locale === 'string' ? body.locale : 'en',
      agentId,
      requestId,
      historyId: uuid(),
    });
    return true;
  }

  if (pathname === '/local/suggestions/complete' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const text = String(body.text ?? '');
    const tooShort = text.trim().length < 2;
    sendJson(res, 200, {
      enabled: true,
      text,
      completion: tooShort ? '' : ' and summarize the key takeaways.',
      source: tooShort ? 'too-short' : 'model',
      cached: false,
      lang: typeof body.locale === 'string' ? body.locale : 'en',
    });
    return true;
  }

  if (pathname === '/local/suggestions/settings' && (method === 'GET' || method === 'PUT')) {
    const cur = deps.db.getJsonScope<Record<string, unknown>>('suggestions', {
      enabled: true,
      aiEnabled: true,
      completionEnabled: true,
      learningEnabled: true,
      localCompletionEnabled: true,
      quickPhrases: [],
      updatedAt: new Date().toISOString(),
    });
    if (method === 'GET') {
      sendJson(res, 200, cur);
      return true;
    }
    const patch = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
    deps.db.setJsonScope('suggestions', next);
    sendJson(res, 200, next);
    return true;
  }

  if (pathname === '/local/suggestions/phrases' && method === 'GET') {
    const cur = deps.db.getJsonScope<Record<string, unknown>>('suggestions', { quickPhrases: [], updatedAt: new Date().toISOString() });
    sendJson(res, 200, { ok: true, quickPhrases: cur.quickPhrases ?? [], updatedAt: cur.updatedAt });
    return true;
  }

  if (pathname === '/local/suggestions/phrases' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const text = String(body.text ?? '').trim();
    if (!text) throw badRequest('phrase text required');
    const cur = deps.db.getJsonScope<Record<string, unknown>>('suggestions', { quickPhrases: [] });
    const phrases = Array.isArray(cur.quickPhrases) ? [...(cur.quickPhrases as { id: string; text: string }[])] : [];
    const phrase = { id: `qp-${uuid().slice(0, 8)}`, text };
    phrases.push(phrase);
    const next = { ...cur, quickPhrases: phrases, updatedAt: new Date().toISOString() };
    deps.db.setJsonScope('suggestions', next);
    sendJson(res, 200, { ok: true, phrase, quickPhrases: phrases });
    return true;
  }

  if (pathname === '/local/suggestions/phrases/reorder' && (method === 'PUT' || method === 'POST')) {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    const cur = deps.db.getJsonScope<Record<string, unknown>>('suggestions', { quickPhrases: [] });
    const phrases = Array.isArray(cur.quickPhrases) ? (cur.quickPhrases as { id: string; text: string }[]) : [];
    const byId = new Map(phrases.map((p) => [p.id, p]));
    const reordered = ids.map((id) => byId.get(id)).filter((p): p is { id: string; text: string } => Boolean(p));
    for (const p of phrases) {
      if (!ids.includes(p.id)) reordered.push(p);
    }
    const updatedAt = new Date().toISOString();
    deps.db.setJsonScope('suggestions', { ...cur, quickPhrases: reordered, updatedAt });
    sendJson(res, 200, { ok: true, quickPhrases: reordered, updatedAt });
    return true;
  }

  const phraseMatch = /^\/local\/suggestions\/phrases\/([^/]+)$/.exec(pathname);
  if (phraseMatch) {
    const id = decodeURIComponent(phraseMatch[1]!);
    const cur = deps.db.getJsonScope<Record<string, unknown>>('suggestions', { quickPhrases: [] });
    const phrases = Array.isArray(cur.quickPhrases) ? [...(cur.quickPhrases as { id: string; text: string }[])] : [];
    if (method === 'DELETE') {
      const filtered = phrases.filter((p) => p.id !== id);
      deps.db.setJsonScope('suggestions', { ...cur, quickPhrases: filtered, updatedAt: new Date().toISOString() });
      sendJson(res, 200, { ok: true, quickPhrases: filtered });
      return true;
    }
    if (method === 'PUT' || method === 'PATCH') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const text = String(body.text ?? '').trim();
      const updated = phrases.map((p) => (p.id === id ? { ...p, text: text || p.text } : p));
      deps.db.setJsonScope('suggestions', { ...cur, quickPhrases: updated, updatedAt: new Date().toISOString() });
      sendJson(res, 200, { ok: true, quickPhrases: updated });
      return true;
    }
  }

  if (pathname === '/local/suggestions/feedback' && method === 'POST') {
    await readJson(req, 32 * 1024);
    sendJson(res, 200, { recorded: true });
    return true;
  }

  if (pathname === '/local/suggestions/habits' && method === 'GET') {
    const items = deps.db.getJsonScope<unknown[]>(`habits:${auth.user.id}`, []);
    sendJson(res, 200, { items });
    return true;
  }

  if ((pathname === '/local/suggestions/habits' && method === 'DELETE') || (pathname === '/local/suggestions/habits/clear' && method === 'POST')) {
    deps.db.setJsonScope(`habits:${auth.user.id}`, []);
    sendJson(res, 200, { cleared: true });
    return true;
  }

  /* ---------------------- 22-24. Messages & Delete ---------------------- */
  if (pathname === '/local/messages' && method === 'GET') {
    const agentId = url.searchParams.get('agentId') ?? '';
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') ?? '200') || 200));
    deps.auth.assertAgentAccess(auth, agentId);
    const all = deps.db.getTranscriptTail(agentId, undefined, 500).entries;
    const deletable = all
      .filter((e) => isEntryDeletable(e))
      .reverse()
      .slice(0, limit)
      .map((e) => {
        const norm = normalizeDeletableText(e);
        return {
          id: e.id,
          kind: e.kind,
          role: norm.role,
          text: norm.text,
          timestampMs: e.timestampMs,
          ...(e.senderName ? { senderName: e.senderName } : {}),
        };
      });
    sendJson(res, 200, { ok: true, agentId, messages: deletable });
    return true;
  }

  if (pathname === '/local/messages/list' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    const limit = Math.max(1, Math.min(500, Number(body.limit ?? 200) || 200));
    deps.auth.assertAgentAccess(auth, agentId);
    const all = deps.db.getTranscriptTail(agentId, undefined, 500).entries;
    const deletable = all
      .filter((e) => isEntryDeletable(e))
      .reverse()
      .slice(0, limit)
      .map((e) => {
        const norm = normalizeDeletableText(e);
        return {
          id: e.id,
          kind: e.kind,
          role: norm.role,
          text: norm.text,
          timestampMs: e.timestampMs,
          ...(e.senderName ? { senderName: e.senderName } : {}),
        };
      });
    sendJson(res, 200, { ok: true, agentId, messages: deletable });
    return true;
  }

  if (pathname === '/local/messages/delete' && method === 'POST') {
    const body = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    const rec = deps.auth.assertAgentAccess(auth, agentId);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    if (ids.length < 1 || ids.length > 500) {
      throw badRequest('ids must contain 1..500 entries');
    }
    const allowedIds: string[] = [];
    for (const id of ids) {
      const entry = deps.db.getTranscriptEntry(agentId, id);
      if (entry && isEntryDeletable(entry)) allowedIds.push(id);
    }
    const deletedIds = deps.db.deleteTranscriptEntries(agentId, allowedIds);
    const remaining = deps.db.getTranscriptTail(agentId, undefined, 500).entries;
    const remainingCount = deps.db.countTranscriptEntries(agentId);

    deps.bus.publish(
      'transcript',
      { type: 'snapshot', activeAgentId: agentId, entries: remaining },
      { ownerUserId: rec.ownerUserId, agentId },
    );
    deps.bus.publishAgentsSnapshot(auth.user.role === 'admin' ? undefined : auth.user.id);
    sendJson(res, 200, { ok: true, agentId, deletedIds, remainingCount });
    return true;
  }

  /* ------------------------- 25-28. Library Files ------------------------- */
  if (pathname === '/local/files' && method === 'GET') {
    const agentId = url.searchParams.get('agentId') ?? '';
    deps.auth.assertAgentAccess(auth, agentId);
    sendJson(res, 200, deps.attachments.listLibraryFiles(agentId));
    return true;
  }

  if (pathname === '/local/files' && method === 'POST') {
    const body = (await readJson(req, 28 * 1024 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    deps.auth.assertAgentAccess(auth, agentId);
    const fileName = String(body.fileName ?? '');
    const base64 = String(body.base64 ?? '');
    const contentType = typeof body.contentType === 'string' ? body.contentType : undefined;
    sendJson(res, 200, deps.attachments.saveLibraryFile(agentId, fileName, base64, contentType));
    return true;
  }

  if (pathname === '/local/files' && method === 'DELETE') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    deps.auth.assertAgentAccess(auth, agentId);
    const name = String(body.name ?? '');
    deps.attachments.deleteLibraryFile(agentId, name);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/local/files/content' && method === 'GET') {
    const agentId = url.searchParams.get('agentId') ?? '';
    const name = url.searchParams.get('name') ?? '';
    deps.auth.assertAgentAccess(auth, agentId);
    const file = deps.attachments.readLibraryFile(agentId, name);
    res.writeHead(200, {
      'Content-Type': file.contentType,
      'Content-Length': file.bytes.length,
      'Content-Disposition': `attachment; filename="${file.name.replace(/"/g, '_')}"`,
      'Content-Security-Policy': 'sandbox',
      'Cache-Control': 'no-store',
    });
    res.end(file.bytes);
    return true;
  }

  /* ------------------------- 29-33. Canvases ------------------------- */
  if (pathname === '/local/canvases' && method === 'GET') {
    const agentId = url.searchParams.get('agentId') ?? '';
    if (agentId) deps.auth.assertAgentAccess(auth, agentId);
    const rows = agentId
      ? (deps.db.db.prepare('SELECT * FROM canvases WHERE agent_id = ? ORDER BY updated_at_ms DESC').all(agentId) as Record<string, unknown>[])
      : (deps.db.db.prepare('SELECT * FROM canvases WHERE user_id = ? ORDER BY updated_at_ms DESC').all(auth.user.id) as Record<string, unknown>[]);
    sendJson(res, 200, {
      canvases: rows.map((r) => ({
        id: String(r.id),
        agentId: String(r.agent_id),
        title: String(r.title),
        html: String(r.html),
        visibility: String(r.visibility),
        publicToken: r.public_token ? String(r.public_token) : null,
        createdAtMs: Number(r.created_at_ms),
        updatedAtMs: Number(r.updated_at_ms),
      })),
    });
    return true;
  }

  const canvasMatch = /^\/local\/canvases\/([^/]+)(\/visibility|\/link)?$/.exec(pathname);
  if (canvasMatch) {
    const canvasId = decodeURIComponent(canvasMatch[1]!);
    const sub = canvasMatch[2];
    const row = deps.db.db.prepare('SELECT * FROM canvases WHERE id = ?').get(canvasId) as Record<string, unknown> | undefined;
    if (!row) throw notFound('canvas not found');
    deps.auth.assertAgentAccess(auth, String(row.agent_id));
    const mapCanvas = (r: Record<string, unknown>) => ({
      id: String(r.id),
      agentId: String(r.agent_id),
      title: String(r.title),
      html: String(r.html),
      visibility: String(r.visibility),
      publicToken: r.public_token ? String(r.public_token) : null,
      createdAtMs: Number(r.created_at_ms),
      updatedAtMs: Number(r.updated_at_ms),
    });

    if (!sub && method === 'GET') {
      sendJson(res, 200, { canvas: mapCanvas(row) });
      return true;
    }
    if (!sub && method === 'DELETE') {
      deps.db.db.prepare('DELETE FROM canvases WHERE id = ?').run(canvasId);
      sendJson(res, 200, { ok: true, canvasId });
      return true;
    }
    if (sub === '/visibility' && method === 'POST') {
      const body = (await readJson(req, 16 * 1024)) as Record<string, unknown>;
      const vis = String(body.visibility ?? 'private');
      if (vis !== 'private' && vis !== 'public') throw badRequest('invalid visibility');
      const settings = deps.db.getHostSettings(auth.user.id) as Record<string, unknown>;
      if (vis === 'public' && settings.publicCanvasSharingEnabled === false) {
        throw forbidden('public canvas sharing disabled');
      }
      const token = vis === 'public' ? (row.public_token ? String(row.public_token) : newToken()) : null;
      deps.db.db
        .prepare('UPDATE canvases SET visibility = ?, public_token = ?, updated_at_ms = ? WHERE id = ?')
        .run(vis, token, Date.now(), canvasId);
      const updated = deps.db.db.prepare('SELECT * FROM canvases WHERE id = ?').get(canvasId) as Record<string, unknown>;
      sendJson(res, 200, { canvas: mapCanvas(updated) });
      return true;
    }
    if (sub === '/link' && method === 'POST') {
      const token = newToken();
      deps.db.db
        .prepare("UPDATE canvases SET visibility = 'public', public_token = ?, updated_at_ms = ? WHERE id = ?")
        .run(token, Date.now(), canvasId);
      const updated = deps.db.db.prepare('SELECT * FROM canvases WHERE id = ?').get(canvasId) as Record<string, unknown>;
      sendJson(res, 200, { canvas: mapCanvas(updated) });
      return true;
    }
  }

  /* ------------------------- 34-43. Plugins ------------------------- */
  if (pathname === '/local/plugins' && method === 'GET') {
    const rows = deps.db.db.prepare('SELECT * FROM plugins ORDER BY name ASC').all() as Record<string, unknown>[];
    const plugins = rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      icon: String(r.icon),
      category: String(r.category),
      version: String(r.version),
      experimental: Boolean(r.experimental),
      thirdParty: Boolean(r.third_party),
      removable: Boolean(r.removable),
      enabled: Boolean(r.enabled),
      available: Boolean(r.available),
      running: Boolean(r.running),
      hasUi: Boolean(r.has_ui),
      capabilities: (() => {
        try {
          return JSON.parse(String(r.capabilities_json ?? '[]')) as string[];
        } catch {
          return [];
        }
      })(),
      ...(r.ui_json ? { ui: JSON.parse(String(r.ui_json)) } : {}),
    }));
    const machines = [
      { machineId: 'local', hostname: 'host-native', platform: process.platform, connected: true, plugins },
      ...deps.cuaRelay.listComputers().map((comp) => ({
        machineId: comp.id,
        hostname: comp.hostname ?? comp.label,
        label: comp.label,
        platform: comp.platform,
        connected: comp.connected,
        plugins: plugins.map((p) => (p.id === 'cua-driver' ? { ...p, enabled: comp.cuaEnabled, running: comp.cuaReady } : p)),
      })),
    ];
    sendJson(res, 200, { ok: true, machines });
    return true;
  }

  if (pathname === '/local/plugins/events' && method === 'GET') {
    deps.bus.subscribeSimpleStream('plugins', res, auth.user.id);
    return true;
  }

  if (pathname === '/local/plugins/marketplace' && method === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const cat = (url.searchParams.get('category') ?? 'all').trim().toLowerCase();
    const installedIds = new Set(
      (deps.db.db.prepare('SELECT id FROM plugins').all() as { id: string }[]).map((r) => r.id),
    );
    const catalogPlugins = [
      {
        id: 'cua-driver',
        name: { zh: 'CUA 图形驱动', en: 'CUA GUI Driver' },
        description: {
          zh: '官方桌面屏幕截图、无障碍控件树与键鼠操作驱动（默认开启）',
          en: 'Built-in cleanroom Desktop CUA screen capture, UI tree & input driver (enabled by default)',
        },
        version: '1.0.0',
        author: 'RokBot Official',
        icon: 'monitor',
        category: 'automation',
        builtin: true,
        installed: true,
        experimental: false,
      },
      ...deps.connectors.listCatalog().slice(0, 6).map((c) => ({
        id: c.id,
        name: { zh: c.name, en: c.name },
        description: { zh: c.description, en: c.description },
        version: '1.0.0',
        author: c.official ? 'RokBot Official' : 'Community',
        icon: c.iconName ?? 'puzzle',
        category: c.category === 'dev' ? 'development' : c.category === 'local' ? 'utilities' : 'productivity',
        builtin: false,
        installed: installedIds.has(c.id) || Boolean(deps.connectors.getConnector(c.id)),
        experimental: false,
      })),
    ].filter((item) => {
      if (cat && cat !== 'all' && item.category !== cat) return false;
      if (q) {
        const hay = `${item.id} ${item.name.en} ${item.name.zh} ${item.description.en}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const registries = deps.db.getJsonScope<unknown[]>('plugin_registries', []);
    sendJson(res, 200, {
      ok: true,
      items: catalogPlugins,
      registries,
      categories: ['all', 'development', 'automation', 'productivity', 'utilities'],
    });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/install' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId required');
    deps.db.db
      .prepare(
        `INSERT INTO plugins (id, machine_id, name, description, enabled, created_at_ms)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET enabled = 1`,
      )
      .run(pluginId, String(body.machineId ?? 'local'), pluginId, 'Installed plugin', Date.now());
    deps.bus.publishPluginEvent({ ok: true, installed: pluginId });
    sendJson(res, 200, { ok: true, id: pluginId });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/uninstall' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '');
    deps.db.db.prepare('DELETE FROM plugins WHERE id = ?').run(pluginId);
    deps.bus.publishPluginEvent({ ok: true, uninstalled: pluginId });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/toggle' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '');
    const enabled = body.enabled ? 1 : 0;
    deps.db.db.prepare('UPDATE plugins SET enabled = ? WHERE id = ?').run(enabled, pluginId);
    deps.bus.publishPluginEvent({ ok: true, toggled: pluginId, enabled: Boolean(enabled) });
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/registries' && (method === 'GET' || method === 'POST')) {
    const regs = deps.db.getJsonScope<unknown[]>('plugin_registries', []);
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, registries: regs });
      return true;
    }
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const next = [...regs, { url: String(body.url ?? ''), name: String(body.name ?? 'Custom') }];
    deps.db.setJsonScope('plugin_registries', next);
    sendJson(res, 200, { ok: true, registries: next });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/registries/remove' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const regs = deps.db.getJsonScope<{ url: string }[]>('plugin_registries', []);
    const next = regs.filter((r) => r.url !== body.url);
    deps.db.setJsonScope('plugin_registries', next);
    sendJson(res, 200, { ok: true, registries: next });
    return true;
  }

  if (pathname === '/local/plugins/ui-ticket' && method === 'POST') {
    const body = (await readJson(req, 16 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '');
    const ticket = newToken();
    sendJson(res, 200, {
      ok: true,
      ticket,
      url: `/plugin-ui/${encodeURIComponent(pluginId)}/?ticket=${ticket}`,
      expiresAt: Date.now() + 5 * 60_000,
    });
    return true;
  }

  const pluginCmdMatch = /^\/local\/plugins\/([^/]+)\/([^/]+)\/command$/.exec(pathname);
  if (pluginCmdMatch && method === 'POST') {
    const machineId = decodeURIComponent(pluginCmdMatch[1]!);
    const pluginId = decodeURIComponent(pluginCmdMatch[2]!);
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const command = String(body.command ?? '');
    if (command.length < 1 || command.length > 160) throw badRequest('command must be 1..160 chars');
    if (pluginId === 'cua-driver') {
      const cmdArgs = body.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : {};
      const action = command.startsWith('cua_') ? command.slice(4) : command;
      const result = await deps.cuaRelay.dispatchCommand(
        machineId,
        action,
        cmdArgs,
        typeof body.timeoutMs === 'number' ? body.timeoutMs : 15_000,
      );
      sendJson(res, 200, {
        ok: result.ok,
        data: { machineId, pluginId, command, result },
      });
      return true;
    }
    sendJson(res, 200, { ok: true, data: { machineId, pluginId, command, result: null } });
    return true;
  }

  /* ------------------------- 44-47. Profile & Password ------------------------- */
  if (pathname === '/local/profile' && method === 'GET') {
    sendJson(res, 200, {
      displayName: auth.user.displayName,
      avatarDataUrl: auth.user.avatarDataUrl,
      updatedAtMs: auth.user.updatedAtMs,
    });
    return true;
  }

  if (pathname === '/local/profile' && method === 'PUT') {
    const body = (await readJson(req, 4 * 1024 * 1024)) as Record<string, unknown>;
    if (!('avatarDataUrl' in body)) {
      throw badRequest('avatarDataUrl is required (may be null)');
    }
    const avatarDataUrl =
      body.avatarDataUrl === null
        ? null
        : typeof body.avatarDataUrl === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(body.avatarDataUrl)
          ? body.avatarDataUrl
          : undefined;
    if (avatarDataUrl === undefined) throw badRequest('avatarDataUrl must be data-url(png|jpeg|webp) or null');
    const updated = deps.db.updateUserProfile(auth.user.id, {
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
      avatarDataUrl,
    })!;
    sendJson(res, 200, {
      displayName: updated.displayName,
      avatarDataUrl: updated.avatarDataUrl,
      updatedAtMs: updated.updatedAtMs,
    });
    return true;
  }

  if (pathname === '/local/profile/avatar' && method === 'GET') {
    if (auth.user.avatarDataUrl) {
      const m = /^data:([^;]+);base64,(.+)$/.exec(auth.user.avatarDataUrl);
      if (m) {
        const buf = Buffer.from(m[2]!, 'base64');
        res.writeHead(200, { 'Content-Type': m[1]!, 'Content-Length': buf.length });
        res.end(buf);
        return true;
      }
    }
    const png = makeDemoPng(64, 64);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length });
    res.end(png);
    return true;
  }

  if (pathname === '/local/account/password' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
      throw new HttpError(401, 'currentPassword is incorrect');
    }
    if (newPassword.length < 4 || newPassword.length > 128) {
      throw badRequest('newPassword must be 4..128 characters');
    }
    deps.db.updateUserPassword(auth.user.id, hashPassword(newPassword));
    sendJson(res, 200, { ok: true });
    return true;
  }

  /* ------------------------- 48-49. Usage ------------------------- */
  if (pathname === '/local/usage' && method === 'GET') {
    const tz = url.searchParams.get('timeZone') || 'UTC';
    if (!validateTimeZone(tz)) throw badRequest('invalid timeZone');
    const period = url.searchParams.get('period') || '7d';
    sendJson(res, 200, buildUsageOverview(deps.db, auth.user.id, auth.user.role, tz, period));
    return true;
  }

  if (pathname === '/local/usage/report' && method === 'GET') {
    const tz = url.searchParams.get('timeZone') || 'UTC';
    if (!validateTimeZone(tz)) throw badRequest('invalid timeZone');
    const range = url.searchParams.get('range') || '7d';
    const from = url.searchParams.get('from') ?? undefined;
    const to = url.searchParams.get('to') ?? undefined;
    const scope = url.searchParams.get('scope') ?? undefined;
    const filters: Record<string, string> = {};
    for (const k of ['model', 'provider', 'profile', 'kind', 'agent', 'user', 'status']) {
      const v = url.searchParams.get(k);
      if (v) filters[k] = v;
    }
    const offset = Number(url.searchParams.get('offset') ?? '0') || 0;
    const limit = Math.min(500, Number(url.searchParams.get('limit') ?? '100') || 100);

    const report = buildUsageReport(deps.db, auth.user.id, auth.user.role, {
      timeZone: tz,
      range,
      from,
      to,
      scope,
      filters,
      offset,
      limit,
    });

    if (url.searchParams.get('export') === 'csv') {
      const lines = ['id,agentId,providerId,profileId,model,input,output,reasoning,createdAtMs'];
      for (const r of report.items) {
        lines.push(`${r.id},${r.agentId},${r.providerId},${r.profileId},${r.model},${r.input},${r.output},${r.reasoning},${r.createdAtMs}`);
      }
      const csv = lines.join('\n');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="usage-report.csv"' });
      res.end(csv);
      return true;
    }

    sendJson(res, 200, report);
    return true;
  }

  /* ------------------------- 50. Computers & Desktop CUA Relay ------------------------- */
  if (pathname === '/local/computers/register' && method === 'POST') {
    const body = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const computer = deps.cuaRelay.registerComputer(
      body as Parameters<CuaRelay['registerComputer']>[0],
      auth.user.id,
    );
    sendJson(res, 201, { ok: true, computer });
    return true;
  }

  const cuaPendingMatch = /^\/local\/computers\/([^/]+)\/cua\/pending$/.exec(pathname);
  if (cuaPendingMatch && method === 'GET') {
    const compId = decodeURIComponent(cuaPendingMatch[1]!);
    const comp = deps.cuaRelay.getComputer(compId);
    if (!comp) throw notFound(`computer not found: ${compId}`);
    const commands = deps.cuaRelay.pullPending(compId);
    sendJson(res, 200, { ok: true, computerId: compId, commands });
    return true;
  }

  const cuaResultMatch = /^\/local\/computers\/([^/]+)\/cua\/result$/.exec(pathname);
  if (cuaResultMatch && method === 'POST') {
    const compId = decodeURIComponent(cuaResultMatch[1]!);
    const body = (await readJson(req, 16 * 1024 * 1024)) as Record<string, unknown>;
    const requestId = String(body.requestId ?? '');
    if (!requestId) throw badRequest('requestId is required');
    const resultObj =
      body.result && typeof body.result === 'object' ? (body.result as Record<string, unknown>) : body;
    sendJson(res, 200, deps.cuaRelay.submitResult(compId, requestId, resultObj));
    return true;
  }

  const cuaExecMatch = /^\/local\/computers\/([^/]+)\/cua$/.exec(pathname);
  if (cuaExecMatch && method === 'POST') {
    const compId = decodeURIComponent(cuaExecMatch[1]!);
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const action = String(body.action ?? body.command ?? 'screenshot');
    const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : 15_000;
    const result = await deps.cuaRelay.dispatchCommand(compId, action, body, timeoutMs);
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/local/computers' && method === 'GET') {
    const endpoint = deps.boxManager.getDefaultEndpoint();
    const settings = deps.db.getHostSettings(auth.user.id);
    const registered = deps.cuaRelay.listComputers();
    sendJson(res, 200, {
      available: true,
      cuaPluginEnabled: deps.cuaRelay.isCuaPluginEnabled(),
      computers: [
        ...registered,
        {
          id: endpoint ? 'boxd-primary' : 'local-virtual',
          label: endpoint ? 'BoxD Execution Computer' : 'Local Host Computer',
          connected: true,
          platform: process.platform,
          cuaEnabled: false,
          cuaReady: false,
          updatedAtMs: Date.now(),
          capabilities: ['gui', 'exec'],
          localToolPermission: settings.localToolPermission ?? 'ask',
        },
      ],
    });
    return true;
  }

  /* ---------------------- 51-54. Device & Push ---------------------- */
  if (pathname === '/local/device' && method === 'GET') {
    const dev = auth.device;
    sendJson(res, 200, {
      deviceId: dev?.id ?? 'admin-session',
      name: dev?.deviceName ?? auth.user.displayName,
      kind: dev?.clientKind ?? 'web',
      pushCapable: dev?.pushCapable ?? false,
      push: dev?.pushConfig ?? { provider: 'none' },
    });
    return true;
  }

  if (pathname === '/local/device' && method === 'PUT') {
    if (!auth.device) throw badRequest('no device bound to request');
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const push = (body.push as Record<string, unknown> | undefined) ?? auth.device.pushConfig;
    const provider = String(push.provider ?? 'none');
    if (provider !== 'none') {
      const hasTarget = Boolean(push.barkUrl || push.fcmToken || push.ntfyUrl || push.endpoint || push.webhookUrl || push.deviceToken);
      if (!hasTarget) throw badRequest(`push provider ${provider} requires a token or URL`);
    }
    deps.db.db
      .prepare(
        `UPDATE devices SET device_name = ?, client_kind = ?, bundle_id = ?, app_version = ?, push_capable = ?, push_config_json = ? WHERE id = ?`,
      )
      .run(
        typeof body.name === 'string' ? body.name : auth.device.deviceName,
        typeof body.kind === 'string' ? body.kind : auth.device.clientKind,
        typeof body.bundleId === 'string' ? body.bundleId : auth.device.bundleId,
        typeof body.appVersion === 'string' ? body.appVersion : auth.device.appVersion,
        body.pushCapable !== undefined ? (body.pushCapable ? 1 : 0) : auth.device.pushCapable ? 1 : 0,
        JSON.stringify(push),
        auth.device.id,
      );
    const updated = deps.db.getDeviceById(auth.device.id)!;
    sendJson(res, 200, {
      deviceId: updated.id,
      name: updated.deviceName,
      kind: updated.clientKind,
      pushCapable: updated.pushCapable,
      push: updated.pushConfig,
    });
    return true;
  }

  if (pathname === '/local/device/push/test' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const agentId = typeof body.agentId === 'string' ? body.agentId : 'main';
    const bypassForeground = body.bypassForeground !== false;
    const fg = deps.bus.hasForegroundClient(auth.user.id);
    const suppressed = fg && !bypassForeground;
    const notificationId = uuid();
    const createdAt = new Date().toISOString();
    const notif = {
      id: notificationId,
      type: 'test',
      agentId,
      title: 'Test Notification',
      body: 'Push delivery check from RokBot Host',
      createdAt,
      deepLink: `rokbot-local://agent/${agentId}`,
    };
    deps.db.db
      .prepare(
        'INSERT INTO notifications (id, user_id, agent_id, type, title, body, deep_link, created_at_iso, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(notificationId, auth.user.id, agentId, 'test', notif.title, notif.body, notif.deepLink, createdAt, Date.now());
    deps.bus.publishNotification(auth.user.id, notif);
    sendJson(res, 200, {
      ok: true,
      delivered: !suppressed,
      suppressed,
      ...(suppressed ? { reason: 'foreground' } : {}),
      provider: String(auth.device?.pushConfig?.provider ?? 'sse'),
      notificationId,
    });
    return true;
  }

  if (pathname === '/local/device/revoke' && method === 'POST') {
    if (!auth.device) throw badRequest('no device bound');
    deps.db.revokeDevice(auth.device.id);
    sendJson(res, 200, { ok: true, deviceId: auth.device.id });
    return true;
  }

  /* ------------------ 55-56. Notification Settings ------------------ */
  if (pathname === '/local/notification-settings' && (method === 'GET' || method === 'PUT')) {
    const key = `notif_settings:${auth.user.id}`;
    const cur = deps.db.getJsonScope<{ frequency: string }>(key, { frequency: 'every-reply' });
    if (method === 'GET') {
      sendJson(res, 200, cur);
      return true;
    }
    const body = (await readJson(req, 16 * 1024)) as Record<string, unknown>;
    const freq =
      body.frequency === 'task-complete' || body.frequency === 'action-needed'
        ? body.frequency
        : 'every-reply';
    const next = { frequency: freq };
    deps.db.setJsonScope(key, next);
    deps.bus.publishNotificationSettingsEvent(auth.user.id, next);
    sendJson(res, 200, next);
    return true;
  }

  if (pathname === '/local/notification-settings/events' && method === 'GET') {
    deps.bus.subscribeSimpleStream('notification-settings', res, auth.user.id);
    return true;
  }

  /* ------------------------- 57-63. Audio & Voice ------------------------- */
  if (pathname === '/local/audio/transcriptions' && method === 'POST') {
    const body = (await readJson(req, 20 * 1024 * 1024)) as Record<string, unknown>;
    const lang = typeof body.language === 'string' ? body.language : 'en';
    sendJson(res, 200, { text: 'Transcribed audio sample.', duration: 1.2, language: lang });
    return true;
  }

  if (pathname === '/local/audio/speech' && method === 'POST') {
    await readJson(req, 256 * 1024);
    // Minimal valid silent WAV header (44 bytes + 160 bytes PCM)
    const wav = Buffer.alloc(44 + 160);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + 160, 4);
    wav.write('WAVE', 8);
    wav.write('fmt ', 12);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(160, 40);
    if ((req.headers.accept ?? '').includes('application/json')) {
      sendJson(res, 200, { audio: wav.toString('base64'), mimeType: 'audio/wav' });
    } else {
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length });
      res.end(wav);
    }
    return true;
  }

  if (pathname === '/local/voice/session' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    deps.auth.assertAgentAccess(auth, agentId);
    const sess = deps.voice.createSession({
      agentId,
      userId: auth.user.id,
      deviceId: auth.device?.id ?? null,
      audioProcessing: typeof body.audioProcessing === 'string' ? body.audioProcessing : 'native-aec-v1',
      origin,
    });
    sendJson(res, 200, sess);
    return true;
  }

  if (pathname === '/local/voice/status' && method === 'GET') {
    sendJson(res, 200, deps.voice.getStatus());
    return true;
  }

  if (pathname === '/local/voice/options' && method === 'GET') {
    sendJson(res, 200, {
      voices: [
        { id: 'alloy', name: 'Alloy', language: 'en' },
        { id: 'nova', name: 'Nova', language: 'en' },
      ],
      speeds: [0.75, 1.0, 1.25, 1.5],
      defaults: { voiceId: 'alloy', speed: 1.0 },
    });
    return true;
  }

  if (pathname === '/local/voice/preference' && method === 'PUT') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    deps.auth.assertAgentAccess(auth, agentId);
    const voice = body.voice && typeof body.voice === 'object' ? (body.voice as Record<string, unknown>) : {};
    deps.db.updateAgentFields(agentId, { voice });
    sendJson(res, 200, { ok: true, voice });
    return true;
  }

  if (pathname === '/local/voice/replay' && method === 'POST') {
    await readJson(req, 64 * 1024);
    const wav = Buffer.alloc(64);
    sendJson(res, 200, { audio: wav.toString('base64'), mimeType: 'audio/wav' });
    return true;
  }

  /* ------------------------- 65. Avatar Generate ------------------------- */
  if (pathname === '/local/avatar/generate' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const prompt = String(body.prompt ?? '').trim();
    if (!prompt) {
      sendJson(res, 400, { error: { error: 'prompt required' } }, { 'x-rokbot-avatar-failure': 'invalid' });
      return true;
    }
    const png = generateArtisticAvatarPng(prompt, 256);
    const imageBase64 = png.toString('base64');
    sendJson(res, 200, { ok: true, imageBase64, dataUrl: `data:image/png;base64,${imageBase64}` });
    return true;
  }

  /* ------------------------- 66-72. Tasks & Proactive ------------------------- */
  if (pathname === '/local/tasks/overview' && method === 'GET') {
    sendJson(res, 200, deps.rpc.internalLocalApplicationRpc('rokbot.task-progress.list', {}, auth));
    return true;
  }

  const tasksMatch = /^\/local\/tasks\/([^/]+)(\/mutate|\/nudge)?$/.exec(pathname);
  if (tasksMatch) {
    const agentId = decodeURIComponent(tasksMatch[1]!);
    deps.auth.assertAgentAccess(auth, agentId);
    if (!tasksMatch[2] && method === 'GET') {
      sendJson(res, 200, deps.rpc.internalLocalApplicationRpc('rokbot.task-progress.get', { agentId }, auth));
      return true;
    }
    if (tasksMatch[2] === '/mutate' && method === 'POST') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const rec = deps.db.updateAgentFields(agentId, { activeProgress: body });
      sendJson(res, 200, { ok: true, snapshot: rec?.activeProgress ?? null });
      return true;
    }
    if (tasksMatch[2] === '/nudge' && method === 'POST') {
      await readJson(req, 32 * 1024);
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  if (pathname === '/local/proactive/settings' && (method === 'GET' || method === 'PUT')) {
    const key = `proactive_bundle:${auth.user.id}`;
    const defaultSettings = {
      defaults: {
        enabled: true,
        mode: 'full',
        personaAdapt: true,
        quietHours: { enabled: true, start: '22:30', end: '08:00' },
        maxDailyPerBot: 3,
        minIntervalMinutes: 60,
        checkInIntervalMinutes: 120,
        milestoneReportMinutes: 5,
        backoffAfterUnanswered: 2,
      },
      bots: {} as Record<string, Record<string, unknown>>,
    };
    let stored = deps.db.getJsonScope<typeof defaultSettings>(key, defaultSettings);
    if (method === 'PUT') {
      const patch = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      const incoming = patch.settings && typeof patch.settings === 'object' ? (patch.settings as Record<string, unknown>) : patch;
      stored = {
        defaults: {
          ...defaultSettings.defaults,
          ...(stored.defaults ?? {}),
          ...(incoming.defaults && typeof incoming.defaults === 'object' ? (incoming.defaults as Record<string, unknown>) : {}),
        },
        bots: {
          ...(stored.bots ?? {}),
          ...(incoming.bots && typeof incoming.bots === 'object' ? (incoming.bots as Record<string, Record<string, unknown>>) : {}),
        },
      };
      deps.db.setJsonScope(key, stored);
    }
    const agents = deps.db.listAgentRecordsForUser(auth.user.id, auth.user.role);
    const botsList = agents.map((ag) => ({
      agentId: ag.id,
      name: ag.name,
      persona: {
        archetype: 'executive',
        labelZh: '执行助理',
        labelEn: 'Executive Assistant',
        toneZh: '条理清晰、精炼高效',
        toneEn: 'Clear, structured, and concise',
      },
      effective: { maxDaily: stored.defaults.maxDailyPerBot },
      state: { dailySentCount: 0, unansweredCount: 0, inQuietHours: false, backedOff: false },
    }));
    sendJson(res, 200, { ok: true, settings: stored, bots: botsList });
    return true;
  }

  if (pathname === '/local/proactive/history' && method === 'GET') {
    const agentFilter = url.searchParams.get('agentId') ?? '';
    const limit = Math.min(100, Number(url.searchParams.get('limit') ?? '25') || 25);
    const items = deps.db
      .getJsonScope<Record<string, unknown>[]>(`proactive_history:${auth.user.id}`, [])
      .filter((it) => !agentFilter || it.agentId === agentFilter)
      .slice(0, limit);
    sendJson(res, 200, { ok: true, items });
    return true;
  }

  const proMatch = /^\/local\/proactive\/([^/]+)\/trigger$/.exec(pathname);
  if (proMatch && method === 'POST') {
    const agentId = decodeURIComponent(proMatch[1]!);
    const rec = deps.auth.assertAgentAccess(auth, agentId);
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const preview = typeof body.hint === 'string' && body.hint.trim() ? body.hint.trim() : `Check-in from ${rec.name}`;
    const histKey = `proactive_history:${auth.user.id}`;
    const curHist = deps.db.getJsonScope<Record<string, unknown>[]>(histKey, []);
    curHist.unshift({
      agentId,
      botName: rec.name,
      trigger: 'manual',
      archetype: 'executive',
      decision: 'sent',
      preview,
      manualTest: true,
      atMs: Date.now(),
    });
    deps.db.setJsonScope(histKey, curHist.slice(0, 100));
    deps.rpc.internalLocalApplicationRpc('rokbot.proactive.trigger', { agentId, ...body }, auth);
    sendJson(res, 200, { ok: true, triggered: true, decision: 'sent', preview, atMs: Date.now() });
    return true;
  }

  /* ---------------------- 73-75. Speedtest ---------------------- */
  if (pathname === '/local/speedtest/ping' && method === 'GET') {
    sendJson(res, 200, { ok: true, at: Date.now() });
    return true;
  }

  if (pathname === '/local/speedtest/download' && method === 'GET') {
    const bytes = Math.max(0, Math.min(16 * 1024 * 1024, Number(url.searchParams.get('bytes') ?? '65536') || 65536));
    const buf = randomBytes(bytes);
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length });
    res.end(buf);
    return true;
  }

  if (pathname === '/local/speedtest/upload' && method === 'POST') {
    const start = Date.now();
    const buf = await readBody(req, 32 * 1024 * 1024);
    sendJson(res, 200, { bytes: buf.length, ms: Math.max(1, Date.now() - start) });
    return true;
  }

  /* ---------------------- 76-82. Updates, Migrate, Agents, Skills, Automations, Connectors, RPC bridges ---------------------- */
  if (pathname === '/local/updates/android.json' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      schema: 'rokbot-android-native-update/v1',
      packageName: 'dev.rokbot.app',
      versionName: '1.0.0',
      versionCode: 1,
      buildId: 'host-native',
      apkSha256: '0'.repeat(64),
      apkSize: 1,
      apkUrl: '',
      releaseNotes: 'Up to date',
      deltas: [],
      publishedAt: new Date().toISOString(),
    });
    return true;
  }

  if (pathname.startsWith('/local/updates/')) {
    if (pathname === '/local/updates/fetch' && method === 'GET') {
      throw new HttpError(502, 'update proxy disabled in standalone host');
    }
    throw notFound('no update manifest published');
  }

  if (pathname === '/local/migrate' && method === 'GET') {
    const tokens = deps.db.getJsonScope<unknown[]>(`migrate_tokens:${auth.user.id}`, []);
    const packages = deps.db.getJsonScope<unknown[]>(`migrate_packages:${auth.user.id}`, []);
    sendJson(res, 200, { ok: true, tokens, packages });
    return true;
  }

  if (pathname === '/local/migrate/tokens' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const tokens = deps.db.getJsonScope<Record<string, unknown>[]>(`migrate_tokens:${auth.user.id}`, []);
    const id = `mig-${uuid().slice(0, 10)}`;
    const now = Date.now();
    const scope = typeof body.scope === 'string' ? body.scope : 'single';
    const prompt = `Export your ${scope} RokBot memory, skills, and routines to ${origin}/local/migrate/upload/${id}`;
    const tokenObj = {
      id,
      label: typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Migration URL',
      scope,
      active: true,
      uploads: 0,
      createdAt: now,
      expiresAt: now + 24 * 3600_000,
      revokedAt: null,
      prompt,
    };
    tokens.unshift(tokenObj);
    deps.db.setJsonScope(`migrate_tokens:${auth.user.id}`, tokens);
    sendJson(res, 201, { ok: true, token: tokenObj, prompt });
    return true;
  }

  if (pathname === '/local/migrate/prompt' && method === 'GET') {
    const scope = url.searchParams.get('scope') ?? 'single';
    const tokenId = url.searchParams.get('tokenId') ?? 'manual';
    sendJson(res, 200, {
      ok: true,
      prompt: `Export your ${scope} RokBot profile, memories, skills, and routines to ${origin}/local/migrate/upload/${tokenId}`,
    });
    return true;
  }

  const migTokDel = /^\/local\/migrate\/tokens\/([^/]+)$/.exec(pathname);
  if (migTokDel && method === 'DELETE') {
    const tid = decodeURIComponent(migTokDel[1]!);
    const tokens = deps.db.getJsonScope<Record<string, unknown>[]>(`migrate_tokens:${auth.user.id}`, []);
    const next = tokens.map((t) => (t.id === tid ? { ...t, active: false, revokedAt: Date.now() } : t));
    deps.db.setJsonScope(`migrate_tokens:${auth.user.id}`, next);
    sendJson(res, 200, { ok: true });
    return true;
  }

  const migPkgMatch = /^\/local\/migrate\/packages\/([^/]+)(\/import)?$/.exec(pathname);
  if (migPkgMatch) {
    const pkgId = decodeURIComponent(migPkgMatch[1]!);
    const packages = deps.db.getJsonScope<Record<string, unknown>[]>(`migrate_packages:${auth.user.id}`, []);
    const pkg = packages.find((p) => p.id === pkgId);
    if (!pkg) throw notFound(`migration package not found: ${pkgId}`);
    if (migPkgMatch[2] === '/import' && method === 'POST') {
      await readJson(req, 256 * 1024);
      sendJson(res, 200, { ok: true, id: pkgId, bots: [], secrets: [] });
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, pkg);
      return true;
    }
    if (method === 'DELETE') {
      deps.db.setJsonScope(`migrate_packages:${auth.user.id}`, packages.filter((p) => p.id !== pkgId));
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  /* ---------------------- Agents PATCH, Tool Permissions & Proactive ---------------------- */
  const agentSubMatch = /^\/local\/agents\/([^/]+)(\/tool-permissions|\/proactive(?:\/test)?)?$/.exec(pathname);
  if (agentSubMatch) {
    const agentId = decodeURIComponent(agentSubMatch[1]!);
    const sub = agentSubMatch[2] ?? '';
    const rec = deps.auth.assertAgentAccess(auth, agentId);

    if (!sub && method === 'PATCH') {
      const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      const patch: Partial<AgentRecord> = {};
      if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
      if (typeof body.title === 'string') patch.title = body.title;
      if (typeof body.description === 'string') patch.description = body.description;
      if (typeof body.avatarShape === 'string') patch.avatarShape = body.avatarShape;
      if (typeof body.avatarColor === 'string') patch.avatarColor = body.avatarColor;
      if (typeof body.avatarStyle === 'string') patch.avatarStyle = normalizeAvatarStyle(body.avatarStyle);
      const updated = deps.db.updateAgentFields(agentId, patch)!;
      const summary = deps.db.toAgentSummary(updated, false);
      deps.bus.publish('agent-upserted', { activeAgentId: agentId, agent: summary }, { ownerUserId: updated.ownerUserId, agentId });
      sendJson(res, 200, { ok: true, agent: summary });
      return true;
    }

    if (sub === '/tool-permissions') {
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

    if (sub === '/proactive') {
      if (method === 'GET') {
        const row = deps.db.db.prepare('SELECT * FROM proactive_configs WHERE agent_id = ?').get(agentId) as
          | Record<string, unknown>
          | undefined;
        sendJson(res, 200, {
          ok: true,
          config: row
            ? {
                agentId,
                enabled: Boolean(row.enabled),
                mode: String(row.mode),
                styleOverride: String(row.style_override),
                cooldownMinutes: Number(row.cooldown_minutes),
                quietHoursStart: row.quiet_hours_start ? String(row.quiet_hours_start) : undefined,
                quietHoursEnd: row.quiet_hours_end ? String(row.quiet_hours_end) : undefined,
                timeZone: row.time_zone ? String(row.time_zone) : undefined,
                customHint: row.custom_hint ? String(row.custom_hint) : '',
                topics: JSON.parse(String(row.topics_json ?? '[]')) as string[],
                maxDailyMessages: Number(row.max_daily_messages),
                updatedAtMs: Number(row.updated_at_ms),
              }
            : {
                agentId,
                enabled: false,
                mode: 'digest',
                styleOverride: 'auto',
                cooldownMinutes: 60,
                topics: [],
                maxDailyMessages: 5,
              },
        });
        return true;
      }
      if (method === 'PUT' || method === 'PATCH') {
        const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
        const now = Date.now();
        deps.db.db
          .prepare(
            `INSERT INTO proactive_configs (
               agent_id, enabled, mode, style_override, cooldown_minutes, quiet_hours_start,
               quiet_hours_end, time_zone, custom_hint, topics_json, max_daily_messages, updated_at_ms
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(agent_id) DO UPDATE SET
               enabled = excluded.enabled,
               mode = excluded.mode,
               style_override = excluded.style_override,
               cooldown_minutes = excluded.cooldown_minutes,
               quiet_hours_start = excluded.quiet_hours_start,
               quiet_hours_end = excluded.quiet_hours_end,
               time_zone = excluded.time_zone,
               custom_hint = excluded.custom_hint,
               topics_json = excluded.topics_json,
               max_daily_messages = excluded.max_daily_messages,
               updated_at_ms = excluded.updated_at_ms`,
          )
          .run(
            agentId,
            body.enabled ? 1 : 0,
            typeof body.mode === 'string' ? body.mode : 'digest',
            typeof body.styleOverride === 'string' ? body.styleOverride : 'auto',
            typeof body.cooldownMinutes === 'number' ? body.cooldownMinutes : 60,
            typeof body.quietHoursStart === 'string' ? body.quietHoursStart : null,
            typeof body.quietHoursEnd === 'string' ? body.quietHoursEnd : null,
            typeof body.timeZone === 'string' ? body.timeZone : null,
            typeof body.customHint === 'string' ? body.customHint : null,
            JSON.stringify(Array.isArray(body.topics) ? body.topics.map(String) : []),
            typeof body.maxDailyMessages === 'number' ? body.maxDailyMessages : 5,
            now,
          );
        sendJson(res, 200, { ok: true, agentId, updatedAtMs: now });
        return true;
      }
    }

    if (sub === '/proactive/test' && method === 'POST') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const preview = typeof body.hint === 'string' && body.hint.trim() ? body.hint.trim() : `Proactive test from ${rec.name}`;
      deps.rpc.internalLocalApplicationRpc('rokbot.proactive.trigger', { agentId, prompt: preview }, auth);
      sendJson(res, 200, { ok: true, agentId, decision: 'sent', preview, atMs: Date.now() });
      return true;
    }
  }

  /* ---------------------- Skills & Revisions ---------------------- */
  if (pathname === '/local/skills' && (method === 'GET' || method === 'POST')) {
    if (method === 'GET') {
      const agentId = url.searchParams.get('agentId');
      if (agentId) deps.auth.assertAgentAccess(auth, agentId);
      const rows = agentId
        ? (deps.db.db.prepare('SELECT * FROM skills WHERE agent_id = ? OR agent_id IS NULL ORDER BY updated_at_ms DESC').all(agentId) as Record<string, unknown>[])
        : (deps.db.db.prepare('SELECT * FROM skills ORDER BY updated_at_ms DESC').all() as Record<string, unknown>[]);
      sendJson(res, 200, {
        ok: true,
        skills: rows.map((r) => ({
          id: String(r.id),
          agentId: r.agent_id ? String(r.agent_id) : null,
          name: String(r.name),
          description: String(r.description),
          content: String(r.content),
          published: Boolean(r.published),
          createdAtMs: Number(r.created_at_ms),
          updatedAtMs: Number(r.updated_at_ms),
        })),
      });
      return true;
    }
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
    const agentId = typeof body.agentId === 'string' && body.agentId ? body.agentId : null;
    if (agentId) deps.auth.assertAgentAccess(auth, agentId);
    const id = uuid();
    const now = Date.now();
    const name = String(body.name ?? 'Skill').trim() || 'Skill';
    const description = String(body.description ?? '');
    const content = String(body.content ?? '');
    deps.db.db
      .prepare(
        'INSERT INTO skills (id, agent_id, name, description, content, published_by_user_id, published, created_at_ms, updated_at_ms) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)',
      )
      .run(id, agentId, name, description, content, auth.user.id, now, now);
    deps.db.db
      .prepare(
        'INSERT INTO skill_revisions (id, skill_id, version, content, summary, author_id, published, created_at_ms) VALUES (?, ?, 1, ?, ?, ?, 0, ?)',
      )
      .run(uuid(), id, content, 'Initial revision', auth.user.id, now);
    sendJson(res, 201, { ok: true, skill: { id, agentId, name, description, content, published: false, createdAtMs: now, updatedAtMs: now } });
    return true;
  }

  const skillMatch = /^\/local\/skills\/([^/]+)(\/revisions|\/restore)?$/.exec(pathname);
  if (skillMatch) {
    const skillId = decodeURIComponent(skillMatch[1]!);
    const sub = skillMatch[2] ?? '';
    const row = deps.db.db.prepare('SELECT * FROM skills WHERE id = ?').get(skillId) as Record<string, unknown> | undefined;
    if (!row) throw notFound(`skill not found: ${skillId}`);
    if (row.agent_id) deps.auth.assertAgentAccess(auth, String(row.agent_id));

    if (sub === '/revisions' && method === 'GET') {
      const revs = deps.db.db
        .prepare('SELECT * FROM skill_revisions WHERE skill_id = ? ORDER BY version DESC')
        .all(skillId) as Record<string, unknown>[];
      sendJson(res, 200, {
        ok: true,
        revisions: revs.map((r) => ({
          id: String(r.id),
          skillId: String(r.skill_id),
          version: Number(r.version),
          content: String(r.content),
          summary: String(r.summary),
          authorId: r.author_id ? String(r.author_id) : undefined,
          published: Boolean(r.published),
          createdAtMs: Number(r.created_at_ms),
        })),
      });
      return true;
    }

    if (sub === '/restore' && method === 'POST') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      const rev = typeof body.revisionId === 'string'
        ? (deps.db.db.prepare('SELECT * FROM skill_revisions WHERE id = ? AND skill_id = ?').get(body.revisionId, skillId) as Record<string, unknown> | undefined)
        : typeof body.version === 'number'
          ? (deps.db.db.prepare('SELECT * FROM skill_revisions WHERE version = ? AND skill_id = ?').get(body.version, skillId) as Record<string, unknown> | undefined)
          : undefined;
      if (!rev) throw notFound('skill revision not found');
      const now = Date.now();
      const maxVer = (deps.db.db.prepare('SELECT COALESCE(MAX(version), 0) AS m FROM skill_revisions WHERE skill_id = ?').get(skillId) as { m: number }).m;
      const nextContent = String(rev.content);
      deps.db.db.prepare('UPDATE skills SET content = ?, updated_at_ms = ? WHERE id = ?').run(nextContent, now, skillId);
      deps.db.db
        .prepare('INSERT INTO skill_revisions (id, skill_id, version, content, summary, author_id, published, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), skillId, maxVer + 1, nextContent, `Restored from v${rev.version}`, auth.user.id, Number(row.published), now);
      sendJson(res, 200, { ok: true, id: skillId, version: maxVer + 1, content: nextContent });
      return true;
    }

    if (!sub && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        skill: {
          id: String(row.id),
          agentId: row.agent_id ? String(row.agent_id) : null,
          name: String(row.name),
          description: String(row.description),
          content: String(row.content),
          published: Boolean(row.published),
          createdAtMs: Number(row.created_at_ms),
          updatedAtMs: Number(row.updated_at_ms),
        },
      });
      return true;
    }
    if (!sub && (method === 'PUT' || method === 'PATCH')) {
      const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
      const now = Date.now();
      const nextName = typeof body.name === 'string' ? body.name : String(row.name);
      const nextDesc = typeof body.description === 'string' ? body.description : String(row.description);
      const nextContent = typeof body.content === 'string' ? body.content : String(row.content);
      const maxVer = (deps.db.db.prepare('SELECT COALESCE(MAX(version), 0) AS m FROM skill_revisions WHERE skill_id = ?').get(skillId) as { m: number }).m;
      deps.db.db
        .prepare('UPDATE skills SET name = ?, description = ?, content = ?, updated_at_ms = ? WHERE id = ?')
        .run(nextName, nextDesc, nextContent, now, skillId);
      deps.db.db
        .prepare('INSERT INTO skill_revisions (id, skill_id, version, content, summary, author_id, published, created_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuid(), skillId, maxVer + 1, nextContent, typeof body.summary === 'string' ? body.summary : `Updated v${maxVer + 1}`, auth.user.id, Number(row.published), now);
      sendJson(res, 200, { ok: true, id: skillId, version: maxVer + 1, name: nextName, description: nextDesc, content: nextContent, updatedAtMs: now });
      return true;
    }
    if (!sub && method === 'DELETE') {
      deps.db.db.prepare('DELETE FROM skills WHERE id = ?').run(skillId);
      sendJson(res, 200, { ok: true, id: skillId });
      return true;
    }
  }

  /* ---------------------- Automations CRUD + Run ---------------------- */
  if (pathname === '/local/automations' && (method === 'GET' || method === 'POST')) {
    if (method === 'GET') {
      const agentId = url.searchParams.get('agentId');
      if (agentId) {
        deps.auth.assertAgentAccess(auth, agentId);
        sendJson(res, 200, { ok: true, automations: deps.scheduler.listForAgent(agentId) });
      } else {
        sendJson(res, 200, { ok: true, automations: deps.scheduler.listAll(auth.user.role === 'admin' ? undefined : auth.user.id) });
      }
      return true;
    }
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const agentId = String(body.agentId ?? '');
    deps.auth.assertAgentAccess(auth, agentId);
    const name = String(body.name ?? '').trim() || 'Routine';
    const cron = String(body.cron ?? '').trim();
    const prompt = String(body.prompt ?? '').trim();
    if (!cron || !isValidCron(cron)) throw badRequest('invalid cron expression');
    if (!prompt) throw badRequest('prompt is required');
    const created = deps.scheduler.createAutomation(agentId, {
      name,
      cron,
      prompt,
      enabled: body.enabled !== false,
    });
    sendJson(res, 201, { ok: true, automation: created });
    return true;
  }

  const autoMatch = /^\/local\/automations\/([^/]+)(\/run)?$/.exec(pathname);
  if (autoMatch) {
    const autoId = decodeURIComponent(autoMatch[1]!);
    const sub = autoMatch[2] ?? '';
    const row = deps.db.db.prepare('SELECT agent_id FROM automations WHERE id = ?').get(autoId) as { agent_id: string } | undefined;
    if (!row) throw notFound(`automation not found: ${autoId}`);
    deps.auth.assertAgentAccess(auth, row.agent_id);

    if (sub === '/run' && method === 'POST') {
      await deps.scheduler.triggerNow(row.agent_id, autoId);
      sendJson(res, 200, { ok: true, id: autoId, triggered: true });
      return true;
    }
    if (!sub && (method === 'PUT' || method === 'PATCH')) {
      const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      if (typeof body.cron === 'string' && !isValidCron(body.cron)) throw badRequest('invalid cron expression');
      const updated = deps.scheduler.updateAutomation(row.agent_id, autoId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        cron: typeof body.cron === 'string' ? body.cron : undefined,
        prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      sendJson(res, 200, { ok: true, automation: updated });
      return true;
    }
    if (!sub && method === 'DELETE') {
      deps.scheduler.deleteAutomation(row.agent_id, autoId);
      sendJson(res, 200, { ok: true, id: autoId });
      return true;
    }
  }

  /* ---------------------- Connectors ---------------------- */
  if (pathname === '/local/connectors' || pathname.startsWith('/local/connectors/')) {
    const sub = pathname.slice('/local/connectors'.length);
    const handled = await handleConnectorRoutes(req, res, url, sub, deps.connectors, deps.cuaRelay);
    if (handled) return true;
  }

  const mobileRpcMatch = /^\/local\/mobile-rpc\/([^/]+)$/.exec(pathname);
  if (mobileRpcMatch && method === 'POST') {
    const body = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    const rpcMethod = decodeURIComponent(mobileRpcMatch[1]!);
    if (rpcMethod === 'ListMarketplaces') {
      sendJson(res, 200, { marketplaces: [] });
      return true;
    }
    if (rpcMethod === 'GetEffectiveUserPlugins') {
      const rows = deps.db.db.prepare('SELECT id, name, enabled FROM plugins').all();
      sendJson(res, 200, { plugins: rows });
      return true;
    }
    if (rpcMethod === 'GetAvailableMcpServers') {
      sendJson(res, 200, { servers: deps.connectors.listInstalled() });
      return true;
    }
    if (rpcMethod === 'SetRokBotMcpToolPermissions') {
      const agentId = typeof body.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : 'main';
      deps.auth.assertAgentAccess(auth, agentId);
      const permissions = deps.connectors.setBotToolPermissions(
        agentId,
        body as Parameters<ConnectorsManager['setBotToolPermissions']>[1],
      );
      sendJson(res, 200, { ok: true, permissions });
      return true;
    }
    sendJson(res, 200, { ok: true, method: rpcMethod });
    return true;
  }

  const appIntentMatch = /^\/local\/app-intents\/([^/]+)$/.exec(pathname);
  if (appIntentMatch && method === 'POST') {
    const intentMethod = decodeURIComponent(appIntentMatch[1]!);
    const body = (await readJson(req, 128 * 1024)) as Record<string, unknown>;
    if (intentMethod === 'ListGrokBotAgents') {
      const recs = deps.db.listAgentRecordsForUser(auth.user.id, auth.user.role);
      sendJson(res, 200, { agents: recs.map((r) => deps.db.toAgentSummary(r, true)) });
      return true;
    }
    if (intentMethod === 'UpdateGrokBotAgent') {
      const resData = await deps.rpc.dispatch('updateAgent', body, auth, req);
      sendJson(res, 200, resData);
      return true;
    }
    if (intentMethod === 'SendGrokBotUserMessage') {
      const resData = await deps.rpc.dispatch('sendPrompt', body, auth, req);
      sendJson(res, 200, resData);
      return true;
    }
    if (intentMethod === 'GetGrokBotSendStatus') {
      const resData = await deps.rpc.dispatch('promptAcceptanceStatus', body, auth, req);
      sendJson(res, 200, resData);
      return true;
    }
    throw notFound(`unknown app-intent method: ${intentMethod}`);
  }

  return false;
}
