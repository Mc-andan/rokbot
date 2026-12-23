import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type {
  DesktopPlatform,
  DesktopUpdateInfo,
  DesktopUpdateKind,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  DesktopUpdateTrack,
} from '../shared/desktop-bridge.js';
import type { HostBridge } from './host-bridge.js';

export const DEFAULT_CF_UPDATES_BASE = 'https://updates.rokbot.cosfoc.com';

export interface UpdateDeltaEntry {
  format?: string;
  fromVersion?: string;
  fromSha256?: string;
  baseSha256?: string;
  sha256: string;
  size: number;
  url: string;
}

export interface UpdateAsarBundle {
  electronVersion?: string;
  sha256: string;
  size?: number;
  gzUrl?: string;
  gzSha256?: string;
  gzSize?: number;
  deltas?: UpdateDeltaEntry[];
}

export interface UpdateManifest {
  ok?: boolean;
  disabled?: boolean;
  version?: string;
  versionName?: string;
  notes?: string;
  releaseNotes?: string;
  url?: string;
  downloadUrl?: string;
  dmgUrl?: string;
  zipUrl?: string;
  exeUrl?: string;
  installerUrl?: string;
  portableUrl?: string;
  sha256?: string;
  size?: number;
  notarized?: boolean;
  teamId?: string;
  pubDate?: string;
  track?: DesktopUpdateTrack;
  deltas?: UpdateDeltaEntry[];
  asar?: UpdateAsarBundle;
}

const RBDELTA_MAGIC = Buffer.from('RBDELTA1', 'ascii');
const GBDELTA_MAGIC = Buffer.from('GBDELTA1', 'ascii');

/** Pure-Node RBDELTA1 patch applier matching publish-cf-release.mjs & Android DeltaPatcher.java. */
export function applyRbDeltaBuffer(baseBuf: Buffer, deltaGzipBuf: Buffer): Buffer {
  const raw = zlib.gunzipSync(deltaGzipBuf);
  if (raw.length < 45) throw new Error('Delta stream truncated');
  const magic = raw.subarray(0, 8);
  if (!magic.equals(RBDELTA_MAGIC) && !magic.equals(GBDELTA_MAGIC)) {
    throw new Error('Invalid RBDELTA1 magic header');
  }
  const baseSize = Number(raw.readBigUInt64BE(8));
  const targetSize = Number(raw.readBigUInt64BE(16));
  if (baseSize !== baseBuf.length) {
    throw new Error(`Delta base size mismatch: expected ${baseSize}, got ${baseBuf.length}`);
  }
  if (targetSize < 0 || targetSize > 512 * 1024 * 1024) {
    throw new Error(`Invalid delta target size: ${targetSize}`);
  }
  const out = Buffer.allocUnsafe(targetSize);
  let inPos = 44;
  let outPos = 0;
  let sawEof = false;
  while (inPos < raw.length) {
    const op = raw[inPos++];
    if (op === 0x00) {
      sawEof = true;
      break;
    }
    if (op === 0x01) {
      if (inPos + 12 > raw.length) throw new Error('Truncated OP_COPY');
      const baseOff = Number(raw.readBigUInt64BE(inPos));
      inPos += 8;
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (baseOff < 0 || baseOff + len > baseBuf.length || outPos + len > targetSize) {
        throw new Error('OP_COPY bounds violation');
      }
      baseBuf.copy(out, outPos, baseOff, baseOff + len);
      outPos += len;
    } else if (op === 0x02) {
      if (inPos + 4 > raw.length) throw new Error('Truncated OP_INSERT header');
      const len = raw.readUInt32BE(inPos);
      inPos += 4;
      if (inPos + len > raw.length || outPos + len > targetSize) {
        throw new Error('OP_INSERT bounds violation');
      }
      raw.copy(out, outPos, inPos, inPos + len);
      inPos += len;
      outPos += len;
    } else {
      throw new Error(`Unknown delta opcode: 0x${(op ?? 0).toString(16)}`);
    }
  }
  if (!sawEof || outPos !== targetSize) {
    throw new Error('Incomplete RBDELTA1 reconstruction');
  }
  return out;
}

export interface StageProgressPayload {
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  usedDelta: boolean;
  updateKind: DesktopUpdateKind;
  phase: 'downloading' | 'verifying';
}

