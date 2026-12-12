import fs from 'node:fs/promises';
import path from 'node:path';
import type { SoundName } from '../shared/desktop-bridge.js';

export const VALID_SOUND_NAMES: ReadonlySet<SoundName> = new Set([
  'ping-1-open-blip',
  'ping-2-tick',
  'ping-3-double-tick',
  'ping-4-chime-a',
  'ping-5-chime-b',
]);

export function resolveSoundAssetPath(soundsDir: string, name: SoundName): string {
  if (!VALID_SOUND_NAMES.has(name)) {
    throw new Error(`Unknown notification sound: ${String(name)}`);
  }
  return path.join(soundsDir, `${name}.wav`);
}

export async function readSoundBase64(soundsDir: string, name: SoundName): Promise<string> {
  const filePath = resolveSoundAssetPath(soundsDir, name);
  const buf = await fs.readFile(filePath);
  return buf.toString('base64');
}
