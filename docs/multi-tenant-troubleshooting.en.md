# Multi-User (Multi-Tenant) Troubleshooting Guide

This guide lists concrete errors observed in real multi-tenant deployments, their root causes, and copy-pasteable fixes. For general feature documentation, see [Multiple users (multi-tenant)](multi-tenant.en.md).

---

## 1. Clicking "Start box" or calling `/admin/api/users/<id>/box/start` returns 503 (previously 500 `ENOENT`)

### Symptom
- The Users page displays: `This Host cannot directly start or stop per-user boxes; check Docker access or configure an external box manager.`
- Or `POST /admin/api/users/<id>/box/start` returns HTTP 503 with the unified top-level error code `code: "tenant-box-unavailable"` (previously HTTP 500 with `[selfhost] request failed: ENOENT` in container logs).
- The granular reason is reported in `boxRuntime.reasonCode` on `GET /admin/api/tenant-settings` and `GET /admin/api/users` (as well as in the `error` message).

### Root cause
The default image-mode `host` container runs hardened (`cap_drop: ALL`, `no-new-privileges:true`) with neither a `docker` CLI binary nor `/var/run/docker.sock` mounted inside.

### Fixes (pick one)
1. **Recommended: Configure an external box manager service**
   Set the manager URL and optional bearer token in `.env` and restart:
   ```bash
   ROKBOT_BOX_MANAGER_URL=http://host.docker.internal:19090
   ROKBOT_BOX_MANAGER_TOKEN=your-strong-shared-token
   ```
   ```bash
   rokbot up
   ```
   The external service implements `POST /boxes/:userId/start` (returning optional `{ endpoint, port, containerName, networkName }`) and `POST /boxes/:userId/stop` (accepting `removeNetwork`).
2. **Source / host-native mode**: Run the Host process directly on a host machine that has the Docker CLI and daemon access.
3. **Custom Docker socket mount (trusted private networks only)**:
   Mount `/var/run/docker.sock` and a `docker` binary into `host` via a Compose override with matching GID permissions. Remember that `docker.sock` grants host-root equivalence.

### Sub-error quick reference (`box/start` 503 top-level `code: "tenant-box-unavailable"`; inspect `boxRuntime.reasonCode`)
- `docker-cli-missing` (`spawn docker ENOENT`): the `docker` CLI binary is not installed in the container. Configure `ROKBOT_BOX_MANAGER_URL`, run Host directly on the host machine, or mount the `docker` binary.
- `docker-socket-permission` (`permission denied`): container user lacks permission on `/var/run/docker.sock`. Fix group permissions or switch to `ROKBOT_BOX_MANAGER_URL`.
- `docker-daemon-unreachable` (`Cannot connect to the Docker daemon`): Docker daemon is stopped or `/var/run/docker.sock` is not mounted.
- `box-image-missing` (`找不到 Box 镜像`): `ROKBOT_BOX_IMAGE` is missing on the Docker host. Verify with `docker image inspect <image>`.

---

## 2. `rokbot tenants status` / `rollback` fails with `"[object Object]" is not valid JSON`

### Symptom
Running `rokbot tenants status` or `rokbot tenants rollback` exits with code 1:
```text
错误："[object Object]" is not valid JSON
```

### Root cause
Older `scripts/cli/lib/ops.mjs` passed the `{ status, stdout, stderr }` object returned by `capture()` directly into `JSON.parse()`.

### Fix
Upgrade to the fixed CLI and run:
```bash
node bin/rokbot.mjs tenants status --home <instance-dir> --json
node bin/rokbot.mjs tenants rollback --home <instance-dir> -y
```

---

## 3. Rollback reports `mergedMemoryFiles: 0` and memory files are missing from the legacy directory

### Symptom
Running `host/tools/host-tenant.mjs rollback --data-dir /data` merges `library/` files, yet reports `mergedMemoryFiles: 0` and `/data/runtime/host-data/user-memory/` stays empty.

