import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { check } from "../server/security.mjs";
import {
  BOX_QUOTA_PRESETS,
  DEFAULT_BOX_QUOTA,
  defaultTenantBoxSettings,
  normalizeTenantBoxSettings,
  validateUserId,
} from "../server/tenants.mjs";

const DEFAULT_BOX_IMAGE = "rokbot-box:latest";
const DEFAULT_CONTAINER_PREFIX = "rokbot-tenant-box";
const DEFAULT_NETWORK_PREFIX = "rokbot-tenant-net";
const SAFE_IMAGE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{1,254}$/;

function defaultDockerRunner(args, { timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      "docker",
      args,
      { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const err = new Error(
            `docker ${args[0] ?? ""} failed: ${(stderr || error.message || "").trim()}`,
          );
          err.code = error.code;
          err.stdout = stdout;
          err.stderr = stderr;
          return reject(err);
        }
        resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
      },
    );
  });
}

export function sanitizeBoxImage(image) {
  const value = String(image ?? "").trim() || DEFAULT_BOX_IMAGE;
  check(SAFE_IMAGE_RE.test(value), 400, "Host Box 镜像名称无效");
  return value;
}

export function sharedUserUid(userId) {
  const safeId = validateUserId(userId);
  const hash = createHash("sha256").update(safeId).digest().readUInt32BE(0);
  return 20000 + (hash % 40000);
}

export function sharedBoxNames({
  containerPrefix = DEFAULT_CONTAINER_PREFIX,
  networkPrefix = DEFAULT_NETWORK_PREFIX,
} = {}) {
  return {
    containerName: `${containerPrefix}-shared`,
    networkName: `${networkPrefix}-shared`,
    volumeName: `${containerPrefix}-shared-data`,
  };
}

export function tenantBoxNames(userId, { containerPrefix = DEFAULT_CONTAINER_PREFIX, networkPrefix = DEFAULT_NETWORK_PREFIX } = {}) {
  const safeId = validateUserId(userId);
  const slug = safeId.replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  return {
    containerName: `${containerPrefix}-${slug}`,
    networkName: `${networkPrefix}-${slug}`,
  };
}

/**
 * Manages tenant execution desktop containers (boxes) across configurable modes:
 * - `shared`: single shared container with per-user POSIX UID + 0700 directory isolation under `/data/users/<id>`.
 * - `per-user`: on-demand per-user containers with dedicated bridge networks and CPU/RAM quotas.
 * - `advanced`: pool-managed local or external boxes with per-user overrides and capacity queueing.
 */
export class TenantBoxManager {
  constructor({
    tenants,
    tenantBox = null,
    boxImage = process.env.ROKBOT_BOX_IMAGE || process.env.GROKBOT_BOX_IMAGE || DEFAULT_BOX_IMAGE,
    docker = defaultDockerRunner,
    now = () => Date.now(),
    containerPrefix = DEFAULT_CONTAINER_PREFIX,
    networkPrefix = DEFAULT_NETWORK_PREFIX,
    sweepIntervalMs = 60_000,
    log = (msg) => console.log(`[tenant-box] ${msg}`),
  } = {}) {
    this.tenants = tenants;
    this.boxImage = sanitizeBoxImage(boxImage);
    this.localSettings = normalizeTenantBoxSettings(tenantBox, { defaultImage: this.boxImage });
    this.docker = docker;
    this.now = now;
    this.containerPrefix = containerPrefix;
    this.networkPrefix = networkPrefix;
    this.sweepIntervalMs = sweepIntervalMs;
    this.log = log;
    this.runtime = new Map();
    this.inFlight = new Map();
    this.sharedRuntime = null;
    this.sharedInFlight = null;
    this.sharedUsers = new Map();
    this.transitionTail = Promise.resolve();
    this.sweepTimer = null;
  }

  getSettings() {
    if (this.tenants && typeof this.tenants.tenantBoxSettings === "function") {
      return this.tenants.tenantBoxSettings({ defaultImage: this.boxImage });
    }
    return this.localSettings;
  }

  setLocalSettings(next) {
    this.localSettings = normalizeTenantBoxSettings(next, { defaultImage: this.boxImage });
    return this.localSettings;
  }