async function downloadToBufferWithProgress(
  url: string,
  fetchImpl: typeof fetch,
  expectedTotalBytes: number,
  onByteProgress?: (downloadedBytes: number, totalBytes: number, percent: number) => void,
): Promise<Buffer> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading update`);
  const hdrLen = Number(res.headers?.get?.('content-length') ?? 0);
  const totalBytes = Number.isFinite(hdrLen) && hdrLen > 0 ? hdrLen : expectedTotalBytes;

  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = Buffer.from(await res.arrayBuffer());
    const finalTotal = totalBytes > 0 ? totalBytes : buf.length;
    onByteProgress?.(buf.length, finalTotal, 100);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let downloaded = 0;
  let lastEmitAt = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      chunks.push(chunk);
      downloaded += chunk.length;
      const now = Date.now();
      if (now - lastEmitAt >= 100) {
        lastEmitAt = now;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((downloaded / totalBytes) * 100)) : 0;
        onByteProgress?.(downloaded, totalBytes, pct);
      }
    }
  }
  const full = Buffer.concat(chunks, downloaded);
  onByteProgress?.(full.length, totalBytes > 0 ? totalBytes : full.length, 100);
  return full;
}

/**
 * Stages a desktop update package strictly in-app using:
 * 1) Windows `asar-delta` (RBDELTA1 against installed resources/app.asar)
 * 2) Windows `asar-full` (gzipped resources/app.asar)
 * 3) ZIP `zip-delta` (RBDELTA1 against cached baseline ZIP)
 * 4) Full ZIP `zip-full` (signed macOS .zip or full Windows .zip)
 */
export async function stageDesktopUpdatePackage(options: {
  manifest: UpdateManifest;
  baselinePath?: string;
  outPath: string;
  platform?: DesktopPlatform;
  currentElectronVersion?: string;
  installedAsarPath?: string;
  fetchImpl?: typeof fetch;
  onProgress?: (p: StageProgressPayload) => void;
}): Promise<{
  usedDelta: boolean;
  updateKind: DesktopUpdateKind;
  downloadBytes: number;
  sha256: string;
  outPath: string;
}> {
  const f = options.fetchImpl ?? globalThis.fetch;
  const emit = (
    phase: 'downloading' | 'verifying',
    downloadedBytes: number,
    totalBytes: number,
    percent: number,
    usedDelta: boolean,
    updateKind: DesktopUpdateKind,
  ) => {
    options.onProgress?.({ downloadedBytes, totalBytes, percent, usedDelta, updateKind, phase });
  };

  // 1 & 2) Fast Windows app.asar delta / gzipped replacement (when Electron ABI matches)
  const asarBundle = options.manifest.asar;
  const electronMatches =
    !asarBundle?.electronVersion ||
    !options.currentElectronVersion ||
    asarBundle.electronVersion === options.currentElectronVersion;
  if (options.platform === 'win32' && asarBundle?.sha256 && electronMatches) {
    const targetAsarSha = asarBundle.sha256.toLowerCase();
    // 1) RBDELTA1 asar-delta
    if (options.installedAsarPath && Array.isArray(asarBundle.deltas) && asarBundle.deltas.length > 0) {
      try {
        const baseAsarBuf = await fs.readFile(options.installedAsarPath);
        const baseAsarSha = crypto.createHash('sha256').update(baseAsarBuf).digest('hex');
        const match = asarBundle.deltas.find(
          (d) => (d.fromSha256 ?? d.baseSha256 ?? '').toLowerCase() === baseAsarSha && Boolean(d.url),
        );
        if (match) {
          const deltaBuf = await downloadToBufferWithProgress(
            match.url,
            f,
            match.size || 0,
            (dl, tot, pct) => emit('downloading', dl, tot, pct, true, 'asar-delta'),
          );
          emit('verifying', deltaBuf.length, match.size || deltaBuf.length, 100, true, 'asar-delta');
          const deltaSha = crypto.createHash('sha256').update(deltaBuf).digest('hex');
          if (!match.sha256 || deltaSha === match.sha256.toLowerCase()) {
            const recon = applyRbDeltaBuffer(baseAsarBuf, deltaBuf);
            const reconSha = crypto.createHash('sha256').update(recon).digest('hex');
            if (reconSha === targetAsarSha) {
              await fs.mkdir(path.dirname(options.outPath), { recursive: true });
              await fs.writeFile(options.outPath, recon);
              return {
                usedDelta: true,
                updateKind: 'asar-delta',
                downloadBytes: deltaBuf.length,
                sha256: reconSha,
                outPath: options.outPath,
              };
            }
          }
        }
      } catch {
        // Fall through cleanly to asar-full
      }
    }

    // 2) Gzipped app.asar full (~5-6 MB instead of 150 MB)
    if (asarBundle.gzUrl) {
      try {
        const gzBuf = await downloadToBufferWithProgress(
          asarBundle.gzUrl,
          f,
          asarBundle.gzSize || 0,
          (dl, tot, pct) => emit('downloading', dl, tot, pct, true, 'asar-full'),
        );
        emit('verifying', gzBuf.length, asarBundle.gzSize || gzBuf.length, 100, true, 'asar-full');
        if (asarBundle.gzSha256) {
          const gzSha = crypto.createHash('sha256').update(gzBuf).digest('hex');
          if (gzSha !== asarBundle.gzSha256.toLowerCase()) {
            throw new Error('Downloaded app.asar.gz SHA-256 mismatch');
          }
        }
        const rawAsar = zlib.gunzipSync(gzBuf);
        const rawSha = crypto.createHash('sha256').update(rawAsar).digest('hex');
        if (rawSha !== targetAsarSha) {
          throw new Error('Reconstructed app.asar SHA-256 mismatch');
        }
        await fs.mkdir(path.dirname(options.outPath), { recursive: true });
        await fs.writeFile(options.outPath, rawAsar);
        return {
          usedDelta: true,
          updateKind: 'asar-full',
          downloadBytes: gzBuf.length,
          sha256: rawSha,
          outPath: options.outPath,
        };
      } catch {
        // Fall through cleanly to ZIP delta/full
      }
    }
  }

  // 3) RBDELTA1 ZIP delta
  const targetSha = options.manifest.sha256?.toLowerCase();
  if (options.baselinePath && targetSha && Array.isArray(options.manifest.deltas)) {
    try {
      const baseBuf = await fs.readFile(options.baselinePath);
      const baseSha = crypto.createHash('sha256').update(baseBuf).digest('hex');
      const match = options.manifest.deltas.find(
        (d) => (d.fromSha256 ?? d.baseSha256 ?? '').toLowerCase() === baseSha && Boolean(d.url),
      );
      if (match) {
        const deltaBuf = await downloadToBufferWithProgress(
          match.url,
          f,
          match.size || 0,
          (dl, tot, pct) => emit('downloading', dl, tot, pct, true, 'zip-delta'),
        );
        emit('verifying', deltaBuf.length, match.size || deltaBuf.length, 100, true, 'zip-delta');
        const deltaSha = crypto.createHash('sha256').update(deltaBuf).digest('hex');
        if (!match.sha256 || deltaSha === match.sha256.toLowerCase()) {
          const recon = applyRbDeltaBuffer(baseBuf, deltaBuf);
          const reconSha = crypto.createHash('sha256').update(recon).digest('hex');
          if (reconSha === targetSha) {
            await fs.mkdir(path.dirname(options.outPath), { recursive: true });
            await fs.writeFile(options.outPath, recon);
            return {
              usedDelta: true,
              updateKind: 'zip-delta',
              downloadBytes: deltaBuf.length,
              sha256: reconSha,
              outPath: options.outPath,
            };
          }
        }
      }
    } catch {
      // Fall through cleanly to full download
    }
  }

  // 4) Full ZIP / package download
  const isZipUrl = (u?: string): boolean => {
    if (!u) return false;
    try {
      return new URL(u).pathname.toLowerCase().endsWith('.zip');
    } catch {
      return u.toLowerCase().split('?')[0]!.endsWith('.zip');
    }
  };
  const fullUrl =
    options.platform === 'darwin'
      ? options.manifest.zipUrl ?? (isZipUrl(options.manifest.downloadUrl) ? options.manifest.downloadUrl : undefined) ?? (isZipUrl(options.manifest.url) ? options.manifest.url : undefined)
      : options.manifest.zipUrl ??
        options.manifest.dmgUrl ??
        options.manifest.installerUrl ??
        options.manifest.exeUrl ??
        options.manifest.portableUrl ??
        options.manifest.downloadUrl ??
        options.manifest.url;
  if (!fullUrl) {
    throw new Error(
      options.platform === 'darwin'
        ? 'macOS auto-update requires a ZIP bundle; please download the DMG manually'
        : 'Update manifest has no download URL',
    );
  }
  const fullBuf = await downloadToBufferWithProgress(
    fullUrl,
    f,
    options.manifest.size || 0,
    (dl, tot, pct) => emit('downloading', dl, tot, pct, false, 'zip-full'),
  );
  emit('verifying', fullBuf.length, options.manifest.size || fullBuf.length, 100, false, 'zip-full');
  const fullSha = crypto.createHash('sha256').update(fullBuf).digest('hex');
  if (targetSha && fullSha !== targetSha) {
    throw new Error('Downloaded update SHA-256 mismatch');
  }
  await fs.mkdir(path.dirname(options.outPath), { recursive: true });
  await fs.writeFile(options.outPath, fullBuf);
  return {
    usedDelta: false,
    updateKind: 'zip-full',
    downloadBytes: fullBuf.length,
    sha256: fullSha,
    outPath: options.outPath,
  };
}

const WIN_UNINSTALL_GUID = '8b4e2f19-6c3a-4d7e-a915-2f0c8e7d4b31';

export function toVbsStringExpr(str: string): string {
  if (str.length === 0) return '""';
  const parts: string[] = [];
  let literal = '';
  const flush = () => {
    if (literal.length > 0) {
      parts.push(`"${literal.replace(/"/g, '""')}"`);
      literal = '';
    }
  };
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      literal += str[i];
    } else {
      flush();
      parts.push(`ChrW(${code})`);
    }
  }
  flush();
  return parts.join(' & ');
}

