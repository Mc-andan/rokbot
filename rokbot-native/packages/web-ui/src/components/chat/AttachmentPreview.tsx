import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  FileArchive,
  FileAudio,
  FileCode,
  FileCode2,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileTerminal,
  FileText,
  FileVideo,
  Globe,
  Loader2,
  Music,
  Pause,
  Play,
  Presentation,
  RotateCcw,
  RotateCw,
  Table,
  Volume2,
} from 'lucide-react';
import { bi, formatBytes } from '@/lib/i18n';
import { api } from '@/transport';
import { Modal } from '@/components/common/Modal';
import {
  WaveformScrubBars,
  cycleWaveformSpeed,
  formatMediaClock,
  formatWaveformSpeed,
  type WaveformSpeed,
} from './AudioWaveformBubble';
import { MarkdownContent } from './MarkdownContent';

export interface FileVisualSpec {
  category: string;
  color: string;
  Icon: React.FC<{ className?: string }>;
}

/** 17 colored file type icon mappings for FileAttachmentCard. */
export const FILE_VISUAL_THEMES: Record<string, FileVisualSpec> = {
  pdf: { category: 'pdf', color: '#E5484D', Icon: FileText },
  word: { category: 'word', color: '#2563EB', Icon: FileText },
  sheet: { category: 'sheet', color: '#16A34A', Icon: FileSpreadsheet },
  csv: { category: 'csv', color: '#059669', Icon: Table },
  slides: { category: 'slides', color: '#EA580C', Icon: Presentation },
  markdown: { category: 'markdown', color: '#4F46E5', Icon: FileCode2 },
  text: { category: 'text', color: '#6B7280', Icon: FileText },
  data: { category: 'data', color: '#0891B2', Icon: FileJson },
  script: { category: 'script', color: '#D97706', Icon: FileCode },
  backend: { category: 'backend', color: '#7C3AED', Icon: FileCode },
  web: { category: 'web', color: '#DB2777', Icon: Globe },
  shell: { category: 'shell', color: '#334155', Icon: FileTerminal },
  sql: { category: 'sql', color: '#0284C7', Icon: Database },
  archive: { category: 'archive', color: '#CA8A04', Icon: FileArchive },
  audio: { category: 'audio', color: '#EC4899', Icon: FileAudio },
  video: { category: 'video', color: '#8B5CF6', Icon: FileVideo },
  image: { category: 'image', color: '#10B981', Icon: FileImage },
};

const EXT_TO_CATEGORY: Record<string, keyof typeof FILE_VISUAL_THEMES> = {
  pdf: 'pdf',
  doc: 'word', docx: 'word', rtf: 'word', odt: 'word',
  xls: 'sheet', xlsx: 'sheet', ods: 'sheet', numbers: 'sheet',
  csv: 'csv', tsv: 'csv',
  ppt: 'slides', pptx: 'slides', key: 'slides', odp: 'slides',
  md: 'markdown', mdx: 'markdown', markdown: 'markdown',
  txt: 'text', log: 'text', ini: 'text', env: 'text', conf: 'text',
  json: 'data', yaml: 'data', yml: 'data', toml: 'data', xml: 'data',
  js: 'script', ts: 'script', tsx: 'script', jsx: 'script', mjs: 'script', cjs: 'script',
  py: 'backend', rb: 'backend', go: 'backend', rs: 'backend', java: 'backend', kt: 'backend', swift: 'backend', c: 'backend', cpp: 'backend', h: 'backend',
  html: 'web', htm: 'web', css: 'web', scss: 'web', less: 'web',
  sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell', ps1: 'shell',
  sql: 'sql', db: 'sql', sqlite: 'sql',
  zip: 'archive', tar: 'archive', gz: 'archive', bz2: 'archive', '7z': 'archive', rar: 'archive',
  mp3: 'audio', m4a: 'audio', wav: 'audio', ogg: 'audio', aac: 'audio', flac: 'audio', opus: 'audio', weba: 'audio',
  mp4: 'video', mov: 'video', webm: 'video', mkv: 'video', avi: 'video', m4v: 'video', ogv: 'video',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image', heic: 'image', ico: 'image',
};

export function extractFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) return '';
  return filename.slice(dot + 1).toLowerCase();
}

