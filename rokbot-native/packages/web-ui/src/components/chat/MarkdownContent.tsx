import 'katex/dist/katex.min.css';
import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, ChevronDown, Copy, Sparkles } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { resolveEffectiveTheme } from '@/lib/theme';
import { useSessionStore } from '@/stores/session-store';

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
  // Replace closed <think>...</think> and <thinking>...</thinking> blocks
  let body = content.replace(
    /<think(?:ing)?>([\s\S]*?)<\/think(?:ing)?>/gi,
    (_full, inner: string) => {
      const cleaned = inner.trim();
      if (cleaned) thinkingBlocks.push({ text: cleaned, isStreamingOpen: false });
      return '';
    },
  );

  // Handle unclosed <think> at tail while streaming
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
    <div
      data-testid="markdown-code-block"
      className="my-2.5 rounded-[14px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-code-block)] overflow-hidden shadow-[0_1px_4px_var(--rok-shadow-ambient)]"
    >
      <div className="flex items-center justify-between px-3 py-1.5 bg-[var(--rok-bg-code-header)] border-b border-[var(--rok-border-subtle)] text-[11.5px] text-[var(--rok-text-secondary)]">
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--rok-bg-card)]/75 border border-[var(--rok-border-subtle)] font-mono text-[10.5px] font-semibold uppercase tracking-wide text-[var(--rok-text-primary)]">
          {language || normLang || 'code'}
        </span>
        <button
          type="button"
          data-testid="markdown-code-copy-btn"
          onClick={() => void handleCopy()}
          className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full transition cursor-pointer ${
            copied
              ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
              : 'hover:bg-[var(--rok-bg-card)] hover:text-[var(--rok-text-primary)]'
          }`}
          aria-label="Copy code"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span className="font-medium">{copied ? bi('已复制', 'Copied', lang) : bi('复制', 'Copy', lang)}</span>
        </button>
      </div>
      {highlightedHtml ? (
        <div
          className="p-3.5 overflow-x-auto text-[13px] leading-[1.55] [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!p-0"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre className="p-3.5 overflow-x-auto text-[13px] leading-[1.55] m-0 font-mono text-[var(--rok-text-primary)]">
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

function highlightNode(node: React.ReactNode, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return node;
  if (typeof node === 'string') {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${escaped})`, 'gi');
    if (!re.test(node)) return node;
    const parts = node.split(re);
    return parts.map((part, i) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark
          key={i}
          data-testid="chat-find-mark"
          className="bg-[#FEF08A] dark:bg-[#854D0E]/70 text-inherit rounded-[3px] px-0.5"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      ),
    );
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>{highlightNode(child, q)}</React.Fragment>
    ));
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node) && node.props.children) {
    return React.cloneElement(node, undefined, highlightNode(node.props.children, q));
  }
  return node;
}

export const MarkdownContent: React.FC<{
  content: string;
  streaming?: boolean;
  highlightQuery?: string;
}> = ({ content, streaming = false, highlightQuery = '' }) => {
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
          components={{
            p: ({ children }) => <p>{hq ? highlightNode(children, hq) : children}</p>,
            li: ({ children }) => <li>{hq ? highlightNode(children, hq) : children}</li>,
            blockquote: ({ children }) => (
              <blockquote>{hq ? highlightNode(children, hq) : children}</blockquote>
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
            table: ({ children }) => (
              <div data-testid="markdown-table-card" className="rok-table-card">
                <div className="rok-table-wrap">
                  <table>{children}</table>
                </div>
              </div>
            ),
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
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {hq ? highlightNode(children, hq) : children}
              </a>
            ),
          }}
        >
          {normalized}
        </ReactMarkdown>
      )}
      {streaming && (
        <span
          aria-hidden="true"
          className="inline-block w-2 h-4 ml-1 align-middle bg-[var(--rok-blue-accent)] animate-pulse rounded-xs"
        />
      )}
    </div>
  );
};
