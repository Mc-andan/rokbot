import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Loader2, Phone, Play, Square } from 'lucide-react';
import type { TolerantTranscriptEntry, VoicePreference } from '@rokbot/protocol';
import { bi, formatExactClock } from '@/lib/i18n';
import {
  getActiveVoiceReplayKey,
  stopActiveVoiceReplay,
  toggleVoiceTurnReplay,
  type VoiceReplayState,
} from '@/lib/voice-replay';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import {
  WaveformScrubBars,
  cycleWaveformSpeed,
  formatWaveformSpeed,
  type WaveformSpeed,
} from './AudioWaveformBubble';

export interface VoiceReceiptTurn {
  id?: string;
  speaker: 'user' | 'assistant';
  text: string;
  timestampMs?: number;
  hasCachedAudio?: boolean;
}

export interface NormalizedVoiceReceipt {
  id: string;
  callId: string;
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  turns: VoiceReceiptTurn[];
  summary?: string;
  status?: string;
}

export function isVoiceCallReceiptEntry(entry: TolerantTranscriptEntry): boolean {
  const k = entry.kind as string;
  if (k === 'voice-call' || k === 'voice-call-receipt') return true;
  if (k === 'send-message') {
    const msg = (entry as { message?: { type?: string } }).message;
    if (msg?.type === 'voice-call-receipt') return true;
  }
  return false;
}

export function normalizeVoiceCallReceipt(entry: TolerantTranscriptEntry): NormalizedVoiceReceipt {
  const raw = entry as Record<string, unknown>;
  const nested =
    raw.message && typeof raw.message === 'object'
      ? (raw.message as Record<string, unknown>)
      : null;
  const src = nested?.type === 'voice-call-receipt' ? nested : raw;

  const callId =
    (typeof src.callId === 'string' && src.callId) ||
    (typeof raw.callId === 'string' && raw.callId) ||
    entry.id ||
    'voice-call';

  const startedAtMs =
    typeof src.startedAtMs === 'number'
      ? src.startedAtMs
      : typeof raw.startedAtMs === 'number'
        ? raw.startedAtMs
        : (entry.timestampMs ?? Date.now());
  const endedAtMs =
    typeof src.endedAtMs === 'number'
      ? src.endedAtMs
      : typeof raw.endedAtMs === 'number'
        ? raw.endedAtMs
        : startedAtMs;

  let durationMs = 0;
  if (typeof src.durationMs === 'number' && Number.isFinite(src.durationMs)) {
    durationMs = Math.max(0, src.durationMs);
  } else if (typeof src.durationSec === 'number' && Number.isFinite(src.durationSec)) {
    durationMs = Math.max(0, src.durationSec * 1000);
  } else if (typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs)) {
    durationMs = Math.max(0, raw.durationMs);
  } else if (typeof raw.durationSec === 'number' && Number.isFinite(raw.durationSec)) {
    durationMs = Math.max(0, raw.durationSec * 1000);
  } else if (endedAtMs > startedAtMs) {
    durationMs = endedAtMs - startedAtMs;
  }

  const rawTurns = Array.isArray(src.turns)
    ? src.turns
    : Array.isArray(raw.turns)
      ? raw.turns
      : [];

  const turns: VoiceReceiptTurn[] = rawTurns
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t): VoiceReceiptTurn => ({
      id: typeof t.id === 'string' ? t.id : undefined,
      speaker: t.speaker === 'user' || t.role === 'user' ? 'user' : 'assistant',
      text: String(t.text ?? t.content ?? ''),
      timestampMs: typeof t.timestampMs === 'number' ? t.timestampMs : undefined,
      hasCachedAudio: typeof t.hasCachedAudio === 'boolean' ? t.hasCachedAudio : undefined,
    }))
    .filter((t) => t.text.trim().length > 0);

  const summary =
    typeof src.summary === 'string'
      ? src.summary
      : typeof raw.summary === 'string'
        ? raw.summary
        : undefined;

  const status =
    typeof src.status === 'string'
      ? src.status
      : typeof raw.status === 'string'
        ? raw.status
        : undefined;

  return {
    id: entry.id ?? callId,
    callId,
    startedAtMs,
    endedAtMs,
    durationMs,
    turns,
    summary,
    status,
  };
}

