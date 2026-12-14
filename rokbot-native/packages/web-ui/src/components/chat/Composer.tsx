import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Command,
  Disc,
  FilePlus,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  X,
  Zap,
} from 'lucide-react';
import type { AgentSummary, SuggestionsResponse } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { generateNonce, useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import type { AgentDraft } from '@/storage/local-cache';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { PluginSlotRenderer, usePluginRuntime } from '@/components/plugins/PluginSlotRenderer';

const CHUNK_SIZE = 512 * 1024; // 512 KiB per API_CONTRACT §2.3
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v|mpeg|mpg|ogv)$/i;

export const COMPLETION_MIN_CHARS = 2;
export const COMPLETION_LRU_MAX = 60;
const POST_TURN_SETTLE_MS = 1200;
const MIN_PREFETCH_INTERVAL_MS = 4000;
const RECENT_SENT_TTL_MS = 10 * 60 * 1000;

/** Bounded 60-entry LRU cache for inline ghost completions. */
export class CompletionLruCache {
  private map = new Map<string, string>();
  constructor(private readonly maxEntries = COMPLETION_LRU_MAX) {}

  get(key: string): string | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: string): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

export const inlineCompletionCache = new CompletionLruCache(COMPLETION_LRU_MAX);

export interface SuggestionChipItem {
  kind: 'phrase' | 'ai' | 'frequent';
  text: string;
}

function suggestionsDismissKey(hostId: string | null, agentId: string): string {
  return `rb:${hostId ?? 'default'}:suggestionsDismissedAt:${agentId}`;
}

export function readSuggestionsDismissedAt(hostId: string | null, agentId: string): number {
  try {
    const raw = localStorage.getItem(suggestionsDismissKey(hostId, agentId));
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeSuggestionsDismissedAt(
  hostId: string | null,
  agentId: string,
  timestampMs: number,
): void {
  try {
    if (timestampMs > 0) {
      localStorage.setItem(suggestionsDismissKey(hostId, agentId), String(timestampMs));
    } else {
      localStorage.removeItem(suggestionsDismissKey(hostId, agentId));
    }
  } catch {
    // ignore
  }
}

function buildSuggestionChips(
  res: SuggestionsResponse,
  recentSentTexts: Set<string>,
): SuggestionChipItem[] {
  if (!res.enabled) return [];
  const chips: SuggestionChipItem[] = [];
  const seen = new Set<string>();
  const pushChip = (kind: SuggestionChipItem['kind'], raw: string) => {
    const text = raw.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const norm = text.toLowerCase();
    if (seen.has(norm)) return;
    if (kind !== 'phrase' && recentSentTexts.has(norm)) return;
    seen.add(norm);
    chips.push({ kind, text });
  };

  for (const p of res.quickPhrases ?? []) pushChip('phrase', p.text);
  for (const s of (res.aiSuggestions ?? []).slice(0, 3)) pushChip('ai', s);
  for (const f of res.frequentSuggestions ?? []) pushChip('frequent', f);

  if (chips.length === 0 && Array.isArray(res.items) && res.items.length > 0) {
    for (const item of res.items) {
      pushChip(item.type === 'phrase' ? 'phrase' : item.type === 'frequent' ? 'frequent' : 'ai', item.text);
    }
  }
  if (chips.length === 0 && Array.isArray(res.suggestions)) {
    for (const s of res.suggestions) pushChip('ai', s);
  }
  return chips.slice(0, 8);
}

// Track recently sent phrases per agent to avoid suggesting what the user just sent
const recentSentByAgent = new Map<string, Array<{ text: string; at: number }>>();

function recordRecentSent(agentId: string, text: string): void {
  const norm = text.trim().toLowerCase();
  if (!norm) return;
  const now = Date.now();
  const prev = (recentSentByAgent.get(agentId) ?? []).filter(
    (item) => now - item.at < RECENT_SENT_TTL_MS,
  );
  prev.push({ text: norm, at: now });
  recentSentByAgent.set(agentId, prev.slice(-20));
}

function getRecentSentSet(agentId: string): Set<string> {
  const now = Date.now();
  const active = (recentSentByAgent.get(agentId) ?? []).filter(
    (item) => now - item.at < RECENT_SENT_TTL_MS,
  );
  recentSentByAgent.set(agentId, active);
  return new Set(active.map((i) => i.text));
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsArrayBuffer(blob);
  });
}

interface ComposerProps {
  agent: AgentSummary;
}

const EMPTY_DRAFT: AgentDraft = { text: '', attachments: [], updatedAt: 0 };
const EMPTY_ENTRIES: never[] = [];

