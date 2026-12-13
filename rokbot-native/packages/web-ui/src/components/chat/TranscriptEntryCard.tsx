import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Monitor,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Reply,
  ShieldAlert,
  RotateCcw,
  Smile,
  Sparkles,
  SmilePlus,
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
import { useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type LightboxImageItem, type RightPanelTab } from '@/stores/ui-store';
import { api, normaliseWidgetResponseValue } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { MarkdownContent } from './MarkdownContent';
import { MessagePopover, ReactionPills, type MessagePopoverAction } from './MessagePopover';
import { getReactionPills, pointAnchor, type Rect } from '@/lib/reactions';
import { isVoiceCallReceiptEntry, VoiceCallReceiptCard } from './VoiceCallReceiptCard';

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
      className="mt-2 block max-w-md rounded-[12px] border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)]/70 transition overflow-hidden no-underline text-left"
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

function renderHighlightedSegment(segment: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return segment;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  if (!re.test(segment)) return segment;
  return segment.split(re).map((chunk, i) =>
    chunk.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={i}
        data-testid="chat-find-mark"
        className="bg-[#FEF08A] dark:bg-[#854D0E]/70 text-inherit rounded-[3px] px-0.5"
      >
        {chunk}
      </mark>
    ) : (
      <React.Fragment key={i}>{chunk}</React.Fragment>
    ),
  );
}

