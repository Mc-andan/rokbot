import 'katex/dist/katex.min.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, ChevronDown, Copy, Eye, ListOrdered, Maximize2, Reply, Sparkles, WrapText } from 'lucide-react';
import { parseRokBotInAppUri, type AgentSummary } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { dispatchRokBotOAuthCallbackUrl } from '@/lib/oauth-flow';
import { resolveEffectiveTheme } from '@/lib/theme';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type SettingsAnchor } from '@/stores/ui-store';
import { api } from '@/transport/api-client';
import { Modal } from '@/components/common/Modal';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { renderTextWithBotChips } from './InlineBotChip';

type ShikiHighlighter = {
  codeToHtml: (code: string, options: { lang: string; theme: string }) => string;
  getLoadedLanguages: () => string[];
  loadLanguage: (lang: string) => Promise<void>;
};

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  py3: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  fish: 'bash',
  console: 'bash',
  yml: 'yaml',
  md: 'markdown',
  rs: 'rust',
  kt: 'kotlin',
  kts: 'kotlin',
  rb: 'ruby',
  cs: 'csharp',
  'c#': 'csharp',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  h: 'c',
  objc: 'objective-c',
  dockerfile: 'docker',
  jsonc: 'json',
  json5: 'json',
  golang: 'go',
  txt: 'text',
  plaintext: 'text',
};

export function normalizeCodeLanguage(raw: string): string {
  const cleaned = raw.toLowerCase().trim();
  if (!cleaned) return 'text';
  return LANG_ALIASES[cleaned] ?? cleaned;
}

/** Closes any unclosed fenced code block during live streaming so syntax highlighting stays clean. */
export function normalizeStreamingMarkdown(content: string, streaming: boolean): string {
  if (!streaming || !content) return content;
  const lines = content.split('\n');
  let inFence = false;
  let fenceMarker = '';
  let fenceLen = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!inFence) {
      const openFence = /^(```+|~~~+)/.exec(trimmed);
      if (openFence) {
        const marker = openFence[1]![0]!;
        const info = trimmed.slice(openFence[1]!.length);
        if (marker !== '`' || !info.includes('`')) {
          inFence = true;
          fenceMarker = marker;
          fenceLen = openFence[1]!.length;
        }
      }
    } else {
      const closeRe = fenceMarker === '`' ? /^(`+)\s*$/ : /^(~+)\s*$/;
      const closeFence = closeRe.exec(trimmed);
      if (closeFence && closeFence[1]!.length >= fenceLen) {
        inFence = false;
        fenceMarker = '';
        fenceLen = 0;
      }
    }
  }
  if (inFence && fenceMarker && fenceLen >= 3) {
    return `${content}\n${fenceMarker.repeat(fenceLen)}`;
  }
  return content;
}

export interface ExtractedThinking {
  thinkingBlocks: Array<{ text: string; isStreamingOpen: boolean }>;
  body: string;
}

/** Extracts `<think>...</think>` or `<thinking>...</thinking>` blocks (outside code fences) for accordion rendering. */
export function extractThinkingBlocks(content: string, streaming: boolean): ExtractedThinking {
  if (!content || (!content.includes('<think') && !content.includes('<thinking'))) {
    return { thinkingBlocks: [], body: content };
  }

  const thinkingBlocks: Array<{ text: string; isStreamingOpen: boolean }> = [];
  let body = content.replace(
    /<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi,
    (_full, inner: string) => {
      const cleaned = inner.trim();
      if (cleaned) thinkingBlocks.push({ text: cleaned, isStreamingOpen: false });
      return '';
    },
  );

  if (streaming) {
    const openMatch = /<think(?:ing)?>([\s\S]*)$/i.exec(body);
    if (openMatch) {
      const cleaned = openMatch[1]!.trim();
      if (cleaned) thinkingBlocks.push({ text: cleaned, isStreamingOpen: true });
      body = body.slice(0, openMatch.index);
    }
  }

  return { thinkingBlocks, body: body.trim() };
}

export interface MarkdownSegment {
  type: 'markdown' | 'table';
  content: string;
}

const GFM_TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$|^\s*\|\s*:?-{3,}:?\s*\|\s*$/;

/**
 * Splits markdown into prose segments and standalone GFM table segments (ignoring fenced code blocks)
 * so tables can be extracted outside the assistant text bubble into standalone TableCard containers.
 */
