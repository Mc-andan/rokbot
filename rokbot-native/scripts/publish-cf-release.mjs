#!/usr/bin/env node
/**
 * RokBot Cloudflare R2 Release Publisher & Incremental Delta Generator (RBDELTA1).
 *
 * Generates byte-verified RBDELTA1 incremental patches compatible with
 * android-native/app/src/main/java/dev/rokbot/nativeapp/DeltaPatcher.java,
 * builds update manifests (android.json, mac.json, win.json, linux.json, web.json,
 * releases.json) and a clean monochrome index.html download page, and uploads
 * them to Cloudflare R2 via `wrangler r2 object put --remote`.
 *
 * Usage:
 *   node scripts/publish-cf-release.mjs \
 *     --apk dist/RokBot-android-v0.1.34-release-signed.apk \
 *     --baseline-dir dist --max-baselines 5 \
 *     --bucket rokbot-updates \
 *     --domain https://updates.rokbot.cosfoc.com \
 *     --notes "Release notes..."
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

export const DELTA_MAGIC = Buffer.from('RBDELTA1', 'ascii');
export const LEGACY_DELTA_MAGIC = Buffer.from('GBDELTA1', 'ascii');
export const OP_EOF = 0x00;
export const OP_COPY = 0x01;
export const OP_INSERT = 0x02;
const BLOCK_SIZE = 4096;
const MIN_MATCH = 64;
const MAX_OP_LEN = 0x7fffffff;
const MAX_DELTA_RATIO = 0.92;

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hashSlice32(buf, off, len) {
  let h = 0x811c9dc5;
  const end = off + len;
  for (let i = off; i < end; i++) {
    h ^= buf[i];
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function indexZipEntries(buf) {
  const map = new Map();
  const limit = buf.length - 30;
  let i = 0;
  while (i < limit) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const compSize = buf.readUInt32LE(i + 18);
      const fpLen = Math.min(64, 30 + nameLen, buf.length - i);
      if (fpLen >= 30) {
        const key = hashSlice32(buf, i, fpLen);
        let arr = map.get(key);
        if (!arr) {
          arr = [];
          map.set(key, arr);
        }
        if (arr.length < 4) arr.push(i);
      }
      const next = i + 30 + nameLen + extraLen + compSize;
      if (next > i && next <= buf.length) {
        i = next;
        continue;
      }
    }
    i++;
  }
  return map;
}

function indexBlocks(buf) {
  const map = new Map();
  const limit = buf.length - BLOCK_SIZE;
  for (let off = 0; off <= limit; off += BLOCK_SIZE) {
    const key = hashSlice32(buf, off, 64);
    if (!map.has(key)) {
      map.set(key, off);
    }
  }
  return map;
}

function matchLength(baseBuf, baseOff, targetBuf, targetOff) {
  const maxLen = Math.min(baseBuf.length - baseOff, targetBuf.length - targetOff, MAX_OP_LEN);
  let matched = 0;
  const CHUNK = 65536;
  while (matched + CHUNK <= maxLen) {
    if (
      baseBuf.compare(
        targetBuf,
        targetOff + matched,
        targetOff + matched + CHUNK,
        baseOff + matched,
        baseOff + matched + CHUNK,
      ) === 0
    ) {
      matched += CHUNK;
    } else {
      break;
    }
  }
  while (matched < maxLen && baseBuf[baseOff + matched] === targetBuf[targetOff + matched]) {
    matched++;
  }
  return matched;
}

/** Generates a GZIP-compressed RBDELTA1 binary delta from baseBuf -> targetBuf. */
export function generateDelta(baseBuf, targetBuf) {
  if (!Buffer.isBuffer(baseBuf) || !Buffer.isBuffer(targetBuf)) {
    throw new TypeError('baseBuf and targetBuf must be Buffers');
  }

  const zipIndex = indexZipEntries(baseBuf);
  const blockIndex = indexBlocks(baseBuf);

  const ops = [];
  let pendingInsertStart = -1;
  let pendingInsertEnd = -1;

  const flushInsert = () => {
    if (pendingInsertStart >= 0 && pendingInsertEnd > pendingInsertStart) {
      ops.push({ type: OP_INSERT, start: pendingInsertStart, len: pendingInsertEnd - pendingInsertStart });
    }
    pendingInsertStart = -1;
    pendingInsertEnd = -1;
  };

  const pushCopy = (baseOff, len) => {
    flushInsert();
    const prev = ops[ops.length - 1];
    if (prev && prev.type === OP_COPY && prev.baseOff + prev.len === baseOff && prev.len + len <= MAX_OP_LEN) {
      prev.len += len;
    } else {
      ops.push({ type: OP_COPY, baseOff, len });
    }
  };

  let tPos = 0;
  let expectedBasePos = 0;
  const tLen = targetBuf.length;

  while (tPos < tLen) {
    let bestBaseOff = -1;
    let bestLen = 0;

    if (expectedBasePos >= 0 && expectedBasePos + MIN_MATCH <= baseBuf.length && tPos + MIN_MATCH <= tLen) {
      if (
        baseBuf[expectedBasePos] === targetBuf[tPos] &&
        baseBuf[expectedBasePos + 31] === targetBuf[tPos + 31] &&
        baseBuf[expectedBasePos + 63] === targetBuf[tPos + 63]
      ) {
        const m = matchLength(baseBuf, expectedBasePos, targetBuf, tPos);
        if (m >= MIN_MATCH) {
          bestBaseOff = expectedBasePos;
          bestLen = m;
        }
      }
    }

    if (
      bestLen < MIN_MATCH &&
      tPos + 30 <= tLen &&
      targetBuf[tPos] === 0x50 &&
      targetBuf[tPos + 1] === 0x4b &&
      targetBuf[tPos + 2] === 0x03 &&
      targetBuf[tPos + 3] === 0x04
    ) {
      const nameLen = targetBuf.readUInt16LE(tPos + 26);
      const fpLen = Math.min(64, 30 + nameLen, tLen - tPos);
      if (fpLen >= 30) {
        const candidates = zipIndex.get(hashSlice32(targetBuf, tPos, fpLen));
        if (candidates) {
          for (const candOff of candidates) {
            const m = matchLength(baseBuf, candOff, targetBuf, tPos);
            if (m > bestLen && m >= MIN_MATCH) {
              bestLen = m;
              bestBaseOff = candOff;
            }
          }
        }
      }
    }

    if (bestLen < MIN_MATCH && tPos + 64 <= tLen && (tPos & 63) === 0) {
      const candOff = blockIndex.get(hashSlice32(targetBuf, tPos, 64));
      if (candOff !== undefined) {
        const m = matchLength(baseBuf, candOff, targetBuf, tPos);
        if (m >= MIN_MATCH) {
          bestBaseOff = candOff;
          bestLen = m;
        }
      }
    }

    if (bestLen >= MIN_MATCH) {
      pushCopy(bestBaseOff, bestLen);
      tPos += bestLen;
      expectedBasePos = bestBaseOff + bestLen;
    } else {
      if (pendingInsertStart < 0) pendingInsertStart = tPos;
      const nextAlign = Math.min(tLen, (tPos & ~63) + 64);
      let step = Math.max(1, nextAlign - tPos);
      const pkIdx = targetBuf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), tPos + 1);
      if (pkIdx > tPos && pkIdx < tPos + step) {
        step = pkIdx - tPos;
      }
      tPos += step;
      pendingInsertEnd = tPos;
    }
  }
  flushInsert();

  let rawLen = 44 + 1;
  for (const op of ops) {
    rawLen += op.type === OP_COPY ? 1 + 8 + 4 : 1 + 4 + op.len;
  }

  const raw = Buffer.allocUnsafe(rawLen);
  let p = 0;
  DELTA_MAGIC.copy(raw, p);
  p += 8;
  raw.writeBigUInt64BE(BigInt(baseBuf.length), p);
  p += 8;
  raw.writeBigUInt64BE(BigInt(targetBuf.length), p);
  p += 8;
  raw.writeUInt32BE(ops.length >>> 0, p);
  p += 4;
  raw.fill(0, p, p + 16);
  p += 16;

  for (const op of ops) {
    if (op.type === OP_COPY) {
      raw[p++] = OP_COPY;
      raw.writeBigUInt64BE(BigInt(op.baseOff), p);
      p += 8;
      raw.writeUInt32BE(op.len >>> 0, p);
      p += 4;
    } else {
      raw[p++] = OP_INSERT;
      raw.writeUInt32BE(op.len >>> 0, p);
      p += 4;
      targetBuf.copy(raw, p, op.start, op.start + op.len);
      p += op.len;
    }
  }
  raw[p++] = OP_EOF;

  return zlib.gzipSync(raw, { level: 6 });
}

