import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  GitBranch,
  Globe,
  Loader2,
  MailCheck,
  Maximize2,
  Monitor,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Reply,
  RotateCcw,
  Smile,
  Sparkles,
  SquareCheck,
  Terminal,
  Trash2,
  Volume2,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  isEntryDeletable,
  type ApprovalTranscriptEntry,
  type FormTranscriptEntry,
  type HandoffTranscriptEntry,
  type LinkPreview,
  type SubagentTranscriptEntry,
  type TolerantTranscriptEntry,
  type ToolCallTranscriptEntry,
  type ToolResultTranscriptEntry,
} from '@rokbot/protocol';
import { resolveAvatarColorHex } from '@/lib/avatar-shapes';
import { bi, formatExactClock } from '@/lib/i18n';
import { useTtsStore } from '@/lib/tts-player';
import { useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type LightboxImageItem, type RightPanelTab } from '@/stores/ui-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { Modal } from '@/components/common/Modal';
import { ApprovalCard, ApprovalStackCard } from './ApprovalCard';
import {
  AudioNowPlayingModal,
  DocumentPreviewModal,
  FileAttachmentCard,
  ImageFanPile,
  detectDocumentPreviewKind,
} from './AttachmentPreview';
import {
  AudioWaveformBubble,
  VoiceMemoTranscriptModal,
  type VoiceMemoTranscriptState,
} from './AudioWaveformBubble';
import {
  InteractiveFormCard,
  resolveWidgetOptionLabel,
  resolveWidgetOptionValue,
} from './InteractiveFormCard';
import { MarkdownContent, splitMarkdownTableSegments } from './MarkdownContent';
import { AgentExchangeDrawer, type AgentExchangeTarget } from './AgentExchangeDrawer';
import { renderTextWithBotChips } from './InlineBotChip';
import { MessagePopover, ReactionPills, type MessagePopoverAction } from './MessagePopover';
import { getReactionPills, pointAnchor, type Rect } from '@/lib/reactions';
import { isVoiceCallReceiptEntry, VoiceCallReceiptCard } from './VoiceCallReceiptCard';

export { ApprovalCard, ApprovalStackCard, resolveWidgetOptionLabel, resolveWidgetOptionValue };

function extractToolScreenshotUrl(result?: ToolResultTranscriptEntry): string | null {
  if (!result) return null;
  const r = result as Record<string, unknown>;
  const candidates = [r, r.output, r.result, r.metadata];
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue;
    const obj = c as Record<string, unknown>;
    if (typeof obj.dataUrl === 'string' && obj.dataUrl.startsWith('data:image/')) {
      return obj.dataUrl;
    }
    if (typeof obj.screenshotBase64 === 'string' && obj.screenshotBase64.length > 16) {
      return `data:${String(obj.mimeType ?? 'image/png')};base64,${obj.screenshotBase64}`;
    }
  }
  return null;
}

const linkPreviewCache = new Map<string, LinkPreview | null>();

export function extractFirstPreviewableUrl(text: string): string | null {
  if (!text) return null;
  // Strip fenced code blocks so code examples don't trigger link previews
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ');
  const m = /https?:\/\/[^\s<>)"'`]+/i.exec(cleaned);
  if (!m) return null;
  const candidate = m[0].replace(/[.,;:!?]+$/, '');
  if (/\.(png|jpe?g|gif|webp|svg|mp4|mov|webm|mp3|wav)(\?.*)?$/i.test(candidate)) {
    return null;
  }
  return candidate;
}

export function clearLinkPreviewCacheForTesting(): void {
  linkPreviewCache.clear();
}