function buildVbsWaitAndTerminateBlock(parentPid: number, exePath: string): string[] {
  return [
    `Dim parentPid, exePath, wmi, waitCount, killed`,
    `parentPid = ${Math.trunc(parentPid)}`,
    `exePath = ${toVbsStringExpr(exePath)}`,
    `Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")`,
    `Sub TerminateTree(targetPid, targetExe)`,
    `  Dim procs, p, lowerExe`,
    `  lowerExe = LCase(targetExe)`,
    `  Set procs = wmi.ExecQuery("SELECT ProcessId, ParentProcessId, ExecutablePath FROM Win32_Process")`,
    `  If Not IsObject(procs) Then Exit Sub`,
    `  For Each p In procs`,
    `    If p.ProcessId = targetPid Or p.ParentProcessId = targetPid Or (Len(lowerExe) > 0 And LCase(p.ExecutablePath & "") = lowerExe) Then`,
    `      p.Terminate`,
    `    End If`,
    `  Next`,
    `End Sub`,
    `Function IsProcessRunning(targetPid, targetExe)`,
    `  Dim procs, p, lowerExe`,
    `  IsProcessRunning = False`,
    `  lowerExe = LCase(targetExe)`,
    `  Set procs = wmi.ExecQuery("SELECT ProcessId, ExecutablePath FROM Win32_Process")`,
    `  If Not IsObject(procs) Then Exit Function`,
    `  For Each p In procs`,
    `    If p.ProcessId = targetPid Or (Len(lowerExe) > 0 And LCase(p.ExecutablePath & "") = lowerExe) Then`,
    `      IsProcessRunning = True`,
    `      Exit Function`,
    `    End If`,
    `  Next`,
    `End Function`,
    `killed = False`,
    `For waitCount = 1 To 20`,
    `  If Not IsProcessRunning(parentPid, exePath) Then Exit For`,
    `  If waitCount >= 8 And Not killed Then`,
    `    TerminateTree parentPid, exePath`,
    `    killed = True`,
    `  End If`,
    `  WScript.Sleep 500`,
    `Next`,
  ];
}