/** Applies a GZIP-compressed RBDELTA1 (or legacy GBDELTA1) patch onto baseBuf. */
export function applyDelta(baseBuf, deltaGzipBuf) {
  if (!Buffer.isBuffer(baseBuf) || !Buffer.isBuffer(deltaGzipBuf)) {
    throw new TypeError('baseBuf and deltaGzipBuf must be Buffers');
  }
  const raw = zlib.gunzipSync(deltaGzipBuf);
  if (raw.length < 45) throw new Error('Delta stream truncated');

  const magic = raw.subarray(0, 8);
  if (!magic.equals(DELTA_MAGIC) && !magic.equals(LEGACY_DELTA_MAGIC)) {
    throw new Error('Invalid delta magic header');
  }
  const baseSize = Number(raw.readBigUInt64BE(8));
  const targetSize = Number(raw.readBigUInt64BE(16));
  if (baseSize !== baseBuf.length) {
    throw new Error(`Base size mismatch: expected ${baseSize}, got ${baseBuf.length}`);
  }
  if (targetSize < 0 || targetSize > 512 * 1024 * 1024) {
    throw new Error(`Invalid target size: ${targetSize}`);
  }

  const out = Buffer.allocUnsafe(targetSize);
  let inPos = 44;
  let outPos = 0;
  let sawEof = false;

  while (inPos < raw.length) {
    const op = raw[inPos++];
    if (op === OP_EOF) {
      sawEof = true;
      break;
    }
    if (op === OP_COPY) {
      if (inPos + 12 > raw.length) throw new Error('Truncated OP_COPY');
      const baseOff = Number(raw.readBigUInt64BE(inPos));
      inPos += 8;
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (baseOff < 0 || baseOff + len > baseBuf.length) {
        throw new Error(`OP_COPY out of base bounds: off=${baseOff} len=${len}`);
      }
      if (outPos + len > targetSize) {
        throw new Error(`OP_COPY exceeds target size: outPos=${outPos} len=${len}`);
      }
      baseBuf.copy(out, outPos, baseOff, baseOff + len);
      outPos += len;
    } else if (op === OP_INSERT) {
      if (inPos + 4 > raw.length) throw new Error('Truncated OP_INSERT header');
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (inPos + len > raw.length) throw new Error('Truncated OP_INSERT payload');
      if (outPos + len > targetSize) {
        throw new Error(`OP_INSERT exceeds target size: outPos=${outPos} len=${len}`);
      }
      raw.copy(out, outPos, inPos, inPos + len);
      inPos += len;
      outPos += len;
    } else {
      throw new Error(`Unknown delta opcode: 0x${op.toString(16)}`);
    }
  }

  if (!sawEof) throw new Error('Delta stream missing OP_EOF');
  if (outPos !== targetSize) {
    throw new Error(`Reconstructed size mismatch: expected ${targetSize}, got ${outPos}`);
  }
  return out;
}

