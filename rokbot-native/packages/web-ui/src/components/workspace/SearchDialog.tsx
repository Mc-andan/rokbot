import React, { useEffect, useState } from 'react';
import { FileText, Image as ImageIcon, MessageSquare, Search } from 'lucide-react';
import { bi, formatListTime } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, type SearchMediaItem } from '@/transport';
import { Modal } from '@/components/common/Modal';

export const SearchDialog: React.FC = () => {
  const open = useUiStore((s) => s.searchOpen);
  const setOpen = useUiStore((s) => s.setSearchOpen);
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const selectAgent = useRosterStore((s) => s.selectAgent);

  const [tab, setTab] = useState<'messages' | 'files'>('messages');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [msgResults, setMsgResults] = useState<
    Array<{ agentId: string; entryId?: string; snippet?: string; timestampMs?: number }>
  >([]);
  const [fileResults, setFileResults] = useState<SearchMediaItem[]>([]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const q = query.trim();
      if (!q && tab === 'messages') {
        setMsgResults([]);
        return;
      }
      setLoading(true);
      if (tab === 'messages') {
        void api
          .searchAgents(q, 30)
          .then((r) => setMsgResults(r.items ?? []))
          .catch(() => setMsgResults([]))
          .finally(() => setLoading(false));
      } else {
        void api
          .searchMedia({ query: q || undefined, limit: 40 })
          .then((r) => setFileResults(r.items ?? []))
          .catch(() => setFileResults([]))
          .finally(() => setLoading(false));
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [open, query, tab]);

  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={bi('搜索消息与文件', 'Search messages & files', lang)}
      maxWidthClass="max-w-xl"
      testId="search-dialog"
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2 h-10 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)]">
          <Search className="w-4 h-4 text-[var(--rok-text-muted)]" />
          <input
            data-testid="search-dialog-input"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={bi('输入关键词…', 'Type a keyword…', lang)}
            className="flex-1 bg-transparent text-[14.5px] outline-none"
          />
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            data-testid="search-tab-messages"
            onClick={() => setTab('messages')}
            className={`h-8 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              tab === 'messages'
                ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{bi('消息', 'Messages', lang)}</span>
          </button>
          <button
            type="button"
            data-testid="search-tab-files"
            onClick={() => setTab('files')}
            className={`h-8 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer ${
              tab === 'files'
                ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{bi('文件与媒体', 'Files & media', lang)}</span>
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-[var(--rok-border)]">
          {loading ? (
            <div className="py-8 text-center text-[13px] text-[var(--rok-text-muted)]">
              {bi('搜索中…', 'Searching…', lang)}
            </div>
          ) : tab === 'messages' ? (
            msgResults.length === 0 ? (
              <div className="py-8 text-center text-[13px] text-[var(--rok-text-muted)]">
                {query.trim()
                  ? bi('未找到匹配消息', 'No matching messages', lang)
                  : bi('输入关键词开始搜索消息', 'Enter keywords to search messages', lang)}
              </div>
            ) : (
              msgResults.map((item, idx) => (
                <button
                  key={`${item.agentId}-${item.entryId ?? idx}`}
                  type="button"
                  onClick={() => {
                    selectAgent(item.agentId);
                    setOpen(false);
                  }}
                  className="w-full py-2.5 px-2 text-left hover:bg-[var(--rok-bg-surface-2)]/60 rounded-lg cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[12px] text-[var(--rok-text-muted)]">
                    <span className="font-semibold text-[var(--rok-text-primary)]">
                      {agentName(item.agentId)}
                    </span>
                    <span>{formatListTime(item.timestampMs, lang)}</span>
                  </div>
                  <p className="text-[13.5px] text-[var(--rok-text-secondary)] line-clamp-2 mt-0.5">
                    {item.snippet}
                  </p>
                </button>
              ))
            )
          ) : fileResults.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--rok-text-muted)]">
              {bi('未找到文件或媒体', 'No files or media found', lang)}
            </div>
          ) : (
            fileResults.map((item, idx) => (
              <button
                key={`${item.agentId}-${item.entryId}-${idx}`}
                type="button"
                onClick={() => {
                  selectAgent(item.agentId);
                  setOpen(false);
                }}
                className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-[var(--rok-bg-surface-2)]/60 rounded-lg cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-[var(--rok-bg-surface-2)] flex items-center justify-center shrink-0">
                  {item.kind === 'image' ? (
                    <ImageIcon className="w-4 h-4 text-[var(--rok-blue-accent)]" />
                  ) : (
                    <FileText className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-medium truncate">{item.fileName}</div>
                  <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
                    {agentName(item.agentId)} · {item.mimeType}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
};
