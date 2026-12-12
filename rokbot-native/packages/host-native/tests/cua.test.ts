import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HostHttpClient, normaliseTranscript } from '@rokbot/protocol';
import { createHostServer, type HostServer } from '../src/server/app.js';
import { uuid } from '../src/util/ids.js';
import { makeDemoPng } from '../src/util/png.js';

describe('Desktop CUA Relay, Pre-seeded cua-driver Plugin & Agent Kernel CUA Flow', () => {
  let tmpDir: string;
  let server: HostServer;
  let token: string;
  let client: HostHttpClient;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-cua-'));
    server = createHostServer({ dataDir: tmpDir, port: 0, forceDemoLlm: true });
    server.auth.setupFirstRun({ username: 'admin', password: 'password123' });
    await server.start(false);
    const paired = server.auth.pair(
      { deviceName: 'Desktop', platform: 'desktop', clientDeviceId: 'desk-1', password: 'password123' },
      server.url,
    );
    token = paired.token;
    client = new HostHttpClient({ baseUrl: server.url, token });
  });

  afterEach(async () => {
    await server.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pre-seeds cua-driver plugin as enabled=1 with CUA capabilities and registers desktop computer', async () => {
    const plugRes = await fetch(`${server.url}/local/plugins`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(plugRes.status).toBe(200);
    const plugJson = (await plugRes.json()) as {
      ok: boolean;
      machines: { plugins: { id: string; name: string; enabled: boolean; capabilities: string[] }[] }[];
    };
    const cua = plugJson.machines[0]!.plugins.find((p) => p.id === 'cua-driver');
    expect(cua).toBeTruthy();
    expect(cua!.enabled).toBe(true);
    expect(cua!.name).toBe('CUA 图形驱动 / CUA GUI Driver');
    expect(cua!.capabilities).toEqual(['cua', 'screen', 'input', 'accessibility']);

    const regRes = await fetch(`${server.url}/local/computers/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'macbook-pro-1',
        label: 'MacBook Pro',
        hostname: 'mbp.local',
        platform: 'darwin',
        arch: 'arm64',
        cuaEnabled: true,
        displays: [{ id: 'disp-1', name: 'Built-in Retina', width: 2560, height: 1600, scaleFactor: 2, isPrimary: true }],
        permissions: { accessibility: 'granted', screenRecording: 'granted', platform: 'darwin', canPrompt: true },
      }),
    });
    expect(regRes.status).toBe(201);

    const listRes = await fetch(`${server.url}/local/computers`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listJson = (await listRes.json()) as {
      computers: { id: string; cuaEnabled: boolean; tools: { name: string }[]; permissions: { screenRecording: string } }[];
    };
    const mac = listJson.computers.find((c) => c.id === 'macbook-pro-1');
    expect(mac).toBeTruthy();
    expect(mac!.cuaEnabled).toBe(true);
    expect(mac!.permissions.screenRecording).toBe('granted');
    expect(mac!.tools.length).toBe(13);
  });

  it('relays CUA commands to polling desktop via promise-backed queue and handles timeout', async () => {
    await fetch(`${server.url}/local/computers/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'desk-cua', label: 'Studio Mac', platform: 'darwin', cuaEnabled: true }),
    });

    // 1. Timeout when desktop does not respond
    const timeoutRes = await fetch(`${server.url}/local/computers/desk-cua/cua`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'displays', timeoutMs: 80 }),
    });
    const timeoutJson = (await timeoutRes.json()) as { ok: boolean; error: string };
    expect(timeoutJson.ok).toBe(false);
    expect(timeoutJson.error).toMatch(/timed out/i);

    // 2. Real round-trip via /local/plugins/desk-cua/cua-driver/command -> /pending -> /result
    const pngB64 = makeDemoPng(120, 80).toString('base64');
    const cmdPromise = fetch(`${server.url}/local/plugins/desk-cua/cua-driver/command`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ command: 'cua_screenshot', args: { format: 'png' }, timeoutMs: 5000 }),
    });

    // Wait briefly then poll pending
    await new Promise((r) => setTimeout(r, 40));
    const pendRes = await fetch(`${server.url}/local/computers/desk-cua/cua/pending`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const pendJson = (await pendRes.json()) as { commands: { requestId: string; action: string }[] };
    expect(pendJson.commands.length).toBe(1);
    const cmd = pendJson.commands[0]!;
    expect(cmd.action).toBe('screenshot');

    const submitRes = await fetch(`${server.url}/local/computers/desk-cua/cua/result`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: cmd.requestId,
        result: { ok: true, action: 'screenshot', screenshotBase64: pngB64, mimeType: 'image/png', width: 120, height: 80 },
      }),
    });
    expect(submitRes.status).toBe(200);

    const cmdRes = await cmdPromise;
    const cmdJson = (await cmdRes.json()) as { ok: boolean; data: { result: { ok: boolean; screenshotBase64: string } } };
    expect(cmdJson.ok).toBe(true);
    expect(cmdJson.data.result.screenshotBase64).toBe(pngB64);
  });

  it('wires plg_cua_driver_* into Agent Kernel with ask->approve->relay->screenshot attachment flow', async () => {
    await fetch(`${server.url}/local/computers/register`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'desk-kernel', label: 'Kernel Mac', platform: 'darwin', cuaEnabled: true }),
    });

    // Prompt triggers Demo LLM CUA screenshot tool -> pauses with awaitingUserResponse
    await client.sendPrompt({ agentId: 'main', clientNonce: uuid(), prompt: '请帮我控制桌面截屏' });
    await server.kernel.drainAgent('main');

    const norm = normaliseTranscript((await client.getAgentTranscriptTail({ id: 'main' })).entries);
    const apr = norm.find((e) => e.kind === 'approval' && (e as { status: string }).status === 'pending') as { id: string; toolName?: string };
    expect(apr).toBeTruthy();
    expect(apr.toolName).toBe('plg_cua_driver_cua_screenshot');

    // Start desktop poll responder in background while approving
    const pngB64 = makeDemoPng(160, 100).toString('base64');
    const poller = (async () => {
      for (let i = 0; i < 40; i++) {
        const pRes = await fetch(`${server.url}/local/computers/desk-kernel/cua/pending`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const pJson = (await pRes.json()) as { commands: { requestId: string }[] };
        if (pJson.commands.length > 0) {
          await fetch(`${server.url}/local/computers/desk-kernel/cua/result`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requestId: pJson.commands[0]!.requestId,
              result: { ok: true, action: 'cua_screenshot', screenshotBase64: pngB64, mimeType: 'image/png', width: 160, height: 100 },
            }),
          });
          return;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    })();

    await client.resolveApproval({
      agentId: 'main',
      entryId: apr.id,
      approvalType: 'local-tool-permission',
      decision: 'allow',
    });
    await poller;

    const tail = (await client.getAgentTranscriptTail({ id: 'main' })).entries;
    const imgCard = tail.find(
      (e) => e.kind === 'send-message' && (e as { message?: { type?: string } }).message?.type === 'image',
    ) as { message: { attachments: { path: string; mimeType: string }[] } };
    expect(imgCard).toBeTruthy();
    const imgData = await client.readAttachmentImage(imgCard.message.attachments[0]!.path);
    expect(imgData.dataUrl).toBe(`data:image/png;base64,${pngB64}`);
  });
});