function findBuildToolsDir() {
  const roots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Library/Android/sdk'),
    path.join(os.homedir(), 'Android/Sdk'),
  ].filter(Boolean);

  for (const root of roots) {
    const btDir = path.join(root, 'build-tools');
    if (!fs.existsSync(btDir)) continue;
    const versions = fs
      .readdirSync(btDir)
      .filter((name) => /^\d+(\.\d+)*$/.test(name))
      .sort((a, b) => {
        const pa = a.split('.').map(Number);
        const pb = b.split('.').map(Number);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
          const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
          if (diff !== 0) return diff;
        }
        return 0;
      });
    if (versions.length > 0) {
      return path.join(btDir, versions[versions.length - 1]);
    }
  }
  throw new Error('Could not locate Android SDK build-tools (set ANDROID_HOME)');
}

function inspectApkMetadata(apkPath, buildToolsDir) {
  const aapt2 = path.join(buildToolsDir, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
  const apksigner = path.join(buildToolsDir, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');
  const badging = execFileSync(aapt2, ['dump', 'badging', apkPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const pkgLine = badging.split('\n').find((l) => l.startsWith('package:')) ?? '';
  const packageName = /name='([^']+)'/.exec(pkgLine)?.[1] ?? '';
  const versionCode = Number(/versionCode='([^']+)'/.exec(pkgLine)?.[1] ?? '0');
  const versionName = /versionName='([^']+)'/.exec(pkgLine)?.[1] ?? '';

  const certOut = execFileSync(apksigner, ['verify', '--print-certs', apkPath], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const certShaRaw = /certificate SHA-256 digest:\s*([0-9a-fA-F:]+)/.exec(certOut)?.[1] ?? '';
  const certificateSha256 = certShaRaw.replace(/[^0-9a-fA-F]/g, '').toLowerCase();

  if (!packageName || !versionCode || !versionName) {
    throw new Error(`Failed to parse APK metadata from ${apkPath}`);
  }
  if (certificateSha256.length !== 64) {
    throw new Error(`Failed to read signing certificate SHA-256 from ${apkPath}`);
  }
  const buf = fs.readFileSync(apkPath);
  return {
    filePath: path.resolve(apkPath),
    fileName: path.basename(apkPath),
    packageName,
    versionCode,
    versionName,
    certificateSha256,
    sha256: sha256Hex(buf),
    size: buf.length,
    mtimeMs: fs.statSync(apkPath).mtimeMs,
    buf,
  };
}

