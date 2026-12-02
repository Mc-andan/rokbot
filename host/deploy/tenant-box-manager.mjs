import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { check, HttpError } from "../server/security.mjs";
import {
  BOX_QUOTA_PRESETS,
  DEFAULT_BOX_QUOTA,
  validateUserId,
} from "../server/tenants.mjs";

const DEFAULT_BOX_IMAGE = "rokbot-box:latest";
const DEFAULT_CONTAINER_PREFIX = "rokbot-tenant-box";
const DEFAULT_NETWORK_PREFIX = "rokbot-tenant-net";
const SAFE_IMAGE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{1,254}$/;
const PROBE_TTL_MS = 15_000;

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

export function sanitizeManagerUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new HttpError(400, "ROKBOT_BOX_MANAGER_URL 不是有效的 HTTP(S) 地址");
  }
  check(
    (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search &&
      !parsed.hash,
    400,
    "ROKBOT_BOX_MANAGER_URL 只能是 HTTP(S) 地址且不能包含账号或查询参数",
  );
  return raw.replace(/\/+$/, "");
}

export function classifyDockerError(error, boxImage = DEFAULT_BOX_IMAGE) {
  const text = `${error?.stderr || ""} ${error?.message || ""}`.trim();
  if (error?.code === "ENOENT" || /\bENOENT\b|not found/i.test(text) && /spawn docker/i.test(text)) {
    return {
      status: 503,
      reasonCode: "docker-cli-missing",
      message:
        "当前 Host 容器内未安装 Docker CLI，无法直接启停每用户独立 Box。请配置外部 Box 管理服务（ROKBOT_BOX_MANAGER_URL），或在宿主机源码模式运行；若需容器内直连 Docker，请按排障文档提供 docker CLI 并挂载 Docker socket。",
      remediation:
        "设置 ROKBOT_BOX_MANAGER_URL 指向宿主机/远端 Box 管理服务，或改用宿主机源码模式部署；参见 docs/multi-tenant-troubleshooting.md。",
    };
  }
  if (/permission denied|EACCES/i.test(text)) {
    return {
      status: 503,
      reasonCode: "docker-socket-permission",
      message:
        "Host 无权限访问 Docker socket（permission denied），无法管理每用户独立 Box。请检查容器用户对 /var/run/docker.sock 的权限，或改用外部 Box 管理服务（ROKBOT_BOX_MANAGER_URL）。",
      remediation:
        "调整 /var/run/docker.sock 访问权限，或改用 ROKBOT_BOX_MANAGER_URL 外部管理服务。",
    };
  }
  if (
    /cannot connect to the docker daemon|is the docker daemon running|connect: no such file or directory|dial unix/i.test(
      text,
    )
  ) {
    return {
      status: 503,
      reasonCode: "docker-daemon-unreachable",
      message:
        "无法连接 Docker 守护进程（未挂载 /var/run/docker.sock 或 Docker 未运行），无法启停每用户独立 Box。请确认 Docker 正在运行并按文档挂载 socket，或配置外部 Box 管理服务（ROKBOT_BOX_MANAGER_URL）。",
      remediation:
        "确认宿主机 Docker 守护进程正在运行并挂载 /var/run/docker.sock，或配置 ROKBOT_BOX_MANAGER_URL。",
    };
  }
  if (/unable to find image|no such image|pull access denied|manifest unknown/i.test(text)) {
    return {
      status: 503,
      reasonCode: "box-image-missing",
      message: `找不到 Box 镜像（${boxImage}），请先在宿主机拉取或构建该镜像，并核对 .env 中的 ROKBOT_BOX_IMAGE 配置。`,
      remediation: `在宿主机确认 docker image inspect ${boxImage} 存在，并检查 .env 中的 ROKBOT_BOX_IMAGE。`,
    };
  }
  return {
    status: 503,
    reasonCode: "docker-error",
    message: text
      ? `Box 容器操作失败（${text.slice(0, 180)}）。请检查 Docker 环境与 Host 日志。`
      : "Box 容器操作失败，请检查 Docker 环境与 Host 日志。",
    remediation: "查看 Host 服务日志并核对 Docker 与 ROKBOT_BOX_IMAGE 配置。",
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
 * Manages per-user, on-demand execution desktop containers (boxes).
 *
 * Design invariants:
 * - On-demand & non-resident: containers are never pre-started for idle users, launch with
 *   `--restart=no`, and are automatically stopped after the user's configured idle timeout.
 * - Network isolation: each user gets their own dedicated Docker bridge network so one user's
 *   container can never reach another user's container over Docker DNS or bridge IP.
 * - Unified Host image: every user's box runs the Host-configured box image; per-user image
 *   overrides are never accepted.
 * - Per-user resource quotas: CPU/memory limits (default 2 vCPU / 4 GB, optional 4 vCPU / 8 GB)
 *   are read from TenantStore and enforced via `--cpus` and `--memory`.
 */
export class TenantBoxManager {
  constructor({
    tenants,
    boxImage = process.env.ROKBOT_BOX_IMAGE || process.env.GROKBOT_BOX_IMAGE || DEFAULT_BOX_IMAGE,
    docker,
    managerUrl = process.env.ROKBOT_BOX_MANAGER_URL || process.env.GROKBOT_BOX_MANAGER_URL || "",
    managerToken = process.env.ROKBOT_BOX_MANAGER_TOKEN || process.env.GROKBOT_BOX_MANAGER_TOKEN || "",
    fetchImpl = fetch,
    now = () => Date.now(),
    containerPrefix = DEFAULT_CONTAINER_PREFIX,
    networkPrefix = DEFAULT_NETWORK_PREFIX,
    sweepIntervalMs = 60_000,
    log = (msg) => console.log(`[tenant-box] ${msg}`),
  } = {}) {
    this.tenants = tenants;
    this.boxImage = sanitizeBoxImage(boxImage);
    this.usingCustomDocker = typeof docker === "function";
    this.docker = docker ?? defaultDockerRunner;
    this.managerUrl = sanitizeManagerUrl(managerUrl);
    this.managerToken = String(managerToken ?? "").trim();
    this.fetchImpl = fetchImpl;
    this.mode = this.managerUrl ? "remote" : "docker";
    this.now = now;
    this.containerPrefix = containerPrefix;
    this.networkPrefix = networkPrefix;
    this.sweepIntervalMs = sweepIntervalMs;
    this.log = log;
    this.runtime = new Map();
    this.inFlight = new Map();
    this.sweepTimer = null;
    this.probeCache = null;
  }

  async probeAvailability({ force = false } = {}) {
    if (this.mode === "remote") {
      return {
        mode: "remote",
        available: true,
        managerUrl: this.managerUrl,
        reasonCode: null,
        message: null,
        remediation: null,
      };
    }
    if (this.usingCustomDocker) {
      return {
        mode: "docker",
        available: true,
        reasonCode: null,
        message: null,
        remediation: null,
      };
    }
    const now = this.now();
    if (!force && this.probeCache && now - this.probeCache.at < PROBE_TTL_MS) {
      return this.probeCache.value;
    }
    let value;
    try {
      const { stdout } = await this.docker(["version", "--format", "{{.Server.Version}}"], { timeoutMs: 3_000 });
      value = {
        mode: "docker",
        available: true,
        dockerVersion: stdout.trim() || null,
        reasonCode: null,
        message: null,
        remediation: null,
      };
    } catch (error) {
      const info = classifyDockerError(error, this.boxImage);
      value = {
        mode: "docker",
        available: false,
        dockerVersion: null,
        reasonCode: info.reasonCode,
        message: info.message,
        remediation: info.remediation,
      };
    }
    this.probeCache = { at: now, value };
    return value;
  }

  async requestManager(path, body) {
    const headers = { "content-type": "application/json" };
    if (this.managerToken) headers.authorization = `Bearer ${this.managerToken}`;
    let res;
    try {
      res = await this.fetchImpl(`${this.managerUrl}${path}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw new HttpError(
        503,
        `无法连接外部 Box 管理服务（${this.managerUrl}）：${error?.message ?? error}。请确认 Box 管理服务正在运行且网络可达。`,
        { appCode: "tenant-box-unavailable" },
      );
    }
    const text = await res.text().catch(() => "");
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const reason =
        (typeof data?.error === "string" ? data.error : data?.error?.error) ||
        data?.message ||
        text.trim() ||
        `HTTP ${res.status}`;
      throw new HttpError(503, `外部 Box 管理服务返回失败（${reason}）。`, {
        appCode: "tenant-box-unavailable",
      });
    }
    return data ?? {};
  }

  namesFor(userId) {
    return tenantBoxNames(userId, {
      containerPrefix: this.containerPrefix,
      networkPrefix: this.networkPrefix,
    });
  }

  quotaFor(userId) {
    const safeId = validateUserId(userId);
    if (this.tenants && typeof this.tenants.boxConfigForUser === "function") {
      return this.tenants.boxConfigForUser(safeId);
    }
    return { ...DEFAULT_BOX_QUOTA, idleStopMinutes: 30, enabled: true, onDemand: true, updatedAt: null };
  }

  statusForUser(userId) {
    const safeId = validateUserId(userId);
    const { containerName, networkName } = this.namesFor(safeId);
    const quota = this.quotaFor(safeId);
    const state = this.runtime.get(safeId);
    return {
      userId: safeId,
      mode: this.mode,
      state: state?.state ?? "stopped",
      onDemand: true,
      resident: false,
      containerName: state?.containerName ?? containerName,
      networkName: state?.networkName ?? networkName,
      image: this.boxImage,
      imageLockedToHost: true,
      endpoint: state?.endpoint ?? null,
      port: state?.port ?? null,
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

  listStatuses(userIds = []) {
    return userIds.map((id) => this.statusForUser(id));
  }

  touchBox(userId) {
    const safeId = validateUserId(userId);
    const entry = this.runtime.get(safeId);
    if (entry && entry.state === "running") {
      entry.lastActivityAt = new Date(this.now()).toISOString();
      entry.lastActivityMs = this.now();
    }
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
      const { containerName, networkName } = this.namesFor(safeId);
      this.runtime.set(safeId, {
        state: "starting",
        startedAt: null,
        lastActivityAt: null,
        lastActivityMs: this.now(),
        appliedQuota: null,
        image: this.boxImage,
        containerName,
        networkName,
        endpoint: null,
        port: null,
        error: null,
      });

      try {
        if (this.tenants?.userBoxWorkspaceDir) {
          await mkdir(this.tenants.userBoxWorkspaceDir(safeId), {
            recursive: true,
            mode: 0o700,
          });
        }
        let endpoint = null;
        let port = null;
        let resolvedContainer = containerName;
        let resolvedNetwork = networkName;
        if (this.mode === "remote") {
          const remote = await this.requestManager(`/boxes/${encodeURIComponent(safeId)}/start`, {
            userId: safeId,
            containerName,
            networkName,
            image: this.boxImage,
            quota,
          });
          endpoint = typeof remote?.endpoint === "string" && remote.endpoint.trim() ? remote.endpoint.trim() : null;
          port = Number.isInteger(remote?.port) ? remote.port : null;
          if (typeof remote?.containerName === "string" && remote.containerName.trim()) {
            resolvedContainer = remote.containerName.trim();
          }
          if (typeof remote?.networkName === "string" && remote.networkName.trim()) {
            resolvedNetwork = remote.networkName.trim();
          }
        } else {
          await this.ensureNetwork(safeId);
          // Remove any stale container with the same name before launching cleanly with current quota.
          await this.docker(["rm", "-f", containerName]).catch(() => {});
          const runArgs = this.buildRunArgs(safeId, quota);
          await this.docker(runArgs);
        }
        const ts = this.now();
        const iso = new Date(ts).toISOString();
        this.runtime.set(safeId, {
          state: "running",
          startedAt: iso,
          lastActivityAt: iso,
          lastActivityMs: ts,
          appliedQuota: { preset: quota.preset, cpus: quota.cpus, memoryMb: quota.memoryMb },
          image: this.boxImage,
          containerName: resolvedContainer,
          networkName: resolvedNetwork,
          endpoint,
          port,
          error: null,
        });
        return this.statusForUser(safeId);
      } catch (error) {
        const translated = error instanceof HttpError
          ? error
          : (() => {
              const info = classifyDockerError(error, this.boxImage);
              return new HttpError(info.status, info.message, { appCode: "tenant-box-unavailable" });
            })();
        this.runtime.set(safeId, {
          state: "error",
          startedAt: null,
          lastActivityAt: null,
          lastActivityMs: this.now(),
          appliedQuota: null,
          image: this.boxImage,
          containerName,
          networkName,
          endpoint: null,
          port: null,
          error: translated.message ?? "启动 Box 失败",
        });
        throw translated;
      } finally {
        this.inFlight.delete(safeId);
      }
    })();

    this.inFlight.set(safeId, task);
    return task;
  }

  async stopBox(userId, { removeNetwork = false } = {}) {
    const safeId = validateUserId(userId);
    const { containerName, networkName } = this.namesFor(safeId);
    if (this.mode === "remote") {
      await this.requestManager(`/boxes/${encodeURIComponent(safeId)}/stop`, {
        userId: safeId,
        containerName,
        networkName,
        removeNetwork: Boolean(removeNetwork),
      });
    } else {
      await this.docker(["rm", "-f", containerName]).catch(() => {});
      if (removeNetwork) {
        await this.docker(["network", "rm", networkName]).catch(() => {});
      }
    }
    this.runtime.set(safeId, {
      state: "stopped",
      startedAt: null,
      lastActivityAt: null,
      lastActivityMs: 0,
      appliedQuota: null,
      image: this.boxImage,
      containerName,
      networkName,
      endpoint: null,
      port: null,
      error: null,
    });
    return this.statusForUser(safeId);
  }

  async sweepIdleBoxes() {
    const stopped = [];
    const currentMs = this.now();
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
