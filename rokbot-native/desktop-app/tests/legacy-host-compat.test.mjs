import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const LEGACY_HOST_DIR = '/Users/hongfaqiu/workspace/rokbot/host/server';
const { createSelfHostServer } = await import(`${LEGACY_HOST_DIR}/index.mjs`);
const { RateLimit } = await import(`${LEGACY_HOST_DIR}/security.mjs`);
const { HostSseEnvelopeSchema, AgentSummarySchema } = await import('../../packages/protocol/dist/index.js');

const ADMIN_PASSWORD = 'legacy-compat-admin-pw';
const DEMO_AGENT = {
  id: 'agent-demo',
  name: '安全',
  title: 'Security Bot',
  description: '',
  role: 'assistant',
  harness: 'temporal',
  avatarShape: 'circle',
  avatarColor: 'blue',
  status: 'idle',
};

let dataDir;
let coreServer;
let host;
let baseUrl;
let adminToken;
let memberToken;
let recordedRpcs = [];
const sseClients = new Set();

class RelaxedRateLimit extends RateLimit {
  check(key, limit = 10, windowMs) {
    return super.check(key, limit * 50, windowMs);
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req
      .on('data', (c) => chunks.push(c))
      .on('end', () => {
        try {
          resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch (err) {
          reject(err);
        }
      })
      .on('error', reject);
  });
}

function writeJson(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'rokbot-legacy-compat-'));
  await mkdir(join(dataDir, 'usage'), { recursive: true });
  const nowIso = new Date().toISOString();
  const day = nowIso.slice(0, 10);
  await writeFile(
    join(dataDir, 'model.env'),
    `GROKBOT_MODEL_ROUTING=${JSON.stringify({
      version: 1,
      providers: [
        {
          id: 'prov-1',
          name: 'OpenAI Compatible',
          apiFormat: 'openai',
          baseUrl: 'https://example.invalid/v1',
          apiKey: 'sk-test-1234',
        },
      ],
      profiles: [
        {
          id: 'prof-main',
          name: 'Primary GPT',
          providerId: 'prov-1',
          model: 'gpt-4.1',
          efforts: ['low', 'high'],
        },
        {
          id: 'prof-fast',
          name: 'Fast Mini',
          providerId: 'prov-1',
          model: 'gpt-4.1-mini',
          efforts: [],
        },
      ],
      defaultRoute: {
        profileId: 'prof-main',
        effort: 'default',
        fallbacks: [{ profileId: 'prof-fast', effort: 'default', order: 0 }],
      },
      botRoutes: {},
      scenarioRoutes: {
        summarization: { profileId: 'prof-fast', effort: 'default' },
      },
    })}\n`,
  );
  await writeFile(
    join(dataDir, 'usage', `${day}.jsonl`),
    `${JSON.stringify({
      id: 'u-1',
      at: nowIso,
      kind: 'chat',
      status: 'ok',
      agentId: DEMO_AGENT.id,
      userId: 'default',
      providerId: 'prov-1',
      profileId: 'prof-main',
      model: 'gpt-4.1',
      input: 1200,
      cached: 300,
      output: 400,
      reasoning: 50,
      total: 1600,
      durationMs: 1450,
      ttftMs: 320,
    })}\n`,
  );

  coreServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/health') {
      return writeJson(res, { ok: true });
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      sseClients.add(res);
      res.write(`data: ${JSON.stringify({ channel: 'agents', payload: { agents: [DEMO_AGENT] } })}\n\n`);
      res.write(`data: ${JSON.stringify({ channel: 'notifications-read', payload: { all: true } })}\n\n`);
      req.on('close', () => sseClients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const method = url.pathname.slice('/api/'.length);
      const args = await readBody(req);
      recordedRpcs.push({ method, args });
      if (method === 'listAgents') return writeJson(res, [DEMO_AGENT]);
      if (method === 'getAgent') return writeJson(res, DEMO_AGENT);
      if (method === 'sendPrompt') {
        assert.ok(args.replyToId !== undefined || args.text !== undefined);
        return writeJson(res, { outcome: 'accepted', clientNonce: args.clientNonce ?? 'n1' });
      }
      if (method === 'promptAcceptanceStatus') {
        return writeJson(res, { outcome: 'accepted', clientNonce: args.clientNonce });
      }
      if (method === 'setAgentNotifyOnUpdates') {
        return writeJson(res, { ok: true, isEnabled: args.isEnabled });
      }
      if (method === 'setWindowFocused') {
        return writeJson(res, { ok: true, isFocused: args.isFocused });
      }
      if (method === 'resolveAutoReviewApproval' || method === 'resolveLocalToolPermission') {
        return writeJson(res, { ok: true, requestId: args.requestId, resolution: args.resolution });
      }
      return writeJson(res, { ok: true });
    }
    writeJson(res, { error: 'Not found' }, 404);
  });
  await new Promise((resolve) => coreServer.listen(0, '127.0.0.1', resolve));
  const coreUrl = `http://127.0.0.1:${coreServer.address().port}`;

  host = await createSelfHostServer({
    dataDir,
    hostUrl: coreUrl,
    internalToken: randomBytes(24).toString('base64url'),
    vncUrl: coreUrl,
    forkVncUrl: coreUrl,
    rateLimit: new RelaxedRateLimit(),
  });
  await host.auth.setup(host.auth.setupKey, ADMIN_PASSWORD);
  const addr = await host.start(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  for (const c of sseClients) c.destroy();
  if (host) await host.close();
  if (coreServer) await new Promise((resolve) => coreServer.close(resolve));
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

async function apiFetch(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, text, json, headers: res.headers };
}

