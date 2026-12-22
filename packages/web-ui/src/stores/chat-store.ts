import { create } from 'zustand';
import {
  isEntryDeletable,
  normaliseTranscript,
  normaliseTranscriptEntry,
  type AgentSummary,
  type ApprovalType,
  type TolerantTranscriptEntry,
} from '@rokbot/protocol';
import type { AgentDraft, DraftAttachment } from '@/storage/local-cache';
import { api, normaliseWidgetResponseValue, TransportError } from '@/transport';
import { applyReactionToggle } from '@/lib/reactions';
import { useOutboxStore } from './outbox-store';
import { useRosterStore } from './roster-store';
import { useSessionStore } from './session-store';
import { useUiStore } from './ui-store';

export interface OptimisticMessage {
  clientNonce: string;
  agentId: string;
  prompt: string;
  attachmentNames: string[];
  replyTo?: string;
  timestampMs: number;
  status: 'sending' | 'failed';
  queued?: boolean;
  error?: string;
}

const IGNORED_DISPLAY_KINDS = new Set([
  'request-id',
  'status',
  'memory-extraction',
  'introduction-pending',
  'runner-event',
  'turn-started',
]);

const OFFCHAT_CHANNEL_PREFIXES = ['voice:', 'meeting:', 'meeting-request:'];

export function isEntryRenderable(entry: TolerantTranscriptEntry): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if ((entry as { branched?: boolean }).branched === true) return false;
  if (IGNORED_DISPLAY_KINDS.has(entry.kind)) return false;

  if (entry.kind === 'message') {
    const rec = entry as { role?: string; channel?: string; voiceCallId?: string; fromAgent?: unknown; toAgent?: unknown };
    if (rec.role === 'system') return false;
    if (rec.channel === 'voice' || Boolean(rec.voiceCallId)) return false;
    if (rec.channel && OFFCHAT_CHANNEL_PREFIXES.some((p) => rec.channel!.startsWith(p))) {
      return false;
    }
  }

  if (entry.kind === 'send-message') {
    const rec = entry as { voiceCallId?: string; message?: { channel?: string; type?: string } };
    if (rec.message?.type === 'voice-call-receipt') {
      return true;
    }
    const ch = rec.message?.channel;
    if (ch === 'voice' || Boolean(rec.voiceCallId)) return false;
    if (ch && OFFCHAT_CHANNEL_PREFIXES.some((p) => ch.startsWith(p))) {
      return false;
    }
  }

  if (entry.kind === 'turn-ended') {
    const status = (entry as { status?: string }).status;
    return status === 'error';
  }

  // Known renderable kinds incl. voice-call / voice-call-receipt
  const k = entry.kind as string;
  return (
    k === 'message' ||
    k === 'send-message' ||
    k === 'agent-message' ||
    k === 'user-attachment' ||
    k === 'reasoning' ||
    k === 'tool-call' ||
    k === 'tool-result' ||
    k === 'approval' ||
    k === 'form' ||
    k === 'handoff' ||
    k === 'subagent' ||
    k === 'context-compaction' ||
    k === 'turn-ended' ||
    k === 'voice-call' ||
    k === 'voice-call-receipt' ||
    k === 'render-card'
  );
}

function mergeTranscriptEntries(
  existing: TolerantTranscriptEntry[],
  incoming: TolerantTranscriptEntry[],
  mode: 'prepend' | 'replace' | 'upsert',
): TolerantTranscriptEntry[] {
  const normalised = normaliseTranscript(incoming);
  if (mode === 'replace') {
    return normalised;
  }

  const byId = new Map<string, TolerantTranscriptEntry>();
  const order: string[] = [];
  const incomingVoiceCallIds = new Set<string>();
  for (const e of normalised) {
    const k = e.kind as string;
    if ((k === 'voice-call' || k === 'voice-call-receipt') && !e.id?.startsWith('opt-vcall-')) {
      const cid = (e as { callId?: string }).callId;
      if (cid) incomingVoiceCallIds.add(cid);
    }
  }

  const pushOne = (e: TolerantTranscriptEntry, front = false) => {
    const key = e.id ?? `${e.kind}-${e.seq ?? e.timestampMs ?? Math.random()}`;
    if (
      key.startsWith('opt-vcall-') &&
      incomingVoiceCallIds.has((e as { callId?: string }).callId ?? '')
    ) {
      return;
    }
    if (!byId.has(key)) {
      if (front) order.unshift(key);
      else order.push(key);
    }
    byId.set(key, e);
  };

  if (mode === 'prepend') {
    for (let i = normalised.length - 1; i >= 0; i -= 1) {
      pushOne(normalised[i]!, true);
    }
    for (const e of existing) pushOne(e);
  } else {
    for (const e of existing) pushOne(e);
    for (const e of normalised) pushOne(e);
  }

  const merged = order.map((k) => byId.get(k)!);
  merged.sort((a, b) => {
    if (a.seq !== undefined && b.seq !== undefined && a.seq !== b.seq) {
      return a.seq - b.seq;
    }
    return (a.timestampMs ?? 0) - (b.timestampMs ?? 0);
  });
  return merged;
}

/**
 * Streaming `updated` frames may not repeat reaction fields; keep the locally known
 * ones so persisted reaction pills never flicker away mid-stream.
 */
