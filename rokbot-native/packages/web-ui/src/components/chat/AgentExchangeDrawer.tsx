import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, ExternalLink, Loader2, Lock, X } from 'lucide-react';
import type { AgentSummary, TolerantTranscriptEntry } from '@rokbot/protocol';
import { bi, formatExactClock } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { MarkdownContent } from './MarkdownContent';

export interface AgentExchangeTarget {
  agentId: string;
  peerAgentId: string;
  peerName: string;
}

export const AgentExchangeDrawer: React.FC<{
  target: AgentExchangeTarget | null;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const agents = useRosterStore((s) => s.agents);
  const selectAgent = useRosterStore((s) => s.selectAgent);
  const timeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;

  const [loading, setLoading] = useState(false);
  const [showSpinner, setShowSpinner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<TolerantTranscriptEntry[]>([]);
  const [peerFromServer, setPeerFromServer] = useState<AgentSummary | null>(null);

  useEffect(() => {
    if (!loading) {
      setShowSpinner(false);
      return;
    }
    const t = setTimeout(() => setShowSpinner(true), 300);
    return () => clearTimeout(t);
  }, [loading]);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setEntries([]);
    setPeerFromServer(null);

    void api
      .getAgentExchange(target.agentId, target.peerAgentId, 50)
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res)
          ? (res as unknown as TolerantTranscriptEntry[])
          : Array.isArray(res?.entries)
            ? res.entries
            : Array.isArray(res?.items)
              ? res.items
              : [];
        setEntries(list);
        if (res && !Array.isArray(res) && res.peer) {
          setPeerFromServer(res.peer);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : bi('加载协作记录失败', 'Failed to load exchange', lang));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target, lang]);

  if (!target) return null;

  const peerAgent =
    agents.find((a) => a.id === target.peerAgentId || a.name === target.peerName) ?? peerFromServer;
  const currentAgent = agents.find((a) => a.id === target.agentId);
  const displayPeerName = peerAgent?.name || target.peerName || target.peerAgentId;

  return (
    <div
      data-testid="agent-exchange-drawer"
      className="rok-modal-backdrop fixed inset-0 z-50 bg-black/35 flex justify-end"
      onClick={onClose}
    >
      <div
        className="rok-drawer-right w-full max-w-md h-full bg-[var(--rok-bg-card)] border-l border-[var(--rok-border)] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--rok-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <RokBotLivingAvatar
              id={peerAgent?.id ?? target.peerAgentId}
              name={displayPeerName}
              avatarStyle={(peerAgent as { avatarStyle?: string } | undefined)?.avatarStyle}
              avatarShape={(peerAgent as { avatarShape?: string } | undefined)?.avatarShape}
              avatarColor={(peerAgent as { avatarColor?: string } | undefined)?.avatarColor}
              avatarUrl={peerAgent?.avatarUrl}
              avatarDataUrl={peerAgent?.avatarDataUrl}
              size={30}
            />
            <div className="min-w-0">
              <div className="text-[14.5px] font-semibold truncate flex items-center gap-1.5">
                <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--rok-blue-accent)] shrink-0" />
                <span className="truncate">
                  {bi(`与 ${displayPeerName} 的协作记录`, `Exchange with ${displayPeerName}`, lang)}
                </span>
              </div>
              <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate">
                {currentAgent?.name ?? target.agentId} ↔ {displayPeerName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {peerAgent && (
              <button
                type="button"
                data-testid="agent-exchange-open-chat"
                onClick={() => {
                  selectAgent(peerAgent.id);
                  onClose();
                }}
                className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{bi('打开对话', 'Open chat', lang)}</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              data-testid="agent-exchange-close"
              onClick={onClose}
              className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
              aria-label={bi('关闭', 'Close', lang)}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            showSpinner ? (
              <div data-testid="agent-exchange-spinner" className="py-10 flex justify-center text-[var(--rok-text-muted)]">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            ) : null
          ) : error ? (
            <div className="p-3 rounded-[12px] bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] text-[13px]">
              {error}
            </div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--rok-text-muted)]">
              {bi('暂无相互沟通记录', 'No inter-bot messages found', lang)}
            </div>
          ) : (
            entries.map((entry, idx) => {
              const rec = entry as {
                id?: string;
                content?: string;
                text?: string;
                role?: string;
                timestampMs?: number;
                fromAgent?: { id?: string; name?: string } | string;
                toAgent?: { id?: string; name?: string } | string;
                message?: { content?: string; text?: string };
              };
              const body =
                rec.content ?? rec.text ?? rec.message?.content ?? rec.message?.text ?? '';
              const fromRef =
                typeof rec.fromAgent === 'string'
                  ? rec.fromAgent
                  : rec.fromAgent?.name || rec.fromAgent?.id;
              const toRef =
                typeof rec.toAgent === 'string'
                  ? rec.toAgent
                  : rec.toAgent?.name || rec.toAgent?.id;
              const directionLabel = fromRef
                ? `${fromRef} → ${currentAgent?.name ?? target.agentId}`
                : toRef
                  ? `${currentAgent?.name ?? target.agentId} → ${toRef}`
                  : rec.role === 'user'
                    ? displayPeerName
                    : currentAgent?.name ?? target.agentId;

              return (
                <div
                  key={rec.id ?? idx}
                  data-testid={`agent-exchange-item-${rec.id ?? idx}`}
                  className="p-3 rounded-[14px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--rok-text-muted)]">
                    <span className="font-semibold text-[var(--rok-text-secondary)] truncate">
                      {directionLabel}
                    </span>
                    {rec.timestampMs && (
                      <span className="tabular-nums shrink-0">
                        {formatExactClock(rec.timestampMs, timeZone)}
                      </span>
                    )}
                  </div>
                  <div className="text-[14px] leading-[20px]">
                    <MarkdownContent content={body} />
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div
          data-testid="agent-exchange-readonly-footer"
          className="px-4 py-2.5 border-t border-[var(--rok-border-subtle)] bg-[var(--rok-bg-paper)] flex items-center justify-center gap-1.5 text-[11.5px] text-[var(--rok-text-muted)]"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{bi('只读 Bot 间协作记录', 'Read-only inter-bot transcript', lang)}</span>
        </div>
      </div>
    </div>
  );
};
