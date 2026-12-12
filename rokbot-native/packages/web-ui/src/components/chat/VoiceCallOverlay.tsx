import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Settings2, Volume2, VolumeX } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { Avatar } from '@/components/common/Avatar';

export const VoiceCallOverlay: React.FC = () => {
  const agentId = useUiStore((s) => s.voiceCallAgentId);
  const setVoiceCallAgentId = useUiStore((s) => s.setVoiceCallAgentId);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);

  const [status, setStatus] = useState<'connecting' | 'connected' | 'ended' | 'error'>('connecting');
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voices, setVoices] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedVoice, setSelectedVoice] = useState('');
  const [speed, setSpeed] = useState(1);
  const [gearOpen, setGearOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const agent = agents.find((a) => a.id === agentId);

  useEffect(() => {
    if (!agentId) return;
    let cancelled = false;
    setStatus('connecting');
    setTranscript('');

    void api
      .getVoiceOptions()
      .then((res) => {
        if (cancelled) return;
        setVoices(res.voices ?? []);
        if (res.defaults?.voiceId) setSelectedVoice(res.defaults.voiceId);
        if (res.defaults?.speed) setSpeed(res.defaults.speed);
      })
      .catch(() => undefined);

    void api
      .createVoiceSession(agentId)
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
              streamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true });
            }
          } catch {
            // Mic optional in headless environments
          }
        };

        ws.onmessage = (ev) => {
          if (typeof ev.data !== 'string') return;
          try {
            const msg = JSON.parse(ev.data) as { type?: string; delta?: string; transcript?: string };
            if (msg.type === 'response.audio_transcript.delta' && msg.delta) {
              setTranscript((prev) => prev + msg.delta);
            } else if (
              msg.type === 'conversation.item.input_audio_transcription.completed' &&
              msg.transcript
            ) {
              setTranscript((prev) => `${prev}\n> ${msg.transcript}\n`);
            }
          } catch {
            // ignore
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
      try {
        wsRef.current?.send(JSON.stringify({ type: 'session.close' }));
      } catch {
        // ignore
      }
      wsRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [agentId, lang, pushToast]);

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

  return (
    <div
      data-testid="voice-call-overlay"
      className="fixed inset-0 z-[65] bg-[var(--rok-bg-paper)] text-[var(--rok-text-primary)] flex flex-col items-center justify-between p-6"
    >
      <div className="w-full max-w-md flex items-center justify-between">
        <span className="text-[13px] font-semibold text-[var(--rok-text-secondary)]">
          {status === 'connected'
            ? bi('通话中', 'Connected', lang)
            : status === 'connecting'
              ? bi('连接中…', 'Connecting…', lang)
              : status === 'error'
                ? bi('连接失败', 'Connection error', lang)
                : bi('已结束', 'Ended', lang)}
        </span>
        <button
          type="button"
          onClick={() => setGearOpen((g) => !g)}
          aria-label={bi('音色与语速', 'Voice options', lang)}
          className="rok-circle-btn"
        >
          <Settings2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-col items-center text-center max-w-md w-full">
        <Avatar
          id={agent.id}
          name={agent.name}
          avatarUrl={agent.avatarUrl}
          avatarDataUrl={agent.avatarDataUrl}
          size={112}
          className={status === 'connected' ? 'ring-4 ring-[var(--rok-success)]/30' : ''}
        />
        <h2 className="text-[24px] font-bold mt-4">{agent.name}</h2>
        <p className="text-[14px] text-[var(--rok-text-secondary)] mt-2 min-h-[48px] whitespace-pre-wrap">
          {transcript || bi('实时语音对话已准备就绪', 'Realtime voice session ready', lang)}
        </p>

        {gearOpen && (
          <div className="mt-4 w-full p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3 text-left">
            {voices.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
                  {bi('音色', 'Voice', lang)}
                </label>
                <select
                  value={selectedVoice}
                  onChange={(e) => {
                    setSelectedVoice(e.target.value);
                    void api.updateVoicePreference(agent.id, { voiceId: e.target.value, speed });
                  }}
                  className="w-full h-9 px-3 rounded-lg bg-[var(--rok-bg-surface-2)] text-sm"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
                {bi('语速', 'Speed', lang)}: {speed}x
              </label>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.25"
                value={speed}
                onChange={(e) => {
                  const s = Number(e.target.value);
                  setSpeed(s);
                  void api.updateVoicePreference(agent.id, { voiceId: selectedVoice || undefined, speed: s });
                }}
                className="w-full"
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-6 pb-4">
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setMuted(next);
            streamRef.current?.getAudioTracks().forEach((t) => {
              t.enabled = !next;
            });
          }}
          className="w-14 h-14 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-center cursor-pointer"
          aria-label={bi('静音', 'Mute', lang)}
        >
          {muted ? <MicOff className="w-5 h-5 text-[var(--rok-danger)]" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          data-testid="voice-call-end-btn"
          onClick={endCall}
          className="w-16 h-16 rounded-full bg-[var(--rok-danger)] text-white flex items-center justify-center shadow-lg cursor-pointer"
          aria-label={bi('挂断', 'End call', lang)}
        >
          <PhoneOff className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => setSpeakerMuted((s) => !s)}
          className="w-14 h-14 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-center cursor-pointer"
          aria-label={bi('扬声器', 'Speaker', lang)}
        >
          {speakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>
    </div>
  );
};
