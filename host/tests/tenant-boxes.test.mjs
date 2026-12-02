import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { TenantBoxManager } from "../deploy/tenant-box-manager.mjs";
import {
  BOX_QUOTA_PRESETS,
  PRIMARY_USER_ID,
  TenantStore,
  validateBoxConfig,
} from "../server/tenants.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HAS_SERVER_DEPS = existsSync(join(HERE, "../server/node_modules/ws"));

function fakeDocker() {
  const calls = [];
  const networks = new Set();
  const containers = new Map();
  const runner = async (args) => {
    calls.push([...args]);
    if (args[0] === "network" && args[1] === "inspect") {
      if (!networks.has(args[2])) throw new Error(`no such network: ${args[2]}`);
      return { stdout: "[]", stderr: "" };
    }
    if (args[0] === "network" && args[1] === "create") {
      networks.add(args[args.length - 1]);
      return { stdout: args[args.length - 1], stderr: "" };
    }
    if (args[0] === "network" && args[1] === "rm") {
      networks.delete(args[2]);
      return { stdout: args[2], stderr: "" };
    }
    if (args[0] === "run") {
      const name = args[args.indexOf("--name") + 1];
      containers.set(name, { args: [...args] });
      return { stdout: `cid-${name}`, stderr: "" };
    }
    if (args[0] === "rm") {
      const name = args[args.length - 1];
      containers.delete(name);
      return { stdout: name, stderr: "" };
    }
    return { stdout: "", stderr: "" };
  };
  return { calls, networks, containers, runner };
}

test("TenantStore persists per-user box quotas (2c4g default, 4c8g optional) and rejects custom images", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "rokbot-tenant-box-store-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const store = await new TenantStore(dataDir).load();
  const def = store.boxConfigForUser("u_alice");
  assert.equal(def.preset, "standard");
  assert.equal(def.cpus, 2);
  assert.equal(def.memoryMb, 4096);
  assert.equal(def.onDemand, true);
  assert.equal(def.enabled, true);

  const upgraded = await store.setBoxConfigForUser("u_alice", { preset: "high", idleStopMinutes: 45 });
  assert.equal(upgraded.preset, "high");
  assert.equal(upgraded.cpus, 4);
  assert.equal(upgraded.memoryMb, 8192);
  assert.equal(upgraded.idleStopMinutes, 45);

  // Explicit cpus/memoryMb pair works for allowed tiers only.
  const backToStd = await store.setBoxConfigForUser("u_alice", { cpus: 2, memoryMb: 4096 });
  assert.equal(backToStd.preset, "standard");

  assert.throws(() => validateBoxConfig({ cpus: 8, memoryMb: 16384 }), (e) => e.status === 400);
  assert.throws(() => validateBoxConfig({ cpus: 2, memoryMb: 8192 }), (e) => e.status === 400);
  assert.throws(() => validateBoxConfig({ preset: "ultra" }), (e) => e.status === 400);
  assert.throws(() => validateBoxConfig({ image: "evil/custom:latest" }), (e) => e.status === 400);
  assert.throws(() => validateBoxConfig({ idleStopMinutes: 1 }), (e) => e.status === 400);

  await store.removeUserWorkspace("u_alice");
  assert.equal(store.allBoxConfigs().u_alice, undefined);
});

