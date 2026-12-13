import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquareText,
  Mic,
  MicOff,
  PhoneOff,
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

interface VoiceTranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface VoiceOptionPill {
  id: string;
  label: string;
}

function formatCallDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface StoredVoicePref {
  voiceId: string;
  speed: number;
}

function clampVoiceSpeed(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 1.0;
  return Math.round(Math.min(2.0, Math.max(0.5, n)) * 10) / 10;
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

export const VoiceCallOverlay: React.FC = () => {
  const agentId = useUiStore((s) => s.voiceCallAgentId);
  const setVoiceCallAgentId = useUiStore((s) => s.setVoiceCallAgentId);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const hostId = useSessionStore((s) => s.hostId);
  const agents = useRosterStore((s) => s.agents);
  const upsertAgent = useRosterStore((s) => s.upsertAgent);

  const [status, setStatus] = useState<'connecting' | 'connected' | 'ended' | 'error'>('connecting');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0.28);
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [transcriptLines, setTranscriptLines] = useState<VoiceTranscriptLine[]>([]);
  const [liveInput, setLiveInput] = useState('');
  const [voices, setVoices] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedVoice, setSelectedVoice] = useState('');
  const [speed, setSpeed] = useState(1.0);
  const [prefFeedback, setPrefFeedback] = useState<'none' | 'applied' | 'saved'>('none');
  const [gearOpen, setGearOpen] = useState(false);
  const [captionsOpen, setCaptionsOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const agent = agents.find((a) => a.id === agentId);

  // Build voice pill options matching web-voice-call-settings.webp
  const voicePills = useMemo<VoiceOptionPill[]>(() => {
    const autoPill: VoiceOptionPill = {
      id: '',
      label: bi('自动 (按 Bot 匹配)', 'Auto (match Bot)', lang),
    };
    const fallbackPills: VoiceOptionPill[] = [
      { id: 'gentle-female', label: bi('温柔女声', 'Warm Female', lang) },
      { id: 'calm-narrator', label: bi('沉稳解说', 'Calm Narrator', lang) },
      { id: 'crisp-studio', label: 'Crisp Studio' },
    ];
    if (voices.length === 0) {
      return [autoPill, ...fallbackPills];
    }
    const seen = new Set<string>(['']);
    const apiPills: VoiceOptionPill[] = [];
    for (const v of voices) {
      if (!v.id || seen.has(v.id)) continue;
      seen.add(v.id);
      apiPills.push({ id: v.id, label: v.name || v.id });
    }
    return [autoPill, ...apiPills];
  }, [voices, lang]);

  // Call duration timer while connected
  useEffect(() => {
    if (!agentId || status !== 'connected') return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [agentId, status]);

  // Gentle live audio level animation when connected (enhanced by real mic analyser when available)
  useEffect(() => {
    if (!agentId || status !== 'connected' || muted) {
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
  }, [agentId, status, muted]);

  useEffect(() => {
    if (!agentId) return;
    let cancelled = false;
    setStatus('connecting');
    setElapsedSec(0);
    setTranscriptLines([]);
    setLiveInput('');
    setGearOpen(false);
    setCaptionsOpen(false);
    setPrefFeedback('none');

    // Hydrate per-Bot saved voice preference (Host agent.voice -> localStorage fallback -> defaults)
    const liveAgent = useRosterStore.getState().agents.find((a) => a.id === agentId);
    const agentVoice = (
      liveAgent as { voice?: { id?: string; voiceId?: string; speed?: number } } | undefined
    )?.voice;
    const stored = readStoredVoicePref(hostId, agentId);
    const initialVoice = agentVoice?.voiceId ?? agentVoice?.id ?? stored?.voiceId ?? '';
    const initialSpeed = clampVoiceSpeed(agentVoice?.speed ?? stored?.speed ?? 1.0);
    setSelectedVoice(initialVoice);
    setSpeed(initialSpeed);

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

    void api
      .createVoiceSession(agentId, 'legacy', sessionVoicePref)
      .then(async (session) => {
        if (cancelled) return;
        const protocol = `xai-client-secret.${session.clientSecret}`;
        const ws = new WebSocket(session.websocketUrl, [protocol]);
        wsRef.current = ws;

        ws.onopen = async () => {
          if (cancelled) {
            ws.close();
            return;
          }
          setStatus('connected');
          try {
            if (navigator.mediaDevices?.getUserMedia) {
              const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
              streamRef.current = stream;
              const AudioCtx =
                typeof window !== 'undefined'
                  ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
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
                  setAudioLevel((prev) => Math.max(0.12, Math.min(1, prev * 0.5 + avg * 2.2)));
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
              transcript?: string;
              response_id?: string;
              item_id?: string;
            };
            if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
              setCaptionsOpen(true);
              setTranscriptLines((prev) => {
                const last = prev[prev.length - 1];
                if (last && last.role === 'assistant') {
                  return [
                    ...prev.slice(0, -1),
                    { ...last, text: `${last.text}${msg.delta}` },
                  ];
                }
                return [
                  ...prev.slice(-11),
                  { id: msg.response_id ?? `bot-${Date.now()}`, role: 'assistant', text: msg.delta! },
                ];
              });
            } else if (
              msg.type === 'conversation.item.input_audio_transcription.completed' &&
              msg.transcript
            ) {
              setCaptionsOpen(true);
              setTranscriptLines((prev) => [
                ...prev.slice(-11),
                { id: msg.item_id ?? `user-${Date.now()}`, role: 'user', text: msg.transcript! },
              ]);
              void useChatStore.getState().openChat(agentId);
            } else if (msg.type === 'response.done') {
              void useChatStore.getState().openChat(agentId);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          if (!cancelled) setStatus('error');
        };

        ws.onclose = () => {
          if (!cancelled) setStatus('ended');
        };
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('error');
          pushToast(
            err instanceof Error ? err.message : bi('语音通话不可用', 'Voice call unavailable', lang),
            'danger',
          );
        }
      });

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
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
  }, [agentId, hostId, lang, pushToast]);

  if (!agentId || !agent) return null;

  const endCall = () => {
    try {
      wsRef.current?.send(JSON.stringify({ type: 'session.close' }));
    } catch {
      // ignore
    }
    wsRef.current?.close();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setVoiceCallAgentId(null);
  };

  const applyVoicePref = (nextVoice: string, rawSpeed: number) => {
    const nextSpeed = clampVoiceSpeed(rawSpeed);
    setSelectedVoice(nextVoice);
    setSpeed(nextSpeed);
    writeStoredVoicePref(hostId, agent.id, { voiceId: nextVoice, speed: nextSpeed });
    upsertAgent({
      ...agent,
      voice: {
        ...(nextVoice ? { id: nextVoice, voiceId: nextVoice } : {}),
        speed: nextSpeed,
      },
    } as typeof agent);

    const isLiveConnected = status === 'connected';
    setPrefFeedback(isLiveConnected ? 'applied' : 'saved');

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
    setCaptionsOpen(true);
    setTranscriptLines((prev) => [
      ...prev.slice(-11),
      { id: `local-user-${Date.now()}`, role: 'user', text },
    ]);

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
        // fall back to regular chat send below
      }
    }

    // Fallback when WS is still connecting or unavailable so message still reaches live chat
    void useChatStore.getState().retryMessage(agent.id, text);
  };

  const statusText =
    status === 'connected'
      ? bi('通话中', 'Connected', lang)
      : status === 'connecting'
        ? bi('连接中…', 'Connecting…', lang)
        : status === 'error'
          ? bi('连接失败', 'Connection error', lang)
          : bi('已结束', 'Ended', lang);

  return (
    <div
      data-testid="voice-call-overlay"
      className="pointer-events-none absolute top-[64px] left-0 right-0 z-30 flex justify-center px-3 sm:px-5"
    >
      <div
        data-testid="voice-call-card"
        className="pointer-events-auto w-full max-w-[440px] rounded-[24px] shadow-2xl border border-[var(--rok-border)] bg-[var(--rok-bg-card)]/95 backdrop-blur-xl text-[var(--rok-text-primary)] overflow-hidden"
      >
        {/* Top bar: [ Bot LivingAvatar (38px) | live audio level bar + 00:12 + status | ⚙️ | 💬 | 🎤 | 🔊 | 📞 ] */}
        <div className="px-3.5 py-2.5 flex items-center gap-2.5">
          <RokBotLivingAvatar
            id={agent.id}
            name={agent.name}
            avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
            avatarShape={(agent as { avatarShape?: string }).avatarShape}
            avatarColor={(agent as { avatarColor?: string }).avatarColor}
            avatarUrl={agent.avatarUrl}
            avatarDataUrl={agent.avatarDataUrl}
            size={38}
            thinking={status === 'connected'}
          />

          <div className="flex-1 min-w-0 space-y-1">
            {/* Live audio level bar */}
            <div
              data-testid="voice-call-level-bar"
              className="h-1.5 w-full rounded-full bg-[var(--rok-bg-surface-2)] overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[var(--rok-blue-accent)] transition-[width] duration-150"
                style={{ width: `${Math.round(Math.max(8, Math.min(100, audioLevel * 100)))}%` }}
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--rok-text-secondary)]">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  status === 'connected'
                    ? 'bg-[var(--rok-success)] animate-pulse'
                    : status === 'error'
                      ? 'bg-[var(--rok-danger)]'
                      : 'bg-[var(--rok-text-muted)]'
                }`}
              />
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
              onClick={() => setGearOpen((g) => !g)}
              aria-label={bi('通话设置', 'Call settings', lang)}
              title={bi('通话设置', 'Call settings', lang)}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                gearOpen
                  ? 'bg-[var(--rok-text-primary)]/12 text-[var(--rok-text-primary)] ring-1 ring-[var(--rok-border)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="voice-call-transcript-btn"
              aria-pressed={captionsOpen}
              onClick={() => setCaptionsOpen((c) => !c)}
              aria-label={bi('实时字幕与消息', 'Live transcript & messages', lang)}
              title={bi('实时字幕与消息', 'Live transcript & messages', lang)}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                captionsOpen
                  ? 'bg-[var(--rok-text-primary)]/12 text-[var(--rok-text-primary)] ring-1 ring-[var(--rok-border)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
              }`}
            >
              <MessageSquareText className="w-4 h-4" />
            </button>

            <button
              type="button"
              data-testid="voice-call-mute-btn"
              aria-pressed={muted}
              onClick={() => {
                const next = !muted;
                setMuted(next);
                streamRef.current?.getAudioTracks().forEach((t) => {
                  t.enabled = !next;
                });
              }}
              aria-label={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
              title={muted ? bi('取消静音', 'Unmute', lang) : bi('静音', 'Mute', lang)}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                muted
                  ? 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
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
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
                speakerMuted
                  ? 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
              }`}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              data-testid="voice-call-end-btn"
              onClick={endCall}
              aria-label={bi('挂断', 'End call', lang)}
              title={bi('挂断', 'End call', lang)}
              className="w-9 h-9 rounded-full bg-[var(--rok-danger)] text-white flex items-center justify-center shadow-sm hover:opacity-90 transition cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline Call Settings Drawer (exact 1:1 match to web-voice-call-settings.webp) */}
        {gearOpen && (
          <div
            data-testid="voice-call-settings-panel"
            className="px-4 pt-3 pb-3.5 border-t border-[var(--rok-border-subtle)] space-y-3"
          >
            <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)]">
              {bi('通话设置', 'Call Settings', lang)}
            </div>

            <div className="space-y-1.5">
              <div className="text-[12px] font-medium text-[var(--rok-text-secondary)]">
                {bi('音色', 'Voice', lang)}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {voicePills.map((vp) => {
                  const active = selectedVoice === vp.id;
                  return (
                    <button
                      key={vp.id || 'auto'}
                      type="button"
                      data-testid={`voice-pill-${vp.id || 'auto'}`}
                      aria-pressed={active}
                      onClick={() => applyVoicePref(vp.id, speed)}
                      className={`h-8 px-3 rounded-full text-[12.5px] transition cursor-pointer border ${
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
                onChange={(e) => applyVoicePref(selectedVoice, Number(e.target.value))}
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
                onClick={() => applyVoicePref(selectedVoice, 1.0)}
                className="h-7 px-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[11.5px] text-[var(--rok-text-secondary)] cursor-pointer shrink-0"
              >
                {bi('默认', 'Default', lang)}
              </button>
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
        )}

        {/* Inline Live Transcript Preview & Quick Speak Input */}
        {captionsOpen && (
          <div
            data-testid="voice-call-transcript-panel"
            className="px-4 pt-2.5 pb-3 border-t border-[var(--rok-border-subtle)] space-y-2.5"
          >
            <div className="max-h-32 overflow-y-auto space-y-1.5 text-[12.5px]">
              {transcriptLines.length === 0 ? (
                <div className="text-[var(--rok-text-muted)] py-1">
                  {bi(
                    '实时语音字幕将显示在此处，下方对话记录同步保持可见可滚动。',
                    'Live voice captions appear here while the chat thread remains fully interactive below.',
                    lang,
                  )}
                </div>
              ) : (
                transcriptLines.map((line) => (
                  <div
                    key={line.id}
                    className={`flex gap-1.5 ${
                      line.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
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
                ))
              )}
            </div>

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
                className="w-8 h-8 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