const UserTextWithMentions: React.FC<{ text: string; highlightQuery?: string }> = ({
  text,
  highlightQuery,
}) => {
  const agents = useRosterStore((s) => s.agents);
  const byName = React.useMemo(() => {
    const m = new Map<string, (typeof agents)[number]>();
    for (const a of agents) {
      m.set(a.name.toLowerCase(), a);
    }
    return m;
  }, [agents]);

  const parts = text.split(/(@[^\s@]+)/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('@') && part.length > 1) {
          const matched = byName.get(part.slice(1).toLowerCase());
          if (matched) {
            return (
              <span
                key={idx}
                data-testid={`mention-chip-${matched.id}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 mx-0.5 rounded-full bg-white/15 align-middle text-[13.5px] font-semibold"
              >
                <RokBotLivingAvatar
                  id={matched.id}
                  name={matched.name}
                  avatarStyle={(matched as { avatarStyle?: string }).avatarStyle}
                  avatarShape={(matched as { avatarShape?: string }).avatarShape}
                  avatarColor={(matched as { avatarColor?: string }).avatarColor}
                  avatarUrl={matched.avatarUrl}
                  avatarDataUrl={matched.avatarDataUrl}
                  size={16}
                />
                <span>{matched.name}</span>
              </span>
            );
          }
        }
        return (
          <React.Fragment key={idx}>
            {renderHighlightedSegment(part, highlightQuery)}
          </React.Fragment>
        );
      })}
    </>
  );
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
  isHighlighted?: boolean;
  highlightQuery?: string;
  onOpenToolDrawer: (call: ToolCallTranscriptEntry, result?: ToolResultTranscriptEntry) => void;
  onJumpToEntry?: (entryId: string) => void;
  onOpenDetailTab?: (tab: RightPanelTab) => void;
}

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

function formatMediaClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

const WAVEFORM_BARS = [
  0.34, 0.58, 0.42, 0.86, 0.65, 0.48, 0.92, 0.74, 0.52, 0.38, 0.79, 0.95,
  0.62, 0.44, 0.84, 0.68, 0.51, 0.89, 0.71, 0.46, 0.63, 0.49, 0.76, 0.41,
];

const AudioWaveformBubble: React.FC<{
  src: string;
  name: string;
  isUser: boolean;
  onDownload: () => void;
}> = ({ src, name, onDownload }) => {
  const audioRef = React.useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const cycleSpeed = () => {
    const next: 1 | 1.5 | 2 = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  const seekToBar = (idx: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const ratio = (idx + 0.5) / WAVEFORM_BARS.length;
    el.currentTime = ratio * duration;
    setCurrentTime(el.currentTime);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      data-testid="audio-waveform-bubble"
      className="flex items-center gap-2 px-2.5 py-1.5 rounded-[26px] w-fit min-w-[230px] max-w-[340px] border bg-[var(--rok-bg-card)] border-[var(--rok-border)] text-[var(--rok-text-primary)] shadow-xs"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause' : 'Play'}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition bg-[var(--rok-accent)] text-[var(--rok-accent-text)] hover:opacity-90"
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-[2px] h-5 cursor-pointer" aria-label={name}>
          {WAVEFORM_BARS.map((amp, i) => {
            const active = i / WAVEFORM_BARS.length <= progress;
            return (
              <button
                key={i}
                type="button"
                onClick={() => seekToBar(i)}
                style={{ height: `${Math.round(3 + amp * 17)}px` }}
                className={`w-[2px] rounded-full transition-colors cursor-pointer ${
                  active ? 'bg-[var(--rok-blue-accent)]' : 'bg-[var(--rok-text-muted)]/35'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10.5px] text-[var(--rok-text-muted)] font-mono mt-0.5">
          <span>
            {formatMediaClock(currentTime)}
            {duration > 0 ? ` / ${formatMediaClock(duration)}` : ''}
          </span>
          <span className="truncate max-w-[115px] ml-2 font-sans">{name}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        className="h-6 px-2 rounded-full text-[10.5px] font-mono font-semibold shrink-0 cursor-pointer bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] hover:opacity-80"
      >
        {speed}x
      </button>
      <button
        type="button"
        onClick={onDownload}
        aria-label="Download audio"
        className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] hover:bg-[var(--rok-bg-surface-2)] shrink-0 cursor-pointer transition"
      >
        <Download className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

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
  const lang = useSessionStore((s) => s.lang);
  const ok = payload.exitCode === undefined || payload.exitCode === 0;
  const output = [payload.stdout, payload.stderr].filter(Boolean).join('\n').trim();
  return (
    <div
      data-testid="box-exec-formatted-card"
      className="my-1.5 max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-[var(--rok-text-primary)] cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-[var(--rok-text-secondary)] shrink-0" />
          <span className="font-mono truncate">{label || 'box_exec'}</span>
          {payload.exitCode !== undefined && (
            <span
              className={`text-[10.5px] px-1.5 py-0.5 rounded-full font-mono ${
                ok
                  ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
                  : 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
              }`}
            >
              exit {payload.exitCode}
            </span>
          )}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-[var(--rok-text-muted)] transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && (
        <pre className="px-3 py-2 border-t border-[var(--rok-border)] text-[12px] font-mono text-[var(--rok-text-secondary)] whitespace-pre-wrap break-words max-h-64 overflow-auto m-0">
          {output || bi('无输出', 'No output', lang)}
        </pre>
      )}
    </div>
  );
};

const ApprovalCard: React.FC<{ agentId: string; entry: ApprovalTranscriptEntry }> = ({
  agentId,
  entry,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const resolveApproval = useChatStore((s) => s.resolveApproval);
  const submitSecret = useChatStore((s) => s.submitSecret);
  const pushToast = useUiStore((s) => s.pushToast);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [secretVal, setSecretVal] = useState('');

  useEffect(() => {
    if (entry.status !== 'pending' || !entry.expiresAtMs) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [entry.status, entry.expiresAtMs]);

  const remainingSec =
    entry.expiresAtMs && entry.status === 'pending'
      ? Math.max(0, Math.ceil((entry.expiresAtMs - now) / 1000))
      : null;

  const isExpired = entry.status === 'expired' || (remainingSec !== null && remainingSec <= 0);

  if (entry.status !== 'pending' || isExpired) {
    const label =
      entry.status === 'approved'
        ? bi('已允许', 'Allowed', lang)
        : entry.status === 'always-allowed'
          ? bi('始终允许', 'Always allowed', lang)
          : entry.status === 'denied'
            ? bi('已拒绝', 'Denied', lang)
            : bi('已过期', 'Expired', lang);
    return (
      <div
        data-testid={`approval-card-${entry.id}`}
        className="my-1.5 px-3.5 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] inline-flex items-center gap-2 text-[13px] text-[var(--rok-text-secondary)]"
      >
        <ShieldAlert className="w-4 h-4 text-[var(--rok-text-muted)]" />
        <span className="font-medium">{entry.title || entry.approvalType}</span>
        <span>·</span>
        <span className="font-semibold">{label}</span>
      </div>
    );
  }

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleDecision = async (decision: 'deny' | 'allow-once' | 'always') => {
    setBusy(true);
    try {
      await resolveApproval(agentId, entry.id, entry.approvalType, decision);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretVal) return;
    setBusy(true);
    try {
      await submitSecret(agentId, entry.id, secretVal);
      setSecretVal('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const categoryLabel =
    entry.approvalType === 'local-tool-permission'
      ? bi('本地工具', 'Local Tool', lang)
      : entry.approvalType === 'connector-grant'
        ? bi('连接器授权', 'Connector', lang)
        : entry.approvalType === 'credential-request'
          ? bi('凭据请求', 'Credential', lang)
          : bi('电脑 / 安全审批', 'Computer', lang);

  return (
    <div
      data-testid={`approval-card-${entry.id}`}
      className="my-2 max-w-md bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-[20px] p-4 space-y-3"
      style={{ boxShadow: '0 2px 12px var(--rok-shadow-ambient)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--rok-text-primary)]">
          <span className="w-6 h-6 rounded-[7px] bg-[var(--rok-bg-surface-2)] flex items-center justify-center">
            {entry.approvalType === 'credential-request' ? (
              <KeyRound className="w-3.5 h-3.5" />
            ) : (
              <Monitor className="w-3.5 h-3.5" />
            )}
          </span>
          <span>{categoryLabel}</span>
        </div>
        {remainingSec !== null && (
          <span
            data-testid={`approval-countdown-${entry.id}`}
            className="text-[12px] font-mono text-[var(--rok-warning)] flex items-center gap-1"
          >
            <Clock className="w-3 h-3" />
            {formatCountdown(remainingSec)}
          </span>
        )}
      </div>

      <div>
        <div className="text-[17px] font-bold text-[var(--rok-text-primary)]">
          {entry.title || bi('需要你的确认', 'Approval required', lang)}
        </div>
        {(entry.subtitle || entry.reason) && (
          <p className="text-[13.5px] text-[var(--rok-text-secondary)] mt-0.5">
            {entry.subtitle || entry.reason}
          </p>
        )}
      </div>

      {(entry.detail || entry.command) && (
        <pre className="p-2.5 rounded-[12px] bg-[var(--rok-bg-code-block)] border border-[var(--rok-border-subtle)] text-[12.5px] font-mono text-[var(--rok-code-command)] overflow-x-auto whitespace-pre-wrap break-all m-0">
          {entry.detail || entry.command}
        </pre>
      )}

      {entry.approvalType === 'credential-request' ? (
        <form onSubmit={handleSecret} className="flex gap-2">
          <input
            type="password"
            value={secretVal}
            onChange={(e) => setSecretVal(e.target.value)}
            placeholder={bi('输入凭据或密钥…', 'Enter secret…', lang)}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[13.5px] outline-none"
          />
          <button
            type="submit"
            disabled={busy || !secretVal}
            className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13px] font-semibold cursor-pointer"
          >
            {bi('提交', 'Submit', lang)}
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid={`approval-deny-${entry.id}`}
            disabled={busy}
            onClick={() => void handleDecision('deny')}
            className="h-9 px-4 rounded-[var(--rok-radius-pill)] bg-[var(--rok-bg-surface-2)] text-[13.5px] font-medium hover:opacity-85 cursor-pointer"
          >
            {bi('拒绝', 'Deny', lang)}
          </button>
          <button
            type="button"
            data-testid={`approval-always-${entry.id}`}
            disabled={busy}
            onClick={() => void handleDecision('always')}
            className="h-9 px-3.5 rounded-[var(--rok-radius-pill)] bg-[var(--rok-bg-surface-2)] text-[13px] font-medium hover:opacity-85 cursor-pointer"
          >
            {bi('始终允许', 'Always allow', lang)}
          </button>
          <button
            type="button"
            data-testid={`approval-allow-${entry.id}`}
            disabled={busy}
            onClick={() => void handleDecision('allow-once')}
            className="h-9 px-4 rounded-[var(--rok-radius-pill)] bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13.5px] font-semibold hover:opacity-90 cursor-pointer"
          >
            {bi('允许一次', 'Allow once', lang)}
          </button>
        </div>
      )}
    </div>
  );
};

export function resolveWidgetOptionLabel(opt: unknown): string {
  if (typeof opt === 'string') return opt;
  if (opt && typeof opt === 'object') {
    const rec = opt as Record<string, unknown>;
    for (const key of ['label', 'text', 'title', 'value', 'id'] as const) {
      const v = rec[key];
      if (typeof v === 'string' && v.trim().length > 0) return v;
    }
  }
  return normaliseWidgetResponseValue(opt) || JSON.stringify(opt);
}

export function resolveWidgetOptionValue(opt: unknown): string {
  return normaliseWidgetResponseValue(opt);
}

const FormCard: React.FC<{ agentId: string; entry: FormTranscriptEntry }> = ({ agentId, entry }) => {
  const lang = useSessionStore((s) => s.lang);
  const respondToWidget = useChatStore((s) => s.respondToWidget);
  const dismissWidget = useChatStore((s) => s.dismissWidget);
  const submitUserForm = useChatStore((s) => s.submitUserForm);
  const dismissUserForm = useChatStore((s) => s.dismissUserForm);
  const pushToast = useUiStore((s) => s.pushToast);

  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const f of entry.fields ?? []) {
      if (f.defaultValue !== undefined) init[f.id] = f.defaultValue;
    }
    return init;
  });
  const [stepIdx, setStepIdx] = useState(0);
  const [stepSelections, setStepSelections] = useState<Record<number, string[]>>({});
  const [stepCustomInputs, setStepCustomInputs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);

  if (entry.resolved) {
    const summaryText =
      entry.status === 'dismissed'
        ? bi('已跳过', 'Dismissed', lang)
        : typeof entry.value === 'string' && entry.value.trim()
          ? entry.value.trim()
          : null;
    return (
      <div
        data-testid={`form-card-${entry.id}`}
        className="my-1.5 px-3.5 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] inline-flex items-center gap-2 text-[13px] text-[var(--rok-text-secondary)] max-w-md"
      >
        <CheckCircle2 className="w-4 h-4 text-[var(--rok-success)] shrink-0" />
        <span className="truncate">{entry.title || entry.prompt || bi('已回答', 'Answered', lang)}</span>
        {summaryText && (
          <span className="text-[12px] text-[var(--rok-text-muted)] truncate max-w-[180px]">
            · {summaryText}
          </span>
        )}
      </div>
    );
  }

  const options = Array.isArray(entry.options) ? entry.options : [];
  const fieldsCount = entry.fields?.length ?? 0;
  const steps = Array.isArray(entry.steps) && entry.steps.length >= 2 ? entry.steps : null;
  const isWidgetCard = fieldsCount === 0 && (entry.formType === 'widget' || options.length > 0 || Boolean(steps));
  const activeStepIndex = steps ? Math.min(stepIdx, steps.length - 1) : 0;
  const currentStep = steps
    ? steps[activeStepIndex]!
    : {
        prompt: entry.prompt ?? '',
        options,
        multiSelect: entry.multiSelect,
        allowCustom: entry.allowCustom,
      };
  const stepOptions = Array.isArray(currentStep.options) ? currentStep.options : [];
  const isMultiSelect = currentStep.multiSelect === true;
  const allowsCustom = currentStep.allowCustom === true || (isWidgetCard && stepOptions.length === 0);
  const currentSelected = stepSelections[activeStepIndex] ?? [];
  const currentCustom = stepCustomInputs[activeStepIndex] ?? '';

  const showSendError = (err: unknown) => {
    const msg = err instanceof Error && err.message.trim() ? err.message : bi('发送失败', 'Failed to send', lang);
    pushToast(msg, 'danger');
  };

  const sendWidgetValue = async (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await respondToWidget(agentId, entry.id, trimmed);
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  const commitStepAnswer = async (answerLines: string[]) => {
    const cleaned = answerLines.map((l) => l.trim()).filter((l) => l.length > 0);
    if (cleaned.length === 0) return;
    const nextSelections = { ...stepSelections, [activeStepIndex]: cleaned };
    setStepSelections(nextSelections);
    if (!steps) {
      await sendWidgetValue(cleaned.join('\n'));
      return;
    }
    if (activeStepIndex < steps.length - 1) {
      setStepIdx(activeStepIndex + 1);
      return;
    }
    const merged = steps
      .map((s, idx) => {
        const promptLine = s.prompt.replace(/\s+/g, ' ').trim();
        const ans = (nextSelections[idx] ?? []).join('\n');
        return `${promptLine}\n${ans}`;
      })
      .join('\n\n');
    await sendWidgetValue(merged);
  };

  const handleWidgetOption = async (opt: unknown) => {
    const val = resolveWidgetOptionValue(opt).trim();
    if (!val) return;
    if (isMultiSelect) {
      setStepSelections((prev) => {
        const existing = prev[activeStepIndex] ?? [];
        const next = existing.includes(val)
          ? existing.filter((x) => x !== val)
          : [...existing, val];
        return { ...prev, [activeStepIndex]: next };
      });
      return;
    }
    await commitStepAnswer([val]);
  };

  const handleStepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parts: string[] = isMultiSelect ? [...currentSelected] : [];
    const customTrimmed = currentCustom.trim();
    if (customTrimmed) parts.push(customTrimmed);
    await commitStepAnswer(parts);
  };

  const handleDismiss = async () => {
    setBusy(true);
    try {
      if (entry.formType === 'widget') {
        await dismissWidget(agentId, entry.id);
      } else {
        await dismissUserForm(agentId, entry.id);
      }
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await submitUserForm(agentId, entry.id, values);
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid={`form-card-${entry.id}`}
      className="my-2 max-w-md bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[var(--rok-radius-card)] p-4 shadow-sm space-y-3"
    >
      {entry.title && <div className="text-[16px] font-bold">{entry.title}</div>}
      {entry.prompt && (!steps || entry.prompt !== currentStep.prompt) && (
        <div className="text-[14.5px] font-medium">{entry.prompt}</div>
      )}
      {entry.description && (
        <p className="text-[13px] text-[var(--rok-text-secondary)]">{entry.description}</p>
      )}

      {isWidgetCard && (
        <div className="space-y-2.5">
          {steps && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--rok-text-muted)]">
              <span className="font-medium text-[var(--rok-text-primary)] text-[14px]">
                {currentStep.prompt}
              </span>
              <span className="shrink-0 font-mono">
                {activeStepIndex + 1} / {steps.length}
              </span>
            </div>
          )}

          {stepOptions.length > 0 && (
            <div className="space-y-2">
              {stepOptions.map((opt, idx) => {
                const label = resolveWidgetOptionLabel(opt);
                const val = resolveWidgetOptionValue(opt).trim();
                const optObj = opt && typeof opt === 'object' ? (opt as Record<string, unknown>) : null;
                const desc = typeof optObj?.description === 'string' ? optObj.description : undefined;
                const style = typeof optObj?.style === 'string' ? optObj.style : 'default';
                const selectedOpt = isMultiSelect && val.length > 0 && currentSelected.includes(val);
                const variantClass = selectedOpt
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-[var(--rok-accent)]'
                  : style === 'primary'
                    ? 'bg-[var(--rok-accent)]/12 border-[var(--rok-accent)]/40 hover:bg-[var(--rok-accent)]/20 text-[var(--rok-text-primary)]'
                    : style === 'danger'
                      ? 'bg-[var(--rok-danger)]/10 border-[var(--rok-danger)]/35 hover:bg-[var(--rok-danger)]/20 text-[var(--rok-danger)]'
                      : 'bg-[var(--rok-bg-surface-2)] border-transparent hover:bg-[var(--rok-border)] text-[var(--rok-text-primary)]';

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={busy}
                    aria-pressed={isMultiSelect ? selectedOpt : undefined}
                    onClick={() => void handleWidgetOption(opt)}
                    className={`w-full py-2.5 px-4 rounded-full border text-[14px] font-medium text-left transition cursor-pointer disabled:opacity-50 ${variantClass}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>{label}</span>
                      {selectedOpt && <Check className="w-4 h-4 shrink-0" />}
                    </div>
                    {desc && (
                      <div className="text-[12px] opacity-75 font-normal mt-0.5">{desc}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {(allowsCustom || isMultiSelect) && (
            <form onSubmit={handleStepSubmit} className="space-y-2 pt-0.5">
              {allowsCustom && (
                <input
                  type="text"
                  disabled={busy}
                  value={currentCustom}
                  onChange={(e) =>
                    setStepCustomInputs((prev) => ({ ...prev, [activeStepIndex]: e.target.value }))
                  }
                  placeholder={bi('输入回答…', 'Type your reply…', lang)}
                  className="w-full h-10 px-3.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
                />
              )}
              <div className="flex items-center justify-end gap-2">
                {steps && activeStepIndex > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                    className="h-8 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-medium cursor-pointer"
                  >
                    {bi('上一步', 'Back', lang)}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    busy ||
                    ((!isMultiSelect || currentSelected.length === 0) && currentCustom.trim().length === 0)
                  }
                  className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {steps && activeStepIndex < steps.length - 1
                    ? bi('下一步', 'Next', lang)
                    : bi('提交', 'Submit', lang)}
                </button>
              </div>
            </form>
          )}

          <div className="flex items-center justify-between pt-0.5">
            <div>
              {steps && activeStepIndex > 0 && !allowsCustom && !isMultiSelect && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                  className="text-[12.5px] text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
                >
                  {bi('上一步', 'Back', lang)}
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDismiss()}
              className="text-[12.5px] text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
            >
              {bi('忽略此问题', 'Dismiss', lang)}
            </button>
          </div>
        </div>
      )}

      {fieldsCount > 0 && (
        <form onSubmit={handleFormSubmit} className="space-y-3">
          {entry.fields.map((field) => (
            <div key={field.id}>
              <label className="block text-[12.5px] font-semibold text-[var(--rok-text-secondary)] mb-1">
                {field.label}
                {field.required ? ' *' : ''}
              </label>
              {field.type === 'textarea' ? (
                <textarea
                  rows={3}
                  required={field.required}
                  placeholder={field.placeholder}
                  value={String(values[field.id] ?? '')}
                  onChange={(e) => setValues((v) => ({ ...v, [field.id]: e.target.value }))}
                  className="w-full p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
                />
              ) : field.type === 'select' ? (
                <select
                  required={field.required}
                  value={String(values[field.id] ?? '')}
                  onChange={(e) => setValues((v) => ({ ...v, [field.id]: e.target.value }))}
                  className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
                >
                  <option value="">{bi('请选择', 'Select…', lang)}</option>
                  {(field.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : field.type === 'boolean' ? (
                <label className="flex items-center gap-2 text-[14px]">
                  <input
                    type="checkbox"
                    checked={Boolean(values[field.id])}
                    onChange={(e) => setValues((v) => ({ ...v, [field.id]: e.target.checked }))}
                  />
                  <span>{field.placeholder || bi('启用', 'Yes', lang)}</span>
                </label>
              ) : (
                <input
                  type={
                    field.type === 'secret'
                      ? 'password'
                      : field.type === 'number'
                        ? 'number'
                        : 'text'
                  }
                  required={field.required}
                  placeholder={field.placeholder}
                  value={String(values[field.id] ?? '')}
                  onChange={(e) =>
                    setValues((v) => ({
                      ...v,
                      [field.id]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
                />
              )}
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDismiss()}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[13.5px] font-medium cursor-pointer"
            >
              {bi('忽略', 'Dismiss', lang)}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13.5px] font-semibold cursor-pointer"
            >
              {bi('提交', 'Submit', lang)}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export const TranscriptEntryCard: React.FC<EntryCardProps> = ({
  agentId,
  item,
  allEntries,
  allImages,
  isGroup = false,
  showAuthorHeader,
  isHighlighted = false,
  highlightQuery = '',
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
  const [speaking, setSpeaking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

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
            <Sparkles className="w-3.5 h-3.5" />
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
            <div className="px-3 py-2 border-t border-[var(--rok-border)] text-[13px] text-[var(--rok-text-secondary)] whitespace-pre-wrap">
              {text}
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
    return <FormCard agentId={agentId} entry={entry as FormTranscriptEntry} />;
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
    return (
      <div data-testid={`subagent-card-${entry.id}`} className="my-1.5">
        <div className="inline-block max-w-full bg-[var(--rok-tool-bubble)] rounded-[14px] border border-[var(--rok-border)] overflow-hidden">
          <button
            type="button"
            onClick={() => setSubagentOpen((o) => !o)}
            className="px-3 py-1.5 flex items-center gap-2 text-[12.5px] font-medium cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5 text-[var(--rok-blue-accent)]" />
            <span>{sub.name || sub.title}</span>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--rok-bg-card)] text-[var(--rok-text-muted)]">
              {sub.status}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${subagentOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {subagentOpen && sub.summary && (
            <div className="px-3 py-2 border-t border-[var(--rok-border)] text-[13px] text-[var(--rok-text-secondary)]">
              {sub.summary}
            </div>
          )}
        </div>
      </div>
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
  const attachments: Array<{
    kind: string;
    path?: string;
    url?: string;
    name: string;
    mimeType?: string;
  }> = [];

  if (entry.kind === 'user-attachment') {
    const ua = entry as { file_path: string; file_name: string; mimeType?: string; mime_type?: string; type?: string; url?: string };
    const mime = ua.mimeType ?? ua.mime_type ?? '';
    const kind = inferAttachmentKind(ua.file_name, mime);
    attachments.push({
      kind,
      path: ua.file_path,
      url: buildAttachmentStreamUrl(agentId, { path: ua.file_path, url: ua.url }),
      name: ua.file_name,
      mimeType: mime,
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
    if (!textContent.trim() || speaking) return;
    setSpeaking(true);
    try {
      const res = await api.synthesizeSpeech(textContent, agentId);
      const audio = new Audio(`data:${res.mimeType || 'audio/mpeg'};base64,${res.audio}`);
      await audio.play();
    } catch {
      pushToast(bi('语音合成不可用', 'TTS unavailable', lang), 'warning');
    } finally {
      setSpeaking(false);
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
  const hasUserTextBubble = Boolean(quotedTarget || editing || textContent);

  const renderAttachmentsBlock = (standaloneUser: boolean) => (
    <>
      {imageAtts.length > 0 && (
        <div
          className={`grid gap-1.5 ${
            imageAtts.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          } ${!standaloneUser && textContent ? 'mb-2' : ''}`}
        >
          {imageAtts.map((img, i) => (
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
          ))}
        </div>
      )}

      {otherAtts.map((att, idx) => {
        const streamUrl = buildAttachmentStreamUrl(agentId, att);
        if (att.kind === 'audio' && streamUrl) {
          return (
            <AudioWaveformBubble
              key={idx}
              src={streamUrl}
              name={att.name}
              isUser={isUser}
              onDownload={() => void handleDownloadFile(att)}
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
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-black/80 text-white text-[12px]">
                <span className="truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => void handleDownloadFile(att)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 cursor-pointer shrink-0"
                >
                  <Download className="w-3 h-3" />
                  <span>{bi('保存', 'Save', lang)}</span>
                </button>
              </div>
            </div>
          );
        }
        const extBadge = att.name.includes('.')
          ? att.name.split('.').pop()?.slice(0, 5).toUpperCase()
          : 'FILE';
        return (
          <button
            key={idx}
            type="button"
            onClick={() => void handleDownloadFile(att)}
            className="flex items-center gap-2.5 px-3 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[var(--rok-text-primary)] text-[13px] shadow-xs hover:bg-[var(--rok-bg-surface-2)]/70 transition cursor-pointer max-w-full"
          >
            <FileText className="w-4 h-4 shrink-0 text-[var(--rok-text-secondary)]" />
            <span className="truncate max-w-[200px]">{att.name}</span>
            {extBadge && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] shrink-0">
                {extBadge}
              </span>
            )}
            <Download className="w-3.5 h-3.5 shrink-0 text-[var(--rok-text-muted)]" />
          </button>
        );
      })}
    </>
  );

  return (
    <div
      data-testid={`transcript-entry-${entry.id}`}
      data-highlighted={isHighlighted ? 'true' : undefined}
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
      className={`group flex items-end gap-2 my-1.5 rounded-[16px] transition-all ${
        isUser ? 'justify-end' : 'justify-start'
      } ${multiSelectMode && !deletable ? 'opacity-45' : ''} ${
        isHighlighted
          ? 'ring-2 ring-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/8 px-1.5 py-1 rok-anchor-highlight'
          : ''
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
        {/* Desktop hover toolbar (left of user bubble) */}
        {isUser && !multiSelectMode && (
          <div className="hidden sm:flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="text-[11px] text-[var(--rok-text-muted)] mr-1">
              {formatExactClock(entry.timestampMs ?? Date.now(), timeZone)}
            </span>
            <button
              type="button"
              onClick={(e) => openMenuFromButton(e, false)}
              aria-label="More"
              className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
            {deletable && (
              <button
                type="button"
                onClick={handleQuote}
                aria-label="Quote"
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] cursor-pointer"
              >
                <Reply className="w-3.5 h-3.5" />
              </button>
            )}
            {canReact && (
              <button
                type="button"
                data-testid="msg-react-btn"
                onClick={(e) => openMenuFromButton(e, true)}
                aria-label="React"
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] transition-colors cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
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

          {isUser && attachments.length > 0 && renderAttachmentsBlock(true)}

          {(!isUser || hasUserTextBubble) && (
            <div
              data-bot-color={!isUser && effectiveBotColorInChat ? botColorHex : undefined}
              style={
                !isUser && effectiveBotColorInChat && botColorHex
                  ? {
                      borderWidth: 1,
                      borderStyle: 'solid',
                      borderColor: `color-mix(in srgb, ${botColorHex} 24%, transparent)`,
                    }
                  : undefined
              }
              className={`max-w-full min-w-0 rounded-[var(--rok-radius-bubble)] px-3.5 py-2.5 ${
                isUser
                  ? 'bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)]'
                  : 'bg-[var(--rok-assistant-bubble)] text-[var(--rok-assistant-bubble-text)]'
              }`}
            >
              {quotedTarget && (
                <button
                  type="button"
                  onClick={() => replyToId && onJumpToEntry?.(replyToId)}
                  style={
                    !isUser && effectiveBotColorInChat && botColorHex
                      ? { borderLeftColor: botColorHex }
                      : undefined
                  }
                  className="w-full text-left mb-2 pl-2.5 border-l-2 border-[var(--rok-blue-accent)] text-[12px] opacity-80 line-clamp-2 cursor-pointer"
                >
                  {quotedExcerpt || '[Message]'}
                </button>
              )}

              {!isUser && attachments.length > 0 && renderAttachmentsBlock(false)}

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
                textContent &&
                (isUser ? (
                  <div className="text-[15.5px] leading-[1.45] whitespace-pre-wrap break-words">
                    <UserTextWithMentions text={textContent} highlightQuery={highlightQuery} />
                  </div>
                ) : (() => {
                  const parsedExec = !isStreaming ? tryParseBoxExecPayload(textContent) : null;
                  if (parsedExec) {
                    return <RawBoxExecCard payload={parsedExec} />;
                  }
                  return (
                    <MarkdownContent
                      content={textContent}
                      streaming={isStreaming}
                      highlightQuery={highlightQuery}
                    />
                  );
                })())
              )}
              {isEdited && !editing && (
                <div className="mt-1 text-[10.5px] opacity-65 text-right">
                  {bi('已编辑', 'edited', lang)}
                </div>
              )}
            </div>
          )}
          {previewUrl && !editing && <LinkPreviewCard url={previewUrl} />}
          <ReactionPills
            pills={reactionPills}
            onToggle={handleReact}
            align={isUser ? 'end' : 'start'}
          />
        </div>

        {/* Desktop hover toolbar (right of assistant bubble): 😊 ↩ ⋯ */}
        {!isUser && !multiSelectMode && (
          <div className="hidden sm:flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
            {canReact && (
              <button
                type="button"
                data-testid="msg-react-btn"
                onClick={(e) => openMenuFromButton(e, true)}
                aria-label="React"
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] transition-colors cursor-pointer"
              >
                <Smile className="w-3.5 h-3.5" />
              </button>
            )}
            {deletable && (
              <button
                type="button"
                onClick={handleQuote}
                aria-label="Quote"
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] cursor-pointer"
              >
                <Reply className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => openMenuFromButton(e, false)}
              aria-label="More"
              className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-[var(--rok-text-muted)] ml-1">
              {formatExactClock(entry.timestampMs ?? Date.now(), timeZone)}
            </span>
          </div>
        )}
      </div>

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