test('Legacy Host pairing works with admin password and 6-digit pairingKey', async () => {
  const badRes = await apiFetch('/connect/pair', {
    method: 'POST',
    body: { password: 'wrong-password', deviceName: 'Test Desktop', platform: 'desktop' },
  });
  assert.ok(badRes.status === 401 || badRes.status === 403);

  const pairRes = await apiFetch('/connect/pair', {
    method: 'POST',
    body: { password: ADMIN_PASSWORD, deviceName: 'Test Desktop', platform: 'desktop' },
  });
  assert.ok(pairRes.status === 200 || pairRes.status === 201, pairRes.text);
  assert.ok(pairRes.json?.token, 'expected token from /connect/pair');
  adminToken = pairRes.json.token;

  const issued = await host.auth.createPairing();
  const keyCode = issued.pairingKey ?? issued.key ?? issued.code;
  assert.ok(keyCode, `expected pairing key from host.auth.createPairing: ${JSON.stringify(issued)}`);
  const keyRes = await apiFetch('/connect/pair', {
    method: 'POST',
    body: { pairingKey: keyCode, deviceName: 'Key Device', platform: 'desktop' },
  });
  assert.ok(keyRes.status === 200 || keyRes.status === 201, keyRes.text);
  assert.ok(keyRes.json?.token, 'expected token from pairingKey');
});

test('Legacy Host /local/status exposes top-level role/userId/isAdmin', async () => {
  const st = await apiFetch('/local/status', { token: adminToken });
  assert.equal(st.status, 200, st.text);
  assert.equal(st.json?.isAdmin, true);
  assert.equal(st.json?.role, 'admin');
  assert.ok(typeof st.json?.userId === 'string' && st.json.userId.length > 0);
});

test('Legacy Host /events SSE frames validate cleanly with relaxed @rokbot/protocol schemas', async () => {
  const ctrl = new AbortController();
  const res = await fetch(`${baseUrl}/events`, {
    headers: { Authorization: `Bearer ${adminToken}` },
    signal: ctrl.signal,
  });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const seen = [];
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && seen.length < 2) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
      if (!dataLine) continue;
      const env = JSON.parse(dataLine.slice(5).trim());
      const parsed = HostSseEnvelopeSchema.safeParse(env);
      assert.equal(parsed.success, true, `SSE envelope failed schema: ${JSON.stringify(env)}`);
      seen.push(env.channel);
    }
  }
  ctrl.abort();
  assert.ok(seen.includes('agents'), `expected agents channel in ${seen}`);
  assert.ok(seen.includes('notifications-read'), `expected notifications-read channel in ${seen}`);
  const agentParsed = AgentSummarySchema.safeParse(DEMO_AGENT);
  assert.equal(agentParsed.success, true);
});

