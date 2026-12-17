import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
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
  Play,
  Plus,
  RefreshCw,
  Reply,
  RotateCcw,
  Smile,
  Sparkles,
  SquareCheck,
  Trash2,
  Volume2,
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
import { RichDomainCard } from './cards/RichDomainCard';
import { Modal } from '@/components/common/Modal';
import { ApprovalCard, ApprovalStackCard } from './ApprovalCard';
import {
  AudioNowPlayingModal,
  DocumentPreviewModal,
  FileAttachmentCard,
  ImageFanPile,
  VideoDurationPill,
  buildSandboxedHtmlSrcDoc,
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

export function extractToolScreenshotUrl(result?: ToolResultTranscriptEntry): string | null {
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

export function extractPreviewableUrls(text: string, max = 3): string[] {
  if (!text) return [];
  const cleaned = text.replace(/```[\s\S]*?```/g, ' ');
  const re = /https?:\/\/[^\s<>)"'`]+/gi;
  const seen = new Set<string>();
  const urls: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    const candidate = m[0].replace(/[.,;:!?]+$/, '');
    if (/\.(png|jpe?g|gif|webp|svg|mp4|mov|webm|mp3|wav)(\?.*)?$/i.test(candidate)) {
      continue;
    }
    if (/\/canvas(?:es)?\//i.test(candidate)) {
      continue;
    }
    if (!seen.has(candidate)) {
      seen.add(candidate);
      urls.push(candidate);
      if (urls.length >= max) break;
    }
  }
  return urls;
}

export function extractFirstPreviewableUrl(text: string): string | null {
  return extractPreviewableUrls(text, 1)[0] ?? null;
}

export function isLoneLinksMessage(text: string, urls: readonly string[]): boolean {
  if (urls.length === 0) return false;
  let leftover = text.trim();
  for (const u of urls) {
    leftover = leftover.split(u).join(' ');
  }
  leftover = leftover.replace(/[<>[\]()\s,.;:!?]+/g, '');
  return leftover.length === 0;
}

export function clearLinkPreviewCacheForTesting(): void {
  linkPreviewCache.clear();
}

/** Parses incoming ProseMirror `entry.richText` JSON blocks cleanly into markdown/text. */
export function extractProseMirrorText(richText: unknown): string {
  if (!richText) return '';
  let node: unknown = richText;
  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return trimmed;
    try {
      node = JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }

  const walk = (n: unknown): string => {
    if (!n || typeof n !== 'object') return '';
    if (Array.isArray(n)) return n.map(walk).join('');
    const rec = n as {
      type?: string;
      text?: string;
      attrs?: Record<string, unknown>;
      marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>;
      content?: unknown[];
    };
    const children = Array.isArray(rec.content) ? rec.content.map(walk).join('') : '';
    switch (rec.type) {
      case 'text': {
        let out = rec.text ?? '';
        for (const m of rec.marks ?? []) {
          if (m.type === 'code') out = `\`${out}\``;
          else if (m.type === 'bold' || m.type === 'strong') out = `**${out}**`;
          else if (m.type === 'italic' || m.type === 'em') out = `*${out}*`;
          else if (m.type === 'link' && typeof m.attrs?.href === 'string') {
            out = `[${out}](${m.attrs.href})`;
          }
        }
        return out;
      }
      case 'mention': {
        const label = String(rec.attrs?.label ?? rec.attrs?.name ?? rec.attrs?.id ?? '').trim();
        return label ? (label.startsWith('@') ? label : `@${label}`) : '';
      }
      case 'hardBreak':
        return '\n';
      case 'paragraph':
        return `${children}\n`;
      case 'heading': {
        const lvl = Math.min(6, Math.max(1, Number(rec.attrs?.level ?? 2)));
        return `${'#'.repeat(lvl)} ${children}\n`;
      }
      case 'blockquote':
        return children
          .trimEnd()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n') + '\n';
      case 'codeBlock': {
        const lang = typeof rec.attrs?.language === 'string' ? rec.attrs.language : '';
        return `\`\`\`${lang}\n${children}\n\`\`\`\n`;
      }
      case 'listItem':
        return `- ${children.trim()}\n`;
      case 'bulletList':
      case 'orderedList':
      case 'doc':
        return children;
      default:
        return children || (typeof rec.text === 'string' ? rec.text : '');
    }
  };

  return walk(node).trim();
}

export interface CanvasPreviewTarget {
  id: string;
  title: string;
  url?: string;
  html?: string;
}

export function extractCanvasTargets(
  text: string,
  attachments: ReadonlyArray<{ kind?: string; name: string; url?: string; html?: string }>,
  rawCanvas?: unknown,
): CanvasPreviewTarget[] {
  const targets: CanvasPreviewTarget[] = [];
  const seen = new Set<string>();

  if (rawCanvas && typeof rawCanvas === 'object') {
    const c = rawCanvas as { id?: string; title?: string; appUrl?: string; url?: string; html?: string };
    const key = c.id || c.appUrl || c.url || 'canvas';
    if (!seen.has(key)) {
      seen.add(key);
      targets.push({
        id: c.id || 'canvas',
        title: c.title || 'Interactive Canvas',
        url: c.appUrl || c.url,
        html: c.html,
      });
    }
  }

  for (const att of attachments) {
    if (att.kind === 'canvas') {
      const key = att.url || att.name;
      if (!seen.has(key)) {
        seen.add(key);
        targets.push({ id: key, title: att.name, url: att.url, html: att.html });
      }
    }
  }

  if (text) {
    const re = /(?:rokbot-canvas:\/\/[^\s<>)"']+|(?:grokbot|rokbot):\/\/(?:app\/v\d+\/)?canvas\/[A-Za-z0-9_-]+|canvas:\/\/[A-Za-z0-9_-]+|(?:https?:\/\/[^\s<>)"']+)?\/canvas(?:es)?\/(?:app\/)?[A-Za-z0-9_-]+)/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const rawUrl = m[0];
      const slug = rawUrl.split('/').filter(Boolean).pop() || 'Canvas';
      if (!seen.has(slug) && !seen.has(rawUrl)) {
        seen.add(slug);
        seen.add(rawUrl);
        const appUrl =
          rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('/')
            ? rawUrl
            : `/canvas/app/${slug}`;
        targets.push({ id: slug, title: slug, url: appUrl });
      }
    }
  }

  return targets;
}

const CanvasPreviewCard: React.FC<{ target: CanvasPreviewTarget }> = ({ target }) => {
  const lang = useSessionStore((s) => s.lang);
  const [modalOpen, setModalOpen] = useState(false);
  const [fetchedTitle, setFetchedTitle] = useState<string | null>(null);
  const [fetchedHtml, setFetchedHtml] = useState<string | null>(null);

  useEffect(() => {
    if (target.html) return;
    if (!/^(?:[0-9a-f-]{36}|cnv-[A-Za-z0-9-]+)$/i.test(target.id)) return;
    let cancelled = false;
    void api
      .getCanvas(target.id)
      .then((res) => {
        if (cancelled) return;
        const row = (res as { canvas?: { title?: string; html?: string }; title?: string; html?: string }).canvas ?? res;
        if (row.title) setFetchedTitle(String(row.title));
        if (row.html) setFetchedHtml(String(row.html));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [target.id, target.html]);

  useEffect(() => {
    const onOpenCanvas = (ev: Event) => {
      const detail = (ev as CustomEvent<{ canvasId?: string }>).detail;
      if (detail?.canvasId && detail.canvasId.toLowerCase() === target.id.toLowerCase()) {
        setModalOpen(true);
      }
    };
    window.addEventListener('rokbot:open-canvas', onOpenCanvas);
    return () => window.removeEventListener('rokbot:open-canvas', onOpenCanvas);
  }, [target.id]);

  const effectiveTitle = fetchedTitle || target.title;
  const effectiveHtml = target.html || fetchedHtml || undefined;
  const srcDoc = useMemo(
    () => (effectiveHtml ? buildSandboxedHtmlSrcDoc(effectiveHtml) : undefined),
    [effectiveHtml],
  );
  const resolvedUrl = target.url ? api.transport.assetUrl(target.url) : undefined;

  const canFetchCanvasHtml = /^(?:[0-9a-f-]{36}|cnv-[A-Za-z0-9-]+)$/i.test(target.id);

  return (
    <>
      <button
        type="button"
        data-testid="canvas-preview-card"
        onClick={() => setModalOpen(true)}
        className="mt-2 block w-full max-w-md rounded-[24px] rok-squircle border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] overflow-hidden text-left shadow-[0_4px_22px_rgba(0,0,0,0.035)] dark:shadow-none hover:border-[var(--rok-blue-accent)]/45 transition cursor-pointer group/canvas"
      >
        <div className="relative aspect-[708/372] w-full overflow-hidden bg-[var(--rok-bg-surface-2)]">
          {srcDoc ? (
            <iframe
              key={`canvas-srcdoc-${target.id}`}
              title={effectiveTitle}
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              className="w-[200%] h-[200%] origin-top-left scale-50 border-0 pointer-events-none"
            />
          ) : resolvedUrl && !canFetchCanvasHtml ? (
            <iframe
              key={`canvas-url-${target.id}`}
              title={effectiveTitle}
              sandbox="allow-scripts"
              src={resolvedUrl}
              className="w-[200%] h-[200%] origin-top-left scale-50 border-0 pointer-events-none"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)] text-xs">
              Canvas
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[var(--rok-bg-card)] via-[var(--rok-bg-card)]/70 to-transparent pointer-events-none" />
        </div>
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-t border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]">
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)] truncate">
              {effectiveTitle}
            </div>
            <div className="text-[11.5px] text-[var(--rok-text-muted)]">
              {bi('交互式画布 · 点击打开', 'Interactive Canvas · Tap to open', lang)}
            </div>
          </div>
          <span className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] group-hover/canvas:bg-[var(--rok-accent)] group-hover/canvas:text-[var(--rok-accent-text)] text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 transition">
            <Maximize2 className="w-3 h-3" />
            <span>{bi('打开', 'Open', lang)}</span>
          </span>
        </div>
      </button>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={effectiveTitle}
        maxWidthClass="max-w-4xl"
        testId="canvas-interactive-modal"
      >
        <div className="p-3">
          {srcDoc ? (
            <iframe
              title={target.title}
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              className="w-full h-[70vh] rounded-[12px] border border-[var(--rok-border)] bg-white"
            />
          ) : resolvedUrl ? (
            <iframe
              title={target.title}
              sandbox="allow-scripts"
              src={resolvedUrl}
              className="w-full h-[70vh] rounded-[12px] border border-[var(--rok-border)] bg-white"
            />
          ) : null}
        </div>
      </Modal>
    </>
  );
};