function formatDurationMMSS(durationMs: number): string {
  const totalSec = Math.max(0, Math.round(durationMs / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function renderHighlightedText(text: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(re);
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        data-testid="chat-find-mark"
        className="bg-[#FEF08A] dark:bg-[#854D0E]/70 text-inherit rounded-[3px] px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

interface TurnState {
  state: VoiceReplayState;
  errorTooltip?: string;
}

export const VoiceCallReceiptCard: React.FC<{
  agentId: string;
  entry: TolerantTranscriptEntry;
  isHighlighted?: boolean;
  highlightQuery?: string;
}> = ({ agentId, entry, isHighlighted = false, highlightQuery = '' }) => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const agent = useRosterStore((s) => s.agents.find((a) => a.id === agentId));
  const timeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;

  const receipt = normalizeVoiceCallReceipt(entry);
  const [expanded, setExpanded] = useState(receipt.turns.length > 0);
  const [turnStates, setTurnStates] = useState<Record<string, TurnState>>({});
  const [playingFullCall, setPlayingFullCall] = useState(false);
  const [activeTurnIdx, setActiveTurnIdx] = useState(-1);
  const [playbackSpeed, setPlaybackSpeed] = useState<WaveformSpeed>(1);
  const fullCallSeqRef = useRef<{ active: boolean; idx: number }>({ active: false, idx: -1 });
  const errorTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    return () => {
      fullCallSeqRef.current = { active: false, idx: -1 };
      for (const t of Object.values(errorTimersRef.current)) {
        clearTimeout(t);
      }
    };
  }, []);

  const botVoicePref = (agent as { voice?: VoicePreference } | undefined)?.voice;

  const playTurnAt = (idx: number, sequential: boolean) => {
    const turn = receipt.turns[idx];
    if (!turn) {
      fullCallSeqRef.current = { active: false, idx: -1 };
      setPlayingFullCall(false);
      return;
    }
    const turnKey = `${receipt.callId}:${turn.id ?? idx}`;
    if (errorTimersRef.current[turnKey]) {
      clearTimeout(errorTimersRef.current[turnKey]);
      delete errorTimersRef.current[turnKey];
    }

    fullCallSeqRef.current = sequential ? { active: true, idx } : { active: false, idx: -1 };
    setPlayingFullCall(sequential);
    setActiveTurnIdx(idx);

    let sawPlayingOrLoading = false;
    void toggleVoiceTurnReplay({
      turnKey,
      agentId,
      speaker: turn.speaker,
      text: turn.text,
      voice: { ...botVoicePref, speed: playbackSpeed },
      callId: receipt.callId,
      onUpdate: (update) => {
        if (update.state === 'loading' || update.state === 'playing') {
          sawPlayingOrLoading = true;
          setActiveTurnIdx(idx);
        }
        if (update.state === 'error') {
          const tooltip =
            update.errorCode === 404
              ? bi('音频缓存已过期', 'Audio cache expired', lang)
              : bi('播放失败', 'Playback failed', lang);
          setTurnStates((prev) => ({
            ...prev,
            [turnKey]: { state: 'error', errorTooltip: tooltip },
          }));
          errorTimersRef.current[turnKey] = setTimeout(() => {
            setTurnStates((prev) => ({
              ...prev,
              [turnKey]: { state: 'idle' },
            }));
            delete errorTimersRef.current[turnKey];
          }, 3000);
          if (fullCallSeqRef.current.active && fullCallSeqRef.current.idx === idx) {
            if (idx + 1 < receipt.turns.length) {
              setTimeout(() => {
                if (fullCallSeqRef.current.active && fullCallSeqRef.current.idx === idx) {
                  playTurnAt(idx + 1, true);
                }
              }, 300);
            } else {
              fullCallSeqRef.current = { active: false, idx: -1 };
              setPlayingFullCall(false);
              setActiveTurnIdx(-1);
            }
          } else {
            setActiveTurnIdx(-1);
          }
        } else {
          setTurnStates((prev) => ({
            ...prev,
            [turnKey]: { state: update.state },
          }));
          if (
            update.state === 'idle' &&
            sawPlayingOrLoading &&
            fullCallSeqRef.current.active &&
            fullCallSeqRef.current.idx === idx
          ) {
            if (idx + 1 < receipt.turns.length && getActiveVoiceReplayKey() === null) {
              playTurnAt(idx + 1, true);
            } else if (idx + 1 >= receipt.turns.length) {
              fullCallSeqRef.current = { active: false, idx: -1 };
              setPlayingFullCall(false);
              setActiveTurnIdx(-1);
            }
          } else if (update.state === 'idle' && !fullCallSeqRef.current.active) {
            setActiveTurnIdx(-1);
          }
        }
      },
    });
  };

  const handleToggleReplay = (turn: VoiceReceiptTurn, idx: number) => {
    void turn;
    playTurnAt(idx, false);
  };

  const handleToggleFullCall = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (playingFullCall) {
      fullCallSeqRef.current = { active: false, idx: -1 };
      setPlayingFullCall(false);
      setActiveTurnIdx(-1);
      stopActiveVoiceReplay();
      return;
    }
    setExpanded(true);
    playTurnAt(0, true);
  };

  const handleCycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPlaybackSpeed((s) => cycleWaveformSpeed(s));
  };

  const handleWaveformScrub = (ratio: number) => {
    if (receipt.turns.length === 0) return;
    const targetIdx = Math.min(
      receipt.turns.length - 1,
      Math.max(0, Math.floor(ratio * receipt.turns.length)),
    );
    setExpanded(true);
    playTurnAt(targetIdx, true);
  };

  const durationText = formatDurationMMSS(receipt.durationMs);
  const botName = agent?.name || 'RokBot';
  const receiptProgress =
    receipt.turns.length > 0 && activeTurnIdx >= 0
      ? Math.min(1, (activeTurnIdx + 1) / receipt.turns.length)
      : 0;

  return (
    <div
      data-voice-call-receipt={receipt.callId}
      data-testid={`voice-call-receipt-${receipt.id}`}
      className={`my-2 max-w-lg rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] overflow-hidden shadow-xs transition-all ${
        isHighlighted
          ? 'ring-2 ring-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/5 rok-anchor-highlight'
          : ''
      }`}
    >
      <button
        type="button"
        data-testid={`voice-call-toggle-${receipt.id}`}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--rok-bg-surface-2)]/60 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-full bg-[var(--rok-success)]/15 text-[var(--rok-success)] flex items-center justify-center shrink-0">
            <Phone className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)] truncate tabular-nums">
              {bi(`语音通话 · ${durationText}`, `Voice call · ${durationText}`, lang)}
            </div>
            <div className="text-[11.5px] text-[var(--rok-text-muted)] flex items-center gap-1.5 tabular-nums">
              <span>{formatExactClock(receipt.startedAtMs, timeZone)}</span>
              {receipt.turns.length > 0 && (
                <>
                  <span>·</span>
                  <span>
                    {bi(`${receipt.turns.length} 条记录`, `${receipt.turns.length} turns`, lang)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
        {receipt.turns.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <span
              role="button"
              tabIndex={0}
              data-testid={`voice-call-play-all-${receipt.id}`}
              onClick={handleToggleFullCall}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  handleToggleFullCall(e as unknown as React.MouseEvent);
                }
              }}
              className={`h-7 px-2.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1 border transition cursor-pointer ${
                playingFullCall
                  ? 'border-[var(--rok-danger)]/50 bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
                  : 'border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] hover:border-[var(--rok-text-muted)]'
              }`}
            >
              {playingFullCall ? (
                <>
                  <Square className="w-2.5 h-2.5 fill-current" />
                  {bi('停止', 'Stop', lang)}
                </>
              ) : (
                <>
                  <Play className="w-2.5 h-2.5 fill-current" />
                  {bi('播放全程', 'Play All', lang)}
                </>
              )}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--rok-text-muted)] shrink-0 transition-transform ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </div>
        )}
      </button>

      {receipt.turns.length > 0 && (
        <div className="px-3.5 pb-2.5 flex items-center justify-between gap-2.5">
          <div className="flex-1 min-w-0">
            <WaveformScrubBars
              progress={receiptProgress}
              label={bi('通话回放波形', 'Voice call replay waveform', lang)}
              playing={playingFullCall}
              onSeekRatio={handleWaveformScrub}
              heightClass="h-4"
            />
          </div>
          <button
            type="button"
            data-testid={`voice-call-speed-${receipt.id}`}
            onClick={handleCycleSpeed}
            aria-label={bi('倍速切换', 'Toggle playback speed', lang)}
            className="h-6 px-2 rounded-full text-[10.5px] font-mono tabular-nums font-semibold shrink-0 cursor-pointer bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)] hover:opacity-80 transition"
          >
            {formatWaveformSpeed(playbackSpeed)}
          </button>
        </div>
      )}

      {receipt.summary && !expanded && (
        <div className="px-3.5 pb-2.5 text-[12.5px] text-[var(--rok-text-secondary)]">
          {renderHighlightedText(receipt.summary, highlightQuery)}
        </div>
      )}

      {expanded && receipt.turns.length > 0 && (
        <div
          data-testid={`voice-call-turns-${receipt.id}`}
          className="border-t border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)] px-3.5 py-1.5 space-y-0.5"
        >
          {receipt.turns.map((turn, idx) => {
            const turnKey = `${receipt.callId}:${turn.id ?? idx}`;
            const cur = turnStates[turnKey] ?? { state: 'idle' as VoiceReplayState };
            const isLoading = cur.state === 'loading';
            const isPlaying = cur.state === 'playing';
            const isError = cur.state === 'error';

            const btnTitle = isLoading
              ? bi('正在加载语音…', 'Loading audio…', lang)
              : isPlaying
                ? bi('停止播放', 'Stop audio', lang)
                : isError
                  ? cur.errorTooltip || bi('播放失败', 'Playback failed', lang)
                  : bi('播放语音', 'Play audio', lang);

            return (
              <div
                key={turnKey}
                data-testid={`voice-call-turn-${receipt.callId}-${idx}`}
                className="py-2 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <span
                    className={`text-[11.5px] font-semibold mr-1.5 ${
                      turn.speaker === 'user'
                        ? 'text-[var(--rok-text-secondary)]'
                        : 'text-[var(--rok-blue-accent)]'
                    }`}
                  >
                    {turn.speaker === 'user' ? bi('你', 'You', lang) : botName}:
                  </span>
                  <span className="text-[13px] leading-[1.45] text-[var(--rok-text-primary)] whitespace-pre-wrap break-words">
                    {renderHighlightedText(turn.text, highlightQuery)}
                  </span>
                </div>

                <div className="relative shrink-0 mt-0.5">
                  <button
                    type="button"
                    data-testid={`voice-replay-btn-${receipt.callId}-${idx}`}
                    data-state={cur.state}
                    disabled={isLoading}
                    onClick={() => handleToggleReplay(turn, idx)}
                    aria-label={btnTitle}
                    title={btnTitle}
                    className={`w-[22px] h-[22px] rounded-full border flex items-center justify-center transition cursor-pointer disabled:cursor-wait ${
                      isPlaying
                        ? 'border-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/15 text-[var(--rok-blue-accent)]'
                        : isError
                          ? 'border-[var(--rok-danger)] bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
                          : 'border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] hover:border-[var(--rok-text-muted)]'
                    }`}
                  >
                    {isLoading ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : isPlaying ? (
                      <Square className="w-2 h-2 fill-current" />
                    ) : (
                      <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
                    )}
                  </button>

                  {isError && cur.errorTooltip && (
                    <div
                      role="tooltip"
                      data-testid={`voice-replay-error-${receipt.callId}-${idx}`}
                      className="absolute right-0 bottom-7 z-30 whitespace-nowrap px-2 py-1 rounded-[8px] bg-[var(--rok-danger)] text-white text-[11px] font-medium shadow-md pointer-events-none"
                    >
                      {cur.errorTooltip}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