export function resolveFileVisual(filename: string, mimeType?: string): FileVisualSpec {
  const ext = extractFileExtension(filename);
  const cat = EXT_TO_CATEGORY[ext];
  if (cat && FILE_VISUAL_THEMES[cat]) return FILE_VISUAL_THEMES[cat]!;
  const m = (mimeType ?? '').toLowerCase();
  if (m.startsWith('audio/')) return FILE_VISUAL_THEMES.audio!;
  if (m.startsWith('video/')) return FILE_VISUAL_THEMES.video!;
  if (m.startsWith('image/')) return FILE_VISUAL_THEMES.image!;
  if (m === 'application/pdf') return FILE_VISUAL_THEMES.pdf!;
  if (m.includes('html')) return FILE_VISUAL_THEMES.web!;
  if (m.includes('csv')) return FILE_VISUAL_THEMES.csv!;
  if (m.includes('markdown')) return FILE_VISUAL_THEMES.markdown!;
  return FILE_VISUAL_THEMES.text!;
}

/** Strips file extension (shown in badge) and applies middle-ellipsis truncation. */
export function formatStrippedMiddleEllipsis(filename: string, maxLen = 26): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  if (stem.length <= maxLen) return stem;
  const keepHead = Math.ceil((maxLen - 1) * 0.58);
  const keepTail = Math.max(4, maxLen - 1 - keepHead);
  return `${stem.slice(0, keepHead)}…${stem.slice(-keepTail)}`;
}

export type InlineDocumentPreviewKind = 'pdf' | 'html' | 'markdown' | 'csv' | 'text';

export function detectDocumentPreviewKind(filename: string, mimeType?: string): InlineDocumentPreviewKind | null {
  const ext = extractFileExtension(filename);
  const m = (mimeType ?? '').toLowerCase();
  if (ext === 'pdf' || m === 'application/pdf') return 'pdf';
  if (ext === 'html' || ext === 'htm' || m === 'text/html') return 'html';
  if (ext === 'md' || ext === 'mdx' || ext === 'markdown' || m === 'text/markdown') return 'markdown';
  if (ext === 'csv' || ext === 'tsv' || m === 'text/csv') return 'csv';
  if (ext === 'txt' || ext === 'json' || ext === 'log' || ext === 'yaml' || ext === 'yml' || m.startsWith('text/')) {
    return 'text';
  }
  return null;
}

