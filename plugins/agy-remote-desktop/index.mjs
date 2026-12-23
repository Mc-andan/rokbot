import { readFile } from 'node:fs/promises';
import { networkInterfaces, homedir } from 'node:os';
import path from 'node:path';

const DEFAULT_PROXY_URL = 'http://127.0.0.1:55999';
const FIXED_DOMAIN_ORIGIN = 'https://agy.cosfoc.cn';
const KEY_FILE_RELATIVE = path.join('workspace', 'agy-remote', 'fixed-domain-key.txt');

function getProxyBaseUrl() {
  const override = process.env.AGY_REMOTE_PROXY_URL?.trim();
  if (override) {
    try {
      const u = new URL(override);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {}
  }
  return DEFAULT_PROXY_URL;
}

function detectLanIp() {
  try {
    const ifaces = networkInterfaces();
    for (const entries of Object.values(ifaces)) {
      for (const info of entries ?? []) {
        if (!info || info.internal || info.family !== 'IPv4') continue;
        if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address)) {
          return info.address;
        }
      }
    }
  } catch {}
  return null;
}

async function readFixedDomainKey() {
  try {
    const keyPath = path.join(homedir(), KEY_FILE_RELATIVE);
    const raw = await readFile(keyPath, 'utf8');
    const trimmed = raw.trim();
    return trimmed && /^[A-Za-z0-9._-]+$/.test(trimmed) ? trimmed : null;
  } catch {
    return null;
  }
}

async function fetchJson(url, options = {}, timeoutMs = 2500) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'application/json',
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

async function getStatusSnapshot() {
  const baseUrl = getProxyBaseUrl();
  const hasFixedKey = Boolean(await readFixedDomainKey());
  const lanIp = detectLanIp();
  const lanUrl = lanIp ? `http://${lanIp}:55999/` : null;
  try {
    const data = await fetchJson(`${baseUrl}/__agy_health`, {}, 2000);
    return {
      online: true,
      hubOnline: Boolean(data?.hubOnline),
      hubPid: typeof data?.hubPid === 'number' ? data.hubPid : null,
      runningCount: typeof data?.runningCount === 'number' ? data.runningCount : 0,
      caffeinate: {
        enabled: Boolean(data?.caffeinate?.enabled),
        pid: typeof data?.caffeinate?.pid === 'number' ? data.caffeinate.pid : null,
        since: typeof data?.caffeinate?.since === 'number' ? data.caffeinate.since : null,
      },
      version: data?.version ? String(data.version) : null,
      localUrl: `${baseUrl}/`,
      lanUrl,
      hasFixedKey,
    };
  } catch (err) {
    return {
      online: false,
      hubOnline: false,
      hubPid: null,
      runningCount: 0,
      caffeinate: { enabled: false, pid: null, since: null },
      version: null,
      localUrl: `${baseUrl}/`,
      lanUrl,
      hasFixedKey,
      error: err?.message || 'AGY Remote proxy is unreachable',
    };
  }
}

export default function createAgyRemotePlugin(ctx) {
  const defineTool = ctx?.sdk?.defineTool ?? (spec => spec);
  const tools = [
    defineTool({
      name: 'status',
      description: 'Inspect the local AGY Remote proxy status, desktop hub state, and anti-sleep status.',
      inputSchema: { type: 'object', properties: {} },
    }),
    defineTool({
      name: 'ports',
      description: 'List local LAN HTTP ports discovered by AGY Remote.',
      inputSchema: { type: 'object', properties: {} },
    }),
  ];

  return {
    tools,
    getTools() {
      return tools;
    },
    getStatus() {
      return {
        available: true,
        thirdParty: true,
        proxyUrl: getProxyBaseUrl(),
      };
    },
    async call(request) {
      const toolId = request?.toolId;
      try {
        if (toolId === 'status' || request?.namespacedToolId === 'plg_agy_remote_status') {
          const snap = await getStatusSnapshot();
          return {
            status: 'done',
            outputJson: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(snap) }] }),
          };
        }
        if (toolId === 'ports' || request?.namespacedToolId === 'plg_agy_remote_ports') {
          const data = await fetchJson(`${getProxyBaseUrl()}/__agy_lan/ports`, {}, 4000);
          return {
            status: 'done',
            outputJson: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(data) }] }),
          };
        }
        return { status: 'failed', error: `Unknown tool: ${toolId}` };
      } catch (err) {
        return { status: 'failed', error: err?.message || String(err) };
      }
    },
    async handleCommand(command, args = {}) {
      const baseUrl = getProxyBaseUrl();
      if (command === 'status') {
        return getStatusSnapshot();
      }
      if (command === 'ports') {
        try {
          const data = await fetchJson(`${baseUrl}/__agy_lan/ports`, {}, 4000);
          return { ok: true, ports: Array.isArray(data?.ports) ? data.ports : [] };
        } catch (err) {
          return { ok: false, ports: [], error: err?.message || 'Unable to discover ports' };
        }
      }
      if (command === 'caffeinate') {
        const enabled = Boolean(args?.enabled);
        const data = await fetchJson(`${baseUrl}/__agy_caffeinate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ enabled }),
        }, 3000);
        return { ok: true, caffeinate: data };
      }
      if (command === 'testPush') {
        const data = await fetchJson(`${baseUrl}/__agy_push/test`, {
          method: 'POST',
        }, 4000);
        return { ok: Boolean(data?.ok ?? true), result: data?.result ?? data };
      }
      if (command === 'openInfo') {
        const key = await readFixedDomainKey();
        const lanIp = detectLanIp();
        return {
          ok: true,
          hasFixedKey: Boolean(key),
          publicUrl: key ? `${FIXED_DOMAIN_ORIGIN}/?k=${encodeURIComponent(key)}` : null,
          localUrl: `${baseUrl}/`,
          lanUrl: lanIp ? `http://${lanIp}:55999/` : null,
        };
      }
      throw new Error(`Unknown command: ${command}`);
    },
  };
}
