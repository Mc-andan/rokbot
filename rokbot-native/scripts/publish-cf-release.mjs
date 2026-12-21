#!/usr/bin/env node
/**
 * RokBot Multi-Platform Cloudflare R2 Release Publisher & Incremental Delta Generator (RBDELTA1).
 *
 * Supports Android (.apk), macOS (.dmg + .zip), iOS (.ipa + OTA manifest.plist),
 * Web UI (.tar.gz), Windows, and Linux releases hosted on Cloudflare R2.
 *
 * Generates byte-verified RBDELTA1 incremental patches compatible with both
 * android-native DeltaPatcher.java and desktop-app applyRbDeltaBuffer().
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
const PK_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Hex(fs.readFileSync(filePath));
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

function escapeXml(raw) {
  return escapeHtml(raw);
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
      const searchEnd = Math.min(tLen, tPos + step + 4);
      if (searchEnd > tPos + 1) {
        const pkIdx = targetBuf.subarray(tPos + 1, searchEnd).indexOf(PK_HEADER);
        if (pkIdx >= 0 && pkIdx + 1 < step) {
          step = pkIdx + 1;
        }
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

function inspectIpaMetadata(ipaPath) {
  const entriesOut = execFileSync('unzip', ['-Z1', ipaPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const entries = entriesOut.split(/\r?\n/).filter(Boolean);
  const plistEntry = entries.find((e) => /^Payload\/[^/]+\.app\/Info\.plist$/.test(e));
  if (!plistEntry) {
    throw new Error(`Could not locate Info.plist inside IPA: ${ipaPath}`);
  }
  const hasProfile = entries.some((e) => /^Payload\/[^/]+\.app\/embedded\.mobileprovision$/.test(e));
  const rawPlist = execFileSync('unzip', ['-p', ipaPath, plistEntry], { maxBuffer: 4 * 1024 * 1024 });
  const jsonText = execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], {
    input: rawPlist,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const info = JSON.parse(jsonText);
  const buf = fs.readFileSync(ipaPath);
  return {
    filePath: path.resolve(ipaPath),
    fileName: path.basename(ipaPath),
    bundleId: String(info.CFBundleIdentifier ?? 'dev.rokbot.app'),
    versionName: String(info.CFBundleShortVersionString ?? '0.1.0'),
    versionCode: Number.parseInt(String(info.CFBundleVersion ?? '1'), 10) || 1,
    provisioned: hasProfile,
    sha256: sha256Hex(buf),
    size: buf.length,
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

export function buildAttachmentDisposition(fileName) {
  const safeName = String(fileName || 'download')
    .replace(/[\r\n"\\]+/g, '_')
    .trim() || 'download';
  return `attachment; filename="${safeName}"`;
}

function urlBasename(rawUrl) {
  if (!rawUrl) return '';
  try {
    return path.basename(new URL(rawUrl).pathname);
  } catch {
    return path.basename(String(rawUrl).split('?')[0]);
  }
}

async function fetchExistingManifest(url) {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'RokBot-Updater/1.0',
      },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

function renderOtaManifestPlist({ ipaUrl, bundleId, versionName, title = 'RokBot' }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>items</key>
  <array>
    <dict>
      <key>assets</key>
      <array>
        <dict>
          <key>kind</key>
          <string>software-package</string>
          <key>url</key>
          <string>${escapeXml(ipaUrl)}</string>
        </dict>
      </array>
      <key>metadata</key>
      <dict>
        <key>bundle-identifier</key>
        <string>${escapeXml(bundleId)}</string>
        <key>bundle-version</key>
        <string>${escapeXml(versionName)}</string>
        <key>kind</key>
        <string>software</string>
        <key>title</key>
        <string>${escapeXml(title)}</string>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`;
}

function parseArgs(argv) {
  const args = {
    apk: '',
    baselines: [],
    baselineDir: '',
    maxBaselines: 5,
    macDmg: '',
    macZip: '',
    macVersion: '',
    macNotarized: false,
    macTeamId: '33R6USA42W',
    macBaselines: [],
    winExe: '',
    winPortable: '',
    winZip: '',
    winVersion: '',
    winBaselines: [],
    iosIpa: '',
    iosVersion: '',
    iosBuild: 0,
    iosBundleId: '',
    iosTeamId: '33R6USA42W',
    iosProvisioned: null,
    iosBaselines: [],
    webDist: '',
    webVersion: '',
    bucket: 'rokbot-updates',
    domain: 'https://updates.rokbot.cosfoc.com',
    channel: 'stable',
    notes: '',
    notesFile: '',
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
        args.baselines = next().split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case '--baseline-dir':
        args.baselineDir = next();
        break;
      case '--max-baselines':
        args.maxBaselines = Math.max(0, Number(next()) || 0);
        break;
      case '--mac-dmg':
        args.macDmg = next();
        break;
      case '--mac-zip':
        args.macZip = next();
        break;
      case '--mac-version':
      case '--desktop-version':
        args.macVersion = next();
        break;
      case '--mac-notarized':
        args.macNotarized = true;
        break;
      case '--mac-team-id':
        args.macTeamId = next();
        break;
      case '--mac-baselines':
        args.macBaselines = next().split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case '--win-exe':
        args.winExe = next();
        break;
      case '--win-portable':
        args.winPortable = next();
        break;
      case '--win-zip':
        args.winZip = next();
        break;
      case '--win-version':
        args.winVersion = next();
        break;
      case '--win-baselines':
        args.winBaselines = next().split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case '--ios-ipa':
        args.iosIpa = next();
        break;
      case '--ios-version':
        args.iosVersion = next();
        break;
      case '--ios-build':
        args.iosBuild = Number(next()) || 0;
        break;
      case '--ios-bundle-id':
        args.iosBundleId = next();
        break;
      case '--ios-team-id':
        args.iosTeamId = next();
        break;
      case '--ios-provisioned':
        args.iosProvisioned = next() === '1';
        break;
      case '--ios-baselines':
        args.iosBaselines = next().split(',').map((s) => s.trim()).filter(Boolean);
        break;
      case '--web-dist':
        args.webDist = next();
        break;
      case '--web-version':
        args.webVersion = next();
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
        console.log('Usage: node scripts/publish-cf-release.mjs [--apk ...] [--mac-dmg ... --mac-zip ...] [--ios-ipa ...] [--web-dist ...] [--dry-run]');
        process.exit(0);
      default:
        throw new Error(`Unknown flag: ${k}`);
    }
  }
  return args;
}

function renderDeltaTable(deltas, targetSize, label) {
  if (!Array.isArray(deltas) || deltas.length === 0) return '';
  const rows = deltas
    .map((d) => {
      const fromLabel = d.fromVersionName
        ? `v${escapeHtml(d.fromVersionName)}${d.fromVersionCode ? ` (${d.fromVersionCode})` : ''}`
        : d.fromVersion
          ? `v${escapeHtml(d.fromVersion)}`
          : 'baseline';
      const baseSha = String(d.fromApkSha256 ?? d.fromSha256 ?? '');
      const savings = targetSize > 0 ? ((1 - d.size / targetSize) * 100).toFixed(1) : '0.0';
      return `<tr>
        <td>${fromLabel}</td>
        <td class="mono">${escapeHtml(baseSha.slice(0, 10))}…</td>
        <td>${formatBytes(d.size)} <span class="badge">-${savings}%</span></td>
        <td><a href="${escapeHtml(d.url)}">下载补丁</a></td>
      </tr>`;
    })
    .join('\n');
  return `<div class="delta-block">
    <h3>${escapeHtml(label)} 增量补丁 (RBDELTA1)</h3>
    <table>
      <thead><tr><th>起始版本</th><th>基准 SHA-256</th><th>补丁大小</th><th>操作</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function renderLandingHtml({ domain, publishedAt, channel, releaseNotes, android, mac, win, ios, web }) {
  const macDmgFile = urlBasename(mac?.dmgUrl || mac?.downloadUrl);
  const macZipFile = urlBasename(mac?.zipUrl);
  const macCard = mac
    ? `<div class="card">
        <div class="card-head">
          <h2>macOS Desktop</h2>
          <span class="pill">v${escapeHtml(mac.version ?? mac.versionName ?? '-')} · arm64</span>
        </div>
        <div class="meta">
          ${mac.teamId ? `<span class="pill">Team ${escapeHtml(mac.teamId)}</span>` : ''}
          ${mac.notarized ? `<span class="pill">Developer ID · 已公证</span>` : `<span class="pill">Developer ID 签名</span>`}
          ${mac.dmgSize ? `<span class="pill">DMG ${formatBytes(mac.dmgSize)}</span>` : ''}
        </div>
        <div class="actions">
          <a class="btn primary" href="${escapeHtml(mac.dmgUrl || mac.downloadUrl)}"${macDmgFile ? ` download="${escapeHtml(macDmgFile)}"` : ''}>下载 macOS DMG</a>
          ${mac.zipUrl ? `<a class="btn" href="${escapeHtml(mac.zipUrl)}"${macZipFile ? ` download="${escapeHtml(macZipFile)}"` : ''}>下载 App ZIP</a>` : ''}
          ${mac.latestDmgUrl ? `<a class="btn" href="${escapeHtml(mac.latestDmgUrl)}"${macDmgFile ? ` download="${escapeHtml(macDmgFile)}"` : ''}>固定最新 DMG</a>` : ''}
          <a class="btn" href="${escapeHtml(domain)}/mac.json">mac.json</a>
        </div>
        ${mac.dmgSha256 ? `<p class="mono sha">DMG SHA-256: ${escapeHtml(mac.dmgSha256)}</p>` : ''}
        ${renderDeltaTable(mac.deltas, mac.size || 0, 'macOS')}
      </div>`
    : '';

  const winExeFile = urlBasename(win?.exeUrl);
  const winZipFile = urlBasename(win?.zipUrl);
  const winPortFile = urlBasename(win?.portableUrl);
  const winCard = win && (win.exeUrl || win.zipUrl || win.portableUrl || win.sha256)
    ? `<div class="card">
        <div class="card-head">
          <h2>Windows Desktop</h2>
          <span class="pill">v${escapeHtml(win.version ?? win.versionName ?? '-')} · x64</span>
        </div>
        <div class="meta">
          ${win.exeSize ? `<span class="pill">安装包 ${formatBytes(win.exeSize)}</span>` : ''}
          ${win.size ? `<span class="pill">ZIP ${formatBytes(win.size)}</span>` : ''}
          <span class="pill">${escapeHtml(win.track || channel)}</span>
        </div>
        <div class="actions">
          ${win.exeUrl ? `<a class="btn primary" href="${escapeHtml(win.exeUrl)}"${winExeFile ? ` download="${escapeHtml(winExeFile)}"` : ''}>下载 Windows 安装包 (.exe)</a>` : ''}
          ${win.zipUrl ? `<a class="btn ${win.exeUrl ? '' : 'primary'}" href="${escapeHtml(win.zipUrl)}"${winZipFile ? ` download="${escapeHtml(winZipFile)}"` : ''}>下载便携包 (.zip)</a>` : ''}
          ${win.latestZipUrl ? `<a class="btn" href="${escapeHtml(win.latestZipUrl)}"${winZipFile ? ` download="${escapeHtml(winZipFile)}"` : ''}>固定最新 ZIP</a>` : ''}
          ${win.portableUrl ? `<a class="btn" href="${escapeHtml(win.portableUrl)}"${winPortFile ? ` download="${escapeHtml(winPortFile)}"` : ''}>Portable (.exe)</a>` : ''}
          <a class="btn" href="${escapeHtml(domain)}/win.json">win.json</a>
        </div>
        ${win.exeSha256 ? `<p class="mono sha">EXE SHA-256: ${escapeHtml(win.exeSha256)}</p>` : ''}
        ${win.sha256 && win.sha256 !== win.exeSha256 ? `<p class="mono sha">ZIP SHA-256: ${escapeHtml(win.sha256)}</p>` : ''}
        ${renderDeltaTable(win.deltas, win.size || 0, 'Windows')}
      </div>`
    : '';

  const iosIpaFile = urlBasename(ios?.ipaUrl || ios?.downloadUrl);
  const iosCard = ios
    ? `<div class="card">
        <div class="card-head">
          <h2>iOS Native</h2>
          <span class="pill">v${escapeHtml(ios.versionName ?? ios.version ?? '-')}${ios.versionCode ? ` (${ios.versionCode})` : ''}</span>
        </div>
        <div class="meta">
          ${ios.teamId ? `<span class="pill">Team ${escapeHtml(ios.teamId)}</span>` : ''}
          <span class="pill">${ios.provisioned ? '已含描述文件 · 支持 OTA' : '开发签名归档 (待登记设备描述文件)'}</span>
          ${ios.size ? `<span class="pill">IPA ${formatBytes(ios.size)}</span>` : ''}
        </div>
        <div class="actions">
          ${ios.provisioned && ios.itmsServicesUrl ? `<a class="btn primary" href="${escapeHtml(ios.itmsServicesUrl)}">Safari 一键 OTA 安装</a>` : ''}
          <a class="btn ${ios.provisioned ? '' : 'primary'}" href="${escapeHtml(ios.ipaUrl || ios.downloadUrl)}"${iosIpaFile ? ` download="${escapeHtml(iosIpaFile)}"` : ''}>下载 IPA</a>
          ${ios.latestUrl ? `<a class="btn" href="${escapeHtml(ios.latestUrl)}"${iosIpaFile ? ` download="${escapeHtml(iosIpaFile)}"` : ''}>固定最新 IPA</a>` : ''}
          ${ios.otaManifestUrl ? `<a class="btn" href="${escapeHtml(ios.otaManifestUrl)}">manifest.plist</a>` : ''}
          <a class="btn" href="${escapeHtml(domain)}/ios.json">ios.json</a>
        </div>
        ${ios.sha256 ? `<p class="mono sha">IPA SHA-256: ${escapeHtml(ios.sha256)}</p>` : ''}
        ${renderDeltaTable(ios.deltas, ios.size || 0, 'iOS')}
      </div>`
    : '';

  const androidApkFile = urlBasename(android?.apkUrl || android?.url);
  const androidCard = android
    ? `<div class="card">
        <div class="card-head">
          <h2>Android Native</h2>
          <span class="pill">v${escapeHtml(android.versionName ?? '-')}${android.versionCode ? ` (${android.versionCode})` : ''}</span>
        </div>
        <div class="meta">
          <span class="pill">APK v3 签名</span>
          ${android.apkSize || android.size ? `<span class="pill">${formatBytes(android.apkSize || android.size)}</span>` : ''}
          <span class="pill">${escapeHtml(android.channel || channel)}</span>
        </div>
        <div class="actions">
          <a class="btn primary" href="${escapeHtml(android.apkUrl || android.url || `${domain}/latest/RokBot-android-latest.apk`)}"${androidApkFile ? ` download="${escapeHtml(androidApkFile)}"` : ''}>下载最新 APK</a>
          <a class="btn" href="${escapeHtml(android.latestUrl || `${domain}/latest/RokBot-android-latest.apk`)}"${androidApkFile ? ` download="${escapeHtml(androidApkFile)}"` : ''}>固定最新链接</a>
          <a class="btn" href="${escapeHtml(domain)}/android.json">android.json</a>
        </div>
        ${android.apkSha256 || android.sha256 ? `<p class="mono sha">APK SHA-256: ${escapeHtml(android.apkSha256 || android.sha256)}</p>` : ''}
        ${renderDeltaTable(android.deltas, android.apkSize || android.size || 0, 'Android')}
      </div>`
    : '';

  const webFile = urlBasename(web?.downloadUrl || web?.url);
  const webCard = web
    ? `<div class="card">
        <div class="card-head">
          <h2>Web UI 静态包</h2>
          <span class="pill">v${escapeHtml(web.version ?? web.versionName ?? '-')}</span>
        </div>
        <div class="meta">
          ${web.size ? `<span class="pill">${formatBytes(web.size)}</span>` : ''}
          <span class="pill">${escapeHtml(web.track || channel)}</span>
        </div>
        <div class="actions">
          <a class="btn primary" href="${escapeHtml(web.downloadUrl || web.url)}"${webFile ? ` download="${escapeHtml(webFile)}"` : ''}>下载 Web 静态包 (.tar.gz)</a>
          ${web.latestUrl ? `<a class="btn" href="${escapeHtml(web.latestUrl)}"${webFile ? ` download="${escapeHtml(webFile)}"` : ''}>固定最新包</a>` : ''}
          <a class="btn" href="${escapeHtml(domain)}/web.json">web.json</a>
        </div>
        ${web.sha256 ? `<p class="mono sha">SHA-256: ${escapeHtml(web.sha256)}</p>` : ''}
      </div>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>RokBot 全平台更新与下载中心</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f6f7; --card: #ffffff; --text: #111113; --muted: #6b6b73;
      --border: #e5e5e9; --accent: #111113; --accent-text: #ffffff; --pill: #f0f0f3;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0c0c0e; --card: #151518; --text: #f4f4f6; --muted: #9a9aa4;
        --border: #26262c; --accent: #f4f4f6; --accent-text: #111113; --pill: #202026;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
      background: var(--bg); color: var(--text); line-height: 1.5; padding: 36px 20px 64px;
    }
    .wrap { max-width: 820px; margin: 0 auto; }
    .hero { margin-bottom: 20px; }
    .hero h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -0.02em; }
    .hero p { margin: 0; color: var(--muted); font-size: 14px; }
    .notes {
      margin-top: 14px; padding: 12px 14px; border-radius: 14px;
      background: var(--card); border: 1px solid var(--border); font-size: 13px; white-space: pre-wrap;
    }
    .card {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 20px; padding: 24px; margin-bottom: 16px;
    }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    h2 { margin: 0; font-size: 18px; letter-spacing: -0.01em; }
    h3 { margin: 16px 0 8px; font-size: 13px; color: var(--muted); font-weight: 600; }
    p { margin: 0; color: var(--muted); font-size: 13px; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .pill {
      display: inline-flex; align-items: center; padding: 3px 10px;
      border-radius: 999px; background: var(--pill); font-size: 12px; color: var(--text);
    }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; height: 36px; padding: 0 16px;
      border-radius: 999px; font-size: 13px; font-weight: 600; text-decoration: none;
      border: 1px solid var(--border); color: var(--text); background: transparent;
    }
    .btn.primary { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
    .sha { margin-top: 12px; word-break: break-all; }
    .delta-block { margin-top: 12px; border-top: 1px solid var(--border); padding-top: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 500; }
    tr:last-child td { border-bottom: 0; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; background: var(--pill); font-size: 11px; font-weight: 600; margin-left: 4px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; padding: 2px 6px; border-radius: 6px; background: var(--pill); }
    a { color: var(--text); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1>RokBot 全平台更新中心</h1>
      <p>Cloudflare R2 全球分发 · 支持 RBDELTA1 增量更新与 Range 断点续传 · 更新于 ${escapeHtml(publishedAt.slice(0, 19).replace('T', ' '))} UTC</p>
      ${releaseNotes ? `<div class="notes">${escapeHtml(releaseNotes)}</div>` : ''}
    </div>
    ${macCard}
    ${winCard}
    ${iosCard}
    ${androidCard}
    ${webCard}
    <div class="card">
      <h2>Host 更新源配置</h2>
      <p>在 RokBot「设置 → 关于与更新 → Host 更新后端」中填写以下地址，保存后热生效（无需重启 Host）：</p>
      <p style="margin-top:10px"><code>${escapeHtml(domain)}</code></p>
      <p style="margin-top:8px">清单元数据：<code>android.json</code> · <code>ios.json</code> · <code>mac.json</code> · <code>win.json</code> · <code>web.json</code> · <code>releases.json</code></p>
    </div>
  </div>
</body>
</html>
`;
}

function r2Put(bucket, key, filePath, contentType, cacheControl, contentDisposition = '') {
  const size = fs.statSync(filePath).size;
  const timeoutMs = size > 50 * 1024 * 1024 ? 300_000 : 120_000;
  const maxAttempts = 3;
  const cliArgs = [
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
  ];
  if (contentDisposition) {
    cliArgs.push('--content-disposition', contentDisposition);
  }
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    console.log(`[r2 put${attempt > 1 ? ` retry ${attempt}/${maxAttempts}` : ''}] ${bucket}/${key} (${formatBytes(size)})`);
    try {
      execFileSync('wrangler', cliArgs, { stdio: 'inherit', timeout: timeoutMs });
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      console.warn(`[r2 put] failed for ${key} (${err?.message || err}), retrying...`);
    }
  }
}

function generateAndVerifyDelta({ basePath, targetBuf, targetSha, targetSize, outDir, fileName, deltaKey, domain, metaExtra }) {
  const baseBuf = fs.readFileSync(basePath);
  const baseSha = sha256Hex(baseBuf);
  if (baseSha === targetSha) return null;
  const t0 = Date.now();
  const deltaBuf = generateDelta(baseBuf, targetBuf);
  const reconstructed = applyDelta(baseBuf, deltaBuf);
  const reconSha = sha256Hex(reconstructed);
  if (reconSha !== targetSha) {
    throw new Error(`Delta verification FAILED for ${path.basename(basePath)}: expected ${targetSha}, got ${reconSha}`);
  }
  const ratio = deltaBuf.length / targetSize;
  if (ratio >= MAX_DELTA_RATIO) {
    console.log(`  [delta skipped] ${path.basename(basePath)}: ${formatBytes(deltaBuf.length)} (${(ratio * 100).toFixed(1)}%)`);
    return null;
  }
  const deltaOutPath = path.join(outDir, fileName);
  fs.writeFileSync(deltaOutPath, deltaBuf);
  console.log(
    `  [delta ok] ${path.basename(basePath)}: ${formatBytes(deltaBuf.length)} (saved ${((1 - ratio) * 100).toFixed(1)}%, verified in ${Date.now() - t0}ms)`,
  );
  return {
    upload: { key: deltaKey, filePath: deltaOutPath },
    entry: {
      format: 'RBDELTA1',
      ...metaExtra,
      fromSha256: baseSha,
      baseSha256: baseSha,
      sha256: sha256Hex(deltaBuf),
      size: deltaBuf.length,
      url: `${domain}/${deltaKey}`,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const publishedAt = new Date().toISOString();
  const releaseNotes = args.notesFile
    ? fs.readFileSync(args.notesFile, 'utf8').trim()
    : args.notes.trim();

  const stageDir = args.stageDir
    ? path.resolve(args.stageDir)
    : fs.mkdtempSync(path.join(os.tmpdir(), 'rokbot-cf-release-'));
  const deltaDir = path.join(stageDir, 'deltas');
  fs.mkdirSync(deltaDir, { recursive: true });

  const uploads = [];
  const queuePut = (key, filePath, contentType, cacheControl, contentDisposition = '') => {
    uploads.push({ key, filePath, contentType, cacheControl, contentDisposition });
  };

  let androidManifest = null;
  let macManifest = null;
  let winManifest = null;
  let iosManifest = null;
  let webManifest = null;

  // ---- Android ----
  if (args.apk) {
    const buildToolsDir = findBuildToolsDir();
    const target = inspectApkMetadata(args.apk, buildToolsDir);
    console.log(`Android Target: ${target.fileName} v${target.versionName} (${target.versionCode}) ${formatBytes(target.size)}`);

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
        console.warn(`  [skip android baseline] ${path.basename(candPath)}: ${err.message}`);
      }
    }
    inspectedBaselines.sort((a, b) => b.versionCode - a.versionCode || b.mtimeMs - a.mtimeMs);
    const selectedBaselines = inspectedBaselines.slice(0, args.maxBaselines);

    const versionPrefix = `releases/android/v${target.versionName}`;
    const apkKey = `${versionPrefix}/${target.fileName}`;
    const latestApkKey = `latest/RokBot-android-latest.apk`;
    const apkUrl = `${args.domain}/${apkKey}`;

    const deltas = [];
    for (const base of selectedBaselines) {
      const shortSha = base.sha256.slice(0, 10);
      const fileName = `from-v${base.versionName}-${base.versionCode}-${shortSha}.rbdelta`;
      const deltaKey = `${versionPrefix}/deltas/${fileName}`;
      const res = generateAndVerifyDelta({
        basePath: base.filePath,
        targetBuf: target.buf,
        targetSha: target.sha256,
        targetSize: target.size,
        outDir: deltaDir,
        fileName,
        deltaKey,
        domain: args.domain,
        metaExtra: {
          fromVersionName: base.versionName,
          fromVersionCode: base.versionCode,
          fromApkSha256: base.sha256,
        },
      });
      if (res) {
        deltas.push(res.entry);
        queuePut(res.upload.key, res.upload.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable');
      }
    }

    androidManifest = {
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

    const apkDisposition = buildAttachmentDisposition(target.fileName);
    queuePut(apkKey, target.filePath, 'application/vnd.android.package-archive', 'public, max-age=31536000, immutable', apkDisposition);
    queuePut(latestApkKey, target.filePath, 'application/vnd.android.package-archive', 'public, max-age=300', apkDisposition);
  } else {
    androidManifest = await fetchExistingManifest(`${args.domain}/android.json`);
  }

  // ---- macOS Desktop ----
  if (args.macDmg || args.macZip) {
    const macVersion = args.macVersion || readPackageVersion('desktop-app/package.json', '0.1.2');
    const versionPrefix = `releases/mac/v${macVersion}`;
    let dmgUrl = '';
    let dmgSha256 = '';
    let dmgSize = 0;
    let zipUrl = '';
    let zipSha256 = '';
    let zipSize = 0;
    const deltas = [];

    if (args.macDmg) {
      const dmgBuf = fs.readFileSync(args.macDmg);
      dmgSha256 = sha256Hex(dmgBuf);
      dmgSize = dmgBuf.length;
      const dmgKey = `${versionPrefix}/${path.basename(args.macDmg)}`;
      dmgUrl = `${args.domain}/${dmgKey}`;
      console.log(`macOS DMG: ${path.basename(args.macDmg)} v${macVersion} ${formatBytes(dmgSize)}`);
      const dmgDisposition = buildAttachmentDisposition(path.basename(args.macDmg));
      queuePut(dmgKey, path.resolve(args.macDmg), 'application/x-apple-diskimage', 'public, max-age=31536000, immutable', dmgDisposition);
      queuePut('latest/RokBot-mac-arm64-latest.dmg', path.resolve(args.macDmg), 'application/x-apple-diskimage', 'public, max-age=300', dmgDisposition);
    }

    if (args.macZip) {
      const zipBuf = fs.readFileSync(args.macZip);
      zipSha256 = sha256Hex(zipBuf);
      zipSize = zipBuf.length;
      const zipKey = `${versionPrefix}/${path.basename(args.macZip)}`;
      zipUrl = `${args.domain}/${zipKey}`;
      console.log(`macOS ZIP: ${path.basename(args.macZip)} v${macVersion} ${formatBytes(zipSize)}`);
      const zipDisposition = buildAttachmentDisposition(path.basename(args.macZip));
      queuePut(zipKey, path.resolve(args.macZip), 'application/zip', 'public, max-age=31536000, immutable', zipDisposition);
      queuePut('latest/RokBot-mac-arm64-latest.zip', path.resolve(args.macZip), 'application/zip', 'public, max-age=300', zipDisposition);

      const macBaselinePaths = new Set(args.macBaselines.map((p) => path.resolve(p)));
      if (args.baselineDir && fs.existsSync(args.baselineDir)) {
        for (const entry of fs.readdirSync(args.baselineDir)) {
          if (/^RokBot-mac-arm64.*-signed\.zip$/i.test(entry)) {
            macBaselinePaths.add(path.resolve(args.baselineDir, entry));
          }
        }
      }
      macBaselinePaths.delete(path.resolve(args.macZip));
      const seenMacSha = new Set([zipSha256]);
      for (const basePath of macBaselinePaths) {
        if (!fs.existsSync(basePath)) continue;
        const baseSha = sha256File(basePath);
        if (seenMacSha.has(baseSha)) continue;
        seenMacSha.add(baseSha);
        const shortSha = baseSha.slice(0, 10);
        const fileName = `from-mac-${shortSha}.rbdelta`;
        const deltaKey = `${versionPrefix}/deltas/${fileName}`;
        const res = generateAndVerifyDelta({
          basePath,
          targetBuf: zipBuf,
          targetSha: zipSha256,
          targetSize: zipSize,
          outDir: deltaDir,
          fileName,
          deltaKey,
          domain: args.domain,
          metaExtra: { fromFile: path.basename(basePath) },
        });
        if (res) {
          deltas.push(res.entry);
          queuePut(res.upload.key, res.upload.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable');
        }
      }
    }

    macManifest = {
      ok: true,
      platform: 'mac',
      arch: 'arm64',
      version: macVersion,
      versionName: macVersion,
      teamId: args.macTeamId,
      notarized: args.macNotarized,
      sha256: zipSha256 || dmgSha256,
      size: zipSize || dmgSize,
      dmgSha256,
      dmgSize,
      zipUrl: zipUrl || undefined,
      dmgUrl: dmgUrl || undefined,
      url: dmgUrl || zipUrl || `${args.domain}/index.html`,
      downloadUrl: dmgUrl || zipUrl || `${args.domain}/index.html`,
      latestDmgUrl: args.macDmg ? `${args.domain}/latest/RokBot-mac-arm64-latest.dmg` : undefined,
      latestZipUrl: args.macZip ? `${args.domain}/latest/RokBot-mac-arm64-latest.zip` : undefined,
      notes: releaseNotes,
      releaseNotes,
      pubDate: publishedAt,
      publishedAt,
      track: args.channel,
      deltas,
    };
  } else {
    macManifest = await fetchExistingManifest(`${args.domain}/mac.json`);
  }

  // ---- iOS Native ----
  if (args.iosIpa) {
    const ipaMeta = inspectIpaMetadata(args.iosIpa);
    const versionName = args.iosVersion || ipaMeta.versionName;
    const versionCode = args.iosBuild || ipaMeta.versionCode;
    const bundleId = args.iosBundleId || ipaMeta.bundleId;
    const provisioned = args.iosProvisioned !== null ? args.iosProvisioned : ipaMeta.provisioned;
    console.log(
      `iOS Target: ${ipaMeta.fileName} v${versionName} (${versionCode}) bundle=${bundleId} provisioned=${provisioned} ${formatBytes(ipaMeta.size)}`,
    );

    const versionPrefix = `releases/ios/v${versionName}`;
    const ipaKey = `${versionPrefix}/${ipaMeta.fileName}`;
    const latestIpaKey = 'latest/RokBot-ios-latest.ipa';
    const ipaUrl = `${args.domain}/${ipaKey}`;
    const otaManifestKey = 'ios/manifest.plist';
    const otaManifestUrl = `${args.domain}/${otaManifestKey}`;
    const itmsServicesUrl = `itms-services://?action=download-manifest&url=${encodeURIComponent(otaManifestUrl)}`;

    const deltas = [];
    const iosBaselinePaths = new Set(args.iosBaselines.map((p) => path.resolve(p)));
    if (args.baselineDir && fs.existsSync(args.baselineDir)) {
      for (const entry of fs.readdirSync(args.baselineDir)) {
        if (/^RokBot-ios-.*\.ipa$/i.test(entry)) {
          iosBaselinePaths.add(path.resolve(args.baselineDir, entry));
        }
      }
    }
    iosBaselinePaths.delete(ipaMeta.filePath);
    const seenIosSha = new Set([ipaMeta.sha256]);
    for (const basePath of iosBaselinePaths) {
      if (!fs.existsSync(basePath)) continue;
      const baseSha = sha256File(basePath);
      if (seenIosSha.has(baseSha)) continue;
      seenIosSha.add(baseSha);
      let baseVer = '';
      let baseBuild = 0;
      try {
        const bMeta = inspectIpaMetadata(basePath);
        baseVer = bMeta.versionName;
        baseBuild = bMeta.versionCode;
      } catch {
        // ignore optional metadata read
      }
      const shortSha = baseSha.slice(0, 10);
      const fileName = `from-ios-${baseVer || 'old'}-${shortSha}.rbdelta`;
      const deltaKey = `${versionPrefix}/deltas/${fileName}`;
      const res = generateAndVerifyDelta({
        basePath,
        targetBuf: ipaMeta.buf,
        targetSha: ipaMeta.sha256,
        targetSize: ipaMeta.size,
        outDir: deltaDir,
        fileName,
        deltaKey,
        domain: args.domain,
        metaExtra: {
          fromVersionName: baseVer || undefined,
          fromVersionCode: baseBuild || undefined,
          fromApkSha256: baseSha,
        },
      });
      if (res) {
        deltas.push(res.entry);
        queuePut(res.upload.key, res.upload.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable');
      }
    }

    const plistPath = path.join(stageDir, 'manifest.plist');
    fs.writeFileSync(plistPath, renderOtaManifestPlist({ ipaUrl, bundleId, versionName }));

    const ipaDisposition = buildAttachmentDisposition(ipaMeta.fileName);
    queuePut(ipaKey, ipaMeta.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable', ipaDisposition);
    queuePut(latestIpaKey, ipaMeta.filePath, 'application/octet-stream', 'public, max-age=300', ipaDisposition);
    queuePut(otaManifestKey, plistPath, 'application/xml; charset=utf-8', 'public, max-age=60, must-revalidate');

    iosManifest = {
      ok: true,
      schema: 'rokbot-ios-native-update/v1',
      platform: 'ios',
      channel: args.channel,
      bundleId,
      version: versionName,
      versionName,
      versionCode,
      teamId: args.iosTeamId,
      provisioned,
      sha256: ipaMeta.sha256,
      size: ipaMeta.size,
      ipaUrl,
      latestUrl: `${args.domain}/${latestIpaKey}`,
      otaManifestUrl,
      itmsServicesUrl,
      url: ipaUrl,
      downloadUrl: ipaUrl,
      releaseNotes,
      notes: releaseNotes,
      pubDate: publishedAt,
      publishedAt,
      track: args.channel,
      deltas,
    };
  } else {
    iosManifest = await fetchExistingManifest(`${args.domain}/ios.json`);
  }

  // ---- Web UI Bundle ----
  if (args.webDist && fs.existsSync(args.webDist)) {
    const webVersion = args.webVersion || readPackageVersion('packages/web-ui/package.json', '0.1.2');
    const tarName = `rokbot-web-v${webVersion}.tar.gz`;
    const tarPath = path.join(stageDir, tarName);
    execFileSync('tar', ['-czf', tarPath, '-C', path.resolve(args.webDist), '.']);
    const tarBuf = fs.readFileSync(tarPath);
    const tarSha = sha256Hex(tarBuf);
    const tarKey = `releases/web/v${webVersion}/${tarName}`;
    const latestTarKey = 'latest/rokbot-web-latest.tar.gz';
    const tarUrl = `${args.domain}/${tarKey}`;
    console.log(`Web Bundle: ${tarName} v${webVersion} ${formatBytes(tarBuf.length)}`);

    const tarDisposition = buildAttachmentDisposition(tarName);
    queuePut(tarKey, tarPath, 'application/gzip', 'public, max-age=31536000, immutable', tarDisposition);
    queuePut(latestTarKey, tarPath, 'application/gzip', 'public, max-age=300', tarDisposition);

    webManifest = {
      ok: true,
      platform: 'web',
      version: webVersion,
      versionName: webVersion,
      sha256: tarSha,
      size: tarBuf.length,
      url: tarUrl,
      downloadUrl: tarUrl,
      latestUrl: `${args.domain}/${latestTarKey}`,
      notes: releaseNotes,
      releaseNotes,
      pubDate: publishedAt,
      publishedAt,
      track: args.channel,
    };
  } else {
    webManifest = await fetchExistingManifest(`${args.domain}/web.json`);
  }

  const desktopVer = macManifest?.version || readPackageVersion('desktop-app/package.json', '0.1.2');

  // ---- Windows Desktop ----
  if (args.winExe || args.winPortable || args.winZip) {
    const winVersion = args.winVersion || desktopVer;
    const versionPrefix = `releases/win/v${winVersion}`;
    let exeUrl = '';
    let exeSha256 = '';
    let exeSize = 0;
    let portableUrl = '';
    let zipUrl = '';
    let zipSha256 = '';
    let zipSize = 0;
    const deltas = [];

    if (args.winExe && fs.existsSync(args.winExe)) {
      const exeName = path.basename(args.winExe);
      const exeKey = `${versionPrefix}/${exeName}`;
      const latestExeKey = 'latest/RokBot-win-x64-latest-setup.exe';
      const exeBuf = fs.readFileSync(args.winExe);
      exeSha256 = sha256Hex(exeBuf);
      exeSize = exeBuf.length;
      exeUrl = `${args.domain}/${exeKey}`;
      console.log(`Windows EXE: ${exeName} v${winVersion} ${formatBytes(exeSize)}`);
      const exeDisposition = buildAttachmentDisposition(exeName);
      queuePut(exeKey, args.winExe, 'application/octet-stream', 'public, max-age=31536000, immutable', exeDisposition);
      queuePut(latestExeKey, args.winExe, 'application/octet-stream', 'public, max-age=300', exeDisposition);
    }

    if (args.winPortable && fs.existsSync(args.winPortable)) {
      const portName = path.basename(args.winPortable);
      const portKey = `${versionPrefix}/${portName}`;
      const latestPortKey = 'latest/RokBot-win-x64-latest-portable.exe';
      portableUrl = `${args.domain}/${portKey}`;
      console.log(`Windows Portable: ${portName} v${winVersion} ${formatBytes(fs.statSync(args.winPortable).size)}`);
      const portDisposition = buildAttachmentDisposition(portName);
      queuePut(portKey, args.winPortable, 'application/octet-stream', 'public, max-age=31536000, immutable', portDisposition);
      queuePut(latestPortKey, args.winPortable, 'application/octet-stream', 'public, max-age=300', portDisposition);
    }

    if (args.winZip && fs.existsSync(args.winZip)) {
      const zipName = path.basename(args.winZip);
      const zipKey = `${versionPrefix}/${zipName}`;
      const latestZipKey = 'latest/RokBot-win-x64-latest.zip';
      const zipBuf = fs.readFileSync(args.winZip);
      zipSha256 = sha256Hex(zipBuf);
      zipSize = zipBuf.length;
      zipUrl = `${args.domain}/${zipKey}`;
      console.log(`Windows ZIP: ${zipName} v${winVersion} ${formatBytes(zipSize)}`);
      const zipDisposition = buildAttachmentDisposition(zipName);
      queuePut(zipKey, args.winZip, 'application/zip', 'public, max-age=31536000, immutable', zipDisposition);
      queuePut(latestZipKey, args.winZip, 'application/zip', 'public, max-age=300', zipDisposition);

      const winBaselinePaths = new Set(args.winBaselines.map((p) => path.resolve(p)));
      winBaselinePaths.delete(path.resolve(args.winZip));
      const seenWinSha = new Set([zipSha256]);
      for (const basePath of winBaselinePaths) {
        if (!fs.existsSync(basePath)) continue;
        const baseSha = sha256File(basePath);
        if (seenWinSha.has(baseSha)) continue;
        seenWinSha.add(baseSha);
        const shortSha = baseSha.slice(0, 10);
        const fileName = `from-win-${shortSha}.rbdelta`;
        const deltaKey = `${versionPrefix}/deltas/${fileName}`;
        const res = generateAndVerifyDelta({
          basePath,
          targetBuf: zipBuf,
          targetSha: zipSha256,
          targetSize: zipSize,
          outDir: deltaDir,
          fileName,
          deltaKey,
          domain: args.domain,
          metaExtra: { fromFile: path.basename(basePath) },
        });
        if (res) {
          deltas.push(res.entry);
          queuePut(res.upload.key, res.upload.filePath, 'application/octet-stream', 'public, max-age=31536000, immutable');
        }
      }
    }

    winManifest = {
      ok: true,
      platform: 'win',
      arch: 'x64',
      version: winVersion,
      versionName: winVersion,
      sha256: zipSha256 || exeSha256,
      size: zipSize || exeSize,
      exeSha256: exeSha256 || undefined,
      exeSize: exeSize || undefined,
      exeUrl: exeUrl || undefined,
      installerUrl: exeUrl || undefined,
      portableUrl: portableUrl || undefined,
      zipUrl: zipUrl || undefined,
      url: exeUrl || zipUrl || portableUrl || `${args.domain}/index.html`,
      downloadUrl: exeUrl || zipUrl || portableUrl || `${args.domain}/index.html`,
      latestExeUrl: exeUrl ? `${args.domain}/latest/RokBot-win-x64-latest-setup.exe` : undefined,
      latestZipUrl: zipUrl ? `${args.domain}/latest/RokBot-win-x64-latest.zip` : undefined,
      notes: releaseNotes,
      releaseNotes,
      pubDate: publishedAt,
      publishedAt,
      track: args.channel,
      deltas,
    };
  } else {
    winManifest = (await fetchExistingManifest(`${args.domain}/win.json`)) || {
      ok: true,
      platform: 'win',
      version: desktopVer,
      versionName: desktopVer,
      notes: releaseNotes,
      releaseNotes,
      url: `${args.domain}/index.html`,
      downloadUrl: `${args.domain}/index.html`,
      pubDate: publishedAt,
      publishedAt,
      track: args.channel,
    };
  }

  const linuxManifest = {
    ok: true,
    platform: 'linux',
    version: desktopVer,
    versionName: desktopVer,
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
    ios: iosManifest,
    mac: macManifest,
    win: winManifest,
    linux: linuxManifest,
    web: webManifest,
  };

  const writeJson = (name, obj) => {
    const p = path.join(stageDir, name);
    fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n');
    return p;
  };

  if (androidManifest) {
    const p = writeJson('android.json', androidManifest);
    for (const k of ['android.json', 'local/updates/android.json', 'updates/android.json']) {
      queuePut(k, p, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
    }
  }
  if (iosManifest) {
    const p = writeJson('ios.json', iosManifest);
    for (const k of ['ios.json', 'local/updates/ios.json', 'updates/ios.json']) {
      queuePut(k, p, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
    }
  }
  if (macManifest) {
    const p = writeJson('mac.json', macManifest);
    for (const k of ['mac.json', 'local/updates/mac.json', 'updates/mac.json']) {
      queuePut(k, p, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
    }
  }
  if (webManifest) {
    const p = writeJson('web.json', webManifest);
    for (const k of ['web.json', 'local/updates/web.json']) {
      queuePut(k, p, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
    }
  }
  if (winManifest) {
    const p = writeJson('win.json', winManifest);
    for (const k of ['win.json', 'local/updates/win.json', 'updates/win.json']) {
      queuePut(k, p, 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
    }
  }
  queuePut('linux.json', writeJson('linux.json', linuxManifest), 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');
  queuePut('releases.json', writeJson('releases.json', releasesIndex), 'application/json; charset=utf-8', 'public, max-age=60, must-revalidate');

  const indexHtmlPath = path.join(stageDir, 'index.html');
  fs.writeFileSync(
    indexHtmlPath,
    renderLandingHtml({
      domain: args.domain,
      publishedAt,
      channel: args.channel,
      releaseNotes,
      android: androidManifest,
      mac: macManifest,
      win: winManifest,
      ios: iosManifest,
      web: webManifest,
    }),
  );
  queuePut('index.html', indexHtmlPath, 'text/html; charset=utf-8', 'public, max-age=60, must-revalidate');

  console.log(`Staged ${uploads.length} object(s) in ${stageDir}.`);
  if (args.dryRun) {
    console.log('[dry-run] Skipping R2 uploads.');
    return;
  }

  for (const u of uploads) {
    r2Put(args.bucket, u.key, u.filePath, u.contentType, u.cacheControl, u.contentDisposition);
  }

  if (args.notifyHost) {
    const headers = { 'Content-Type': 'application/json' };
    if (args.hostToken) headers.Authorization = `Bearer ${args.hostToken}`;
    const resp = await fetch(`${args.notifyHost}/local/updates/sync`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ notify: true, platforms: ['android', 'ios', 'mac', 'win', 'web'] }),
    });
    console.log(`[notify host] HTTP ${resp.status} ${await resp.text()}`);
  }

  console.log(`\nMulti-platform release published to ${args.domain}/index.html`);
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