export function buildWindowsSilentAsarUpdateVbs(params: {
  parentPid: number;
  stagedAsarPath: string;
  installDir: string;
  version: string;
  exeName?: string;
}): string {
  const exeName = params.exeName ?? 'RokBot.exe';
  const targetAsar = path.win32.join(params.installDir, 'resources', 'app.asar');
  const backupAsar = `${targetAsar}.bak`;
  const exePath = path.win32.join(params.installDir, exeName);
  const unKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${WIN_UNINSTALL_GUID}\\`;
  return [
    'Option Explicit',
    'On Error Resume Next',
    'Dim fso, sh, stagedPath, targetPath, backupPath, unKey, verStr, displayName, tries, ok',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh = CreateObject("WScript.Shell")',
    `stagedPath = ${toVbsStringExpr(params.stagedAsarPath)}`,
    `targetPath = ${toVbsStringExpr(targetAsar)}`,
    `backupPath = ${toVbsStringExpr(backupAsar)}`,
    `unKey = ${toVbsStringExpr(unKey)}`,
    `verStr = ${toVbsStringExpr(params.version)}`,
    `displayName = ${toVbsStringExpr(`RokBot ${params.version}`)}`,
    ...buildVbsWaitAndTerminateBlock(params.parentPid, exePath),
    'If fso.FileExists(targetPath) Then',
    '  Err.Clear',
    '  fso.CopyFile targetPath, backupPath, True',
    'End If',
    'ok = False',
    'For tries = 1 To 15',
    '  Err.Clear',
    '  fso.CopyFile stagedPath, targetPath, True',
    '  If Err.Number = 0 Then',
    '    ok = True',
    '    Exit For',
    '  End If',
    '  WScript.Sleep 500',
    'Next',
    'If ok Then',
    '  If fso.FileExists(backupPath) Then fso.DeleteFile backupPath, True',
    '  sh.RegWrite unKey & "DisplayVersion", verStr, "REG_SZ"',
    '  sh.RegWrite unKey & "DisplayName", displayName, "REG_SZ"',
    'Else',
    '  If fso.FileExists(backupPath) Then fso.CopyFile backupPath, targetPath, True',
    'End If',
    'If fso.FileExists(stagedPath) Then fso.DeleteFile stagedPath, True',
    'sh.Run """" & exePath & """", 1, False',
    'fso.DeleteFile WScript.ScriptFullName, True',
    '',
  ].join('\r\n');
}

export function buildWindowsSilentZipUpdateVbs(params: {
  parentPid: number;
  stagedZipPath: string;
  installDir: string;
  extractDir: string;
  baselineZipPath: string;
  version: string;
  exeName?: string;
}): string {
  const exeName = params.exeName ?? 'RokBot.exe';
  const exePath = path.win32.join(params.installDir, exeName);
  const unKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${WIN_UNINSTALL_GUID}\\`;
  return [
    'Option Explicit',
    'On Error Resume Next',
    'Dim fso, sh, shellApp, stagedPath, extractDir, installDir, baselinePath, unKey, verStr, displayName, srcItems, dstFolder, waitZip',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh = CreateObject("WScript.Shell")',
    'Set shellApp = CreateObject("Shell.Application")',
    `stagedPath = ${toVbsStringExpr(params.stagedZipPath)}`,
    `extractDir = ${toVbsStringExpr(params.extractDir)}`,
    `installDir = ${toVbsStringExpr(params.installDir)}`,
    `baselinePath = ${toVbsStringExpr(params.baselineZipPath)}`,
    `unKey = ${toVbsStringExpr(unKey)}`,
    `verStr = ${toVbsStringExpr(params.version)}`,
    `displayName = ${toVbsStringExpr(`RokBot ${params.version}`)}`,
    'Sub CopyTree(src, dst)',
    '  Dim srcFolder, f, sf, targetSub',
    '  If Not fso.FolderExists(dst) Then fso.CreateFolder dst',
    '  Set srcFolder = fso.GetFolder(src)',
    '  For Each f In srcFolder.Files',
    '    Err.Clear',
    '    fso.CopyFile f.Path, dst & "\\" & f.Name, True',
    '  Next',
    '  For Each sf In srcFolder.SubFolders',
    '    targetSub = dst & "\\" & sf.Name',
    '    CopyTree sf.Path, targetSub',
    '  Next',
    'End Sub',
    ...buildVbsWaitAndTerminateBlock(params.parentPid, exePath),
    'If fso.FolderExists(extractDir) Then fso.DeleteFolder extractDir, True',
    'fso.CreateFolder extractDir',
    'Set srcItems = shellApp.NameSpace(stagedPath).Items',
    'Set dstFolder = shellApp.NameSpace(extractDir)',
    'If IsObject(srcItems) And IsObject(dstFolder) Then',
    '  dstFolder.CopyHere srcItems, 4 + 16 + 512 + 1024',
    '  For waitZip = 1 To 120',
    '    If dstFolder.Items.Count >= srcItems.Count Then Exit For',
    '    WScript.Sleep 500',
    '  Next',
    '  If fso.FolderExists(extractDir) Then',
    '    CopyTree extractDir, installDir',
    '    If fso.FileExists(stagedPath) Then fso.CopyFile stagedPath, baselinePath, True',
    '    sh.RegWrite unKey & "DisplayVersion", verStr, "REG_SZ"',
    '    sh.RegWrite unKey & "DisplayName", displayName, "REG_SZ"',
    '  End If',
    'End If',
    'If fso.FolderExists(extractDir) Then fso.DeleteFolder extractDir, True',
    'If fso.FileExists(stagedPath) Then fso.DeleteFile stagedPath, True',
    'sh.Run """" & exePath & """", 1, False',
    'fso.DeleteFile WScript.ScriptFullName, True',
    '',
  ].join('\r\n');
}

export function buildWindowsAsarUpdateScript(params: {
  parentPid: number;
  stagedAsarPath: string;
  installDir: string;
  version: string;
  exeName?: string;
}): string {
  const exeName = params.exeName ?? 'RokBot.exe';
  const targetAsar = path.win32.join(params.installDir, 'resources', 'app.asar');
  const backupAsar = `${targetAsar}.bak`;
  const exePath = path.win32.join(params.installDir, exeName);
  const unKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${WIN_UNINSTALL_GUID}`;
  return [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal enabledelayedexpansion',
    `set "PARENT_PID=${params.parentPid}"`,
    `set "STAGED=${params.stagedAsarPath}"`,
    `set "TARGET=${targetAsar}"`,
    `set "BACKUP=${backupAsar}"`,
    `set "EXE=${exePath}"`,
    'set /a WAIT=0',
    ':wait_exit',
    'tasklist /FI "PID eq %PARENT_PID%" 2>NUL | find /I "%PARENT_PID%" >NUL',
    'if not errorlevel 1 (',
    '  set /a WAIT+=1',
    '  if !WAIT! GEQ 8 ( taskkill /F /T /PID %PARENT_PID% >NUL 2>&1 )',
    '  if !WAIT! LSS 15 (',
    '    ping -n 2 127.0.0.1 >NUL',
    '    goto wait_exit',
    '  )',
    ')',
    'if exist "%TARGET%" copy /Y "%TARGET%" "%BACKUP%" >NUL 2>&1',
    'set /a TRIES=0',
    'set "OK=0"',
    ':copy_loop',
    'set /a TRIES+=1',
    'copy /Y "%STAGED%" "%TARGET%" >NUL 2>&1',
    'if not errorlevel 1 (',
    '  set "OK=1"',
    '  goto copied',
    ')',
    'if !TRIES! LSS 12 (',
    '  ping -n 2 127.0.0.1 >NUL',
    '  goto copy_loop',
    ')',
    ':copied',
    'if "!OK!"=="1" (',
    '  del /F /Q "%BACKUP%" >NUL 2>&1',
    `  reg add "${unKey}" /v DisplayVersion /t REG_SZ /d "${params.version}" /f >NUL 2>&1`,
    `  reg add "${unKey}" /v DisplayName /t REG_SZ /d "RokBot ${params.version}" /f >NUL 2>&1`,
    ') else (',
    '  if exist "%BACKUP%" copy /Y "%BACKUP%" "%TARGET%" >NUL 2>&1',
    ')',
    'del /F /Q "%STAGED%" >NUL 2>&1',
    'start "" "%EXE%"',
    'del "%~f0" >NUL 2>&1',
    '',
  ].join('\r\n');
}

export function buildWindowsZipUpdateScript(params: {
  parentPid: number;
  stagedZipPath: string;
  installDir: string;
  extractDir: string;
  baselineZipPath: string;
  version: string;
  exeName?: string;
}): string {
  const exeName = params.exeName ?? 'RokBot.exe';
  const exePath = path.win32.join(params.installDir, exeName);
  const unKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${WIN_UNINSTALL_GUID}`;
  return [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal enabledelayedexpansion',
    `set "PARENT_PID=${params.parentPid}"`,
    `set "STAGED=${params.stagedZipPath}"`,
    `set "EXTRACT=${params.extractDir}"`,
    `set "INSTALL=${params.installDir}"`,
    `set "BASELINE=${params.baselineZipPath}"`,
    `set "EXE=${exePath}"`,
    'set /a WAIT=0',
    ':wait_exit',
    'tasklist /FI "PID eq %PARENT_PID%" 2>NUL | find /I "%PARENT_PID%" >NUL',
    'if not errorlevel 1 (',
    '  set /a WAIT+=1',
    '  if !WAIT! GEQ 8 ( taskkill /F /T /PID %PARENT_PID% >NUL 2>&1 )',
    '  if !WAIT! LSS 15 (',
    '    ping -n 2 127.0.0.1 >NUL',
    '    goto wait_exit',
    '  )',
    ')',
    'if exist "%EXTRACT%" rmdir /S /Q "%EXTRACT%" >NUL 2>&1',
    'powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath \'%STAGED%\' -DestinationPath \'%EXTRACT%\' -Force"',
    'if not errorlevel 1 (',
    '  robocopy "%EXTRACT%" "%INSTALL%" /E /NFL /NDL /NJH /NJS /R:6 /W:1 >NUL',
    '  copy /Y "%STAGED%" "%BASELINE%" >NUL 2>&1',
    `  reg add "${unKey}" /v DisplayVersion /t REG_SZ /d "${params.version}" /f >NUL 2>&1`,
    `  reg add "${unKey}" /v DisplayName /t REG_SZ /d "RokBot ${params.version}" /f >NUL 2>&1`,
    ')',
    'if exist "%EXTRACT%" rmdir /S /Q "%EXTRACT%" >NUL 2>&1',
    'del /F /Q "%STAGED%" >NUL 2>&1',
    'start "" "%EXE%"',
    'del "%~f0" >NUL 2>&1',
    '',
  ].join('\r\n');
}