export function carryReactions(
  prev: TolerantTranscriptEntry,
  next: TolerantTranscriptEntry,
): TolerantTranscriptEntry {
  const p = prev as { reactions?: unknown; myReactions?: unknown };
  const n = next as { reactions?: unknown; myReactions?: unknown };
  if (n.reactions !== undefined || p.reactions === undefined) {
    if (n.myReactions === undefined && p.myReactions !== undefined) {
      return { ...next, myReactions: p.myReactions } as TolerantTranscriptEntry;
    }
    return next;
  }
  return {
    ...next,
    reactions: p.reactions,
    ...(n.myReactions === undefined && p.myReactions !== undefined
      ? { myReactions: p.myReactions }
      : {}),
  } as TolerantTranscriptEntry;
}

export function generateNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// Adaptive streaming delta pacer (50ms..500ms, maxDutyCycle = 0.5, relaxWeight = 0.25)
export interface StreamFlushPacerOptions {
  minIntervalMs?: number;
  maxIntervalMs?: number;
  maxDutyCycle?: number;
  relaxWeight?: number;
  now?: () => number;
}

export class StreamFlushPacer {
  readonly minIntervalMs: number;
  readonly maxIntervalMs: number;
  readonly maxDutyCycle: number;
  readonly relaxWeight: number;
  private readonly now: () => number;
  private intervalMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: StreamFlushPacerOptions = {}) {
    this.minIntervalMs = opts.minIntervalMs ?? 50;
    this.maxIntervalMs = opts.maxIntervalMs ?? 500;
    this.maxDutyCycle = opts.maxDutyCycle ?? 0.5;
    this.relaxWeight = opts.relaxWeight ?? 0.25;
    this.now =
      opts.now ??
      (() =>
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now()
          : Date.now());
    this.intervalMs = this.minIntervalMs;
  }

  get currentIntervalMs(): number {
    return this.intervalMs;
  }

  schedule(flushFn: () => void): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const start = this.now();
      try {
        flushFn();
      } finally {
        const elapsed = Math.max(0, this.now() - start);
        this.recordFlushDuration(elapsed);
      }
    }, Math.round(this.intervalMs));
  }

  recordFlushDuration(flushDurationMs: number): number {
    const duty = Math.max(0.01, this.maxDutyCycle);
    const target = Math.min(
      this.maxIntervalMs,
      Math.max(this.minIntervalMs, flushDurationMs / duty),
    );
    if (target > this.intervalMs) {
      this.intervalMs = target;
    } else {
      this.intervalMs = Math.min(
        this.maxIntervalMs,
        Math.max(
          this.minIntervalMs,
          this.intervalMs + (target - this.intervalMs) * this.relaxWeight,
        ),
      );
    }
    return this.intervalMs;
  }

  reset(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.intervalMs = this.minIntervalMs;
  }
}

type BufferedDelta =
  | { kind: 'transcript'; agentId: string; type: 'appended' | 'updated'; entry: TolerantTranscriptEntry }
  | { kind: 'reasoning'; agentId: string; entryId: string; delta: string };

let deltaBuffer: BufferedDelta[] = [];
const streamFlushPacer = new StreamFlushPacer({
  minIntervalMs: 50,
  maxIntervalMs: 500,
  maxDutyCycle: 0.5,
  relaxWeight: 0.25,
});
let draftTimers: Record<string, ReturnType<typeof setTimeout>> = {};
let remoteDraftTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function flushDeltaBuffer(): void {
  if (deltaBuffer.length === 0) return;
  const batch = deltaBuffer;
  deltaBuffer = [];

  useChatStore.setState((state) => {
    const nextByAgent = { ...state.entriesByAgent };
    const nextOptimistic = { ...state.optimisticByAgent };
    const touched = new Set<string>();

    for (const item of batch) {
      touched.add(item.agentId);
      const current = nextByAgent[item.agentId] ?? [];

      if (item.kind === 'transcript') {
        const norm = normaliseTranscriptEntry(item.entry);
        const nonce = (norm as { clientNonce?: string }).clientNonce;
        if (nonce && nextOptimistic[item.agentId]) {
          nextOptimistic[item.agentId] = nextOptimistic[item.agentId]!.filter(
            (o) => o.clientNonce !== nonce,
          );
        }

        const idx = norm.id ? current.findIndex((e) => e.id === norm.id) : -1;
        if (idx >= 0) {
          const copy = [...current];
          copy[idx] = carryReactions(current[idx]!, norm);
          nextByAgent[item.agentId] = copy;
        } else {
          nextByAgent[item.agentId] = mergeTranscriptEntries(current, [norm], 'upsert');
        }
      } else if (item.kind === 'reasoning') {
        const idx = current.findIndex((e) => e.id === item.entryId);
        if (idx >= 0) {
          const copy = [...current];
          const prev = copy[idx] as { content?: string; text?: string };
          const prevText = prev.content ?? prev.text ?? '';
          copy[idx] = {
            ...copy[idx],
            kind: 'reasoning',
            content: prevText + item.delta,
            isStreaming: true,
          } as TolerantTranscriptEntry;
          nextByAgent[item.agentId] = copy;
        } else {
          nextByAgent[item.agentId] = [
            ...current,
            {
              id: item.entryId,
              kind: 'reasoning',
              timestampMs: Date.now(),
              content: item.delta,
              isStreaming: true,
            } as TolerantTranscriptEntry,
          ];
        }
      }
    }

    const cache = useSessionStore.getState().cache;
    if (cache) {
      for (const agentId of touched) {
        if (nextByAgent[agentId]) {
          cache.writeTranscriptTail(agentId, nextByAgent[agentId]!);
        }
      }
    }

    return {
      entriesByAgent: nextByAgent,
      optimisticByAgent: nextOptimistic,
    };
  });
}

