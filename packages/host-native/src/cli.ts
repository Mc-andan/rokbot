#!/usr/bin/env node
import path from 'node:path';
import type { BoxMode } from './box/client.js';
import { createHostServer } from './server/app.js';
import { newToken } from './util/ids.js';

function parseArgs(argv: string[]) {
  const opts: {
    port: number;
    host: string;
    dataDir: string;
    webDistDir?: string;
    adminPassword?: string;
    autoInit: boolean;
    demo: boolean;
    boxMode?: BoxMode;
    hostBoxWorkspaceDir?: string;
    hostBoxAllowedRoots?: string[];
    hostBoxFullFs?: boolean;
    hostBoxGuiEnabled?: boolean;
    hostBoxVncUrl?: string;
  } = {
    port: Number(process.env.PORT ?? '18990'),
    host: process.env.HOST ?? '127.0.0.1',
    dataDir: process.env.ROKBOT_DATA_DIR ?? './.data',
    webDistDir: process.env.ROKBOT_WEB_DIST,
    adminPassword: process.env.ROKBOT_ADMIN_PASSWORD,
    autoInit: true,
    demo: process.env.ROKBOT_DEMO_LLM !== '0',
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--port' && argv[i + 1]) opts.port = Number(argv[++i]);
    else if (a === '--host' && argv[i + 1]) opts.host = argv[++i]!;
    else if (a === '--data' && argv[i + 1]) opts.dataDir = argv[++i]!;
    else if (a === '--web-dist' && argv[i + 1]) opts.webDistDir = argv[++i]!;
    else if (a === '--admin-password' && argv[i + 1]) opts.adminPassword = argv[++i]!;
    else if (a === '--box-mode' && argv[i + 1]) {
      const m = argv[++i]!.trim().toLowerCase();
      if (m === 'remote' || m === 'host' || m === 'none') opts.boxMode = m;
    } else if (a === '--host-box-workspace' && argv[i + 1]) {
      opts.hostBoxWorkspaceDir = argv[++i]!;
    } else if (a === '--host-box-roots' && argv[i + 1]) {
      opts.hostBoxAllowedRoots = argv[++i]!
        .split(path.delimiter)
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (a === '--host-box-full-fs') {
      opts.hostBoxFullFs = true;
    } else if (a === '--host-box-gui' && argv[i + 1]) {
      const g = argv[++i]!.trim().toLowerCase();
      opts.hostBoxGuiEnabled = g !== 'off' && g !== 'false' && g !== '0';
    } else if (a === '--host-box-vnc-url' && argv[i + 1]) {
      opts.hostBoxVncUrl = argv[++i]!;
    } else if (a === '--no-auto-init') opts.autoInit = false;
    else if (a === '--demo') opts.demo = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: rokbot-host [--port 18990] [--host 127.0.0.1] [--data ./.data] [--web-dist <dir>] [--admin-password <pw>] [--box-mode remote|host|none] [--host-box-workspace <dir>] [--host-box-roots <paths>] [--host-box-full-fs] [--host-box-gui auto|on|off] [--host-box-vnc-url <url>] [--no-auto-init]',
      );
      process.exit(0);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const server = createHostServer({
    port: opts.port,
    host: opts.host,
    dataDir: opts.dataDir,
    webDistDir: opts.webDistDir,
    boxMode: opts.boxMode,
    hostBoxWorkspaceDir: opts.hostBoxWorkspaceDir,
    hostBoxAllowedRoots: opts.hostBoxAllowedRoots,
    hostBoxFullFs: opts.hostBoxFullFs,
    hostBoxGuiEnabled: opts.hostBoxGuiEnabled,
    hostBoxVncUrl: opts.hostBoxVncUrl,
    forceDemoLlm: opts.demo && !process.env.ROKBOT_DEMO_LLM ? undefined : opts.demo,
  });

  if (opts.autoInit && !server.auth.isInitialized()) {
    const pw = opts.adminPassword || newToken().slice(0, 16);
    const admin = server.auth.setupFirstRun({ username: 'admin', displayName: 'Admin', password: pw });
    console.log(`[rokbot-host] Initialized admin account: username=${admin.username} password=${pw}`);
  }

  await server.start(true);

  const adminUser = server.db.getFirstAdminUser();
  const publicUrl = (process.env.ROKBOT_PUBLIC_URL?.trim() || server.url).replace(/\/+$/, '');
  console.log(`[rokbot-host] Listening on ${server.url} (public=${publicUrl}, data=${server.db.dataDir})`);
  console.log(`[rokbot-host] Web UI: ${publicUrl}/web/ | Admin Console: ${publicUrl}/admin/`);
  console.log(
    `[rokbot-host] Demo LLM: ${server.router.isDemoForced() || !server.router.hasRealConfiguredKey() ? 'ON' : 'OFF'}`,
  );
  const boxMode = server.boxManager.getMode();
  if (boxMode === 'none') {
    console.log('[rokbot-host] Box Mode: none (Cloud Computer disabled)');
  } else if (boxMode === 'host') {
    const cfg = server.boxManager.getConfig();
    console.log(
      `[rokbot-host] Box Mode: host (deployment machine) workspace=${cfg.hostWorkspaceDir} fullFs=${cfg.hostFullFs} gui=${cfg.hostGuiEnabled} vnc=${cfg.hostVncUrl || 'disabled'}`,
    );
  } else {
    const boxEndpoint = server.boxManager.getDefaultEndpoint();
    if (boxEndpoint) {
      const desktopVnc = server.boxManager.getRemoteVncOrigin('desktop') ?? boxEndpoint.vncBaseUrl ?? 'disabled';
      console.log(
        `[rokbot-host] Box Mode: remote exec=${boxEndpoint.execBaseUrl} window=${boxEndpoint.windowBaseUrl} vnc=${desktopVnc}`,
      );
    } else {
      console.log('[rokbot-host] Box Mode: remote (unconfigured — set ROKBOT_BOX_EXEC_URL or switch to host/none)');
    }
  }
  if (adminUser) {
    console.log(`[rokbot-host] Account sign-in ready for @${adminUser.username}`);
  }

  const shutdown = async () => {
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[rokbot-host] Fatal error:', err);
  process.exit(1);
});