export function splitMarkdownTableSegments(markdown: string): MarkdownSegment[] {
  if (!markdown || !markdown.includes('|')) {
    return markdown ? [{ type: 'markdown', content: markdown }] : [];
  }

  const lines = markdown.split('\n');
  const segments: MarkdownSegment[] = [];
  let proseBuf: string[] = [];
  let inFence = false;
  let fenceMarker = '';
  let fenceLen = 0;

  const flushProse = () => {
    const joined = proseBuf.join('\n').trim();
    if (joined) segments.push({ type: 'markdown', content: joined });
    proseBuf = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!inFence) {
      const openFence = /^(```+|~~~+)/.exec(trimmed);
      if (openFence) {
        const marker = openFence[1]![0]!;
        const info = trimmed.slice(openFence[1]!.length);
        if (marker !== '`' || !info.includes('`')) {
          inFence = true;
          fenceMarker = marker;
          fenceLen = openFence[1]!.length;
          proseBuf.push(line);
          continue;
        }
      }
    } else {
      const closeRe = fenceMarker === '`' ? /^(`+)\s*$/ : /^(~+)\s*$/;
      const closeFence = closeRe.exec(trimmed);
      if (closeFence && closeFence[1]!.length >= fenceLen) {
        inFence = false;
        fenceMarker = '';
        fenceLen = 0;
      }
      proseBuf.push(line);
      continue;
    }

    const nextLine = i + 1 < lines.length ? lines[i + 1]! : '';
    if (line.includes('|') && GFM_TABLE_SEP_RE.test(nextLine)) {
      flushProse();
      const tableLines = [line, nextLine];
      let j = i + 2;
      while (j < lines.length) {
        const row = lines[j]!;
        if (!row.trim() || !row.includes('|')) break;
        if (/^\s*(?:```|~~~)/.test(row)) break;
        tableLines.push(row);
        j += 1;
      }
      segments.push({ type: 'table', content: tableLines.join('\n') });
      i = j - 1;
      continue;
    }

    proseBuf.push(line);
  }

  flushProse();
  return segments;
}

let highlighterPromise: Promise<ShikiHighlighter | null> | null = null;

export function getHighlighter(): Promise<ShikiHighlighter | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!highlighterPromise) {
    highlighterPromise = import('shiki')
      .then((mod) =>
        mod.createHighlighter({
          themes: ['github-light', 'github-dark'],
          langs: [
            'typescript',
            'javascript',
            'tsx',
            'jsx',
            'json',
            'bash',
            'python',
            'markdown',
            'css',
            'html',
            'yaml',
            'sql',
            'go',
            'rust',
            'swift',
            'kotlin',
          ],
        }) as unknown as ShikiHighlighter,
      )
      .catch(() => null);
  }
  return highlighterPromise;
}

export async function highlightCodeToHtml(
  code: string,
  language: string,
  theme: 'github-light' | 'github-dark',
): Promise<string | null> {
  const normLang = normalizeCodeLanguage(language);
  if (normLang === 'text') return null;
  const hl = await getHighlighter();
  if (!hl) return null;
  try {
    if (!hl.getLoadedLanguages().includes(normLang)) {
      await hl.loadLanguage(normLang).catch(() => undefined);
    }
    const loaded = hl.getLoadedLanguages().includes(normLang) ? normLang : 'text';
    return hl.codeToHtml(code, { lang: loaded, theme });
  } catch {
    return null;
  }
}

/** Segments text into word/grapheme tokens using Intl.Segmenter for smooth streaming reveal. */
export function segmentStreamingWords(text: string): string[] {
  if (!text) return [];
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale?: string,
      opts?: { granularity: 'grapheme' | 'word' | 'sentence' },
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  };
  if (typeof Intl !== 'undefined' && typeof IntlAny.Segmenter === 'function') {
    const seg = new IntlAny.Segmenter(undefined, { granularity: 'word' });
    const out: string[] = [];
    for (const part of seg.segment(text)) {
      out.push(part.segment);
    }
    return out;
  }
  return text.match(/\S+\s*|\s+/g) ?? [text];
}

const StreamingWordReveal: React.FC<{ text: string }> = ({ text }) => {
  const settledLenRef = useRef(0);
  const settledLen = Math.min(settledLenRef.current, text.length);

  useEffect(() => {
    settledLenRef.current = text.length;
  }, [text]);

  const settled = settledLen > 0 ? text.slice(0, settledLen) : '';
  const fresh = text.slice(settledLen);
  const freshSegments = useMemo(() => (fresh ? segmentStreamingWords(fresh) : []), [fresh]);

  return (
    <>
      {settled}
      {freshSegments.map((seg, i) =>
        /^\s+$/.test(seg) ? (
          seg
        ) : (
          <span
            key={`${settledLen}-${i}`}
            className="rok-stream-word"
            style={{ animationDelay: `${(i % 6) * 18}ms` }}
          >
            {seg}
          </span>
        ),
      )}
    </>
  );
};

function parseCodeFenceMeta(rawLang: string): { lang: string; badge: string } {
  const trimmed = rawLang.trim();
  if (!trimmed) return { lang: 'text', badge: 'text' };
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const langPart = trimmed.slice(0, colonIdx).trim();
    const filePart = trimmed.slice(colonIdx + 1).trim();
    return { lang: normalizeCodeLanguage(langPart), badge: filePart || normalizeCodeLanguage(langPart) };
  }
  const norm = normalizeCodeLanguage(trimmed);
  return { lang: norm, badge: trimmed };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Deterministic SVG renderer for completed ```mermaid``` diagrams (flowchart, sequence, state, fallback). */
export function renderMermaidSvgMarkup(source: string, isDark: boolean): string {
  const lines = source
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'));
  const header = (lines[0] ?? '').toLowerCase();
  const bg = isDark ? '#181A20' : '#FFFFFF';
  const stroke = isDark ? '#3F3F46' : '#D4D4D8';
  const nodeFill = isDark ? '#25262E' : '#F4F4F6';
  const textFill = isDark ? '#F5F5F7' : '#141414';
  const accent = isDark ? '#60A5FA' : '#2563EB';
  const muted = isDark ? '#A1A1AA' : '#6E6E73';

  if (header.startsWith('sequencediagram')) {
    const participants: string[] = [];
    const msgs: Array<{ from: string; to: string; label: string; dashed: boolean }> = [];
    const addP = (name: string) => {
      const clean = name.trim();
      if (clean && !participants.includes(clean)) participants.push(clean);
    };
    for (const line of lines.slice(1)) {
      const pMatch = /^participant\s+([^\s]+)(?:\s+as\s+(.+))?$/i.exec(line);
      if (pMatch) {
        addP(pMatch[2] || pMatch[1]!);
        continue;
      }
      const mMatch = /^([^\s-]+)\s*(--?>>?)\s*([^\s:]+)\s*:\s*(.*)$/.exec(line);
      if (mMatch) {
        addP(mMatch[1]!);
        addP(mMatch[3]!);
        msgs.push({
          from: mMatch[1]!.trim(),
          to: mMatch[3]!.trim(),
          label: mMatch[4]!.trim(),
          dashed: mMatch[2]!.startsWith('--'),
        });
      }
    }
    const cols = Math.max(2, participants.length);
    const colW = 140;
    const width = Math.max(320, cols * colW + 40);
    const height = Math.max(160, 86 + msgs.length * 46);
    const pX = (name: string) => 20 + colW * 0.5 + Math.max(0, participants.indexOf(name)) * colW;
    const partsSvg = participants
      .map((p) => {
        const x = pX(p);
        return `<rect x="${x - 48}" y="16" width="96" height="30" rx="8" fill="${nodeFill}" stroke="${stroke}"/><text x="${x}" y="35" text-anchor="middle" font-size="12" font-weight="600" fill="${textFill}">${escapeXml(p)}</text><line x1="${x}" y1="46" x2="${x}" y2="${height - 18}" stroke="${stroke}" stroke-dasharray="4 3"/>`;
      })
      .join('');
    const msgsSvg = msgs
      .map((m, i) => {
        const y = 76 + i * 44;
        const x1 = pX(m.from);
        const x2 = pX(m.to);
        const dir = x2 >= x1 ? 1 : -1;
        const dash = m.dashed ? 'stroke-dasharray="5 3"' : '';
        return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${accent}" stroke-width="1.6" ${dash}/><polygon points="${x2},${y} ${x2 - 7 * dir},${y - 4} ${x2 - 7 * dir},${y + 4}" fill="${accent}"/><text x="${(x1 + x2) / 2}" y="${y - 6}" text-anchor="middle" font-size="11" fill="${muted}">${escapeXml(m.label)}</text>`;
      })
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}"><rect width="${width}" height="${height}" rx="12" fill="${bg}"/>${partsSvg}${msgsSvg}</svg>`;
  }

  // Flowchart / State diagram parser
  const isLR = /\b(?:LR|RL)\b/i.test(header);
  const nodes = new Map<string, string>();
  const edges: Array<{ from: string; to: string; label?: string }> = [];
  const parseNodeToken = (raw: string): { id: string; label: string } => {
    const m = /^([A-Za-z0-9_.-]+)\s*[\[({"]+\s*([^\]})"]+)\s*[\]})"]+$/.exec(raw.trim());
    if (m) return { id: m[1]!, label: m[2]! };
    const clean = raw.trim().replace(/^\[|\]$/g, '');
    return { id: clean, label: clean };
  };
  for (const line of lines.slice(1)) {
    const edgeM = /^(.+?)\s*(?:--+>|==+>|-.+->)\s*(?:\|([^|]+)\|\s*)?(.+)$/.exec(line);
    if (edgeM) {
      const a = parseNodeToken(edgeM[1]!);
      const b = parseNodeToken(edgeM[3]!);
      if (!nodes.has(a.id)) nodes.set(a.id, a.label);
      if (!nodes.has(b.id)) nodes.set(b.id, b.label);
      edges.push({ from: a.id, to: b.id, label: edgeM[2]?.trim() });
    } else if (/^[A-Za-z0-9_.-]+\s*[\[(]/.test(line)) {
      const a = parseNodeToken(line);
      if (!nodes.has(a.id)) nodes.set(a.id, a.label);
    }
  }

  const nodeIds = Array.from(nodes.keys());
  if (nodeIds.length === 0) {
    const previewLines = lines.slice(0, 6);
    const h = Math.max(96, 36 + previewLines.length * 18);
    const body = previewLines
      .map(
        (l, idx) =>
          `<text x="16" y="${28 + idx * 18}" font-family="ui-monospace, monospace" font-size="12" fill="${textFill}">${escapeXml(l)}</text>`,
      )
      .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 ${h}" width="100%" height="${h}"><rect width="420" height="${h}" rx="12" fill="${bg}" stroke="${stroke}"/>${body}</svg>`;
  }

  const boxW = 132;
  const boxH = 38;
  const gap = 42;
  const pos = new Map<string, { x: number; y: number }>();
  nodeIds.forEach((id, idx) => {
    const col = isLR ? idx : idx % 2;
    const row = isLR ? 0 : Math.floor(idx / 2);
    pos.set(id, {
      x: 24 + col * (boxW + gap),
      y: 24 + row * (boxH + gap),
    });
  });

  const maxX = Math.max(...Array.from(pos.values()).map((p) => p.x)) + boxW + 24;
  const maxY = Math.max(...Array.from(pos.values()).map((p) => p.y)) + boxH + 24;

  const edgesSvg = edges
    .map((e, edgeIdx) => {
      const p1 = pos.get(e.from);
      const p2 = pos.get(e.to);
      if (!p1 || !p2) return '';
      const x1 = p1.x + boxW / 2;
      const y1 = p1.y + boxH / 2;
      const x2 = p2.x + boxW / 2;
      const y2 = p2.y + boxH / 2;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const tipX = x2 - Math.cos(angle) * (boxW * 0.28);
      const tipY = y2 - Math.sin(angle) * (boxH * 0.42);
      const arrowLeftX = tipX - Math.cos(angle - Math.PI / 6) * 7;
      const arrowLeftY = tipY - Math.sin(angle - Math.PI / 6) * 7;
      const arrowRightX = tipX - Math.cos(angle + Math.PI / 6) * 7;
      const arrowRightY = tipY - Math.sin(angle + Math.PI / 6) * 7;
      const lbl = e.label
        ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 5}" text-anchor="middle" font-size="10.5" fill="${muted}">${escapeXml(e.label)}</text>`
        : '';
      return `<g data-edge="${edgeIdx}"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${accent}" stroke-width="1.6"/><polygon points="${tipX.toFixed(1)},${tipY.toFixed(1)} ${arrowLeftX.toFixed(1)},${arrowLeftY.toFixed(1)} ${arrowRightX.toFixed(1)},${arrowRightY.toFixed(1)}" fill="${accent}"/>${lbl}</g>`;
    })
    .join('');

  const nodesSvg = nodeIds
    .map((id) => {
      const p = pos.get(id)!;
      const label = nodes.get(id) ?? id;
      return `<rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="10" fill="${nodeFill}" stroke="${stroke}"/><text x="${p.x + boxW / 2}" y="${p.y + boxH / 2 + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="${textFill}">${escapeXml(label.slice(0, 18))}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxX} ${maxY}" width="100%" height="${maxY}"><rect width="${maxX}" height="${maxY}" rx="12" fill="${bg}"/>${edgesSvg}${nodesSvg}</svg>`;
}

const MermaidDiagramBlock: React.FC<{ code: string }> = ({ code }) => {
  const appearance = useSessionStore((s) => s.appearance);
  const lang = useSessionStore((s) => s.lang);
  const openLightbox = useUiStore((s) => s.openLightbox);
  const isDark = resolveEffectiveTheme(appearance) === 'dark';

  const svgMarkup = useMemo(() => renderMermaidSvgMarkup(code, isDark), [code, isDark]);
  const svgDataUrl = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`,
    [svgMarkup],
  );

  return (
    <div
      data-testid="markdown-mermaid-diagram"
      className="my-2 rounded-[14px] border border-[var(--rok-stroke-soft)] bg-[var(--rok-bg-card)] overflow-hidden"
    >
      <div className="px-3 py-1.5 border-b border-[var(--rok-stroke-soft)] flex items-center justify-between text-[11.5px] text-[var(--rok-text-muted)]">
        <span className="font-mono font-semibold uppercase">Mermaid</span>
        <button
          type="button"
          data-testid="mermaid-zoom-btn"
          onClick={() =>
            openLightbox([{ id: `mermaid-${code.length}`, name: 'diagram.svg', src: svgDataUrl }], 0)
          }
          className="inline-flex items-center gap-1 hover:text-[var(--rok-text-primary)] cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
          <span>{bi('放大', 'Zoom', lang)}</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <button
          type="button"
          onClick={() =>
            openLightbox([{ id: `mermaid-${code.length}`, name: 'diagram.svg', src: svgDataUrl }], 0)
          }
          className="w-full p-2.5 block cursor-zoom-in text-left"
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      </div>
    </div>
  );
};

const CodeBlock: React.FC<{
  language: string;
  code: string;
  onReplyCode?: (snippet: string, language: string) => void;
}> = ({ language, code, onReplyCode }) => {
  const appearance = useSessionStore((s) => s.appearance);
  const lang = useSessionStore((s) => s.lang);
  const theme = resolveEffectiveTheme(appearance) === 'dark' ? 'github-dark' : 'github-light';
  const [highlightedHtml, setHighlightedHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  const [showLineNumbers, setShowLineNumbers] = useState(false);

  const meta = parseCodeFenceMeta(language);
  const normLang = meta.lang;
  const lines = useMemo(() => code.split('\n'), [code]);

  useEffect(() => {
    let cancelled = false;
    if (normLang === 'text') {
      setHighlightedHtml(null);
      return;
    }
    void highlightCodeToHtml(code, normLang, theme).then((html) => {
      if (!cancelled && html) setHighlightedHtml(html);
    });
    return () => {
      cancelled = true;
    };
  }, [code, normLang, theme]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-testid="markdown-code-block"
      data-wrap={wrapped ? 'true' : 'false'}
      data-line-numbers={showLineNumbers ? 'true' : 'false'}
      className="rok-code-block group/code"
    >
      {/* Sticky header: language/filename badge, word wrap, line numbers, reply to code, copy with checkmark feedback */}
      <div
        data-testid="ui-code-block-copy-overlay"
        className="ui-code-block-copy-overlay rok-code-header"
      >
        <span
          data-testid="code-block-lang-badge"
          className="text-[11px] font-mono font-semibold text-[var(--rok-text-muted)] max-w-[160px] truncate"
        >
          {meta.badge}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-testid="code-wrap-toggle"
            aria-pressed={wrapped}
            onClick={() => setWrapped((v) => !v)}
            title={bi('自动换行', 'Toggle word wrap', lang)}
            aria-label={bi('自动换行', 'Toggle word wrap', lang)}
            className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition cursor-pointer ${
              wrapped
                ? 'bg-[var(--rok-blue-accent)]/15 text-[var(--rok-blue-accent)]'
                : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <WrapText className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="code-linenumbers-toggle"
            aria-pressed={showLineNumbers}
            onClick={() => setShowLineNumbers((v) => !v)}
            title={bi('行号', 'Toggle line numbers', lang)}
            aria-label={bi('行号', 'Toggle line numbers', lang)}
            className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition cursor-pointer ${
              showLineNumbers
                ? 'bg-[var(--rok-blue-accent)]/15 text-[var(--rok-blue-accent)]'
                : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          {(normLang === 'html' || normLang === 'svg') && (
            <button
              type="button"
              data-testid="code-preview-stage-btn"
              onClick={() =>
                useUiStore.getState().openStageItem({
                  id: `code-preview-${normLang}-${code.length}`,
                  kind: normLang === 'svg' ? 'svg' : 'canvas',
                  title: meta.badge !== normLang ? meta.badge : (normLang === 'svg' ? 'SVG Preview' : 'HTML Preview'),
                  subtitle: meta.badge,
                  content: code,
                  language: normLang,
                })
              }
              title={bi('在舞台中预览', 'Preview in Stage', lang)}
              aria-label={bi('预览', 'Preview', lang)}
              className="h-6 px-2 rounded-[6px] flex items-center gap-1 text-[11px] font-medium text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
            >
              <Eye className="w-3 h-3 shrink-0" />
              <span>{bi('预览', 'Preview', lang)}</span>
            </button>
          )}
          {onReplyCode && (
            <button
              type="button"
              data-testid="code-reply-btn"
              onClick={() => onReplyCode(code, meta.badge)}
              title={bi('引用代码', 'Reply to code', lang)}
              aria-label={bi('引用代码', 'Reply to code', lang)}
              className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
            >
              <Reply className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            data-testid="markdown-code-copy-btn"
            data-copied={copied ? 'true' : undefined}
            onClick={() => void handleCopy()}
            title={copied ? bi('已复制', 'Copied', lang) : bi('复制代码', 'Copy code', lang)}
            aria-label={copied ? bi('已复制', 'Copied', lang) : bi('复制代码', 'Copy code', lang)}
            className={`h-6 px-2 rounded-[6px] flex items-center gap-1 transition cursor-pointer text-[11px] font-medium ${
              copied
                ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
                : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            {copied ? (
              <Check className="w-3 h-3 text-[var(--rok-success)] shrink-0" />
            ) : (
              <Copy className="w-3 h-3 shrink-0" />
            )}
            <span>{copied ? bi('已复制', 'Copied', lang) : bi('复制', 'Copy', lang)}</span>
          </button>
        </div>
      </div>

      <div className={showLineNumbers ? 'flex items-stretch overflow-x-auto' : 'overflow-x-auto'}>
        {showLineNumbers && (
          <div
            data-testid="code-line-numbers-gutter"
            aria-hidden="true"
            className="select-none py-2.5 pl-3 pr-2 text-right font-mono text-[12px] leading-[20px] text-[var(--rok-text-muted)]/70 border-r border-[var(--rok-stroke-soft)] shrink-0"
          >
            {lines.map((_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
        )}
        {highlightedHtml ? (
          <div
            className={`flex-1 min-w-0 text-[13.5px] leading-[20px] [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!py-2.5 [&>pre]:!px-3 ${
              wrapped ? '[&>pre]:!whitespace-pre-wrap [&>pre]:!break-words' : 'md:[&>pre]:!whitespace-pre'
            }`}
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
          />
        ) : (
          <pre className="flex-1 min-w-0">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
};

const ThinkingAccordion: React.FC<{ text: string; isStreamingOpen: boolean }> = ({
  text,
  isStreamingOpen,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const [open, setOpen] = useState(isStreamingOpen);

  return (
    <div
      data-testid="markdown-thinking-accordion"
      className="my-2 rounded-[14px] border border-[var(--rok-border)] bg-[var(--rok-tool-bubble)] overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] transition cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Sparkles className={`w-3.5 h-3.5 text-[var(--rok-blue-accent)] ${isStreamingOpen ? 'animate-pulse' : ''}`} />
          <span>
            {isStreamingOpen ? bi('思考中…', 'Thinking…', lang) : bi('思考过程', 'Thinking', lang)}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--rok-text-muted)] transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && (
        <div className="px-3 py-2 border-t border-[var(--rok-border)] text-[12.5px] leading-[1.55] text-[var(--rok-text-secondary)] whitespace-pre-wrap break-words">
          {text}
        </div>
      )}
    </div>
  );
};

function transformInlineNode(
  node: React.ReactNode,
  agents: readonly AgentSummary[],
  query: string,
  streaming = false,
): React.ReactNode {
  if (typeof node === 'string') {
    if (streaming) {
      if (node.includes('@') || query) {
        return renderTextWithBotChips(node, agents, { highlightQuery: query, inUserBubble: false });
      }
      return <StreamingWordReveal text={node} />;
    }
    return renderTextWithBotChips(node, agents, { highlightQuery: query, inUserBubble: false });
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>{transformInlineNode(child, agents, query, streaming)}</React.Fragment>
    ));
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    // Do not transform inside inline <code> or <pre>
    if (node.type === 'code' || node.type === 'pre') {
      return node;
    }
    if (node.props.children !== undefined) {
      return React.cloneElement(
        node,
        undefined,
        transformInlineNode(node.props.children, agents, query, streaming),
      );
    }
  }
  return node;
}

function mapAnchorToSettingsSection(anchor?: string): SettingsAnchor {
  const a = (anchor ?? '').toLowerCase();
  if (a.includes('usage') || a === 'billing') return 'usage';
  if (a.includes('model')) return 'models';
  if (a.includes('suggestion')) return 'suggestions';
  if (a.includes('proactive')) return 'proactive';
  if (a.includes('computer')) return 'computers';
  if (a.includes('connector') || a.includes('plugin')) return 'connectors';
  if (a.includes('review')) return 'autoreview';
  if (a.includes('appearance') || a.includes('notification')) return 'appearance';
  if (a.includes('diagnostic')) return 'diagnostics';
  if (a.includes('update')) return 'updates';
  if (a === 'about') return 'about';
  return 'account';
}

export function routeInAppDeepLink(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  const canvasMatch =
    /^(?:canvas:\/\/|(?:grokbot|rokbot|rokbot-local|sand):\/\/(?:app\/v\d+\/)?canvas\/)([A-Za-z0-9][A-Za-z0-9_-]{2,63})/i.exec(
      trimmed,
    ) ||
    /\/canvas\/app\/([A-Za-z0-9][A-Za-z0-9_-]{2,63})/i.exec(trimmed) ||
    /^#?(cnv-[A-Za-z0-9_-]{2,64})$/i.exec(trimmed);
  if (canvasMatch?.[1] && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('rokbot:open-canvas', { detail: { canvasId: canvasMatch[1] } }),
    );
    return true;
  }
  if (dispatchRokBotOAuthCallbackUrl(rawHref)) {
    return true;
  }
  const parsed = parseRokBotInAppUri(rawHref);
  if (!parsed) return false;
  const ui = useUiStore.getState();
  const roster = useRosterStore.getState();

  if (parsed.kind === 'agent') {
    roster.selectAgent(parsed.agentId);
    if (parsed.entryId) {
      ui.setPendingJumpEntryId(parsed.entryId);
    }
    return true;
  }
  if (parsed.kind === 'settings') {
    ui.openSettings(mapAnchorToSettingsSection(parsed.anchor));
    return true;
  }
  if (parsed.kind === 'connectors') {
    ui.openConnectors(
      parsed.tab === 'accounts' || parsed.tab === 'permissions' || parsed.tab === 'cua'
        ? parsed.tab
        : 'catalog',
    );
    return true;
  }
  if (parsed.kind === 'search') {
    ui.setSearchOpen(true);
    return true;
  }
  if (parsed.kind === 'computer') {
    ui.openComputerModal(parsed.agentId);
    return true;
  }
  if (parsed.kind === 'voice') {
    ui.setVoiceCallAgentId(parsed.agentId);
    return true;
  }
  return false;
}

function readTableMatrix(tableEl: HTMLTableElement | null): string[][] {
  if (!tableEl) return [];
  const rows: string[][] = [];
  tableEl.querySelectorAll('tr').forEach((tr) => {
    const cells: string[] = [];
    tr.querySelectorAll('th, td').forEach((cell) => {
      cells.push((cell.textContent ?? '').replace(/\s+/g, ' ').trim());
    });
    if (cells.length > 0) rows.push(cells);
  });
  return rows;
}

function serializeMatrixCsv(rows: string[][]): string {
  return rows
    .map((r) =>
      r
        .map((c) => {
          if (/[",\n\r]/.test(c)) return `"${c.replace(/"/g, '""')}"`;
          return c;
        })
        .join(','),
    )
    .join('\n');
}

function serializeMatrixMarkdown(rows: string[][]): string {
  if (rows.length === 0) return '';
  const header = rows[0]!;
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  const lines = [
    `| ${header.map(esc).join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.slice(1).map((r) => `| ${r.map(esc).join(' | ')} |`),
  ];
  return lines.join('\n');
}

const MarkdownTableCard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const lang = useSessionStore((s) => s.lang);
  const tableRef = useRef<HTMLTableElement>(null);
  const [copiedFmt, setCopiedFmt] = useState<'csv' | 'md' | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const handleCopyFormat = async (fmt: 'csv' | 'md') => {
    const matrix = readTableMatrix(tableRef.current);
    const out = fmt === 'csv' ? serializeMatrixCsv(matrix) : serializeMatrixMarkdown(matrix);
    if (!out) return;
    try {
      await navigator.clipboard?.writeText(out);
      setCopiedFmt(fmt);
      setTimeout(() => setCopiedFmt((cur) => (cur === fmt ? null : cur)), 1400);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <div data-testid="markdown-table-card" className="rok-table-card group/tbl">
        <div className="px-2.5 py-1.5 border-b border-[var(--rok-stroke-soft)] flex items-center justify-end gap-1.5 bg-[var(--rok-bg-card)]">
          <button
            type="button"
            data-testid="table-copy-csv-btn"
            onClick={() => void handleCopyFormat('csv')}
            className="h-6 px-2 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] inline-flex items-center gap-1 cursor-pointer transition"
          >
            {copiedFmt === 'csv' ? <Check className="w-3 h-3 text-[var(--rok-success)]" /> : <Copy className="w-3 h-3" />}
            <span>{copiedFmt === 'csv' ? bi('已复制 CSV', 'Copied CSV', lang) : 'CSV'}</span>
          </button>
          <button
            type="button"
            data-testid="table-copy-md-btn"
            onClick={() => void handleCopyFormat('md')}
            className="h-6 px-2 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] inline-flex items-center gap-1 cursor-pointer transition"
          >
            {copiedFmt === 'md' ? <Check className="w-3 h-3 text-[var(--rok-success)]" /> : <Copy className="w-3 h-3" />}
            <span>{copiedFmt === 'md' ? bi('已复制 MD', 'Copied MD', lang) : 'Markdown'}</span>
          </button>
          <button
            type="button"
            data-testid="table-fullscreen-btn"
            onClick={() => setFullscreenOpen(true)}
            aria-label={bi('全屏查看表格', 'Fullscreen table', lang)}
            className="w-6 h-6 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] inline-flex items-center justify-center cursor-pointer transition"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
        <div className="rok-table-wrap">
          <table ref={tableRef}>{children}</table>
        </div>
      </div>

      <Modal
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        title={bi('表格详情', 'Table View', lang)}
        maxWidthClass="max-w-4xl"
        testId="table-fullscreen-modal"
      >
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleCopyFormat('csv')}
              className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{bi('复制 CSV', 'Copy CSV', lang)}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyFormat('md')}
              className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{bi('复制 Markdown', 'Copy Markdown', lang)}</span>
            </button>
          </div>
          <div className="rok-table-card max-h-[70vh] overflow-auto">
            <div className="rok-table-wrap">
              <table>{children}</table>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
};

export const MarkdownContent: React.FC<{
  content: string;
  streaming?: boolean;
  highlightQuery?: string;
  onReplyCode?: (snippet: string, language: string) => void;
}> = ({ content, streaming = false, highlightQuery = '', onReplyCode }) => {
  const agents = useRosterStore((s) => s.agents);
  const { thinkingBlocks, body } = useMemo(
    () => extractThinkingBlocks(content, streaming),
    [content, streaming],
  );
  const normalized = useMemo(
    () => normalizeStreamingMarkdown(body, streaming),
    [body, streaming],
  );
  const hq = highlightQuery.trim();

  return (
    <div className="rok-prose">
      {thinkingBlocks.map((tb, idx) => (
        <ThinkingAccordion key={idx} text={tb.text} isStreamingOpen={tb.isStreamingOpen} />
      ))}
      {normalized && (
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
          urlTransform={(url) => {
            const trimmed = url.trim();
            if (
              /^(?:grokbot|rokbot|rokbot-local|sand|canvas):\/\//i.test(trimmed) ||
              /^#?cnv-[A-Za-z0-9_-]{2,64}$/i.test(trimmed)
            ) {
              return trimmed;
            }
            return defaultUrlTransform(url);
          }}
          components={{
            h1: ({ children }) => <h1>{transformInlineNode(children, agents, hq, streaming)}</h1>,
            h2: ({ children }) => <h2>{transformInlineNode(children, agents, hq, streaming)}</h2>,
            h3: ({ children }) => <h3>{transformInlineNode(children, agents, hq, streaming)}</h3>,
            h4: ({ children }) => <h4>{transformInlineNode(children, agents, hq, streaming)}</h4>,
            h5: ({ children }) => <h5>{transformInlineNode(children, agents, hq, streaming)}</h5>,
            h6: ({ children }) => <h6>{transformInlineNode(children, agents, hq, streaming)}</h6>,
            p: ({ children }) => <p>{transformInlineNode(children, agents, hq, streaming)}</p>,
            li: ({ children }) => <li>{transformInlineNode(children, agents, hq, streaming)}</li>,
            blockquote: ({ children }) => (
              <blockquote>{transformInlineNode(children, agents, hq, streaming)}</blockquote>
            ),
            td: ({ children, ...props }) => (
              <td {...props}>{transformInlineNode(children, agents, hq, streaming)}</td>
            ),
            th: ({ children, ...props }) => (
              <th {...props}>{transformInlineNode(children, agents, hq, streaming)}</th>
            ),
            input: ({ type, checked, ...props }) => {
              if (type === 'checkbox') {
                const isChecked = Boolean(checked);
                return (
                  <span
                    role="checkbox"
                    aria-checked={isChecked}
                    data-testid="markdown-task-checkbox"
                    className={`mt-[3px] inline-flex items-center justify-center w-4 h-4 rounded-[5px] border shrink-0 transition-colors ${
                      isChecked
                        ? 'bg-[var(--rok-blue-accent)] border-[var(--rok-blue-accent)] text-white'
                        : 'bg-[var(--rok-bg-card)] border-[var(--rok-border)] text-transparent'
                    }`}
                  >
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                );
              }
              return <input type={type} checked={checked} {...props} />;
            },
            table: ({ children }) => <MarkdownTableCard>{children}</MarkdownTableCard>,
            code: ({ className, children, ...props }) => {
              const match = /language-([\w+#.:-]+)/.exec(className || '');
              const text = String(children).replace(/\n$/, '');
              const rawLang = match?.[1] ?? '';
              const isBlock = Boolean(match) || text.includes('\n');
              if (isBlock) {
                if (!streaming && normalizeCodeLanguage(rawLang) === 'mermaid') {
                  return <MermaidDiagramBlock code={text} />;
                }
                return <CodeBlock language={rawLang} code={text} onReplyCode={onReplyCode} />;
              }
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            },
            pre: ({ children }) => <>{children}</>,
            img: ({ src, alt }) => {
              const rawSrc = typeof src === 'string' ? src : '';
              if (!rawSrc) return null;
              const resolvedSrc = api.transport.assetUrl(rawSrc);
              return (
                <img
                  src={resolvedSrc}
                  alt={alt || 'Image'}
                  loading="lazy"
                  onClick={() =>
                    useUiStore.getState().openLightbox(
                      [{ id: `md-${resolvedSrc}`, src: resolvedSrc, name: alt || 'image.png' }],
                      0,
                    )
                  }
                  className="my-2 max-w-full max-h-[380px] rounded-[12px] border border-[var(--rok-border-subtle)] object-contain cursor-zoom-in"
                />
              );
            },
            a: ({ href, children }) => {
              const trimmed = typeof href === 'string' ? href.trim() : '';
              if (!trimmed) {
                return (
                  <span data-testid="markdown-unsafe-link" className="text-[var(--rok-text-secondary)]">
                    {hq ? transformInlineNode(children, [], hq) : children}
                  </span>
                );
              }
              const isInApp =
                /^(?:grokbot|rokbot|rokbot-local|sand|canvas):\/\//i.test(trimmed) ||
                /\/canvas\/app\/[A-Za-z0-9][A-Za-z0-9_-]{2,63}/i.test(trimmed) ||
                /^#?cnv-[A-Za-z0-9_-]{2,64}$/i.test(trimmed);
              if (isInApp) {
                const parsedLink = parseRokBotInAppUri(trimmed);
                const linkedBot =
                  parsedLink?.kind === 'agent'
                    ? agents.find((ag) => ag.id === parsedLink.agentId)
                    : undefined;
                if (parsedLink?.kind === 'agent') {
                  return (
                    <a
                      href={trimmed}
                      data-testid="inapp-deep-link"
                      onClick={(e) => {
                        e.preventDefault();
                        routeInAppDeepLink(trimmed);
                      }}
                      className="inline-flex items-center gap-1 align-baseline font-medium no-underline hover:opacity-85 active:opacity-60"
                    >
                      <RokBotLivingAvatar
                        id={linkedBot?.id ?? parsedLink.agentId}
                        name={linkedBot?.name ?? parsedLink.agentId}
                        avatarStyle={(linkedBot as { avatarStyle?: string } | undefined)?.avatarStyle}
                        avatarShape={(linkedBot as { avatarShape?: string } | undefined)?.avatarShape}
                        avatarColor={(linkedBot as { avatarColor?: string } | undefined)?.avatarColor}
                        avatarUrl={linkedBot?.avatarUrl}
                        avatarDataUrl={linkedBot?.avatarDataUrl}
                        size={15}
                      />
                      <span>{hq ? transformInlineNode(children, [], hq) : children}</span>
                    </a>
                  );
                }
                return (
                  <a
                    href={trimmed}
                    data-testid="inapp-deep-link"
                    onClick={(e) => {
                      e.preventDefault();
                      routeInAppDeepLink(trimmed);
                    }}
                    className="active:opacity-60"
                  >
                    {hq ? transformInlineNode(children, [], hq) : children}
                  </a>
                );
              }
              return (
                <a
                  href={trimmed}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="active:opacity-60"
                >
                  {hq ? transformInlineNode(children, [], hq) : children}
                </a>
              );
            },
          }}
        >
          {normalized}
        </ReactMarkdown>
      )}
    </div>
  );
};
