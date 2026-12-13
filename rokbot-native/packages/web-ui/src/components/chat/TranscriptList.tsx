import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { AlertTriangle, ArrowDown, Clock, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import type {
  TolerantTranscriptEntry,
  ToolCallTranscriptEntry,
  ToolResultTranscriptEntry,
} from '@rokbot/protocol';
import { bi, formatChatDividerTime } from '@/lib/i18n';
import { isEntryRenderable, useChatStore } from '@/stores/chat-store';
import { useOutboxStore } from '@/stores/outbox-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type LightboxImageItem, type RightPanelTab } from '@/stores/ui-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { TranscriptEntryCard, type RenderRowItem } from './TranscriptEntryCard';

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const BASE_FIRST_INDEX = 100_000;
const EMPTY_ENTRIES: TolerantTranscriptEntry[] = [];
const EMPTY_OPTIMISTIC: never[] = [];

interface TranscriptListProps {
  agentId: string;
  agentName?: string;
  avatarStyle?: string;
  isRunning?: boolean;
  isGroup: boolean;
  highlightQuery?: string;
  onOpenToolDrawer: (call: ToolCallTranscriptEntry, result?: ToolResultTranscriptEntry) => void;
  onOpenDetailTab?: (tab: RightPanelTab) => void;
}

export const TranscriptList: React.FC<TranscriptListProps> = ({
  agentId,
  agentName = 'RokBot',
  avatarStyle,
  isRunning = false,
  isGroup,
  highlightQuery = '',
  onOpenToolDrawer,
  onOpenDetailTab,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const entries = useChatStore((s) => s.entriesByAgent[agentId] ?? EMPTY_ENTRIES);
  const nextBeforeSeq = useChatStore((s) => s.nextBeforeSeqByAgent[agentId] ?? null);
  const loadingInitial = useChatStore((s) => s.loadingInitialByAgent[agentId] ?? false);
  const loadingOlder = useChatStore((s) => s.loadingOlderByAgent[agentId] ?? false);
  const unreadDividerEntryId = useChatStore((s) => s.unreadDividerEntryIdByAgent[agentId] ?? null);
  const optimistic = useChatStore((s) => s.optimisticByAgent[agentId] ?? EMPTY_OPTIMISTIC);
  const loadOlder = useChatStore((s) => s.loadOlder);

  const outboxItems = useOutboxStore((s) => s.items);
  const retryOutbox = useOutboxStore((s) => s.retryItem);
  const discardOutbox = useOutboxStore((s) => s.discardItem);
  const pendingJumpEntryId = useUiStore((s) => s.pendingJumpEntryId);
  const setPendingJumpEntryId = useUiStore((s) => s.setPendingJumpEntryId);

  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const [highlightedEntryId, setHighlightedEntryId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpLoadAttemptsRef = useRef<{ targetId: string | null; count: number }>({
    targetId: null,
    count: 0,
  });
  const prevLenRef = useRef(0);

  const timeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;
  const agentOutbox = useMemo(
    () => outboxItems.filter((i) => i.agentId === agentId),
    [outboxItems, agentId],
  );

  // Pair tool-call + tool-result and group consecutive tool-calls
  const { renderItems, allImages } = useMemo(() => {
    const visible = entries.filter(isEntryRenderable);
    const resultMap = new Map<string, ToolResultTranscriptEntry>();
    for (const e of visible) {
      if (e.kind === 'tool-result') {
        const tr = e as ToolResultTranscriptEntry;
        const key = tr.toolCallId ?? tr.callId;
        if (key) resultMap.set(key, tr);
      }
    }

    const items: RenderRowItem[] = [];
    const images: LightboxImageItem[] = [];

    for (const e of visible) {
      if (e.kind === 'tool-result') continue;

      if (e.kind === 'tool-call') {
        const tc = e as ToolCallTranscriptEntry;
        const callKey = tc.toolCallId ?? tc.callId ?? tc.id;
        const paired = callKey ? resultMap.get(callKey) : undefined;
        const last = items[items.length - 1];
        if (last && last.kind === 'tool-group') {
          last.calls.push({ call: tc, result: paired });
        } else {
          items.push({
            kind: 'tool-group',
            id: tc.id,
            timestampMs: tc.timestampMs ?? Date.now(),
            calls: [{ call: tc, result: paired }],
          });
        }
        continue;
      }

      // Collect images for lightbox gallery
      if (e.kind === 'user-attachment') {
        const ua = e as { id: string; file_path: string; file_name: string; mimeType?: string };
        if (
          ua.mimeType?.startsWith('image/') ||
          /\.(png|jpe?g|webp|gif)$/i.test(ua.file_name)
        ) {
          images.push({
            id: ua.id,
            name: ua.file_name,
            path: ua.file_path,
            src: '',
          });
        }
      } else if (e.kind === 'send-message') {
        const sm = e as { id: string; message?: { attachments?: Array<Record<string, unknown>> } };
        for (const att of sm.message?.attachments ?? []) {
          const p = typeof att.path === 'string' ? att.path : undefined;
          const u = typeof att.url === 'string' ? att.url : undefined;
          const name = (typeof att.fileName === 'string' ? att.fileName : undefined) ?? 'image.png';
          const mime = typeof att.mimeType === 'string' ? att.mimeType : '';
          if (att.kind === 'image' || mime.startsWith('image/')) {
            images.push({
              id: `${sm.id}-${name}`,
              name,
              path: p,
              src: u ? api.transport.assetUrl(u) : '',
            });
          }
        }
      }

      items.push({ kind: 'entry', entry: e });
    }

    return { renderItems: items, allImages: images };
  }, [entries]);

  // Track unseen count when scrolled up
  React.useEffect(() => {
    if (atBottom) {
      setUnseenCount(0);
    } else if (renderItems.length > prevLenRef.current) {
      setUnseenCount((c) => c + (renderItems.length - prevLenRef.current));
    }
    prevLenRef.current = renderItems.length;
  }, [renderItems.length, atBottom]);

  // Keep Virtuoso firstItemIndex decreasing as older messages prepend
  const firstItemIndex = Math.max(0, BASE_FIRST_INDEX - renderItems.length);

  // Trigger a 1.5s highlight pulse on a jumped entry
  const triggerHighlight = React.useCallback((entryId: string) => {
    setHighlightedEntryId(entryId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedEntryId((cur) => (cur === entryId ? null : cur));
    }, 1500);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // Consume `pendingJumpEntryId` from ui-store: load older pages if needed, scroll & highlight 1.5s
  useEffect(() => {
    if (!pendingJumpEntryId || loadingInitial) return;

    const targetIdx = renderItems.findIndex((r) =>
      r.kind === 'entry'
        ? r.entry.id === pendingJumpEntryId
        : r.id === pendingJumpEntryId || r.calls.some((c) => c.call.id === pendingJumpEntryId),
    );

    if (targetIdx >= 0) {
      virtuosoRef.current?.scrollToIndex({
        index: targetIdx,
        align: 'center',
        behavior: 'smooth',
      });
      triggerHighlight(pendingJumpEntryId);
      jumpLoadAttemptsRef.current = { targetId: null, count: 0 };
      setPendingJumpEntryId(null);
      return;
    }

    // Entry is above the current window -> load older pages up to 12 attempts
    if (nextBeforeSeq !== null && !loadingOlder) {
      if (jumpLoadAttemptsRef.current.targetId !== pendingJumpEntryId) {
        jumpLoadAttemptsRef.current = { targetId: pendingJumpEntryId, count: 0 };
      }
      if (jumpLoadAttemptsRef.current.count < 12) {
        jumpLoadAttemptsRef.current.count += 1;
        void loadOlder(agentId);
      } else {
        jumpLoadAttemptsRef.current = { targetId: null, count: 0 };
        setPendingJumpEntryId(null);
      }
    } else if (nextBeforeSeq === null && !loadingOlder) {
      jumpLoadAttemptsRef.current = { targetId: null, count: 0 };
      setPendingJumpEntryId(null);
    }
  }, [
    pendingJumpEntryId,
    renderItems,
    loadingInitial,
    loadingOlder,
    nextBeforeSeq,
    loadOlder,
    agentId,
    setPendingJumpEntryId,
    triggerHighlight,
  ]);

  if (loadingInitial && renderItems.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-[var(--rok-text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div data-testid="transcript-list" className="relative flex-1 min-h-0 flex flex-col">
      {renderItems.length === 0 && optimistic.length === 0 && agentOutbox.length === 0 ? (
        <div className="flex-1 pt-[56px] flex items-center justify-center text-center px-6 text-[var(--rok-text-muted)] text-[14.5px]">
          {bi('发送一条消息开始对话', 'Send a message to start the conversation', lang)}
        </div>
      ) : (
        <Virtuoso
          ref={virtuosoRef}
          className="flex-1 rok-transcript-fade"
          data={renderItems}
          firstItemIndex={firstItemIndex}
          initialTopMostItemIndex={Math.max(0, renderItems.length - 1)}
          alignToBottom
          followOutput={(isAtBottom) => (isAtBottom ? 'smooth' : false)}
          atBottomStateChange={(bottom) => {
            setAtBottom(bottom);
            if (bottom) setUnseenCount(0);
          }}
          startReached={() => {
            if (nextBeforeSeq !== null && !loadingOlder) {
              void loadOlder(agentId);
            }
          }}
          components={{
            Header: () => (
              <div className="pt-[56px]">
                {loadingOlder && (
                  <div className="py-3 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--rok-text-muted)]" />
                  </div>
                )}
              </div>
            ),
            Footer: () => (
              <div className="pb-3 space-y-1.5">
                {optimistic.map((opt) => (
                  <div
                    key={opt.clientNonce}
                    data-testid={`optimistic-msg-${opt.clientNonce}`}
                    className="flex justify-end my-1.5 opacity-60"
                  >
                    <div className="max-w-[78%] rounded-[var(--rok-radius-bubble)] px-3.5 py-2.5 bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)] flex items-end gap-2">
                      <span className="text-[15px] whitespace-pre-wrap">{opt.prompt}</span>
                      <Clock className="w-3.5 h-3.5 shrink-0 mb-0.5 opacity-80" />
                    </div>
                  </div>
                ))}

                {agentOutbox.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`outbox-msg-${item.clientNonce}`}
                    className="flex flex-col items-end my-1.5"
                  >
                    <div className="max-w-[78%] rounded-[var(--rok-radius-bubble)] px-3.5 py-2.5 bg-[var(--rok-user-bubble)] text-[var(--rok-user-bubble-text)] opacity-85">
                      <div className="text-[15px] whitespace-pre-wrap">{item.prompt}</div>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[12px] text-[var(--rok-danger)]">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{item.lastError || bi('发送失败', 'Failed to send', lang)}</span>
                      <button
                        type="button"
                        data-testid={`outbox-retry-${item.clientNonce}`}
                        onClick={() => void retryOutbox(item.id, true)}
                        className="underline font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{bi('点按重试', 'Tap to retry', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => discardOutbox(item.id)}
                        className="text-[var(--rok-text-muted)] hover:text-[var(--rok-danger)] cursor-pointer"
                        aria-label={bi('丢弃', 'Discard', lang)}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}

                {isRunning && (
                  <div
                    data-testid="chat-progress-indicator"
                    className="px-3 sm:px-5 pt-1 flex items-center gap-2 text-[13px] text-[var(--rok-text-muted)]"
                  >
                    <RokBotLivingAvatar
                      id={agentId}
                      name={agentName}
                      avatarStyle={avatarStyle}
                      size={22}
                      thinking
                    />
                    <span className="animate-pulse">
                      {bi('正在一点点推进…', 'Making steady progress…', lang)}
                    </span>
                  </div>
                )}
              </div>
            ),
          }}
          itemContent={(virtIdx, item) => {
            const idx = virtIdx - firstItemIndex;
            const prev = idx > 0 ? renderItems[idx - 1] : undefined;
            const curTs =
              item.kind === 'tool-group' ? item.timestampMs : (item.entry.timestampMs ?? 0);
            const prevTs =
              prev === undefined
                ? 0
                : prev.kind === 'tool-group'
                  ? prev.timestampMs
                  : (prev.entry.timestampMs ?? 0);

            const showTimeDivider =
              curTs > 0 &&
              (prev === undefined ||
                curTs - prevTs > FIFTEEN_MIN_MS ||
                new Date(curTs).toDateString() !== new Date(prevTs).toDateString());

            const entryId = item.kind === 'entry' ? item.entry.id : undefined;
            const showUnreadDivider = Boolean(
              unreadDividerEntryId && entryId === unreadDividerEntryId,
            );

            // Group author header: show speaker attribution on every member reply bubble in group chats
            let showAuthorHeader = false;
            if (isGroup && item.kind === 'entry') {
              const raw = item.entry as {
                role?: string;
                author?: { id?: string; name?: string };
                authorId?: string;
                senderId?: string;
                senderName?: string;
                authorName?: string;
              };
              const isUserEntry =
                item.entry.kind === 'user-attachment' ||
                (item.entry.kind === 'message' && raw.role === 'user');
              if (!isUserEntry) {
                const speakerKey =
                  raw.author?.id ||
                  raw.authorId ||
                  raw.senderId ||
                  raw.author?.name ||
                  raw.senderName ||
                  raw.authorName;
                showAuthorHeader = Boolean(speakerKey);
              }
            }

            return (
              <div className="px-3 sm:px-5">
                {showTimeDivider && (
                  <div className="my-3 text-center text-[12.5px] text-[var(--rok-text-muted)]">
                    {formatChatDividerTime(curTs, lang, timeZone)}
                  </div>
                )}

                {showUnreadDivider && (
                  <div
                    data-testid="chat-unread-divider"
                    className="my-3 flex items-center gap-3 text-[11.5px] font-bold text-[var(--rok-blue-accent)]"
                  >
                    <div className="flex-1 h-px bg-[var(--rok-blue-accent)]" />
                    <span>{bi('新消息', 'NEW', lang)}</span>
                    <div className="flex-1 h-px bg-[var(--rok-blue-accent)]" />
                  </div>
                )}

                <TranscriptEntryCard
                  agentId={agentId}
                  item={item}
                  allEntries={entries}
                  allImages={allImages}
                  isGroup={isGroup}
                  showAuthorHeader={showAuthorHeader}
                  isHighlighted={
                    Boolean(highlightedEntryId) &&
                    (entryId === highlightedEntryId ||
                      (item.kind === 'tool-group' &&
                        (item.id === highlightedEntryId ||
                          item.calls.some((c) => c.call.id === highlightedEntryId))))
                  }
                  highlightQuery={highlightQuery}
                  onOpenToolDrawer={onOpenToolDrawer}
                  onOpenDetailTab={onOpenDetailTab}
                  onJumpToEntry={(targetId) => {
                    const targetIdx = renderItems.findIndex(
                      (r) => r.kind === 'entry' && r.entry.id === targetId,
                    );
                    if (targetIdx >= 0) {
                      virtuosoRef.current?.scrollToIndex({
                        index: targetIdx,
                        align: 'center',
                        behavior: 'smooth',
                      });
                      triggerHighlight(targetId);
                    } else {
                      setPendingJumpEntryId(targetId);
                    }
                  }}
                />
              </div>
            );
          }}
        />
      )}

      {/* Jump-to-bottom pill */}
      {!atBottom && renderItems.length > 0 && (
        <button
          type="button"
          data-testid="chat-jump-to-bottom"
          onClick={() => {
            virtuosoRef.current?.scrollToIndex({
              index: renderItems.length - 1,
              align: 'end',
              behavior: 'smooth',
            });
            setUnseenCount(0);
          }}
          className="absolute bottom-3 right-4 h-10 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-lg flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer hover:bg-[var(--rok-bg-surface-2)]"
        >
          <ArrowDown className="w-4 h-4" />
          {unseenCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[var(--rok-blue-accent)] text-white text-[11px] font-bold">
              {unseenCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
};