  namesFor(userId) {
    return tenantBoxNames(userId, {
      containerPrefix: this.containerPrefix,
      networkPrefix: this.networkPrefix,
    });
  }

  sharedNames() {
    return sharedBoxNames({
      containerPrefix: this.containerPrefix,
      networkPrefix: this.networkPrefix,
    });
  }

  sharedUserContext(userId) {
    const safeId = validateUserId(userId);
    const uid = sharedUserUid(safeId);
    const { containerName } = this.sharedNames();
    const workdir = `/data/users/${safeId}`;
    return {
      userId: safeId,
      containerName,
      workdir,
      uid,
      gid: uid,
      execPrefix: ["exec", "--user", `${uid}:${uid}`, "-w", workdir, containerName],
    };
  }

  quotaFor(userId) {
    const safeId = validateUserId(userId);
    if (this.tenants && typeof this.tenants.boxConfigForUser === "function") {
      return this.tenants.boxConfigForUser(safeId);
    }
    const settings = this.getSettings();
    const defaultPreset = settings.perUser?.defaultPreset;
    const presetObj = BOX_QUOTA_PRESETS[defaultPreset] ?? DEFAULT_BOX_QUOTA;
    return { ...presetObj, idleStopMinutes: 30, enabled: true, onDemand: true, updatedAt: null };
  }

  statusForUser(userId) {
    const safeId = validateUserId(userId);
    const settings = this.getSettings();
    const quota = this.quotaFor(safeId);

    if (settings.mode === "shared") {
      const { containerName, networkName, volumeName } = this.sharedNames();
      const ctx = this.sharedUserContext(safeId);
      const sharedState = this.sharedRuntime;
      const userEntry = this.sharedUsers.get(safeId);
      const sharedImage = sanitizeBoxImage(settings.shared.image || this.boxImage);
      const memGb = Math.round((settings.shared.memoryMb / 1024) * 10) / 10;
      return {
        userId: safeId,
        effectiveMode: "shared",
        shared: true,
        state: sharedState?.state ?? "stopped",
        onDemand: true,
        resident: false,
        containerName,
        networkName,
        volumeName,
        workdir: ctx.workdir,
        isolation: {
          strategy: "per-user-uid-dir",
          rootMode: "0711",
          dirMode: "0700",
          uid: ctx.uid,
          gid: ctx.gid,
          workdir: ctx.workdir,
        },
        image: sharedImage,
        imageLockedToHost: true,
        quota: {
          preset: "shared",
          label: `${settings.shared.cpuLimit}核 ${memGb}G（共享）`,
          cpus: settings.shared.cpuLimit,
          memoryMb: settings.shared.memoryMb,
          idleStopMinutes: settings.shared.idleStopMinutes,
          enabled: quota.enabled !== false,
        },
        startedAt: sharedState?.startedAt ?? null,
        lastActivityAt: userEntry?.lastActivityAt ?? sharedState?.lastActivityAt ?? null,
        appliedQuota: sharedState?.appliedQuota ?? null,
        error: sharedState?.error ?? null,
      };
    }

    const { containerName, networkName } = this.namesFor(safeId);
    const state = this.runtime.get(safeId);
    return {
      userId: safeId,
      effectiveMode: settings.mode,
      shared: false,
      state: state?.state ?? "stopped",
      onDemand: true,
      resident: false,
      containerName,
      networkName,
      workdir: "/workspace",
      image: this.boxImage,
      imageLockedToHost: true,
      quota: {
        preset: quota.preset,
        label: BOX_QUOTA_PRESETS[quota.preset]?.label ?? `${quota.cpus}核 ${Math.round(quota.memoryMb / 1024)}G`,
        cpus: quota.cpus,
        memoryMb: quota.memoryMb,
        idleStopMinutes: quota.idleStopMinutes,
        enabled: quota.enabled !== false,
      },
      startedAt: state?.startedAt ?? null,
      lastActivityAt: state?.lastActivityAt ?? null,
      appliedQuota: state?.appliedQuota ?? null,
      error: state?.error ?? null,
    };
  }