test("TenantBoxManager launches isolated on-demand per-user containers with unified image, isolated networks, and idle auto-stop", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "rokbot-tenant-box-mgr-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const tenants = await new TenantStore(dataDir).load();
  await tenants.setBoxConfigForUser("u_bob", { preset: "high", idleStopMinutes: 10 });

  let clock = 1_700_000_000_000;
  const docker = fakeDocker();
  const manager = new TenantBoxManager({
    tenants,
    boxImage: "ghcr.io/rokbot/box:v2026.12",
    docker: docker.runner,
    now: () => clock,
  });

  // Non-resident by default: nothing started before demand.
  assert.equal(manager.statusForUser("u_alice").state, "stopped");
  assert.equal(manager.statusForUser("u_alice").resident, false);
  assert.equal(docker.calls.length, 0);

  // Concurrent ensureBox calls for the same user coalesce into one docker run.
  const [alice1, alice2] = await Promise.all([
    manager.ensureBox("u_alice"),
    manager.ensureBox("u_alice"),
  ]);
  assert.equal(alice1.state, "running");
  assert.equal(alice2.state, "running");
  assert.equal(docker.calls.filter((c) => c[0] === "run").length, 1);

  const bob = await manager.ensureBox("u_bob");
  assert.equal(bob.state, "running");
  assert.equal(bob.quota.cpus, 4);
  assert.equal(bob.quota.memoryMb, 8192);

  // Separate isolated Docker networks per user.
  assert.notEqual(alice1.networkName, bob.networkName);
  assert.ok(docker.networks.has(alice1.networkName));
  assert.ok(docker.networks.has(bob.networkName));

  // Verify exact docker run flags: unified Host image, --restart=no, isolated network & workspace, exact CPU/RAM.
  const aliceArgs = docker.containers.get(alice1.containerName).args;
  const bobArgs = docker.containers.get(bob.containerName).args;
  assert.equal(aliceArgs[aliceArgs.length - 1], "ghcr.io/rokbot/box:v2026.12");
  assert.equal(bobArgs[bobArgs.length - 1], "ghcr.io/rokbot/box:v2026.12");
  assert.ok(aliceArgs.includes("--restart=no"));
  assert.equal(aliceArgs[aliceArgs.indexOf("--network") + 1], alice1.networkName);
  assert.equal(bobArgs[bobArgs.indexOf("--network") + 1], bob.networkName);
  assert.equal(aliceArgs[aliceArgs.indexOf("--cpus") + 1], "2");
  assert.equal(aliceArgs[aliceArgs.indexOf("--memory") + 1], "4096m");
  assert.equal(bobArgs[bobArgs.indexOf("--cpus") + 1], "4");
  assert.equal(bobArgs[bobArgs.indexOf("--memory") + 1], "8192m");
  const aliceVol = aliceArgs[aliceArgs.indexOf("-v") + 1];
  const bobVol = bobArgs[bobArgs.indexOf("-v") + 1];
  assert.notEqual(aliceVol, bobVol);
  assert.ok(aliceVol.includes("u_alice"));
  assert.ok(bobVol.includes("u_bob"));

  // Idle auto-stop: advance 12 minutes -> Bob (10m timeout) stops, Alice (30m timeout) stays running.
  clock += 12 * 60_000;
  manager.touchBox("u_alice");
  const swept = await manager.sweepIdleBoxes();
  assert.deepEqual(swept, ["u_bob"]);
  assert.equal(manager.statusForUser("u_bob").state, "stopped");
  assert.equal(manager.statusForUser("u_alice").state, "running");

  // Disabling a user's box prevents on-demand launch.
  await tenants.setBoxConfigForUser("u_bob", { enabled: false });
  await assert.rejects(manager.ensureBox("u_bob"), (e) => e.status === 403);

  // Removing a user stops their container and deletes their isolated network.
  await manager.stopBox("u_alice", { removeNetwork: true });
  assert.equal(manager.statusForUser("u_alice").state, "stopped");
  assert.equal(docker.networks.has(alice1.networkName), false);
});

