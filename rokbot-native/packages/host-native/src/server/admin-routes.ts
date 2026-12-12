import type { IncomingMessage, ServerResponse } from 'node:http';
import { ADMIN_COOKIE_NAME, type AuthService } from '../auth/service.js';
import type { BoxManager } from '../box/client.js';
import type { EventBus } from '../events/bus.js';
import type { ModelRouter } from '../kernel/router.js';
import type { AutomationScheduler } from '../kernel/scheduler.js';
import type { HostDatabase } from '../storage/db.js';
import { badRequest, cookie, HttpError, notFound, readJson, sendJson } from '../util/http.js';
import { newToken, uuid } from '../util/ids.js';
import { HOST_VERSION } from './rpc.js';

export interface AdminDeps {
  db: HostDatabase;
  auth: AuthService;
  bus: EventBus;
  router: ModelRouter;
  boxManager: BoxManager;
  scheduler: AutomationScheduler;
}

export async function handleAdminApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  deps: AdminDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const sub = url.pathname.slice('/admin/api'.length);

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

  if (sub === '/setup' && method === 'POST') {
    if (req.headers['x-rokbot-csrf'] !== '1') {
      throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
    }
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const user = deps.auth.setupFirstRun({
      username: typeof body.username === 'string' ? body.username : 'admin',
      displayName: typeof body.displayName === 'string' ? body.displayName : 'Admin',
      password: String(body.password ?? ''),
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
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, sessionId, { maxAgeSec: 7 * 86400 }) },
    );
    return true;
  }

  if (sub === '/login' && method === 'POST') {
    if (req.headers['x-rokbot-csrf'] !== '1') {
      throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
    }
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const { sessionId, user } = deps.auth.createAdminSession(
      typeof body.username === 'string' ? body.username : undefined,
      String(body.password ?? ''),
    );
    sendJson(
      res,
      200,
      {
        ok: true,
        user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role },
      },
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, sessionId, { maxAgeSec: 7 * 86400 }) },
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
      { 'Set-Cookie': cookie(ADMIN_COOKIE_NAME, '', { maxAgeSec: 0 }) },
    );
    return true;
  }

  if (sub === '/session' && method === 'GET') {
    try {
      const auth = deps.auth.authenticateAdminSession(req, false);
      sendJson(res, 200, {
        authenticated: true,
        initialized: deps.auth.isInitialized(),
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
        user: null,
      });
    }
    return true;
  }

  /* ---------------------- Authenticated Admin Routes ---------------------- */
  const auth = deps.auth.authenticateAdminSession(req, true);

  if (sub === '/pairing-keys' && method === 'GET') {
    sendJson(res, 200, { ok: true, keys: deps.auth.listPairingKeys() });
    return true;
  }

  if (sub === '/pairing-keys' && method === 'POST') {
    const body = (await readJson(req, 16 * 1024)) as Record<string, unknown>;
    const targetUserId = typeof body.userId === 'string' && body.userId ? body.userId : auth.user.id;
    const ttlMinutes = typeof body.ttlMinutes === 'number' ? body.ttlMinutes : 5;
    const created = deps.auth.createPairingKey(targetUserId, auth.user.id, ttlMinutes * 60_000);
    sendJson(res, 201, { ok: true, ...created });
    return true;
  }

  const pkDelMatch = /^\/pairing-keys\/([^/]+)$/.exec(sub);
  if (pkDelMatch && method === 'DELETE') {
    deps.auth.revokePairingKey(decodeURIComponent(pkDelMatch[1]!));
    sendJson(res, 200, { ok: true });
    return true;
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

  if (sub === '/devices' && method === 'GET') {
    const devices = deps.db.listDevices().map((d) => ({
      id: d.id,
      userId: d.userId,
      deviceName: d.deviceName,
      platform: d.platform,
      clientKind: d.clientKind,
      revokedAtMs: d.revokedAtMs,
      lastSeenAtMs: d.lastSeenAtMs,
    }));
    sendJson(res, 200, { ok: true, devices });
    return true;
  }

  const devDelMatch = /^\/devices\/([^/]+)\/revoke$/.exec(sub);
  if (devDelMatch && method === 'POST') {
    deps.db.revokeDevice(decodeURIComponent(devDelMatch[1]!));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (sub === '/model' && method === 'GET') {
    sendJson(res, 200, deps.router.getPublicResponse(true));
    return true;
  }

  if (sub === '/model' && method === 'PUT') {
    const body = (await readJson(req, 512 * 1024)) as Record<string, unknown>;
    sendJson(res, 200, deps.router.updateConfig(body, Boolean(body.migrateLegacyRouting)));
    return true;
  }

  if (sub === '/model/catalog' && method === 'POST') {
    await readJson(req, 32 * 1024);
    sendJson(res, 200, deps.router.listCatalog());
    return true;
  }

  if (sub === '/model/routing-log' && method === 'GET') {
    sendJson(res, 200, { ok: true, entries: deps.router.getRoutingLog() });
    return true;
  }

  if (sub === '/model/test' && method === 'POST') {
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    sendJson(res, 200, await deps.router.testProfile(typeof body.profileId === 'string' ? body.profileId : undefined));
    return true;
  }

  if (sub === '/boxes' && method === 'GET') {
    sendJson(res, 200, { ok: true, boxes: deps.boxManager.listBoxes() });
    return true;
  }

  if (sub === '/webhooks' && method === 'GET') {
    const rows = deps.db.db
      .prepare('SELECT id, agent_id, automation_id, name, target_url, enabled, last_delivery_at_ms, last_status, created_at_ms FROM webhooks ORDER BY created_at_ms DESC')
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
    deps.db.db
      .prepare('INSERT INTO webhooks (id, agent_id, name, target_url, secret, enabled, created_at_ms) VALUES (?, ?, ?, ?, ?, 1, ?)')
      .run(id, agentId, name, targetUrl, secret, Date.now());
    sendJson(res, 201, { ok: true, id, secret });
    return true;
  }

  if (sub === '/diagnostics' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      hostVersion: HOST_VERSION,
      nodeVersion: process.version,
      uptimeSec: Math.round(process.uptime()),
      users: deps.db.countUsers(),
      activeDevices: deps.db.countActiveDevices(),
      demoLlm: deps.router.isDemoForced() || !deps.router.hasRealConfiguredKey(),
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
    sendJson(res, 200, settings);
    return true;
  }

  if (sub === '/agents' && method === 'GET') {
    const recs = deps.db.listAgentRecordsForUser(auth.user.id, 'admin');
    sendJson(res, 200, { ok: true, agents: recs.map((r) => deps.db.toAgentSummary(r, true)) });
    return true;
  }

  void badRequest;
  throw notFound(`unknown admin route: ${sub}`);
}