  summary() {
    const settings = this.getSettings();
    const { containerName, networkName, volumeName } = this.sharedNames();
    const runningEntries = [...this.runtime.values()].filter(
      (entry) => entry.state === "running" || entry.state === "starting",
    );
    const maxRunning =
      settings.mode === "advanced"
        ? settings.advanced.pool.maxContainers
        : settings.mode === "per-user"
          ? settings.perUser.maxRunning
          : 1;
    return {
      mode: settings.mode,
      runningCount:
        settings.mode === "shared"
          ? this.sharedRuntime?.state === "running"
            ? 1
            : 0
          : runningEntries.length,
      maxRunning,
      shared: {
        containerName,
        networkName,
        volumeName,
        state: this.sharedRuntime?.state ?? "stopped",
        image: sanitizeBoxImage(settings.shared.image || this.boxImage),
        cpuLimit: settings.shared.cpuLimit,
        memoryMb: settings.shared.memoryMb,
        idleStopMinutes: settings.shared.idleStopMinutes,
        activeUsers: [...this.sharedUsers.keys()],
        startedAt: this.sharedRuntime?.startedAt ?? null,
        lastActivityAt: this.sharedRuntime?.lastActivityAt ?? null,
      },
    };
  }

  listStatuses(userIds = []) {
    return userIds.map((id) => this.statusForUser(id));
  }

  touchBox(userId) {
    const safeId = validateUserId(userId);
    const settings = this.getSettings();
    if (settings.mode === "shared") {
      if (this.sharedRuntime && this.sharedRuntime.state === "running") {
        const ts = this.now();
        const iso = new Date(ts).toISOString();
        this.sharedRuntime.lastActivityAt = iso;
        this.sharedRuntime.lastActivityMs = ts;
        const userEntry = this.sharedUsers.get(safeId);
        if (userEntry) {
          userEntry.lastActivityAt = iso;
          userEntry.lastActivityMs = ts;
        }
      }
      return;
    }
    const entry = this.runtime.get(safeId);
    if (entry && entry.state === "running") {
      entry.lastActivityAt = new Date(this.now()).toISOString();
      entry.lastActivityMs = this.now();
    }
  }

  async ensureSharedNetwork() {
    const { networkName } = this.sharedNames();
    try {
      await this.docker(["network", "inspect", networkName]);
      return networkName;
    } catch {
      await this.docker([
        "network",
        "create",
        "--driver",
        "bridge",
        "--label",
        "rokbot.managed=1",
        "--label",
        "rokbot.mode=shared",
        networkName,
      ]);
      return networkName;
    }
  }

  buildSharedRunArgs(sharedCfg) {
    const { containerName, networkName, volumeName } = this.sharedNames();
    const sharedImage = sanitizeBoxImage(sharedCfg.image || this.boxImage);
    return [
      "run",
      "-d",
      "--rm",
      "--restart=no",
      "--name",
      containerName,
      "--network",
      networkName,
      "--cpus",
      String(sharedCfg.cpuLimit),
      "--memory",
      `${sharedCfg.memoryMb}m`,
      "--label",
      "rokbot.managed=1",
      "--label",
      "rokbot.on_demand=1",
      "--label",
      "rokbot.mode=shared",
      "--label",
      `rokbot.cpus=${sharedCfg.cpuLimit}`,
      "--label",
      `rokbot.memory_mb=${sharedCfg.memoryMb}`,
      "--label",
      `rokbot.image=${sharedImage}`,
      "-e",
      "ROKBOT_BOX_MODE=shared",
      "-v",
      `${volumeName}:/data/users`,
      sharedImage,
    ];
  }

  async ensureSharedUserDir(userId) {
    const ctx = this.sharedUserContext(userId);
    await this.docker([
      "exec",
      "-u",
      "0:0",
      ctx.containerName,
      "sh",
      "-c",
      'mkdir -p /data/users && chmod 0711 /data/users && mkdir -p "$1" && chown "$2:$2" "$1" && chmod 0700 "$1"',
      "--",
      ctx.workdir,
      String(ctx.uid),
    ]);
    return ctx;
  }