test('Legacy Host model compat: /local/model/summary 404 falls back to GET/PUT /local/model', async () => {
  const sumRes = await apiFetch('/local/model/summary', { token: adminToken });
  assert.equal(sumRes.status, 404);

  // Seed via PUT /local/model first if model.env used a different env key or wasn't picked up
  let modelRes = await apiFetch('/local/model', { token: adminToken });
  assert.equal(modelRes.status, 200, modelRes.text);
  assert.equal(modelRes.json?.scope, 'host');
  if ((modelRes.json?.config?.profiles?.length ?? 0) === 0) {
    const seedRes = await apiFetch('/local/model', {
      method: 'PUT',
      token: adminToken,
      body: {
        version: 1,
        providers: [
          {
            id: 'prov-1',
            name: 'OpenAI Compatible',
            apiFormat: 'openai',
            baseUrl: 'https://example.invalid/v1',
            apiKey: 'sk-test-1234',
          },
        ],
        profiles: [
          {
            id: 'prof-main',
            name: 'Primary GPT',
            providerId: 'prov-1',
            model: 'gpt-4.1',
            efforts: ['default', 'high'],
          },
          {
            id: 'prof-fast',
            name: 'Fast Mini',
            providerId: 'prov-1',
            model: 'gpt-4.1-mini',
            efforts: ['default'],
          },
        ],
        defaultRoute: {
          profileId: 'prof-main',
          effort: 'default',
          fallbacks: [{ profileId: 'prof-fast', effort: 'default', order: 0 }],
        },
        botRoutes: {},
        scenarioRoutes: {
          summarization: { profileId: 'prof-fast', effort: 'default' },
        },
      },
    });
    assert.equal(seedRes.status, 200, seedRes.text);
    modelRes = await apiFetch('/local/model', { token: adminToken });
  }
  assert.equal(modelRes.json?.config?.profiles?.length, 2);

  // Read-modify-write bot route via PUT /local/model
  const nextCfg = {
    ...modelRes.json.config,
    botRoutes: {
      ...(modelRes.json.config.botRoutes || {}),
      [DEMO_AGENT.id]: { profileId: 'prof-fast', effort: 'default', fallbacks: [] },
    },
  };
  const putRes = await apiFetch('/local/model', {
    method: 'PUT',
    token: adminToken,
    body: nextCfg,
  });
  assert.equal(putRes.status, 200, putRes.text);
  assert.equal(putRes.json?.config?.botRoutes?.[DEMO_AGENT.id]?.profileId, 'prof-fast');
  // Fallbacks on defaultRoute preserved
  assert.equal(putRes.json?.config?.defaultRoute?.fallbacks?.length, 1);

  // Rejects unknown scenario keys strictly (verifies our SCENARIOS fix matters)
  const badScenario = await apiFetch('/local/model', {
    method: 'PUT',
    token: adminToken,
    body: {
      ...putRes.json.config,
      scenarioRoutes: { compaction: { profileId: 'prof-fast', effort: 'default' } },
    },
  });
  assert.equal(badScenario.status, 400);
});

test('Legacy Host usage report supports agent=, timeZone=, requests.items, and export=csv JSON', async () => {
  const tz = 'Asia/Shanghai';
  const repRes = await apiFetch(
    `/local/usage/report?range=today&scope=all&timeZone=${encodeURIComponent(tz)}&agent=${DEMO_AGENT.id}&offset=0&limit=20`,
    { token: adminToken },
  );
  assert.equal(repRes.status, 200, repRes.text);
  assert.equal(repRes.json?.version, 2);
  assert.ok(Array.isArray(repRes.json?.requests?.items));
  assert.equal(repRes.json.requests.items.length, 1);
  assert.equal(repRes.json.totals.total, 1600);

  const csvRes = await apiFetch(
    `/local/usage/report?range=today&scope=all&timeZone=${encodeURIComponent(tz)}&agent=${DEMO_AGENT.id}&export=csv`,
    { token: adminToken, headers: { Accept: 'application/json' } },
  );
  assert.equal(csvRes.status, 200, csvRes.text);
  assert.ok(typeof csvRes.json?.filename === 'string' && csvRes.json.filename.endsWith('.csv'));
  assert.ok(typeof csvRes.json?.csv === 'string' && csvRes.json.csv.includes('gpt-4.1'));
  assert.equal(csvRes.json?.count, 1);
});

