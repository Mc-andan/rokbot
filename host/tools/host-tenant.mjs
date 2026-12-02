#!/usr/bin/env node
// Command-line control over the multi-tenant data migration, for `rokbot tenants`.
//
// `status`  prints the migration state recorded in tenants.json / tenants-migration.json.
// `rollback` calls TenantStore.rollbackMigration(): it merges the per-user copies back into the
//           legacy paths and marks the migration rolled_back, so an older Host build (which only
//           reads the legacy paths) sees the data written while the new build was running.
//
// This tool never calls TenantStore.load(): load() re-runs migrateLegacyData() whenever the status
// is not "completed", which would silently undo a rollback. It loads the raw JSON store and calls
// rollbackMigration() directly, so `status` and `rollback` observe and change only what is on disk.
//
// Usage: node tools/host-tenant.mjs <status|rollback> [--data-dir <dir>]
import { resolve } from "node:path";
import { TenantStore } from "../server/tenants.mjs";
import { readJson } from "../server/storage.mjs";

const HELP = `用法：node tools/host-tenant.mjs <status|rollback> [--data-dir <dir>]

  status     显示多租户迁移状态（completed / rolled_back / pending）
  rollback   把各用户的数据合并回旧路径，并把迁移标记为 rolled_back

--data-dir   数据目录，默认 ROKBOT_DATA_DIR / GROKBOT_DATA_DIR / /data`;

function parseArgs(argv) {
  const args = { command: argv[0] ?? "help", dataDir: null };
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === "--data-dir") args.dataDir = argv[++i];
  }
  return args;
}

function dataDirOf(args) {
  return resolve(
    args.dataDir ??
      process.env.ROKBOT_DATA_DIR ??
      process.env.GROKBOT_DATA_DIR ??
      "/data",
  );
}

// Reads tenants.json and tenants-migration.json without migrating. The store value is what
// rollbackMigration() mutates, so we must hand it a loaded JsonStore.
async function openStore(dataDir) {
  const store = new TenantStore(dataDir);
  await store.store.load();
  return store;
}

async function status(dataDir) {
  const store = await openStore(dataDir);
  const migration = store.store.value.migration ?? null;
  const log = await readJson(store.migrationLogPath, null);
  const state = migration?.status ?? "pending";
  const migratedAt = migration?.migratedAt ?? migration?.completedAt ?? log?.migratedAt ?? null;
  return {
    dataDir,
    status: state,
    migratedAt,
    completedAt: migratedAt,
    rolledBackAt: migration?.rolledBackAt ?? log?.rolledBackAt ?? null,
    primaryUserId: store.primaryUserId,
    defaultTenantId: store.defaultTenantId,
    ownedBots: Object.keys(store.store.value.botOwners ?? {}).length,
  };
}

async function rollback(dataDir) {
  const store = await openStore(dataDir);
  const before = store.store.value.migration?.status ?? "pending";
  if (before === "rolled_back") {
    return { dataDir, status: "rolled_back", alreadyRolledBack: true };
  }
  const result = await store.rollbackMigration();
  return { dataDir, ...result, alreadyRolledBack: false };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "help" || args.command === "--help" || args.command === "-h") {
    console.log(HELP);
    return 0;
  }
  const dataDir = dataDirOf(args);
  if (args.command === "status") {
    console.log(JSON.stringify(await status(dataDir), null, 2));
    return 0;
  }
  if (args.command === "rollback") {
    console.log(JSON.stringify(await rollback(dataDir), null, 2));
    return 0;
  }
  console.error(`未知命令：${args.command}\n\n${HELP}`);
  return 2;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`[host-tenant] ${error?.message ?? error}`);
    process.exit(1);
  },
);
