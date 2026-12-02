# Multiple users (multi-tenant)

One Host can be shared by several people: an administrator runs the Host, while ordinary users (members) only use the Bots they own. Each person's Bots, memories, notes, library, canvases, devices and sessions are invisible to everyone else, and another person's resources return the same 404 as a resource that does not exist. This page explains how to turn it on, how to use it, and what it cannot do yet.

> Hit a specific error (such as HTTP 503 on per-user `box/start` inside a container, `mergedMemoryFiles: 0` on rollback, or member sign-in refusal)? See the [multi-user troubleshooting guide](multi-tenant-troubleshooting.en.md).

## Roles

| Role | Can do |
| --- | --- |
| Administrator (`admin`) | Sign in to the admin console; add, edit and remove users, change roles, disable/enable, issue pairing codes, reset passwords; read and write every Host-level setting; see the whole Host's usage report |
| Member (`member`) | **Cannot sign in to the admin console** (gets a 403, no session is created; the UI shows a friendly notice pointing to the client / web client sign-in at `/web/login`); signs in to the client and web client with their own username and password or a pairing code the admin issued; manages only the Bots, memories, notes, library, canvases and devices they own; reads inherited Host settings read-only through client APIs such as `POST /api/getHostSettings` (personal timezone and `displayName` remain writable), while **`GET`/`PUT /local/model` returns 403** rather than a read-only 200 |

Besides the primary administrator (`id: default`) there can be more administrators. An administrator cannot disable or demote the account they are signed in with, and the last administrator cannot be removed.

## Adding users

Two ways, both from the **Account & system -> Users** page of the admin console.

1. **Create the account directly.** On the Users page, create a user with a username and password. Without a role it is a member. Its directory is created together with the account; a failure rolls back, so no account is left without a workspace.
2. **Self-service invite link.** Generate a single-use invite link on the Users page (revocable). Send it to the person; they open the public landing page (`/invite/<token>`) and set their own username and password. The link stops working once used (subsequent `GET /api/public/invites/<token>` calls return 410 Gone).

Members cannot change Host settings themselves, but they **can change their own password** (account settings in the client or web client). An administrator can also reset any user's password or issue them a pairing code — which means an administrator can sign in as that user; today that is the main way a member is onboarded.

## Data isolation

Multi-tenant data lives under two separate root directories:

- **`ROKBOT_DATA_DIR` (defaults to `/data` inside the Host container)**:
  - Account and ownership metadata: `/data/tenants.json`, `/data/tenants-migration.json`
  - Per-user library and profile: `/data/tenants/<user id>/library/`, `/data/tenants/<user id>/library-index.json`, `/data/tenants/<user id>/profile.json` (the primary administrator `default` keeps `/data/user-profile.json`)
  - Member notes: `/data/tenants/<user id>/notes/` (the primary administrator `default` keeps `/data/notes/`)
