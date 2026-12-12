import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHostServer, type HostServer } from '../src/server/app.js';

describe('Auth, Pairing, Cookies, CSRF, and Roles', () => {
  let tmpDir: string;
  let server: HostServer;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-auth-'));
    server = createHostServer({ dataDir: tmpDir, port: 0, forceDemoLlm: true });
    await server.start(false);
  });

  afterEach(async () => {
    await server.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('runs first-run setup, enforces admin CSRF, pairs with 6-digit code & rotates token on re-pair', async () => {
    // 1. Uninitialized health
    const h0 = await fetch(`${server.url}/health`);
    expect(h0.status).toBe(200);
    expect(await h0.json()).toEqual({ ok: true, initialized: false });

    // 2. Setup without CSRF fails 403
    const badSetup = await fetch(`${server.url}/admin/api/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'secret-password' }),
    });
    expect(badSetup.status).toBe(403);

    // 3. Setup with CSRF succeeds and returns admin cookie
    const setupRes = await fetch(`${server.url}/admin/api/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-rokbot-csrf': '1' },
      body: JSON.stringify({ username: 'admin', displayName: 'Boss', password: 'secret-password' }),
    });
    expect(setupRes.status).toBe(201);
    const adminCookie = setupRes.headers.get('set-cookie')!.split(';')[0]!;
    expect(adminCookie).toContain('rokbot_admin=');

    const h1 = await fetch(`${server.url}/health`);
    expect(await h1.json()).toEqual({ ok: true, initialized: true });

    // 4. Create 6-digit pairing key (CSRF enforced)
    const pkNoCsrf = await fetch(`${server.url}/admin/api/pairing-keys`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(pkNoCsrf.status).toBe(403);

    const pkRes = await fetch(`${server.url}/admin/api/pairing-keys`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json', 'x-rokbot-csrf': '1' },
      body: '{}',
    });
    expect(pkRes.status).toBe(201);
    const pkJson = (await pkRes.json()) as { code: string; expiresAtMs: number };
    expect(pkJson.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    // 5. Pair Android (desktop + clientKind: android -> android), formatting dashes/lowercase
    const formattedCode = `${pkJson.code.slice(0, 3)}-${pkJson.code.slice(3)}`.toLowerCase();
    const pair1 = await fetch(`${server.url}/connect/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceName: 'Pixel 9',
        platform: 'desktop',
        clientKind: 'android',
        clientDeviceId: 'install-1',
        pairingKey: formattedCode,
      }),
    });
    expect(pair1.status).toBe(201);
    const p1 = (await pair1.json()) as { deviceId: string; token: string; user: { role: string } };
    expect(p1.token).toMatch(/^[A-Za-z0-9_-]{32,256}$/);
    expect(p1.user.role).toBe('admin');

    // One-time code cannot be reused
    const pairReuse = await fetch(`${server.url}/connect/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceName: 'Other',
        platform: 'ios',
        clientDeviceId: 'install-2',
        pairingKey: pkJson.code,
      }),
    });
    expect(pairReuse.status).toBe(401);

    // Check /connect/status shows android
    const st = await fetch(`${server.url}/connect/status`, {
      headers: { Authorization: `Bearer ${p1.token}` },
    });
    expect(st.status).toBe(200);
    expect((await st.json() as { platform: string }).platform).toBe('android');

    // Re-pair same install with password rotates token and reuses deviceId
    const pair2 = await fetch(`${server.url}/connect/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceName: 'Pixel 9 Pro',
        platform: 'desktop',
        clientKind: 'android',
        clientDeviceId: 'install-1',
        password: 'secret-password',
      }),
    });
    expect(pair2.status).toBe(201);
    const p2 = (await pair2.json()) as { deviceId: string; token: string };
    expect(p2.deviceId).toBe(p1.deviceId);
    expect(p2.token).not.toBe(p1.token);

    // Old token is now rejected
    const oldCall = await fetch(`${server.url}/connect/status`, {
      headers: { Authorization: `Bearer ${p1.token}` },
    });
    expect(oldCall.status).toBe(401);
  });

  it('supports web cookie auth with x-rokbot-web: 1 and enforces admin/member role boundaries', async () => {
    const admin = server.auth.setupFirstRun({ username: 'admin', password: 'admin-password' });
    const member = server.auth.createUser({ username: 'alice', password: 'alice-password', role: 'member' });

    // Web pairing sets HttpOnly SameSite=Strict cookie rokbot_web
    const webPair = await fetch(`${server.url}/connect/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceName: 'Browser',
        platform: 'web',
        clientKind: 'web',
        clientDeviceId: 'web-1',
        username: 'alice',
        password: 'alice-password',
      }),
    });
    expect(webPair.status).toBe(201);
    const setCookie = webPair.headers.get('set-cookie')!;
    expect(setCookie).toContain('rokbot_web=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    const webCookie = setCookie.split(';')[0]!;

    // GET /web/api/session works with cookie
    const sess = await fetch(`${server.url}/web/api/session`, { headers: { Cookie: webCookie } });
    expect((await sess.json() as { authenticated: boolean; user: { username: string } }).user.username).toBe('alice');

    // POST /api/listAgents via cookie WITHOUT x-rokbot-web: 1 -> 403
    const noWebHdr = await fetch(`${server.url}/api/listAgents`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(noWebHdr.status).toBe(403);

    // POST /api/listAgents via cookie WITH x-rokbot-web: 1 -> 200 (only member's bots)
    const withWebHdr = await fetch(`${server.url}/api/listAgents`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1', 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(withWebHdr.status).toBe(200);
    const aliceAgents = (await withWebHdr.json()) as { id: string }[];
    expect(aliceAgents.length).toBe(1);
    expect(aliceAgents.some((a) => a.id === 'main')).toBe(false); // 'main' belongs to admin

    // Member cannot read admin's 'main' bot -> 404
    const crossAgent = await fetch(`${server.url}/api/getAgent`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'main' }),
    });
    expect(crossAgent.status).toBe(404);

    // Member can write only user-scoped settings (pinnedAgentIds ignored/allowed vs global)
    const setRes = await fetch(`${server.url}/api/setHostSettings`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userTimeZone: 'America/New_York',
        localToolPermission: 'always', // global: ignored for member
      }),
    });
    expect(setRes.status).toBe(200);
    const updatedSettings = (await setRes.json()) as { userTimeZone: string; localToolPermission: string };
    expect(updatedSettings.userTimeZone).toBe('America/New_York');
    expect(updatedSettings.localToolPermission).toBe('ask'); // unchanged

    // Member cannot call /local/model without admin step-up
    const modelDenied = await fetch(`${server.url}/local/model`, { headers: { Cookie: webCookie } });
    expect(modelDenied.status).toBe(403);

    // Step-up header unlocks /local/model
    const modelOk = await fetch(`${server.url}/local/model`, {
      headers: { Cookie: webCookie, 'x-rokbot-admin-password': 'admin-password' },
    });
    expect(modelOk.status).toBe(200);

    // Host-only RPC localApplicationRpc returns 403
    const hostOnly = await fetch(`${server.url}/api/localApplicationRpc`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rokbot.context.overview' }),
    });
    expect(hostOnly.status).toBe(403);

    // Logout revokes web token
    const out = await fetch(`${server.url}/web/api/logout`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1' },
    });
    expect(out.status).toBe(200);
    const afterLogout = await fetch(`${server.url}/api/listAgents`, {
      method: 'POST',
      headers: { Cookie: webCookie, 'x-rokbot-web': '1', 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(afterLogout.status).toBe(401);
    void admin;
    void member;
  });
});
