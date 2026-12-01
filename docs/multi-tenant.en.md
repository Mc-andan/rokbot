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

## Per-user execution containers (boxes)

Each user gets their own execution desktop container on demand; it is never pre-started and stops automatically when idle:

- one Docker network per user, so one user's container cannot reach another's over the network;
- every user's box runs the single box image configured on the Host; per-user custom images are not accepted;
- the resource quota defaults to 2 vCPU / 4 GB, optionally 4 vCPU / 8 GB, set per user on the Users page;
- the Users page shows each user's box status and lets you start (`/admin/api/users/<id>/box/start`) or stop it; deleting a user stops their box and cleans up the network.

## Known limitations (stage one)

1. **Host-level connector credentials are shared** across the whole Host; members cannot write or re-authorize Host-level connectors. Per-user credentials are a later stage.
2. **Config backup and auto-approval rules are Host-wide**: an administrator can export every user's webhook list among other things; auto-approval "always allow" rules and the audit log are only visible to administrators.
3. **A member's Bot cannot create another Bot through its tools yet**: the runtime cannot write an ownership record, so it is refused rather than creating a Bot that would fall to the primary administrator.
4. **Bots without an ownership record belong to the primary administrator**: Bots created by import, the migration gateway and similar paths default to the primary administrator.
5. **Closed-source harness built-in tools are not audited**: stage one only scopes the ports the RokBot runtime exposes to the core.
6. **Going back to an older build**: the old build does not understand `users[]`, so members' sessions and devices are equivalent to an administrator's there; and if you roll back and then upgrade again, data written to the legacy paths during the downgrade is hidden by the old copy. Nothing is lost, but be careful when switching back and forth.
