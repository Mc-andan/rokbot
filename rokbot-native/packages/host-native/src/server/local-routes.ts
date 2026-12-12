import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isEntryDeletable, type TolerantTranscriptEntry } from '@rokbot/protocol';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import type { AuthContext, AuthService } from '../auth/service.js';
import type { BoxManager } from '../box/client.js';
import type { EventBus } from '../events/bus.js';
import type { AgentKernel } from '../kernel/kernel.js';
import type { ModelRouter } from '../kernel/router.js';
import type { HostDatabase } from '../storage/db.js';
import { badRequest, forbidden, HttpError, notFound, readBody, readJson, sendJson } from '../util/http.js';
import { newToken, uuid } from '../util/ids.js';
import { makeDemoPng } from '../util/png.js';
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

  if (pathname === '/local/model/test' && method === 'POST') {
    if (!auth.hasAdminStepUp) throw forbidden('admin authorization required');
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
    const result = await deps.router.testProfile(typeof body.profileId === 'string' ? body.profileId : undefined);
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
      ...(r.ui_json ? { ui: JSON.parse(String(r.ui_json)) } : {}),
    }));
    sendJson(res, 200, {
      ok: true,
      machines: [{ machineId: 'local', hostname: 'host-native', platform: process.platform, connected: true, plugins }],
    });
    return true;
  }

  if (pathname === '/local/plugins/events' && method === 'GET') {
    deps.bus.subscribeSimpleStream('plugins', res, auth.user.id);
    return true;
  }

  if (pathname === '/local/plugins/marketplace' && method === 'GET') {
    sendJson(res, 200, { ok: true, items: [], categories: ['general', 'developer'] });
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
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const command = String(body.command ?? '');
    if (command.length < 1 || command.length > 160) throw badRequest('command must be 1..160 chars');
    sendJson(res, 200, { ok: true, data: { machineId: pluginCmdMatch[1], pluginId: pluginCmdMatch[2], command, result: null } });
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
    const days = period === 'today' ? 1 : period === '30d' ? 30 : 7;
    const sinceMs = Date.now() - days * 86_400_000;
    const rows =
      auth.user.role === 'admin'
        ? (deps.db.db.prepare('SELECT * FROM usage_ledger WHERE created_at_ms >= ?').all(sinceMs) as Record<string, unknown>[])
        : (deps.db.db.prepare('SELECT * FROM usage_ledger WHERE user_id = ? AND created_at_ms >= ?').all(auth.user.id, sinceMs) as Record<string, unknown>[]);

    let input = 0;
    let output = 0;
    let cacheRead = 0;
    let cacheWrite = 0;
    let reasoning = 0;
    for (const r of rows) {
      input += Number(r.input_tokens ?? 0);
      output += Number(r.output_tokens ?? 0);
      cacheRead += Number(r.cache_read_tokens ?? 0);
      cacheWrite += Number(r.cache_write_tokens ?? 0);
      reasoning += Number(r.reasoning_tokens ?? 0);
    }
    sendJson(res, 200, {
      total: input + output,
      input,
      output,
      cacheRead,
      cacheWrite,
      reasoning,
      period,
      periods: [],
      timeZone: tz,
    });
    return true;
  }

  if (pathname === '/local/usage/report' && method === 'GET') {
    const tz = url.searchParams.get('timeZone') || 'UTC';
    if (!validateTimeZone(tz)) throw badRequest('invalid timeZone');
    const range = url.searchParams.get('range') || '7d';
    const model = url.searchParams.get('model') || '';
    const provider = url.searchParams.get('provider') || '';
    const agent = url.searchParams.get('agent') || '';
    const offset = Number(url.searchParams.get('offset') ?? '0') || 0;
    const limit = Math.min(500, Number(url.searchParams.get('limit') ?? '100') || 100);

    const rows =
      auth.user.role === 'admin'
        ? (deps.db.db.prepare('SELECT * FROM usage_ledger ORDER BY created_at_ms DESC').all() as Record<string, unknown>[])
        : (deps.db.db.prepare('SELECT * FROM usage_ledger WHERE user_id = ? ORDER BY created_at_ms DESC').all(auth.user.id) as Record<string, unknown>[]);

    const filtered = rows.filter((r) => {
      if (model && String(r.model) !== model) return false;
      if (provider && String(r.provider_id) !== provider) return false;
      if (agent && String(r.agent_id) !== agent) return false;
      return true;
    });

    if (url.searchParams.get('export') === 'csv') {
      const lines = ['id,agentId,providerId,profileId,model,input,output,reasoning,createdAtMs'];
      for (const r of filtered) {
        lines.push(`${r.id},${r.agent_id},${r.provider_id},${r.profile_id},${r.model},${r.input_tokens},${r.output_tokens},${r.reasoning_tokens},${r.created_at_ms}`);
      }
      const csv = lines.join('\n');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="usage-report.csv"' });
      res.end(csv);
      return true;
    }

    const items = filtered.slice(offset, offset + limit).map((r) => ({
      id: String(r.id),
      agentId: String(r.agent_id),
      providerId: String(r.provider_id),
      profileId: String(r.profile_id),
      model: String(r.model),
      kind: String(r.kind),
      status: String(r.status),
      input: Number(r.input_tokens),
      output: Number(r.output_tokens),
      cacheRead: Number(r.cache_read_tokens),
      cacheWrite: Number(r.cache_write_tokens),
      reasoning: Number(r.reasoning_tokens),
      createdAtMs: Number(r.created_at_ms),
    }));
    sendJson(res, 200, { ok: true, range, timeZone: tz, total: filtered.length, items });
    return true;
  }

  /* ------------------------- 50. Computers ------------------------- */
  if (pathname === '/local/computers' && method === 'GET') {
    const endpoint = deps.boxManager.getDefaultEndpoint();
    const settings = deps.db.getHostSettings(auth.user.id);
    sendJson(res, 200, {
      available: true,
      computers: [
        {
          id: endpoint ? 'boxd-primary' : 'local-virtual',
          label: endpoint ? 'BoxD Execution Computer' : 'Local Host Computer',
          connected: true,
          platform: process.platform,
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
    const freq = body.frequency === 'task-complete' ? 'task-complete' : 'every-reply';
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
    const png = makeDemoPng(128, 128);
    const imageBase64 = png.toString('base64');
    sendJson(res, 200, { imageBase64, dataUrl: `data:image/png;base64,${imageBase64}` });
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
    const key = `proactive:${auth.user.id}`;
    const cur = deps.db.getJsonScope(key, { enabled: false, intervalMinutes: 60 });
    if (method === 'GET') {
      sendJson(res, 200, cur);
      return true;
    }
    const patch = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const next = { ...cur, ...patch };
    deps.db.setJsonScope(key, next);
    sendJson(res, 200, next);
    return true;
  }

  if (pathname === '/local/proactive/history' && method === 'GET') {
    sendJson(res, 200, { ok: true, items: [] });
    return true;
  }

  const proMatch = /^\/local\/proactive\/([^/]+)\/trigger$/.exec(pathname);
  if (proMatch && method === 'POST') {
    const agentId = decodeURIComponent(proMatch[1]!);
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    sendJson(res, 200, deps.rpc.internalLocalApplicationRpc('rokbot.proactive.trigger', { agentId, ...body }, auth));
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

  /* ---------------------- 76-82. Updates, Migrate, Connectors, RPC bridges ---------------------- */
  if (pathname.startsWith('/local/updates/')) {
    if (pathname === '/local/updates/fetch' && method === 'GET') {
      throw new HttpError(502, 'update proxy disabled in standalone host');
    }
    throw notFound('no update manifest published');
  }

  if (pathname === '/local/migrate' && method === 'GET') {
    sendJson(res, 200, { ok: true, tokens: [], packages: [] });
    return true;
  }

  if (pathname.startsWith('/local/connectors')) {
    const rows = deps.db.db.prepare('SELECT id, name, kind, url, enabled FROM connectors ORDER BY name ASC').all();
    sendJson(res, 200, { ok: true, connectors: rows });
    return true;
  }

  const mobileRpcMatch = /^\/local\/mobile-rpc\/([^/]+)$/.exec(pathname);
  if (mobileRpcMatch && method === 'POST') {
    await readJson(req, 128 * 1024);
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
      const rows = deps.db.db.prepare('SELECT id, name, kind, url, enabled FROM connectors').all();
      sendJson(res, 200, { servers: rows });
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