test("admin API exposes per-user box status, quota management, lifecycle controls, and cleanup on delete", {
  skip: HAS_SERVER_DEPS ? false : "host/server/node_modules not installed",
}, async (t) => {
  const { createSelfHostServer } = await import("../server/index.mjs");
  const dataDir = await mkdtemp(join(tmpdir(), "rokbot-tenant-box-http-"));
  const docker = fakeDocker();

  const core = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((done) => core.listen(0, "127.0.0.1", done));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;

  const server = await createSelfHostServer({
    dataDir,
    hostDataDir: join(dataDir, "host-data"),
    hostUrl: coreUrl,
    vncUrl: coreUrl,
    forkVncUrl: coreUrl,
    internalToken: "t".repeat(40),
    boxImage: "rokbot-box:host-unified",
    boxDocker: docker.runner,
  });
  await server.start(0, "127.0.0.1", 0);
  const origin = `http://127.0.0.1:${server.server.address().port}`;
  t.after(async () => {
    await server.close();
    await new Promise((done) => core.close(done));
    await rm(dataDir, { recursive: true, force: true });
  });

  const headers = { "content-type": "application/json", "x-rokbot-csrf": "1", origin };
  const setup = await fetch(`${origin}/admin/api/setup`, {
    method: "POST",
    headers,
    body: JSON.stringify({ setupKey: server.auth.setupKey, password: "admin-password-123" }),
  });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get("set-cookie").split(";")[0];
  const adminReq = async (method, path, body) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { ...headers, cookie },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  // Creating user with custom box image must be rejected before creating the user.
  const badCreate = await adminReq("POST", "/admin/api/users", {
    username: "badbox", password: "password-1234", role: "member", box: { image: "custom:latest" },
  });
  assert.equal(badCreate.status, 400);
  assert.equal(server.auth.users().some((u) => u.username === "badbox"), false);

  // Creating user with 4c8g preset succeeds and returns box metadata.
  const created = await adminReq("POST", "/admin/api/users", {
    username: "alice", displayName: "Alice", password: "alice-password-123", role: "member",
    box: { preset: "high" },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.user.box.quota.cpus, 4);
  assert.equal(created.json.user.box.quota.memoryMb, 8192);
  assert.equal(created.json.user.box.image, "rokbot-box:host-unified");
  assert.equal(created.json.user.box.state, "stopped");

  const list = await adminReq("GET", "/admin/api/users");
  assert.equal(list.status, 200);
  assert.equal(list.json.boxImage, "rokbot-box:host-unified");
  assert.equal(list.json.boxPresets.length, Object.keys(BOX_QUOTA_PRESETS).length);
  const aliceRow = list.json.users.find((u) => u.username === "alice");
  assert.equal(aliceRow.box.quota.preset, "high");

  // Admin can start, inspect, update quota, and stop user's on-demand box.
  const started = await adminReq("POST", `/admin/api/users/${aliceRow.id}/box/start`, {});
  assert.equal(started.status, 200);
  assert.equal(started.json.box.state, "running");
  assert.ok(docker.networks.has(started.json.box.networkName));

  const badImgPut = await adminReq("PUT", `/admin/api/users/${aliceRow.id}/box`, { image: "other:1" });
  assert.equal(badImgPut.status, 400);

  const updated = await adminReq("PUT", `/admin/api/users/${aliceRow.id}/box`, { preset: "standard", idleStopMinutes: 20 });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.box.quota.cpus, 2);
  assert.equal(updated.json.box.quota.memoryMb, 4096);
  assert.equal(updated.json.box.quota.idleStopMinutes, 20);

  const stopped = await adminReq("POST", `/admin/api/users/${aliceRow.id}/box/stop`, {});
  assert.equal(stopped.status, 200);
  assert.equal(stopped.json.box.state, "stopped");
  assert.equal(docker.networks.has(started.json.box.networkName), false, "box/stop removes isolated Docker network");

  // Starting again recreates the network, and deleting user removes it too.
  const restarted = await adminReq("POST", `/admin/api/users/${aliceRow.id}/box/start`, {});
  assert.equal(restarted.status, 200);
  assert.ok(docker.networks.has(restarted.json.box.networkName));

  // Deleting user removes their isolated Docker network as well.
  const deleted = await adminReq("DELETE", `/admin/api/users/${aliceRow.id}`);
  assert.equal(deleted.status, 200);
  assert.equal(docker.networks.has(started.json.box.networkName), false);
});

test("box/start returns actionable 503 errors (never raw 500) when Docker CLI or socket is unavailable", {
  skip: HAS_SERVER_DEPS ? false : "host/server/node_modules not installed",
}, async (t) => {
  const { createSelfHostServer } = await import("../server/index.mjs");
  const cases = [
    {
      name: "ENOENT",
      err: Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }),
      expectMatch: /Docker CLI|ROKBOT_BOX_MANAGER_URL/,
    },
    {
      name: "EACCES",
      err: Object.assign(new Error("permission denied while trying to connect to the Docker daemon socket"), { stderr: "permission denied" }),
      expectMatch: /permission denied|\/var\/run\/docker\.sock/i,
    },
    {
      name: "daemon down",
      err: Object.assign(new Error("Cannot connect to the Docker daemon at unix:///var/run/docker.sock"), { stderr: "Cannot connect to the Docker daemon" }),
      expectMatch: /Docker 守护进程|\/var\/run\/docker\.sock/,
    },
  ];

  for (const scenario of cases) {
    const dataDir = await mkdtemp(join(tmpdir(), "rokbot-tenant-box-503-"));
    const core = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((done) => core.listen(0, "127.0.0.1", done));
    const coreUrl = `http://127.0.0.1:${core.address().port}`;
    const failingDocker = async () => { throw scenario.err; };
    const server = await createSelfHostServer({
      dataDir,
      hostDataDir: join(dataDir, "host-data"),
      hostUrl: coreUrl,
      vncUrl: coreUrl,
      forkVncUrl: coreUrl,
      internalToken: "t".repeat(40),
      boxImage: "rokbot-box:host-unified",
      boxDocker: failingDocker,
    });
    await server.start(0, "127.0.0.1", 0);
    const origin = `http://127.0.0.1:${server.server.address().port}`;
    t.after(async () => {
      await server.close();
      await new Promise((done) => core.close(done));
      await rm(dataDir, { recursive: true, force: true });
    });

    const headers = { "content-type": "application/json", "x-rokbot-csrf": "1", origin };
    const setup = await fetch(`${origin}/admin/api/setup`, {
      method: "POST",
      headers,
      body: JSON.stringify({ setupKey: server.auth.setupKey, password: "admin-password-123" }),
    });
    const cookie = setup.headers.get("set-cookie").split(";")[0];

    const res = await fetch(`${origin}/admin/api/users/default/box/start`, {
      method: "POST",
      headers: { ...headers, cookie },
      body: "{}",
    });
    assert.equal(res.status, 503, `${scenario.name} must answer 503 instead of 500`);
    const body = await res.json();
    assert.match(body.error, scenario.expectMatch, scenario.name);

    const status = await (await fetch(`${origin}/admin/api/users/default/box`, { headers: { cookie } })).json();
    assert.equal(status.box.state, "error");
    assert.match(status.box.error, scenario.expectMatch);
  }
});

