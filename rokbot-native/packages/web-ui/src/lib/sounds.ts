import type { SoundName } from '@/transport/desktop-bridge';
import { getDesktopBridge } from '@/transport/desktop-bridge';
import ping1Url from '@/assets/sounds/ping-1-open-blip.wav';
import ping2Url from '@/assets/sounds/ping-2-tick.wav';
import ping3Url from '@/assets/sounds/ping-3-double-tick.wav';
import ping4Url from '@/assets/sounds/ping-4-chime-a.wav';
import ping5Url from '@/assets/sounds/ping-5-chime-b.wav';

export interface SoundOption {
  id: SoundName;
  labelZh: string;
  labelEn: string;
  url: string;
  durationMs: number;
}

export const SOUND_OPTIONS: readonly SoundOption[] = [
  { id: 'ping-1-open-blip', labelZh: '轻柔提示音', labelEn: 'Open Blip', url: ping1Url, durationMs: 180 },
  { id: 'ping-2-tick', labelZh: '清脆滴答', labelEn: 'Tick', url: ping2Url, durationMs: 120 },
  { id: 'ping-3-double-tick', labelZh: '双响提示', labelEn: 'Double Tick', url: ping3Url, durationMs: 220 },
  { id: 'ping-4-chime-a', labelZh: '铃音 A', labelEn: 'Chime A', url: ping4Url, durationMs: 360 },
  { id: 'ping-5-chime-b', labelZh: '铃音 B', labelEn: 'Chime B', url: ping5Url, durationMs: 400 },
];

export async function playNotificationSound(soundId: SoundName): Promise<void> {
  const bridge = getDesktopBridge();
  if (bridge) {
    try {
      await bridge.notify.playSound(soundId);
      return;
    } catch {
      // Fall through to HTMLAudioElement
    }
  }
  const match = SOUND_OPTIONS.find((s) => s.id === soundId);
  if (!match || typeof Audio === 'undefined') return;
  try {
    const audio = new Audio(match.url);
    audio.volume = 0.7;
    await audio.play();
  } catch {
    // Autoplay blocked or unsupported in test jsdom
  }
}

export function triggerHaptic(pattern: number | number[] = 12): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore
    }
  }
}