const LinkPreviewCard: React.FC<{ url: string }> = ({ url }) => {
  const [preview, setPreview] = useState<LinkPreview | null>(() =>
    linkPreviewCache.has(url) ? (linkPreviewCache.get(url) ?? null) : null,
  );

  useEffect(() => {
    if (linkPreviewCache.has(url)) {
      setPreview(linkPreviewCache.get(url) ?? null);
      return;
    }
    let cancelled = false;
    void api
      .getLinkPreview(url)
      .then((res) => {
        const p = res?.ok && res.preview ? res.preview : null;
        linkPreviewCache.set(url, p);
        if (!cancelled) setPreview(p);
      })
      .catch(() => {
        linkPreviewCache.set(url, null);
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (!preview || (!preview.title && !preview.description)) return null;

  return (
    <a
      href={preview.canonicalUrl || preview.url}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="link-preview-card"
      className="mt-2 block max-w-md rounded-[12px] border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)]/70 active:opacity-60 transition overflow-hidden no-underline text-left"
    >
      <div className="flex items-stretch gap-2.5 p-2.5">
        <div className="flex-1 min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--rok-text-muted)]">
            {preview.faviconDataUrl ? (
              <img
                src={preview.faviconDataUrl}
                alt=""
                className="w-3.5 h-3.5 rounded-xs shrink-0 object-contain"
              />
            ) : (
              <Globe className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">{preview.siteName || preview.hostname}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
          </div>
          {preview.title && (
            <div className="text-[13px] font-semibold text-[var(--rok-text-primary)] line-clamp-1">
              {preview.title}
            </div>
          )}
          {preview.description && (
            <div className="text-[12px] text-[var(--rok-text-secondary)] line-clamp-2">
              {preview.description}
            </div>
          )}
        </div>
        {preview.imageDataUrl && (
          <img
            src={preview.imageDataUrl}
            alt={preview.title || preview.hostname}
            className="w-16 h-16 rounded-[8px] object-cover shrink-0 border border-[var(--rok-border-subtle)]"
          />
        )}
      </div>
    </a>
  );
};

export function computeDampedLeftPeek(rawLeftPx: number): number {
  if (rawLeftPx <= 0) return 0;
  if (rawLeftPx <= 56) return rawLeftPx;
  return Math.min(82, 56 + Math.sqrt(rawLeftPx - 56) * 3.2);
}

function resolvePeerRef(raw: unknown): { id?: string; name?: string } | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? { id: trimmed, name: trimmed } : null;
  }
  if (typeof raw === 'object') {
    const rec = raw as { id?: unknown; name?: unknown };
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : undefined;
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : undefined;
    if (id || name) return { id, name };
  }
  return null;
}

const UserTextWithMentions: React.FC<{ text: string; highlightQuery?: string }> = ({
  text,
  highlightQuery,
}) => {
  const agents = useRosterStore((s) => s.agents);
  return <>{renderTextWithBotChips(text, agents, { highlightQuery, inUserBubble: true })}</>;
};

export interface ToolGroupItem {
  kind: 'tool-group';
  id: string;
  timestampMs: number;
  calls: Array<{ call: ToolCallTranscriptEntry; result?: ToolResultTranscriptEntry }>;
}

export type RenderRowItem =
  | { kind: 'entry'; entry: TolerantTranscriptEntry }
  | ToolGroupItem;

interface EntryCardProps {
  agentId: string;
  item: RenderRowItem;
  allEntries: TolerantTranscriptEntry[];
  allImages: LightboxImageItem[];
  isGroup?: boolean;
  showAuthorHeader: boolean;
  groupedWithPrev?: boolean;
  groupedWithNext?: boolean;
  isHighlighted?: boolean;
  highlightQuery?: string;
  enterAnimation?: 'new' | 'after-collapse';
  onOpenToolDrawer: (call: ToolCallTranscriptEntry, result?: ToolResultTranscriptEntry) => void;
  onJumpToEntry?: (entryId: string) => void;
  onOpenDetailTab?: (tab: RightPanelTab) => void;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

const StreamingHeightBubble: React.FC<{
  streaming: boolean;
  className: string;
  style?: React.CSSProperties;
  'data-bot-color'?: string;
  children: React.ReactNode;
}> = ({ streaming, className, style, 'data-bot-color': dataBotColor, children }) => {
  const innerRef = useRef<HTMLDivElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [activeTransition, setActiveTransition] = useState(streaming);

  useEffect(() => {
    if (streaming) {
      setActiveTransition(true);
      return;
    }
    const timer = setTimeout(() => {
      setActiveTransition(false);
      setMeasuredHeight(null);
    }, 220);
    return () => clearTimeout(timer);
  }, [streaming]);

  useEffect(() => {
    if (!activeTransition) return;
    const el = innerRef.current;
    if (!el) return;
    const update = () => {
      const h = el.scrollHeight;
      if (h > 0) setMeasuredHeight(h);
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [activeTransition, children]);

  const combinedStyle: React.CSSProperties = {
    ...style,
    ...(activeTransition && measuredHeight !== null && measuredHeight > 0
      ? { height: `${measuredHeight}px`, overflow: 'hidden' }
      : {}),
  };

  return (
    <div
      data-bot-color={dataBotColor}
      style={combinedStyle}
      className={`${className} ${activeTransition ? 'rok-streaming-height' : ''}`}
    >
      <div ref={innerRef}>{children}</div>
    </div>
  );
};

const AttachmentImage: React.FC<{
  agentId: string;
  path?: string;
  src?: string;
  name: string;
  onClick: (resolvedSrc: string) => void;
}> = ({ agentId, path, src, name, onClick }) => {
  const [dataUrl, setDataUrl] = useState<string>(src ?? '');

  useEffect(() => {
    if (dataUrl || !path) return;
    let cancelled = false;
    void api
      .readAttachmentImage(path)
      .then((res) => {
        if (!cancelled && res?.dataUrl) setDataUrl(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setDataUrl(
            api.transport.assetUrl(
              `/local/attachments/stream?agentId=${encodeURIComponent(agentId)}&path=${encodeURIComponent(path)}`,
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, path, dataUrl]);

  if (!dataUrl) {
    return (
      <div className="w-40 h-32 rounded-[16px] rok-shimmer border border-[var(--rok-border)] flex items-center justify-center text-xs text-[var(--rok-text-muted)]">
        {name}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onClick(dataUrl)}
      className="group/img block rounded-[16px] overflow-hidden border border-[var(--rok-border)] shadow-xs cursor-zoom-in focus:outline-none bg-[var(--rok-bg-card)]"
    >
      <img
        src={dataUrl}
        alt={name}
        className="max-h-64 max-w-full object-cover block transition-transform duration-200 group-hover/img:scale-[1.02]"
      />
    </button>
  );
};

function buildAttachmentStreamUrl(agentId: string, att: { path?: string; url?: string }): string {
  if (att.url) return api.transport.assetUrl(att.url);
  if (att.path) {
    return api.transport.assetUrl(
      `/local/attachments/stream?agentId=${encodeURIComponent(agentId)}&path=${encodeURIComponent(att.path)}`,
    );
  }
  return '';
}

function inferAttachmentKind(name: string, mime?: string, explicitKind?: string): string {
  if (explicitKind && explicitKind !== 'file') return explicitKind;
  const m = (mime ?? '').toLowerCase();
  if (m.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|heic)$/i.test(name)) return 'image';
  if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus|weba)$/i.test(name)) return 'audio';
  if (m.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|m4v|ogv)$/i.test(name)) return 'video';
  return 'file';
}

interface ParsedBoxExecPayload {
  id?: string;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
}

function tryParseBoxExecPayload(text: string): ParsedBoxExecPayload | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  if (!trimmed.includes('"stdout"') && !trimmed.includes('"exitCode"')) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (
      typeof obj === 'object' &&
      obj !== null &&
      ('stdout' in obj || 'stderr' in obj || 'exitCode' in obj) &&
      ('id' in obj || 'exitCode' in obj)
    ) {
      return {
        id: typeof obj.id === 'string' ? obj.id : undefined,
        exitCode: typeof obj.exitCode === 'number' ? obj.exitCode : undefined,
        stdout: typeof obj.stdout === 'string' ? obj.stdout : undefined,
        stderr: typeof obj.stderr === 'string' ? obj.stderr : undefined,
      };
    }
  } catch {
    // not valid JSON
  }
  return null;
}

const RawBoxExecCard: React.FC<{ payload: ParsedBoxExecPayload; label?: string }> = ({ payload, label }) => {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const lang = useSessionStore((s) => s.lang);
  const ok = payload.exitCode === undefined || payload.exitCode === 0;
  const output = [payload.stdout, payload.stderr].filter(Boolean).join('\n').trim();

  const handleCopyExec = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const toCopy = output || label || '';
    if (!toCopy) return;
    try {
      await navigator.clipboard?.writeText(toCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-testid="box-exec-formatted-card"
      className="my-1.5 max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden"
    >
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-[var(--rok-text-primary)]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <Terminal className="w-3.5 h-3.5 text-[var(--rok-text-secondary)] shrink-0" />
          <span className="font-mono truncate">{label || 'box_exec'}</span>
          {payload.exitCode !== undefined && (
            <span
              data-testid="box-exec-exit-code"
              className={`text-[10.5px] px-1.5 py-0.5 rounded-full font-mono font-semibold shrink-0 ${
                ok
                  ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
                  : 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
              }`}
            >
              exit {payload.exitCode}
            </span>
          )}
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="box-exec-copy-btn"
            onClick={(e) => void handleCopyExec(e)}
            aria-label={bi('复制输出', 'Copy output', lang)}
            className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer transition"
          >
            {copied ? <Check className="w-3 h-3 text-[var(--rok-success)]" /> : <Copy className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={bi('展开', 'Toggle', lang)}
            className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
          >
            <ChevronDown className={`w-3.5 h-3.5 text-[var(--rok-text-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
      {expanded && (
        <div className="border-t border-[var(--rok-border)] divide-y divide-[var(--rok-border)] max-h-64 overflow-auto">
          {payload.stdout && (
            <pre className="px-3 py-2 text-[12px] font-mono text-[var(--rok-text-secondary)] whitespace-pre-wrap break-words m-0">
              {payload.stdout}
            </pre>
          )}
          {payload.stderr && (
            <pre
              data-testid="box-exec-stderr"
              className="px-3 py-2 text-[12px] font-mono text-[var(--rok-danger)] bg-[var(--rok-danger)]/8 whitespace-pre-wrap break-words m-0"
            >
              {payload.stderr}
            </pre>
          )}
          {!payload.stdout && !payload.stderr && (
            <pre className="px-3 py-2 text-[12px] font-mono text-[var(--rok-text-muted)] m-0">
              {bi('无输出', 'No output', lang)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

const TranscriptEntryCardInner: React.FC<EntryCardProps> = ({
  agentId,
  item,
  allEntries,
  allImages,
  isGroup = false,
  showAuthorHeader,
  groupedWithPrev = false,
  groupedWithNext = false,
  isHighlighted = false,
  highlightQuery = '',
  enterAnimation,
  onOpenToolDrawer,
  onJumpToEntry,
  onOpenDetailTab,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const agents = useRosterStore((s) => s.agents);
  const multiSelectMode = useChatStore((s) => s.multiSelectMode);
  const selectedEntryIds = useChatStore((s) => s.selectedEntryIds);
  const toggleSelectEntry = useChatStore((s) => s.toggleSelectEntry);
  const enterMultiSelect = useChatStore((s) => s.enterMultiSelect);
  const setQuote = useChatStore((s) => s.setQuote);
  const deleteSingleEntry = useChatStore((s) => s.deleteSingleEntry);
  const editMessage = useChatStore((s) => s.editMessage);
  const regenerateMessage = useChatStore((s) => s.regenerateMessage);
  const branchConversation = useChatStore((s) => s.branchConversation);
  const markAsUnreadFromEntry = useChatStore((s) => s.markAsUnreadFromEntry);
  const activeUserId = useSessionStore((s) => s.activeAccount?.user?.id ?? null);
  const toggleReaction = useChatStore((s) => s.toggleReaction);
  const retryMessage = useChatStore((s) => s.retryMessage);
  const openLightbox = useUiStore((s) => s.openLightbox);
  const openComputerModal = useUiStore((s) => s.openComputerModal);
  const botColorInChatEnabled = useUiStore((s) => s.botColorInChatEnabled);
  const pushToast = useUiStore((s) => s.pushToast);

  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [subagentOpen, setSubagentOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ anchor: Rect; align: 'start' | 'end'; reactionsOnly?: boolean } | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [fullscreenReaderOpen, setFullscreenReaderOpen] = useState(false);
  const [audioNowPlayingAtt, setAudioNowPlayingAtt] = useState<{
    src: string;
    name: string;
    path?: string;
    url?: string;
    mimeType?: string;
    durationMs?: number;
    peaks?: number[];
    transcript?: string;
  } | null>(null);
  const [docPreviewAtt, setDocPreviewAtt] = useState<{
    name: string;
    mimeType?: string;
    path?: string;
    url?: string;
    streamUrl?: string;
  } | null>(null);
  const [exchangeTarget, setExchangeTarget] = useState<AgentExchangeTarget | null>(null);
  const [transcriptCache, setTranscriptCache] = useState<Record<string, string>>({});
  const [transcriptModal, setTranscriptModal] = useState<{
    open: boolean;
    state: VoiceMemoTranscriptState;
    transcript: string;
    error?: string;
    att?: {
      kind: string;
      path?: string;
      url?: string;
      name: string;
      mimeType?: string;
      transcript?: string;
      durationMs?: number;
      peaks?: number[];
    };
  }>({ open: false, state: 'loading', transcript: '' });
  const [swipeX, setSwipeX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null } | null>(null);
  const wheelResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (wheelResetTimerRef.current) clearTimeout(wheelResetTimerRef.current);
    };
  }, []);

  const timeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;
  const hostBotColorFlag = (hostSettings as { botColorInChatEnabled?: boolean })
    .botColorInChatEnabled;
  const effectiveBotColorInChat =
    hostBotColorFlag !== undefined ? hostBotColorFlag : botColorInChatEnabled;

  if (item.kind === 'tool-group') {
    const runningCount = item.calls.filter(
      (c) => !c.result && (c.call.status === 'running' || c.call.status === 'pending' || !c.call.status),
    ).length;
    const errorCount = item.calls.filter(
      (c) => c.result?.isError || c.call.status === 'error' || c.call.status === 'failed',
    ).length;

    return (
      <div
        data-testid={`tool-group-${item.id}`}
        className={`my-1.5 ${multiSelectMode ? 'opacity-50' : ''}`}
      >
        <div className="inline-block max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden">
          <button
            type="button"
            onClick={() => setToolsExpanded((v) => !v)}
            className="px-3 py-1.5 flex items-center gap-2 text-[12.5px] font-medium text-[var(--rok-text-primary)] cursor-pointer"
          >
            {runningCount > 0 ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--rok-blue-accent)]" />
            ) : errorCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--rok-danger)]" />
            ) : (
              <Wrench className="w-3.5 h-3.5 text-[var(--rok-text-secondary)]" />
            )}
            <span>
              {item.calls.length === 1
                ? item.calls[0]!.call.name ?? item.calls[0]!.call.toolName ?? 'Tool'
                : bi(`${item.calls.length} 次工具调用`, `${item.calls.length} tool calls`, lang)}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--rok-text-muted)] transition-transform ${
                toolsExpanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {toolsExpanded && (
            <div className="border-t border-[var(--rok-border)] divide-y divide-[var(--rok-border)]">
              {item.calls.map(({ call, result }) => {
                const name = call.name ?? call.toolName ?? call.title ?? 'tool';
                const hasErr = result?.isError || call.status === 'error';
                const isRun = !result && (call.status === 'running' || call.status === 'pending');
                const shotUrl = extractToolScreenshotUrl(result);
                return (
                  <div key={call.id}>
                    <button
                      type="button"
                      data-testid={`tool-row-${call.id}`}
                      onClick={() => onOpenToolDrawer(call, result)}
                      className="w-full px-3 py-1.5 flex items-center justify-between gap-3 text-left text-[12.5px] hover:bg-[var(--rok-bg-surface-2)] cursor-pointer"
                    >
                      <span className="font-mono truncate">{name}</span>
                      <span className="flex items-center gap-1 shrink-0 text-[11px] text-[var(--rok-text-muted)]">
                        {isRun ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : hasErr ? (
                          <XCircle className="w-3 h-3 text-[var(--rok-danger)]" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3 text-[var(--rok-success)]" />
                        )}
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    </button>
                    {shotUrl && (
                      <div className="px-3 pb-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            openLightbox([{ id: `tool-${call.id}`, src: shotUrl, name: `${name}.png` }], 0)
                          }
                          className="block rounded-[10px] overflow-hidden border border-[var(--rok-border)] cursor-zoom-in"
                        >
                          <img src={shotUrl} alt={name} className="max-h-44 object-contain" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {/* Always surface CUA screenshot thumbnail inline even when tool pill is collapsed */}
        {!toolsExpanded &&
          item.calls
            .map(({ call, result }) => ({ call, url: extractToolScreenshotUrl(result) }))
            .filter((x): x is { call: ToolCallTranscriptEntry; url: string } => Boolean(x.url))
            .map(({ call, url }) => (
              <button
                key={`inline-${call.id}`}
                type="button"
                data-testid={`tool-screenshot-${call.id}`}
                onClick={() =>
                  openLightbox(
                    [{ id: `tool-${call.id}`, src: url, name: `${call.name ?? 'screenshot'}.png` }],
                    0,
                  )
                }
                className="mt-1.5 block rounded-[12px] overflow-hidden border border-[var(--rok-border)] cursor-zoom-in"
              >
                <img src={url} alt={call.name ?? 'Screenshot'} className="max-h-52 object-contain" />
              </button>
            ))}
      </div>
    );
  }

  const entry = item.entry;

  if (entry.kind === 'reasoning') {
    const r = entry as { content?: string; text?: string; isStreaming?: boolean; durationMs?: number };
    const text = r.content ?? r.text ?? '';
    const secs = r.durationMs ? Math.max(1, Math.round(r.durationMs / 1000)) : null;
    return (
      <div
        data-testid={`reasoning-card-${entry.id}`}
        className={`my-1.5 ${multiSelectMode ? 'opacity-50' : ''}`}
      >
        <div className="inline-block max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden">
          <button
            type="button"
            onClick={() => setThinkingOpen((o) => !o)}
            className="px-3 py-1.5 flex items-center gap-2 text-[12.5px] font-medium text-[var(--rok-text-secondary)] cursor-pointer"
          >
            <Sparkles
              data-testid={`reasoning-sparkles-${entry.id}`}
              className={`w-3.5 h-3.5 text-[var(--rok-blue-accent)] ${r.isStreaming ? 'animate-pulse' : ''}`}
            />
            <span>
              {r.isStreaming
                ? bi('思考中…', 'Thinking…', lang)
                : secs
                  ? bi(`已思考 ${secs}s`, `Thought for ${secs}s`, lang)
                  : bi('思考过程', 'Thinking', lang)}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${thinkingOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {thinkingOpen && (
            <div
              data-testid={`reasoning-body-${entry.id}`}
              className="px-3 py-2 border-t border-[var(--rok-border)] text-[13px] text-[var(--rok-text-secondary)] [&_.rok-prose]:text-[13px] [&_.rok-prose]:leading-[1.55]"
            >
              <MarkdownContent content={text} streaming={Boolean(r.isStreaming)} />
            </div>
          )}
        </div>
      </div>
    );
  }

  if (entry.kind === 'approval') {
    return <ApprovalCard agentId={agentId} entry={entry as ApprovalTranscriptEntry} />;
  }

  if (entry.kind === 'form') {
    return <InteractiveFormCard agentId={agentId} entry={entry as FormTranscriptEntry} />;
  }

  if (entry.kind === 'handoff') {
    const h = entry as HandoffTranscriptEntry;
    const isResolved = Boolean(h.resolved || h.status === 'resolved');
    const handleTakeOver = () => {
      if (onOpenDetailTab) {
        onOpenDetailTab('computer');
      } else {
        openComputerModal(agentId, { initialInteractive: true });
      }
    };
    return (
      <div
        data-testid={`handoff-card-${entry.id}`}
        className="my-2 p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)] flex items-center justify-center shrink-0">
            <Monitor className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold">
                {bi('请求接管电脑', 'Computer takeover requested', lang)}
              </span>
              {isResolved && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]">
                  {bi('已结束', 'Resolved', lang)}
                </span>
              )}
            </div>
            <div className="text-[12.5px] text-[var(--rok-text-secondary)] line-clamp-2">
              {h.reason || bi('点击右侧「接管电脑」即可查看并操作实时桌面', 'Click "Take over" to open the live desktop view', lang)}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid={`handoff-takeover-${entry.id}`}
          onClick={handleTakeOver}
          className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12.5px] font-semibold shrink-0 cursor-pointer hover:opacity-90"
        >
          {isResolved ? bi('查看桌面', 'Open VNC', lang) : bi('接管电脑', 'Take over', lang)}
        </button>
      </div>
    );
  }

  if (entry.kind === 'subagent') {
    const sub = entry as SubagentTranscriptEntry;
    const isRunningSub = sub.status === 'running';
    const isErrorSub = sub.status === 'error' || sub.status === 'failed' || sub.status === 'cancelled';
    const statusLabel =
      sub.status === 'running'
        ? bi('运行中', 'Running', lang)
        : sub.status === 'done' || sub.status === 'completed'
          ? bi('已完成', 'Done', lang)
          : sub.status === 'cancelled'
            ? bi('已取消', 'Cancelled', lang)
            : bi('失败', 'Failed', lang);
    const peerTarget: AgentExchangeTarget = {
      agentId,
      peerAgentId: sub.subagentId || sub.workId,
      peerName: sub.name || sub.title,
    };

    return (
      <>
        <div data-testid={`subagent-card-${entry.id}`} className="my-1.5">
          <div className="inline-block max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden">
            <div className="px-3 py-1.5 flex items-center gap-2 text-[12.5px] font-medium">
              <button
                type="button"
                data-testid={`subagent-open-exchange-${entry.id}`}
                onClick={() => setExchangeTarget(peerTarget)}
                className="flex items-center gap-2 min-w-0 text-left hover:opacity-80 cursor-pointer transition"
              >
                <Bot className="w-3.5 h-3.5 text-[var(--rok-blue-accent)] shrink-0" />
                <span className="truncate">{sub.name || sub.title}</span>
                <span
                  data-testid={`subagent-status-${entry.id}`}
                  className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-card)] text-[var(--rok-text-muted)] shrink-0"
                >
                  {isRunningSub ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[var(--rok-blue-accent)]" />
                  ) : isErrorSub ? (
                    <XCircle className="w-3 h-3 text-[var(--rok-danger)]" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3 text-[var(--rok-success)]" />
                  )}
                  <span>{statusLabel}</span>
                </span>
              </button>
              {sub.summary && (
                <button
                  type="button"
                  data-testid={`subagent-expand-${entry.id}`}
                  onClick={() => setSubagentOpen((o) => !o)}
                  aria-expanded={subagentOpen}
                  aria-label={bi('展开摘要', 'Toggle summary', lang)}
                  className="w-5 h-5 rounded-full hover:bg-[var(--rok-bg-card)] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${subagentOpen ? 'rotate-180' : ''}`}
                  />
                </button>
              )}
            </div>
            {sub.summary && (
              <div className="rok-collapse-grid" data-open={subagentOpen ? 'true' : 'false'}>
                <div className="rok-collapse-grid-inner">
                  <div className="px-3 py-2 border-t border-[var(--rok-border)] text-[13px] text-[var(--rok-text-secondary)]">
                    {sub.summary}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <AgentExchangeDrawer
          target={exchangeTarget}
          onClose={() => setExchangeTarget(null)}
        />
      </>
    );
  }

  if (entry.kind === 'context-compaction') {
    return (
      <div
        data-testid={`compaction-divider-${entry.id}`}
        className="my-4 flex items-center gap-3 text-[12px] text-[var(--rok-text-muted)]"
      >
        <div className="flex-1 h-px bg-[var(--rok-border)]" />
        <span>{bi('上下文已压缩', 'Context compacted', lang)}</span>
        <div className="flex-1 h-px bg-[var(--rok-border)]" />
      </div>
    );
  }

  if (entry.kind === 'turn-ended') {
    const te = entry as { error?: string; status?: string };
    if (te.status !== 'error') return null;
    return (
      <div className="my-1.5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] text-[12.5px]">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>{te.error || bi('生成出错', 'Turn failed', lang)}</span>
      </div>
    );
  }

  if (isVoiceCallReceiptEntry(entry)) {
    return (
      <VoiceCallReceiptCard
        agentId={agentId}
        entry={entry}
        isHighlighted={isHighlighted}
        highlightQuery={highlightQuery}
      />
    );
  }

  if (entry.kind === 'tool-result' || entry.kind === 'tool-call') {
    const tr = entry as { name?: string; toolName?: string; content?: string; output?: unknown; result?: unknown };
    const rawStr =
      typeof tr.content === 'string'
        ? tr.content
        : typeof tr.output === 'string'
          ? tr.output
          : JSON.stringify(tr.output ?? tr.result ?? '');
    const parsedExec = tryParseBoxExecPayload(rawStr);
    if (parsedExec) {
      return <RawBoxExecCard payload={parsedExec} label={tr.name ?? tr.toolName ?? 'box_exec'} />;
    }
  }

  // Message, send-message, agent-message, user-attachment
  const deletable = isEntryDeletable(entry);
  const selected = entry.id ? selectedEntryIds.includes(entry.id) : false;
  const isUser =
    entry.kind === 'user-attachment' ||
    (entry.kind === 'message' && (entry as { role?: string }).role === 'user');

  // Extract text content and attachments
  let textContent = '';
  let isStreaming = false;
  const isVoiceMemo = Boolean(
    (entry as { voice_memo?: boolean; voiceMemo?: boolean }).voice_memo ??
      (entry as { voiceMemo?: boolean }).voiceMemo,
  );
  const attachments: Array<{
    kind: string;
    path?: string;
    url?: string;
    name: string;
    mimeType?: string;
    sizeBytes?: number;
    transcript?: string;
    durationMs?: number;
    peaks?: number[];
  }> = [];

  const readPeaks = (raw: unknown): number[] | undefined =>
    Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : undefined;

  if (entry.kind === 'user-attachment') {
    const ua = entry as {
      file_path: string;
      file_name: string;
      mimeType?: string;
      mime_type?: string;
      type?: string;
      url?: string;
      sizeBytes?: number;
      transcript?: string;
      durationMs?: number;
      peaks?: number[];
    };
    const mime = ua.mimeType ?? ua.mime_type ?? '';
    const kind = inferAttachmentKind(ua.file_name, mime);
    attachments.push({
      kind,
      path: ua.file_path,
      url: buildAttachmentStreamUrl(agentId, { path: ua.file_path, url: ua.url }),
      name: ua.file_name,
      mimeType: mime,
      sizeBytes: typeof ua.sizeBytes === 'number' ? ua.sizeBytes : undefined,
      transcript: typeof ua.transcript === 'string' ? ua.transcript : undefined,
      durationMs: typeof ua.durationMs === 'number' && Number.isFinite(ua.durationMs) ? ua.durationMs : undefined,
      peaks: readPeaks(ua.peaks),
    });
  } else if (entry.kind === 'send-message') {
    const sm = entry as {
      streaming?: boolean;
      message?: {
        type?: string;
        content?: string;
        text?: string;
        caption?: string;
        attachments?: Array<Record<string, unknown>>;
      };
    };
    isStreaming = Boolean(sm.streaming);
    textContent = sm.message?.content ?? sm.message?.text ?? sm.message?.caption ?? '';
    if (Array.isArray(sm.message?.attachments)) {
      for (const att of sm.message.attachments) {
        const path = typeof att.path === 'string' ? att.path : undefined;
        const url = typeof att.url === 'string' ? att.url : undefined;
        const name =
          (typeof att.fileName === 'string' ? att.fileName : undefined) ??
          (typeof att.name === 'string' ? att.name : 'file');
        const mime = typeof att.mimeType === 'string' ? att.mimeType : '';
        const k = inferAttachmentKind(name, mime, typeof att.kind === 'string' ? att.kind : undefined);
        attachments.push({
          kind: k,
          path,
          url: buildAttachmentStreamUrl(agentId, { path, url }) || undefined,
          name,
          mimeType: mime,
          sizeBytes: typeof att.sizeBytes === 'number' ? att.sizeBytes : undefined,
          transcript: typeof att.transcript === 'string' ? att.transcript : undefined,
          durationMs:
            typeof att.durationMs === 'number' && Number.isFinite(att.durationMs)
              ? att.durationMs
              : undefined,
          peaks: readPeaks(att.peaks),
        });
      }
    }
  } else {
    const msg = entry as {
      content?: string;
      isStreaming?: boolean;
      attachments?: Array<Record<string, unknown>>;
      images?: Array<Record<string, unknown>>;
    };
    isStreaming = Boolean(msg.isStreaming);
    textContent = msg.content ?? '';
    for (const arr of [msg.attachments, msg.images]) {
      if (!Array.isArray(arr)) continue;
      for (const att of arr) {
        const path = typeof att.path === 'string' ? att.path : undefined;
        const url = typeof att.url === 'string' ? att.url : undefined;
        const name =
          (typeof att.fileName === 'string' ? att.fileName : undefined) ??
          (typeof att.name === 'string' ? att.name : 'attachment');
        const mime = typeof att.mimeType === 'string' ? att.mimeType : '';
        const k = inferAttachmentKind(name, mime, typeof att.kind === 'string' ? att.kind : undefined);
        attachments.push({
          kind: k,
          path,
          url: buildAttachmentStreamUrl(agentId, { path, url }) || undefined,
          name,
          mimeType: mime,
          sizeBytes: typeof att.sizeBytes === 'number' ? att.sizeBytes : undefined,
          transcript: typeof att.transcript === 'string' ? att.transcript : undefined,
          durationMs:
            typeof att.durationMs === 'number' && Number.isFinite(att.durationMs)
              ? att.durationMs
              : undefined,
          peaks: readPeaks(att.peaks),
        });
      }
    }
  }

  const replyToId = (entry as { replyTo?: string }).replyTo;
  const quotedTarget = replyToId ? allEntries.find((e) => e.id === replyToId) : undefined;
  const quotedExcerpt = quotedTarget
    ? ((quotedTarget as { content?: string }).content ??
      (quotedTarget as { message?: { content?: string } }).message?.content ??
      '')
    : '';

  const rawAuthor = entry as {
    author?: { id?: string; name?: string };
    authorId?: string;
    senderId?: string;
    senderName?: string;
    authorName?: string;
  };
  const authorId = rawAuthor.author?.id || rawAuthor.authorId || rawAuthor.senderId;
  const matchedAuthor = agents.find(
    (a) =>
      (authorId && a.id === authorId) ||
      (rawAuthor.author?.name && a.name === rawAuthor.author.name) ||
      (rawAuthor.senderName && a.name === rawAuthor.senderName) ||
      (rawAuthor.authorName && a.name === rawAuthor.authorName),
  );
  const currentAgent = agents.find((a) => a.id === agentId);
  const senderLabel =
    rawAuthor.author?.name ||
    rawAuthor.senderName ||
    rawAuthor.authorName ||
    matchedAuthor?.name;
  const showGroupSpeaker = !isUser && Boolean(showAuthorHeader || isGroup) && Boolean(senderLabel);

  // Resolve Bot color for Group Chat per-author hue & botColorInChat accent
  const speakerColorTarget = matchedAuthor ?? (!isGroup ? currentAgent : undefined);
  const speakerColorId = matchedAuthor?.id ?? authorId ?? senderLabel ?? agentId;
  const botColorHex = !isUser
    ? resolveAvatarColorHex(
        (speakerColorTarget as { avatarColor?: string } | undefined)?.avatarColor,
        speakerColorId,
      )
    : undefined;
  const isEdited = Boolean((entry as { editedAtMs?: number }).editedAtMs);
  const previewUrl = !isStreaming ? extractFirstPreviewableUrl(textContent) : null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(textContent);
      pushToast(bi('已复制', 'Copied', lang), 'success');
    } catch {
      // ignore
    }
  };

  const handleQuote = () => {
    if (!entry.id) return;
    setQuote(agentId, {
      entryId: entry.id,
      excerpt: textContent.slice(0, 140) || attachments[0]?.name || '[Message]',
      authorName: senderLabel,
    });
  };

  const handleReadAloud = async () => {
    if (!textContent.trim()) return;
    try {
      await useTtsStore.getState().startReadAloud(agentId, entry.id || 'msg', textContent);
    } catch {
      pushToast(bi('语音合成不可用', 'TTS unavailable', lang), 'warning');
    }
  };

  const handleDownloadFile = async (att: { path?: string; url?: string; name: string; mimeType?: string }) => {
    try {
      const streamBase = buildAttachmentStreamUrl(agentId, att);
      if (streamBase) {
        try {
          const dlUrl = streamBase.includes('/local/attachments/stream')
            ? `${streamBase}&download=1`
            : streamBase;
          const resp = await fetch(dlUrl, { credentials: 'include' });
          if (resp.ok) {
            const bytes = new Uint8Array(await resp.arrayBuffer());
            const ct = resp.headers.get('content-type') || att.mimeType;
            await api.transport.saveFile(att.name, bytes, ct);
            return;
          }
        } catch {
          // fall through to chunked RPC assembly
        }
      }
      if (att.path) {
        const CHUNK_READ = 4 * 1024 * 1024;
        const parts: Uint8Array[] = [];
        let offset = 0;
        let totalSize = Infinity;
        let resolvedMime = att.mimeType;
        while (offset < totalSize) {
          const chunk = await api.readAttachmentChunk(agentId, att.path, offset, CHUNK_READ);
          if (chunk.mime) resolvedMime = chunk.mime;
          totalSize = chunk.totalSize;
          const bin = atob(chunk.bytesBase64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          parts.push(arr);
          if (arr.length === 0) break;
          offset += arr.length;
        }
        const totalBytes = parts.reduce((acc, p) => acc + p.length, 0);
        const merged = new Uint8Array(totalBytes);
        let cursor = 0;
        for (const p of parts) {
          merged.set(p, cursor);
          cursor += p.length;
        }
        await api.transport.saveFile(att.name, merged, resolvedMime);
      } else if (att.url) {
        window.open(api.transport.assetUrl(att.url), '_blank', 'noopener');
      }
    } catch {
      pushToast(bi('下载失败', 'Download failed', lang), 'danger');
    }
  };

  const loadVoiceMemoTranscript = async (att: (typeof attachments)[number]) => {
    const cacheKey = att.path || att.url || att.name;
    const preloaded = att.transcript ?? transcriptCache[cacheKey];
    if (typeof preloaded === 'string' && preloaded.length > 0) {
      setTranscriptModal({ open: true, state: 'ready', transcript: preloaded, att });
      return;
    }

    setTranscriptModal({ open: true, state: 'loading', transcript: '', att });
    const streamUrl = buildAttachmentStreamUrl(agentId, att);
    if (!streamUrl && !att.path) {
      setTranscriptModal({ open: true, state: 'gone', transcript: '', att });
      return;
    }

    try {
      let bytes: Uint8Array | null = null;
      let resolvedMime = att.mimeType || 'audio/webm';

      if (streamUrl) {
        try {
          const resp = await fetch(streamUrl, { credentials: 'include' });
          if (resp.status === 404 || resp.status === 410) {
            setTranscriptModal({ open: true, state: 'gone', transcript: '', att });
            return;
          }
          if (resp.ok) {
            bytes = new Uint8Array(await resp.arrayBuffer());
            resolvedMime = resp.headers.get('content-type') || resolvedMime;
          } else if (!att.path) {
            throw new Error(`HTTP ${resp.status}`);
          }
        } catch (err) {
          if (!att.path) throw err;
        }
      }

      if (!bytes && att.path) {
        const CHUNK_READ = 4 * 1024 * 1024;
        const parts: Uint8Array[] = [];
        let offset = 0;
        let totalSize = Infinity;
        while (offset < totalSize) {
          const chunk = await api.readAttachmentChunk(agentId, att.path, offset, CHUNK_READ);
          if (chunk.mime) resolvedMime = chunk.mime;
          totalSize = chunk.totalSize;
          const bin = atob(chunk.bytesBase64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          parts.push(arr);
          if (arr.length === 0) break;
          offset += arr.length;
        }
        const totalBytes = parts.reduce((acc, p) => acc + p.length, 0);
        bytes = new Uint8Array(totalBytes);
        let cursor = 0;
        for (const p of parts) {
          bytes.set(p, cursor);
          cursor += p.length;
        }
      }

      if (!bytes || bytes.length === 0) {
        setTranscriptModal({ open: true, state: 'gone', transcript: '', att });
        return;
      }

      const b64 = uint8ArrayToBase64(bytes);
      const res = await api.transcribeAudio(b64, resolvedMime);
      const text = res.text ?? '';
      setTranscriptCache((prev) => ({ ...prev, [cacheKey]: text }));
      setTranscriptModal({ open: true, state: 'ready', transcript: text, att });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : '';
      if (status === 404 || status === 410 || /\b(404|410|ENOENT|not found|gone)\b/i.test(msg)) {
        setTranscriptModal({ open: true, state: 'gone', transcript: '', att });
      } else {
        setTranscriptModal({
          open: true,
          state: 'failed',
          transcript: '',
          error: msg || undefined,
          att,
        });
      }
    }
  };

  const openMenuFromButton = (e: React.MouseEvent<HTMLElement>, reactionsOnly = false) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setContextMenu({
      anchor: { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height },
      align: isUser ? 'end' : 'start',
      reactionsOnly,
    });
  };

  const reactionPills = getReactionPills(entry, activeUserId);
  const canReact = Boolean(entry.id);
  const handleReact = (emoji: string) => {
    if (entry.id) void toggleReaction(agentId, entry.id, emoji);
  };

  // Retry: resend this user prompt, or (for Bot replies) the user prompt that preceded it.
  const retryPrompt = (() => {
    if (isUser) return textContent.trim();
    const idx = entry.id ? allEntries.findIndex((e) => e.id === entry.id) : -1;
    for (let i = idx - 1; i >= 0; i -= 1) {
      const cand = allEntries[i]!;
      const ck = cand.kind as string;
      const role = (cand as { role?: string }).role;
      if (ck === 'user-attachment' || (ck === 'message' && role === 'user')) {
        const c = cand as { content?: string; text?: string };
        const t = (c.content ?? c.text ?? '').trim();
        if (t) return t;
      }
    }
    return '';
  })();

  const canEdit = isUser && entry.kind === 'message' && Boolean(entry.id);
  const canRegenerate = !isUser && Boolean(entry.id);
  const canBranch = Boolean(entry.id);

  const handleSaveEdit = async (rerun: boolean) => {
    const next = editDraft.trim();
    if (!entry.id || !next || editBusy) return;
    setEditBusy(true);
    try {
      await editMessage(agentId, entry.id, next, rerun);
      setEditing(false);
    } finally {
      setEditBusy(false);
    }
  };

  const menuActions: MessagePopoverAction[] = [
    {
      id: 'copy',
      label: bi('复制', 'Copy', lang),
      icon: <Copy className="w-4 h-4" />,
      onSelect: () => void handleCopy(),
    },
    ...(deletable
      ? [
          {
            id: 'quote',
            label: bi('引用', 'Quote', lang),
            icon: <Reply className="w-4 h-4" />,
            onSelect: handleQuote,
          },
        ]
      : []),
    ...(canEdit
      ? [
          {
            id: 'edit',
            label: bi('编辑', 'Edit', lang),
            icon: <Pencil className="w-4 h-4" />,
            onSelect: () => {
              setEditDraft(textContent);
              setEditing(true);
            },
          },
        ]
      : []),
    ...(canRegenerate
      ? [
          {
            id: 'regenerate',
            label: bi('重新生成', 'Regenerate', lang),
            icon: <RefreshCw className="w-4 h-4" />,
            onSelect: () => void regenerateMessage(agentId, entry.id!),
          },
        ]
      : []),
    ...(canBranch
      ? [
          {
            id: 'branch',
            label: bi('从此分支', 'Branch from here', lang),
            icon: <GitBranch className="w-4 h-4" />,
            onSelect: () => void branchConversation(agentId, entry.id!),
          },
        ]
      : []),
    ...(textContent.trim()
      ? [
          {
            id: 'speak',
            label: bi('朗读', 'Read aloud', lang),
            icon: <Volume2 className="w-4 h-4" />,
            onSelect: () => void handleReadAloud(),
          },
          {
            id: 'fullscreen',
            label: bi('全屏阅读', 'Open full screen', lang),
            icon: <Maximize2 className="w-4 h-4" />,
            onSelect: () => setFullscreenReaderOpen(true),
          },
        ]
      : []),
    ...(entry.id
      ? [
          {
            id: 'mark-unread',
            label: bi('标为未读', 'Mark as unread', lang),
            icon: <MailCheck className="w-4 h-4" />,
            onSelect: () => markAsUnreadFromEntry(agentId, entry.id!),
          },
        ]
      : []),
    ...(deletable && entry.id
      ? [
          {
            id: 'select',
            label: bi('多选', 'Select', lang),
            icon: <SquareCheck className="w-4 h-4" />,
            onSelect: () => enterMultiSelect(entry.id!),
          },
        ]
      : []),
    ...(retryPrompt && isUser
      ? [
          {
            id: 'retry',
            label: bi('重试', 'Retry', lang),
            icon: <RotateCcw className="w-4 h-4" />,
            onSelect: () => void retryMessage(agentId, retryPrompt),
          },
        ]
      : []),
    ...(deletable && entry.id
      ? [
          {
            id: 'delete',
            label: bi('删除', 'Delete', lang),
            icon: <Trash2 className="w-4 h-4" />,
            danger: true,
            dividerBefore: true,
            onSelect: () => setConfirmDeleteOpen(true),
          },
        ]
      : []),
  ];

  const imageAtts = attachments.filter((a) => a.kind === 'image');
  const otherAtts = attachments.filter((a) => a.kind !== 'image');
  const hasUserTextBubble = Boolean(editing || textContent);

  const rawInterBot = entry as { fromAgent?: unknown; toAgent?: unknown };
  const fromRef = resolvePeerRef(rawInterBot.fromAgent);
  const toRef = resolvePeerRef(rawInterBot.toAgent);
  const interBotAttr = fromRef
    ? { direction: 'from' as const, peer: fromRef }
    : toRef
      ? { direction: 'to' as const, peer: toRef }
      : null;
  const interBotPeerAgent = interBotAttr
    ? agents.find(
        (a) =>
          (interBotAttr.peer.id && a.id === interBotAttr.peer.id) ||
          (interBotAttr.peer.name && a.name === interBotAttr.peer.name),
      )
    : undefined;
  const interBotPeerId =
    interBotPeerAgent?.id ?? interBotAttr?.peer.id ?? interBotAttr?.peer.name ?? '';
  const interBotPeerName =
    interBotPeerAgent?.name ?? interBotAttr?.peer.name ?? interBotAttr?.peer.id ?? '';

  // 5-min asymmetric sender-edge bubble corners (20px outer / 8px tucked inner)
  const bubbleCornersClass = isUser
    ? groupedWithPrev && groupedWithNext
      ? 'rounded-[20px] rounded-tr-[8px] rounded-br-[8px]'
      : !groupedWithPrev && groupedWithNext
        ? 'rounded-[20px] rounded-br-[8px]'
        : groupedWithPrev && !groupedWithNext
          ? 'rounded-[20px] rounded-tr-[8px]'
          : 'rounded-[20px]'
    : groupedWithPrev && groupedWithNext
      ? 'rounded-[20px] rounded-tl-[8px] rounded-bl-[8px]'
      : !groupedWithPrev && groupedWithNext
        ? 'rounded-[20px] rounded-bl-[8px]'
        : groupedWithPrev && !groupedWithNext
          ? 'rounded-[20px] rounded-tl-[8px]'
          : 'rounded-[20px]';

  const parsedExecPayload =
    !isUser && !isStreaming && textContent ? tryParseBoxExecPayload(textContent) : null;
  const markdownSegments =
    !isUser && !editing && textContent && !parsedExecPayload && !isStreaming
      ? splitMarkdownTableSegments(textContent)
      : null;

  const isInsideHorizScroll = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('.rok-table-wrap, pre, input, textarea, select'));
  };

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (multiSelectMode || editing || e.button !== 0 || isInsideHorizScroll(e.target)) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, locked: null };
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
    }
    if (start.locked !== 'h') return;
    setIsSwiping(true);
    if (dx < 0) {
      setSwipeX(-computeDampedLeftPeek(-dx));
    } else if (deletable) {
      setSwipeX(Math.min(54, dx * 0.72));
    }
  };

  const handleRowPointerEnd = () => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.locked !== 'h') {
      setIsSwiping(false);
      return;
    }
    if (swipeX >= 34 && deletable) {
      handleQuote();
    }
    setIsSwiping(false);
    setSwipeX(0);
  };

  const handleRowWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (multiSelectMode || editing || isInsideHorizScroll(e.target)) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 3) return;
    // Trackpad swipe-left (deltaX > 0) reveals timestamp on the right
    if (e.deltaX > 0) {
      setIsSwiping(true);
      setSwipeX((cur) => {
        const nextRaw = Math.max(0, -cur + e.deltaX * 0.65);
        return -computeDampedLeftPeek(nextRaw);
      });
      if (wheelResetTimerRef.current) clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = setTimeout(() => {
        setIsSwiping(false);
        setSwipeX(0);
      }, 220);
    }
  };

  const renderImagesBlock = (spacingClass: string) =>
    imageAtts.length > 0 ? (
      <div
        data-testid={isUser ? 'user-images-block' : 'after-bubble-images'}
        className={
          imageAtts.length >= 3
            ? spacingClass
            : `grid gap-1.5 ${imageAtts.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} ${spacingClass}`
        }
      >
        {imageAtts.length >= 3 ? (
          <ImageFanPile
            agentId={agentId}
            images={imageAtts}
            onOpenIndex={(index, resolvedUrls) => {
              const items: LightboxImageItem[] = imageAtts.map((img, i) => ({
                id: `${entry.id ?? 'img'}-${i}`,
                src: resolvedUrls[i] || (img.url ? api.transport.assetUrl(img.url) : ''),
                name: img.name,
                path: img.path,
              }));
              openLightbox(items, index);
            }}
          />
        ) : (
          imageAtts.map((img, i) => (
            <AttachmentImage
              key={`${img.path ?? img.url ?? img.name}-${i}`}
              agentId={agentId}
              path={img.path}
              src={img.url ? api.transport.assetUrl(img.url) : undefined}
              name={img.name}
              onClick={(resolvedSrc) => {
                const idx = allImages.findIndex(
                  (x) => (img.path && x.path === img.path) || x.name === img.name,
                );
                const items =
                  allImages.length > 0
                    ? allImages.map((x, j) =>
                        j === idx && resolvedSrc ? { ...x, src: resolvedSrc } : x,
                      )
                    : [{ id: String(i), src: resolvedSrc, name: img.name, path: img.path }];
                openLightbox(items, Math.max(0, idx));
              }}
            />
          ))
        )}
      </div>
    ) : null;

  const renderOtherAttachmentsBlock = () => (
    <>
      {otherAtts.map((att, idx) => {
        const streamUrl = buildAttachmentStreamUrl(agentId, att);
        if (isVoiceMemo && att.kind !== 'video') {
          const cacheKey = att.path || att.url || att.name;
          const cachedTranscript = att.transcript ?? transcriptCache[cacheKey];
          return (
            <AudioWaveformBubble
              key={idx}
              src={streamUrl}
              name={att.name}
              isUser={isUser}
              durationMs={att.durationMs}
              peaks={att.peaks}
              voiceMemo
              transcript={cachedTranscript}
              lang={lang}
              onOpenTranscript={() => void loadVoiceMemoTranscript(att)}
              onDownload={streamUrl || att.path ? () => void handleDownloadFile(att) : undefined}
            />
          );
        }
        if (att.kind === 'audio') {
          const cacheKey = att.path || att.url || att.name;
          const cachedTranscript = att.transcript ?? transcriptCache[cacheKey];
          return (
            <FileAttachmentCard
              key={idx}
              name={att.name}
              mimeType={att.mimeType}
              sizeBytes={att.sizeBytes}
              durationMs={att.durationMs}
              lang={lang}
              onOpen={() =>
                setAudioNowPlayingAtt({
                  src: streamUrl,
                  name: att.name,
                  path: att.path,
                  url: att.url,
                  mimeType: att.mimeType,
                  durationMs: att.durationMs,
                  peaks: att.peaks,
                  transcript: cachedTranscript,
                })
              }
              onDownload={streamUrl || att.path ? () => void handleDownloadFile(att) : undefined}
            />
          );
        }
        if (att.kind === 'video' && streamUrl) {
          const posterUrl = (att as { posterUrl?: string; thumbnailUrl?: string }).posterUrl
            ?? (att as { thumbnailUrl?: string }).thumbnailUrl;
          const videoSrc = !posterUrl && !streamUrl.includes('#') ? `${streamUrl}#t=0.1` : streamUrl;
          return (
            <div
              key={idx}
              data-testid="video-attachment-card"
              className="rounded-[14px] overflow-hidden border border-[var(--rok-border)] bg-black/95 max-w-[320px] shadow-xs"
            >
              <video
                controls
                playsInline
                preload="metadata"
                poster={posterUrl}
                src={videoSrc}
                className="max-w-full max-h-[288px] w-full object-contain block bg-black"
              />
            </div>
          );
        }
        const docPreviewKind = detectDocumentPreviewKind(att.name, att.mimeType);
        return (
          <FileAttachmentCard
            key={idx}
            name={att.name}
            mimeType={att.mimeType}
            sizeBytes={att.sizeBytes}
            lang={lang}
            onOpen={() => {
              if (docPreviewKind) {
                setDocPreviewAtt({
                  name: att.name,
                  mimeType: att.mimeType,
                  path: att.path,
                  url: att.url,
                  streamUrl: streamUrl || undefined,
                });
              } else {
                void handleDownloadFile(att);
              }
            }}
            onDownload={() => void handleDownloadFile(att)}
          />
        );
      })}
    </>
  );

  const replySwipeProgress = swipeX > 0 ? Math.min(1, swipeX / 34) : 0;
  const timestampPeekPx = swipeX < 0 ? Math.abs(swipeX) : 0;

  return (
    <div
      data-testid={`transcript-entry-${entry.id}`}
      data-highlighted={isHighlighted ? 'true' : undefined}
      data-enter={enterAnimation}
      onClick={() => {
        if (multiSelectMode && deletable && entry.id) {
          toggleSelectEntry(entry.id);
        }
      }}
      onContextMenu={(e) => {
        if (multiSelectMode) return;
        e.preventDefault();
        setContextMenu({ anchor: pointAnchor(e.clientX, e.clientY), align: 'start' });
      }}
      onPointerDown={handleRowPointerDown}
      onPointerMove={handleRowPointerMove}
      onPointerUp={handleRowPointerEnd}
      onPointerCancel={handleRowPointerEnd}
      onWheel={handleRowWheel}
      style={isHighlighted ? { transformOrigin: isUser ? '100% 50%' : '0% 50%' } : undefined}
      className={`group relative overflow-x-clip flex flex-col ${
        groupedWithPrev ? 'mt-2 mb-0' : 'mt-3 mb-0'
      } rounded-[16px] transition-colors ${multiSelectMode && !deletable ? 'opacity-45' : ''} ${
        isHighlighted
          ? 'ring-2 ring-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/8 px-1.5 py-1 rok-anchor-highlight'
          : ''
      }`}
    >
      {/* Centered inter-bot attribution pill: 消息来自 [xs avatar Bot] / 联系了 [xs avatar Bot] */}
      {interBotAttr && interBotPeerName && (
        <div className="flex justify-center mb-2">
          <button
            type="button"
            data-testid={`interbot-pill-${interBotAttr.direction}-${entry.id}`}
            onClick={(e) => {
              e.stopPropagation();
              setExchangeTarget({
                agentId,
                peerAgentId: interBotPeerId,
                peerName: interBotPeerName,
              });
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--rok-bg-surface-2)]/90 border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)] text-[12px] text-[var(--rok-text-secondary)] cursor-pointer transition"
          >
            <span>
              {interBotAttr.direction === 'from'
                ? bi('消息来自', 'Message from', lang)
                : bi('联系了', 'Contacted', lang)}
            </span>
            <RokBotLivingAvatar
              id={interBotPeerId || interBotPeerName}
              name={interBotPeerName}
              avatarStyle={(interBotPeerAgent as { avatarStyle?: string } | undefined)?.avatarStyle}
              avatarShape={(interBotPeerAgent as { avatarShape?: string } | undefined)?.avatarShape}
              avatarColor={(interBotPeerAgent as { avatarColor?: string } | undefined)?.avatarColor}
              avatarUrl={interBotPeerAgent?.avatarUrl}
              avatarDataUrl={interBotPeerAgent?.avatarDataUrl}
              size={16}
            />
            <span className="font-semibold text-[var(--rok-text-primary)]">
              {interBotPeerName}
            </span>
          </button>
        </div>
      )}

      {/* Right-swipe reply cue */}
      {replySwipeProgress > 0 && (
        <div
          aria-hidden="true"
          style={{
            opacity: replySwipeProgress,
            transform: `translateY(-50%) scale(${0.4 + 0.6 * replySwipeProgress})`,
          }}
          className="pointer-events-none absolute left-1 top-1/2 w-7 h-7 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-xs flex items-center justify-center text-[var(--rok-blue-accent)]"
        >
          <Reply className="w-3.5 h-3.5" />
        </div>
      )}

      {/* Swipe-left right-margin timestamp peek */}
      {entry.timestampMs && (
        <div
          data-testid="row-timestamp-peek"
          aria-hidden={timestampPeekPx < 8}
          style={{
            opacity: Math.min(1, timestampPeekPx / 36),
            transition: isSwiping ? 'none' : 'opacity 435ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[11.5px] text-[var(--rok-text-muted)] tabular-nums select-none"
        >
          {formatExactClock(entry.timestampMs, timeZone)}
        </div>
      )}

      <div
        style={{
          transform: swipeX !== 0 ? `translateX(${swipeX}px)` : undefined,
          transition: isSwiping ? 'none' : 'transform 435ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className={`flex items-end gap-2 w-full ${
          isUser ? 'justify-end' : 'justify-start'
        }`}
      >
      {multiSelectMode && (
        <button
          type="button"
          disabled={!deletable}
          onClick={(e) => {
            e.stopPropagation();
            if (deletable && entry.id) toggleSelectEntry(entry.id);
          }}
          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 mb-2 ${
            selected
              ? 'bg-[var(--rok-blue-accent)] border-[var(--rok-blue-accent)] text-white'
              : 'border-[var(--rok-border)] bg-[var(--rok-bg-card)]'
          }`}
        >
          {selected && <Check className="w-3 h-3" />}
        </button>
      )}

      <div
        className={`flex w-full min-w-0 items-center gap-1.5 ${
          isUser ? 'justify-end' : 'justify-start'
        }`}
      >
        {/* Desktop hover toolbar (left of user bubble): borderless [⋯] [↩] [😊] */}
        {isUser && !multiSelectMode && (
          <div className="hidden sm:flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => openMenuFromButton(e, false)}
              aria-label="More"
              className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {deletable && (
              <button
                type="button"
                onClick={handleQuote}
                aria-label="Quote"
                className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Reply className="w-4 h-4" />
              </button>
            )}
            {canReact && (
              <button
                type="button"
                data-testid="msg-react-btn"
                onClick={(e) => openMenuFromButton(e, true)}
                aria-label="React"
                className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Smile className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {showGroupSpeaker && senderLabel && (
          <div
            data-testid={`group-speaker-avatar-${matchedAuthor?.id ?? authorId ?? senderLabel}`}
            className="self-end mb-1 shrink-0"
          >
            <RokBotLivingAvatar
              id={matchedAuthor?.id ?? authorId ?? senderLabel}
              name={senderLabel}
              avatarStyle={(matchedAuthor as { avatarStyle?: string } | undefined)?.avatarStyle}
              avatarShape={(matchedAuthor as { avatarShape?: string } | undefined)?.avatarShape}
              avatarColor={(matchedAuthor as { avatarColor?: string } | undefined)?.avatarColor}
              avatarUrl={matchedAuthor?.avatarUrl}
              avatarDataUrl={matchedAuthor?.avatarDataUrl}
              size={24}
            />
          </div>
        )}

        <div
          className={`flex flex-col min-w-0 ${
            isUser ? 'items-end gap-1.5 max-w-[78%]' : 'items-start max-w-[86%]'
          }`}
        >
          {showGroupSpeaker && senderLabel && (
            <div
              data-testid="group-speaker-header"
              className="flex items-center gap-1.5 mb-1 px-1"
            >
              <span
                data-testid="group-speaker-name"
                style={
                  effectiveBotColorInChat && botColorHex ? { color: botColorHex } : undefined
                }
                className="text-[12px] font-semibold text-[var(--rok-text-secondary)]"
              >
                {senderLabel}
              </span>
            </div>
          )}

          {isUser && renderImagesBlock('mb-1')}
          {isUser && otherAtts.length > 0 && renderOtherAttachmentsBlock()}

          {/* ReplyQuote OUTSIDE above bubble */}
          {quotedTarget && (
            <button
              type="button"
              data-testid={`reply-quote-${entry.id}`}
              onClick={() => replyToId && onJumpToEntry?.(replyToId)}
              style={
                !isUser && effectiveBotColorInChat && botColorHex
                  ? { borderLeftColor: botColorHex }
                  : undefined
              }
              className="mb-1 max-w-[252px] text-left pl-2.5 pr-2 py-1 rounded-[10px] bg-[var(--rok-bg-surface-2)]/75 border-l-2 border-[var(--rok-blue-accent)] text-[12px] text-[var(--rok-text-secondary)] line-clamp-2 cursor-pointer hover:bg-[var(--rok-bg-surface-2)] transition"
            >
              {quotedExcerpt || '[Message]'}
            </button>
          )}

          {isUser ? (
            hasUserTextBubble && (
              <div
                className={`max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)]`}
              >
                {editing ? (
                  <div data-testid={`edit-message-form-${entry.id}`} className="space-y-2 min-w-[240px]">
                    <textarea
                      data-testid={`edit-message-input-${entry.id}`}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditing(false);
                        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveEdit(true);
                        }
                      }}
                      className="w-full p-2 rounded-[10px] bg-white/15 text-inherit text-[14.5px] leading-[1.45] outline-none resize-y border border-white/25"
                    />
                    <div className="flex items-center justify-end gap-1.5 text-[12px]">
                      <button
                        type="button"
                        data-testid={`edit-message-cancel-${entry.id}`}
                        disabled={editBusy}
                        onClick={() => setEditing(false)}
                        className="h-7 px-2.5 rounded-full bg-white/15 hover:bg-white/25 cursor-pointer"
                      >
                        {bi('取消', 'Cancel', lang)}
                      </button>
                      <button
                        type="button"
                        data-testid={`edit-message-save-only-${entry.id}`}
                        disabled={editBusy || !editDraft.trim()}
                        onClick={() => void handleSaveEdit(false)}
                        className="h-7 px-2.5 rounded-full bg-white/20 hover:bg-white/30 cursor-pointer disabled:opacity-40"
                      >
                        {bi('仅保存', 'Save', lang)}
                      </button>
                      <button
                        type="button"
                        data-testid={`edit-message-save-rerun-${entry.id}`}
                        disabled={editBusy || !editDraft.trim()}
                        onClick={() => void handleSaveEdit(true)}
                        className="h-7 px-3 rounded-full bg-white text-black font-semibold hover:opacity-90 cursor-pointer disabled:opacity-40"
                      >
                        {bi('保存并重新生成', 'Save & Rerun', lang)}
                      </button>
                    </div>
                  </div>
                ) : (
                  textContent && (
                    <div className="text-[17px] leading-[24px] tracking-[0.01em] whitespace-pre-wrap break-words">
                      <UserTextWithMentions text={textContent} highlightQuery={highlightQuery} />
                    </div>
                  )
                )}
                {isEdited && !editing && (
                  <div className="mt-1 text-[10.5px] opacity-65 text-right">
                    {bi('已编辑', 'edited', lang)}
                  </div>
                )}
              </div>
            )
          ) : (
            <>
              {otherAtts.length > 0 && (
                <div className="mb-1.5 space-y-1.5">{renderOtherAttachmentsBlock()}</div>
              )}

              {editing ? (
                <div
                  className={`max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--rok-assistant-bubble)] text-[var(--rok-assistant-bubble-text)]`}
                >
                  <div data-testid={`edit-message-form-${entry.id}`} className="space-y-2 min-w-[240px]">
                    <textarea
                      data-testid={`edit-message-input-${entry.id}`}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={3}
                      autoFocus
                      className="w-full p-2 rounded-[10px] bg-black/5 dark:bg-white/10 text-inherit text-[14.5px] leading-[1.45] outline-none resize-y border border-[var(--rok-border)]"
                    />
                    <div className="flex items-center justify-end gap-1.5 text-[12px]">
                      <button
                        type="button"
                        data-testid={`edit-message-cancel-${entry.id}`}
                        disabled={editBusy}
                        onClick={() => setEditing(false)}
                        className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] cursor-pointer"
                      >
                        {bi('取消', 'Cancel', lang)}
                      </button>
                      <button
                        type="button"
                        data-testid={`edit-message-save-only-${entry.id}`}
                        disabled={editBusy || !editDraft.trim()}
                        onClick={() => void handleSaveEdit(false)}
                        className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] cursor-pointer disabled:opacity-40"
                      >
                        {bi('仅保存', 'Save', lang)}
                      </button>
                      <button
                        type="button"
                        data-testid={`edit-message-save-rerun-${entry.id}`}
                        disabled={editBusy || !editDraft.trim()}
                        onClick={() => void handleSaveEdit(true)}
                        className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        {bi('保存并重新生成', 'Save & Rerun', lang)}
                      </button>
                    </div>
                  </div>
                </div>
              ) : parsedExecPayload ? (
                <RawBoxExecCard payload={parsedExecPayload} />
              ) : markdownSegments && markdownSegments.length > 0 ? (
                <div className="max-w-full min-w-0 space-y-1.5">
                  {markdownSegments.map((seg, segIdx) =>
                    seg.type === 'table' ? (
                      <MarkdownContent
                        key={`tbl-${segIdx}`}
                        content={seg.content}
                        highlightQuery={highlightQuery}
                      />
                    ) : (
                      <div
                        key={`md-${segIdx}`}
                        data-bot-color={effectiveBotColorInChat ? botColorHex : undefined}
                        style={
                          effectiveBotColorInChat && botColorHex
                            ? {
                                borderWidth: 1,
                                borderStyle: 'solid',
                                borderColor: `color-mix(in srgb, ${botColorHex} 24%, transparent)`,
                              }
                            : undefined
                        }
                        className={`max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--rok-assistant-bubble)] text-[var(--rok-assistant-bubble-text)]`}
                      >
                        <MarkdownContent
                          content={seg.content}
                          highlightQuery={highlightQuery}
                        />
                        {isEdited && segIdx === markdownSegments.length - 1 && (
                          <div className="mt-1 text-[10.5px] opacity-65 text-right">
                            {bi('已编辑', 'edited', lang)}
                          </div>
                        )}
                      </div>
                    ),
                  )}
                </div>
              ) : (
                textContent && (
                  <StreamingHeightBubble
                    streaming={isStreaming}
                    data-bot-color={effectiveBotColorInChat ? botColorHex : undefined}
                    style={
                      effectiveBotColorInChat && botColorHex
                        ? {
                            borderWidth: 1,
                            borderStyle: 'solid',
                            borderColor: `color-mix(in srgb, ${botColorHex} 24%, transparent)`,
                          }
                        : undefined
                    }
                    className={`max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--rok-assistant-bubble)] text-[var(--rok-assistant-bubble-text)]`}
                  >
                    <MarkdownContent
                      content={textContent}
                      streaming={isStreaming}
                      highlightQuery={highlightQuery}
                    />
                    {isEdited && (
                      <div className="mt-1 text-[10.5px] opacity-65 text-right">
                        {bi('已编辑', 'edited', lang)}
                      </div>
                    )}
                  </StreamingHeightBubble>
                )
              )}

              {/* AfterBubbleImages OUTSIDE below assistant bubble */}
              {renderImagesBlock('mt-1.5')}
            </>
          )}
          {previewUrl && !editing && <LinkPreviewCard url={previewUrl} />}
          <ReactionPills
            pills={reactionPills}
            onToggle={handleReact}
            align={isUser ? 'end' : 'start'}
          />
        </div>

        {/* Desktop hover toolbar (right of assistant bubble): borderless [😊] [↩] [⋯] */}
        {!isUser && !multiSelectMode && (
          <div className="hidden sm:flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {canReact && (
              <button
                type="button"
                data-testid="msg-react-btn"
                onClick={(e) => openMenuFromButton(e, true)}
                aria-label="React"
                className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Smile className="w-4 h-4" />
              </button>
            )}
            {deletable && (
              <button
                type="button"
                onClick={handleQuote}
                aria-label="Quote"
                className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Reply className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => openMenuFromButton(e, false)}
              aria-label="More"
              className="w-6 h-6 flex items-center justify-center text-[#8e8e93] hover:text-[#1c1c1c] dark:hover:text-white transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
      </div>

      {/* Inter-Bot Exchange Drawer */}
      <AgentExchangeDrawer
        target={exchangeTarget}
        onClose={() => setExchangeTarget(null)}
      />

      {/* Anchored action popover */}
      {contextMenu && (
        <MessagePopover
          anchor={contextMenu.anchor}
          align={contextMenu.align}
          activeEmojis={reactionPills.filter((p) => p.mine).map((p) => p.emoji)}
          actions={menuActions}
          reactionsOnly={Boolean(contextMenu.reactionsOnly)}
          onReact={canReact ? handleReact : () => undefined}
          onClose={() => setContextMenu(null)}
          moreLabel={bi('更多表情', 'More reactions', lang)}
        />
      )}

      {/* Audio Now Playing Modal */}
      {audioNowPlayingAtt && (
        <AudioNowPlayingModal
          open={Boolean(audioNowPlayingAtt)}
          onClose={() => setAudioNowPlayingAtt(null)}
          src={audioNowPlayingAtt.src}
          name={audioNowPlayingAtt.name}
          durationMs={audioNowPlayingAtt.durationMs}
          peaks={audioNowPlayingAtt.peaks}
          lang={lang}
          onOpenTranscript={() =>
            void loadVoiceMemoTranscript({
              kind: 'audio',
              path: audioNowPlayingAtt.path,
              url: audioNowPlayingAtt.url,
              name: audioNowPlayingAtt.name,
              mimeType: audioNowPlayingAtt.mimeType,
              transcript: audioNowPlayingAtt.transcript,
            })
          }
          onDownload={() =>
            void handleDownloadFile({
              path: audioNowPlayingAtt.path,
              url: audioNowPlayingAtt.url,
              name: audioNowPlayingAtt.name,
              mimeType: audioNowPlayingAtt.mimeType,
            })
          }
        />
      )}

      {/* Unified Document Preview Modal (PDF / HTML / Markdown / CSV / Text) */}
      {docPreviewAtt && (
        <DocumentPreviewModal
          open={Boolean(docPreviewAtt)}
          onClose={() => setDocPreviewAtt(null)}
          agentId={agentId}
          name={docPreviewAtt.name}
          mimeType={docPreviewAtt.mimeType}
          path={docPreviewAtt.path}
          streamUrl={docPreviewAtt.streamUrl}
          lang={lang}
          onDownload={() =>
            void handleDownloadFile({
              path: docPreviewAtt.path,
              url: docPreviewAtt.url,
              name: docPreviewAtt.name,
              mimeType: docPreviewAtt.mimeType,
            })
          }
        />
      )}

      {/* Fullscreen Message Reader Modal */}
      <Modal
        open={fullscreenReaderOpen}
        onClose={() => setFullscreenReaderOpen(false)}
        title={senderLabel || (isUser ? bi('我的消息', 'My message', lang) : currentAgent?.name || 'RokBot')}
        maxWidthClass="max-w-3xl"
        testId="message-fullscreen-modal"
      >
        <div className="p-5 space-y-4">
          <div className="max-h-[68vh] overflow-y-auto select-text">
            {isUser ? (
              <div className="text-[17px] leading-[26px] whitespace-pre-wrap break-words">
                <UserTextWithMentions text={textContent} highlightQuery={highlightQuery} />
              </div>
            ) : (
              <MarkdownContent content={textContent} highlightQuery={highlightQuery} />
            )}
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--rok-border-subtle)]">
            <button
              type="button"
              data-testid="fullscreen-reader-speak"
              onClick={() => void handleReadAloud()}
              className="h-9 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>{bi('朗读', 'Read aloud', lang)}</span>
            </button>
            <button
              type="button"
              data-testid="fullscreen-reader-copy"
              onClick={() => void handleCopy()}
              className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>{bi('复制', 'Copy', lang)}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Voice Memo Transcript Modal */}
      <VoiceMemoTranscriptModal
        open={transcriptModal.open}
        onClose={() => setTranscriptModal((prev) => ({ ...prev, open: false }))}
        state={transcriptModal.state}
        transcript={transcriptModal.transcript}
        error={transcriptModal.error}
        onRetry={
          transcriptModal.att
            ? () => void loadVoiceMemoTranscript(transcriptModal.att!)
            : undefined
        }
        lang={lang}
      />

      {/* Single-message Delete confirmation */}
      {confirmDeleteOpen && entry.id && (
        <div
          data-testid={`confirm-delete-entry-${entry.id}`}
          className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[20px] p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[17px] font-semibold text-[var(--rok-text-primary)]">
              {bi('删除这条消息？', 'Delete this message?', lang)}
            </h3>
            <p className="text-[14px] text-[var(--rok-text-secondary)]">
              {bi(
                '仅从本会话记录中移除，Bot 的记忆不受影响。',
                'This removes the message from this conversation history only.',
                lang,
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-testid={`confirm-delete-entry-cancel-${entry.id}`}
                onClick={() => setConfirmDeleteOpen(false)}
                className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[14px] font-medium cursor-pointer"
              >
                {bi('取消', 'Cancel', lang)}
              </button>
              <button
                type="button"
                data-testid={`confirm-delete-entry-btn-${entry.id}`}
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  void deleteSingleEntry(agentId, entry.id!);
                }}
                className="h-9 px-4 rounded-full bg-[var(--rok-danger)] text-white text-[14px] font-semibold cursor-pointer"
              >
                {bi('删除', 'Delete', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const TranscriptEntryCard = React.memo(TranscriptEntryCardInner);
TranscriptEntryCard.displayName = 'TranscriptEntryCard';
