import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isRelease = process.argv.includes('--release');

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
