import 'katex/dist/katex.min.css';
import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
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
      className="my-2.5 rounded-[14px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-code-block)] overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-[var(--rok-bg-code-header)] border-b border-[var(--rok-border-subtle)] text-[11.5px] text-[var(--rok-text-secondary)]">
        <span className="font-mono font-semibold uppercase tracking-wide">
          {language || normLang || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1.5 px-2 py-0.5 rounded-full hover:bg-[var(--rok-bg-card)] hover:text-[var(--rok-text-primary)] transition cursor-pointer"
          aria-label="Copy code"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          <span className="font-medium">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {highlightedHtml ? (
        <div
          className="p-3.5 overflow-x-auto text-[13px] leading-[1.5] [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!p-0"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre className="p-3.5 overflow-x-auto text-[13px] leading-[1.5] m-0 font-mono text-[var(--rok-text-primary)]">
          <code>{code}</code>
        </pre>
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
  const normalized = useMemo(
    () => normalizeStreamingMarkdown(content, streaming),
    [content, streaming],
  );
  const hq = highlightQuery.trim();

  return (
    <div className="rok-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          p: ({ children }) => <p>{hq ? highlightNode(children, hq) : children}</p>,
          li: ({ children }) => <li>{hq ? highlightNode(children, hq) : children}</li>,
          blockquote: ({ children }) => (
            <blockquote>{hq ? highlightNode(children, hq) : children}</blockquote>
          ),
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
      {streaming && (
        <span
          aria-hidden="true"
          className="inline-block w-2 h-4 ml-1 align-middle bg-[var(--rok-blue-accent)] animate-pulse rounded-xs"
        />
      )}
    </div>
  );
};
