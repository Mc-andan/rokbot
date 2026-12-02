# Multiple users (multi-tenant)

One Host can be shared by several people: an administrator runs the Host, while ordinary users (members) only use the Bots they own. Each person's Bots, memories, notes, library, canvases, devices and sessions are invisible to everyone else, and another person's resources return the same 404 as a resource that does not exist. This page explains how to turn it on, how to use it, and what it cannot do yet.

> This is **stage one**. Per-user execution containers (boxes) are in place, but Host-level connector credentials, config backup and auto-approval are still shared across the whole Host; see "Known limitations" at the end.

## Roles

| Role | Can do |
| --- | --- |
| Administrator (`admin`) | Sign in to the admin console; add, edit and remove users, change roles, disable/enable, issue pairing codes, reset passwords; read and write every Host-level setting; see the whole Host's usage report |
| Member (`member`) | **Cannot sign in to the admin console** (gets a 403, no session is created); signs in to the client and web client with their own username and password or a pairing code the admin issued; manages only the Bots, memories, notes, library, canvases and devices they own; reads Host-level settings read-only through the client |

Besides the primary administrator (`id: default`) there can be more administrators. An administrator cannot disable or demote the account they are signed in with, and the last administrator cannot be removed.

## Adding users

Two ways, both from the **Users** page of the admin console.

1. **Create the account directly.** On the Users page, create a user with a username and password. Without a role it is a member. Its directory is created together with the account; a failure rolls back, so no account is left without a workspace.
2. **Self-service invite link.** Generate a single-use invite link on the Users page (revocable). Send it to the person; they open the public landing page (`/invite/<token>`) and set their own username and password. The link stops working once used.

Members cannot change Host settings themselves, but they **can change their own password** (account settings in the client or web client). An administrator can also reset any user's password or issue them a pairing code — which means an administrator can sign in as that user; today that is the main way a member is onboarded.

## Data isolation

- Bot ownership is stored in `tenants.json` and mirrored to `host-data/tenants/bot-owners.json` for the Bot runtime (the runtime uses it to pick which user's memory directory to use).
- Each user's data lives under `tenants/<user id>/`: memory (`user-memory/`), library (`library/`) and notes (`notes/`). The primary administrator's (`default`) profile stays in `user-profile.json`.
- Every gateway entry point checks ownership: a member's Bot cannot read or write another person's Bot (transcripts, renaming, rolling back a conversation, deleting, attachments, group chats, sending messages); `/events` frames are filtered by channel and Bot; a member's connector status check no longer starts an OAuth authorization on someone else's behalf.
- Another person's resource and a resource that does not exist return the same 404; Host-level writes return 403 to members.

## Upgrading and migrating

On the first start of a multi-user Host, existing data is migrated under the primary administrator:

- `agents/*` are recorded as the primary administrator's;
- `user-memory/`, `library/` and `library-index.json` are copied atomically into `tenants/default/`, the originals are kept, modification times are preserved, symbolic links are not followed and are recorded in `tenants-migration.json`.

The migration is idempotent; restarting does not copy again.

### Rollback

To go back to an older build after upgrading, besides switching images back (`rokbot rollback`) you can first merge the per-user data back into the legacy paths:

```bash
rokbot tenants status      # migration state: completed / rolled_back / pending
rokbot tenants rollback    # merge each user's data back into the legacy paths, mark rolled_back
```

`tenants rollback` stops the Host first, performs the merge in a one-shot container on the same image, then restarts it. Each user's data is kept under `tenants/<id>/` and not deleted; upgrading again re-migrates automatically (in source mode, run `node host/tools/host-tenant.mjs rollback` on the Host directly).

## Configurable box allocation modes (3 tiers)

The Host supports three box allocation modes configurable in `tenants.json` (`tenantBox`) and the admin console **Users** page. Legacy stores without `tenantBox` automatically backfill the safe `per-user` default without restarting the Host:

```jsonc
{
  "tenantBox": {
    "mode": "per-user",
    "shared": {
      "image": "rokbot-box:latest",
      "cpuLimit": 4,
      "memoryMb": 8192,
      "idleStopMinutes": 60
    },
    "perUser": {
      "defaultPreset": "standard",
      "maxRunning": 8
    },
    "advanced": {
      "provider": "local-docker",
      "externalUrl": null,
      "pool": { "maxContainers": 8, "defaultPreset": "standard" },
      "perUserOverrides": {}
    }
  }
}
```

### Mode semantics

1. **`shared` (single shared container)**:
   - Runs a single named container (`rokbot-tenant-box-shared`) shared across all users; idle reclamation stops the shared container as a whole.
   - **Filesystem isolation & rationale**: Uses a **Docker named volume (`/data/users`) + `0711` root directory + deterministic non-root POSIX UID/GID (`20000–59999`) + `0700` per-user directory (`/data/users/<userId>`) + per-request `--user <uid>:<uid> -w /data/users/<userId>`**. A named volume is chosen over host bind mounts because macOS Docker Desktop (VirtioFS) and similar bind layers can override container `chown`/`chmod`; on a named volume, Linux ext4 enforces POSIX permissions in-kernel so another user gets `Permission denied` on both `cat /data/users/<other>/...` and `ls /data/users` (cannot enumerate sibling users).
   - Security boundary: shared mode shares one container network/kernel namespace; choose `per-user` or `advanced` for container-level and network-level isolation.

2. **`per-user` (default)**:
   - Launches one on-demand container and one dedicated Docker bridge network per user;
   - All users run the Host-configured box image (per-user custom images are rejected);
   - `perUser.defaultPreset` (`standard` 2 vCPU / 4 GB or `high` 4 vCPU / 8 GB) and `perUser.maxRunning` are configurable.

3. **`advanced`**:
   - Supports `provider=local-docker` and `provider=external` (`externalUrl` / `ROKBOT_BOX_MANAGER_URL`);
   - Supports `perUserOverrides` to upgrade a user's preset (`"high"`) or route them to a `dedicatedHost` (`{"preset": "high", "dedicatedHost": "https://..."}`);
   - When active containers reach `pool.maxContainers`, new start requests enter a **FIFO queue** (`HTTP 202` with `state: "queued"` and queue position) and are promoted automatically as slots open.

### Admin API & Console UI

- `GET / PUT /admin/api/tenant-settings`: reads and updates `tenantBox`; mode transitions immediately stop legacy containers and remove stale networks without restarting the Host.
- `GET /admin/api/users`: each user's `box` object includes `effectiveMode`, `provider`, and `queue` status.
- The admin **Users** page displays the active mode banner at the top and requires secondary confirmation explaining the container cleanup impact before switching modes.

## Known limitations (stage one)

1. **Host-level connector credentials are shared** across the whole Host; members cannot write or re-authorize Host-level connectors. Per-user credentials are a later stage.
2. **Config backup and auto-approval rules are Host-wide**: an administrator can export every user's webhook list among other things; auto-approval "always allow" rules and the audit log are only visible to administrators.
3. **A member's Bot cannot create another Bot through its tools yet**: the runtime cannot write an ownership record, so it is refused rather than creating a Bot that would fall to the primary administrator.
4. **Bots without an ownership record belong to the primary administrator**: Bots created by import, the migration gateway and similar paths default to the primary administrator.
5. **Closed-source harness built-in tools are not audited**: stage one only scopes the ports the RokBot runtime exposes to the core.
6. **Going back to an older build**: the old build does not understand `users[]`, so members' sessions and devices are equivalent to an administrator's there; and if you roll back and then upgrade again, data written to the legacy paths during the downgrade is hidden by the old copy. Nothing is lost, but be careful when switching back and forth.