test("TenantBoxManager supports external box manager HTTP API (ROKBOT_BOX_MANAGER_URL)", {
  skip: HAS_SERVER_DEPS ? false : "host/server/node_modules not installed",
}, async (t) => {
  const { createSelfHostServer } = await import("../server/index.mjs");
  const dataDir = await mkdtemp(join(tmpdir(), "rokbot-tenant-box-remote-"));
  const requests = [];
  let failRemote = false;

  const core = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((done) => core.listen(0, "127.0.0.1", done));
  const coreUrl = `http://127.0.0.1:${core.address().port}`;

  const remoteManager = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      requests.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(raw || "{}") });
      if (req.headers.authorization !== "Bearer secret-mgr-token") {
        res.writeHead(401, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "unauthorized" }));
      }
      if (failRemote) {
        res.writeHead(502, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "backend overloaded" }));
      }
      if (req.url.endsWith("/start")) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ endpoint: "http://10.0.0.42:6081", port: 6081 }));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ stopped: true }));
    });
  });
  await new Promise((done) => remoteManager.listen(0, "127.0.0.1", done));
  const managerUrl = `http://127.0.0.1:${remoteManager.address().port}`;

  const server = await createSelfHostServer({
    dataDir,
    hostDataDir: join(dataDir, "host-data"),
    hostUrl: coreUrl,
    vncUrl: coreUrl,
    forkVncUrl: coreUrl,
    internalToken: "t".repeat(40),
    boxImage: "rokbot-box:remote-1",
    boxManagerUrl: managerUrl,
    boxManagerToken: "secret-mgr-token",
  });
  await server.start(0, "127.0.0.1", 0);
  const origin = `http://127.0.0.1:${server.server.address().port}`;
  t.after(async () => {
    await server.close();
    await new Promise((done) => remoteManager.close(done));
    await new Promise((done) => core.close(done));
    await rm(dataDir, { recursive: true, force: true });
  });

  const headers = { "content-type": "application/json", "x-rokbot-csrf": "1", origin };
  const setup = await fetch(`${origin}/admin/api/setup`, {
    method: "POST",
    headers,
    body: JSON.stringify({ setupKey: server.auth.setupKey, password: "admin-password-123" }),
  });
  const cookie = setup.headers.get("set-cookie").split(";")[0];

  const list = await (await fetch(`${origin}/admin/api/users`, { headers: { cookie } })).json();
  assert.equal(list.boxRuntime.mode, "remote");
  assert.equal(list.boxRuntime.available, true);

  const started = await (await fetch(`${origin}/admin/api/users/default/box/start`, {
    method: "POST",
    headers: { ...headers, cookie },
    body: "{}",
  })).json();
  assert.equal(started.box.mode, "remote");
  assert.equal(started.box.state, "running");
  assert.equal(started.box.endpoint, "http://10.0.0.42:6081");
  assert.equal(started.box.port, 6081);

  const stopped = await (await fetch(`${origin}/admin/api/users/default/box/stop`, {
    method: "POST",
    headers: { ...headers, cookie },
    body: "{}",
  })).json();
  assert.equal(stopped.box.state, "stopped");
  assert.equal(requests.length, 2);

  failRemote = true;
  const failed = await fetch(`${origin}/admin/api/users/default/box/start`, {
    method: "POST",
    headers: { ...headers, cookie },
    body: "{}",
  });
  assert.equal(failed.status, 503);
  const failBody = await failed.json();
  assert.match(failBody.error, /backend overloaded/);
});

test("compose templates forward ROKBOT_BOX_IMAGE into the host container environment", () => {
  const imagesCompose = readFileSync(join(HERE, "../release/docker-compose.images.yml"), "utf8");
  const sourceCompose = readFileSync(join(HERE, "../release/compose.yaml"), "utf8");
  const hostSection = (text) => text.split(/\n  box:/)[0];
  assert.match(hostSection(imagesCompose), /^\s+ROKBOT_BOX_IMAGE:\s+\$\{ROKBOT_BOX_IMAGE:-/m);
  assert.match(hostSection(sourceCompose), /^\s+ROKBOT_BOX_IMAGE:\s+\$\{ROKBOT_BOX_IMAGE:-/m);
});
