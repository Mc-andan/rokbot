import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { probeCodexCli } from '../src/main/codex-bridge.js';
import { readSoundBase64, resolveSoundAssetPath, VALID_SOUND_NAMES } from '../src/main/sound-assets.js';
import { TailcatManager } from '../src/main/tailcat.js';

const tempDirs: string[] = [];
async function makeTmp(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('TailcatManager & Codex probe & sound assets', () => {
  it('skips cleanly when Tailcat binary is absent or unconfigured', async () => {
    const dir = await makeTmp('rokbot-tailcat-');
    const tc1 = new TailcatManager({ stateDir: dir });
    expect(await tc1.start()).toBe('skipped');

    const tc2 = new TailcatManager({ binaryPath: path.join(dir, 'missing-tailcat'), stateDir: dir });
    expect(await tc2.start()).toBe('skipped');
    await tc2.stop();
  });

  it('probes Codex CLI gracefully when absent and detects an executable override', async () => {
    const missing = await probeCodexCli({ env: { PATH: '/nonexistent-dir' } });
    expect(missing.available).toBe(false);

    const dir = await makeTmp('rokbot-codex-');
    const fakeBin = path.join(dir, 'codex');
    await fs.writeFile(fakeBin, `#!/bin/sh\necho "codex 1.2.3"\n`, { mode: 0o755 });
    const found = await probeCodexCli({ env: { ROKBOT_CODEX_PATH: fakeBin } });
    expect(found).toEqual({ available: true, path: fakeBin, version: 'codex 1.2.3' });
  });

  it('resolves and reads all 5 design-tokens notification WAVs', async () => {
    const soundsDir = path.resolve(import.meta.dirname, '../../packages/design-tokens/assets/sounds');
    expect(VALID_SOUND_NAMES.size).toBe(5);
    for (const name of VALID_SOUND_NAMES) {
      const p = resolveSoundAssetPath(soundsDir, name);
      expect(p.endsWith(`${name}.wav`)).toBe(true);
      const b64 = await readSoundBase64(soundsDir, name);
      expect(Buffer.from(b64, 'base64').subarray(0, 4).toString('ascii')).toBe('RIFF');
    }
  });
});