function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export function buildMacAppUpdateScript(params: {
  parentPid: number;
  stagedZipPath: string;
  targetAppPath: string;
  extractDir: string;
  baselineZipPath: string;
}): string {
  const prevApp = `${params.targetAppPath}.prev`;
  return [
    '#!/bin/sh',
    'set -u',
    `PARENT_PID=${shQuote(String(params.parentPid))}`,
    `STAGED=${shQuote(params.stagedZipPath)}`,
    `TARGET=${shQuote(params.targetAppPath)}`,
    `PREV=${shQuote(prevApp)}`,
    `EXTRACT=${shQuote(params.extractDir)}`,
    `BASELINE=${shQuote(params.baselineZipPath)}`,
    'i=0',
    'while [ "$i" -lt 15 ] && kill -0 "$PARENT_PID" 2>/dev/null; do',
    '  sleep 1',
    '  i=$((i + 1))',
    'done',
    'rm -rf "$EXTRACT" "$PREV"',
    'mkdir -p "$EXTRACT"',
    'if ditto -xk "$STAGED" "$EXTRACT" && [ -d "$EXTRACT/RokBot.app" ]; then',
    '  if [ -d "$TARGET" ]; then',
    '    if mv "$TARGET" "$PREV"; then',
    '      if mv "$EXTRACT/RokBot.app" "$TARGET"; then',
    '        xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
    '        rm -rf "$PREV"',
    '        mv -f "$STAGED" "$BASELINE" 2>/dev/null || cp -f "$STAGED" "$BASELINE" 2>/dev/null || true',
    '      else',
    '        [ -d "$PREV" ] && mv "$PREV" "$TARGET"',
    '      fi',
    '    fi',
    '  elif mv "$EXTRACT/RokBot.app" "$TARGET"; then',
    '    xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true',
    '    mv -f "$STAGED" "$BASELINE" 2>/dev/null || cp -f "$STAGED" "$BASELINE" 2>/dev/null || true',
    '  fi',
    'fi',
    'rm -rf "$EXTRACT" "$STAGED"',
    'open -n "$TARGET"',
    'rm -f "$0"',
    '',
  ].join('\n');
}