- **`ROKBOT_HOST_DATA_DIR` (defaults to `/data/runtime/host-data` in image mode, or `<dataDir>/host-data` in bare source mode)**:
  - Runtime ownership mirror: `<ROKBOT_HOST_DATA_DIR>/tenants/bot-owners.json` (`/data/runtime/host-data/tenants/bot-owners.json` in image deployments; the runtime uses it to pick which user's memory directory a Bot reads/writes)
  - Per-user memory and box workspace: `<ROKBOT_HOST_DATA_DIR>/tenants/<user id>/user-memory/`, `<ROKBOT_HOST_DATA_DIR>/tenants/<user id>/box-workspace/`

Every gateway and local entry point checks ownership:

- A member's Bot cannot read or write another person's Bot (transcripts, renaming, rolling back a conversation, deleting, attachments, group chats, sending messages); `/events` frames are filtered by channel and Bot; a member's connector status check no longer starts an OAuth authorization on someone else's behalf.
- Another person's resource and a resource that does not exist return the same 404; path traversals return 400 / 403 / 409; Host-level writes (and `/local/model`) return 403 to members.

## Upgrading and migrating

On the first start of a multi-user Host, existing data is migrated under the primary administrator:

- `agents/*` are recorded as the primary administrator's;
- `<ROKBOT_HOST_DATA_DIR>/user-memory/` is copied atomically into `<ROKBOT_HOST_DATA_DIR>/tenants/default/user-memory/`;
- `<ROKBOT_DATA_DIR>/library/` and `library-index.json` are copied atomically into `<ROKBOT_DATA_DIR>/tenants/default/`; originals are kept, modification times are preserved, and symbolic links are not followed and are recorded in `tenants-migration.json`.

The migration is idempotent; restarting does not copy again.

### Rollback and explicit re-migration

To go back to an older build after upgrading, besides switching images back (`rokbot rollback`) you can merge multi-user data back into the legacy paths:

```bash
rokbot tenants status [--json]         # migration state: completed / rolled_back / pending
rokbot tenants rollback [-y] [--json]  # merge EVERY user's data back into legacy paths, mark rolled_back
rokbot tenants migrate [-y] [--json]   # explicitly re-migrate back to completed after a rollback
```

Observed behavior:

- `rokbot tenants rollback` stops the Host first, performs the merge in a one-shot container on the same image, then restarts it. Output lists per-user merge counts for **every user** (`user-memory/`, `library/`, and `notes/`).
- If a non-primary user has a memory or note filename that collides with the primary administrator's file, rollback preserves the primary file and writes the member's differing file under `merged-from-<userId>/`.
- Each user's data under `tenants/<id>/` is kept and not deleted.
- **Restarting the same multi-tenant Host respects `rolled_back`** and does NOT automatically re-migrate. Run `rokbot tenants migrate` explicitly (or `node host/tools/host-tenant.mjs migrate` in source mode) when you are ready to switch back to multi-tenant mode; files written to legacy paths while rolled back are merged forward into `tenants/default/`.
- In source mode (or when invoking `host/tools/host-tenant.mjs` directly), pass both directory roots via `ROKBOT_DATA_DIR` / `ROKBOT_HOST_DATA_DIR` (or `--data-dir` / `--host-data-dir`; the tool also checks `ROKBOT_STATE_DIR` and auto-detects `<dataDir>/runtime/host-data`).

## Per-user execution containers (boxes)

Each user gets their own execution desktop container on demand; it is never pre-started and stops automatically when idle:

- one Docker network per user, so one user's container cannot reach another's over the network;
- every user's box runs the single box image configured on the Host (`ROKBOT_BOX_IMAGE` forwarded from `.env` into the `host` container); per-user custom images are not accepted;
- the resource quota defaults to 2 vCPU / 4 GB, optionally 4 vCPU / 8 GB, set per user on the Users page;
- the Users page shows each user's box status (not started / starting / running / failed / disabled, endpoint/port and last error), lets you start (`/admin/api/users/<id>/box/start`) or stop (`/admin/api/users/<id>/box/stop`) it with one click, and **both `box/stop` and deleting a user stop the container and remove its isolated Docker network**.

### Prerequisites for `box/start` in image mode

The default image-mode `host` container is hardened (`cap_drop: ALL`, `no-new-privileges:true`) and ships with **no `docker` CLI and no `/var/run/docker.sock` mount**. Therefore:

1. Without an external Box Manager or host Docker access, clicking **Start box** or calling `POST /admin/api/users/<id>/box/start` returns an actionable **HTTP 503** explaining how to enable it (never a raw 500), and the Users page displays a runtime availability banner at the top.
2. To enable per-user on-demand boxes, pick one of three options:
   - **Recommended (external box manager API)**: Set `ROKBOT_BOX_MANAGER_URL` (and optional `ROKBOT_BOX_MANAGER_TOKEN`) in `.env` so an external/host-side service handles `POST /boxes/:userId/start` and `POST /boxes/:userId/stop` without exposing the Docker socket to the public gateway container.
   - **Source / host-native mode**: Run the Host process directly on a host machine that has the Docker CLI and daemon access.
   - **Custom Docker socket mount (security caveat)**: Provide a `docker` binary and `/var/run/docker.sock` mount in a custom Compose override. Mounting `docker.sock` grants host-root equivalence, so only use this in trusted private networks.

## Known limitations (stage one)

1. **Host-level connector credentials are shared** across the whole Host; members cannot write or re-authorize Host-level connectors. Per-user credentials are a later stage.
2. **Config backup and auto-approval rules are Host-wide**: an administrator can export every user's webhook list among other things; auto-approval "always allow" rules and the audit log are only visible to administrators.
3. **A member's Bot cannot create another Bot through its tools yet**: the runtime cannot write an ownership record, so it is refused rather than creating a Bot that would fall to the primary administrator.
4. **Bots without an ownership record belong to the primary administrator**: Bots created by import, the migration gateway and similar paths default to the primary administrator.
5. **Closed-source harness built-in tools are not audited**: stage one only scopes the ports the RokBot runtime exposes to the core.
6. **Going back to an older build**: the old build does not understand `users[]`, so members' sessions and devices are equivalent to an administrator's there; when you later run `rokbot tenants migrate`, newer files written to the legacy paths during the downgrade are merged forward into `tenants/default/`. Nothing is lost, but be careful when switching back and forth.