interface ChatState {
  entriesByAgent: Record<string, TolerantTranscriptEntry[]>;
  nextBeforeSeqByAgent: Record<string, number | null>;
  loadingInitialByAgent: Record<string, boolean>;
  loadingOlderByAgent: Record<string, boolean>;
  unreadDividerEntryIdByAgent: Record<string, string | null>;
  optimisticByAgent: Record<string, OptimisticMessage[]>;
  userSentSeqByAgent: Record<string, number>;
  draftByAgent: Record<string, AgentDraft>;

  multiSelectMode: boolean;
  selectedEntryIds: string[];

  openChat: (agentId: string) => Promise<void>;
  refreshTail: (agentId: string) => Promise<void>;
  loadOlder: (agentId: string) => Promise<void>;
  applyTranscriptSnapshot: (agentId: string, entries: TolerantTranscriptEntry[]) => void;
  applyTranscriptRemoved: (agentId: string, entryIds: string[]) => void;
  queueStreamingEntry: (agentId: string, type: 'appended' | 'updated', entry: TolerantTranscriptEntry) => void;
  queueReasoningDelta: (agentId: string, entryId: string, delta: string) => void;

  // Drafts & quote
  getDraft: (agentId: string) => AgentDraft;
  setDraftText: (agentId: string, text: string) => void;
  setQuote: (agentId: string, quote: AgentDraft['quote'] | undefined) => void;
  addDraftAttachment: (agentId: string, att: DraftAttachment) => void;
  updateDraftAttachment: (agentId: string, attId: string, patch: Partial<DraftAttachment>) => void;
  removeDraftAttachment: (agentId: string, attId: string) => void;
  reorderDraftAttachments: (agentId: string, fromIndex: number, toIndex: number) => void;
  flushDraftSave: (agentId: string) => void;

  // Send & control
  sendMessage: (agentId: string) => Promise<void>;
  cancelQueuedSend: (agentId: string, clientNonce: string) => void;
  interruptRun: (agentId: string) => Promise<void>;
  startFresh: (agentId: string) => Promise<void>;
  markAsUnreadFromEntry: (agentId: string, entryId: string) => void;

  // Interactive cards
  resolveApproval: (
    agentId: string,
    entryId: string,
    approvalType: ApprovalType,
    decision: 'allow' | 'allow-once' | 'deny' | 'always',
  ) => Promise<void>;
  respondToWidget: (agentId: string, entryId: string, value: unknown) => Promise<void>;
  dismissWidget: (agentId: string, entryId: string) => Promise<void>;
  submitUserForm: (agentId: string, entryId: string, values: Record<string, unknown>) => Promise<void>;
  dismissUserForm: (agentId: string, entryId: string) => Promise<void>;
  submitSecret: (agentId: string, entryId: string, value: string) => Promise<void>;

  // Multi-select & delete
  enterMultiSelect: (initialId?: string) => void;
  exitMultiSelect: () => void;
  toggleSelectEntry: (id: string) => void;
  selectAllDeletable: (agentId: string) => void;
  deleteSelected: (agentId: string) => Promise<void>;
  deleteSingleEntry: (agentId: string, entryId: string) => Promise<void>;

  // Resend a prompt as a fresh message without touching the composer draft
  retryMessage: (agentId: string, prompt: string) => Promise<void>;

  // Message mutations: edit, regenerate, branch
  editMessage: (agentId: string, entryId: string, content: string, rerun?: boolean) => Promise<void>;
  regenerateMessage: (agentId: string, entryId?: string) => Promise<void>;
  branchConversation: (agentId: string, toEntryId: string, name?: string) => Promise<AgentSummary | null>;

  // Reactions (optimistic, reconciled by SSE transcript `updated` frames)
  toggleReaction: (agentId: string, entryId: string, emoji: string) => Promise<void>;

  // Optimistic local voice call receipt before server receipt arrives
  upsertOptimisticVoiceReceipt: (
    agentId: string,
    receipt: {
      callId: string;
      startedAtMs: number;
      endedAtMs: number;
      durationMs: number;
      turns: Array<{ id?: string; speaker: 'user' | 'assistant'; text: string; timestampMs?: number }>;
      summary?: string;
    },
  ) => void;
}

const EMPTY_DRAFT: AgentDraft = { text: '', attachments: [], updatedAt: 0 };

async function runFormEntryAction(
  get: () => ChatState,
  set: (partial: (s: ChatState) => Partial<ChatState>) => void,
  agentId: string,
  entryId: string,
  patch: Record<string, unknown>,
  request: () => Promise<{ accepted?: boolean } | null | void>,
  notAcceptedMessage: string,
): Promise<void> {
  const prevEntry = (get().entriesByAgent[agentId] ?? []).find(
    (e) => e.id === entryId && e.kind === 'form',
  );
  set((s) => ({
    entriesByAgent: {
      ...s.entriesByAgent,
      [agentId]: (s.entriesByAgent[agentId] ?? []).map((e) =>
        e.id === entryId && e.kind === 'form' ? { ...e, ...patch } : e,
      ),
    },
  }));
  const rollback = () => {
    if (!prevEntry) return;
    set((s) => ({
      entriesByAgent: {
        ...s.entriesByAgent,
        [agentId]: (s.entriesByAgent[agentId] ?? []).map((e) =>
          e.id === entryId && e.kind === 'form' ? prevEntry : e,
        ),
      },
    }));
  };
  try {
    const res = await request();
    if (res && typeof res === 'object' && 'accepted' in res && res.accepted === false) {
      rollback();
      void get().refreshTail(agentId);
      throw new Error(notAcceptedMessage);
    }
  } catch (err) {
    rollback();
    throw err;
  }
}

