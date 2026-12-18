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
