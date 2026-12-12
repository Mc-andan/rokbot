import React, { useEffect, useState } from 'react';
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

let highlighterPromise: Promise<ShikiHighlighter | null> | null = null;

function getHighlighter(): Promise<ShikiHighlighter | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!highlighterPromise) {
    highlighterPromise = import('shiki')
      .then((mod) =>
        mod.createHighlighter({
          themes: ['github-light', 'github-dark'],
          langs: ['typescript', 'javascript', 'tsx', 'json', 'bash', 'python', 'markdown', 'css', 'html'],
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

  useEffect(() => {
    let cancelled = false;
    const normLang = language.toLowerCase().trim() || 'text';
    if (normLang === 'text' || normLang === 'plaintext') {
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
  }, [code, language, theme]);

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
    <div className="my-2 rounded-[12px] border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--rok-border)] text-[11.5px] text-[var(--rok-text-muted)]">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1 hover:text-[var(--rok-text-primary)] cursor-pointer"
          aria-label="Copy code"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {highlightedHtml ? (
        <div
          className="p-3 overflow-x-auto text-[13px] leading-[1.45] [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!p-0"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre className="p-3 overflow-x-auto text-[13px] leading-[1.45] m-0 font-mono">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
};

export const MarkdownContent: React.FC<{ content: string; streaming?: boolean }> = ({
  content,
  streaming = false,
}) => {
  return (
    <div className="rok-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          table: ({ children }) => (
            <div className="rok-table-wrap">
              <table>{children}</table>
            </div>
          ),
          code: ({ className, children, ...props }) => {
            const match = /language-([\w-]+)/.exec(className || '');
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
              {children}
            </a>
          ),
        }}
      >
        {content}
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
