import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Maximize2,
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Send,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

type VoiceCallPhase = 'connecting' | 'live' | 'reconnecting' | 'ending' | 'failed';
type VoiceCallActivity = 'quiet' | 'caller-speaking' | 'agent-thinking' | 'agent-speaking';

interface VoiceTranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface VoiceOptionPill {
  id: string;
  label: string;
  language?: string;
}

const SPEED_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0] as const;

const VOICE_LANGUAGES = [
  { code: 'auto', zh: '自动', en: 'Auto' },
  { code: 'zh-CN', zh: '中文', en: 'Chinese' },
  { code: 'en-US', zh: 'English', en: 'English' },
  { code: 'ja-JP', zh: '日本語', en: 'Japanese' },
  { code: 'ko-KR', zh: '한국어', en: 'Korean' },
  { code: 'es-ES', zh: 'Español', en: 'Spanish' },
  { code: 'fr-FR', zh: 'Français', en: 'French' },
  { code: 'de-DE', zh: 'Deutsch', en: 'German' },
] as const;

const CURATED_TTS_VOICES: Array<{ id: string; name: string; language: string }> = [
  { id: 'zh-CN-XiaoxiaoNeural', name: '晓晓 · 女声', language: 'zh-CN' },
  { id: 'zh-CN-YunxiNeural', name: '云希 · 男声', language: 'zh-CN' },
  { id: 'zh-CN-YunjianNeural', name: '云健 · 沉稳', language: 'zh-CN' },
  { id: 'zh-CN-XiaoyiNeural', name: '晓伊 · 清新', language: 'zh-CN' },
  { id: 'alloy', name: 'Alloy', language: 'en' },
  { id: 'nova', name: 'Nova', language: 'en' },
  { id: 'shimmer', name: 'Shimmer', language: 'en' },
  { id: 'echo', name: 'Echo', language: 'en' },
  { id: 'fable', name: 'Fable', language: 'en' },
  { id: 'onyx', name: 'Onyx', language: 'en' },
];

function formatCallDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatSpeedChip(spd: number): string {
  if (spd === 1) return '1×';
  if (spd === 2) return '2×';
  return `${spd}×`;
}

interface StoredVoicePref {
  voiceId: string;
  speed: number;
  language?: string;
}

function clampVoiceSpeed(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 1.0;
  return Math.round(Math.min(2.0, Math.max(0.5, n)) * 100) / 100;
}

function voicePrefStorageKey(hostId: string | null, agentId: string): string {
  return `rb:${hostId ?? 'default'}:voicePref:${agentId}`;
}

function readStoredVoicePref(hostId: string | null, agentId: string): StoredVoicePref | null {
  try {
    const raw = localStorage.getItem(voicePrefStorageKey(hostId, agentId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredVoicePref>;
    return {
      voiceId: typeof parsed.voiceId === 'string' ? parsed.voiceId : '',
      speed: clampVoiceSpeed(parsed.speed ?? 1.0),
      language: typeof parsed.language === 'string' ? parsed.language : 'auto',
    };
  } catch {
    return null;
  }
}

function writeStoredVoicePref(hostId: string | null, agentId: string, pref: StoredVoicePref): void {
  try {
    localStorage.setItem(voicePrefStorageKey(hostId, agentId), JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

function base64ToAudioUrl(b64: string, mimeType: string): { url: string; revoke: boolean } {
  const clean = b64.replace(/^data:[^;]+;base64,/i, '');
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    try {
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' });
      return { url: URL.createObjectURL(blob), revoke: true };
    } catch {
      // fall back to data URI
    }
  }
  return { url: `data:${mimeType || 'audio/mpeg'};base64,${clean}`, revoke: false };
}

const ThinActivityTrack: React.FC<{
  phase: VoiceCallPhase;
  activity: VoiceCallActivity;
  level: number;
  muted: boolean;
}> = ({ phase, activity, level, muted }) => {
  const activeRatio =
    phase === 'failed' || (muted && activity !== 'agent-speaking')
      ? 0.12
      : activity === 'agent-speaking'
        ? Math.min(0.92, Math.max(0.38, 0.45 + level * 0.45))
        : activity === 'caller-speaking'
          ? Math.min(0.88, Math.max(0.28, level))
          : activity === 'agent-thinking'
            ? 0.42
            : phase === 'live'
              ? 0.34
              : 0.24;

  const barColor =
    phase === 'failed'
      ? 'bg-[var(--rok-danger)]'
      : phase === 'reconnecting'
        ? 'bg-amber-500'
        : muted && activity !== 'agent-speaking'
          ? 'bg-[var(--rok-text-muted)]/45'
          : activity === 'caller-speaking'
            ? 'bg-[#10B981]'
            : 'bg-[#14B8A6]';

  const offsetPct =
    activity === 'agent-thinking' || phase === 'connecting' || phase === 'reconnecting'
      ? '28%'
      : '16%';

  return (
    <div
      data-testid="voice-call-level-bar"
      aria-label="Voice activity waveform"
      className="relative h-[3px] w-full rounded-full bg-[var(--rok-border-subtle)]/80 overflow-hidden"
    >
      <div
        className={`absolute top-0 bottom-0 rounded-full transition-all duration-150 ${barColor} ${
          activity === 'agent-speaking' || activity === 'agent-thinking' || phase === 'connecting'
            ? 'animate-pulse'
            : ''
        }`}
        style={{
          left: offsetPct,
          width: `${Math.round(activeRatio * 68)}%`,
        }}
      />
    </div>
  );
};

const DottedWaveform: React.FC<{
  phase: VoiceCallPhase;
  activity: VoiceCallActivity;
  level: number;
  muted: boolean;
  dotCount?: number;
}> = ({ phase, activity, level, muted, dotCount = 14 }) => {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setTick((t) => (t + 1) % 60);
    }, 110);
    return () => clearInterval(id);
  }, []);

  const dotColor =
    phase === 'failed'
      ? 'bg-[var(--rok-danger)]'
      : phase === 'reconnecting'
        ? 'bg-amber-500'
        : muted && activity !== 'agent-speaking'
          ? 'bg-[var(--rok-text-muted)]/45'
          : activity === 'agent-speaking'
            ? 'bg-[var(--rok-blue-accent)]'
            : activity === 'caller-speaking'
              ? 'bg-[var(--rok-success)]'
              : activity === 'agent-thinking'
                ? 'bg-[var(--rok-blue-accent)]/75'
                : phase === 'live'
                  ? 'bg-[var(--rok-blue-accent)]/55'
                  : 'bg-[var(--rok-text-muted)]/50';

  return (
    <div
      data-testid="voice-call-level-bar"
      className="flex items-center gap-[3.5px] h-3.5"
      aria-label="Voice activity waveform"
    >
      {Array.from({ length: dotCount }).map((_, idx) => {
        const wave = (Math.sin(tick * 0.45 + idx * 0.65) + 1) * 0.5;
        let heightPx = 3.5;
        if (phase === 'failed' || (muted && activity !== 'agent-speaking')) {
          heightPx = 3.5;
        } else if (activity === 'agent-speaking') {
          heightPx = 3.5 + 7.5 * wave;
        } else if (activity === 'caller-speaking') {
          heightPx = 3.5 + 7 * Math.max(level, 0.35) * (0.4 + 0.6 * wave);
        } else if (activity === 'agent-thinking') {
          heightPx = 3.2 + 4.2 * wave;
        } else if (phase === 'connecting' || phase === 'reconnecting') {
          heightPx = 3.2 + 3.0 * wave;
        } else {
          heightPx = 3.2 + 1.8 * wave;
        }
        return (
          <span
            key={idx}
            className={`w-[3.5px] rounded-full transition-[height] duration-100 ${dotColor}`}
            style={{ height: `${heightPx.toFixed(1)}px` }}
          />
        );
      })}
    </div>
  );
};