### Root cause
Multi-tenant data uses **two separate root directories**:
- `ROKBOT_DATA_DIR` (default `/data`): stores `tenants.json`, `tenants/<id>/library/`, `tenants/<id>/notes/`.
- `ROKBOT_HOST_DATA_DIR` (default `/data/runtime/host-data` in image mode; `<dataDir>/host-data` in bare source mode): stores `tenants/bot-owners.json` and `tenants/<id>/user-memory/`.

Older `host-tenant.mjs` ignored `ROKBOT_HOST_DATA_DIR` and looked in `/data/host-data`.

### Fix
- Use the updated `host-tenant.mjs` (honors `ROKBOT_HOST_DATA_DIR` / `GROKBOT_HOST_DATA_DIR` / `ROKBOT_STATE_DIR` and auto-detects `<dataDir>/runtime/host-data`), or pass both flags explicitly:
  ```bash
  node host/tools/host-tenant.mjs rollback \
    --data-dir /data \
    --host-data-dir /data/runtime/host-data
  ```

---

## 4. Where does member data go during rollback, and how are filename collisions handled?

- Rollback merges **every user's** `user-memory/`, `library/`, and `notes/` back to the legacy directories and reports per-user counts.
- Library files live under `library/<agentId>/<file>` (UUIDs never collide across users).
- If a member has a memory or note file with the **same relative path** as the primary administrator (`default`) and different contents (for example `profile.md`), the primary user's file is preserved and the member's copy is placed under `user-memory/merged-from-<userId>/` or `notes/merged-from-<userId>/` (counted in `conflictFiles`).

---

## 5. Does restarting the same Host after rollback undo `rolled_back`? How do I re-migrate?

- After the fix, `TenantStore.load()` respects `rolled_back` across restarts and **does NOT automatically re-migrate**.
- When you are ready to return to multi-tenant mode and bring forward any files written to legacy paths while rolled back, run:
  ```bash
  rokbot tenants migrate --home <instance-dir> -y
  ```
  Or directly in source mode:
  ```bash
  node host/tools/host-tenant.mjs migrate --data-dir <dataDir> --host-data-dir <hostDataDir>
  ```

---

## 6. Member receives HTTP 403 at `/admin` or `/local/model`

- **Expected security behavior**: The Host admin console and model provider credentials/routes are restricted to administrators.
- Members should sign in via the desktop app, mobile app, or web client (`/web/login`, linked directly from the 403 notice and login error).
- Members can still read non-sensitive inherited Host settings via `POST /api/getHostSettings` and update their own `userTimeZone`, `displayName`, and password (`POST /local/account/password`).

---

## 7. `user.box.image` shows `rokbot-box:latest`, or `rokbot init` fails pulling a local-only image

1. **`user.box.image` shows `rokbot-box:latest`**: Ensure `docker-compose.images.yml` (or `compose.yaml`) includes `ROKBOT_BOX_IMAGE: ${ROKBOT_BOX_IMAGE:-}` under `services.host.environment`, set `ROKBOT_BOX_IMAGE` in `.env`, and run `rokbot up`.
2. **`rokbot init --mode image` fails pulling a local tag** (such as `rokbot-box-input:7891cb0`): pass `--no-pull` when initializing with locally built/loaded images:
   ```bash
   rokbot init --mode image --no-pull --host-image <host-image> --box-image <box-image>
   ```

---

## 8. Quick read-only diagnostic commands

```bash
# 1. Inspect instance & container health
rokbot status --home <instance-dir> --json

# 2. Inspect multi-tenant migration state (non-mutating)
rokbot tenants status --home <instance-dir> --json

# 3. Inspect effective container env vars and both tenant roots
docker exec <host-container> env | grep -E 'ROKBOT_(DATA_DIR|HOST_DATA_DIR|BOX_IMAGE|BOX_MANAGER)'
docker exec <host-container> ls -la /data/tenants /data/runtime/host-data/tenants
```