function readPackageVersion(relPath, fallback = '0.1.0') {
  try {
    const full = path.join(REPO_ROOT, relPath);
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    return typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version.trim() : fallback;
  } catch {
    return fallback;
  }
}

function parseArgs(argv) {
  const args = {
    apk: '',
    baselines: [],
    baselineDir: '',
    maxBaselines: 5,
    bucket: 'rokbot-updates',
    domain: 'https://updates.rokbot.cosfoc.com',
    channel: 'stable',
    notes: '',
    notesFile: '',
    desktopVersion: '',
    webVersion: '',
    stageDir: '',
    dryRun: false,
    notifyHost: '',
    hostToken: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${k}`);
      return v;
    };
    switch (k) {
      case '--apk':
        args.apk = next();
        break;
      case '--baselines':
        args.baselines = next()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case '--baseline-dir':
        args.baselineDir = next();
        break;
      case '--max-baselines':
        args.maxBaselines = Math.max(0, Number(next()) || 0);
        break;
      case '--bucket':
        args.bucket = next();
        break;
      case '--domain':
        args.domain = next().replace(/\/+$/, '');
        break;
      case '--channel':
        args.channel = next() === 'beta' ? 'beta' : 'stable';
        break;
      case '--notes':
        args.notes = next();
        break;
      case '--notes-file':
        args.notesFile = next();
        break;
      case '--desktop-version':
        args.desktopVersion = next();
        break;
      case '--web-version':
        args.webVersion = next();
        break;
      case '--stage-dir':
        args.stageDir = next();
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--notify-host':
        args.notifyHost = next().replace(/\/+$/, '');
        break;
      case '--host-token':
        args.hostToken = next();
        break;
      case '--help':
      case '-h':
        console.log(
          'Usage: node scripts/publish-cf-release.mjs --apk <path> [--baseline-dir <dir>] [--max-baselines 5] [--bucket rokbot-updates] [--domain https://updates.rokbot.cosfoc.com] [--channel stable|beta] [--notes "..."] [--dry-run] [--notify-host <url> --host-token <token>]',
        );
        process.exit(0);
      default:
        throw new Error(`Unknown flag: ${k}`);
    }
  }
  return args;
}

function renderLandingHtml({ target, androidManifest, deltas, domain, publishedAt }) {
  const deltaRows =
    deltas.length === 0
      ? `<tr><td colspan="4" class="empty">暂无历史增量补丁（下次发版自动生成）</td></tr>`
      : deltas
          .map((d) => {
            const savings = ((1 - d.size / target.size) * 100).toFixed(1);
            return `<tr>
              <td>v${escapeHtml(d.fromVersionName)} <span class="muted">(${d.fromVersionCode})</span></td>
              <td class="mono">${escapeHtml(d.fromApkSha256.slice(0, 10))}…</td>
              <td>${formatBytes(d.size)} <span class="badge">-${savings}%</span></td>
              <td><a href="${escapeHtml(d.url)}">下载补丁</a></td>
            </tr>`;
          })
          .join('\n');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>RokBot 更新与下载中心</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f6f7;
      --card: #ffffff;
      --text: #111113;
      --muted: #6b6b73;
      --border: #e5e5e9;
      --accent: #111113;
      --accent-text: #ffffff;
      --pill: #f0f0f3;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0c0c0e;
        --card: #151518;
        --text: #f4f4f6;
        --muted: #9a9aa4;
        --border: #26262c;
        --accent: #f4f4f6;
        --accent-text: #111113;
        --pill: #202026;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 40px 20px 64px;
    }
    .wrap { max-width: 760px; margin: 0 auto; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 28px;
      margin-bottom: 18px;
    }
    h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
    h2 { margin: 0 0 12px; font-size: 16px; letter-spacing: -0.01em; }
    p { margin: 0; color: var(--muted); font-size: 14px; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .pill {
      display: inline-flex;
      align-items: center;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--pill);
      font-size: 12px;
      color: var(--text);
    }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 40px;
      padding: 0 18px;
      border-radius: 999px;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      border: 1px solid var(--border);
      color: var(--text);
      background: transparent;
    }
    .btn.primary {
      background: var(--accent);
      color: var(--accent-text);
      border-color: var(--accent);
    }
    .notes {
      margin-top: 16px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--pill);
      font-size: 13px;
      white-space: pre-wrap;
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 500; }
    tr:last-child td { border-bottom: 0; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
    .muted { color: var(--muted); }
    .badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--pill);
      font-size: 11px;
      font-weight: 600;
      margin-left: 4px;
    }
    .empty { text-align: center; color: var(--muted); padding: 18px; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--pill);
    }
    a { color: var(--text); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>RokBot 更新中心</h1>
      <p>Cloudflare R2 全球分发 · 支持 RBDELTA1 增量更新与断点续传</p>
      <div class="meta">
        <span class="pill">Android v${escapeHtml(target.versionName)} (${target.versionCode})</span>
        <span class="pill">${formatBytes(target.size)}</span>
        <span class="pill">${escapeHtml(androidManifest.channel)}</span>
        <span class="pill">${escapeHtml(publishedAt.slice(0, 10))}</span>
      </div>
      ${androidManifest.releaseNotes ? `<div class="notes">${escapeHtml(androidManifest.releaseNotes)}</div>` : ''}
      <div class="actions">
        <a class="btn primary" href="${escapeHtml(domain)}/latest/RokBot-android-latest.apk">下载最新 Android APK</a>
        <a class="btn" href="${escapeHtml(androidManifest.apkUrl)}">下载 v${escapeHtml(target.versionName)} 固定包</a>
        <a class="btn" href="${escapeHtml(domain)}/android.json">android.json</a>
      </div>
      <p style="margin-top:16px" class="mono">SHA-256: ${escapeHtml(target.sha256)}</p>
    </div>

    <div class="card">
      <h2>Android 增量更新补丁 (RBDELTA1)</h2>
      <p style="margin-bottom:12px">已安装旧版本的客户端会自动匹配并仅下载差异补丁，校验 SHA-256 与签名证书后无损还原。</p>
      <table>
        <thead>
          <tr><th>起始版本</th><th>基准 SHA-256</th><th>补丁大小</th><th>操作</th></tr>
        </thead>
        <tbody>
          ${deltaRows}
        </tbody>
      </table>
    </div>

    <div class="card">
      <h2>Host 更新源配置</h2>
      <p>在 RokBot 设置 → 关于与更新 → Host 更新后端中填写上游源地址即可热生效（无需重启 Host）：</p>
      <p style="margin-top:10px"><code>${escapeHtml(domain)}</code></p>
      <p style="margin-top:10px">Manifest: <code>${escapeHtml(domain)}/android.json</code> · <code>${escapeHtml(domain)}/mac.json</code> · <code>${escapeHtml(domain)}/web.json</code></p>
    </div>
  </div>
</body>
</html>
`;
}

function r2Put(bucket, key, filePath, contentType, cacheControl) {
  console.log(`[r2 put] ${bucket}/${key} (${formatBytes(fs.statSync(filePath).size)})`);
  execFileSync(
    'wrangler',
    [
      'r2',
      'object',
      'put',
      `${bucket}/${key}`,
      '--file',
      filePath,
      '--remote',
      '--content-type',
      contentType,
      '--cache-control',
      cacheControl,
    ],
    { stdio: 'inherit' },
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.apk) {
    throw new Error('--apk is required');
  }
  const buildToolsDir = findBuildToolsDir();
  const target = inspectApkMetadata(args.apk, buildToolsDir);
  const publishedAt = new Date().toISOString();
  const releaseNotes = args.notesFile
    ? fs.readFileSync(args.notesFile, 'utf8').trim()
    : args.notes.trim();

  console.log(`Target APK: ${target.fileName}`);
  console.log(`  package: ${target.packageName}`);
  console.log(`  version: ${target.versionName} (${target.versionCode})`);
  console.log(`  size:    ${formatBytes(target.size)}`);
  console.log(`  sha256:  ${target.sha256}`);
  console.log(`  cert:    ${target.certificateSha256}`);

  // Collect baseline candidates
  const candidatePaths = new Set(args.baselines.map((p) => path.resolve(p)));
  if (args.baselineDir && fs.existsSync(args.baselineDir)) {
    for (const entry of fs.readdirSync(args.baselineDir)) {
      if (/^RokBot-android-v.*-release-signed\.apk$/i.test(entry)) {
        candidatePaths.add(path.resolve(args.baselineDir, entry));
      }
    }
  }
  candidatePaths.delete(target.filePath);

  const inspectedBaselines = [];
  const seenBaseSha = new Set([target.sha256]);
  for (const candPath of candidatePaths) {
    if (!fs.existsSync(candPath)) continue;
    try {
      const meta = inspectApkMetadata(candPath, buildToolsDir);
      if (meta.packageName !== target.packageName) continue;
      if (meta.certificateSha256 !== target.certificateSha256) continue;
      if (meta.versionCode >= target.versionCode) continue;
      if (seenBaseSha.has(meta.sha256)) continue;
      seenBaseSha.add(meta.sha256);
      inspectedBaselines.push(meta);
    } catch (err) {
      console.warn(`  [skip baseline] ${path.basename(candPath)}: ${err.message}`);
    }
  }
  inspectedBaselines.sort((a, b) => b.versionCode - a.versionCode || b.mtimeMs - a.mtimeMs);
  const selectedBaselines = inspectedBaselines.slice(0, args.maxBaselines);

  const stageDir = args.stageDir
    ? path.resolve(args.stageDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-cf-release-'));
  const deltaDir = path.join(stageDir, 'deltas');
  fs.mkdirSync(deltaDir, { recursive: true });

  const versionPrefix = `releases/android/v${target.versionName}`;
  const apkKey = `${versionPrefix}/${target.fileName}`;
  const latestApkKey = `latest/RokBot-android-latest.apk`;
  const apkUrl = `${args.domain}/${apkKey}`;

  const deltas = [];
  const deltaFilesToUpload = [];

  for (const base of selectedBaselines) {
    const t0 = Date.now();
    const deltaBuf = generateDelta(base.buf, target.buf);
    const reconstructed = applyDelta(base.buf, deltaBuf);
    const reconSha = sha256Hex(reconstructed);
    if (reconSha !== target.sha256) {
      throw new Error(`Delta verification FAILED for ${base.fileName}: expected ${target.sha256}, got ${reconSha}`);
    }
    const ratio = deltaBuf.length / target.size;
    if (ratio >= MAX_DELTA_RATIO) {
      console.log(
        `  [delta skipped] ${base.fileName}: ${formatBytes(deltaBuf.length)} (${(ratio * 100).toFixed(1)}% of full APK)`,
      );
      continue;
    }
    const shortBaseSha = base.sha256.slice(0, 10);
    const deltaFileName = `from-v${base.versionName}-${base.versionCode}-${shortBaseSha}.rbdelta`;
    const deltaKey = `${versionPrefix}/deltas/${deltaFileName}`;
    const deltaOutPath = path.join(deltaDir, deltaFileName);
    fs.writeFileSync(deltaOutPath, deltaBuf);
    const savings = ((1 - ratio) * 100).toFixed(1);
    console.log(
      `  [delta ok] ${base.fileName} -> v${target.versionName}: ${formatBytes(deltaBuf.length)} (saved ${savings}%, verified in ${Date.now() - t0}ms)`,
    );
    deltas.push({
      format: 'RBDELTA1',
      fromVersionName: base.versionName,
      fromVersionCode: base.versionCode,
      fromApkSha256: base.sha256,
      baseSha256: base.sha256,
      sha256: sha256Hex(deltaBuf),
      size: deltaBuf.length,
      url: `${args.domain}/${deltaKey}`,
    });
    deltaFilesToUpload.push({ key: deltaKey, filePath: deltaOutPath });
  }

  const androidManifest = {
    ok: true,
    schema: 'rokbot-android-native-update/v1',
    channel: args.channel,
    packageName: target.packageName,
    versionName: target.versionName,
    versionCode: target.versionCode,
    buildId: `cf-${target.versionName}-${target.sha256.slice(0, 8)}`,
    certificateSha256: target.certificateSha256,
    sha256: target.sha256,
    apkSha256: target.sha256,
    size: target.size,
    apkSize: target.size,
    url: apkUrl,
    apkUrl,
    latestUrl: `${args.domain}/${latestApkKey}`,
    releaseNotes,
    publishedAt,
    deltas,
  };

  const desktopVersion = args.desktopVersion || readPackageVersion('desktop-app/package.json', '0.1.0');
  const webVersion = args.webVersion || readPackageVersion('packages/web-ui/package.json', '0.1.0');

  const buildDesktopManifest = (platform) => ({
    ok: true,
    platform,
    version: desktopVersion,
    versionName: desktopVersion,
    notes: releaseNotes,
    releaseNotes,
    url: `${args.domain}/index.html`,
    downloadUrl: `${args.domain}/index.html`,
    pubDate: publishedAt,
    publishedAt,
    track: args.channel,
  });

  const webManifest = {
    ok: true,
    platform: 'web',
    version: webVersion,
    versionName: webVersion,
    notes: releaseNotes,
    releaseNotes,
    url: `${args.domain}/index.html`,
    downloadUrl: `${args.domain}/index.html`,
    pubDate: publishedAt,
    publishedAt,
    track: args.channel,
  };

  const releasesIndex = {
    ok: true,
    updatedAt: publishedAt,
    domain: args.domain,
    channel: args.channel,
    android: androidManifest,
    mac: buildDesktopManifest('mac'),
    win: buildDesktopManifest('win'),
    linux: buildDesktopManifest('linux'),
    web: webManifest,
  };

  const androidJsonPath = path.join(stageDir, 'android.json');
  const macJsonPath = path.join(stageDir, 'mac.json');
  const winJsonPath = path.join(stageDir, 'win.json');
  const linuxJsonPath = path.join(stageDir, 'linux.json');
  const webJsonPath = path.join(stageDir, 'web.json');
  const releasesJsonPath = path.join(stageDir, 'releases.json');
  const indexHtmlPath = path.join(stageDir, 'index.html');

  fs.writeFileSync(androidJsonPath, JSON.stringify(androidManifest, null, 2) + '\n');
  fs.writeFileSync(macJsonPath, JSON.stringify(releasesIndex.mac, null, 2) + '\n');
  fs.writeFileSync(winJsonPath, JSON.stringify(releasesIndex.win, null, 2) + '\n');
  fs.writeFileSync(linuxJsonPath, JSON.stringify(releasesIndex.linux, null, 2) + '\n');
  fs.writeFileSync(webJsonPath, JSON.stringify(webManifest, null, 2) + '\n');
  fs.writeFileSync(releasesJsonPath, JSON.stringify(releasesIndex, null, 2) + '\n');
  fs.writeFileSync(indexHtmlPath, renderLandingHtml({ target, androidManifest, deltas, domain: args.domain, publishedAt }));

  console.log(`Staged artifacts in ${stageDir} (${deltas.length} verified deltas).`);

  if (args.dryRun) {
    console.log('[dry-run] Skipping R2 upload.');
    return;
  }

  r2Put(args.bucket, apkKey, target.filePath, 'application/vnd.android.package-archive', 'public, max-age=31536000, immutable');
  for (const d of deltaFilesToUpload) {
    r2Put(args.bucket, d.key, d.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable');
  }
  r2Put(args.bucket, latestApkKey, target.filePath, 'application/vnd.android.package-archive', 'public, max-age=300');

  for (const key of ['android.json', 'local/updates/android.json', 'updates/android.json']) {
    r2Put(args.bucket, key, androidJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  }
  r2Put(args.bucket, 'mac.json', macJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  r2Put(args.bucket, 'win.json', winJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  r2Put(args.bucket, 'linux.json', linuxJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  r2Put(args.bucket, 'web.json', webJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  r2Put(args.bucket, 'releases.json', releasesJsonPath, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  r2Put(args.bucket, 'index.html', indexHtmlPath, 'text/html; charset=utf-8', 'public, max-age=60, must-revalidate');

  if (args.notifyHost) {
    const headers = { 'Content-Type': 'application/json' };
    if (args.hostToken) headers.Authorization = `Bearer ${args.hostToken}`;
    console.log(`[notify host] POST ${args.notifyHost}/local/updates/sync`);
    const resp = await fetch(`${args.notifyHost}/local/updates/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ notify: true, platforms: ['android', 'mac', 'web'] }),
    });
    console.log(`[notify host] HTTP ${resp.status} ${await resp.text()}`);
  }

  console.log(`\nPublished v${target.versionName} (${target.versionCode}) to ${args.domain}/`);
  if (!args.stageDir) {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    console.error('publish-cf-release failed:', err);
    process.exit(1);
  });
}