  async ensureSharedBox(userId, settings) {
    const safeId = validateUserId(userId);
    const sharedCfg = settings.shared;
    const sharedImage = sanitizeBoxImage(sharedCfg.image || this.boxImage);

    const launchIfNeeded = async () => {
      if (
        this.sharedRuntime?.state === "running" &&
        this.sharedRuntime.image === sharedImage &&
        this.sharedRuntime.cpuLimit === sharedCfg.cpuLimit &&
        this.sharedRuntime.memoryMb === sharedCfg.memoryMb
      ) {
        return;
      }
      if (this.sharedInFlight) {
        await this.sharedInFlight;
        return;
      }
      const task = (async () => {
        const { containerName } = this.sharedNames();
        this.sharedRuntime = {
          state: "starting",
          startedAt: null,
          lastActivityAt: null,
          lastActivityMs: this.now(),
          appliedQuota: null,
          image: sharedImage,
          cpuLimit: sharedCfg.cpuLimit,
          memoryMb: sharedCfg.memoryMb,
          error: null,
        };
        try {
          await this.ensureSharedNetwork();
          await this.docker(["rm", "-f", containerName]).catch(() => {});
          await this.docker(this.buildSharedRunArgs(sharedCfg));
          const ts = this.now();
          const iso = new Date(ts).toISOString();
          this.sharedRuntime = {
            state: "running",
            startedAt: iso,
            lastActivityAt: iso,
            lastActivityMs: ts,
            appliedQuota: {
              preset: "shared",
              cpus: sharedCfg.cpuLimit,
              memoryMb: sharedCfg.memoryMb,
            },
            image: sharedImage,
            cpuLimit: sharedCfg.cpuLimit,
            memoryMb: sharedCfg.memoryMb,
            error: null,
          };
          this.sharedUsers.clear();
        } catch (error) {
          this.sharedRuntime = {
            state: "error",
            startedAt: null,
            lastActivityAt: null,
            lastActivityMs: this.now(),
            appliedQuota: null,
            image: sharedImage,
            cpuLimit: sharedCfg.cpuLimit,
            memoryMb: sharedCfg.memoryMb,
            error: error?.message ?? "启动共享 Box 失败",
          };
          throw error;
        } finally {
          this.sharedInFlight = null;
        }
      })();
      this.sharedInFlight = task;
      await task;
    };

    await launchIfNeeded();
    if (!this.sharedUsers.has(safeId)) {
      const ctx = await this.ensureSharedUserDir(safeId);
      const ts = this.now();
      const iso = new Date(ts).toISOString();
      this.sharedUsers.set(safeId, {
        uid: ctx.uid,
        gid: ctx.gid,
        workdir: ctx.workdir,
        attachedAt: iso,
        lastActivityAt: iso,
        lastActivityMs: ts,
      });
    }
    this.touchBox(safeId);
    return this.statusForUser(safeId);
  }

  async stopSharedBox({ removeNetwork = false, removeVolume = false } = {}) {
    const { containerName, networkName, volumeName } = this.sharedNames();
    await this.docker(["rm", "-f", containerName]).catch(() => {});
    if (removeNetwork) {
      await this.docker(["network", "rm", networkName]).catch(() => {});
    }
    if (removeVolume) {
      await this.docker(["volume", "rm", "-f", volumeName]).catch(() => {});
    }
    this.sharedUsers.clear();
    this.sharedRuntime = {
      state: "stopped",
      startedAt: null,
      lastActivityAt: null,
      lastActivityMs: 0,
      appliedQuota: null,
      image: sanitizeBoxImage(this.getSettings().shared.image || this.boxImage),
      cpuLimit: null,
      memoryMb: null,
      error: null,
    };
  }

  async ensureNetwork(userId) {
    const safeId = validateUserId(userId);
    const { networkName } = this.namesFor(safeId);
    try {
      await this.docker(["network", "inspect", networkName]);
      return networkName;
    } catch {
      await this.docker([
        "network",
        "create",
        "--driver",
        "bridge",
        "--label",
        "rokbot.managed=1",
        "--label",
        `rokbot.user=${safeId}`,
        networkName,
      ]);
      return networkName;
    }
  }