const LinkPreviewCard: React.FC<{ url: string; fullWidth?: boolean }> = ({ url, fullWidth = false }) => {
  const lang = useSessionStore((s) => s.lang);
  const [preview, setPreview] = useState<LinkPreview | null>(() =>
    linkPreviewCache.has(url) ? (linkPreviewCache.get(url) ?? null) : null,
  );
  const [loading, setLoading] = useState(() => !linkPreviewCache.has(url));
  const [failed, setFailed] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    if (linkPreviewCache.has(url) && retrySeq === 0) {
      setPreview(linkPreviewCache.get(url) ?? null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    void api
      .getLinkPreview(url)
      .then((res) => {
        const p = res?.ok && res.preview ? res.preview : null;
        linkPreviewCache.set(url, p);
        if (!cancelled) {
          setPreview(p);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [url, retrySeq]);

  if (loading) {
    return (
      <div
        data-testid="link-preview-loading"
        className={`mt-2 ${fullWidth ? 'w-full' : 'max-w-md'} rounded-[24px] rok-squircle border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] p-3.5 flex items-center gap-2.5 shadow-[0_4px_22px_rgba(0,0,0,0.035)] dark:shadow-none`}
      >
        <div className="w-11 h-11 rounded-[8px] rok-shimmer shrink-0" />
        <div className="flex-1 min-w-0 space-y-2">
          <div className="h-3.5 w-3/4 rounded rok-shimmer" />
          <div className="h-3 w-1/2 rounded rok-shimmer" />
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div
        data-testid="link-preview-retry"
        className={`mt-2 ${fullWidth ? 'w-full' : 'max-w-md'} rounded-[24px] rok-squircle border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px] shadow-[0_4px_22px_rgba(0,0,0,0.035)] dark:shadow-none`}
      >
        <span className="truncate text-[var(--rok-text-muted)]">{url}</span>
        <button
          type="button"
          onClick={() => {
            linkPreviewCache.delete(url);
            setRetrySeq((n) => n + 1);
          }}
          className="inline-flex items-center gap-1 font-semibold text-[var(--rok-blue-accent)] shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{bi('重试', 'Retry', lang)}</span>
        </button>
      </div>
    );
  }

  if (!preview || (!preview.title && !preview.description)) return null;

  // Full-width RichLinkCardFace when hero image exists
  if (preview.imageDataUrl) {
    return (
      <a
        href={preview.canonicalUrl || preview.url}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="link-preview-card"
        data-rich-face="true"
        className="mt-2 block w-full max-w-md rounded-[24px] rok-squircle border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)]/60 active:opacity-60 transition overflow-hidden no-underline text-left shadow-[0_4px_22px_rgba(0,0,0,0.035)] dark:shadow-none"
      >
        <img
          src={preview.imageDataUrl}
          alt={preview.title || preview.hostname}
          className="w-full aspect-[708/372] object-cover block bg-[var(--rok-bg-surface-2)] border-b border-[var(--rok-border-subtle)]"
        />
        <div className="px-4 py-2.5 space-y-1">
          {preview.title && (
            <div className="text-[15px] leading-[19px] font-semibold text-[var(--rok-text-primary)] line-clamp-2">
              {preview.title}
            </div>
          )}
          <div className="flex items-center gap-1.5 text-[13px] text-[var(--rok-text-secondary)]">
            {preview.faviconDataUrl ? (
              <img
                src={preview.faviconDataUrl}
                alt=""
                className="w-3.5 h-3.5 rounded-[3px] shrink-0 object-contain"
              />
            ) : (
              <Globe className="w-3.5 h-3.5 shrink-0 text-[var(--rok-text-muted)]" />
            )}
            <span className="truncate">{preview.siteName || preview.hostname}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
          </div>
        </div>
      </a>
    );
  }

  return (
    <a
      href={preview.canonicalUrl || preview.url}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="link-preview-card"
      className="mt-2 block max-w-md rounded-[24px] rok-squircle border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)]/60 active:opacity-60 transition overflow-hidden no-underline text-left shadow-[0_4px_22px_rgba(0,0,0,0.035)] dark:shadow-none"
    >
      <div className="flex items-center gap-2.5 p-3.5">
        <div className="w-11 h-11 rounded-[8px] bg-[var(--rok-bg-surface-2)] flex items-center justify-center shrink-0 overflow-hidden">
          {preview.faviconDataUrl ? (
            <img
              src={preview.faviconDataUrl}
              alt=""
              className="w-full h-full object-cover"
            />
          ) : (
            <Globe className="w-5 h-5 text-[var(--rok-text-muted)]" />
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-0.5">
          {preview.title && (
            <div className="text-[15px] leading-[19px] font-semibold text-[var(--rok-text-primary)] line-clamp-2">
              {preview.title}
            </div>
          )}
          <div className="flex items-center gap-1 text-[13px] text-[var(--rok-text-muted)]">
            <span className="truncate">{preview.siteName || preview.hostname}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
          </div>
        </div>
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
  return (
    <>
      {renderTextWithBotChips(text, agents, {
        highlightQuery,
        inUserBubble: true,
        linkifyUrls: true,
      })}
    </>
  );
};

export interface ToolMediaItem {
  kind: 'tool-media';
  id: string;
  timestampMs: number;
  imageUrl: string;
  name: string;
}

export interface AgentCommGroupItem {
  kind: 'agent-comm-group';
  id: string;
  timestampMs: number;
  entries: TolerantTranscriptEntry[];
}

export type RenderRowItem =
  | { kind: 'entry'; entry: TolerantTranscriptEntry }
  | ToolMediaItem
  | AgentCommGroupItem;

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
  enterAnimation?: 'new' | 'user' | 'after-collapse';
  onOpenToolDrawer: (call: ToolCallTranscriptEntry, result?: ToolResultTranscriptEntry) => void;
  onJumpToEntry?: (entryId: string) => void;
  onOpenDetailTab?: (tab: RightPanelTab) => void;
  onPeekSwipeChange?: (peekPx: number) => void;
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
  const lang = useSessionStore((s) => s.lang);
  const [dataUrl, setDataUrl] = useState<string>(src ?? '');
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (dataUrl || !path) return;
    let cancelled = false;
    setLoadFailed(false);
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
  }, [agentId, path, dataUrl, retryTick]);

  if (loadFailed) {
    return (
      <div
        data-testid="attachment-image-error"
        className="w-[220px] h-[120px] rounded-[16px] border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] flex flex-col items-center justify-center gap-2 text-xs text-[var(--rok-text-muted)]"
      >
        <span className="truncate max-w-[180px]">{name}</span>
        <button
          type="button"
          data-testid="attachment-image-retry"
          onClick={() => {
            setDataUrl('');
            setLoadFailed(false);
            setLoaded(false);
            setRetryTick((t) => t + 1);
          }}
          className="h-7 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[var(--rok-text-primary)] font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{bi('重试', 'Retry', lang)}</span>
        </button>
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div className="w-[220px] h-[160px] rounded-[16px] rok-shimmer border border-[var(--rok-border)] flex items-center justify-center text-xs text-[var(--rok-text-muted)]">
        {name}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onClick(dataUrl)}
      className="group/img relative block rounded-[16px] overflow-hidden border border-[var(--rok-border)] shadow-xs cursor-zoom-in focus:outline-none bg-[var(--rok-bg-card)] max-w-[260px] max-h-[300px] sm:max-w-[380px] sm:max-h-[380px]"
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="w-[220px] h-[160px] rok-shimmer"
        />
      )}
      <img
        key={retryTick}
        src={dataUrl}
        alt={name}
        onLoad={() => setLoaded(true)}
        onError={() => setLoadFailed(true)}
        style={{ aspectRatio: 'auto' }}
        className={`max-w-[260px] max-h-[300px] sm:max-w-[380px] sm:max-h-[380px] min-w-[80px] min-h-[80px] object-cover block transition-transform duration-200 group-hover/img:scale-[1.02] ${
          loaded ? 'opacity-100' : 'opacity-0 absolute inset-0'
        }`}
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

const RoutineSuggestionCard: React.FC<{
  agentId: string;
  suggestion: { name: string; cron?: string; prompt: string; triggerType?: 'cron' | 'webhook' };
}> = ({ agentId, suggestion }) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);

  const handleCreate = async () => {
    if (creating || created) return;
    setCreating(true);
    try {
      await api.createAgentAutomation(agentId, {
        name: suggestion.name,
        prompt: suggestion.prompt,
        cron: suggestion.cron || '0 9 * * *',
        triggerType: suggestion.triggerType || 'cron',
        schedule:
          suggestion.triggerType === 'webhook'
            ? { kind: 'webhook' }
            : { kind: 'cron', cron: suggestion.cron || '0 9 * * *' },
        enabled: true,
      });
      setCreated(true);
      pushToast(bi('已创建例行任务', 'Routine created', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('创建失败', 'Create failed', lang), 'danger');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      data-testid="routine-suggestion-card"
      className="my-2 max-w-md p-3.5 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-xs space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-[9px] bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)] flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-[var(--rok-text-primary)] truncate">
              {suggestion.name}
            </div>
            {suggestion.cron && (
              <div className="text-[11px] font-mono text-[var(--rok-text-muted)]">
                {suggestion.cron}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          data-testid="routine-suggestion-create-btn"
          disabled={creating || created}
          onClick={() => void handleCreate()}
          className={`h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition ${
            created
              ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
              : 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] hover:opacity-90'
          }`}
        >
          {creating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : created ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          <span>
            {created
              ? bi('已创建', 'Created', lang)
              : bi('创建例行任务', 'Create Routine', lang)}
          </span>
        </button>
      </div>
      <div className="text-[12.5px] text-[var(--rok-text-secondary)] line-clamp-2">
        {suggestion.prompt}
      </div>
    </div>
  );
};

const VideoPosterTile: React.FC<{
  src: string;
  posterUrl?: string;
  durationMs?: number;
  name: string;
  onOpen: () => void;
}> = ({ src, posterUrl, durationMs, name, onOpen }) => {
  const [durationSec, setDurationSec] = useState<number | undefined>(
    durationMs && durationMs > 0 ? durationMs / 1000 : undefined,
  );
  const videoSrc = !posterUrl && !src.includes('#') ? `${src}#t=0.1` : src;

  return (
    <button
      type="button"
      data-testid="video-attachment-card"
      onClick={onOpen}
      aria-label={name}
      className="group/vid relative rounded-[16px] overflow-hidden border border-[var(--rok-border)] bg-black/95 w-[240px] sm:w-[300px] h-[170px] sm:h-[200px] shadow-xs cursor-pointer block focus:outline-none"
    >
      {posterUrl ? (
        <img src={posterUrl} alt={name} className="w-full h-full object-cover" />
      ) : (
        <video
          preload="metadata"
          muted
          playsInline
          src={videoSrc}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDurationSec(d);
          }}
          className="w-full h-full object-cover pointer-events-none"
        />
      )}
      <div className="absolute inset-0 bg-black/20 group-hover/vid:bg-black/30 transition flex items-center justify-center">
        <span className="w-11 h-11 rounded-full bg-black/65 text-white flex items-center justify-center shadow-md group-hover/vid:scale-105 transition-transform">
          <Play className="w-5 h-5 fill-current ml-0.5" />
        </span>
      </div>
      <VideoDurationPill
        durationSec={durationSec}
        className="absolute bottom-2 right-2"
      />
    </button>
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
  onOpenToolDrawer: _onOpenToolDrawer,
  onJumpToEntry,
  onOpenDetailTab,
  onPeekSwipeChange,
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
  const [subagentOpen, setSubagentOpen] = useState(false);
  const [commPeerMenuOpen, setCommPeerMenuOpen] = useState(false);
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
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (wheelResetTimerRef.current) clearTimeout(wheelResetTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const timeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;
  const hostBotColorFlag = (hostSettings as { botColorInChatEnabled?: boolean })
    .botColorInChatEnabled;
  const effectiveBotColorInChat =
    hostBotColorFlag !== undefined ? hostBotColorFlag : botColorInChatEnabled;

  if (item.kind === 'tool-media') {
    return (
      <div className={`my-1.5 ${multiSelectMode ? 'opacity-50' : ''}`}>
        <button
          type="button"
          data-testid={`tool-screenshot-${item.id}`}
          onClick={() => {
            const matchedIdx = allImages.findIndex(
              (img) => img.id === `tool-${item.id}` || img.src === item.imageUrl,
            );
            if (matchedIdx >= 0) {
              openLightbox(allImages, matchedIdx);
            } else {
              openLightbox(
                [{ id: `tool-${item.id}`, src: item.imageUrl, name: item.name, agentId }],
                0,
              );
            }
          }}
          className="block rounded-[14px] overflow-hidden border border-[var(--rok-border)] cursor-zoom-in shadow-xs"
        >
          <img
            src={item.imageUrl}
            alt={item.name}
            className="max-w-[260px] sm:max-w-[380px] max-h-[300px] sm:max-h-[380px] object-contain"
          />
        </button>
      </div>
    );
  }

  if (item.kind === 'agent-comm-group') {
    const peers = new Map<string, { id: string; name: string; direction: 'from' | 'to'; agent?: (typeof agents)[number] }>();
    for (const e of item.entries) {
      const raw = e as { fromAgent?: unknown; toAgent?: unknown };
      const ref = resolvePeerRef(raw.fromAgent) ?? resolvePeerRef(raw.toAgent);
      if (!ref) continue;
      const dir: 'from' | 'to' = resolvePeerRef(raw.fromAgent) ? 'from' : 'to';
      const matched = agents.find(
        (a) => (ref.id && a.id === ref.id) || (ref.name && a.name === ref.name),
      );
      const pid = matched?.id ?? ref.id ?? ref.name ?? '';
      const pname = matched?.name ?? ref.name ?? ref.id ?? '';
      if (!pname) continue;
      const key = pid || pname;
      if (!peers.has(key)) {
        peers.set(key, { id: pid, name: pname, direction: dir, agent: matched });
      }
    }
    const peerList = Array.from(peers.values());
    if (peerList.length === 0) return null;
    const stackPeers = peerList.slice(0, 3);
    const allFrom = peerList.every((p) => p.direction === 'from');
    const summaryText =
      peerList.length === 1
        ? `${allFrom ? bi('消息来自', 'Message from', lang) : bi('联系了', 'Contacted', lang)} ${peerList[0]!.name}`
        : bi(
            `${allFrom ? '与' : '联系了'} ${peerList[0]!.name} 等 ${peerList.length} 个 Bot`,
            `${allFrom ? 'Exchanged with' : 'Contacted'} ${peerList[0]!.name} +${peerList.length - 1}`,
            lang,
          );

    return (
      <>
        <div
          data-testid={`agent-comm-group-${item.id}`}
          className="relative my-2 flex flex-col items-center justify-center"
        >
          <button
            type="button"
            data-testid={`agent-comm-row-btn-${item.id}`}
            onClick={() => {
              if (peerList.length === 1) {
                const p = peerList[0]!;
                setExchangeTarget({ agentId, peerAgentId: p.id, peerName: p.name });
              } else {
                setCommPeerMenuOpen((o) => !o);
              }
            }}
            className="inline-flex items-center gap-2 px-2 py-0.5 text-[13px] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center">
              {stackPeers.map((p, idx) => (
                <span
                  key={p.id || p.name}
                  className={idx > 0 ? '-ml-[5px] rounded-full ring-2 ring-[var(--rok-bg-paper)]' : 'rounded-full'}
                >
                  <RokBotLivingAvatar
                    id={p.id || p.name}
                    name={p.name}
                    avatarStyle={(p.agent as { avatarStyle?: string } | undefined)?.avatarStyle}
                    avatarShape={(p.agent as { avatarShape?: string } | undefined)?.avatarShape}
                    avatarColor={(p.agent as { avatarColor?: string } | undefined)?.avatarColor}
                    avatarUrl={p.agent?.avatarUrl}
                    avatarDataUrl={p.agent?.avatarDataUrl}
                    size={18}
                  />
                </span>
              ))}
            </span>
            <span>{summaryText}</span>
          </button>

          {commPeerMenuOpen && peerList.length > 1 && (
            <div
              data-testid={`agent-comm-peer-menu-${item.id}`}
              className="rok-pop-spring mt-1.5 z-20 min-w-[180px] rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-lg p-1"
            >
              {peerList.map((p) => (
                <button
                  key={p.id || p.name}
                  type="button"
                  onClick={() => {
                    setCommPeerMenuOpen(false);
                    setExchangeTarget({ agentId, peerAgentId: p.id, peerName: p.name });
                  }}
                  className="w-full px-2.5 py-1.5 rounded-[10px] flex items-center gap-2 text-left text-[13px] hover:bg-[var(--rok-bg-surface-2)] cursor-pointer"
                >
                  <RokBotLivingAvatar
                    id={p.id || p.name}
                    name={p.name}
                    avatarStyle={(p.agent as { avatarStyle?: string } | undefined)?.avatarStyle}
                    avatarShape={(p.agent as { avatarShape?: string } | undefined)?.avatarShape}
                    avatarColor={(p.agent as { avatarColor?: string } | undefined)?.avatarColor}
                    avatarUrl={p.agent?.avatarUrl}
                    avatarDataUrl={p.agent?.avatarDataUrl}
                    size={18}
                  />
                  <span className="truncate font-medium text-[var(--rok-text-primary)]">{p.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <AgentExchangeDrawer target={exchangeTarget} onClose={() => setExchangeTarget(null)} />
      </>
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
              className={`w-3.5 h-3.5 transition-transform duration-200 ${thinkingOpen ? 'rotate-180' : ''}`}
            />
          </button>
          <div className="rok-accordion" data-open={thinkingOpen ? 'true' : 'false'}>
            <div className="rok-accordion-inner">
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
    const h = entry as HandoffTranscriptEntry & {
      screenshotUrl?: string;
      snapshotUrl?: string;
      thumbnailUrl?: string;
      previewUrl?: string;
    };
    const isResolved = Boolean(h.resolved || h.status === 'resolved');
    const rawSnapshot = h.snapshotUrl ?? h.screenshotUrl ?? h.thumbnailUrl ?? h.previewUrl;
    const snapshotSrc = rawSnapshot ? api.transport.assetUrl(rawSnapshot) : undefined;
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
        className="my-2 p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5 shadow-xs"
      >
        <div className="flex items-center justify-between gap-3">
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
            {isResolved ? bi('打开云电脑', 'Open Cloud Computer', lang) : bi('接管电脑', 'Take over', lang)}
          </button>
        </div>
        {snapshotSrc && (
          <button
            type="button"
            data-testid={`handoff-snapshot-${entry.id}`}
            onClick={handleTakeOver}
            className="block w-full rounded-[12px] overflow-hidden border border-[var(--rok-border)] cursor-pointer hover:opacity-95 transition"
          >
            <img
              src={snapshotSrc}
              alt={bi('桌面快照', 'Desktop snapshot', lang)}
              className="w-full max-h-44 object-cover"
            />
          </button>
        )}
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

  const rawRoutine =
    (entry as { kind?: string; routineSuggestion?: { name: string; cron?: string; prompt: string; triggerType?: 'cron' | 'webhook' } })
      .routineSuggestion ??
    (entry.kind === 'routine-suggestion'
      ? (entry as unknown as { name: string; cron?: string; prompt: string; triggerType?: 'cron' | 'webhook' })
      : undefined) ??
    (entry.kind === 'send-message' &&
    (entry as { message?: { type?: string; name?: string; cron?: string; prompt?: string; triggerType?: 'cron' | 'webhook' } })
      .message?.type === 'routine-suggestion'
      ? (entry as { message: { name?: string; cron?: string; prompt?: string; triggerType?: 'cron' | 'webhook' } }).message
      : undefined);
  if (rawRoutine && rawRoutine.name && rawRoutine.prompt) {
    return (
      <RoutineSuggestionCard
        agentId={agentId}
        suggestion={{
          name: rawRoutine.name,
          cron: rawRoutine.cron,
          prompt: rawRoutine.prompt,
          triggerType: rawRoutine.triggerType,
        }}
      />
    );
  }

  if ((entry.kind as string) === 'render-card') {
    const rawCard = entry as {
      cardType?: string;
      title?: string;
      subtitle?: string;
      summary?: string;
      data?: Record<string, unknown>;
      payload?: Record<string, unknown>;
    };
    return (
      <div
        data-entry-id={entry.id}
        data-testid={`render-card-entry-${entry.id ?? 'card'}`}
        className="my-2 flex justify-start"
      >
        <RichDomainCard
          cardType={rawCard.cardType || 'generic'}
          title={rawCard.title}
          subtitle={rawCard.subtitle}
          summary={rawCard.summary}
          data={rawCard.data ?? rawCard.payload ?? {}}
        />
      </div>
    );
  }

  // Tool silence: never render inline tool-call pills or RawBoxExecCard JSON in stream;
  // only surface generated screenshots as clean media.
  if (entry.kind === 'tool-result' || entry.kind === 'tool-call') {
    const shotUrl =
      entry.kind === 'tool-result'
        ? extractToolScreenshotUrl(entry as ToolResultTranscriptEntry)
        : null;
    if (shotUrl) {
      return (
        <div className="my-1.5">
          <button
            type="button"
            data-testid={`tool-screenshot-${entry.id}`}
            onClick={() => {
              const matchedIdx = allImages.findIndex(
                (img) => img.id === `tool-${entry.id}` || img.src === shotUrl,
              );
              if (matchedIdx >= 0) {
                openLightbox(allImages, matchedIdx);
              } else {
                openLightbox([{ id: `tool-${entry.id}`, src: shotUrl, name: 'screenshot.png', agentId }], 0);
              }
            }}
            className="block rounded-[14px] overflow-hidden border border-[var(--rok-border)] cursor-zoom-in shadow-xs"
          >
            <img
              src={shotUrl}
              alt="Screenshot"
              className="max-w-[260px] sm:max-w-[380px] max-h-[300px] sm:max-h-[380px] object-contain"
            />
          </button>
        </div>
      );
    }
    return null;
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
    posterUrl?: string;
    html?: string;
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
      posterUrl?: string;
      thumbnailUrl?: string;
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
      posterUrl: ua.posterUrl ?? ua.thumbnailUrl,
    });
  } else if (entry.kind === 'send-message') {
    const sm = entry as {
      streaming?: boolean;
      richText?: unknown;
      message?: {
        type?: string;
        content?: string;
        text?: string;
        caption?: string;
        richText?: unknown;
        attachments?: Array<Record<string, unknown>>;
      };
    };
    isStreaming = Boolean(sm.streaming);
    textContent =
      sm.message?.content ??
      sm.message?.text ??
      sm.message?.caption ??
      extractProseMirrorText(sm.message?.richText ?? sm.richText);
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
          posterUrl:
            typeof att.posterUrl === 'string'
              ? att.posterUrl
              : typeof att.thumbnailUrl === 'string'
                ? att.thumbnailUrl
                : undefined,
          html: typeof att.html === 'string' ? att.html : undefined,
        });
      }
    }
  } else {
    const msg = entry as {
      content?: string;
      richText?: unknown;
      isStreaming?: boolean;
      attachments?: Array<Record<string, unknown>>;
      images?: Array<Record<string, unknown>>;
    };
    isStreaming = Boolean(msg.isStreaming);
    textContent = msg.content || extractProseMirrorText(msg.richText);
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
          posterUrl:
            typeof att.posterUrl === 'string'
              ? att.posterUrl
              : typeof att.thumbnailUrl === 'string'
                ? att.thumbnailUrl
                : undefined,
          html: typeof att.html === 'string' ? att.html : undefined,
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
  const showGroupSpeakerName = isGroup && !isUser && !groupedWithPrev && Boolean(senderLabel);
  const showGroupAvatar = isGroup && !isUser && !groupedWithNext && Boolean(senderLabel);
  void showAuthorHeader;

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
  const previewUrls = !isStreaming ? extractPreviewableUrls(textContent, 3) : [];
  const loneLinkMsg = !editing && previewUrls.length > 0 && isLoneLinksMessage(textContent, previewUrls);
  const canvasTargets =
    !isStreaming && !editing
      ? extractCanvasTargets(textContent, attachments, (entry as { canvas?: unknown }).canvas)
      : [];

  const handleReplyCode = (code: string, codeLang?: string) => {
    if (!entry.id) return;
    const fence = codeLang ? `\`\`\`${codeLang}` : '```';
    setQuote(agentId, {
      entryId: entry.id,
      excerpt: `${fence}\n${code.slice(0, 140)}\n\`\`\``,
      authorName: senderLabel,
    });
  };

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

  // Harmonized grouped action menu order:
  // Group 1: Quote / Copy / Edit / Regenerate / Branch
  // Group 2: Read aloud / Open full screen
  // Group 3: Mark as unread / Select / Retry
  // Group 4: Delete
  const menuActions: MessagePopoverAction[] = (() => {
    const group1: MessagePopoverAction[] = [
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
      {
        id: 'copy',
        label: bi('复制', 'Copy', lang),
        icon: <Copy className="w-4 h-4" />,
        onSelect: () => void handleCopy(),
      },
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
    ];

    const group2: MessagePopoverAction[] = textContent.trim()
      ? [
          {
            id: 'speak',
            label: bi('朗读', 'Read aloud', lang),
            icon: <Volume2 className="w-4 h-4" />,
            dividerBefore: group1.length > 0,
            onSelect: () => void handleReadAloud(),
          },
          {
            id: 'fullscreen',
            label: bi('全屏阅读', 'Open full screen', lang),
            icon: <Maximize2 className="w-4 h-4" />,
            onSelect: () => setFullscreenReaderOpen(true),
          },
        ]
      : [];

    const group3Raw: MessagePopoverAction[] = [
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
    ];
    const group3 = group3Raw.map((a, idx) =>
      idx === 0 && (group1.length > 0 || group2.length > 0) ? { ...a, dividerBefore: true } : a,
    );

    const group4: MessagePopoverAction[] =
      deletable && entry.id
        ? [
            {
              id: 'delete',
              label: bi('删除', 'Delete', lang),
              icon: <Trash2 className="w-4 h-4" />,
              danger: true,
              dividerBefore: group1.length + group2.length + group3.length > 0,
              onSelect: () => setConfirmDeleteOpen(true),
            },
          ]
        : [];

    return [...group1, ...group2, ...group3, ...group4];
  })();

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

  // Sand gO bubble corners (18px outer / 6px tucked inner)
  const bubbleCornersClass = isUser
    ? groupedWithPrev && groupedWithNext
      ? 'rounded-[18px] rounded-tr-[6px] rounded-br-[6px]'
      : !groupedWithPrev && groupedWithNext
        ? 'rounded-[18px] rounded-br-[6px]'
        : groupedWithPrev && !groupedWithNext
          ? 'rounded-[18px] rounded-tr-[6px]'
          : 'rounded-[18px]'
    : groupedWithPrev && groupedWithNext
      ? 'rounded-[18px] rounded-tl-[6px] rounded-bl-[6px]'
      : !groupedWithPrev && groupedWithNext
        ? 'rounded-[18px] rounded-bl-[6px]'
        : groupedWithPrev && !groupedWithNext
          ? 'rounded-[18px] rounded-tl-[6px]'
          : 'rounded-[18px]';

  // Enable live streaming table segmentation so tables render directly without popping at end of stream.
  const markdownSegments =
    !isUser && !editing && textContent && !loneLinkMsg
      ? splitMarkdownTableSegments(textContent)
      : null;

  const isInsideHorizScroll = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('.rok-table-wrap, pre, input, textarea, select'));
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (multiSelectMode || editing || e.button !== 0 || isInsideHorizScroll(e.target)) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, locked: null };
    if (e.pointerType === 'touch') {
      const cx = e.clientX;
      const cy = e.clientY;
      clearLongPress();
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        swipeStartRef.current = null;
        setContextMenu({ anchor: pointAnchor(cx, cy), align: isUser ? 'end' : 'start' });
      }, 320);
    }
  };

  const handleRowPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPress();
    }
    if (!start.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
    }
    if (start.locked !== 'h') return;
    setIsSwiping(true);
    if (dx < 0) {
      const peek = computeDampedLeftPeek(-dx);
      setSwipeX(-peek);
      onPeekSwipeChange?.(peek);
    } else if (deletable) {
      onPeekSwipeChange?.(0);
      setSwipeX(Math.min(54, dx * 0.72));
    }
  };

  const handleRowPointerEnd = (e?: React.PointerEvent<HTMLDivElement>) => {
    clearLongPress();
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.locked !== 'h') {
      setIsSwiping(false);
      // Touch / mobile double-tap ❤️ quick react
      if (
        e &&
        !multiSelectMode &&
        !editing &&
        canReact &&
        (e.pointerType === 'touch' || (typeof window !== 'undefined' && window.innerWidth < 768))
      ) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time < 280 &&
          Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
        ) {
          lastTapRef.current = null;
          void handleReact('❤️');
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      }
      return;
    }
    if (swipeX >= 34 && deletable) {
      handleQuote();
    }
    setIsSwiping(false);
    setSwipeX(0);
    onPeekSwipeChange?.(0);
  };

  const handleRowWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (multiSelectMode || editing || isInsideHorizScroll(e.target)) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 3) return;
    // Trackpad swipe-left (deltaX > 0) reveals timestamp on the right across ClockLane
    if (e.deltaX > 0) {
      setIsSwiping(true);
      setSwipeX((cur) => {
        const nextRaw = Math.max(0, -cur + e.deltaX * 0.65);
        const peek = computeDampedLeftPeek(nextRaw);
        onPeekSwipeChange?.(peek);
        return -peek;
      });
      if (wheelResetTimerRef.current) clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = setTimeout(() => {
        setIsSwiping(false);
        setSwipeX(0);
        onPeekSwipeChange?.(0);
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
                        j === idx && resolvedSrc ? { ...x, src: resolvedSrc, agentId } : { ...x, agentId },
                      )
                    : [{ id: String(i), src: resolvedSrc, name: img.name, path: img.path, agentId }];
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
          return (
            <VideoPosterTile
              key={idx}
              src={streamUrl}
              posterUrl={att.posterUrl}
              durationMs={att.durationMs}
              name={att.name}
              onOpen={() =>
                openLightbox(
                  [
                    {
                      id: `vid-${entry.id ?? 'v'}-${idx}`,
                      kind: 'video',
                      src: streamUrl,
                      name: att.name,
                      path: att.path,
                      posterUrl: att.posterUrl,
                      agentId,
                    },
                  ],
                  0,
                )
              }
            />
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
      onPointerCancel={() => handleRowPointerEnd()}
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
      {/* Borderless centered AgentCommEventRow */}
      {interBotAttr && interBotPeerName && (
        <div className="flex justify-center mb-1.5">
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
            className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[13px] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] cursor-pointer transition-colors"
          >
            <RokBotLivingAvatar
              id={interBotPeerId || interBotPeerName}
              name={interBotPeerName}
              avatarStyle={(interBotPeerAgent as { avatarStyle?: string } | undefined)?.avatarStyle}
              avatarShape={(interBotPeerAgent as { avatarShape?: string } | undefined)?.avatarShape}
              avatarColor={(interBotPeerAgent as { avatarColor?: string } | undefined)?.avatarColor}
              avatarUrl={interBotPeerAgent?.avatarUrl}
              avatarDataUrl={interBotPeerAgent?.avatarDataUrl}
              size={18}
            />
            <span>
              {interBotAttr.direction === 'from'
                ? bi('消息来自', 'Message from', lang)
                : bi('联系了', 'Contacted', lang)}
            </span>
            <span className="font-medium text-[var(--rok-text-primary)]">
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

      {/* Swipe-left right-margin timestamp peek (shared ClockLane CSS var + row swipe) */}
      {entry.timestampMs && (
        <div
          data-testid="row-timestamp-peek"
          aria-hidden={timestampPeekPx < 8}
          style={{
            opacity:
              swipeX < 0
                ? Math.min(1, timestampPeekPx / 36)
                : ('var(--rok-peek-opacity, 0)' as unknown as number),
            transition: isSwiping ? 'none' : 'opacity 435ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[11.5px] text-[var(--rok-text-muted)] tabular-nums select-none"
        >
          {formatExactClock(entry.timestampMs, timeZone)}
        </div>
      )}

      <div
        style={{
          transform:
            swipeX > 0
              ? `translateX(${swipeX}px)`
              : swipeX < 0
                ? `translateX(${swipeX}px)`
                : 'translateX(var(--rok-peek-x, 0px))',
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
        {/* Desktop hover toolbar (left of user bubble, 82px trailing clearance) */}
        {isUser && !multiSelectMode && (
          <div
            data-testid="msg-hover-clearance-user"
            className="hidden sm:flex min-w-[82px] justify-end shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
          >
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

        {isGroup && !isUser && (
          <div className="w-[27px] self-end mb-0.5 shrink-0 flex items-end justify-start">
            {showGroupAvatar && senderLabel && (
              <div
                data-testid={`group-speaker-avatar-${matchedAuthor?.id ?? authorId ?? senderLabel}`}
                className="shrink-0"
              >
                <RokBotLivingAvatar
                  id={matchedAuthor?.id ?? authorId ?? senderLabel}
                  name={senderLabel}
                  avatarStyle={(matchedAuthor as { avatarStyle?: string } | undefined)?.avatarStyle}
                  avatarShape={(matchedAuthor as { avatarShape?: string } | undefined)?.avatarShape}
                  avatarColor={(matchedAuthor as { avatarColor?: string } | undefined)?.avatarColor}
                  avatarUrl={matchedAuthor?.avatarUrl}
                  avatarDataUrl={matchedAuthor?.avatarDataUrl}
                  size={20}
                />
              </div>
            )}
          </div>
        )}

        <div
          className={`flex flex-col min-w-0 ${
            isUser ? 'items-end gap-1.5 max-w-[78%]' : 'items-start max-w-[90%]'
          }`}
        >
          {showGroupSpeakerName && senderLabel && (
            <div
              data-testid="group-speaker-header"
              style={{ paddingLeft: 12 }}
              className="flex items-center gap-1.5 mb-1"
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
            <>
              {hasUserTextBubble && !loneLinkMsg && (
                <div
                  className={`rok-go-bubble max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)]`}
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
                      <div className="text-[17px] leading-[24px] md:text-[15px] md:leading-[22px] tracking-[0.01em] whitespace-pre-wrap break-words">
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
              )}
              {/* AfterBubbleImages BELOW user bubble */}
              {renderImagesBlock('mt-0.5')}
            </>
          ) : (
            <>
              {otherAtts.length > 0 && (
                <div className="mb-1.5 space-y-1.5">{renderOtherAttachmentsBlock()}</div>
              )}

              {editing ? (
                <div
                  className={`max-w-full min-w-0 ${bubbleCornersClass} px-3.5 py-2 bg-[var(--sand-transcript-bubble-agent-fill,var(--rok-assistant-bubble))] text-[var(--rok-assistant-bubble-text)]`}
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
              ) : loneLinkMsg ? null : markdownSegments && markdownSegments.length > 0 ? (
                <StreamingHeightBubble streaming={isStreaming} className="max-w-full min-w-0 space-y-1.5">
                  {markdownSegments.map((seg, segIdx) =>
                    seg.type === 'table' ? (
                      <MarkdownContent
                        key={`tbl-${segIdx}`}
                        content={seg.content}
                        streaming={isStreaming}
                        highlightQuery={highlightQuery}
                        onReplyCode={handleReplyCode}
                      />
                    ) : (
                      <div
                        key={`md-${segIdx}`}
                        data-bot-color={effectiveBotColorInChat ? botColorHex : undefined}
                        style={
                          effectiveBotColorInChat && botColorHex
                            ? ({
                                '--rok-bot-accent': botColorHex,
                                backgroundColor: `color-mix(in srgb, ${botColorHex} 11%, var(--sand-transcript-bubble-agent-fill, var(--rok-assistant-bubble)))`,
                              } as React.CSSProperties)
                            : undefined
                        }
                        className={`rok-go-bubble max-w-full min-w-0 ${bubbleCornersClass} ${effectiveBotColorInChat && botColorHex ? 'rok-bot-tint border' : ''} px-3.5 py-2 bg-[var(--sand-transcript-bubble-agent-fill,var(--rok-assistant-bubble))] text-[var(--rok-assistant-bubble-text)]`}
                      >
                        <MarkdownContent
                          content={seg.content}
                          streaming={isStreaming}
                          highlightQuery={highlightQuery}
                          onReplyCode={handleReplyCode}
                        />
                        {isEdited && segIdx === markdownSegments.length - 1 && (
                          <div className="mt-1 text-[10.5px] opacity-65 text-right">
                            {bi('已编辑', 'edited', lang)}
                          </div>
                        )}
                      </div>
                    ),
                  )}
                </StreamingHeightBubble>
              ) : (
                textContent && (
                  <StreamingHeightBubble
                    streaming={isStreaming}
                    data-bot-color={effectiveBotColorInChat ? botColorHex : undefined}
                    style={
                      effectiveBotColorInChat && botColorHex
                        ? ({
                            '--rok-bot-accent': botColorHex,
                            backgroundColor: `color-mix(in srgb, ${botColorHex} 11%, var(--sand-transcript-bubble-agent-fill, var(--rok-assistant-bubble)))`,
                          } as React.CSSProperties)
                        : undefined
                    }
                    className={`rok-go-bubble max-w-full min-w-0 ${bubbleCornersClass} ${effectiveBotColorInChat && botColorHex ? 'rok-bot-tint border' : ''} px-3.5 py-2 bg-[var(--sand-transcript-bubble-agent-fill,var(--rok-assistant-bubble))] text-[var(--rok-assistant-bubble-text)]`}
                  >
                    <MarkdownContent
                      content={textContent}
                      streaming={isStreaming}
                      highlightQuery={highlightQuery}
                      onReplyCode={handleReplyCode}
                    />
                    {isEdited && (
                      <div className="mt-1 text-[10.5px] opacity-65 text-right">
                        {bi('已编辑', 'edited', lang)}
                      </div>
                    )}
                  </StreamingHeightBubble>
                )
              )}

              {/* Inline Canvas Preview Cards */}
              {canvasTargets.map((ct) => (
                <CanvasPreviewCard key={ct.id} target={ct} />
              ))}

              {/* AfterBubbleImages OUTSIDE below assistant bubble */}
              {renderImagesBlock('mt-1.5')}
            </>
          )}
          {previewUrls.length > 0 && !editing && (
            <div className="w-full space-y-1.5">
              {previewUrls.map((u) => (
                <LinkPreviewCard key={u} url={u} fullWidth={loneLinkMsg} />
              ))}
            </div>
          )}
          <ReactionPills
            pills={reactionPills}
            onToggle={handleReact}
            align={isUser ? 'end' : 'start'}
          />
        </div>

        {/* Desktop hover toolbar (right of assistant bubble, 82px trailing clearance) */}
        {!isUser && !multiSelectMode && (
          <div
            data-testid="msg-hover-clearance-assistant"
            className="hidden sm:flex min-w-[82px] shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
          >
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
