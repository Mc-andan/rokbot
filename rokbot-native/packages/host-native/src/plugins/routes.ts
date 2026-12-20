import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuthContext } from '../auth/service.js';
import type { EventBus } from '../events/bus.js';
import type { CuaRelay } from '../kernel/cua-relay.js';
import type { HostDatabase } from '../storage/db.js';
import { badRequest, readJson, sendJson, unauthorized } from '../util/http.js';
import { getPluginEngine } from './engine.js';
import { AGY_REMOTE_MOUNT_PREFIX, AGY_REMOTE_PLUGIN_ID } from './agy-remote.js';

export interface PluginRouteDeps {
  db: HostDatabase;
  bus: EventBus;
  cuaRelay: CuaRelay;
}

function sendSandboxedHtml(res: ServerResponse, html: string, csp: string): void {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': csp,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

export async function handlePluginRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  auth: AuthContext | null,
  deps: PluginRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();
  const pathname = url.pathname;
  const engine = getPluginEngine(deps.db, { bus: deps.bus });

  /* ---------------------- /plugin-ui/:pluginId/ ---------------------- */
  const pluginUiMatch = /^\/plugin-ui\/([^/]+)\/?$/.exec(pathname);
  if (pluginUiMatch && method === 'GET') {
    const pluginId = decodeURIComponent(pluginUiMatch[1]!);
    const ticket = url.searchParams.get('ticket');
    const ticketOk = engine.verifyUiTicket(pluginId, ticket);
    if (!ticketOk && !auth) {
      throw unauthorized('valid plugin UI ticket or authentication required');
    }
    if (pluginId === AGY_REMOTE_PLUGIN_ID) {
      const target = ticket
        ? `${AGY_REMOTE_MOUNT_PREFIX}/?ticket=${encodeURIComponent(ticket)}`
        : `${AGY_REMOTE_MOUNT_PREFIX}/`;
      res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
    const { html, csp } = engine.renderPluginUiHtml(pluginId, theme);
    sendSandboxedHtml(res, html, csp);
    return true;
  }

  if (pathname !== '/local/plugins' && !pathname.startsWith('/local/plugins/')) {
    return false;
  }

  if (!auth) {
    throw unauthorized('authentication required');
  }

  /* ---------------------- /local/plugins ---------------------- */
  if (pathname === '/local/plugins' && method === 'GET') {
    const plugins = engine.listInstalled();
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

  if (pathname === '/local/plugins/runtime' && method === 'GET') {
    const agentId = url.searchParams.get('agentId')?.trim() || 'main';
    sendJson(res, 200, engine.buildRuntime(agentId));
    return true;
  }

  if (pathname === '/local/plugins/marketplace' && method === 'GET') {
    const q = url.searchParams.get('q') ?? '';
    const cat = url.searchParams.get('category') ?? 'all';
    const result = engine.listMarketplace(q, cat);
    sendJson(res, 200, { ok: true, ...result });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/install' && method === 'POST') {
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
    const plugin = engine.installPlugin({
      pluginId: typeof body.pluginId === 'string' ? body.pluginId : undefined,
      manifest: body.manifest,
      config: body.config && typeof body.config === 'object' && !Array.isArray(body.config)
        ? (body.config as Record<string, unknown>)
        : undefined,
      machineId: typeof body.machineId === 'string' ? body.machineId : undefined,
    });
    sendJson(res, 200, { ok: true, id: plugin.id, plugin });
    return true;
  }

  if (pathname === '/local/plugins/custom' && method === 'POST') {
    const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
    const rawManifest = body.manifest && typeof body.manifest === 'object' ? body.manifest : body;
    const config =
      body.manifest && body.config && typeof body.config === 'object' && !Array.isArray(body.config)
        ? (body.config as Record<string, unknown>)
        : undefined;
    const enabled = body.enabled !== undefined ? Boolean(body.enabled) : true;
    const plugin = engine.createCustomPlugin({ manifest: rawManifest, config, enabled });
    sendJson(res, 200, { ok: true, id: plugin.id, plugin });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/uninstall' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId required');
    engine.uninstallPlugin(pluginId);
    sendJson(res, 200, { ok: true, id: pluginId });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/toggle' && method === 'POST') {
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const pluginId = String(body.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId required');
    const plugin = engine.togglePlugin(pluginId, Boolean(body.enabled));
    sendJson(res, 200, { ok: true, id: plugin.id, enabled: plugin.enabled, plugin });
    return true;
  }

  if (pathname === '/local/plugins/marketplace/registries' && (method === 'GET' || method === 'POST')) {
    const regs = deps.db.getJsonScope<unknown[]>('plugin_registries', []);
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, registries: regs });
      return true;
    }
    const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
    const regUrl = String(body.url ?? '').trim();
    if (!regUrl) throw badRequest('registry url required');
    const next = [...regs, { url: regUrl, name: String(body.name ?? 'Custom') }];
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
    const pluginId = String(body.pluginId ?? '').trim();
    const ticketRes = engine.issueUiTicket(pluginId, auth.user.id);
    sendJson(res, 200, { ok: true, ...ticketRes });
    return true;
  }

  /* ---------------------- /local/plugins/:id/config ---------------------- */
  const configMatch = /^\/local\/plugins\/([^/]+)\/config$/.exec(pathname);
  if (configMatch && (method === 'PATCH' || method === 'PUT')) {
    const pluginId = decodeURIComponent(configMatch[1]!);
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const patch =
      body.config && typeof body.config === 'object' && !Array.isArray(body.config)
        ? (body.config as Record<string, unknown>)
        : body;
    const plugin = engine.updateConfig(pluginId, patch);
    sendJson(res, 200, { ok: true, id: plugin.id, config: plugin.config, plugin });
    return true;
  }

  /* ---------------------- /local/plugins/:id/action ---------------------- */
  const actionMatch = /^\/local\/plugins\/([^/]+)\/action$/.exec(pathname);
  if (actionMatch && method === 'POST') {
    const pluginId = decodeURIComponent(actionMatch[1]!);
    const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
    const result = await engine.executeAction(pluginId, {
      actionId: typeof body.actionId === 'string' ? body.actionId : undefined,
      slotId: typeof body.slotId === 'string' ? body.slotId : undefined,
      agentId: typeof body.agentId === 'string' ? body.agentId : undefined,
      payload:
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : undefined,
    });
    sendJson(res, 200, result);
    return true;
  }

  /* ---------------------- /local/plugins/:id/ui ---------------------- */
  const localUiMatch = /^\/local\/plugins\/([^/]+)\/ui$/.exec(pathname);
  if (localUiMatch && method === 'GET') {
    const pluginId = decodeURIComponent(localUiMatch[1]!);
    const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
    const { html, csp } = engine.renderPluginUiHtml(pluginId, theme);
    sendSandboxedHtml(res, html, csp);
    return true;
  }

  /* ---------------------- /local/plugins/:machineId/:pluginId/command ---------------------- */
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
    const installed = engine.getInstalled(pluginId);
    if (installed && installed.enabled) {
      const result = await engine.executeAction(pluginId, {
        actionId: command,
        payload: body.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : undefined,
      });
      sendJson(res, 200, { ok: result.ok, data: { machineId, pluginId, command, result } });
      return true;
    }
    sendJson(res, 200, { ok: true, data: { machineId, pluginId, command, result: null } });
    return true;
  }

  return false;
}
