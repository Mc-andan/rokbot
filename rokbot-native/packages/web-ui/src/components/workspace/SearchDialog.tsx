import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  FileAudio,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { AgentSummary } from '@rokbot/protocol';
import { bi, formatListTime } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, type SearchMediaItem } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

type SearchTab = 'all' | 'messages' | 'files';
type MediaKindFilter = 'all' | 'image' | 'video' | 'audio' | 'file';

interface MessageHit {
  agentId: string;
  entryId?: string;
  snippet?: string;
  timestampMs?: number;
}

type NavigableItem =
  | { kind: 'bot'; agent: AgentSummary }
  | { kind: 'message'; hit: MessageHit }
  | { kind: 'media'; item: SearchMediaItem };

const MEDIA_FILTERS: ReadonlyArray<{ id: MediaKindFilter; zh: string; en: string }> = [
  { id: 'all', zh: '全部', en: 'All' },
  { id: 'image', zh: '图片', en: 'Image' },
  { id: 'video', zh: '视频', en: 'Video' },
  { id: 'audio', zh: '音频', en: 'Audio' },
  { id: 'file', zh: '文件', en: 'File' },
];

function highlightText(text: string, rawQuery: string): React.ReactNode {
  const q = rawQuery.trim();
  if (!q || !text) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rok-search-mark">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

function jumpToTranscriptEntry(agentId: string, entryId?: string): void {
  if (!entryId || typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(
      'rokbot:pendingJumpEntry',
      JSON.stringify({ agentId, entryId, at: Date.now() }),
    );
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent('rokbot:jump-to-entry', { detail: { agentId, entryId } }),
  );
  // Best-effort DOM scroll + highlight pulse if the entry is already rendered in transcript
  let attempts = 0;
  const tryScroll = () => {
    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(entryId)
      : entryId.replace(/"/g, '\\"');
    const el =
      document.querySelector(`[data-entry-id="${escaped}"]`) ??
      document.querySelector(`[data-testid="entry-${escaped}"]`) ??
      document.querySelector(`[data-testid="transcript-entry-${escaped}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('rok-anchor-highlight');
      void el.offsetWidth;
      el.classList.add('rok-anchor-highlight');
      return;
    }
    attempts += 1;
    if (attempts < 8) {
      setTimeout(tryScroll, 120);
    }
  };
  setTimeout(tryScroll, 80);
}

export const SearchDialog: React.FC = () => {
  const open = useUiStore((s) => s.searchOpen);
  const setOpen = useUiStore((s) => s.setSearchOpen);
  const openLightbox = useUiStore((s) => s.openLightbox);
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const selectAgent = useRosterStore((s) => s.selectAgent);

  const [tab, setTab] = useState<SearchTab>('all');
  const [mediaKind, setMediaKind] = useState<MediaKindFilter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [msgResults, setMsgResults] = useState<MessageHit[]>([]);
  const [fileResults, setFileResults] = useState<SearchMediaItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);

  const agentMap = useMemo(() => {
    const m = new Map<string, AgentSummary>();
    for (const a of agents) m.set(a.id, a);
    return m;
  }, [agents]);

  // Zero-latency local Bots & Groups quick-jump list
  const matchingBots = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = agents.filter((a) => !a.isHiddenFromSidebar);
    if (!q) {
      return [...visible]
        .sort((a, b) => (b.lastMessageAt ?? b.updatedAtMs ?? 0) - (a.lastMessageAt ?? a.updatedAtMs ?? 0))
        .slice(0, 8);
    }
    return visible
      .filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.title ?? '').toLowerCase().includes(q) ||
          (a.lastMessagePreview ?? '').toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [agents, query]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    const timer = setTimeout(() => {
      const q = query.trim();
      if (tab === 'files') {
        setLoading(true);
        void api
          .searchMedia({
            query: q || undefined,
            kinds: mediaKind === 'all' ? undefined : [mediaKind],
            limit: 30,
          })
          .then((r) => {
            setFileResults(r.items ?? []);
            setNextCursor(r.nextCursor);
            setErrorMsg(null);
          })
          .catch((err) => {
            setFileResults([]);
            setNextCursor(undefined);
            setErrorMsg(
              err instanceof Error
                ? err.message
                : bi('搜索文件失败，请重试', 'Failed to search files, please retry', lang),
            );
          })
          .finally(() => setLoading(false));
      } else {
        if (!q) {
          setMsgResults([]);
          setLoading(false);
          return;
        }
        setLoading(true);
        void api
          .searchAgents(q, 30)
          .then((r) => {
            setMsgResults(r.items ?? []);
            setErrorMsg(null);
          })
          .catch((err) => {
            setMsgResults([]);
            setErrorMsg(
              err instanceof Error
                ? err.message
                : bi('搜索消息失败，请重试', 'Failed to search messages, please retry', lang),
            );
          })
          .finally(() => setLoading(false));
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [open, query, tab, mediaKind, retryTick, lang]);

  const handleLoadMoreMedia = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api.searchMedia({
        query: query.trim() || undefined,
        kinds: mediaKind === 'all' ? undefined : [mediaKind],
        limit: 30,
        cursor: nextCursor,
      });
      setFileResults((prev) => [...prev, ...(r.items ?? [])]);
      setNextCursor(r.nextCursor);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : bi('加载更多失败', 'Failed to load more', lang),
      );
    } finally {
      setLoadingMore(false);
    }
  };

  // Build unified flat list for ↑/↓/Enter keyboard navigation
  const navigableItems: NavigableItem[] = useMemo(() => {
    if (tab === 'all') {
      return [
        ...matchingBots.map((agent): NavigableItem => ({ kind: 'bot', agent })),
        ...msgResults.map((hit): NavigableItem => ({ kind: 'message', hit })),
      ];
    }
    if (tab === 'messages') {
      return msgResults.map((hit): NavigableItem => ({ kind: 'message', hit }));
    }
    return fileResults.map((item): NavigableItem => ({ kind: 'media', item }));
  }, [tab, matchingBots, msgResults, fileResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [tab, query, mediaKind, open]);

  useEffect(() => {
    if (activeIndex >= navigableItems.length && navigableItems.length > 0) {
      setActiveIndex(navigableItems.length - 1);
    }
  }, [activeIndex, navigableItems.length]);

  const activateItem = useCallback(
    (entry: NavigableItem) => {
      if (entry.kind === 'bot') {
        selectAgent(entry.agent.id);
        setOpen(false);
      } else if (entry.kind === 'message') {
        selectAgent(entry.hit.agentId);
        jumpToTranscriptEntry(entry.hit.agentId, entry.hit.entryId);
        setOpen(false);
      } else {
        const item = entry.item;
        const isImg = item.kind === 'image' || item.mimeType?.startsWith('image/');
        if (isImg) {
          const allImages = fileResults
            .filter((f) => f.kind === 'image' || f.mimeType?.startsWith('image/'))
            .map((f, idx) => ({
              id: `${f.agentId}-${f.entryId}-${idx}`,
              name: f.fileName,
              path: f.path,
              src: '',
            }));
          const targetIdx = Math.max(
            0,
            allImages.findIndex((img) => img.path === item.path && img.name === item.fileName),
          );
          openLightbox(
            allImages.length > 0
              ? allImages
              : [{ id: item.entryId, name: item.fileName, path: item.path, src: '' }],
            targetIdx,
          );
          setOpen(false);
        } else {
          selectAgent(item.agentId);
          jumpToTranscriptEntry(item.agentId, item.entryId);
          setOpen(false);
        }
      }
    },
    [fileResults, openLightbox, selectAgent, setOpen],
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (navigableItems.length > 0) {
        setActiveIndex((i) => (i + 1) % navigableItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (navigableItems.length > 0) {
        setActiveIndex((i) => (i - 1 + navigableItems.length) % navigableItems.length);
      }
    } else if (e.key === 'Enter') {
      if (navigableItems[activeIndex]) {
        e.preventDefault();
        activateItem(navigableItems[activeIndex]!);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const order: SearchTab[] = ['all', 'messages', 'files'];
      const next = order[(order.indexOf(tab) + 1) % order.length]!;
      setTab(next);
    } else if (e.key === 'Escape') {
      if (query.trim()) {
        e.preventDefault();
        e.stopPropagation();
        setQuery('');
      }
    }
  };

  const agentName = (id: string) => agentMap.get(id)?.name ?? id;

  const renderMediaIcon = (item: SearchMediaItem) => {
    if (item.kind === 'image' || item.mimeType?.startsWith('image/')) {
      return <ImageIcon className="w-4 h-4 text-[var(--rok-blue-accent)]" />;
    }
    if (item.kind === 'video' || item.mimeType?.startsWith('video/')) {
      return <FileVideo className="w-4 h-4 text-[var(--rok-text-secondary)]" />;
    }
    if (item.kind === 'audio' || item.mimeType?.startsWith('audio/')) {
      return <FileAudio className="w-4 h-4 text-[var(--rok-text-secondary)]" />;
    }
    return <FileText className="w-4 h-4 text-[var(--rok-text-secondary)]" />;
  };

  // Close on Escape when query is empty
  useEffect(() => {
    if (!open) return;
    const onWinKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !query.trim()) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => window.removeEventListener('keydown', onWinKey);
  }, [open, query, setOpen]);

  let runningRowIdx = 0;
  const showScopeTabs = query.trim().length > 0 || tab !== 'all';

  if (!open) return null;

  return (
    <div
      data-testid="search-dialog"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 backdrop-blur-[1px] pt-[11vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={bi('搜索 Bot、文件和操作', 'Search Bots, files & actions', lang)}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[540px] max-h-[74vh] flex flex-col bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-[18px] shadow-[0_18px_48px_rgba(28,28,28,0.18)] overflow-hidden"
      >
        {/* Borderless top search input */}
        <div className="h-12 px-4 flex items-center gap-2.5 border-b border-[var(--rok-border-subtle)] shrink-0">
          <Search className="w-4 h-4 text-[#8e8e93] shrink-0" />
          <input
            ref={inputRef}
            data-testid="search-dialog-input"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={bi('搜索 Bot、文件和操作', 'Search Bots, files & actions', lang)}
            className="flex-1 bg-transparent text-[14.5px] text-[var(--rok-text-primary)] outline-none placeholder:text-[#8e8e93]"
          />
          {showScopeTabs && (
            <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--rok-bg-surface-2)] text-[10.5px] font-mono text-[#8e8e93]">
              Tab
            </kbd>
          )}
        </div>

        {/* Subtle scope tabs only when typing or switched */}
        {showScopeTabs && (
          <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-2 flex-wrap border-b border-[var(--rok-border-subtle)]">
            <div className="flex gap-1.5">
              <button
                type="button"
                data-testid="search-tab-all"
                onClick={() => setTab('all')}
                className={`h-7 px-2.5 rounded-full text-[12px] font-medium flex items-center gap-1 cursor-pointer transition ${
                  tab === 'all'
                    ? 'bg-[#1c1c1c14] dark:bg-white/15 text-[var(--rok-text-primary)] font-semibold'
                    : 'text-[#8e8e93] hover:bg-[#1c1c1c0a] dark:hover:bg-white/6'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>{bi('全部', 'All', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="search-tab-messages"
                onClick={() => setTab('messages')}
                className={`h-7 px-2.5 rounded-full text-[12px] font-medium flex items-center gap-1 cursor-pointer transition ${
                  tab === 'messages'
                    ? 'bg-[#1c1c1c14] dark:bg-white/15 text-[var(--rok-text-primary)] font-semibold'
                    : 'text-[#8e8e93] hover:bg-[#1c1c1c0a] dark:hover:bg-white/6'
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>{bi('消息', 'Messages', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="search-tab-files"
                onClick={() => setTab('files')}
                className={`h-7 px-2.5 rounded-full text-[12px] font-medium flex items-center gap-1 cursor-pointer transition ${
                  tab === 'files'
                    ? 'bg-[#1c1c1c14] dark:bg-white/15 text-[var(--rok-text-primary)] font-semibold'
                    : 'text-[#8e8e93] hover:bg-[#1c1c1c0a] dark:hover:bg-white/6'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>{bi('文件与媒体', 'Files & media', lang)}</span>
              </button>
            </div>
          </div>
        )}

        {/* Media kind filter pills */}
        {tab === 'files' && (
          <div
            data-testid="search-media-kind-pills"
            className="px-3 pt-2 flex items-center gap-1.5 flex-wrap"
          >
            {MEDIA_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                data-testid={`search-media-kind-${f.id}`}
                onClick={() => setMediaKind(f.id)}
                className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold cursor-pointer transition ${
                  mediaKind === f.id
                    ? 'bg-[var(--rok-blue-accent)] text-white'
                    : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
                }`}
              >
                {bi(f.zh, f.en, lang)}
              </button>
            ))}
          </div>
        )}

        {/* Retryable error banner */}
        {errorMsg && (
          <div
            data-testid="search-error-banner"
            role="alert"
            className="mx-3 mt-2 px-3 py-2 rounded-[12px] bg-[var(--rok-danger)]/10 border border-[var(--rok-danger)]/30 text-[12.5px] text-[var(--rok-danger)] flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{errorMsg}</span>
            </span>
            <button
              type="button"
              data-testid="search-retry-btn"
              onClick={() => setRetryTick((t) => t + 1)}
              className="h-6 px-2.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-danger)]/40 text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{bi('重试', 'Retry', lang)}</span>
            </button>
          </div>
        )}

        <div className="p-2 overflow-y-auto flex-1 space-y-1">
          {/* Instant local Bots & Groups quick-jump section (top of All tab) */}
          {tab === 'all' && matchingBots.length > 0 && (
            <div data-testid="search-bots-section" className="space-y-0.5">
              {query.trim().length > 0 && (
                <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium text-[#8e8e93]">
                  {bi('Bot 与群聊', 'Bots & Groups', lang)}
                </div>
              )}
              {matchingBots.map((bot) => {
                const rowIdx = runningRowIdx++;
                const isActive = rowIdx === activeIndex;
                const members = bot.isGroup
                  ? (bot.memberIds ?? [])
                      .map((id) => agentMap.get(id))
                      .filter((x): x is AgentSummary => Boolean(x))
                  : [];
                return (
                  <button
                    key={bot.id}
                    type="button"
                    data-testid={`search-bot-hit-${bot.id}`}
                    data-active={isActive ? 'true' : 'false'}
                    onMouseEnter={() => setActiveIndex(rowIdx)}
                    onClick={() => activateItem({ kind: 'bot', agent: bot })}
                    className={`w-full px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 text-left cursor-pointer transition ${
                      isActive
                        ? 'bg-[#1c1c1c0d] dark:bg-white/10'
                        : 'hover:bg-[#1c1c1c08] dark:hover:bg-white/6'
                    }`}
                  >
                    <RokBotLivingAvatar
                      id={bot.id}
                      name={bot.name}
                      avatarStyle={(bot as { avatarStyle?: string }).avatarStyle}
                      avatarShape={(bot as { avatarShape?: string }).avatarShape}
                      avatarColor={(bot as { avatarColor?: string }).avatarColor}
                      avatarUrl={bot.avatarUrl}
                      avatarDataUrl={bot.avatarDataUrl}
                      isGroup={bot.isGroup}
                      memberAgents={members}
                      size={28}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-semibold truncate text-[var(--rok-text-primary)]">
                        {highlightText(bot.name, query)}
                      </div>
                      <div className="text-[12px] text-[#8e8e93] truncate">
                        {highlightText(
                          bot.lastMessagePreview || bot.title || (bot.isGroup ? bi('群聊', 'Group', lang) : 'Bot'),
                          query,
                        )}
                      </div>
                    </div>
                    {(bot.hasUnread || (bot.unreadCount ?? 0) > 0) && (
                      <span className="w-2 h-2 rounded-full bg-[#1084FE] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Messages section (shown in 'all' when query present, or 'messages' tab) */}
          {(tab === 'messages' || (tab === 'all' && query.trim().length > 0)) && (
            <div data-testid="search-messages-section" className="space-y-0.5">
              {tab === 'all' && (
                <div className="px-2.5 pt-2 pb-0.5 text-[11px] font-medium text-[#8e8e93]">
                  {bi('消息记录', 'Messages', lang)}
                </div>
              )}
              {loading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-[13px] text-[#8e8e93]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{bi('搜索中…', 'Searching…', lang)}</span>
                </div>
              ) : msgResults.length === 0 ? (
                !errorMsg && (
                  <div className="py-6 text-center text-[13px] text-[#8e8e93]">
                    {query.trim()
                      ? bi('未找到匹配消息', 'No matching messages', lang)
                      : bi('输入关键词开始搜索消息', 'Enter keywords to search messages', lang)}
                  </div>
                )
              ) : (
                <div className="space-y-0.5">
                  {msgResults.map((item, idx) => {
                    const rowIdx = runningRowIdx++;
                    const isActive = rowIdx === activeIndex;
                    return (
                      <button
                        key={`${item.agentId}-${item.entryId ?? idx}`}
                        type="button"
                        data-testid={`search-msg-hit-${item.entryId ?? idx}`}
                        data-active={isActive ? 'true' : 'false'}
                        onMouseEnter={() => setActiveIndex(rowIdx)}
                        onClick={() => activateItem({ kind: 'message', hit: item })}
                        className={`w-full py-2 px-2.5 text-left rounded-[10px] cursor-pointer transition ${
                          isActive
                            ? 'bg-[#1c1c1c0d] dark:bg-white/10'
                            : 'hover:bg-[#1c1c1c08] dark:hover:bg-white/6'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px] text-[#8e8e93]">
                          <span className="font-semibold text-[var(--rok-text-primary)] truncate">
                            {agentName(item.agentId)}
                          </span>
                          <span className="shrink-0">{formatListTime(item.timestampMs, lang)}</span>
                        </div>
                        <p className="text-[12.5px] text-[var(--rok-text-secondary)] line-clamp-2 mt-0.5">
                          {highlightText(item.snippet ?? '', query)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Files & Media tab */}
          {tab === 'files' && (
            <div data-testid="search-files-section" className="space-y-1">
              {loading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-[13px] text-[#8e8e93]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{bi('搜索中…', 'Searching…', lang)}</span>
                </div>
              ) : fileResults.length === 0 ? (
                !errorMsg && (
                  <div className="py-8 text-center text-[13px] text-[#8e8e93]">
                    {bi('未找到文件或媒体', 'No files or media found', lang)}
                  </div>
                )
              ) : (
                <>
                  <div className="space-y-0.5">
                    {fileResults.map((item, idx) => {
                      const rowIdx = runningRowIdx++;
                      const isActive = rowIdx === activeIndex;
                      return (
                        <div
                          key={`${item.agentId}-${item.entryId}-${idx}`}
                          data-testid={`search-file-hit-${item.entryId}`}
                          data-active={isActive ? 'true' : 'false'}
                          onMouseEnter={() => setActiveIndex(rowIdx)}
                          className={`py-2 px-2.5 flex items-center gap-3 rounded-[10px] transition ${
                            isActive
                              ? 'bg-[#1c1c1c0d] dark:bg-white/10'
                              : 'hover:bg-[#1c1c1c08] dark:hover:bg-white/6'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => activateItem({ kind: 'media', item })}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                          >
                            <div className="w-8 h-8 rounded-lg bg-[var(--rok-bg-surface-2)] flex items-center justify-center shrink-0">
                              {renderMediaIcon(item)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[13.5px] font-medium truncate">
                                {highlightText(item.fileName, query)}
                              </div>
                              <div className="text-[11.5px] text-[#8e8e93] truncate">
                                {agentName(item.agentId)} · {item.mimeType || item.kind}
                              </div>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              selectAgent(item.agentId);
                              jumpToTranscriptEntry(item.agentId, item.entryId);
                              setOpen(false);
                            }}
                            className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[11px] font-medium text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] cursor-pointer shrink-0"
                          >
                            {bi('定位会话', 'Jump', lang)}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {nextCursor && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        data-testid="search-media-load-more"
                        disabled={loadingMore}
                        onClick={() => void handleLoadMoreMedia()}
                        className="h-8 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{bi('加载更多', 'Load more', lang)}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'all' && matchingBots.length === 0 && !query.trim() && (
            <div className="py-8 text-center text-[13px] text-[#8e8e93]">
              {bi('输入关键词搜索 Bot、消息或文件', 'Type to search Bots, messages, or files', lang)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
