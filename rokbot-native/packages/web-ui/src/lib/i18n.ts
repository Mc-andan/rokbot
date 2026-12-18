import { resolveLanguage, type LocaleMode } from './theme';

export type Lang = 'zh' | 'en';

export function bi(zh: string, en: string, lang: Lang): string {
  return lang === 'zh' ? zh : en;
}

export function formatListTime(
  timestampMs: number | null | undefined,
  lang: Lang,
  timeZone?: string,
): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '';
  const d = new Date(timestampMs);
  const now = new Date();
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const tzOpt = timeZone ? { timeZone } : {};

  const sameDay =
    d.toLocaleDateString('en-CA', tzOpt) === now.toLocaleDateString('en-CA', tzOpt);
  if (sameDay) {
    return d.toLocaleTimeString(locale, { ...tzOpt, hour: '2-digit', minute: '2-digit', hour12: lang === 'en' });
  }

  const yesterday = new Date(now.getTime() - 86_400_000);
  if (d.toLocaleDateString('en-CA', tzOpt) === yesterday.toLocaleDateString('en-CA', tzOpt)) {
    return lang === 'zh' ? '昨天' : 'Yesterday';
  }

  const diffDays = (now.getTime() - d.getTime()) / 86_400_000;
  if (diffDays >= 0 && diffDays < 7) {
    return d.toLocaleDateString(locale, { ...tzOpt, weekday: 'short' });
  }

  const sameYear = d.getFullYear() === now.getFullYear();
  if (sameYear) {
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatChatDividerTime(
  timestampMs: number,
  lang: Lang,
  timeZone?: string,
): string {
  const d = new Date(timestampMs);
  const now = new Date();
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const tzOpt = timeZone ? { timeZone } : {};
  const timeStr = d.toLocaleTimeString(locale, {
    ...tzOpt,
    hour: '2-digit',
    minute: '2-digit',
    hour12: lang === 'en',
  });
  const dayKey = d.toLocaleDateString('en-CA', tzOpt);
  const todayKey = now.toLocaleDateString('en-CA', tzOpt);
  if (dayKey === todayKey) {
    return lang === 'zh' ? `今天 ${timeStr}` : `Today ${timeStr}`;
  }
  const yesterdayKey = new Date(now.getTime() - 86_400_000).toLocaleDateString('en-CA', tzOpt);
  if (dayKey === yesterdayKey) {
    return lang === 'zh' ? `昨天 ${timeStr}` : `Yesterday ${timeStr}`;
  }
  const datePart = d.toLocaleDateString(locale, { ...tzOpt, month: 'short', day: 'numeric' });
  return `${datePart} ${timeStr}`;
}

export function formatExactClock(timestampMs: number, timeZone?: string): string {
  return new Date(timestampMs).toLocaleTimeString([], {
    ...(timeZone ? { timeZone } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getActiveLang(mode: LocaleMode): Lang {
  return resolveLanguage(mode);
}

export type InlineRichSegmentKind = 'text' | 'bold' | 'italic' | 'code' | 'strike';

export interface InlineRichSegment {
  kind: InlineRichSegmentKind;
  text: string;
}

/**
 * Normalizes block-level Markdown & truncated markers for single-line Bot list previews
 * while preserving inline formatting (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`).
 */
export function normalizeInlineRichPreview(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ' '))
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(^|\n)\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  // Handle server-truncated trailing markers so raw `**` never leaks into previews
  const balanceToken = (input: string, marker: string) => {
    const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const count = (input.match(new RegExp(escaped, 'g')) || []).length;
    if (count % 2 === 1) {
      if (input.endsWith(marker)) {
        return input.slice(0, -marker.length).trimEnd();
      }
      return `${input}${marker}`;
    }
    return input;
  };
  text = balanceToken(text, '`');
  text = balanceToken(text, '**');
  text = balanceToken(text, '__');
  text = balanceToken(text, '~~');
  return text.trim();
}

/** Parses normalized single-line Markdown into inline styled segments for Bot list previews. */
export function parseInlineRichSegments(raw: string | null | undefined): InlineRichSegment[] {
  const clean = normalizeInlineRichPreview(raw);
  if (!clean) return [];
  const out: InlineRichSegment[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*[^*\n]+?\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    if (m.index > last) {
      out.push({ kind: 'text', text: clean.slice(last, m.index) });
    }
    const token = m[0];
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      out.push({ kind: 'code', text: token.slice(1, -1) });
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      out.push({ kind: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      out.push({ kind: 'strike', text: token.slice(2, -2) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      out.push({ kind: 'italic', text: token.slice(1, -1) });
    } else {
      out.push({ kind: 'text', text: token });
    }
    last = m.index + token.length;
  }
  if (last < clean.length) {
    out.push({ kind: 'text', text: clean.slice(last) });
  }
  return out;
}

/** Strips common Markdown delimiters from message previews for crisp single/multi-line snippets. */
export function stripMarkdownForPreview(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?|```/g, ' '))
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)[>#*-]+(?=\s)/g, '$1')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
