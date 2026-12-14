import 'katex/dist/katex.min.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, ChevronDown, Copy, Maximize2, Sparkles } from 'lucide-react';
import { parseRokBotInAppUri, type AgentSummary } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { dispatchRokBotOAuthCallbackUrl } from '@/lib/oauth-flow';
import { resolveEffectiveTheme } from '@/lib/theme';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type SettingsAnchor } from '@/stores/ui-store';
import { Modal } from '@/components/common/Modal';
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
  const fenceMatches = content.match(/(^|\n)```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    return `${content}\n\`\`\``;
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
        inFence = true;
        fenceMarker = openFence[1]![0]!;
        proseBuf.push(line);
        continue;
      }
    } else {
      if (
        (fenceMarker === '`' && /^```+\s*$/.test(trimmed)) ||
        (fenceMarker === '~' && /^~~~+\s*$/.test(trimmed))
      ) {
        inFence = false;
        fenceMarker = '';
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

function getHighlighter(): Promise<ShikiHighlighter | null> {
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

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const appearance = useSessionStore((s) => s.appearance);
  const lang = useSessionStore((s) => s.lang);
  const theme = resolveEffectiveTheme(appearance) === 'dark' ? 'github-dark' : 'github-light';
  const [highlightedHtml, setHighlightedHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const normLang = normalizeCodeLanguage(language);

  useEffect(() => {
    let cancelled = false;
    if (normLang === 'text') {
      setHighlightedHtml(null);
      return;
    }
    void getHighlighter().then(async (hl) => {
      if (!hl || cancelled) return;
      try {
        if (!hl.getLoadedLanguages().includes(normLang)) {
          await hl.loadLanguage(normLang).catch(() => undefined);
        }
        const loaded = hl.getLoadedLanguages().includes(normLang) ? normLang : 'text';
        const html = hl.codeToHtml(code, { lang: loaded, theme });
        if (!cancelled) setHighlightedHtml(html);
      } catch {
        // Fallback to plain code block
      }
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
    <div data-testid="markdown-code-block" className="rok-code-block group/code">
      <button
        type="button"
        data-testid="markdown-code-copy-btn"
        data-copied={copied ? 'true' : undefined}
        onClick={() => void handleCopy()}
        title={copied ? bi('已复制', 'Copied', lang) : bi('复制代码', 'Copy code', lang)}
        aria-label={copied ? bi('已复制', 'Copied', lang) : bi('复制代码', 'Copy code', lang)}
        className={`absolute top-2 right-2 z-10 w-7 h-7 rounded-[6px] flex items-center justify-center transition cursor-pointer ${
          copied
            ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)] opacity-100'
            : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-black/5 dark:hover:bg-white/10 opacity-75 group-hover/code:opacity-100'
        }`}
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
        <span className="sr-only">
          {copied ? bi('已复制', 'Copied', lang) : bi('复制', 'Copy', lang)}
        </span>
      </button>
      {highlightedHtml ? (
        <div
          className="text-[14px] leading-[20px] [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!py-2.5 [&>pre]:!pl-3 [&>pre]:!pr-10 [&>pre]:!whitespace-pre-wrap [&>pre]:!break-words"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre>
          <code>{code}</code>
        </pre>
      )}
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
): React.ReactNode {
  if (typeof node === 'string') {
    return renderTextWithBotChips(node, agents, { highlightQuery: query, inUserBubble: false });
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>{transformInlineNode(child, agents, query)}</React.Fragment>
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
        transformInlineNode(node.props.children, agents, query),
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
}> = ({ content, streaming = false, highlightQuery = '' }) => {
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
          rehypePlugins={[rehypeKatex]}
          urlTransform={(url) =>
            /^(?:grokbot|rokbot|rokbot-local):\/\//i.test(url) ? url : defaultUrlTransform(url)
          }
          components={{
            p: ({ children }) => <p>{transformInlineNode(children, agents, hq)}</p>,
            li: ({ children }) => <li>{transformInlineNode(children, agents, hq)}</li>,
            blockquote: ({ children }) => (
              <blockquote>{transformInlineNode(children, agents, hq)}</blockquote>
            ),
            td: ({ children, ...props }) => (
              <td {...props}>{transformInlineNode(children, agents, hq)}</td>
            ),
            th: ({ children, ...props }) => (
              <th {...props}>{transformInlineNode(children, agents, hq)}</th>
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
              const match = /language-([\w+#.-]+)/.exec(className || '');
              const text = String(children).replace(/\n$/, '');
              const isBlock = Boolean(match) || text.includes('\n');
              if (isBlock) {
                return <CodeBlock language={match?.[1] ?? ''} code={text} />;
              }
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            },
            pre: ({ children }) => <>{children}</>,
            a: ({ href, children }) => {
              const isInApp = Boolean(
                href && /^(?:grokbot|rokbot|rokbot-local):\/\//i.test(href),
              );
              if (isInApp && href) {
                return (
                  <a
                    href={href}
                    data-testid="inapp-deep-link"
                    onClick={(e) => {
                      e.preventDefault();
                      routeInAppDeepLink(href);
                    }}
                    className="active:opacity-60"
                  >
                    {hq ? transformInlineNode(children, [], hq) : children}
                  </a>
                );
              }
              return (
                <a
                  href={href}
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
