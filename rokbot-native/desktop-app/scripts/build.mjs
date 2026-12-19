import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isRelease = process.argv.includes('--release');

async function ensureMacIcns(logoDir) {
  const icnsPath = path.join(logoDir, 'rokbot-icon-mac.icns');
  try {
    const st = await fs.stat(icnsPath);
    if (st.size > 0) return;
  } catch {
    // Missing: generate on macOS from 1024px source icon
  }
  if (process.platform !== 'darwin') return;
  const candidates = [
    path.join(logoDir, 'rokbot-icon-mac-1024.png'),
    path.join(logoDir, 'rokbot-icon-1024.png'),
  ];
  let sourcePng = null;
  for (const c of candidates) {
    try {
      await fs.stat(c);
      sourcePng = c;
      break;
    } catch {
      // continue
    }
  }
  if (!sourcePng) return;
  const iconsetDir = path.join('/tmp', `rokbot-build-icon-${process.pid}.iconset`);
  await fs.rm(iconsetDir, { recursive: true, force: true });
  await fs.mkdir(iconsetDir, { recursive: true });
  const sizes = [
    [16, 'icon_16x16.png'],
    [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'],
    [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'],
    [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'],
    [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'],
    [1024, 'icon_512x512@2x.png'],
  ];
  try {
    for (const [px, name] of sizes) {
      await execFileAsync('sips', ['-z', String(px), String(px), sourcePng, '--out', path.join(iconsetDir, name)]);
    }
    await execFileAsync('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath]);
    console.log('Generated desktop-app/assets/logo/rokbot-icon-mac.icns');
  } finally {
    await fs.rm(iconsetDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function copyDir(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDir(s, d);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

async function run() {
  const distDir = path.join(root, 'dist');
  await fs.mkdir(path.join(distDir, 'main'), { recursive: true });
  await fs.mkdir(path.join(distDir, 'preload'), { recursive: true });

  await Promise.all([
    build({
      entryPoints: [path.join(root, 'src/main/index.ts')],
      outfile: path.join(distDir, 'main/index.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      sourcemap: !isRelease,
      minify: isRelease,
    }),
    build({
      entryPoints: [path.join(root, 'src/preload/index.ts')],
      outfile: path.join(root, 'dist/preload/index.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      sourcemap: !isRelease,
      minify: isRelease,
    }),
  ]);

  // Copy logos and notification sounds from @rokbot/design-tokens into desktop-app/assets.
  const tokensAssets = path.resolve(root, '..', 'packages', 'design-tokens', 'assets');
  const localAssets = path.join(root, 'assets');
  await copyDir(tokensAssets, localAssets);
  await ensureMacIcns(path.join(localAssets, 'logo'));

  // Bundle rokbot-tailcat sidecar binary when available on macOS so desktop Tailcat works out of the box.
  if (process.platform === 'darwin') {
    const tailcatCandidates = [
      process.env.ROKBOT_TAILCAT_BIN || '',
      path.resolve(root, '..', 'mac', 'dist', 'network', 'rokbot-tailcat'),
      '/Users/hongfaqiu/workspace/rokbot/mac/dist/network/rokbot-tailcat',
      '/Applications/RokBot.app/Contents/Resources/rokbot-tailcat',
    ].filter(Boolean);
    const destBinDir = path.join(localAssets, 'bin');
    const destBinPath = path.join(destBinDir, 'rokbot-tailcat');
    for (const candidate of tailcatCandidates) {
      try {
        const st = await fs.stat(candidate);
        if (st.isFile() && st.size > 0) {
          await fs.mkdir(destBinDir, { recursive: true });
          await fs.copyFile(candidate, destBinPath);
          await fs.chmod(destBinPath, 0o755);
          console.log(`Bundled rokbot-tailcat from ${candidate} -> desktop-app/assets/bin/rokbot-tailcat`);
          break;
        }
      } catch {
        // try next candidate
      }
    }
  }

  // Copy built web-ui dist when available; otherwise fall back to stub-web.
  const webUiDist = path.resolve(root, '..', 'packages', 'web-ui', 'dist');
  const destWebDist = path.join(root, 'web-dist');
  await fs.rm(destWebDist, { recursive: true, force: true });
  try {
    const st = await fs.stat(webUiDist);
    if (!st.isDirectory()) {
      throw new Error(`${webUiDist} is not a directory`);
    }
    await copyDir(webUiDist, destWebDist);
    console.log('Copied @rokbot/web-ui dist -> desktop-app/web-dist');
  } catch (err) {
    if (isRelease) {
      throw new Error(
        `Missing @rokbot/web-ui dist at ${webUiDist}. Build @rokbot/web-ui before running desktop release build.`,
        { cause: err },
      );
    }
    await copyDir(path.join(root, 'stub-web'), destWebDist);
    console.log('Using stub-web -> desktop-app/web-dist (packages/web-ui/dist not built yet)');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