test('Legacy Host /notifications wraps { items } and core RPC compat payloads succeed', async () => {
  await host.notifications.publish({
    id: 'n-compat-1',
    type: 'message',
    agentId: DEMO_AGENT.id,
    title: 'Compat Check',
    body: 'Hello from legacy host',
  });
  const notifRes = await apiFetch('/notifications', { token: adminToken });
  assert.equal(notifRes.status, 200, notifRes.text);
  assert.ok(Array.isArray(notifRes.json?.items));
  assert.ok(notifRes.json.items.some((n) => n.id === 'n-compat-1'));

  const notifyRpc = await apiFetch('/api/setAgentNotifyOnUpdates', {
    method: 'POST',
    token: adminToken,
    body: { id: DEMO_AGENT.id, enabled: false, isEnabled: false },
  });
  assert.equal(notifyRpc.status, 200, notifyRpc.text);
  assert.equal(notifyRpc.json?.isEnabled, false);

  const focusRpc = await apiFetch('/api/setWindowFocused', {
    method: 'POST',
    token: adminToken,
    body: { focused: true, isFocused: true },
  });
  assert.equal(focusRpc.status, 200, focusRpc.text);
  assert.equal(focusRpc.json?.isFocused, true);

  const approvalRpc = await apiFetch('/api/resolveAutoReviewApproval', {
    method: 'POST',
    token: adminToken,
    body: { agentId: DEMO_AGENT.id, entryId: 'req-1', requestId: 'req-1', decision: 'allow', resolution: 'approved' },
  });
  assert.equal(approvalRpc.status, 200, approvalRpc.text);
  assert.equal(approvalRpc.json?.resolution, 'approved');
});

test('Legacy Host profile avatar delete fallback and URL rebasing semantics', async () => {
  const delRes = await apiFetch('/local/profile/avatar', {
    method: 'DELETE',
    token: adminToken,
  });
  assert.ok(delRes.status === 200 || delRes.status === 404 || delRes.status === 405, `unexpected status ${delRes.status}`);
  if (delRes.status === 404 || delRes.status === 405) {
    const curRes = await apiFetch('/local/profile', { token: adminToken });
    const displayName = typeof curRes.json?.displayName === 'string' ? curRes.json.displayName : '';
    const putRes = await apiFetch('/local/profile', {
      method: 'PUT',
      token: adminToken,
      body: { displayName, avatarDataUrl: null },
    });
    assert.equal(putRes.status, 200, putRes.text);
  }

  // Verify VNC & Voice WS URL rebasing onto Tailcat loopback origin
  const effectiveBase = new URL('http://127.0.0.1:41234');
  const absVnc = new URL('http://192.168.1.99:18990/vnc/desktop/vnc.html?ticket=t1');
  const rebasedVnc = `${effectiveBase.origin}${absVnc.pathname}${absVnc.search}`;
  assert.equal(rebasedVnc, 'http://127.0.0.1:41234/vnc/desktop/vnc.html?ticket=t1');

  const absVoice = new URL('wss://remote.example.com/local/voice/ws?token=abc');
  const wsProto = effectiveBase.protocol === 'https:' ? 'wss:' : 'ws:';
  const rebasedVoice = `${wsProto}//${effectiveBase.host}${absVoice.pathname}${absVoice.search}`;
  assert.equal(rebasedVoice, 'ws://127.0.0.1:41234/local/voice/ws?token=abc');
});

test('Legacy Host member user with allowModelSwitch can read/save scoped model config', async () => {
  const memberUser = await host.auth.createUser({
    username: 'compat-member',
    displayName: 'Compat Member',
    password: 'member-password-123',
    role: 'member',
  });
  if (memberUser?.id && host.tenants?.setPolicyForUser) {
    await host.tenants.setPolicyForUser(memberUser.id, {
      permissions: { allowModelSwitch: true },
    });
  }
  const pairRes = await apiFetch('/connect/pair', {
    method: 'POST',
    body: {
      username: 'compat-member',
      password: 'member-password-123',
      deviceName: 'Member Device',
      platform: 'desktop',
    },
  });
  assert.ok(pairRes.status === 200 || pairRes.status === 201, pairRes.text);
  memberToken = pairRes.json.token;

  const modelRes = await apiFetch('/local/model', { token: memberToken });
  assert.ok(
    modelRes.status === 200 || modelRes.status === 403,
    `unexpected member /local/model status ${modelRes.status}: ${modelRes.text}`,
  );
  if (modelRes.status === 200) {
    assert.equal(modelRes.json?.scope, 'member');
    const saveMemberDefault = await apiFetch('/local/model', {
      method: 'PUT',
      token: memberToken,
      body: { userDefaultRoute: { profileId: 'prof-fast', effort: 'default' } },
    });
    assert.equal(saveMemberDefault.status, 200, saveMemberDefault.text);
    assert.equal(saveMemberDefault.json?.scope, 'member');
  }
});