export function parseCsvRows(csvText: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export const FileAttachmentCard: React.FC<{
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  durationMs?: number;
  lang?: 'zh' | 'en';
  onOpen: () => void;
  onDownload?: () => void;
}> = ({ name, mimeType, sizeBytes, durationMs, lang = 'zh', onOpen, onDownload }) => {
  const visual = resolveFileVisual(name, mimeType);
  const ext = extractFileExtension(name);
  const extBadge = ext ? ext.slice(0, 5).toUpperCase() : 'FILE';
  const stem = formatStrippedMiddleEllipsis(name);
  const Icon = visual.Icon;

  const metaParts: string[] = [];
  if (durationMs && durationMs > 0) metaParts.push(formatMediaClock(durationMs / 1000));
  if (sizeBytes && sizeBytes > 0) metaParts.push(formatBytes(sizeBytes));

  return (
    <div
      data-testid="file-attachment-card"
      data-file-category={visual.category}
      className="flex items-center gap-2.5 px-3 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[var(--rok-text-primary)] text-[13px] shadow-xs hover:bg-[var(--rok-bg-surface-2)]/70 transition max-w-[320px]"
    >
      <button
        type="button"
        data-testid="file-attachment-open"
        onClick={onOpen}
        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
      >
        <span
          style={{
            backgroundColor: `color-mix(in srgb, ${visual.color} 14%, transparent)`,
            color: visual.color,
          }}
          className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
        >
          <Icon className="w-4 h-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span data-testid="file-card-stem" className="block font-medium truncate">
            {stem}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-[var(--rok-text-muted)] font-mono tabular-nums">
            <span className="px-1 py-0 rounded bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] font-semibold">
              {extBadge}
            </span>
            {metaParts.length > 0 && <span>{metaParts.join(' · ')}</span>}
          </span>
        </span>
      </button>
      {onDownload && (
        <button
          type="button"
          data-testid="file-attachment-download"
          onClick={(e) => {
            e.stopPropagation();
            onDownload();
          }}
          aria-label={bi('下载文件', 'Download file', lang)}
          className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-[var(--rok-bg-surface-2)] cursor-pointer shrink-0 transition"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

export const AudioNowPlayingModal: React.FC<{
  open: boolean;
  onClose: () => void;
  src: string;
  name: string;
  durationMs?: number;
  peaks?: number[];
  lang?: 'zh' | 'en';
  onOpenTranscript?: () => void;
  onDownload?: () => void;
}> = ({
  open,
  onClose,
  src,
  name,
  durationMs,
  peaks,
  lang = 'zh',
  onOpenTranscript,
  onDownload,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(() =>
    durationMs && Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : 0,
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState<WaveformSpeed>(1);
  const [volume, setVolume] = useState(1);

  useEffect(() => {
    if (!open) {
      audioRef.current?.pause();
      setPlaying(false);
    }
  }, [open]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !src) return;
    if (el.paused) {
      el.playbackRate = speed;
      el.volume = volume;
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const skipBy = (deltaSec: number) => {
    const el = audioRef.current;
    if (!el) return;
    const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const next = Math.max(0, total > 0 ? Math.min(total, el.currentTime + deltaSec) : el.currentTime + deltaSec);
    el.currentTime = next;
    setCurrentTime(next);
  };

  const seekByRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el) return;
    const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    if (!total) return;
    const target = Math.min(total, Math.max(0, ratio * total));
    el.currentTime = target;
    setCurrentTime(target);
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={bi('音频播放', 'Now Playing', lang)}
      maxWidthClass="max-w-sm"
      testId="audio-now-playing-modal"
    >
      <div className="p-5 flex flex-col items-center gap-4">
        {src && (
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
        )}

        {/* 0.86 <-> 1.0 artwork spring */}
        <div
          data-testid="audio-now-playing-artwork"
          style={{
            transform: `scale(${playing ? 1 : 0.86})`,
            transition: 'transform 320ms cubic-bezier(0.22, 1.28, 0.36, 1)',
          }}
          className="w-36 h-36 rounded-[26px] bg-gradient-to-br from-[#EC4899]/20 via-[#8B5CF6]/20 to-[#2563EB]/20 border border-[var(--rok-border)] flex items-center justify-center shadow-md"
        >
          <Music className="w-14 h-14 text-[#EC4899]" />
        </div>

        <div className="text-center w-full min-w-0">
          <div className="text-[15px] font-semibold text-[var(--rok-text-primary)] truncate">
            {name}
          </div>
          <div className="text-[12px] text-[var(--rok-text-muted)] font-mono tabular-nums mt-0.5">
            {formatMediaClock(currentTime)} / {formatMediaClock(duration)}
          </div>
        </div>

        <div className="w-full px-2">
          <WaveformScrubBars
            progress={progress}
            bars={peaks}
            label={name}
            playing={playing}
            onSeekRatio={src ? seekByRatio : undefined}
          />
        </div>

        {/* Transport controls: -15s, Play/Pause, +15s */}
        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            data-testid="audio-np-back-15"
            onClick={() => skipBy(-15)}
            aria-label="-15s"
            className="h-9 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-mono font-semibold flex items-center gap-1 cursor-pointer hover:opacity-85 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>15s</span>
          </button>
          <button
            type="button"
            data-testid="audio-np-play"
            disabled={!src}
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
            className="w-12 h-12 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center cursor-pointer hover:opacity-90 active:scale-95 transition disabled:opacity-40"
          >
            {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <button
            type="button"
            data-testid="audio-np-fwd-15"
            onClick={() => skipBy(15)}
            aria-label="+15s"
            className="h-9 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-mono font-semibold flex items-center gap-1 cursor-pointer hover:opacity-85 transition"
          >
            <span>15s</span>
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Volume + Speed + Actions */}
        <div className="w-full flex items-center gap-3 pt-1">
          <Volume2 className="w-4 h-4 text-[var(--rok-text-muted)] shrink-0" />
          <input
            type="range"
            data-testid="audio-np-volume"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            aria-label={bi('音量', 'Volume', lang)}
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              if (audioRef.current) audioRef.current.volume = v;
            }}
            className="flex-1 accent-[var(--rok-blue-accent)]"
          />
          <button
            type="button"
            data-testid="audio-np-speed"
            onClick={() => {
              const next = cycleWaveformSpeed(speed);
              setSpeed(next);
              if (audioRef.current) audioRef.current.playbackRate = next;
            }}
            className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[11.5px] font-mono tabular-nums font-semibold cursor-pointer"
          >
            {formatWaveformSpeed(speed)}
          </button>
        </div>

        <div className="w-full flex items-center justify-between gap-2 pt-1">
          {onOpenTranscript ? (
            <button
              type="button"
              data-testid="audio-now-playing-transcript-btn"
              onClick={() => {
                onClose();
                onOpenTranscript();
              }}
              className="flex-1 h-9 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[13px] font-semibold cursor-pointer transition"
            >
              {bi('查看文字稿', 'View Transcript', lang)}
            </button>
          ) : (
            <div />
          )}
          {onDownload && (
            <button
              type="button"
              data-testid="audio-now-playing-download-btn"
              onClick={onDownload}
              className="h-9 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{bi('下载', 'Download', lang)}</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export const DocumentPreviewModal: React.FC<{
  open: boolean;
  onClose: () => void;
  agentId: string;
  name: string;
  mimeType?: string;
  path?: string;
  streamUrl?: string;
  loadBase64?: () => Promise<string>;
  lang?: 'zh' | 'en';
  onDownload?: () => void;
}> = ({ open, onClose, agentId, name, mimeType, path, streamUrl, loadBase64, lang = 'zh', onDownload }) => {
  const kind = detectDocumentPreviewKind(name, mimeType) ?? 'text';
  const [loading, setLoading] = useState(false);
  const [textContent, setTextContent] = useState<string>('');
  const [pdfDataUrl, setPdfDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [htmlSourceMode, setHtmlSourceMode] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTextContent('');
    setPdfDataUrl('');

    const load = async () => {
      if (kind === 'pdf') {
        if (streamUrl && !loadBase64) {
          if (!cancelled) {
            setPdfDataUrl(streamUrl);
            setLoading(false);
          }
          return;
        }
        if (loadBase64) {
          try {
            const b64 = await loadBase64();
            if (!cancelled) {
              setPdfDataUrl(`data:application/pdf;base64,${b64}`);
              setLoading(false);
            }
            return;
          } catch {
            if (streamUrl && !cancelled) {
              setPdfDataUrl(streamUrl);
              setLoading(false);
              return;
            }
          }
        }
        if (streamUrl && !cancelled) {
          setPdfDataUrl(streamUrl);
        }
        if (!cancelled) setLoading(false);
        return;
      }

      if (loadBase64) {
        try {
          const b64 = await loadBase64();
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
          const decoded = new TextDecoder().decode(bytes);
          if (!cancelled) {
            setTextContent(decoded);
            setLoading(false);
          }
          return;
        } catch {
          // fall through to streamUrl / readAttachmentChunk
        }
      }
      if (streamUrl) {
        try {
          const resp = await fetch(streamUrl, { credentials: 'include' });
          if (resp.ok) {
            const txt = await resp.text();
            if (!cancelled) {
              setTextContent(txt);
              setLoading(false);
            }
            return;
          }
        } catch {
          // fallback to chunked read
        }
      }
      if (path) {
        try {
          const chunk = await api.readAttachmentChunk(agentId, path, 0, 512 * 1024);
          const bin = atob(chunk.bytesBase64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
          const decoded = new TextDecoder().decode(bytes);
          if (!cancelled) {
            setTextContent(decoded);
            setLoading(false);
          }
          return;
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : bi('预览加载失败', 'Failed to load preview', lang));
            setLoading(false);
          }
          return;
        }
      }
      if (!cancelled) {
        setError(bi('暂无可预览内容', 'Preview unavailable', lang));
        setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [agentId, kind, lang, loadBase64, open, path, streamUrl]);

  const csvRows = useMemo(() => {
    if (kind !== 'csv' || !textContent) return [];
    const ext = extractFileExtension(name);
    return parseCsvRows(textContent, ext === 'tsv' ? '\t' : ',');
  }, [kind, name, textContent]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={name}
      maxWidthClass="max-w-3xl"
      testId="document-preview-modal"
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-mono uppercase px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]">
            {kind}
          </span>
          <div className="flex items-center gap-2">
            {kind === 'html' && (
              <button
                type="button"
                data-testid="doc-preview-html-toggle"
                onClick={() => setHtmlSourceMode((v) => !v)}
                className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-medium cursor-pointer"
              >
                {htmlSourceMode ? bi('渲染预览', 'Rendered', lang) : bi('源码', 'Source', lang)}
              </button>
            )}
            {onDownload && (
              <button
                type="button"
                data-testid="doc-preview-download"
                onClick={onDownload}
                className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{bi('下载', 'Download', lang)}</span>
              </button>
            )}
          </div>
        </div>

        {kind === 'pdf' ? (
          loading ? (
            <div className="py-12 flex justify-center text-[var(--rok-text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : pdfDataUrl || streamUrl ? (
            <iframe
              title={name}
              data-testid="doc-preview-pdf"
              src={pdfDataUrl || streamUrl}
              className="w-full h-[64vh] rounded-[12px] border border-[var(--rok-border)] bg-white"
            />
          ) : (
            <div className="py-10 text-center text-[13px] text-[var(--rok-text-muted)]">
              {bi('无法预览 PDF', 'PDF preview unavailable', lang)}
            </div>
          )
        ) : loading ? (
          <div className="py-12 flex justify-center text-[var(--rok-text-muted)]">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : error ? (
          <div className="p-4 rounded-[12px] bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] text-[13px]">
            {error}
          </div>
        ) : kind === 'markdown' ? (
          <div data-testid="doc-preview-markdown" className="max-h-[64vh] overflow-y-auto p-3 rounded-[12px] bg-[var(--rok-bg-surface-2)]/40">
            <MarkdownContent content={textContent} />
          </div>
        ) : kind === 'html' ? (
          htmlSourceMode ? (
            <pre data-testid="doc-preview-html-source" className="max-h-[64vh] overflow-auto p-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[12.5px] font-mono whitespace-pre-wrap break-words">
              {textContent}
            </pre>
          ) : (
            <iframe
              title={name}
              data-testid="doc-preview-html"
              sandbox="allow-same-origin"
              srcDoc={textContent}
              className="w-full h-[64vh] rounded-[12px] border border-[var(--rok-border)] bg-white"
            />
          )
        ) : kind === 'csv' && csvRows.length > 0 ? (
          <div data-testid="doc-preview-csv" className="rok-table-card max-h-[64vh] overflow-auto">
            <div className="rok-table-wrap">
              <table>
                <thead>
                  <tr>
                    {csvRows[0]!.map((cell, cIdx) => (
                      <th key={cIdx}>{cell}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {csvRows.slice(1).map((r, rIdx) => (
                    <tr key={rIdx}>
                      {r.map((cell, cIdx) => (
                        <td key={cIdx}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <pre data-testid="doc-preview-text" className="max-h-[64vh] overflow-auto p-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[12.5px] font-mono whitespace-pre-wrap break-words">
            {textContent}
          </pre>
        )}
      </div>
    </Modal>
  );
};

export interface FanImageItem {
  path?: string;
  url?: string;
  name: string;
}

export const ImageFanPile: React.FC<{
  agentId: string;
  images: FanImageItem[];
  onOpenIndex: (index: number, resolvedUrls: string[]) => void;
}> = ({ agentId, images, onOpenIndex }) => {
  const [resolvedMap, setResolvedMap] = useState<Record<number, string>>({});

  useEffect(() => {
    let cancelled = false;
    images.slice(0, 3).forEach((img, idx) => {
      if (img.url) {
        const u = api.transport.assetUrl(img.url);
        setResolvedMap((prev) => (prev[idx] ? prev : { ...prev, [idx]: u }));
        return;
      }
      if (!img.path) return;
      void api
        .readAttachmentImage(img.path)
        .then((res) => {
          if (!cancelled && res?.dataUrl) {
            setResolvedMap((prev) => ({ ...prev, [idx]: res.dataUrl }));
          }
        })
        .catch(() => {
          if (!cancelled && img.path) {
            const fallback = api.transport.assetUrl(
              `/local/attachments/stream?agentId=${encodeURIComponent(agentId)}&path=${encodeURIComponent(img.path)}`,
            );
            setResolvedMap((prev) => ({ ...prev, [idx]: fallback }));
          }
        });
    });
    return () => {
      cancelled = true;
    };
  }, [agentId, images]);

  const topThree = images.slice(0, 3);
  const rotations = [-5, 4, 0];
  const offsets = ['-10px, 4px', '10px, 2px', '0px, 0px'];

  return (
    <button
      type="button"
      data-testid="image-fan-pile"
      onClick={() => {
        const urls = images.map((_, i) => resolvedMap[i] ?? '');
        onOpenIndex(0, urls);
      }}
      className="relative w-44 h-40 my-1 cursor-zoom-in group focus:outline-none"
    >
      {topThree.map((img, i) => {
        const src = resolvedMap[i];
        const rot = rotations[i] ?? 0;
        const offset = offsets[i] ?? '0px, 0px';
        return (
          <div
            key={`${img.path ?? img.url ?? img.name}-${i}`}
            style={{
              transform: `translate(${offset}) rotate(${rot}deg)`,
              zIndex: i + 1,
            }}
            className="absolute inset-2 rounded-[16px] overflow-hidden border-2 border-[var(--rok-bg-paper)] shadow-md bg-[var(--rok-bg-card)] transition-transform duration-200 group-hover:scale-[1.02]"
          >
            {src ? (
              <img src={src} alt={img.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full rok-shimmer" />
            )}
          </div>
        );
      })}
      <span
        data-testid="image-fan-pile-count"
        className="absolute bottom-3 right-3 z-10 px-2 py-0.5 rounded-full bg-black/70 text-white text-[11.5px] font-semibold tabular-nums"
      >
        {images.length > 3 ? `+${images.length - 2}` : images.length}
      </span>
    </button>
  );
};
