// Real Docker smoke test for TenantBoxManager (stage E, per-user boxes).
//
// Unlike tenant-boxes.test.mjs (a fake docker runner), this drives the real Docker daemon: it
// launches two users' boxes through TenantBoxManager, then inspects the running containers to
// confirm each is limited to its own bridge network and its own memory cap. Skipped when Docker is
// not reachable or the box image is not present locally, so it never pulls images in CI.
//
// The image defaults to ROKBOT_TEST_BOX_IMAGE, then rokbot-box-input:7891cb0 (this repo's local box
// input image), then node:22-alpine. Only a locally present image is used; nothing is pulled.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { TenantBoxManager } from '../deploy/tenant-box-manager.mjs';

function dockerOk() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore', timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

function pickImage() {
  const candidates = [process.env.ROKBOT_TEST_BOX_IMAGE, 'rokbot-box-input:7891cb0', 'node:22-alpine'].filter(Boolean);
  for (const image of candidates) {
    try {
      execFileSync('docker', ['image', 'inspect', image], { stdio: 'ignore', timeout: 8000 });
      return image;
    } catch { /* not present locally */ }
  }
  return null;
}

const DOCKER = dockerOk();
const IMAGE = DOCKER ? pickImage() : null;
const skip = !DOCKER ? 'Docker is not available' : !IMAGE ? 'no local box image to launch' : false;

test('two users get running boxes on separate networks with their own memory caps', { skip }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'rokbot-box-docker-'));
  const suffix = `${process.pid}-${Date.now()}`;
  const containerPrefix = `rbprobe-box-${suffix}`;
  const networkPrefix = `rbprobe-net-${suffix}`;
  const manager = new TenantBoxManager({
    tenants: null,
    boxImage: IMAGE,
    containerPrefix,
    networkPrefix,
    // Small caps so this is cheap; memoryMb is what the inspect assertion checks.
    // The manager reads quotas from the tenant store, which is absent here, so it falls back to
    // the 2c4g default; we assert against that default.
  });
  t.after(async () => {
    await manager.stopBox('alice', { removeNetwork: true }).catch(() => {});
    await manager.stopBox('bob', { removeNetwork: true }).catch(() => {});
    await rm(dataDir, { recursive: true, force: true }).catch(() => {});
  });

  const alice = await manager.ensureBox('alice');
  const bob = await manager.ensureBox('bob');
  assert.equal(alice.state, 'running');
  assert.equal(bob.state, 'running');

  const inspect = (name) =>
    JSON.parse(execFileSync('docker', ['inspect', name], { encoding: 'utf8', timeout: 8000 }))[0];

  const a = inspect(`${containerPrefix}-alice`);
  const b = inspect(`${containerPrefix}-bob`);
  // Each is running.
  assert.equal(a.State.Running, true);
  assert.equal(b.State.Running, true);
  // Each joins only its own bridge network, and the two differ.
  const aNets = Object.keys(a.NetworkSettings.Networks);
  const bNets = Object.keys(b.NetworkSettings.Networks);
  assert.deepEqual(aNets, [`${networkPrefix}-alice`]);
  assert.deepEqual(bNets, [`${networkPrefix}-bob`]);
  assert.notEqual(aNets[0], bNets[0]);
  // The default 2c4g quota is applied: 4096 MiB = 4294967296 bytes.
  assert.equal(a.HostConfig.Memory, 4 * 1024 * 1024 * 1024);
  assert.equal(b.HostConfig.Memory, 4 * 1024 * 1024 * 1024);
  assert.equal(a.HostConfig.NanoCpus, 2 * 1e9);
  // The labels carry the user, for cleanup and quota bookkeeping.
  assert.equal(a.Config.Labels['rokbot.user'], 'alice');
  assert.equal(b.Config.Labels['rokbot.user'], 'bob');

  // Stop removes the containers and their networks.
  await manager.stopBox('alice', { removeNetwork: true });
  await manager.stopBox('bob', { removeNetwork: true });
  for (const name of [`${containerPrefix}-alice`, `${containerPrefix}-bob`]) {
    assert.throws(() => execFileSync('docker', ['inspect', name], { stdio: 'ignore', timeout: 8000 }));
  }
});