export const useChatStore = create<ChatState>((set, get) => ({
  entriesByAgent: {},
  nextBeforeSeqByAgent: {},
  loadingInitialByAgent: {},
  loadingOlderByAgent: {},
  unreadDividerEntryIdByAgent: {},
  optimisticByAgent: {},
  userSentSeqByAgent: {},
  draftByAgent: {},
  multiSelectMode: false,
  selectedEntryIds: [],

  openChat: async (agentId) => {
    const cache = useSessionStore.getState().cache;
    const cachedTail = cache?.readTranscriptTail(agentId);
    const cachedDraft = cache?.readDraft(agentId);
    const agent = useRosterStore.getState().agents.find((a) => a.id === agentId);
    const prevViewedAt = agent?.lastViewedAt ?? 0;

    set((s) => ({
      multiSelectMode: false,
      selectedEntryIds: [],
      loadingInitialByAgent: { ...s.loadingInitialByAgent, [agentId]: true },
      entriesByAgent:
        cachedTail && !s.entriesByAgent[agentId]
          ? { ...s.entriesByAgent, [agentId]: normaliseTranscript(cachedTail) }
          : s.entriesByAgent,
      draftByAgent:
        cachedDraft && !s.draftByAgent[agentId]
          ? { ...s.draftByAgent, [agentId]: cachedDraft }
          : s.draftByAgent,
    }));

    try {
      const res = await api.openAgentWindowed({ id: agentId });
      const entries = normaliseTranscript(res.entries);

      // Compute NEW divider placement (UX_SPEC §4.2): only when Bot is genuinely unread
      const agentIsUnread = Boolean(agent?.hasUnread || (agent?.unreadCount ?? 0) > 0);
      let dividerId: string | null = null;
      if (agentIsUnread && prevViewedAt > 0) {
        const firstNewBot = entries.find((e) => {
          const ts = e.timestampMs ?? 0;
          if (ts <= prevViewedAt) return false;
          if (e.kind === 'send-message' || e.kind === 'agent-message') return true;
          if (e.kind === 'message') return (e as { role?: string }).role === 'assistant';
          return false;
        });
        dividerId = firstNewBot?.id ?? null;
      }

      cache?.writeTranscriptTail(agentId, entries);
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: entries },
        nextBeforeSeqByAgent: { ...s.nextBeforeSeqByAgent, [agentId]: res.nextBeforeSeq ?? null },
        loadingInitialByAgent: { ...s.loadingInitialByAgent, [agentId]: false },
        unreadDividerEntryIdByAgent: { ...s.unreadDividerEntryIdByAgent, [agentId]: dividerId },
      }));

      // Hydrate empty local draft from Host cross-device draft store (best-effort)
      const localNow = get().draftByAgent[agentId]?.text?.trim() ?? '';
      if (!cachedDraft?.text?.trim() && !localNow && typeof api.getAgentDraft === 'function') {
        void api
          .getAgentDraft(agentId)
          .then((remote) => {
            const remoteText = typeof remote?.text === 'string' ? remote.text : '';
            const currentLocal = get().draftByAgent[agentId]?.text?.trim() ?? '';
            if (remoteText.trim() && !currentLocal) {
              const hydrated: AgentDraft = {
                text: remoteText,
                attachments: get().draftByAgent[agentId]?.attachments ?? [],
                ...(remote.replyTo
                  ? { quote: { entryId: remote.replyTo, excerpt: '' } }
                  : get().draftByAgent[agentId]?.quote
                    ? { quote: get().draftByAgent[agentId]!.quote }
                    : {}),
                updatedAt: remote.updatedAtMs ?? Date.now(),
              };
              set((s) => ({
                draftByAgent: { ...s.draftByAgent, [agentId]: hydrated },
              }));
              useSessionStore.getState().cache?.writeDraft(agentId, hydrated);
              useRosterStore.getState().refreshDraftPreviews();
            }
          })
          .catch(() => undefined);
      }

      // Navigation signals per API_CONTRACT §2.3
      useRosterStore.getState().setAgentManualUnread?.(agentId, false);
      void api.markAgentRead(agentId).catch(() => undefined);
      void api.markAgentViewed(agentId).catch(() => undefined);
      if (agent) {
        useRosterStore.getState().upsertAgent({
          ...agent,
          hasUnread: false,
          unreadCount: 0,
          lastViewedAt: Math.max(Date.now(), agent.lastViewedAt ?? 0, agent.lastMessageAt ?? 0),
        });
      }
    } catch {
      set((s) => ({
        loadingInitialByAgent: { ...s.loadingInitialByAgent, [agentId]: false },
      }));
    }
  },

  refreshTail: async (agentId) => {
    try {
      const res = await api.getAgentTranscriptWindow({ id: agentId });
      const entries = normaliseTranscript(res.entries);
      useSessionStore.getState().cache?.writeTranscriptTail(agentId, entries);
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: entries },
        nextBeforeSeqByAgent: { ...s.nextBeforeSeqByAgent, [agentId]: res.nextBeforeSeq ?? null },
      }));
    } catch {
      // ignore offline
    }
  },

  loadOlder: async (agentId) => {
    const beforeSeq = get().nextBeforeSeqByAgent[agentId];
    if (beforeSeq == null || get().loadingOlderByAgent[agentId]) return;

    set((s) => ({
      loadingOlderByAgent: { ...s.loadingOlderByAgent, [agentId]: true },
    }));

    try {
      const res = await api.getAgentTranscriptWindow({ id: agentId, beforeSeq });
      set((s) => {
        const existing = s.entriesByAgent[agentId] ?? [];
        const merged = mergeTranscriptEntries(existing, res.entries, 'prepend');
        return {
          entriesByAgent: { ...s.entriesByAgent, [agentId]: merged },
          nextBeforeSeqByAgent: { ...s.nextBeforeSeqByAgent, [agentId]: res.nextBeforeSeq ?? null },
          loadingOlderByAgent: { ...s.loadingOlderByAgent, [agentId]: false },
        };
      });
    } catch {
      set((s) => ({
        loadingOlderByAgent: { ...s.loadingOlderByAgent, [agentId]: false },
      }));
    }
  },

  applyTranscriptSnapshot: (agentId, rawEntries) => {
    const entries = normaliseTranscript(rawEntries);
    useSessionStore.getState().cache?.writeTranscriptTail(agentId, entries);
    set((s) => {
      const nonces = new Set(
        entries
          .map((e) => (e as { clientNonce?: string }).clientNonce)
          .filter((x): x is string => Boolean(x)),
      );
      const prevOpt = s.optimisticByAgent[agentId] ?? [];
      return {
        entriesByAgent: { ...s.entriesByAgent, [agentId]: entries },
        optimisticByAgent: {
          ...s.optimisticByAgent,
          [agentId]: prevOpt.filter((o) => !nonces.has(o.clientNonce)),
        },
      };
    });
  },

  applyTranscriptRemoved: (agentId, entryIds) => {
    const removeSet = new Set(entryIds);
    set((s) => {
      const current = s.entriesByAgent[agentId] ?? [];
      const next = current.filter((e) => !e.id || !removeSet.has(e.id));
      useSessionStore.getState().cache?.writeTranscriptTail(agentId, next);
      return {
        entriesByAgent: { ...s.entriesByAgent, [agentId]: next },
      };
    });
  },

  queueStreamingEntry: (agentId, type, entry) => {
    deltaBuffer.push({ kind: 'transcript', agentId, type, entry });
    streamFlushPacer.schedule(flushDeltaBuffer);
  },

  queueReasoningDelta: (agentId, entryId, delta) => {
    deltaBuffer.push({ kind: 'reasoning', agentId, entryId, delta });
    streamFlushPacer.schedule(flushDeltaBuffer);
  },

  getDraft: (agentId) => get().draftByAgent[agentId] ?? EMPTY_DRAFT,

  setDraftText: (agentId, text) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const next: AgentDraft = { ...prev, text, updatedAt: Date.now() };
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
    if (draftTimers[agentId]) clearTimeout(draftTimers[agentId]);
    draftTimers[agentId] = setTimeout(() => {
      get().flushDraftSave(agentId);
    }, 300);

    if (remoteDraftTimers[agentId]) {
      clearTimeout(remoteDraftTimers[agentId]);
      delete remoteDraftTimers[agentId];
    }
    if (text === '') {
      if (typeof api.clearAgentDraft === 'function') {
        void api.clearAgentDraft(agentId).catch(() => undefined);
      }
    } else if (typeof api.saveAgentDraft === 'function') {
      remoteDraftTimers[agentId] = setTimeout(() => {
        delete remoteDraftTimers[agentId];
        const latest = get().draftByAgent[agentId];
        if (!latest || !latest.text) return;
        void api
          .saveAgentDraft(agentId, latest.text, latest.quote?.entryId ?? null)
          .catch(() => undefined);
      }, 1200);
    }
  },

  setQuote: (agentId, quote) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const next: AgentDraft = { ...prev, quote, updatedAt: Date.now() };
      useSessionStore.getState().cache?.writeDraft(agentId, next);
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
    useRosterStore.getState().refreshDraftPreviews();
  },

  addDraftAttachment: (agentId, att) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const next: AgentDraft = {
        ...prev,
        attachments: [...prev.attachments, att],
        updatedAt: Date.now(),
      };
      useSessionStore.getState().cache?.writeDraft(agentId, next);
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
    useRosterStore.getState().refreshDraftPreviews();
  },

  updateDraftAttachment: (agentId, attId, patch) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const next: AgentDraft = {
        ...prev,
        attachments: prev.attachments.map((a) => (a.id === attId ? { ...a, ...patch } : a)),
        updatedAt: Date.now(),
      };
      useSessionStore.getState().cache?.writeDraft(agentId, next);
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
  },

  removeDraftAttachment: (agentId, attId) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const next: AgentDraft = {
        ...prev,
        attachments: prev.attachments.filter((a) => a.id !== attId),
        updatedAt: Date.now(),
      };
      useSessionStore.getState().cache?.writeDraft(agentId, next);
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
    useRosterStore.getState().refreshDraftPreviews();
  },

  reorderDraftAttachments: (agentId, fromIndex, toIndex) => {
    set((s) => {
      const prev = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.attachments.length ||
        toIndex >= prev.attachments.length ||
        fromIndex === toIndex
      ) {
        return s;
      }
      const nextArr = [...prev.attachments];
      const [moved] = nextArr.splice(fromIndex, 1);
      if (moved) nextArr.splice(toIndex, 0, moved);
      const next: AgentDraft = { ...prev, attachments: nextArr, updatedAt: Date.now() };
      useSessionStore.getState().cache?.writeDraft(agentId, next);
      return { draftByAgent: { ...s.draftByAgent, [agentId]: next } };
    });
    useRosterStore.getState().refreshDraftPreviews();
  },

  flushDraftSave: (agentId) => {
    const draft = get().draftByAgent[agentId];
    if (draft) {
      useSessionStore.getState().cache?.writeDraft(agentId, draft);
      useRosterStore.getState().refreshDraftPreviews();
    }
  },

  sendMessage: async (agentId) => {
    const draft = get().draftByAgent[agentId] ?? EMPTY_DRAFT;
    const trimmed = draft.text.trim();
    const readyAttachments = draft.attachments.filter((a) => a.status === 'ready' && a.committedPath);
    if (!trimmed && readyAttachments.length === 0) return;
    if (draft.attachments.some((a) => a.status === 'uploading')) return;

    const quotePrefix = draft.quote
      ? `> ${draft.quote.excerpt.replace(/\n/g, '\n> ')}\n\n`
      : '';
    const prompt = `${quotePrefix}${draft.text}`;
    const clientNonce = generateNonce();
    const attachmentPaths = readyAttachments.map((a) => a.committedPath!);
    const attachmentNames = readyAttachments.map((a) => a.name);

    const activeAgent = useRosterStore.getState().agents.find((a) => a.id === agentId);
    const isAgentRunning = Boolean(activeAgent?.isRunning || activeAgent?.isComposingMessage);

    const optMsg: OptimisticMessage = {
      clientNonce,
      agentId,
      prompt,
      attachmentNames,
      replyTo: draft.quote?.entryId,
      timestampMs: Date.now(),
      status: 'sending',
      ...(isAgentRunning ? { queued: true } : {}),
    };

    // Clear draft immediately & show optimistic bubble (60% opacity)
    set((s) => ({
      draftByAgent: { ...s.draftByAgent, [agentId]: { text: '', attachments: [], updatedAt: Date.now() } },
      optimisticByAgent: {
        ...s.optimisticByAgent,
        [agentId]: [...(s.optimisticByAgent[agentId] ?? []), optMsg],
      },
      userSentSeqByAgent: {
        ...s.userSentSeqByAgent,
        [agentId]: (s.userSentSeqByAgent[agentId] ?? 0) + 1,
      },
    }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rokbot:user-sent', { detail: { agentId, clientNonce } }));
    }
    if (remoteDraftTimers[agentId]) {
      clearTimeout(remoteDraftTimers[agentId]);
      delete remoteDraftTimers[agentId];
    }
    useSessionStore.getState().cache?.writeDraft(agentId, null);
    useRosterStore.getState().refreshDraftPreviews();

    try {
      await api.sendPrompt({
        agentId,
        clientNonce,
        prompt,
        ...(attachmentPaths.length > 0 ? { attachmentPaths, attachmentNames } : {}),
        ...(draft.quote?.entryId ? { replyTo: draft.quote.entryId } : {}),
      });
      if (typeof api.clearAgentDraft === 'function') {
        void api.clearAgentDraft(agentId).catch(() => undefined);
      }
    } catch (err) {
      // Normative send pipeline: verify promptAcceptanceStatus before moving to outbox
      let accepted = false;
      try {
        const statusRes = await api.promptAcceptanceStatus(clientNonce, agentId);
        if (statusRes?.accepted) accepted = true;
      } catch {
        // still failed or 404
      }
      if (accepted) return;

      const status = err instanceof TransportError ? err.status : 0;
      const permanent = status === 400 || status === 403 || status === 404 || status === 413;
      const errMsg = err instanceof Error ? err.message : 'Failed to send';

      // Remove from optimistic list and enqueue in outbox retry queue
      set((s) => ({
        optimisticByAgent: {
          ...s.optimisticByAgent,
          [agentId]: (s.optimisticByAgent[agentId] ?? []).filter(
            (o) => o.clientNonce !== clientNonce,
          ),
        },
      }));

      useOutboxStore.getState().enqueue({
        agentId,
        clientNonce,
        prompt,
        attachmentPaths,
        attachmentNames,
        replyTo: draft.quote?.entryId,
        lastError: errMsg,
        permanentError: permanent,
      });
    }
  },

  cancelQueuedSend: (agentId, clientNonce) => {
    const curOpt = (get().optimisticByAgent[agentId] ?? []).find(
      (o) => o.clientNonce === clientNonce,
    );
    set((s) => {
      const nextOpt = (s.optimisticByAgent[agentId] ?? []).filter(
        (o) => o.clientNonce !== clientNonce,
      );
      const curDraft = s.draftByAgent[agentId] ?? EMPTY_DRAFT;
      const shouldRestore = Boolean(curOpt?.prompt && !curDraft.text.trim());
      return {
        optimisticByAgent: { ...s.optimisticByAgent, [agentId]: nextOpt },
        ...(shouldRestore && curOpt
          ? {
              draftByAgent: {
                ...s.draftByAgent,
                [agentId]: { ...curDraft, text: curOpt.prompt, updatedAt: Date.now() },
              },
            }
          : {}),
      };
    });
    useOutboxStore.getState().discardItem(`outbox-${clientNonce}`);
  },

  interruptRun: async (agentId) => {
    await api.interruptAgentRun(agentId);
  },

  startFresh: async (agentId) => {
    await api.startFreshConversation(agentId);
    set((s) => ({
      entriesByAgent: { ...s.entriesByAgent, [agentId]: [] },
      nextBeforeSeqByAgent: { ...s.nextBeforeSeqByAgent, [agentId]: null },
    }));
  },

  markAsUnreadFromEntry: (agentId, entryId) => {
    set((s) => ({
      unreadDividerEntryIdByAgent: {
        ...s.unreadDividerEntryIdByAgent,
        [agentId]: entryId,
      },
    }));
    useRosterStore.getState().setAgentManualUnread?.(agentId, true);
    const agent = useRosterStore.getState().agents.find((a) => a.id === agentId);
    if (agent) {
      useRosterStore.getState().upsertAgent({
        ...agent,
        hasUnread: true,
        unreadCount: Math.max(1, agent.unreadCount),
      });
    }
    void api.setAgentUnread(agentId, true).catch(() => undefined);
  },

  resolveApproval: async (agentId, entryId, approvalType, decision) => {
    // Optimistically update status
    const mappedStatus =
      decision === 'deny' ? 'denied' : decision === 'always' ? 'always-allowed' : 'approved';
    set((s) => ({
      entriesByAgent: {
        ...s.entriesByAgent,
        [agentId]: (s.entriesByAgent[agentId] ?? []).map((e) =>
          e.id === entryId && e.kind === 'approval' ? { ...e, status: mappedStatus } : e,
        ),
      },
    }));
    await api.resolveApproval({ agentId, entryId, approvalType, decision });
  },

  respondToWidget: async (agentId, entryId, value) => {
    const resolvedValue = normaliseWidgetResponseValue(value);
    await runFormEntryAction(
      get,
      set,
      agentId,
      entryId,
      { resolved: true, status: 'submitted', value: resolvedValue },
      () => api.respondToWidget(agentId, entryId, resolvedValue),
      'Response was not accepted',
    );
  },

  dismissWidget: async (agentId, entryId) => {
    await runFormEntryAction(
      get,
      set,
      agentId,
      entryId,
      { resolved: true, status: 'dismissed' },
      () => api.dismissWidget(agentId, entryId),
      'Dismiss was not accepted',
    );
  },

  submitUserForm: async (agentId, entryId, values) => {
    await runFormEntryAction(
      get,
      set,
      agentId,
      entryId,
      { resolved: true, status: 'submitted', resolution: values },
      () => api.submitUserForm(agentId, entryId, values),
      'Form submission was not accepted',
    );
  },

  dismissUserForm: async (agentId, entryId) => {
    await runFormEntryAction(
      get,
      set,
      agentId,
      entryId,
      { resolved: true, status: 'dismissed' },
      () => api.dismissUserForm(agentId, entryId),
      'Dismiss was not accepted',
    );
  },

  submitSecret: async (agentId, entryId, value) => {
    set((s) => ({
      entriesByAgent: {
        ...s.entriesByAgent,
        [agentId]: (s.entriesByAgent[agentId] ?? []).map((e) =>
          e.id === entryId && e.kind === 'approval' ? { ...e, status: 'approved' } : e,
        ),
      },
    }));
    await api.submitSecret(agentId, entryId, value);
  },

  enterMultiSelect: (initialId) => {
    set({
      multiSelectMode: true,
      selectedEntryIds: initialId ? [initialId] : [],
    });
  },

  exitMultiSelect: () => set({ multiSelectMode: false, selectedEntryIds: [] }),

  toggleSelectEntry: (id) => {
    set((s) => {
      const exists = s.selectedEntryIds.includes(id);
      if (exists) {
        return { selectedEntryIds: s.selectedEntryIds.filter((x) => x !== id) };
      }
      if (s.selectedEntryIds.length >= 500) {
        useUiStore.getState().pushToast('最多选择 500 条 / Max 500 messages', 'warning');
        return s;
      }
      return { selectedEntryIds: [...s.selectedEntryIds, id] };
    });
  },

  selectAllDeletable: (agentId) => {
    const entries = get().entriesByAgent[agentId] ?? [];
    const deletableIds = entries
      .filter((e) => isEntryRenderable(e) && isEntryDeletable(e))
      .map((e) => e.id!)
      .slice(-500);
    set({ selectedEntryIds: deletableIds });
  },

  deleteSelected: async (agentId) => {
    const ids = get().selectedEntryIds;
    if (ids.length === 0) return;
    const prev = get().entriesByAgent[agentId] ?? [];
    const idSet = new Set(ids);

    // Optimistic removal
    set((s) => ({
      entriesByAgent: {
        ...s.entriesByAgent,
        [agentId]: prev.filter((e) => !e.id || !idSet.has(e.id)),
      },
      multiSelectMode: false,
      selectedEntryIds: [],
    }));

    try {
      const res = await api.deleteMessages(agentId, ids);
      const deletedSet = new Set(res.deletedIds);
      const finalEntries = prev.filter((e) => !e.id || !deletedSet.has(e.id));
      useSessionStore.getState().cache?.writeTranscriptTail(agentId, finalEntries);
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: finalEntries },
      }));
    } catch (err) {
      // Rollback on error (UX_SPEC §4.7)
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: prev },
      }));
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Delete failed', 'danger');
    }
  },

  deleteSingleEntry: async (agentId, entryId) => {
    const prev = get().entriesByAgent[agentId] ?? [];
    set((s) => ({
      entriesByAgent: {
        ...s.entriesByAgent,
        [agentId]: prev.filter((e) => e.id !== entryId),
      },
    }));
    try {
      await api.deleteMessages(agentId, [entryId]);
    } catch (err) {
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: prev },
      }));
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Delete failed', 'danger');
    }
  },

  toggleReaction: async (agentId, entryId, emoji) => {
    const prev = get().entriesByAgent[agentId] ?? [];
    const target = prev.find((e) => e.id === entryId);
    if (!target) return;
    const uid = useSessionStore.getState().activeAccount?.user?.id ?? null;
    const apply = (list: TolerantTranscriptEntry[]) =>
      list.map((e) => (e.id === entryId ? applyReactionToggle(e, emoji, uid) : e));
    set((s) => ({
      entriesByAgent: { ...s.entriesByAgent, [agentId]: apply(s.entriesByAgent[agentId] ?? []) },
    }));
    useSessionStore.getState().cache?.writeTranscriptTail(agentId, get().entriesByAgent[agentId] ?? []);
    try {
      const res = await api.reactToMessage(agentId, entryId, emoji);
      // Reconcile with the authoritative host state when it is returned.
      if (res && res.reactions && typeof res.reactions === 'object') {
        const authoritative = res.reactions;
        set((s) => ({
          entriesByAgent: {
            ...s.entriesByAgent,
            [agentId]: (s.entriesByAgent[agentId] ?? []).map((e) =>
              e.id === entryId
                ? ({ ...e, reactions: authoritative, myReactions: undefined } as TolerantTranscriptEntry)
                : e,
            ),
          },
        }));
      }
    } catch (err) {
      // revert by toggling again (idempotent inverse), leaving other concurrent edits intact
      set((s) => ({
        entriesByAgent: { ...s.entriesByAgent, [agentId]: apply(s.entriesByAgent[agentId] ?? []) },
      }));
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Reaction failed', 'danger');
    }
  },

  retryMessage: async (agentId, prompt) => {
    const text = prompt.trim();
    if (!text) return;
    const clientNonce = generateNonce();
    const optMsg: OptimisticMessage = {
      clientNonce,
      agentId,
      prompt: text,
      attachmentNames: [],
      timestampMs: Date.now(),
      status: 'sending',
    };
    set((s) => ({
      optimisticByAgent: {
        ...s.optimisticByAgent,
        [agentId]: [...(s.optimisticByAgent[agentId] ?? []), optMsg],
      },
      userSentSeqByAgent: {
        ...s.userSentSeqByAgent,
        [agentId]: (s.userSentSeqByAgent[agentId] ?? 0) + 1,
      },
    }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rokbot:user-sent', { detail: { agentId, clientNonce } }));
    }
    try {
      await api.sendPrompt({ agentId, clientNonce, prompt: text });
    } catch (err) {
      set((s) => ({
        optimisticByAgent: {
          ...s.optimisticByAgent,
          [agentId]: (s.optimisticByAgent[agentId] ?? []).filter((o) => o.clientNonce !== clientNonce),
        },
      }));
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Retry failed', 'danger');
    }
  },

  editMessage: async (agentId, entryId, content, rerun = true) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    try {
      const res = await api.editMessage(agentId, entryId, trimmed, rerun);
      const branchedSet = new Set(res.branchedIds ?? []);
      set((s) => {
        const cur = s.entriesByAgent[agentId] ?? [];
        const updated = cur
          .filter((e) => !e.id || !branchedSet.has(e.id))
          .map((e) =>
            e.id === entryId
              ? normaliseTranscriptEntry({
                  ...e,
                  ...res.entry,
                  content: trimmed,
                } as TolerantTranscriptEntry)
              : e,
          );
        useSessionStore.getState().cache?.writeTranscriptTail(agentId, updated);
        return {
          entriesByAgent: { ...s.entriesByAgent, [agentId]: updated },
        };
      });
    } catch (err) {
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Edit failed', 'danger');
      throw err;
    }
  },

  regenerateMessage: async (agentId, entryId) => {
    try {
      const res = await api.regenerateMessage(agentId, entryId);
      const branchedSet = new Set(res.branchedIds ?? []);
      if (branchedSet.size > 0) {
        set((s) => {
          const cur = s.entriesByAgent[agentId] ?? [];
          const next = cur.filter((e) => !e.id || !branchedSet.has(e.id));
          useSessionStore.getState().cache?.writeTranscriptTail(agentId, next);
          return {
            entriesByAgent: { ...s.entriesByAgent, [agentId]: next },
          };
        });
      }
    } catch (err) {
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Regenerate failed', 'danger');
      throw err;
    }
  },

  branchConversation: async (agentId, toEntryId, name) => {
    try {
      const res = await api.branchConversation(agentId, toEntryId, name);
      if (res?.agent) {
        useRosterStore.getState().upsertAgent(res.agent);
        if (Array.isArray(res.transcript)) {
          const norm = normaliseTranscript(res.transcript as TolerantTranscriptEntry[]);
          set((s) => ({
            entriesByAgent: { ...s.entriesByAgent, [res.agent.id]: norm },
          }));
        }
        useRosterStore.getState().selectAgent(res.agent.id);
        useUiStore
          .getState()
          .pushToast(`已创建分支：${res.agent.name} / Branched: ${res.agent.name}`, 'success');
        return res.agent;
      }
      return null;
    } catch (err) {
      useUiStore
        .getState()
        .pushToast(err instanceof Error ? err.message : 'Branch failed', 'danger');
      return null;
    }
  },

  upsertOptimisticVoiceReceipt: (agentId, receipt) => {
    set((s) => {
      const cur = s.entriesByAgent[agentId] ?? [];
      const hasServerReceipt = cur.some((e) => {
        const k = e.kind as string;
        if (k !== 'voice-call' && k !== 'voice-call-receipt') return false;
        const cid = (e as { callId?: string }).callId;
        return cid === receipt.callId && !e.id?.startsWith('opt-vcall-');
      });
      if (hasServerReceipt) return s;

      const entry = normaliseTranscriptEntry({
        id: `opt-vcall-${receipt.callId}`,
        kind: 'voice-call',
        callId: receipt.callId,
        startedAtMs: receipt.startedAtMs,
        endedAtMs: receipt.endedAtMs,
        durationMs: receipt.durationMs,
        turns: receipt.turns,
        summary: receipt.summary,
        status: 'completed',
        timestampMs: receipt.endedAtMs,
      } as unknown as TolerantTranscriptEntry);

      const next = mergeTranscriptEntries(cur, [entry], 'upsert');
      useSessionStore.getState().cache?.writeTranscriptTail(agentId, next);
      return {
        entriesByAgent: { ...s.entriesByAgent, [agentId]: next },
      };
    });
  },
}));
