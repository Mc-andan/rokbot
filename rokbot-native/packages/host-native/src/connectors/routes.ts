import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CuaRelay } from '../kernel/cua-relay.js';
import { badRequest, notFound, readJson, sendJson } from '../util/http.js';
import type { ConnectorsManager } from './manager.js';

export async function handleConnectorRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  subPath: string,
  connectors: ConnectorsManager,
  cuaRelay: CuaRelay,
): Promise<boolean> {
  const method = (req.method ?? 'GET').toUpperCase();

  if (subPath === '' || subPath === '/') {
    if (method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        connectors: connectors.listInstalled(),
        catalog: connectors.listCatalog(),
        cua: {
          ...connectors.getCuaCatalogMetadata(),
          enabled: cuaRelay.isCuaPluginEnabled(),
          computers: cuaRelay.listComputers(),
        },
      });
      return true;
    }
    if (method === 'POST') {
      const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
      const installed = connectors.installConnector(body as Parameters<ConnectorsManager['installConnector']>[0]);
      sendJson(res, 201, { ok: true, connector: installed });
      return true;
    }
  }

  if (subPath === '/catalog' && method === 'GET') {
    const category = url.searchParams.get('category') ?? undefined;
    const query = url.searchParams.get('q') ?? url.searchParams.get('query') ?? undefined;
    sendJson(res, 200, {
      ok: true,
      items: connectors.listCatalog(category, query),
      categories: ['local', 'office', 'comm', 'dev', 'data', 'sales', 'finance', 'design', 'custom'],
    });
    return true;
  }

  if (subPath === '/export' && method === 'GET') {
    sendJson(res, 200, connectors.exportPackage());
    return true;
  }

  if (subPath === '/import' && method === 'POST') {
    const body = await readJson(req, 512 * 1024);
    sendJson(res, 200, connectors.importPackage(body));
    return true;
  }

  // /:id/accounts/:accountId
  const acctItemMatch = /^\/([^/]+)\/accounts\/([^/]+)$/.exec(subPath);
  if (acctItemMatch) {
    const connId = decodeURIComponent(acctItemMatch[1]!);
    const acctId = decodeURIComponent(acctItemMatch[2]!);
    if (method === 'PATCH' || method === 'PUT') {
      const body = (await readJson(req, 32 * 1024)) as Record<string, unknown>;
      let updated = connectors.listAccounts(connId).find((a) => a.id === acctId);
      if (!updated) throw notFound(`account not found: ${acctId}`);
      if (typeof body.label === 'string') {
        updated = connectors.renameAccount(connId, acctId, body.label);
      }
      if (body.isDefault === true || body.active === true) {
        updated = connectors.setActiveAccount(connId, acctId);
      }
      sendJson(res, 200, { ok: true, account: updated });
      return true;
    }
    if (method === 'DELETE') {
      connectors.removeAccount(connId, acctId);
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  // /:id/accounts
  const acctListMatch = /^\/([^/]+)\/accounts$/.exec(subPath);
  if (acctListMatch) {
    const connId = decodeURIComponent(acctListMatch[1]!);
    if (method === 'GET') {
      if (!connectors.getConnector(connId)) throw notFound(`connector not found: ${connId}`);
      sendJson(res, 200, { ok: true, accounts: connectors.listAccounts(connId) });
      return true;
    }
    if (method === 'POST') {
      const body = (await readJson(req, 64 * 1024)) as Record<string, unknown>;
      const account = connectors.addAccount(connId, body as Parameters<ConnectorsManager['addAccount']>[1]);
      sendJson(res, 201, { ok: true, account });
      return true;
    }
  }

  // /:id/tools/:tool/toggle
  const toolToggleMatch = /^\/([^/]+)\/tools\/([^/]+)\/toggle$/.exec(subPath);
  if (toolToggleMatch && method === 'POST') {
    const connId = decodeURIComponent(toolToggleMatch[1]!);
    const toolName = decodeURIComponent(toolToggleMatch[2]!);
    const body = (await readJson(req, 16 * 1024)) as Record<string, unknown>;
    const disabled = body.disabled !== undefined ? Boolean(body.disabled) : body.enabled === false;
    const connector = connectors.toggleToolDisabled(connId, toolName, disabled);
    sendJson(res, 200, { ok: true, connector });
    return true;
  }

  // /:id/test
  const testMatch = /^\/([^/]+)\/test$/.exec(subPath);
  if (testMatch && method === 'POST') {
    const connId = decodeURIComponent(testMatch[1]!);
    await readJson(req, 16 * 1024);
    const result = await connectors.testConnector(connId);
    sendJson(res, 200, result);
    return true;
  }

  // /:id/export
  const exportOneMatch = /^\/([^/]+)\/export$/.exec(subPath);
  if (exportOneMatch && method === 'GET') {
    const connId = decodeURIComponent(exportOneMatch[1]!);
    if (!connectors.getConnector(connId)) throw notFound(`connector not found: ${connId}`);
    sendJson(res, 200, connectors.exportPackage(connId));
    return true;
  }

  // /:id
  const singleMatch = /^\/([^/]+)$/.exec(subPath);
  if (singleMatch) {
    const connId = decodeURIComponent(singleMatch[1]!);
    if (method === 'GET') {
      const connector = connectors.getConnector(connId);
      if (!connector) throw notFound(`connector not found: ${connId}`);
      sendJson(res, 200, { ok: true, connector });
      return true;
    }
    if (method === 'PUT' || method === 'PATCH') {
      const body = (await readJson(req, 256 * 1024)) as Record<string, unknown>;
      const connector = connectors.updateConnector(
        connId,
        body as Parameters<ConnectorsManager['updateConnector']>[1],
      );
      sendJson(res, 200, { ok: true, connector });
      return true;
    }
    if (method === 'DELETE') {
      const deleted = connectors.deleteConnector(connId);
      if (!deleted) throw notFound(`connector not found: ${connId}`);
      sendJson(res, 200, { ok: true, id: connId });
      return true;
    }
    throw badRequest(`unsupported method ${method} on ${url.pathname}`);
  }

  return false;
}
