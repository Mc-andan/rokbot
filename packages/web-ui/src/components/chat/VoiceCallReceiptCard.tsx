import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Loader2, Play, Square, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import type { TolerantTranscriptEntry, VoicePreference } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import {
  getActiveVoiceReplayKey,
  stopActiveVoiceReplay,
  toggleVoiceTurnReplay,
  type VoiceReplayState,
} from '@/lib/voice-replay';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';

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
  turnCount?: number;
  summary?: string;
  status?: string;
  ending?: string;
}

interface CachedVoiceCallDetail {
  turns: VoiceReceiptTurn[];
  startedAtMs?: number;
  endedAtMs?: number;
  durationMs?: number;
  summary?: string;
  ending?: string;
}

const voiceCallDetailCache = new Map<string, CachedVoiceCallDetail>();

export function clearVoiceCallCacheForTesting(): void {
  voiceCallDetailCache.clear();
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function pickNumber(...vals: unknown[]): number | undefined {
  for (const v of vals) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return undefined;
}

function pickString(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (typeof v === 'string' && v.length > 0) return v;
  }
  return undefined;
}

export function normalizeVoiceTurns(rawTurns: unknown[]): VoiceReceiptTurn[] {
  const mapped: VoiceReceiptTurn[] = rawTurns
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t): VoiceReceiptTurn => ({
      id: typeof t.id === 'string' ? t.id : undefined,
      speaker: t.speaker === 'user' || t.role === 'user' ? 'user' : 'assistant',
      text: String(t.text ?? t.content ?? ''),
      timestampMs:
        typeof t.timestampMs === 'number'
          ? t.timestampMs
          : typeof t.atMs === 'number'
            ? t.atMs
            : undefined,
      hasCachedAudio: typeof t.hasCachedAudio === 'boolean' ? t.hasCachedAudio : undefined,
    }))
    .filter((t) => t.text.trim().length > 0);

  // Deduplicate consecutive identical turns
  const turns: VoiceReceiptTurn[] = [];
  for (const t of mapped) {
    const prev = turns[turns.length - 1];
    if (prev && prev.speaker === t.speaker && prev.text.trim() === t.text.trim()) {
      continue;
    }
    turns.push(t);
  }
  return turns;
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
  const nested = asRecord(raw.message);
  const src = nested?.type === 'voice-call-receipt' ? nested : raw;
  const callObj = asRecord(src.call) ?? asRecord(raw.call);
  const conversationObj = asRecord(src.conversation) ?? asRecord(raw.conversation);

  const entryIdFallback =
    typeof entry.id === 'string' && entry.id.startsWith('voice-call-')
      ? entry.id.slice('voice-call-'.length)
      : entry.id;

  const callId =
    pickString(callObj?.callId, src.callId, raw.callId, entryIdFallback) || 'voice-call';

  const rawEndedAtMs =
    pickNumber(callObj?.endedAtMs, src.endedAtMs, raw.endedAtMs) ??
    (typeof entry.timestampMs === 'number' && Number.isFinite(entry.timestampMs)
      ? entry.timestampMs
      : undefined);
  const rawStartedAtMs = pickNumber(callObj?.startedAtMs, src.startedAtMs, raw.startedAtMs);
  const rawDurationMs =
    pickNumber(callObj?.durationMs, src.durationMs, raw.durationMs) ??
    (() => {
      const sec = pickNumber(callObj?.durationSec, src.durationSec, raw.durationSec);
      return sec !== undefined ? sec * 1000 : undefined;
    })();

  const endedAtMs = rawEndedAtMs ?? rawStartedAtMs ?? Date.now();
  const durationMs =
    rawDurationMs !== undefined
      ? Math.max(0, rawDurationMs)
      : rawStartedAtMs !== undefined && endedAtMs > rawStartedAtMs
        ? endedAtMs - rawStartedAtMs
        : 0;
  const startedAtMs =
    rawStartedAtMs !== undefined
      ? rawStartedAtMs
      : durationMs > 0
        ? Math.max(0, endedAtMs - durationMs)
        : endedAtMs;

  const rawTurns = Array.isArray(callObj?.turns) && callObj.turns.length > 0
    ? callObj.turns
    : Array.isArray(src.turns) && src.turns.length > 0
      ? src.turns
      : Array.isArray(raw.turns) && raw.turns.length > 0
        ? raw.turns
        : Array.isArray(conversationObj?.turns)
          ? conversationObj.turns
          : [];

  const turns = normalizeVoiceTurns(rawTurns);

  const turnCount = pickNumber(callObj?.turnCount, src.turnCount, raw.turnCount);
  const summary = pickString(callObj?.summary, callObj?.description, src.summary, raw.summary);
  const ending = pickString(callObj?.ending, src.ending, raw.ending);
  const status = pickString(callObj?.status, src.status, raw.status) ?? ending;

  return {
    id: entry.id ?? callId,
    callId,
    startedAtMs,
    endedAtMs,
    durationMs,
    turns,
    turnCount,
    summary,
    status,
    ending,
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
  const agent = useRosterStore((s) => s.agents.find((a) => a.id === agentId));
  const pushToast = useUiStore((s) => s.pushToast);

  const receipt = normalizeVoiceCallReceipt(entry);
  const cacheKey = `${agentId}:${receipt.callId}`;
  const [loadedDetail, setLoadedDetail] = useState<CachedVoiceCallDetail | null>(
    () => voiceCallDetailCache.get(cacheKey) ?? null,
  );
  const [loadingTurns, setLoadingTurns] = useState(false);
  const [fetchedOnce, setFetchedOnce] = useState(() => voiceCallDetailCache.has(cacheKey));
  const mountedRef = useRef(true);
  const [expanded, setExpanded] = useState(false);
  const [animOpen, setAnimOpen] = useState(false);
  const [bodyMounted, setBodyMounted] = useState(false);
  const [showTopFade, setShowTopFade] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const turnsScrollRef = useRef<HTMLDivElement | null>(null);
  const [turnStates, setTurnStates] = useState<Record<string, TurnState>>({});
  const [feedbackRating, setFeedbackRating] = useState<'good' | 'bad' | null>(null);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const fullCallSeqRef = useRef<{ active: boolean; idx: number }>({ active: false, idx: -1 });
  const errorTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const collapseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fullCallSeqRef.current = { active: false, idx: -1 };
      if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
      for (const t of Object.values(errorTimersRef.current)) {
        clearTimeout(t);
      }
    };
  }, []);

  const effectiveTurns =
    loadedDetail && loadedDetail.turns.length > receipt.turns.length
      ? loadedDetail.turns
      : receipt.turns;
  const effectiveDurationMs =
    receipt.durationMs > 0 ? receipt.durationMs : (loadedDetail?.durationMs ?? 0);
  const effectiveSummary = receipt.summary ?? loadedDetail?.summary;

  const needsLazyFetch =
    Boolean(receipt.callId) &&
    (receipt.turnCount === undefined || receipt.turnCount > 0) &&
    (effectiveTurns.length === 0 ||
      (typeof receipt.turnCount === 'number' && effectiveTurns.length < receipt.turnCount));

  const fetchFullCallIfNeeded = async () => {
    if (!needsLazyFetch || loadingTurns || fetchedOnce) return;
    const cached = voiceCallDetailCache.get(cacheKey);
    if (cached) {
      setLoadedDetail(cached);
      setFetchedOnce(true);
      return;
    }
    setLoadingTurns(true);
    try {
      const detail = await api.getVoiceCall(agentId, receipt.callId);
      if (detail && Array.isArray(detail.turns)) {
        const parsed: CachedVoiceCallDetail = {
          turns: normalizeVoiceTurns(detail.turns),
          startedAtMs: typeof detail.startedAtMs === 'number' ? detail.startedAtMs : undefined,
          endedAtMs: typeof detail.endedAtMs === 'number' ? detail.endedAtMs : undefined,
          durationMs: typeof detail.durationMs === 'number' ? detail.durationMs : undefined,
          summary: typeof detail.summary === 'string' ? detail.summary : undefined,
          ending: typeof detail.ending === 'string' ? detail.ending : undefined,
        };
        voiceCallDetailCache.set(cacheKey, parsed);
        if (mountedRef.current) setLoadedDetail(parsed);
      }
    } catch {
      // Leave empty state visible when host does not expose or fails getVoiceCall
    } finally {
      if (mountedRef.current) {
        setLoadingTurns(false);
        setFetchedOnce(true);
      }
    }
  };

  const botVoicePref = (agent as { voice?: VoicePreference } | undefined)?.voice;

  const playTurnAt = (idx: number, sequential: boolean) => {
    const turn = effectiveTurns[idx];
    if (!turn) {
      fullCallSeqRef.current = { active: false, idx: -1 };
      return;
    }
    const turnKey = `${receipt.callId}:${turn.id ?? idx}`;
    if (errorTimersRef.current[turnKey]) {
      clearTimeout(errorTimersRef.current[turnKey]);
      delete errorTimersRef.current[turnKey];
    }

    fullCallSeqRef.current = sequential ? { active: true, idx } : { active: false, idx: -1 };

    let sawPlayingOrLoading = false;
    void toggleVoiceTurnReplay({
      turnKey,
      agentId,
      speaker: turn.speaker,
      text: turn.text,
      voice: botVoicePref,
      callId: receipt.callId,
      onUpdate: (update) => {
        if (update.state === 'loading' || update.state === 'playing') {
          sawPlayingOrLoading = true;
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
            if (idx + 1 < effectiveTurns.length) {
              setTimeout(() => {
                if (fullCallSeqRef.current.active && fullCallSeqRef.current.idx === idx) {
                  playTurnAt(idx + 1, true);
                }
              }, 300);
            } else {
              fullCallSeqRef.current = { active: false, idx: -1 };
            }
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
            if (idx + 1 < effectiveTurns.length && getActiveVoiceReplayKey() === null) {
              playTurnAt(idx + 1, true);
            } else if (idx + 1 >= effectiveTurns.length) {
              fullCallSeqRef.current = { active: false, idx: -1 };
            }
          }
        }
      },
    });
  };

  const handleToggleReplay = (turn: VoiceReceiptTurn, idx: number) => {
    void turn;
    playTurnAt(idx, false);
  };

  const handleExpand = () => {
    if (collapseTimerRef.current) {
      clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
    setBodyMounted(true);
    setExpanded(true);
    void fetchFullCallIfNeeded();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setAnimOpen(true));
    });
  };

  const handleCollapse = () => {
    fullCallSeqRef.current = { active: false, idx: -1 };
    stopActiveVoiceReplay();
    setAnimOpen(false);
    setExpanded(false);
    if (collapseTimerRef.current) clearTimeout(collapseTimerRef.current);
    collapseTimerRef.current = setTimeout(() => {
      setBodyMounted(false);
      collapseTimerRef.current = null;
    }, 360);
  };

  const handleFeedback = async (rating: 'good' | 'bad') => {
    if (submittingFeedback) return;
    setFeedbackRating(rating);
    setSubmittingFeedback(true);
    try {
      await api.submitVoiceFeedback({
        agentId,
        callId: receipt.callId,
        rating,
      });
    } catch {
      pushToast(bi('反馈提交失败', 'Failed to send feedback', lang), 'warning');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const updateFadeEdges = () => {
    const el = turnsScrollRef.current;
    if (!el) return;
    setShowTopFade(el.scrollTop > 4);
    setShowBottomFade(el.scrollHeight - el.scrollTop - el.clientHeight > 6);
  };

  useEffect(() => {
    if (!bodyMounted || !animOpen) {
      setShowTopFade(false);
      setShowBottomFade(false);
      return;
    }
    const raf = requestAnimationFrame(() => updateFadeEdges());
    return () => cancelAnimationFrame(raf);
  }, [bodyMounted, animOpen, effectiveTurns.length]);

  const durationText = formatDurationMMSS(effectiveDurationMs);
  const pillLabel =
    effectiveDurationMs > 0
      ? bi('语音通话', 'Voice call', lang)
      : bi('语音通话未接通', 'Voice call failed', lang);
  const cardOpen = expanded || animOpen || bodyMounted;
  const showBody = expanded || bodyMounted;

  return (
    <div
      data-voice-call-receipt={receipt.callId}
      data-testid={`voice-call-receipt-${receipt.id}`}
      className="my-2 flex flex-col items-center w-full"
    >
      <div
        data-testid={expanded ? `voice-call-inline-card-${receipt.id}` : undefined}
        className={`transition-[max-width,border-radius,background-color,border-color,box-shadow] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] overflow-hidden ${
          cardOpen
            ? 'w-full max-w-[680px] rounded-[18px] bg-[#F5F5F7] dark:bg-[#1E1E20] border border-black/[0.06] dark:border-white/[0.08]'
            : 'w-fit max-w-full rounded-[12px] bg-transparent border border-transparent'
        } ${isHighlighted ? 'ring-2 ring-[var(--rok-blue-accent)] rok-anchor-highlight' : ''}`}
      >
        {/* Persistent morphing header pill <-> expanded card header */}
        <div
          className={`flex items-center justify-center relative transition-[padding,border-color] duration-300 ${
            cardOpen
              ? 'px-4 py-3 border-b border-black/[0.05] dark:border-white/[0.06]'
              : 'px-0 py-0 border-b border-transparent'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[13px]">
            <button
              type="button"
              data-testid={`voice-call-toggle-${receipt.id}`}
              onClick={() => (expanded ? handleCollapse() : handleExpand())}
              aria-expanded={expanded}
              className={`inline-flex items-center gap-1.5 cursor-pointer transition ${
                cardOpen
                  ? 'text-[#787880] dark:text-[#A1A1AA] hover:text-[var(--rok-text-primary)] font-medium'
                  : 'px-2.5 py-1 rounded-[12px] hover:bg-[var(--rok-bg-surface-2)]/75 active:opacity-70 text-[var(--rok-text-secondary)]'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5 text-[var(--rok-text-muted)] shrink-0" />
              <span>{pillLabel}</span>
              {effectiveDurationMs > 0 && (
                <span className="text-[var(--rok-text-muted)] tabular-nums">
                  {' · '}
                  {durationText}
                </span>
              )}
            </button>

            {expanded && effectiveDurationMs > 0 && (
              <div className="inline-flex items-center gap-1 ml-0.5 transition-opacity duration-200">
                <button
                  type="button"
                  data-testid={`voice-feedback-good-${receipt.id}`}
                  onClick={() => void handleFeedback('good')}
                  aria-label={bi('有帮助', 'Good call', lang)}
                  aria-pressed={feedbackRating === 'good'}
                  className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition ${
                    feedbackRating === 'good'
                      ? 'text-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/12'
                      : 'text-[#8E8E93] hover:text-[var(--rok-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid={`voice-feedback-bad-${receipt.id}`}
                  onClick={() => void handleFeedback('bad')}
                  aria-label={bi('需改进', 'Bad call', lang)}
                  aria-pressed={feedbackRating === 'bad'}
                  className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition ${
                    feedbackRating === 'bad'
                      ? 'text-[var(--rok-danger)] bg-[var(--rok-danger)]/12'
                      : 'text-[#8E8E93] hover:text-[var(--rok-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {expanded && (
            <button
              type="button"
              data-testid={`voice-call-close-${receipt.id}`}
              onClick={handleCollapse}
              aria-label={bi('关闭', 'Close', lang)}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#8E8E93] hover:text-[var(--rok-text-primary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Smooth 0fr <-> 1fr grid-rows collapsible turns body */}
        {showBody && (
          <div className="rok-accordion" data-open={animOpen ? 'true' : 'false'}>
            <div className="rok-accordion-inner">
              <div className="relative">
                <div
                  ref={turnsScrollRef}
                  onScroll={updateFadeEdges}
                  data-testid={expanded ? `voice-call-turns-${receipt.id}` : undefined}
                  className="max-h-[300px] overflow-y-auto px-4 pt-3 pb-5 space-y-2.5"
                >
                  {effectiveSummary && effectiveTurns.length === 0 && !loadingTurns && (
                    <div className="py-3 text-center text-[13px] text-[var(--rok-text-secondary)]">
                      {renderHighlightedText(effectiveSummary, highlightQuery)}
                    </div>
                  )}

                  {loadingTurns && effectiveTurns.length === 0 ? (
                    <div
                      data-testid={`voice-call-loading-${receipt.id}`}
                      className="py-6 flex items-center justify-center gap-2 text-[13px] text-[var(--rok-text-muted)]"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{bi('正在加载通话记录…', 'Loading transcript…', lang)}</span>
                    </div>
                  ) : effectiveTurns.length > 0 ? (
                    effectiveTurns.map((turn, idx) => {
                      const turnKey = `${receipt.callId}:${turn.id ?? idx}`;
                      const cur = turnStates[turnKey] ?? { state: 'idle' as VoiceReplayState };
                      const isLoading = cur.state === 'loading';
                      const isPlaying = cur.state === 'playing';
                      const isError = cur.state === 'error';
                      const isUserTurn = turn.speaker === 'user';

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
                          className={`flex ${isUserTurn ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`relative inline-flex gap-2.5 text-[14px] leading-[1.55] break-words whitespace-pre-wrap ${
                              isUserTurn
                                ? 'max-w-[85%] items-center rounded-[20px] px-4 py-2 bg-[#1C1C1E] dark:bg-[#2C2C2E] text-white'
                                : 'max-w-[88%] items-start rounded-[18px] px-4 py-2.5 bg-[#EAEAEF] dark:bg-[#2A2A2E] text-[var(--rok-text-primary)]'
                            }`}
                          >
                            <span className="min-w-0 flex-1">
                              {renderHighlightedText(turn.text, highlightQuery)}
                            </span>
                            <div className="relative shrink-0 mt-0.5">
                              <button
                                type="button"
                                data-testid={`voice-replay-btn-${receipt.callId}-${idx}`}
                                data-state={cur.state}
                                disabled={isLoading}
                                onClick={() => handleToggleReplay(turn, idx)}
                                aria-label={btnTitle}
                                title={btnTitle}
                                className={`w-[22px] h-[22px] rounded-full flex items-center justify-center transition cursor-pointer disabled:cursor-wait ${
                                  isPlaying
                                    ? 'bg-[var(--rok-blue-accent)] text-white'
                                    : isError
                                      ? 'bg-[var(--rok-danger)]/20 text-[var(--rok-danger)]'
                                      : isUserTurn
                                        ? 'bg-white/18 text-white/90 hover:bg-white/28'
                                        : 'bg-black/[0.06] dark:bg-white/[0.12] text-[#6E6E73] dark:text-[#C7C7CC] hover:bg-black/[0.12] dark:hover:bg-white/[0.20]'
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
                        </div>
                      );
                    })
                  ) : !effectiveSummary ? (
                    <div className="py-6 text-center text-[13px] text-[var(--rok-text-muted)]">
                      {bi('暂无通话转写记录', 'No call transcript turns', lang)}
                    </div>
                  ) : null}
                </div>
                {showTopFade && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 right-0 h-5 bg-gradient-to-b from-[#F5F5F7] dark:from-[#1E1E20] to-transparent"
                  />
                )}
                {showBottomFade && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-[#F5F5F7] dark:from-[#1E1E20] to-transparent"
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