  buildRunArgs(userId, quota) {
    const safeId = validateUserId(userId);
    const { containerName, networkName } = this.namesFor(safeId);
    const workspaceDir = this.tenants?.userBoxWorkspaceDir?.(safeId) ?? null;
    const args = [
      "run",
      "-d",
      "--rm",
      "--restart=no",
      "--name",
      containerName,
      "--network",
      networkName,
      "--cpus",
      String(quota.cpus),
      "--memory",
      `${quota.memoryMb}m`,
      "--label",
      "rokbot.managed=1",
      "--label",
      "rokbot.on_demand=1",
      "--label",
      `rokbot.user=${safeId}`,
      "--label",
      `rokbot.cpus=${quota.cpus}`,
      "--label",
      `rokbot.memory_mb=${quota.memoryMb}`,
      "--label",
      `rokbot.image=${this.boxImage}`,
      "-e",
      `ROKBOT_TENANT_USER=${safeId}`,
    ];
    if (workspaceDir) {
      args.push("-v", `${workspaceDir}:/workspace`);
    }
    args.push(this.boxImage);
    return args;
  }

  async ensureBox(userId) {
    const safeId = validateUserId(userId);
    const quota = this.quotaFor(safeId);
    check(quota.enabled !== false, 403, "当前用户的 Box 执行容器已被管理员禁用");

    const settings = this.getSettings();
    if (settings.mode === "shared") {
      return this.ensureSharedBox(safeId, settings);
    }

    const existing = this.runtime.get(safeId);
    if (
      existing?.state === "running" &&
      existing.appliedQuota?.cpus === quota.cpus &&
      existing.appliedQuota?.memoryMb === quota.memoryMb &&
      existing.image === this.boxImage
    ) {
      this.touchBox(safeId);
      return this.statusForUser(safeId);
    }

    if (this.inFlight.has(safeId)) {
      return this.inFlight.get(safeId);
    }

    const task = (async () => {
      const { containerName } = this.namesFor(safeId);
      this.runtime.set(safeId, {
        state: "starting",
        startedAt: null,
        lastActivityAt: null,
        lastActivityMs: this.now(),
        appliedQuota: null,
        image: this.boxImage,
        error: null,
      });

      try {
        if (this.tenants?.userBoxWorkspaceDir) {
          await mkdir(this.tenants.userBoxWorkspaceDir(safeId), {
            recursive: true,
            mode: 0o700,
          });
        }
        await this.ensureNetwork(safeId);
        // Remove any stale container with the same name before launching cleanly with current quota.
        await this.docker(["rm", "-f", containerName]).catch(() => {});
        const runArgs = this.buildRunArgs(safeId, quota);
        await this.docker(runArgs);
        const ts = this.now();
        const iso = new Date(ts).toISOString();
        this.runtime.set(safeId, {
          state: "running",
          startedAt: iso,
          lastActivityAt: iso,
          lastActivityMs: ts,
          appliedQuota: { preset: quota.preset, cpus: quota.cpus, memoryMb: quota.memoryMb },
          image: this.boxImage,
          error: null,
        });
        return this.statusForUser(safeId);
      } catch (error) {
        this.runtime.set(safeId, {
          state: "error",
          startedAt: null,
          lastActivityAt: null,
          lastActivityMs: this.now(),
          appliedQuota: null,
          image: this.boxImage,
          error: error?.message ?? "启动 Box 失败",
        });
        throw error;
      } finally {
        this.inFlight.delete(safeId);
      }
    })();

    this.inFlight.set(safeId, task);
    return task;
  }

  async stopBox(userId, { removeNetwork = false, userOnly = false } = {}) {
    const safeId = validateUserId(userId);
    const settings = this.getSettings();
    if (settings.mode === "shared") {
      if (userOnly) {
        this.sharedUsers.delete(safeId);
        if (this.sharedRuntime?.state === "running") {
          const ctx = this.sharedUserContext(safeId);
          await this.docker([
            "exec",
            "-u",
            "0:0",
            ctx.containerName,
            "sh",
            "-c",
            'rm -rf "$1"',
            "--",
            ctx.workdir,
          ]).catch(() => {});
        }
        return this.statusForUser(safeId);
      }
      await this.stopSharedBox({ removeNetwork });
      return this.statusForUser(safeId);
    }

    const { containerName, networkName } = this.namesFor(safeId);
    await this.docker(["rm", "-f", containerName]).catch(() => {});
    if (removeNetwork) {
      await this.docker(["network", "rm", networkName]).catch(() => {});
    }
    this.runtime.set(safeId, {
      state: "stopped",
      startedAt: null,
      lastActivityAt: null,
      lastActivityMs: 0,
      appliedQuota: null,
      image: this.boxImage,
      error: null,
    });
    return this.statusForUser(safeId);
  }