export const VoiceCallOverlay: React.FC = () => {
  const agentId = useUiStore((s) => s.voiceCallAgentId);
  const setVoiceCallAgentId = useUiStore((s) => s.setVoiceCallAgentId);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const hostId = useSessionStore((s) => s.hostId);
  const agents = useRosterStore((s) => s.agents);
  const upsertAgent = useRosterStore((s) => s.upsertAgent);

  const [phase, setPhase] = useState<VoiceCallPhase>('connecting');
  const [activity, setActivity] = useState<VoiceCallActivity>('quiet');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0.24);
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [transcriptLines, setTranscriptLines] = useState<VoiceTranscriptLine[]>([]);
  const [streamingBotLine, setStreamingBotLine] = useState('');
  const [liveInput, setLiveInput] = useState('');
  const [voices, setVoices] = useState<Array<{ id: string; name: string; language?: string }>>([]);
  const [selectedVoice, setSelectedVoice] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState('auto');
  const [speed, setSpeed] = useState(1.0);
  const [prefFeedback, setPrefFeedback] = useState<'none' | 'applied' | 'saved'>('none');
  const [gearOpen, setGearOpen] = useState(false);
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const receivedMp3RespRef = useRef<string | null>(null);
  const currentRespTextRef = useRef<string>('');
  const userEndedRef = useRef(false);
  const speakerMutedRef = useRef(speakerMuted);
  const selectedVoiceRef = useRef(selectedVoice);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (speakerMuted && activeAudioRef.current) {
      activeAudioRef.current.pause();
    }
  }, [speakerMuted]);

  useEffect(() => {
    selectedVoiceRef.current = selectedVoice;
  }, [selectedVoice]);

  useEffect(() => {
    const onExpand = (ev: Event) => {
      const detail = (ev as CustomEvent<{ agentId?: string }>).detail;
      if (!detail?.agentId || detail.agentId === agentId) {
        setMinimized(false);
      }
    };
    window.addEventListener('rokbot:voice-call-expand', onExpand);
    return () => window.removeEventListener('rokbot:voice-call-expand', onExpand);
  }, [agentId]);

  const stopActiveAudio = useCallback(() => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.onended = null;
        activeAudioRef.current.onerror = null;
        activeAudioRef.current.pause();
        activeAudioRef.current.src = '';
      } catch {
        // ignore
      }
      activeAudioRef.current = null;
    }
    if (activeAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(activeAudioUrlRef.current);
      } catch {
        // ignore
      }
      activeAudioUrlRef.current = null;
    }
    setActivity((prev) => (prev === 'agent-speaking' ? 'quiet' : prev));
  }, []);

  const playAudioPayload = useCallback(
    async (b64: string, mimeType: string) => {
      if (!b64 || speakerMutedRef.current || userEndedRef.current) return;
      stopActiveAudio();
      const { url, revoke } = base64ToAudioUrl(b64, mimeType);
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      activeAudioUrlRef.current = revoke ? url : null;
      setActivity('agent-speaking');
      audio.onended = () => {
        if (activeAudioRef.current === audio) {
          stopActiveAudio();
        }
      };
      audio.onerror = () => {
        if (activeAudioRef.current === audio) {
          stopActiveAudio();
        }
      };
      try {
        await audio.play();
      } catch {
        stopActiveAudio();
      }
    },
    [stopActiveAudio],
  );

  const agent = agents.find((a) => a.id === agentId);

  const voicePills = useMemo<VoiceOptionPill[]>(() => {
    const autoPill: VoiceOptionPill = {
      id: '',
      label: bi('自动 (按 Bot 匹配)', 'Auto (match Bot)', lang),
    };
    const byId = new Map<string, VoiceOptionPill>();
    for (const v of voices) {
      if (!v.id || byId.has(v.id)) continue;
      byId.set(v.id, { id: v.id, label: v.name || v.id, language: v.language });
    }
    for (const v of CURATED_TTS_VOICES) {
      if (!byId.has(v.id)) {
        byId.set(v.id, { id: v.id, label: v.name, language: v.language });
      }
    }
    const list = Array.from(byId.values());
    if (selectedLanguage.startsWith('zh')) {
      list.sort((a, b) => Number(b.language?.startsWith('zh') ?? false) - Number(a.language?.startsWith('zh') ?? false));
    } else if (selectedLanguage.startsWith('en')) {
      list.sort((a, b) => Number(b.language?.startsWith('en') ?? false) - Number(a.language?.startsWith('en') ?? false));
    }
    return [autoPill, ...list];
  }, [voices, lang, selectedLanguage]);

  // Call duration timer while live
  useEffect(() => {
    if (!agentId || phase !== 'live') return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [agentId, phase]);

  // Gentle live audio level animation when live
  useEffect(() => {
    if (!agentId || phase !== 'live' || muted) {
      setAudioLevel(muted ? 0.04 : 0.14);
      return;
    }
    let active = true;
    const tick = setInterval(() => {
      if (!active) return;
      setAudioLevel((prev) => {
        const target = 0.22 + Math.random() * 0.48;
        return prev * 0.55 + target * 0.45;
      });
    }, 260);
    return () => {
      active = false;
      clearInterval(tick);
    };
  }, [agentId, phase, muted]);

  useEffect(() => {
    if (!agentId) return;
    let cancelled = false;
    userEndedRef.current = false;
    setPhase(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
    setActivity('quiet');
    if (reconnectAttempt === 0) {
      setElapsedSec(0);
      setTranscriptLines([]);
      setStreamingBotLine('');
      setLiveInput('');
      setGearOpen(false);
      setCaptionsOpen(false);
      setMinimized(false);
      setPrefFeedback('none');
    }

    const liveAgent = useRosterStore.getState().agents.find((a) => a.id === agentId);
    const agentVoice = (
      liveAgent as { voice?: { id?: string; voiceId?: string; speed?: number; language?: string } } | undefined
    )?.voice;
    const stored = readStoredVoicePref(hostId, agentId);
    const initialVoice = agentVoice?.voiceId ?? agentVoice?.id ?? stored?.voiceId ?? '';
    const initialSpeed = clampVoiceSpeed(agentVoice?.speed ?? stored?.speed ?? 1.0);
    const initialLang = agentVoice?.language ?? stored?.language ?? 'auto';
    setSelectedVoice(initialVoice);
    setSpeed(initialSpeed);
    setSelectedLanguage(initialLang);

    void api
      .getVoiceOptions()
      .then((res) => {
        if (cancelled) return;
        setVoices(res.voices ?? []);
        if (agentVoice?.speed === undefined && stored === null && res.defaults?.speed !== undefined) {
          setSpeed(clampVoiceSpeed(res.defaults.speed));
        }
      })
      .catch(() => undefined);

    const sessionVoicePref = {
      ...(initialVoice ? { id: initialVoice, voiceId: initialVoice } : {}),
      speed: initialSpeed,
    };

    const startSession = () => {
      if (cancelled || userEndedRef.current) return;
      void api
        .createVoiceSession(agentId, 'legacy', sessionVoicePref)
        .then(async (session) => {
          if (cancelled || userEndedRef.current) return;
          const protocol = `xai-client-secret.${session.clientSecret}`;
          const ws = new WebSocket(session.websocketUrl, [protocol]);
          wsRef.current = ws;

          ws.onopen = async () => {
            if (cancelled || userEndedRef.current) {
              ws.close();
              return;
            }
            setPhase('live');
            setActivity('quiet');
            try {
              if (navigator.mediaDevices?.getUserMedia) {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                streamRef.current = stream;
                const AudioCtx =
                  typeof window !== 'undefined'
                    ? window.AudioContext ||
                      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
                    : undefined;
                if (AudioCtx) {
                  const ctx = new AudioCtx();
                  audioCtxRef.current = ctx;
                  const source = ctx.createMediaStreamSource(stream);
                  const analyser = ctx.createAnalyser();
                  analyser.fftSize = 256;
                  source.connect(analyser);
                  const data = new Uint8Array(analyser.frequencyBinCount);
                  const sample = () => {
                    if (cancelled) return;
                    analyser.getByteFrequencyData(data);
                    let sum = 0;
                    for (let i = 0; i < data.length; i += 1) sum += data[i]!;
                    const avg = sum / Math.max(1, data.length) / 255;
                    const lvl = Math.max(0.08, Math.min(1, avg * 2.2));
                    setAudioLevel((prev) => prev * 0.5 + lvl * 0.5);
                    if (lvl > 0.28) {
                      setActivity((prev) => (prev === 'quiet' ? 'caller-speaking' : prev));
                    } else {
                      setActivity((prev) => (prev === 'caller-speaking' ? 'quiet' : prev));
                    }
                    rafRef.current = requestAnimationFrame(sample);
                  };
                  rafRef.current = requestAnimationFrame(sample);
                }
              }
            } catch {
              // Mic optional in headless environments
            }
          };

          ws.onmessage = (ev) => {
            if (typeof ev.data !== 'string') return;
            try {
              const msg = JSON.parse(ev.data) as {
                type?: string;
                delta?: string;
                audio?: string;
                mimeType?: string;
                transcript?: string;
                response_id?: string;
                item_id?: string;
                response?: { id?: string };
              };

              if (msg.type === 'input_audio_buffer.speech_started') {
                stopActiveAudio();
                setActivity('caller-speaking');
              } else if (msg.type === 'input_audio_buffer.speech_stopped') {
                setActivity('agent-thinking');
              } else if (msg.type === 'response.created') {
                receivedMp3RespRef.current = null;
                currentRespTextRef.current = '';
                setStreamingBotLine('');
                setActivity('agent-thinking');
              } else if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
                currentRespTextRef.current += msg.delta;
                setStreamingBotLine(currentRespTextRef.current);
                setActivity('agent-speaking');
              } else if (msg.type === 'response.audio.mp3' && msg.audio) {
                receivedMp3RespRef.current = msg.response_id ?? 'mp3';
                void playAudioPayload(msg.audio, msg.mimeType || 'audio/mpeg');
              } else if (
                msg.type === 'conversation.item.input_audio_transcription.completed' &&
                msg.transcript
              ) {
                const tr = msg.transcript.trim();
                if (tr) {
                  setTranscriptLines((prev) => {
                    const last = prev[prev.length - 1];
                    if (last && last.role === 'user' && last.text === tr) return prev;
                    return [...prev.slice(-29), { id: msg.item_id ?? `user-${Date.now()}`, role: 'user', text: tr }];
                  });
                }
                setActivity('agent-thinking');
                void useChatStore.getState().openChat(agentId);
              } else if (msg.type === 'response.done') {
                const respId = msg.response?.id ?? msg.response_id;
                const finalText = currentRespTextRef.current.trim();
                setStreamingBotLine('');
                if (finalText) {
                  setTranscriptLines((prev) => [
                    ...prev.slice(-29),
                    { id: respId ?? `bot-${Date.now()}`, role: 'assistant', text: finalText },
                  ]);
                  if (receivedMp3RespRef.current !== respId && !activeAudioRef.current && !speakerMutedRef.current) {
                    void api
                      .synthesizeSpeech(finalText, agentId, selectedVoiceRef.current || undefined)
                      .then((res) => {
                        if (!cancelled && !userEndedRef.current && res?.audio) {
                          void playAudioPayload(res.audio, res.mimeType || 'audio/mpeg');
                        }
                      })
                      .catch(() => {
                        setActivity('quiet');
                      });
                  } else if (!activeAudioRef.current) {
                    setActivity('quiet');
                  }
                } else if (!activeAudioRef.current) {
                  setActivity('quiet');
                }
                void useChatStore.getState().openChat(agentId);
              }
            } catch {
              // ignore malformed frame
            }
          };

          ws.onerror = () => {
            if (cancelled || userEndedRef.current) return;
            setActivity('quiet');
            if (reconnectAttempt < 2) {
              setPhase('reconnecting');
              setReconnectAttempt((n) => n + 1);
            } else {
              setPhase('failed');
            }
          };

          ws.onclose = (ev) => {
            if (cancelled || userEndedRef.current) return;
            setActivity('quiet');
            if (ev.code !== 1000 && reconnectAttempt < 2) {
              setPhase('reconnecting');
              setReconnectAttempt((n) => n + 1);
            } else if (phase !== 'failed') {
              setPhase('ending');
            }
          };
        })
        .catch((err) => {
          if (cancelled || userEndedRef.current) return;
          if (reconnectAttempt < 2) {
            setPhase('reconnecting');
            setReconnectAttempt((n) => n + 1);
          } else {
            setPhase('failed');
            pushToast(
              err instanceof Error ? err.message : bi('语音通话不可用', 'Voice call unavailable', lang),
              'danger',
            );
          }
        });
    };

    let connectTimer: ReturnType<typeof setTimeout> | null = null;
    if (reconnectAttempt > 0) {
      connectTimer = setTimeout(startSession, reconnectAttempt * 900);
    } else {
      startSession();
    }

    return () => {
      cancelled = true;
      if (connectTimer !== null) clearTimeout(connectTimer);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      stopActiveAudio();
      try {
        void audioCtxRef.current?.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
      try {
        wsRef.current?.send(JSON.stringify({ type: 'session.close' }));
      } catch {
        // ignore
      }
      wsRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [agentId, hostId, lang, pushToast, reconnectAttempt, playAudioPayload, stopActiveAudio]);

  if (!agentId || !agent) return null;

  const endCall = () => {
    userEndedRef.current = true;
    setPhase('ending');
    setMinimized(false);
    stopActiveAudio();
    try {
      wsRef.current?.send(JSON.stringify({ type: 'session.close' }));
    } catch {
      // ignore
    }
    wsRef.current?.close(1000, 'User ended call');
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setVoiceCallAgentId(null);
  };

  const applyVoicePref = (nextVoice: string, rawSpeed: number, nextLanguage = selectedLanguage) => {
    const nextSpeed = clampVoiceSpeed(rawSpeed);
    setSelectedVoice(nextVoice);
    setSpeed(nextSpeed);
    setSelectedLanguage(nextLanguage);
    writeStoredVoicePref(hostId, agent.id, {
      voiceId: nextVoice,
      speed: nextSpeed,
      language: nextLanguage,
    });
    upsertAgent({
      ...agent,
      voice: {
        ...(nextVoice ? { id: nextVoice, voiceId: nextVoice } : {}),
        speed: nextSpeed,
      },
    } as typeof agent);

    const isLiveConnected = phase === 'live';
    setPrefFeedback(isLiveConnected ? 'applied' : 'saved');

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(
          JSON.stringify({
            type: 'session.update',
            session: {
              ...(nextVoice ? { voice: nextVoice } : {}),
              speed: nextSpeed,
              ...(nextLanguage !== 'auto' ? { language: nextLanguage } : {}),
            },
          }),
        );
      } catch {
        // ignore
      }
    }

    void api
      .updateVoicePreference(agent.id, {
        ...(nextVoice ? { id: nextVoice, voiceId: nextVoice } : { voiceId: '' }),
        speed: nextSpeed,
      })
      .then((res) => {
        if (res && typeof res === 'object' && 'applied' in res) {
          setPrefFeedback(res.applied ? 'applied' : 'saved');
        }
      })
      .catch(() => undefined);
  };

  const handleSendVoiceText = (e: React.FormEvent) => {
    e.preventDefault();
    const text = liveInput.trim();
    if (!text) return;
    setLiveInput('');
    setTranscriptLines((prev) => [
      ...prev.slice(-29),
      { id: `local-user-${Date.now()}`, role: 'user', text },
    ]);
    setActivity('agent-thinking');

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(
          JSON.stringify({
            type: 'conversation.item.create',
            item: {
              type: 'message',
              role: 'user',
              content: [{ type: 'input_text', text }],
            },
          }),
        );
        ws.send(JSON.stringify({ type: 'response.create' }));
        return;
      } catch {
        // fall back below
      }
    }

    void useChatStore.getState().retryMessage(agent.id, text);
  };

  const statusText =
    phase === 'connecting'
      ? bi('正在接通…', 'Connecting…', lang)
      : phase === 'reconnecting'
        ? bi('网络重连中…', 'Reconnecting…', lang)
        : phase === 'failed'
          ? bi('连接失败', 'Connection failed', lang)
          : phase === 'ending'
            ? bi('已结束', 'Ended', lang)
            : activity === 'agent-thinking'
              ? bi('正在思考…', 'Thinking…', lang)
              : activity === 'agent-speaking'
                ? bi('正在回复…', 'Speaking…', lang)
                : activity === 'caller-speaking'
                  ? bi('正在倾听…', 'Listening…', lang)
                  : muted
                    ? bi('已静音', 'Muted', lang)
                    : bi('通话中', 'Live', lang);

  const renderSettingsBody = (includeSpeakerToggle = false) => (
    <div data-testid="voice-call-settings-panel" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)]">
          {bi('通话设置', 'Call Settings', lang)}
        </div>
        {includeSpeakerToggle && (
          <button
            type="button"
            data-testid="voice-call-speaker-btn"
            aria-pressed={speakerMuted}
            onClick={() => setSpeakerMuted((s) => !s)}
            className={`h-7 px-2.5 rounded-full border text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer transition ${
              speakerMuted
                ? 'border-[var(--rok-danger)]/50 bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
                : 'border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
            }`}
          >
            {speakerMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            {speakerMuted ? bi('扬声器已关', 'Speaker Off', lang) : bi('扬声器已开', 'Speaker On', lang)}
          </button>
        )}
      </div>

      {/* Language selector */}
      <div className="space-y-1.5">
        <div className="text-[12px] font-medium text-[var(--rok-text-secondary)]">
          {bi('语言', 'Language', lang)}
        </div>
        <div data-testid="voice-call-language-chips" className="flex flex-wrap gap-1.5">
          {VOICE_LANGUAGES.map((item) => {
            const active = selectedLanguage === item.code;
            return (
              <button
                key={item.code}
                type="button"
                aria-pressed={active}
                onClick={() => applyVoicePref(selectedVoice, speed, item.code)}
                className={`h-7 px-2.5 rounded-full text-[12px] shrink-0 transition cursor-pointer border ${
                  active
                    ? 'border-[var(--rok-text-primary)] bg-[var(--rok-bg-surface-2)] font-semibold text-[var(--rok-text-primary)]'
                    : 'border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)]/60'
                }`}
              >
                {lang === 'zh' ? item.zh : item.en}
              </button>
            );
          })}
        </div>
      </div>

      {/* Voice selector */}
      <div className="space-y-1.5">
        <div className="text-[12px] font-medium text-[var(--rok-text-secondary)]">
          {bi('音色', 'Voice', lang)}
        </div>
        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
          {voicePills.map((vp) => {
            const active = selectedVoice === vp.id;
            return (
              <button
                key={vp.id || 'auto'}
                type="button"
                data-testid={`voice-pill-${vp.id || 'auto'}`}
                aria-pressed={active}
                onClick={() => applyVoicePref(vp.id, speed, selectedLanguage)}
                className={`h-7 px-3 rounded-full text-[12px] transition cursor-pointer border ${
                  active
                    ? 'border-[var(--rok-text-primary)] bg-[var(--rok-bg-surface-2)] font-semibold text-[var(--rok-text-primary)]'
                    : 'border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)]/60'
                }`}
              >
                {vp.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Speed slider + preset chips (0.5x, 0.75x, 1x, 1.25x, 1.5x, 2x) */}
      <div className="space-y-2">
        <div className="flex items-center gap-2.5">
          <span className="text-[12px] font-medium text-[var(--rok-text-secondary)] shrink-0">
            {bi('语速', 'Speed', lang)}
          </span>
          <input
            type="range"
            data-testid="voice-speed-slider"
            min="0.5"
            max="2.0"
            step="0.1"
            value={speed}
            onChange={(e) => applyVoicePref(selectedVoice, Number(e.target.value), selectedLanguage)}
            className="flex-1 accent-[var(--rok-text-primary)] cursor-pointer"
          />
          <span
            data-testid="voice-speed-value"
            className="text-[12.5px] font-mono tabular-nums font-medium w-10 text-right shrink-0"
          >
            {speed.toFixed(1)}×
          </span>
          <button
            type="button"
            data-testid="voice-speed-reset-btn"
            onClick={() => applyVoicePref(selectedVoice, 1.0, selectedLanguage)}
            className="h-7 px-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[11.5px] text-[var(--rok-text-secondary)] cursor-pointer shrink-0"
          >
            {bi('默认', 'Default', lang)}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SPEED_PRESETS.map((preset) => {
            const active = Math.abs(speed - preset) < 0.04;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => applyVoicePref(selectedVoice, preset, selectedLanguage)}
                className={`h-7 px-2.5 rounded-full text-[11.5px] font-mono transition cursor-pointer border ${
                  active
                    ? 'border-[var(--rok-text-primary)] bg-[var(--rok-bg-surface-2)] font-semibold text-[var(--rok-text-primary)]'
                    : 'border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)]/60'
                }`}
              >
                {formatSpeedChip(preset)}
              </button>
            );
          })}
        </div>
      </div>

      <p data-testid="voice-pref-feedback" className="text-[11.5px] text-[var(--rok-text-muted)] m-0">
        {prefFeedback === 'applied'
          ? bi('已保存 · 将从下一句回复开始生效', 'Applied from next reply', lang)
          : prefFeedback === 'saved'
            ? bi('已保存 · 将在下次通话生效', 'Saved for next call', lang)
            : bi(
                '设置按 Bot 保存，通话中更改从下一句回复开始生效。',
                'Saved per Bot. Changes apply starting from the next reply.',
                lang,
              )}
      </p>
    </div>
  );

  const renderReplyForm = () => (
    <form onSubmit={handleSendVoiceText} className="flex items-center gap-1.5">
      <input
        type="text"
        data-testid="voice-call-send-input"
        value={liveInput}
        onChange={(e) => setLiveInput(e.target.value)}
        placeholder={bi('输入并发送至当前语音通话…', 'Type to speak in live call…', lang)}
        className="flex-1 h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12.5px] outline-none focus:ring-1 focus:ring-[var(--rok-blue-accent)]"
      />
      <button
        type="submit"
        data-testid="voice-call-send-btn"
        disabled={!liveInput.trim()}
        aria-label={bi('发送', 'Send', lang)}
        className="w-8 h-8 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0 transition active:scale-95"
      >
        <Send className="w-3.5 h-3.5" />
      </button>
    </form>
  );

  const renderTranscriptBody = (includeReplyForm = true) => (
    <div data-testid="voice-call-transcript-panel" className="space-y-2.5">
      <div className="max-h-36 overflow-y-auto space-y-1.5 text-[12.5px]">
        {transcriptLines.length === 0 && !streamingBotLine ? (
          <div className="text-[var(--rok-text-muted)] py-3 text-center">
            {bi('尚未转录到任何语音', 'No speech transcribed yet', lang)}
          </div>
        ) : (
          <>
            {transcriptLines.map((line) => (
              <div key={line.id} className={`flex gap-1.5 ${line.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`px-2.5 py-1.5 rounded-[12px] max-w-[88%] whitespace-pre-wrap break-words ${
                    line.role === 'user'
                      ? 'bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)]'
                      : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
                  }`}
                >
                  <span className="font-semibold mr-1">
                    {line.role === 'user' ? bi('你', 'You', lang) : agent.name}:
                  </span>
                  {line.text}
                </div>
              </div>
            ))}
            {streamingBotLine && (
              <div className="flex gap-1.5 justify-start">
                <div className="px-2.5 py-1.5 rounded-[12px] max-w-[88%] whitespace-pre-wrap break-words bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]">
                  <span className="font-semibold mr-1">{agent.name}:</span>
                  {streamingBotLine}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {includeReplyForm && renderReplyForm()}
    </div>
  );

  const toggleMicMute = () => {
    const next = !muted;
    setMuted(next);
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const latestCaption = streamingBotLine
    ? { role: 'assistant' as const, text: streamingBotLine }
    : transcriptLines.length > 0
      ? transcriptLines[transcriptLines.length - 1]!
      : null;

  const isOrbActive =
    phase === 'live' &&
    (activity === 'agent-speaking' || activity === 'caller-speaking' || activity === 'agent-thinking');
  const ringScale = Math.min(1.24, Math.max(0.96, 0.96 + audioLevel * 0.28));

  if (minimized) {
    return (
      <div
        data-testid="voice-call-overlay"
        className="pointer-events-none absolute top-[10px] left-0 right-0 z-30 flex justify-center px-3 sm:px-5"
      >
        <div
          data-testid="voice-call-island"
          className="pointer-events-auto rok-spring-sheet rok-pop-glass w-full sm:w-auto sm:min-w-[360px] max-w-[460px] rounded-[28px] shadow-[0_14px_38px_rgba(0,0,0,0.14),0_2px_8px_rgba(0,0,0,0.06)] text-[var(--rok-text-primary)] overflow-hidden"
        >
          <div data-testid="voice-call-card" className="px-3.5 py-2 flex items-center gap-3">
            <RokBotLivingAvatar
              id={agent.id}
              name={agent.name}
              avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
              avatarShape={(agent as { avatarShape?: string }).avatarShape}
              avatarColor={(agent as { avatarColor?: string }).avatarColor}
              avatarUrl={agent.avatarUrl}
              avatarDataUrl={agent.avatarDataUrl}
              size={34}
              thinking={phase === 'live'}
            />

            <div className="flex-1 min-w-0 space-y-1">
              <ThinActivityTrack phase={phase} activity={activity} level={audioLevel} muted={muted} />
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--rok-text-secondary)]">
                <span data-testid="voice-call-timer" className="font-mono tabular-nums font-medium">
                  {formatCallDuration(elapsedSec)}
                </span>
                <span className="text-[var(--rok-text-muted)]">·</span>
                <span className="truncate">{statusText}</span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="voice-call-settings-btn"
                aria-pressed={gearOpen}
                onClick={() => {
                  setGearOpen((g) => !g);
                  setCaptionsOpen(false);
                }}
                aria-label={bi('通话设置', 'Call settings', lang)}
                title={bi('通话设置', 'Call settings', lang)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                  gearOpen
                    ? 'bg-[var(--rok-text-primary)] text-[var(--rok-bg-card)]'
                    : 'bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)]/70 text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="voice-call-transcript-btn"
                aria-pressed={captionsOpen}
                onClick={() => {
                  setCaptionsOpen((c) => !c);
                  setGearOpen(false);
                }}
                aria-label={bi('实时字幕与消息', 'Live transcript & messages', lang)}
                title={bi('实时字幕与消息', 'Live transcript & messages', lang)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                  captionsOpen
                    ? 'bg-[var(--rok-text-primary)] text-[var(--rok-bg-card)]'
                    : 'bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)]/70 text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
                }`}
              >
                <MessageSquareText className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="voice-call-mute-btn"
                aria-pressed={muted}
                onClick={toggleMicMute}
                aria-label={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
                title={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                  muted
                    ? 'bg-[var(--rok-danger)]/15 border border-[var(--rok-danger)]/30 text-[var(--rok-danger)]'
                    : 'bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)]/70 text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
                }`}
              >
                {muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                data-testid="voice-call-expand-btn"
                onClick={() => setMinimized(false)}
                aria-label={bi('展开通话弹窗', 'Expand call modal', lang)}
                title={bi('展开通话弹窗', 'Expand call modal', lang)}
                className="w-8 h-8 rounded-full bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)]/70 text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] flex items-center justify-center transition cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="voice-call-end-btn"
                onClick={endCall}
                aria-label={bi('挂断', 'End call', lang)}
                title={bi('挂断', 'End call', lang)}
                className="w-8 h-8 rounded-full bg-[#EF4444] text-white flex items-center justify-center shadow-sm hover:opacity-90 transition cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {phase === 'failed' && (
            <div className="px-4 py-2 border-t border-[var(--rok-border-subtle)] flex items-center justify-between text-[12px]">
              <span className="text-[var(--rok-danger)] font-medium">
                {bi('语音连接已断开', 'Voice call disconnected', lang)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPhase('connecting');
                  setReconnectAttempt((n) => n + 1);
                }}
                className="h-7 px-2.5 rounded-full bg-[var(--rok-blue-accent)] text-white inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                {bi('重连', 'Reconnect', lang)}
              </button>
            </div>
          )}

          {gearOpen && (
            <div className="px-4 pt-3 pb-3.5 border-t border-[var(--rok-border-subtle)]">
              {renderSettingsBody(true)}
            </div>
          )}

          {captionsOpen && (
            <div className="px-4 pt-2.5 pb-3 border-t border-[var(--rok-border-subtle)]">
              {renderTranscriptBody(true)}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="voice-call-overlay"
      className="pointer-events-none absolute top-[12px] left-0 right-0 z-30 flex justify-center px-3 sm:px-5"
    >
      <div
        data-testid="voice-call-popup-modal"
        role="dialog"
        aria-label={bi(`${agent.name} 语音通话`, `Voice call with ${agent.name}`, lang)}
        className="pointer-events-auto rok-spring-sheet rok-pop-glass w-full max-w-[368px] rounded-[30px] shadow-[0_22px_60px_rgba(0,0,0,0.22),0_4px_14px_rgba(0,0,0,0.08)] text-[var(--rok-text-primary)] overflow-hidden"
      >
        <div data-testid="voice-call-card">
          {/* Phone Modal Top Bar: [⌄ 收起] ... [● MM:SS · Status] */}
          <div className="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="voice-call-minimize-btn"
              onClick={() => setMinimized(true)}
              aria-label={bi('收起为悬浮条', 'Minimize to floating island', lang)}
              className="h-8 pl-2.5 pr-3 rounded-full bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)] text-[12px] font-medium text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] inline-flex items-center gap-1 transition cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>{bi('收起', 'Minimize', lang)}</span>
            </button>

            <div className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)]/85 border border-[var(--rok-border-subtle)] text-[11.5px] flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  phase === 'live'
                    ? 'bg-[var(--rok-success)] animate-pulse'
                    : phase === 'failed'
                      ? 'bg-[var(--rok-danger)]'
                      : 'bg-amber-500 animate-pulse'
                }`}
              />
              <span data-testid="voice-call-timer" className="font-mono tabular-nums font-semibold">
                {formatCallDuration(elapsedSec)}
              </span>
              <span className="text-[var(--rok-text-muted)]">·</span>
              <span className="text-[var(--rok-text-secondary)] truncate max-w-[96px]">{statusText}</span>
            </div>
          </div>

          {/* Centered Pulsing Fluid Bot Orb with concentric acoustic rings */}
          <div className="px-5 pt-3 pb-2.5 flex flex-col items-center text-center">
            <div className="relative w-32 h-32 flex items-center justify-center">
              {/* Outer concentric acoustic rings */}
              <span
                aria-hidden="true"
                className={`absolute inset-0 rounded-full border border-[var(--rok-blue-accent)]/25 transition-transform duration-300 ${
                  isOrbActive ? 'rok-acoustic-ring' : 'opacity-45'
                }`}
                style={{ transform: `scale(${ringScale})` }}
              />
              <span
                aria-hidden="true"
                className={`absolute inset-2.5 rounded-full border border-[var(--rok-blue-accent)]/35 transition-transform duration-300 ${
                  isOrbActive ? 'rok-acoustic-ring' : 'opacity-60'
                }`}
                style={isOrbActive ? { animationDelay: '0.7s' } : undefined}
              />
              <span
                aria-hidden="true"
                className="absolute inset-5 rounded-full bg-[var(--rok-blue-accent)]/10 blur-md pointer-events-none"
              />
              <RokBotLivingAvatar
                id={agent.id}
                name={agent.name}
                avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
                avatarShape={(agent as { avatarShape?: string }).avatarShape}
                avatarColor={(agent as { avatarColor?: string }).avatarColor}
                avatarUrl={agent.avatarUrl}
                avatarDataUrl={agent.avatarDataUrl}
                size={84}
                thinking={phase === 'live'}
              />
            </div>

            <div className="mt-1 text-[17.5px] font-bold tracking-tight truncate max-w-full">
              {agent.name}
            </div>
            <div className="mt-1.5 flex items-center justify-center">
              <DottedWaveform phase={phase} activity={activity} level={audioLevel} muted={muted} dotCount={16} />
            </div>
          </div>

          {phase === 'failed' && (
            <div className="mx-4 mb-2.5 px-3.5 py-2 rounded-[14px] bg-[var(--rok-danger)]/10 border border-[var(--rok-danger)]/25 flex items-center justify-between text-[12px]">
              <span className="text-[var(--rok-danger)] font-medium">
                {bi('语音连接已断开', 'Voice call disconnected', lang)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPhase('connecting');
                  setReconnectAttempt((n) => n + 1);
                }}
                className="h-7 px-2.5 rounded-full bg-[var(--rok-blue-accent)] text-white inline-flex items-center gap-1 text-[11.5px] font-medium cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                {bi('重连', 'Reconnect', lang)}
              </button>
            </div>
          )}

          {/* Rolling Captions Ticker + In-Call Reply Box */}
          <div className="px-4 pb-3 space-y-2">
            {captionsOpen ? (
              <div className="p-2.5 rounded-[16px] bg-[var(--rok-bg-card)]/75 border border-[var(--rok-border-subtle)]">
                {renderTranscriptBody(false)}
              </div>
            ) : (
              <div
                data-testid="voice-call-rolling-caption"
                className="px-3 py-1.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70 text-[12px] text-[var(--rok-text-secondary)] text-center truncate min-h-[28px] flex items-center justify-center"
              >
                {latestCaption ? (
                  <span>
                    <strong className="text-[var(--rok-text-primary)] mr-1">
                      {latestCaption.role === 'user' ? bi('你', 'You', lang) : agent.name}:
                    </strong>
                    {latestCaption.text}
                  </span>
                ) : (
                  <span className="text-[var(--rok-text-muted)]">
                    {bi('实时语音字幕将显示在这里', 'Live voice captions appear here', lang)}
                  </span>
                )}
              </div>
            )}

            {renderReplyForm()}
          </div>

          {gearOpen && (
            <div className="px-4 py-3 border-t border-[var(--rok-border-subtle)] max-h-[220px] overflow-y-auto bg-[var(--rok-bg-card)]/60">
              {renderSettingsBody(false)}
            </div>
          )}

          {/* Bottom 4-Control Phone Call Dock + Hangup: [🎤] [🔊] [💬] [⚙️] [🔴 📞 挂断] */}
          <div className="px-4 py-3 border-t border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]/55 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="voice-call-mute-btn"
              aria-pressed={muted}
              onClick={toggleMicMute}
              aria-label={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
              title={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer active:scale-95 ${
                muted
                  ? 'bg-[var(--rok-danger)]/15 border border-[var(--rok-danger)]/35 text-[var(--rok-danger)]'
                  : 'bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)] hover:bg-[var(--rok-border)]/60'
              }`}
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              data-testid="voice-call-speaker-btn"
              aria-pressed={speakerMuted}
              onClick={() => setSpeakerMuted((s) => !s)}
              aria-label={speakerMuted ? bi('开启扬声器', 'Unmute speaker', lang) : bi('扬声器', 'Speaker', lang)}
              title={speakerMuted ? bi('开启扬声器', 'Unmute speaker', lang) : bi('扬声器', 'Speaker', lang)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer active:scale-95 ${
                speakerMuted
                  ? 'bg-[var(--rok-danger)]/15 border border-[var(--rok-danger)]/35 text-[var(--rok-danger)]'
                  : 'bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)] hover:bg-[var(--rok-border)]/60'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              data-testid="voice-call-transcript-btn"
              aria-pressed={captionsOpen}
              onClick={() => {
                setCaptionsOpen((c) => !c);
                setGearOpen(false);
              }}
              aria-label={bi('实时字幕与消息', 'Live transcript & messages', lang)}
              title={bi('实时字幕与消息', 'Live transcript & messages', lang)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer active:scale-95 ${
                captionsOpen
                  ? 'bg-[var(--rok-text-primary)] text-[var(--rok-bg-card)]'
                  : 'bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)] hover:bg-[var(--rok-border)]/60'
              }`}
            >
              <MessageSquareText className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="voice-call-settings-btn"
              aria-pressed={gearOpen}
              onClick={() => {
                setGearOpen((g) => !g);
                setCaptionsOpen(false);
              }}
              aria-label={bi('通话设置', 'Call settings', lang)}
              title={bi('通话设置', 'Call settings', lang)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer active:scale-95 ${
                gearOpen
                  ? 'bg-[var(--rok-text-primary)] text-[var(--rok-bg-card)]'
                  : 'bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)] hover:bg-[var(--rok-border)]/60'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="voice-call-end-btn"
              onClick={endCall}
              aria-label={bi('挂断', 'End call', lang)}
              title={bi('挂断', 'End call', lang)}
              className="h-10 px-4 rounded-full bg-[#EF4444] text-white inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold shadow-sm hover:opacity-90 transition cursor-pointer active:scale-95"
            >
              <PhoneOff className="w-4 h-4" />
              <span>{bi('挂断', 'End', lang)}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