export async function applyStagedDesktopUpdate(params: {
  platform: DesktopPlatform;
  execPath: string;
  stagedPath: string;
  updateKind: DesktopUpdateKind;
  version: string;
  parentPid: number;
  stagingDir: string;
}): Promise<void> {
  const ts = Date.now();
  await fs.mkdir(params.stagingDir, { recursive: true });
  const baselineZipPath = path.join(params.stagingDir, 'installed-baseline.zip');

  if (params.platform === 'win32') {
    const installDir = path.dirname(params.execPath);
    const scriptPath = path.join(os.tmpdir(), `rokbot-update-${ts}.vbs`);
    const script =
      params.updateKind === 'asar-delta' || params.updateKind === 'asar-full'
        ? buildWindowsSilentAsarUpdateVbs({
            parentPid: params.parentPid,
            stagedAsarPath: params.stagedPath,
            installDir,
            version: params.version,
          })
        : buildWindowsSilentZipUpdateVbs({
            parentPid: params.parentPid,
            stagedZipPath: params.stagedPath,
            installDir,
            extractDir: path.join(os.tmpdir(), `rokbot-extract-${ts}`),
            baselineZipPath,
            version: params.version,
          });
    await fs.writeFile(scriptPath, script, 'utf8');
    const wscriptPath = path.win32.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'wscript.exe',
    );
    const child = spawn(wscriptPath, ['//B', '//NoLogo', scriptPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return;
  }

  if (params.platform === 'darwin') {
    const rawTarget = path.resolve(params.execPath, '../../..');
    const targetAppPath =
      rawTarget.endsWith('.app') &&
      !rawTarget.startsWith('/Volumes/') &&
      !rawTarget.includes('/AppTranslocation/')
        ? rawTarget
        : '/Applications/RokBot.app';
    try {
      await fs.access(path.dirname(targetAppPath), fsConstants.W_OK);
    } catch {
      throw new Error(
        `No write permission for ${path.dirname(targetAppPath)}. Please move RokBot to a writable Applications folder or install the DMG manually.`,
      );
    }
    const scriptPath = path.join(os.tmpdir(), `rokbot-update-${ts}.sh`);
    const script = buildMacAppUpdateScript({
      parentPid: params.parentPid,
      stagedZipPath: params.stagedPath,
      targetAppPath,
      extractDir: path.join(os.tmpdir(), `rokbot-extract-${ts}`),
      baselineZipPath,
    });
    await fs.writeFile(scriptPath, script, { encoding: 'utf8', mode: 0o700 });
    const child = spawn('/bin/sh', [scriptPath], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return;
  }

  throw new Error(`In-app auto-update is not implemented for platform: ${params.platform}`);
}

export const UPDATE_CHECK_INTERVAL_MS = 3600 * 1000;

export const DEFAULT_UPDATER_PREFS: DesktopUpdatePreferences = {
  track: 'update',
  autoUpdateWhenIdle: true,
};

const UPDATE_PREFS_SCHEMA_VERSION = 2;

function normalizeUpdateTrack(raw: unknown, fallback: DesktopUpdateTrack = 'update'): DesktopUpdateTrack {
  if (raw === 'update' || raw === 'stable' || raw === 'beta') return raw;
  return fallback;
}

export function compareSemver(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      ?.split('.')
      .map((n) => Number.parseInt(n, 10) || 0) ?? [0, 0, 0];

  const pa = clean(a);
  const pb = clean(b);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export function updatePlatformSlug(platform: DesktopPlatform): string {
  if (platform === 'darwin') return 'mac';
  if (platform === 'win32') return 'win';
  return 'linux';
}

export class UpdaterPreferencesStore {
  private readonly filePath: string;
  private prefs: DesktopUpdatePreferences = { ...DEFAULT_UPDATER_PREFS };
  private loaded = false;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  getPreferencesSync(): DesktopUpdatePreferences {
    return { ...this.prefs };
  }

  async load(): Promise<DesktopUpdatePreferences> {
    if (this.loaded) return { ...this.prefs };
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DesktopUpdatePreferences> & { schemaVersion?: number };
      if (parsed && typeof parsed === 'object') {
        const schemaVersion = typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1;
        let track = normalizeUpdateTrack(parsed.track, 'update');
        // Migrate legacy v1 default ('stable') to the authoritative 'update' channel.
        if (schemaVersion < UPDATE_PREFS_SCHEMA_VERSION && track === 'stable') {
          track = 'update';
        }
        this.prefs = {
          track,
          autoUpdateWhenIdle:
            typeof parsed.autoUpdateWhenIdle === 'boolean'
              ? parsed.autoUpdateWhenIdle
              : DEFAULT_UPDATER_PREFS.autoUpdateWhenIdle,
        };
      }
    } catch {
      // Ignore missing/corrupt file and use defaults.
    }
    this.loaded = true;
    return { ...this.prefs };
  }

  async update(patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdatePreferences> {
    await this.load();
    this.prefs = {
      track: patch.track ? normalizeUpdateTrack(patch.track, this.prefs.track) : this.prefs.track,
      autoUpdateWhenIdle:
        typeof patch.autoUpdateWhenIdle === 'boolean' ? patch.autoUpdateWhenIdle : this.prefs.autoUpdateWhenIdle,
    };
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    await fs.writeFile(
      tmp,
      JSON.stringify({ schemaVersion: UPDATE_PREFS_SCHEMA_VERSION, ...this.prefs }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );
    await fs.rename(tmp, this.filePath);
    return { ...this.prefs };
  }
}

/**
 * Checks `/local/updates/:platform.json` (or track-specific query/path) on the paired Host
 * (or an explicit `manifestUrl` override) and compares semantic versions cleanly.
 */
async function fetchUpdateManifestResult(options: {
  currentVersion: string;
  platform: DesktopPlatform;
  hostBridge: HostBridge;
  track?: DesktopUpdateTrack;
  manifestUrl?: string;
  disableFallback?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ info: DesktopUpdateInfo; manifest: UpdateManifest | null }> {
  const slug = updatePlatformSlug(options.platform);
  const track: DesktopUpdateTrack = normalizeUpdateTrack(options.track, 'update');
  let manifest: UpdateManifest | null = null;
  let explicitlyDisabled = false;
  const f = options.fetchImpl ?? globalThis.fetch;

  const fetchCfManifest = async (): Promise<UpdateManifest | null> => {
    try {
      const cfUrl = new URL(`${DEFAULT_CF_UPDATES_BASE}/${slug}.json`);
      if (track === 'beta') cfUrl.searchParams.set('track', 'beta');
      const res = await f(cfUrl.toString(), { headers: { Accept: 'application/json' } });
      if (res.ok) {
        return (await res.json()) as UpdateManifest;
      }
    } catch {
      // Offline / CF unreachable
    }
    return null;
  };

  if (options.manifestUrl) {
    const urlObj = new URL(options.manifestUrl);
    if (track === 'beta' && !urlObj.searchParams.has('track')) {
      urlObj.searchParams.set('track', 'beta');
    }
    const res = await f(urlObj.toString(), { headers: { Accept: 'application/json' } });
    if (res.ok) {
      manifest = (await res.json()) as UpdateManifest;
    }
  } else if (track === 'update') {
    // Authoritative CF `update` channel: never query paired Host `/local/updates/*` so
    // legacy patched Hosts (e.g. v1.11.x) cannot hijack desktop update checks.
    if (!options.disableFallback) {
      manifest = await fetchCfManifest();
    }
  } else {
    try {
      const fallbackSlugs =
        slug === 'mac'
          ? ['mac', 'macos', 'darwin-arm64']
          : slug === 'win'
            ? ['win', 'windows', 'win32-x64']
            : [slug, 'linux-x64'];
      const candidatePaths: string[] = [];
      for (const s of fallbackSlugs) {
        if (track === 'beta') {
          candidatePaths.push(`/local/updates/${s}.json?track=beta`, `/local/updates/${s}-nightly.json`);
        }
        candidatePaths.push(`/local/updates/${s}.json`);
      }

      for (const candidatePath of candidatePaths) {
        const resp = await options.hostBridge.request({
          method: 'GET',
          path: candidatePath,
          responseType: 'json',
        });
        if (resp.status >= 200 && resp.status < 300 && resp.body && typeof resp.body === 'object') {
          const parsed = resp.body as UpdateManifest;
          if (parsed.disabled === true) {
            explicitlyDisabled = true;
          }
          manifest = parsed;
          break;
        }
      }
    } catch {
      // Host unpaired or unreachable; fall back cleanly to CF unless disabled.
    }

    if (!manifest && !explicitlyDisabled && !options.disableFallback) {
      manifest = await fetchCfManifest();
    }
  }

  const resolvedVersion = manifest?.version ?? manifest?.versionName;
  if (!manifest || manifest.disabled === true || typeof resolvedVersion !== 'string' || !resolvedVersion.trim()) {
    return {
      info: { available: false, currentVersion: options.currentVersion, track, status: 'idle' },
      manifest: null,
    };
  }

  const archMismatch =
    options.platform === process.platform &&
    (options.platform === 'darwin' || options.platform === 'win32') &&
    typeof (manifest as { arch?: unknown }).arch === 'string' &&
    Boolean((manifest as { arch: string }).arch.trim()) &&
    (manifest as { arch: string }).arch.trim().toLowerCase() !== process.arch;
  const newer = !archMismatch && compareSemver(resolvedVersion, options.currentVersion) > 0;
  return {
    info: {
      available: newer,
      currentVersion: options.currentVersion,
      latestVersion: resolvedVersion,
      notes: manifest.notes ?? manifest.releaseNotes,
      downloadUrl: manifest.downloadUrl ?? manifest.url,
      track,
      status: newer ? 'available' : 'idle',
    },
    manifest,
  };
}

export async function checkUpdateManifest(options: {
  currentVersion: string;
  platform: DesktopPlatform;
  hostBridge: HostBridge;
  track?: DesktopUpdateTrack;
  manifestUrl?: string;
  disableFallback?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<DesktopUpdateInfo> {
  const { info } = await fetchUpdateManifestResult(options);
  return info;
}

/**
 * Staged desktop updater lifecycle controller (`idle | checking | available | downloading | downloaded | error`)
 * supporting `update | stable | beta` update tracks and `autoUpdateWhenIdle`.
 */
export class UpdaterController {
  private readonly prefsStore: UpdaterPreferencesStore;
  private readonly currentVersion: string;
  private readonly platform: DesktopPlatform;
  private readonly hostBridge: HostBridge;
  private readonly manifestUrl?: string;
  private readonly fetchImpl?: typeof fetch;
  private readonly stagingDir?: string;
  private readonly execPath?: string;
  private readonly installedAsarPath?: string;
  private readonly currentElectronVersion?: string;
  private readonly applyUpdate?: (params: {
    stagedPath: string;
    updateKind: DesktopUpdateKind;
    version: string;
  }) => Promise<void>;
  private readonly onExitForUpdate?: () => void;
  private readonly onOpenDownload?: (url: string) => Promise<void>;
  private readonly onRelaunch?: () => void;
  private readonly onStateChange?: (info: DesktopUpdateInfo) => void;

  private status: DesktopUpdateStatus = 'idle';
  private lastInfo: DesktopUpdateInfo;
  private lastManifest: UpdateManifest | null = null;
  private restartDismissed = false;
  private inFlightCheck: Promise<DesktopUpdateInfo> | null = null;
  private inFlightDownload: Promise<DesktopUpdateInfo> | null = null;
  private inFlightInstall: Promise<void> | null = null;
  private installTriggered = false;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: {
    prefsFilePath: string;
    currentVersion: string;
    platform: DesktopPlatform;
    hostBridge: HostBridge;
    manifestUrl?: string;
    fetchImpl?: typeof fetch;
    stagingDir?: string;
    execPath?: string;
    installedAsarPath?: string;
    currentElectronVersion?: string;
    applyUpdate?: (params: {
      stagedPath: string;
      updateKind: DesktopUpdateKind;
      version: string;
    }) => Promise<void>;
    onExitForUpdate?: () => void;
    onOpenDownload?: (url: string) => Promise<void>;
    onRelaunch?: () => void;
    onStateChange?: (info: DesktopUpdateInfo) => void;
  }) {
    this.prefsStore = new UpdaterPreferencesStore(options.prefsFilePath);
    this.currentVersion = options.currentVersion;
    this.platform = options.platform;
    this.hostBridge = options.hostBridge;
    this.manifestUrl = options.manifestUrl;
    this.fetchImpl = options.fetchImpl;
    this.stagingDir = options.stagingDir;
    this.execPath = options.execPath;
    this.installedAsarPath = options.installedAsarPath;
    this.currentElectronVersion = options.currentElectronVersion;
    this.applyUpdate = options.applyUpdate;
    this.onExitForUpdate = options.onExitForUpdate;
    this.onOpenDownload = options.onOpenDownload;
    this.onRelaunch = options.onRelaunch;
    this.onStateChange = options.onStateChange;
    this.lastInfo = {
      available: false,
      currentVersion: options.currentVersion,
      track: this.prefsStore.getPreferencesSync().track,
      status: 'idle',
    };
  }

  private emitState(): void {
    this.onStateChange?.(this.getState());
  }

  getState(): DesktopUpdateInfo {
    return { ...this.lastInfo, status: this.status };
  }

  getPreferencesSync(): DesktopUpdatePreferences {
    return this.prefsStore.getPreferencesSync();
  }

  startPeriodicChecks(intervalMs: number = UPDATE_CHECK_INTERVAL_MS): void {
    this.stopPeriodicChecks();
    const boundedMs = Math.max(60_000, Math.round(intervalMs));
    const initial = setTimeout(() => {
      void this.checkForUpdates().catch(() => undefined);
    }, 5_000);
    initial.unref?.();
    this.periodicTimer = setInterval(() => {
      void this.checkForUpdates().catch(() => undefined);
    }, boundedMs);
    this.periodicTimer.unref?.();
  }

  stopPeriodicChecks(): void {
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  async getPreferences(): Promise<DesktopUpdatePreferences> {
    return this.prefsStore.load();
  }

  async setPreferences(patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdatePreferences> {
    const next = await this.prefsStore.update(patch);
    this.lastInfo = { ...this.lastInfo, track: next.track };
    this.emitState();
    return next;
  }

  async checkForUpdates(): Promise<DesktopUpdateInfo> {
    if (this.inFlightCheck) {
      return this.inFlightCheck;
    }

    this.inFlightCheck = (async () => {
      const prefs = await this.prefsStore.load();
      this.status = 'checking';
      this.lastInfo = { ...this.lastInfo, track: prefs.track, status: 'checking', error: undefined };
      this.emitState();
      try {
        const { info, manifest } = await fetchUpdateManifestResult({
          currentVersion: this.currentVersion,
          platform: this.platform,
          hostBridge: this.hostBridge,
          track: prefs.track,
          manifestUrl: this.manifestUrl,
          fetchImpl: this.fetchImpl,
        });
        this.lastManifest = manifest;
        this.status = info.available ? 'available' : 'idle';
        this.lastInfo = {
          ...info,
          track: prefs.track,
          status: this.status,
          progressPercent: undefined,
          downloadedBytes: undefined,
          totalBytes: undefined,
          usedDelta: undefined,
          updateKind: undefined,
          stagedPath: undefined,
        };
        if (info.available) {
          this.restartDismissed = false;
        }
        this.emitState();
        return this.getState();
      } catch (err) {
        this.status = 'error';
        this.lastInfo = {
          available: false,
          currentVersion: this.currentVersion,
          track: prefs.track,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        };
        this.emitState();
        return this.getState();
      } finally {
        this.inFlightCheck = null;
      }
    })();

    return this.inFlightCheck;
  }

  async downloadUpdate(opts?: { autoInstall?: boolean }): Promise<DesktopUpdateInfo> {
    if (this.inFlightDownload) {
      return this.inFlightDownload;
    }

    this.inFlightDownload = (async () => {
      const info = this.lastInfo.available && this.lastManifest ? this.lastInfo : await this.checkForUpdates();
      if (!info.available) {
        return this.getState();
      }

      if (this.stagingDir && this.lastManifest) {
        this.status = 'downloading';
        this.lastInfo = {
          ...info,
          status: 'downloading',
          progressPercent: 0,
          downloadedBytes: 0,
          error: undefined,
        };
        this.emitState();
        try {
          const isWinAsarCandidate =
            this.platform === 'win32' && Boolean(this.lastManifest.asar?.sha256);
          const ext = isWinAsarCandidate ? 'bin' : 'zip';
          const targetVer = info.latestVersion ?? 'next';
          const outPath = path.join(this.stagingDir, `staged-${targetVer}.${ext}`);
          const baselinePath = path.join(this.stagingDir, 'installed-baseline.zip');
          const staged = await stageDesktopUpdatePackage({
            manifest: this.lastManifest,
            baselinePath,
            outPath,
            platform: this.platform,
            currentElectronVersion: this.currentElectronVersion,
            installedAsarPath: this.installedAsarPath,
            fetchImpl: this.fetchImpl,
            onProgress: (p) => {
              this.status = p.phase;
              this.lastInfo = {
                ...this.lastInfo,
                status: p.phase,
                progressPercent: p.percent,
                downloadedBytes: p.downloadedBytes,
                totalBytes: p.totalBytes,
                usedDelta: p.usedDelta,
                updateKind: p.updateKind,
              };
              this.emitState();
            },
          });
          this.status = 'downloaded';
          this.lastInfo = {
            ...this.lastInfo,
            status: 'downloaded',
            progressPercent: 100,
            usedDelta: staged.usedDelta,
            updateKind: staged.updateKind,
            stagedPath: staged.outPath,
            error: undefined,
          };
          this.emitState();
        } catch (err) {
          this.status = 'error';
          this.lastInfo = {
            ...info,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
          this.emitState();
          throw err;
        }
        if (opts?.autoInstall) {
          await this.quitAndInstall();
        }
        return this.getState();
      }

      // Legacy fallback mode (used when no stagingDir is provided, e.g. unit tests)
      if (info.downloadUrl) {
        this.status = 'downloading';
        this.lastInfo = { ...info, status: 'downloading' };
        this.emitState();
        try {
          await this.onOpenDownload?.(info.downloadUrl);
          this.status = 'downloaded';
          this.lastInfo = { ...info, status: 'downloaded' };
          this.emitState();
        } catch (err) {
          this.status = 'error';
          this.lastInfo = {
            ...info,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          };
          this.emitState();
          throw err;
        }
      }
      return this.getState();
    })();

    try {
      return await this.inFlightDownload;
    } finally {
      this.inFlightDownload = null;
    }
  }

  async installUpdate(): Promise<void> {
    if (this.stagingDir) {
      await this.downloadUpdate({ autoInstall: true });
      return;
    }
    await this.downloadUpdate();
  }

  dismissRestart(): void {
    this.restartDismissed = true;
  }

  isRestartDismissed(): boolean {
    return this.restartDismissed;
  }

  async quitAndInstall(): Promise<void> {
    if (this.installTriggered) return;
    if (this.inFlightInstall) return this.inFlightInstall;
    this.inFlightInstall = (async () => {
      try {
        if (this.stagingDir) {
          if (this.lastInfo.available && this.status !== 'downloaded') {
            await this.downloadUpdate({ autoInstall: false });
          }
          const stagedPath = this.lastInfo.stagedPath;
          const updateKind = this.lastInfo.updateKind;
          if (this.applyUpdate && stagedPath && updateKind) {
            this.installTriggered = true;
            this.status = 'installing';
            this.lastInfo = { ...this.lastInfo, status: 'installing', progressPercent: 100 };
            this.emitState();
            await this.applyUpdate({
              stagedPath,
              updateKind,
              version: this.lastInfo.latestVersion ?? this.currentVersion,
            });
            if (this.onExitForUpdate) {
              this.onExitForUpdate();
            } else {
              this.onRelaunch?.();
            }
            return;
          }
        } else if (this.lastInfo.available && this.lastInfo.downloadUrl && this.status !== 'downloaded') {
          await this.downloadUpdate();
        }
        this.installTriggered = true;
        this.onRelaunch?.();
      } catch (err) {
        this.installTriggered = false;
        throw err;
      } finally {
        this.inFlightInstall = null;
      }
    })();
    return this.inFlightInstall;
  }

  /** Called when the app transitions to background/idle; applies update if `autoUpdateWhenIdle` is enabled. */
  async onAppIdle(): Promise<boolean> {
    if (this.inFlightCheck || this.inFlightDownload || this.inFlightInstall || this.installTriggered) {
      return false;
    }
    const prefs = await this.prefsStore.load();
    if (!prefs.autoUpdateWhenIdle || this.restartDismissed) return false;
    if (this.status === 'downloaded') {
      await this.quitAndInstall();
      return true;
    }
    return false;
  }
}