  async applySettings(nextSettings, prevSettings = null) {
    const run = this.transitionTail.then(async () => {
      const prev = prevSettings
        ? normalizeTenantBoxSettings(prevSettings, { defaultImage: this.boxImage })
        : this.getSettings();
      const next = normalizeTenantBoxSettings(nextSettings, { defaultImage: this.boxImage });
      this.localSettings = next;

      const stoppedContainers = [];
      const removedNetworks = [];
      const cancelledQueued = [];

      if (prev.mode !== "shared" && next.mode === "shared") {
        for (const [uid, entry] of [...this.runtime.entries()]) {
          if (entry.state === "running" || entry.state === "starting") {
            const { containerName, networkName } = this.namesFor(uid);
            await this.docker(["rm", "-f", containerName]).catch(() => {});
            await this.docker(["network", "rm", networkName]).catch(() => {});
            stoppedContainers.push(containerName);
            removedNetworks.push(networkName);
            this.runtime.set(uid, {
              state: "stopped",
              startedAt: null,
              lastActivityAt: null,
              lastActivityMs: 0,
              appliedQuota: null,
              image: this.boxImage,
              error: null,
            });
          }
        }
      } else if (prev.mode === "shared" && next.mode !== "shared") {
        const { containerName, networkName } = this.sharedNames();
        const wasActive =
          this.sharedRuntime?.state === "running" || this.sharedRuntime?.state === "starting";
        await this.stopSharedBox({ removeNetwork: true });
        if (wasActive) stoppedContainers.push(containerName);
        removedNetworks.push(networkName);
      } else if (prev.mode === "shared" && next.mode === "shared") {
        const specChanged =
          prev.shared.image !== next.shared.image ||
          prev.shared.cpuLimit !== next.shared.cpuLimit ||
          prev.shared.memoryMb !== next.shared.memoryMb;
        if (specChanged && this.sharedRuntime?.state === "running") {
          const { containerName } = this.sharedNames();
          await this.stopSharedBox({ removeNetwork: false });
          stoppedContainers.push(containerName);
        }
      }

      return {
        modeChanged: prev.mode !== next.mode,
        fromMode: prev.mode,
        toMode: next.mode,
        stoppedContainers,
        removedNetworks,
        cancelledQueued,
      };
    });
    this.transitionTail = run.catch(() => {});
    return run;
  }

  async sweepIdleBoxes() {
    const settings = this.getSettings();
    const currentMs = this.now();
    if (settings.mode === "shared") {
      if (this.sharedRuntime?.state !== "running") return [];
      const idleLimitMs = (settings.shared.idleStopMinutes ?? 60) * 60_000;
      if (currentMs - (this.sharedRuntime.lastActivityMs ?? 0) >= idleLimitMs) {
        try {
          await this.stopSharedBox({ removeNetwork: false });
          return ["shared"];
        } catch (error) {
          this.log(`idle stop failed for shared box: ${error?.message ?? error}`);
        }
      }
      return [];
    }

    const stopped = [];
    for (const [userId, entry] of [...this.runtime.entries()]) {
      if (entry.state !== "running") continue;
      const quota = this.quotaFor(userId);
      const idleLimitMs = (quota.idleStopMinutes ?? 30) * 60_000;
      if (currentMs - (entry.lastActivityMs ?? 0) >= idleLimitMs) {
        try {
          await this.stopBox(userId, { removeNetwork: false });
          stopped.push(userId);
        } catch (error) {
          this.log(`idle stop failed for ${userId}: ${error?.message ?? error}`);
        }
      }
    }
    return stopped;
  }

  startIdleSweeper() {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => {
      void this.sweepIdleBoxes().catch(() => {});
    }, this.sweepIntervalMs);
    this.sweepTimer.unref?.();
  }

  stopIdleSweeper() {
    if (!this.sweepTimer) return;
    clearInterval(this.sweepTimer);
    this.sweepTimer = null;
  }
}
