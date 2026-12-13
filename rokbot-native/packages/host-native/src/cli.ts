#!/usr/bin/env node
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
    else if (a === '--no-auto-init') opts.autoInit = false;
    else if (a === '--demo') opts.demo = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: rokbot-host [--port 18990] [--host 127.0.0.1] [--data ./.data] [--web-dist <dir>] [--admin-password <pw>] [--no-auto-init]',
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
    forceDemoLlm: opts.demo && !process.env.ROKBOT_DEMO_LLM ? undefined : opts.demo,
  });

  if (opts.autoInit && !server.auth.isInitialized()) {
    const pw = opts.adminPassword || newToken().slice(0, 16);
    const admin = server.auth.setupFirstRun({ username: 'admin', displayName: 'Admin', password: pw });
    console.log(`[rokbot-host] Initialized admin account: username=${admin.username} password=${pw}`);
  }

  await server.start(true);

  const adminUser = server.db.getFirstAdminUser();
  let pairingCode = '';
  if (adminUser) {
    const key = server.auth.createPairingKey(adminUser.id, adminUser.id);
    pairingCode = key.code;
  }

  console.log(`[rokbot-host] Listening on ${server.url} (data=${server.db.dataDir})`);
  console.log(`[rokbot-host] Web UI: ${server.url}/web/ | Admin Console: ${server.url}/admin/`);
  console.log(
    `[rokbot-host] Demo LLM: ${server.router.isDemoForced() || !server.router.hasRealConfiguredKey() ? 'ON' : 'OFF'}`,
  );
  const boxEndpoint = server.boxManager.getDefaultEndpoint();
  if (boxEndpoint) {
    const desktopVnc = server.boxManager.getRemoteVncOrigin('desktop') ?? boxEndpoint.vncBaseUrl ?? 'disabled';
    console.log(
      `[rokbot-host] Cloud Box: exec=${boxEndpoint.execBaseUrl} window=${boxEndpoint.windowBaseUrl} vnc=${desktopVnc}`,
    );
  }
  if (pairingCode) {
    console.log(`[rokbot-host] One-time pairing code (5m): ${pairingCode}`);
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