export const Composer: React.FC<ComposerProps> = ({ agent }) => {
  const lang = useSessionStore((s) => s.lang);
  const hostId = useSessionStore((s) => s.hostId);
  const agents = useRosterStore((s) => s.agents);
  const draft = useChatStore((s) => s.draftByAgent[agent.id] ?? EMPTY_DRAFT);
  const setDraftText = useChatStore((s) => s.setDraftText);
  const setQuote = useChatStore((s) => s.setQuote);
  const addDraftAttachment = useChatStore((s) => s.addDraftAttachment);
  const updateDraftAttachment = useChatStore((s) => s.updateDraftAttachment);
  const removeDraftAttachment = useChatStore((s) => s.removeDraftAttachment);
  const flushDraftSave = useChatStore((s) => s.flushDraftSave);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const interruptRun = useChatStore((s) => s.interruptRun);
  const entries = useChatStore((s) => s.entriesByAgent[agent.id] ?? EMPTY_ENTRIES);

  const setPendingJumpEntryId = useUiStore((s) => s.setPendingJumpEntryId);
  const voiceCallAgentId = useUiStore((s) => s.voiceCallAgentId);
  const setVoiceCallAgentId = useUiStore((s) => s.setVoiceCallAgentId);
  const setVoiceCallMeta = useUiStore((s) => s.setVoiceCallMeta);
  const pushToast = useUiStore((s) => s.pushToast);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const ghostOverlayRef = useRef<HTMLDivElement>(null);
  const lastTextareaHeightRef = useRef<number | null>(null);
  const attachContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const completionAbortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const dictationCancelledRef = useRef(false);
  const lastDictationBlobRef = useRef<Blob | null>(null);
  const attachmentFilesRef = useRef<Map<string, File>>(new Map());
  const lastPrefetchAtRef = useRef<number>(0);
  const wasRunningRef = useRef<boolean>(false);

  const [attachOpen, setAttachOpen] = useState(false);

  // Dismiss `+` attach popover on outside click or Escape
  useEffect(() => {
    if (!attachOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (attachContainerRef.current && !attachContainerRef.current.contains(e.target as Node)) {
        setAttachOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAttachOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [attachOpen]);
  const [dictating, setDictating] = useState(false);
  const [dictationElapsedSec, setDictationElapsedSec] = useState(0);
  const [dictationTranscribing, setDictationTranscribing] = useState(false);
  const [dictationError, setDictationError] = useState<string | null>(null);
  const [dictationLevels, setDictationLevels] = useState<number[]>(() =>
    Array.from({ length: 16 }, () => 0.25),
  );
  const [composerFocused, setComposerFocused] = useState(false);
  const [ghostCompletion, setGhostCompletion] = useState('');
  const ghostBaseTextRef = useRef('');
  const draftTextRef = useRef(draft.text);
  draftTextRef.current = draft.text;
  const [dismissedGhostForText, setDismissedGhostForText] = useState<string | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [caretAtEnd, setCaretAtEnd] = useState(true);
  const [suggestions, setSuggestions] = useState<SuggestionChipItem[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsShimmerVisible, setSuggestionsShimmerVisible] = useState(false);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [dragOverComposer, setDragOverComposer] = useState(false);
  const { runtime: pluginRuntime } = usePluginRuntime(agent.id);
  const [legacyPluginCommands, setLegacyPluginCommands] = useState<
    Array<{ cmd: string; desc: string; pluginId?: string; actionId?: string; insertText?: string }>
  >([]);

  const isRunning = agent.isRunning || agent.isComposingMessage;
  const hasUploading = draft.attachments.some((a) => a.status === 'uploading');
  const canSend =
    !hasUploading &&
    (draft.text.trim().length > 0 || draft.attachments.some((a) => a.status === 'ready'));

  const handleSend = useCallback(() => {
    if (!canSend) return;
    recordRecentSent(agent.id, draft.text);
    setGhostCompletion('');
    setDismissedGhostForText(null);
    void sendMessage(agent.id);
  }, [canSend, agent.id, draft.text, sendMessage]);

  const acceptGhostCompletion = useCallback(() => {
    if (!ghostCompletion) return;
    const merged = draft.text + ghostCompletion;
    setDraftText(agent.id, merged);
    setGhostCompletion('');
    setDismissedGhostForText(null);
    setCaretAtEnd(true);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(merged.length, merged.length);
      }
    });
  }, [ghostCompletion, draft.text, agent.id, setDraftText]);

  const syncCaretAtEnd = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    setCaretAtEnd(atEnd);
    if (!atEnd) setGhostCompletion('');
  }, []);

  const syncGhostScrollTop = useCallback(() => {
    const el = textareaRef.current;
    const overlay = ghostOverlayRef.current;
    if (el && overlay) {
      overlay.scrollTop = el.scrollTop;
    }
  }, []);

  // Auto-grow textarea up to 6 lines without layout jitter or unchanged height writes
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const prevHeight = lastTextareaHeightRef.current;
    const prevInline = el.style.height;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 144);
    if (prevHeight === nextHeight && prevInline === `${nextHeight}px`) {
      el.style.height = prevInline;
    } else {
      el.style.height = `${nextHeight}px`;
      lastTextareaHeightRef.current = nextHeight;
    }
    syncGhostScrollTop();
  }, [draft.text, syncGhostScrollTop]);

  // 140ms shimmer grace period so fast suggestion responses never flash skeletons
  useEffect(() => {
    if (!suggestionsLoading) {
      setSuggestionsShimmerVisible(false);
      return;
    }
    const timer = setTimeout(() => {
      setSuggestionsShimmerVisible(true);
    }, 140);
    return () => clearTimeout(timer);
  }, [suggestionsLoading]);

  // Flush draft on unmount / switch
  useEffect(() => {
    return () => {
      flushDraftSave(agent.id);
    };
  }, [agent.id, flushDraftSave]);

  // Load suggestions on chat open / new entry, honoring persisted dismiss timestamp per (hostId, agentId)
  const lastEntry = entries[entries.length - 1];
  const lastEntryId = lastEntry?.id;
  const lastEntryTs = lastEntry?.timestampMs ?? 0;

  const fetchSuggestions = useCallback(
    (prefetch: boolean, cancelledRef: { current: boolean }) => {
      if (!prefetch) setSuggestionsLoading(true);
      void api
        .getSuggestions({
          agentId: agent.id,
          ...(lastEntryId ? { lastEntryId } : {}),
          locale: lang,
          ...(prefetch ? { prefetch: true } : {}),
        })
        .then((res) => {
          if (cancelledRef.current) return;
          const chips = buildSuggestionChips(res, getRecentSentSet(agent.id));
          setSuggestions(chips);
        })
        .catch(() => {
          if (!cancelledRef.current && !prefetch) setSuggestions([]);
        })
        .finally(() => {
          if (!cancelledRef.current && !prefetch) setSuggestionsLoading(false);
        });
    },
    [agent.id, lastEntryId, lang],
  );

  useEffect(() => {
    const dismissedAt = readSuggestionsDismissedAt(hostId, agent.id);
    // Stay dismissed unless a newer message arrived after dismissal
    const stillDismissed = dismissedAt > 0 && (lastEntryTs === 0 || lastEntryTs <= dismissedAt);
    setSuggestionsDismissed(stillDismissed);

    const cancelledRef = { current: false };
    fetchSuggestions(stillDismissed, cancelledRef);
    return () => {
      cancelledRef.current = true;
    };
  }, [agent.id, hostId, lastEntryId, lastEntryTs, fetchSuggestions]);

  // Prefetch suggestions 1200ms after a Bot turn finishes (min 4s between prefetches)
  useEffect(() => {
    const wasRunning = wasRunningRef.current;
    wasRunningRef.current = isRunning;
    if (!wasRunning || isRunning) return;

    const cancelledRef = { current: false };
    const timer = setTimeout(() => {
      const now = Date.now();
      if (now - lastPrefetchAtRef.current < MIN_PREFETCH_INTERVAL_MS) return;
      lastPrefetchAtRef.current = now;
      fetchSuggestions(true, cancelledRef);
    }, POST_TURN_SETTLE_MS);

    return () => {
      cancelledRef.current = true;
      clearTimeout(timer);
    };
  }, [isRunning, fetchSuggestions]);

  // Load plugin commands for `/` menu
  useEffect(() => {
    void api
      .listPlugins()
      .then((res) => {
        const cmds: Array<{ cmd: string; desc: string }> = [
          { cmd: '/fresh', desc: bi('开始新对话', 'Start fresh conversation', lang) },
          { cmd: '/compact', desc: bi('压缩上下文', 'Compact context', lang) },
        ];
        for (const m of res.machines ?? []) {
          for (const p of m.plugins ?? []) {
            if (p.enabled) {
              cmds.push({ cmd: `/${p.id}`, desc: p.name || p.description });
            }
          }
        }
        setLegacyPluginCommands(cmds);
      })
      .catch(() => {
        setLegacyPluginCommands([
          { cmd: '/fresh', desc: bi('开始新对话', 'Start fresh conversation', lang) },
          { cmd: '/compact', desc: bi('压缩上下文', 'Compact context', lang) },
        ]);
      });
  }, [lang]);

  const pluginCommands = useMemo(() => {
    const map = new Map<
      string,
      { cmd: string; desc: string; pluginId?: string; actionId?: string; insertText?: string }
    >();
    for (const c of legacyPluginCommands) {
      map.set(c.cmd.toLowerCase(), c);
    }
    for (const sc of pluginRuntime?.slashCommands ?? []) {
      const cmd = sc.command.startsWith('/') ? sc.command : `/${sc.command}`;
      const desc =
        (lang === 'zh' ? sc.description?.zh || sc.title?.zh : sc.description?.en || sc.title?.en) ||
        cmd;
      map.set(cmd.toLowerCase(), {
        cmd,
        desc,
        pluginId: sc.pluginId,
        actionId: sc.actionId,
        insertText: sc.insertText,
      });
    }
    return Array.from(map.values());
  }, [lang, legacyPluginCommands, pluginRuntime]);

  // Inline ghost completion: >= 2 chars, caret-at-end & !isComposing guards, 60-entry LRU cache
  useEffect(() => {
    completionAbortRef.current?.abort();
    const text = draft.text;
    if (
      isComposing ||
      !caretAtEnd ||
      text.trim().length < COMPLETION_MIN_CHARS ||
      text.endsWith('\n') ||
      dismissedGhostForText === text
    ) {
      setGhostCompletion('');
      return;
    }

    const cacheKey = `${agent.id}\0${lang}\0${text}`;
    const cached = inlineCompletionCache.get(cacheKey);
    if (cached !== undefined) {
      ghostBaseTextRef.current = text;
      setGhostCompletion(cached);
      return;
    }

    const timer = setTimeout(() => {
      const ctrl = new AbortController();
      completionAbortRef.current = ctrl;
      void api
        .getInlineCompletion({ agentId: agent.id, text, locale: lang }, ctrl.signal)
        .then((res) => {
          if (ctrl.signal.aborted || draftTextRef.current !== text) return;
          if (res.enabled && res.completion) {
            inlineCompletionCache.set(cacheKey, res.completion);
            ghostBaseTextRef.current = text;
            setGhostCompletion(res.completion);
          } else {
            inlineCompletionCache.set(cacheKey, '');
            setGhostCompletion('');
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setGhostCompletion('');
        });
    }, 260);

    return () => {
      clearTimeout(timer);
      completionAbortRef.current?.abort();
    };
  }, [agent.id, draft.text, lang, isComposing, caretAtEnd, dismissedGhostForText]);

  // `@` mention and `/` plugin menus
  const mentionQuery = useMemo(() => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(draft.text);
    return m ? m[1]!.toLowerCase() : null;
  }, [draft.text]);

  const slashQuery = useMemo(() => {
    if (!draft.text.startsWith('/') || draft.text.includes(' ')) return null;
    return draft.text.toLowerCase();
  }, [draft.text]);

  const groupMembers = useMemo(() => {
    if (!agent.isGroup || !agent.memberIds?.length) return [];
    const byId = new Map(agents.map((a) => [a.id, a]));
    return agent.memberIds
      .map((id) => byId.get(id))
      .filter((a): a is AgentSummary => Boolean(a));
  }, [agent.isGroup, agent.memberIds, agents]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const matches = (a: AgentSummary) => a.name.toLowerCase().includes(mentionQuery);
    if (agent.isGroup && groupMembers.length > 0) {
      const memberSet = new Set(groupMembers.map((m) => m.id));
      const matchedMembers = groupMembers.filter(matches);
      const otherBots = mentionQuery
        ? agents.filter((a) => !a.isGroup && !memberSet.has(a.id) && matches(a))
        : [];
      return [...matchedMembers, ...otherBots].slice(0, 6);
    }
    return agents.filter((a) => !a.isGroup && matches(a)).slice(0, 6);
  }, [mentionQuery, agent.isGroup, groupMembers, agents]);

  const insertQuickMention = (memberName: string) => {
    const cur = draft.text;
    const prefix = cur.length > 0 && !/\s$/.test(cur) ? `${cur} ` : cur;
    setDraftText(agent.id, `${prefix}@${memberName} `);
    textareaRef.current?.focus();
  };

  const slashCandidates = useMemo(() => {
    if (slashQuery === null) return [];
    return pluginCommands.filter((c) => c.cmd.toLowerCase().startsWith(slashQuery)).slice(0, 6);
  }, [slashQuery, pluginCommands]);

  const uploadSingleAttachment = useCallback(
    async (attId: string, file: File) => {
      const uploadId = generateNonce();
      updateDraftAttachment(agent.id, attId, {
        status: 'uploading',
        uploadProgress: 0,
        error: undefined,
      });

      try {
        let committedPath: string | undefined;
        let offset = 0;
        const totalSize = file.size;

        if (totalSize === 0) {
          const res = await api.uploadAttachment({
            agentId: agent.id,
            filename: file.name,
            bytesBase64: '',
          });
          committedPath = res.path;
        } else {
          while (offset < totalSize) {
            const slice = file.slice(offset, Math.min(totalSize, offset + CHUNK_SIZE));
            const buf = await readBlobAsArrayBuffer(slice);
            const res = await api.uploadAttachmentChunk({
              agentId: agent.id,
              uploadId,
              filename: file.name,
              offset,
              totalSize,
              bytesBase64: arrayBufferToBase64(buf),
            });
            offset += slice.size;
            updateDraftAttachment(agent.id, attId, {
              uploadProgress: Math.round((offset / totalSize) * 100),
            });
            if (res.committedPath) committedPath = res.committedPath;
          }
        }

        attachmentFilesRef.current.delete(attId);
        updateDraftAttachment(agent.id, attId, {
          status: 'ready',
          uploadProgress: 100,
          committedPath,
          error: undefined,
        });
      } catch (err) {
        updateDraftAttachment(agent.id, attId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Upload failed',
        });
        pushToast(bi(`上传失败: ${file.name}`, `Upload failed: ${file.name}`, lang), 'danger');
      }
    },
    [agent.id, lang, pushToast, updateDraftAttachment],
  );

  const handleUploadFilesRef = useRef<(files: FileList | File[] | null) => Promise<void>>(
    async () => undefined,
  );
  const handleUploadFiles = async (files: FileList | File[] | null) => {
    const fileArr = files ? Array.from(files) : [];
    if (fileArr.length === 0) return;
    setAttachOpen(false);
    for (const file of fileArr) {
      const limit = VIDEO_EXT.test(file.name) ? MAX_VIDEO_BYTES : MAX_FILE_BYTES;
      if (file.size > limit) {
        pushToast(
          bi(`${file.name} 超出大小限制`, `${file.name} exceeds size limit`, lang),
          'danger',
        );
        continue;
      }

      const attId = generateNonce();
      let previewDataUrl: string | undefined;
      if (file.type.startsWith('image/') && typeof URL.createObjectURL === 'function') {
        previewDataUrl = URL.createObjectURL(file);
      }

      attachmentFilesRef.current.set(attId, file);
      addDraftAttachment(agent.id, {
        id: attId,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        previewDataUrl,
        uploadProgress: 0,
        status: 'uploading',
      });

      await uploadSingleAttachment(attId, file);
    }
  };
  handleUploadFilesRef.current = handleUploadFiles;

  useEffect(() => {
    const onDroppedFiles = (ev: Event) => {
      const detail = (ev as CustomEvent<{ agentId?: string; files?: FileList | null }>).detail;
      if (detail?.agentId === agent.id && detail.files && detail.files.length > 0) {
        void handleUploadFilesRef.current(detail.files);
      }
    };
    window.addEventListener('rokbot:composer-drop-files', onDroppedFiles);
    return () => window.removeEventListener('rokbot:composer-drop-files', onDroppedFiles);
  }, [agent.id]);

  // Dictation timer & live waveform visualizer
  useEffect(() => {
    if (!dictating) return;
    setDictationElapsedSec(0);
    const secTimer = setInterval(() => {
      setDictationElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(secTimer);
  }, [dictating]);

  const transcribeDictationBlob = async (blob: Blob) => {
    setDictationTranscribing(true);
    setDictationError(null);
    try {
      const b64 = arrayBufferToBase64(await readBlobAsArrayBuffer(blob));
      const res = await api.transcribeAudio(b64, blob.type || 'audio/webm');
      if (res.text) {
        setDraftText(agent.id, draftTextRef.current ? `${draftTextRef.current} ${res.text}` : res.text);
      }
      lastDictationBlobRef.current = null;
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : bi('语音识别失败', 'Transcription failed', lang);
      setDictationError(msg);
      pushToast(bi('语音识别失败', 'Transcription failed', lang), 'danger');
    } finally {
      setDictationTranscribing(false);
    }
  };

  const cancelDictation = () => {
    dictationCancelledRef.current = true;
    setDictating(false);
    setDictationError(null);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const toggleDictation = async () => {
    if (dictating && recorderRef.current) {
      dictationCancelledRef.current = false;
      recorderRef.current.stop();
      setDictating(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const msg = bi('浏览器不支持录音', 'Microphone recording unavailable', lang);
      setDictationError(msg);
      pushToast(msg, 'warning');
      return;
    }
    setDictationError(null);
    dictationCancelledRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      let audioCtx: AudioContext | null = null;
      let rafId = 0;
      if (typeof AudioContext !== 'undefined') {
        try {
          audioCtx = new AudioContext();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const bins = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(bins);
            const bars = Array.from({ length: 16 }, (_, i) => {
              const v = bins[i % bins.length] ?? 0;
              return Math.max(0.18, Math.min(1, v / 180));
            });
            setDictationLevels(bars);
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        } catch {
          // fallback levels
        }
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        if (rafId) cancelAnimationFrame(rafId);
        void audioCtx?.close().catch(() => undefined);
        stream.getTracks().forEach((t) => t.stop());
        if (dictationCancelledRef.current) {
          dictationCancelledRef.current = false;
          return;
        }
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        lastDictationBlobRef.current = blob;
        await transcribeDictationBlob(blob);
      };
      recorderRef.current = recorder;
      recorder.start();
      setDictating(true);
    } catch {
      const msg = bi('无法访问麦克风', 'Microphone permission denied', lang);
      setDictationError(msg);
      pushToast(msg, 'danger');
    }
  };

  const localMatchedSuggestions = useMemo(() => {
    const q = draft.text.trim().toLowerCase();
    if (!q) return suggestions;
    if (mentionQuery !== null || slashQuery !== null) return [];
    return suggestions.filter((c) => {
      const lower = c.text.toLowerCase();
      return lower.includes(q) && lower !== q;
    });
  }, [draft.text, mentionQuery, slashQuery, suggestions]);

  const showSuggestionsBar =
    composerFocused &&
    !suggestionsDismissed &&
    mentionCandidates.length === 0 &&
    slashCandidates.length === 0 &&
    ((draft.text.trim().length === 0 && suggestionsShimmerVisible && suggestions.length === 0) ||
      localMatchedSuggestions.length > 0);

  const lastNewline = draft.text.lastIndexOf('\n');
  const beforeLastLine = lastNewline >= 0 ? draft.text.slice(0, lastNewline + 1) : '';
  const activeLine = lastNewline >= 0 ? draft.text.slice(lastNewline + 1) : draft.text;
  const dictationClock = `${Math.floor(dictationElapsedSec / 60)}:${String(dictationElapsedSec % 60).padStart(2, '0')}`;

  return (
    <div
      data-testid="composer-container"
      onFocusCapture={() => setComposerFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setComposerFocused(false);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setDragOverComposer(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDragOverComposer(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setDragOverComposer(false);
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
      className={`px-3 sm:px-5 pb-3 pt-1.5 relative transition-colors ${
        dragOverComposer ? 'bg-[var(--rok-blue-accent)]/8 rounded-t-[20px]' : ''
      }`}
    >
      {/* Zero-jitter floating overlays anchored above composer (position: absolute; bottom: 100%) */}
      {(showSuggestionsBar || mentionCandidates.length > 0 || slashCandidates.length > 0) && (
        <div
          style={{ position: 'absolute', bottom: '100%' }}
          className="left-3 right-3 sm:left-5 sm:right-5 pb-2 z-30 flex flex-col gap-2 pointer-events-none"
        >
          {/* Suggestions bar (ref-desktop-1.11/04b: pale-blue bolt Quick Phrases vs neutral sparkle AI chips) */}
          {showSuggestionsBar && (
            <div
              data-testid="suggestions-bar"
              className="rok-composer-overlay pointer-events-auto flex items-center gap-2 min-h-[32px]"
            >
              <div className="flex-1 flex items-center gap-2 overflow-x-auto rok-no-scrollbar py-0.5">
                {suggestionsShimmerVisible && suggestions.length === 0 ? (
                  [1, 2, 3].map((k) => (
                    <div key={k} className="h-[26px] w-24 rounded-full rok-shimmer shrink-0" />
                  ))
                ) : (
                  localMatchedSuggestions.map((chip, idx) => {
                    const isPhrase = chip.kind === 'phrase';
                    return (
                      <button
                        key={`${chip.kind}-${chip.text}-${idx}`}
                        type="button"
                        data-testid={`suggestion-chip-${idx}`}
                        data-suggestion-type={isPhrase ? 'phrase' : 'ai'}
                        title={chip.text}
                        onClick={() => {
                          setDraftText(agent.id, chip.text);
                          textareaRef.current?.focus();
                          void api
                            .sendSuggestionFeedback({
                              agentId: agent.id,
                              action: 'tap',
                              text: chip.text,
                              shown: suggestions.map((s) => s.text),
                            })
                            .catch(() => undefined);
                        }}
                        className={`rok-chip-in h-[28px] max-w-[300px] px-3 rounded-full border text-[12.5px] font-medium tracking-normal whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
                          isPhrase
                            ? 'bg-[#EFF6FF] dark:bg-[#1E3A5F]/45 border-[#BFDBFE] dark:border-[#3B82F6]/45 text-[#1D4ED8] dark:text-[#93C5FD] hover:bg-[#DBEAFE] dark:hover:bg-[#1E3A5F]/70'
                            : 'bg-[#F4F4F6] dark:bg-[var(--rok-bg-surface-2)] border-transparent text-[var(--rok-text-primary)] hover:bg-[#EAEAEF] dark:hover:bg-[var(--rok-bg-card)]'
                        }`}
                      >
                        {isPhrase ? (
                          <Zap
                            data-testid="suggestion-icon-bolt"
                            className="w-3 h-3 shrink-0 text-[#2563EB] dark:text-[#60A5FA]"
                          />
                        ) : (
                          <Sparkles
                            data-testid="suggestion-icon-sparkle"
                            className="w-3 h-3 shrink-0 text-[#8e8e93]"
                          />
                        )}
                        <span className="truncate">{chip.text}</span>
                      </button>
                    );
                  })
                )}
              </div>
              <button
                type="button"
                data-testid="suggestions-dismiss-btn"
                aria-label={bi('收起建议', 'Dismiss suggestions', lang)}
                onClick={() => {
                  setSuggestionsDismissed(true);
                  writeSuggestionsDismissedAt(hostId, agent.id, Date.now());
                  void api
                    .sendSuggestionFeedback({
                      agentId: agent.id,
                      action: 'dismiss',
                      text: '',
                      shown: suggestions.map((s) => s.text),
                    })
                    .catch(() => undefined);
                }}
                className="w-6 h-6 rounded-full bg-[var(--rok-bg-card)]/90 border border-[var(--rok-border-subtle)] flex items-center justify-center text-[#8e8e93] hover:text-[var(--rok-text-primary)] shrink-0 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* `@` mention popup */}
          {mentionCandidates.length > 0 && (
            <div
              data-testid="composer-mention-menu"
              className="rok-composer-overlay pointer-events-auto w-80 max-w-full bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-[16px] shadow-[0_12px_36px_rgba(0,0,0,0.14)] p-1.5 overflow-hidden"
            >
              {mentionCandidates.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    const updated = draft.text.replace(/@([^\s@]*)$/, `@${m.name} `);
                    setDraftText(agent.id, updated);
                    textareaRef.current?.focus();
                  }}
                  className="w-full px-2.5 py-1.5 rounded-[10px] text-left text-[13.5px] hover:bg-[#1c1c1c0d] dark:hover:bg-white/10 flex items-center justify-between gap-2 cursor-pointer transition"
                >
                  <span className="flex items-center gap-2 font-medium min-w-0">
                    <RokBotLivingAvatar
                      id={m.id}
                      name={m.name}
                      avatarStyle={(m as { avatarStyle?: string }).avatarStyle}
                      avatarShape={(m as { avatarShape?: string }).avatarShape}
                      avatarColor={(m as { avatarColor?: string }).avatarColor}
                      avatarUrl={m.avatarUrl}
                      avatarDataUrl={m.avatarDataUrl}
                      size={22}
                    />
                    <span className="truncate text-[var(--rok-text-primary)]">{m.name}</span>
                  </span>
                  <span className="text-[12px] text-[#8e8e93] shrink-0">Bot</span>
                </button>
              ))}
            </div>
          )}

          {/* `/` plugin command popup */}
          {slashCandidates.length > 0 && (
            <div
              data-testid="composer-slash-menu"
              className="rok-composer-overlay pointer-events-auto w-80 max-w-full bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-[16px] shadow-[0_12px_36px_rgba(0,0,0,0.14)] p-1.5 overflow-hidden"
            >
              {slashCandidates.map((c) => (
                <button
                  key={c.cmd}
                  type="button"
                  onClick={() => {
                    if (c.pluginId && c.actionId) {
                      setDraftText(agent.id, '');
                      void api
                        .executePluginAction(c.pluginId, {
                          actionId: c.actionId,
                          agentId: agent.id,
                        })
                        .then((res) => {
                          if (res.insertText) {
                            setDraftText(agent.id, res.insertText);
                          }
                          if (res.toast) {
                            pushToast(
                              lang === 'zh' ? res.toast.zh || res.toast.en : res.toast.en || res.toast.zh,
                              'success',
                            );
                          }
                        })
                        .catch((err) =>
                          pushToast(err instanceof Error ? err.message : 'Action failed', 'danger'),
                        );
                    } else if (c.insertText) {
                      setDraftText(agent.id, c.insertText);
                    } else {
                      setDraftText(agent.id, `${c.cmd} `);
                    }
                    textareaRef.current?.focus();
                  }}
                  className="w-full px-3 py-2 rounded-[10px] text-left text-[13.5px] hover:bg-[#1c1c1c0d] dark:hover:bg-white/10 flex items-center justify-between gap-3 cursor-pointer transition"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Command className="w-3.5 h-3.5 text-[#8e8e93] shrink-0" />
                    <span className="font-medium truncate text-[var(--rok-text-primary)]">
                      {c.desc || c.cmd}
                    </span>
                  </span>
                  <span className="text-[12px] text-[#8e8e93] shrink-0">
                    {c.cmd.replace(/^\//, '')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick @Member strip for Group Chats */}
      {agent.isGroup && groupMembers.length > 0 && (
        <div
          data-testid="composer-group-mention-strip"
          className="mb-2 flex items-center gap-1.5 overflow-x-auto rok-no-scrollbar"
        >
          <span className="text-[11px] font-semibold text-[var(--rok-text-muted)] shrink-0 pr-0.5">
            {bi('快速 @', 'Mention', lang)}
          </span>
          {groupMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`quick-mention-${m.id}`}
              onClick={() => insertQuickMention(m.name)}
              className="h-[26px] pl-1.5 pr-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12px] font-medium flex items-center gap-1.5 shrink-0 transition cursor-pointer"
            >
              <RokBotLivingAvatar
                id={m.id}
                name={m.name}
                avatarStyle={(m as { avatarStyle?: string }).avatarStyle}
                avatarShape={(m as { avatarShape?: string }).avatarShape}
                avatarColor={(m as { avatarColor?: string }).avatarColor}
                avatarUrl={m.avatarUrl}
                avatarDataUrl={m.avatarDataUrl}
                size={16}
              />
              <span className="truncate max-w-[110px]">@{m.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Upgraded Dictation bar with waveform visualizer, timer, cancel, and error notice */}
      {(dictating || dictationTranscribing || dictationError) && (
        <div
          data-testid="composer-dictation-bar"
          className={`mb-2 px-3 py-2 rounded-[14px] border flex items-center justify-between gap-2.5 text-[12.5px] ${
            dictationError
              ? 'bg-[var(--rok-danger)]/10 border-[var(--rok-danger)]/35 text-[var(--rok-danger)]'
              : 'bg-[var(--rok-bg-card)] border-[var(--rok-border)] text-[var(--rok-text-primary)]'
          }`}
        >
          {dictationError ? (
            <>
              <div data-testid="composer-dictation-error" className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="truncate font-medium">{dictationError}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {lastDictationBlobRef.current && (
                  <button
                    type="button"
                    data-testid="composer-dictation-retry"
                    onClick={() =>
                      lastDictationBlobRef.current &&
                      void transcribeDictationBlob(lastDictationBlobRef.current)
                    }
                    className="h-7 px-2.5 rounded-full bg-[var(--rok-danger)] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{bi('重试', 'Retry', lang)}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="composer-dictation-dismiss-error"
                  onClick={() => setDictationError(null)}
                  aria-label={bi('关闭', 'Dismiss', lang)}
                  className="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : dictationTranscribing ? (
            <div className="flex items-center gap-2 text-[var(--rok-text-secondary)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--rok-blue-accent)]" />
              <span>{bi('正在转写语音…', 'Transcribing voice…', lang)}</span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="w-2 h-2 rounded-full bg-[var(--rok-danger)] animate-pulse shrink-0" />
                <div
                  data-testid="composer-dictation-waveform"
                  className="flex items-center gap-[3px] h-5 flex-1 max-w-[160px]"
                >
                  {dictationLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${Math.round(4 + lvl * 14)}px` }}
                      className="w-[2.5px] rounded-full bg-[var(--rok-blue-accent)] transition-[height] duration-75"
                    />
                  ))}
                </div>
                <span
                  data-testid="composer-dictation-timer"
                  className="font-mono tabular-nums text-[12px] text-[var(--rok-text-secondary)] shrink-0"
                >
                  {dictationClock}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="composer-dictation-cancel"
                  onClick={cancelDictation}
                  className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] text-[12px] font-medium cursor-pointer"
                >
                  {bi('取消', 'Cancel', lang)}
                </button>
                <button
                  type="button"
                  data-testid="composer-dictation-stop"
                  onClick={() => void toggleDictation()}
                  className="h-7 px-2.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12px] font-semibold cursor-pointer"
                >
                  {bi('完成', 'Done', lang)}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Clickable Quote strip */}
      {draft.quote && (
        <div
          data-testid="composer-quote-strip"
          className="mb-2 px-3 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between gap-2"
        >
          <button
            type="button"
            data-testid="composer-quote-jump-btn"
            onClick={() => setPendingJumpEntryId(draft.quote!.entryId)}
            className="min-w-0 flex-1 text-left border-l-2 border-[var(--rok-blue-accent)] pl-2.5 text-[12.5px] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] truncate cursor-pointer transition-colors"
          >
            {draft.quote.excerpt}
          </button>
          <button
            type="button"
            onClick={() => setQuote(agent.id, undefined)}
            aria-label="Clear quote"
            className="text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Attachment preview row */}
      {draft.attachments.length > 0 && (
        <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1">
          {draft.attachments.map((att) => (
            <div
              key={att.id}
              data-testid={`composer-attachment-${att.id}`}
              className={`relative w-16 h-16 rounded-[12px] border bg-[var(--rok-bg-card)] overflow-hidden shrink-0 flex items-center justify-center ${
                att.status === 'error' ? 'border-[var(--rok-danger)]' : 'border-[var(--rok-border)]'
              }`}
            >
              {att.previewDataUrl ? (
                <img src={att.previewDataUrl} alt={att.name} className="w-full h-full object-cover" />
              ) : (
                <div className="p-1.5 text-center">
                  <FilePlus className="w-4 h-4 mx-auto text-[var(--rok-text-muted)]" />
                  <div className="text-[10px] truncate w-12 mt-0.5">{att.name}</div>
                </div>
              )}

              {att.status === 'uploading' && (
                <div className="absolute inset-0 bg-black/50 text-white flex flex-col items-center justify-center text-[10px] font-mono">
                  <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                  <span>{att.uploadProgress ?? 0}%</span>
                </div>
              )}

              {att.status === 'error' && (
                <button
                  type="button"
                  data-testid={`composer-attachment-retry-${att.id}`}
                  title={att.error || bi('点击重试上传', 'Retry upload', lang)}
                  onClick={() => {
                    const file = attachmentFilesRef.current.get(att.id);
                    if (file) {
                      void uploadSingleAttachment(att.id, file);
                    } else {
                      pushToast(att.error || bi('请重新选择文件上传', 'Please re-attach file to retry', lang), 'warning');
                    }
                  }}
                  className="absolute inset-0 bg-[var(--rok-danger)]/80 text-white flex flex-col items-center justify-center text-[10px] font-semibold cursor-pointer hover:bg-[var(--rok-danger)]/90 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5 mb-0.5" />
                  <span>{bi('重试', 'Retry', lang)}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  attachmentFilesRef.current.delete(att.id);
                  removeDraftAttachment(agent.id, att.id);
                }}
                aria-label="Remove attachment"
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer z-10"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Plugin chat.composer.actions slot */}
      <PluginSlotRenderer
        slot="chat.composer.actions"
        agentId={agent.id}
        compact
        onInsertText={(text) => {
          setDraftText(agent.id, draft.text ? `${draft.text}\n${text}` : text);
          textareaRef.current?.focus();
        }}
        className="mb-1.5"
      />

      {/* Main composer pill */}
      <div className="relative bg-[var(--rok-bg-card)] border border-[#1c1c1c14] dark:border-[var(--rok-border)] rounded-[24px] min-h-[44px] px-2 py-1 flex items-end gap-1.5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
        {/* Leading + button */}
        <div ref={attachContainerRef} className="relative self-center">
          <button
            type="button"
            data-testid="composer-attach-btn"
            aria-expanded={attachOpen}
            onClick={() => setAttachOpen((o) => !o)}
            aria-label={bi('添加附件或语音通话', 'Attach or voice call', lang)}
            className="w-8 h-8 rounded-full bg-[#1c1c1c0d] hover:bg-[#1c1c1c17] dark:bg-[var(--rok-bg-surface-2)] flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <Plus className={`w-4 h-4 transition-transform duration-150 ${attachOpen ? 'rotate-45' : ''}`} />
          </button>

          {attachOpen && (
            <div
              data-testid="composer-attach-popover"
              className="rok-pop-glass rok-pop-spring absolute bottom-11 left-0 w-48 rounded-[16px] p-1.5 z-30 text-[13.5px] overflow-hidden"
            >
              <button
                type="button"
                data-testid="composer-attach-file-btn"
                onClick={() => {
                  setAttachOpen(false);
                  fileInputRef.current?.click();
                }}
                className="w-full px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 hover:bg-[#1c1c1c0d] dark:hover:bg-white/10 text-left cursor-pointer transition"
              >
                <Paperclip className="w-4 h-4 text-[#8e8e93] shrink-0" />
                <span className="text-[var(--rok-text-primary)]">{bi('添加附件', 'Add attachment', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="composer-teach-task-btn"
                onClick={() => {
                  setAttachOpen(false);
                  const starter = bi('教它做一项任务：', 'Teach it a task: ', lang);
                  setDraftText(agent.id, draft.text ? `${draft.text}\n${starter}` : starter);
                  textareaRef.current?.focus();
                }}
                className="w-full px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 hover:bg-[#1c1c1c0d] dark:hover:bg-white/10 text-left cursor-pointer transition"
              >
                <Disc className="w-4 h-4 text-[#DC2626] shrink-0" />
                <span className="text-[var(--rok-text-primary)]">{bi('教它做一项任务', 'Teach it a task', lang)}</span>
              </button>
              {!agent.isGroup && (
                <>
                  <div className="my-1 border-t border-[var(--rok-border-subtle)]" />
                  <button
                    type="button"
                    data-testid="composer-voice-call-btn"
                    onClick={() => {
                      setAttachOpen(false);
                      setVoiceCallAgentId(agent.id);
                      setVoiceCallMeta({ voiceCallMinimized: false });
                      window.dispatchEvent(
                        new CustomEvent('rokbot:voice-call-expand', { detail: { agentId: agent.id } }),
                      );
                    }}
                    className="w-full px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 hover:bg-[#1c1c1c0d] dark:hover:bg-white/10 text-left cursor-pointer transition"
                  >
                    <Phone className="w-4 h-4 text-[var(--rok-success)] shrink-0" />
                    <span className="text-[var(--rok-text-primary)]">
                      {voiceCallAgentId === agent.id
                        ? bi('回到语音通话', 'Return to voice call', lang)
                        : bi('语音通话', 'Voice call', lang)}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Hidden file inputs */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*,video/*,audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Textarea + inline mirrored ghost completion overlay */}
        <div className="flex-1 min-w-0 relative py-1.5">
          <textarea
            ref={textareaRef}
            data-testid="composer-input"
            rows={1}
            value={draft.text}
            onCompositionStart={() => {
              setIsComposing(true);
              setGhostCompletion('');
            }}
            onCompositionEnd={() => {
              setIsComposing(false);
              syncCaretAtEnd();
            }}
            onScroll={syncGhostScrollTop}
            onPaste={(e) => {
              const pastedImages: File[] = [];
              if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
                for (const f of Array.from(e.clipboardData.files)) {
                  if (f.type.startsWith('image/')) pastedImages.push(f);
                }
              } else if (e.clipboardData?.items) {
                for (const item of Array.from(e.clipboardData.items)) {
                  if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const f = item.getAsFile();
                    if (f) pastedImages.push(f);
                  }
                }
              }
              if (pastedImages.length > 0) {
                if (!e.clipboardData?.getData('text/plain')) {
                  e.preventDefault();
                }
                void handleUploadFiles(pastedImages);
              }
            }}
            onSelect={syncCaretAtEnd}
            onClick={syncCaretAtEnd}
            onKeyUp={syncCaretAtEnd}
            onChange={(e) => {
              const next = e.target.value;
              setDraftText(agent.id, next);
              setDismissedGhostForText(null);
              const atEnd =
                e.target.selectionStart === next.length && e.target.selectionEnd === next.length;
              setCaretAtEnd(atEnd);
              if (!atEnd) {
                setGhostCompletion('');
              } else if (ghostCompletion) {
                const base = ghostBaseTextRef.current;
                if (next.startsWith(base) && next.length >= base.length) {
                  const typedSuffix = next.slice(base.length);
                  if (typedSuffix.length > 0) {
                    if (ghostCompletion.startsWith(typedSuffix)) {
                      ghostBaseTextRef.current = next;
                      setGhostCompletion(ghostCompletion.slice(typedSuffix.length));
                    } else {
                      setGhostCompletion('');
                    }
                  }
                } else {
                  setGhostCompletion('');
                }
              }
              syncGhostScrollTop();
            }}
            onKeyDown={(e) => {
              const composing = isComposing || e.nativeEvent.isComposing;
              if (e.key === 'Escape' && ghostCompletion) {
                e.preventDefault();
                setDismissedGhostForText(draft.text);
                setGhostCompletion('');
                return;
              }
              if (
                !composing &&
                ghostCompletion &&
                (e.key === 'Tab' || (e.key === 'ArrowRight' && caretAtEnd))
              ) {
                e.preventDefault();
                acceptGhostCompletion();
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey && !composing) {
                e.preventDefault();
                if (canSend) handleSend();
              }
            }}
            placeholder={bi(`给 ${agent.name} 发消息`, `Message ${agent.name}`, lang)}
            className="relative z-10 w-full bg-transparent text-[15px] leading-[1.45] outline-none resize-none max-h-[144px] placeholder:text-[#8e8e93] block"
          />
          {ghostCompletion && !isComposing && caretAtEnd && (
            <div
              ref={ghostOverlayRef}
              data-testid="composer-ghost-overlay"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 py-1.5 z-20 overflow-hidden text-[15px] leading-[1.45]"
            >
              {beforeLastLine && (
                <span className="invisible whitespace-pre-wrap break-words block">{beforeLastLine}</span>
              )}
              <div className="flex items-baseline min-w-0 whitespace-nowrap overflow-hidden">
                <span className="invisible whitespace-pre shrink-0">{activeLine}</span>
                <span
                  data-testid="composer-ghost-text"
                  onClick={acceptGhostCompletion}
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  className="pointer-events-auto cursor-pointer text-[var(--rok-text-muted)]/60 min-w-0"
                >
                  {ghostCompletion}
                </span>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="composer-ghost-tab-hint"
                  onClick={acceptGhostCompletion}
                  aria-label={bi('接受补全', 'Accept completion', lang)}
                  className="pointer-events-auto cursor-pointer ml-1.5 shrink-0 inline-flex items-center px-1.5 py-0 rounded border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)]/85 text-[10.5px] leading-[1.4] font-mono text-[var(--rok-text-muted)] align-baseline hover:text-[var(--rok-text-primary)]"
                >
                  Tab
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Trailing smart action: keep Stop accessible while typing during isRunning */}
        <div className="self-center shrink-0 flex items-center gap-1.5">
          {isRunning && (
            <button
              key="stop"
              type="button"
              data-testid="composer-stop-btn"
              onClick={() => void interruptRun(agent.id)}
              aria-label={bi('停止生成', 'Stop', lang)}
              className="rok-spring-pop w-8 h-8 rounded-full bg-[var(--rok-danger)] text-white flex items-center justify-center hover:opacity-90 active:scale-95 transition cursor-pointer shrink-0"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          )}
          {canSend ? (
            <button
              key="send"
              type="button"
              data-testid="composer-send-btn"
              onClick={handleSend}
              aria-label={bi('发送', 'Send', lang)}
              className="rok-spring-pop w-8 h-8 rounded-full bg-[#141414] dark:bg-[var(--rok-accent)] text-white dark:text-[var(--rok-accent-text)] flex items-center justify-center hover:opacity-90 active:scale-95 transition cursor-pointer shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          ) : !isRunning ? (
            <button
              key="mic"
              type="button"
              data-testid="composer-mic-btn"
              onClick={() => void toggleDictation()}
              aria-label={bi('语音输入', 'Dictate', lang)}
              title={bi('语音输入', 'Voice dictation', lang)}
              className={`rok-spring-pop w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                dictating
                  ? 'bg-[var(--rok-danger)] text-white animate-pulse'
                  : 'text-[#8e8e93] hover:text-[var(--rok-text-primary)] hover:bg-[#1c1c1c0a] dark:hover:bg-white/10'
              }`}
            >
              {dictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};
