import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bot,
  ChevronDown,
  EyeOff,
  LayoutGrid,
  MailCheck,
  Pin,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
} from 'lucide-react';
import type { AgentSummary } from '@rokbot/protocol';
import { bi, formatListTime } from '@/lib/i18n';
import {
  groupAgentsForSidebar,
  useRosterStore,
  type RosterGroupKey,
} from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';

const GROUP_TITLES: Record<RosterGroupKey, { zh: string; en: string }> = {
  pending: { zh: '待处理', en: 'Needs attention' },
  running: { zh: '进行中', en: 'In progress' },
  unread: { zh: '未读', en: 'Unread' },
  read: { zh: '已读', en: 'Read' },
};

function renderPreviewText(
  agent: AgentSummary,
  groupKey: RosterGroupKey,
  draftText: string | undefined,
  agentMap: Map<string, AgentSummary>,
  lang: 'zh' | 'en',
): { prefix?: string; prefixDanger?: boolean; text: string } {
  if (draftText) {
    return {
      prefix: lang === 'zh' ? '[草稿] ' : '[Draft] ',
      prefixDanger: true,
      text: draftText,
    };
  }

  let body = '';
  if (groupKey === 'pending') {
    if (agent.pendingAction?.kind === 'approval') {
      body = agent.lastMessagePreview || bi('需要你的审批授权', 'Approval requested', lang);
    } else {
      body = agent.lastMessagePreview || bi('等待你的回复', 'Waiting for your reply', lang);
    }
  } else if (groupKey === 'running') {
    const progress = agent.activeProgress as { summary?: string; title?: string } | null | undefined;
    body =
      progress?.summary ||
      progress?.title ||
      (agent.lastMessagePreview ? `${agent.lastMessagePreview}…` : bi('正在处理…', 'Working…', lang));
  } else if (agent.lastEntry) {
    if (agent.lastEntry.kind === 'text') {
      body = agent.lastEntry.text;
    } else {
      const firstKind = agent.lastEntry.kinds[0]?.kind ?? 'file';
      const label =
        firstKind === 'image'
          ? bi('[图片]', '[Image]', lang)
          : firstKind === 'video'
            ? bi('[视频]', '[Video]', lang)
            : firstKind === 'audio'
              ? bi('[语音]', '[Audio]', lang)
              : bi('[附件]', '[File]', lang);
      body = agent.lastEntry.count > 1 ? `${label} ×${agent.lastEntry.count}` : label;
    }
  } else {
    body = agent.lastMessagePreview || agent.title || bi('开始新对话', 'Start a conversation', lang);
  }

  if (agent.isGroup && agent.lastMessageAuthorId) {
    const author = agentMap.get(agent.lastMessageAuthorId);
    if (author) {
      return { prefix: `${author.name}: `, text: body };
    }
  }
  return { text: body };
}

export const Sidebar: React.FC<{ isCompact?: boolean }> = ({ isCompact = false }) => {
  const lang = useSessionStore((s) => s.lang);
  const profile = useSessionStore((s) => s.profile);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const unreadNotifCount = useSessionStore((s) => s.unreadNotificationCount);
  const needsModel = useSessionStore((s) => s.needsModel);
  const notifMuted = hostSettings.notifications?.isEnabled === false;
  const setNotificationsEnabled = useSessionStore((s) => s.setNotificationsEnabled);

  const agents = useRosterStore((s) => s.agents);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const collapsedSections = useRosterStore((s) => s.collapsedSections);
  const draftPreviews = useRosterStore((s) => s.draftPreviews);
  const offline = useRosterStore((s) => s.offline);
  const snapshotStale = useRosterStore((s) => s.snapshotStale);
  const sidebarFilter = useRosterStore((s) => s.sidebarFilter);
  const setSidebarFilter = useRosterStore((s) => s.setSidebarFilter);
  const selectAgent = useRosterStore((s) => s.selectAgent);
  const toggleSection = useRosterStore((s) => s.toggleSection);
  const togglePin = useRosterStore((s) => s.togglePin);
  const loadAgents = useRosterStore((s) => s.loadAgents);
  const deleteAgents = useRosterStore((s) => s.deleteAgents);

  const openSettings = useUiStore((s) => s.openSettings);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const cuaStatus = useUiStore((s) => s.cuaStatus);
  const setNewBotOpen = useUiStore((s) => s.setNewBotOpen);
  const setNewGroupOpen = useUiStore((s) => s.setNewGroupOpen);
  const setSearchOpen = useUiStore((s) => s.setSearchOpen);
  const setNotificationsOpen = useUiStore((s) => s.setNotificationsOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const toggleNotifMute = () => {
    const nextEnabled = notifMuted; // muted -> enable, active -> mute
    void setNotificationsEnabled(nextEnabled)
      .then(() =>
        pushToast(
          nextEnabled
            ? bi('通知已开启', 'Notifications on', lang)
            : bi('通知已静音', 'Notifications muted', lang),
          'info',
        ),
      )
      .catch((err) => pushToast(err instanceof Error ? err.message : 'Update failed', 'danger'));
  };

  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuAgent, setMenuAgent] = useState<{ agent: AgentSummary; x: number; y: number } | null>(
    null,
  );
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState<AgentSummary | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pinnedIds = hostSettings.pinnedAgentIds ?? [];
  const userTimeZone = hostSettings.userTimeZoneOverride ? hostSettings.userTimeZone : undefined;

  const agentMap = useMemo(() => {
    const m = new Map<string, AgentSummary>();
    for (const a of agents) m.set(a.id, a);
    return m;
  }, [agents]);

  const grouped = useMemo(
    () => groupAgentsForSidebar(agents, pinnedIds, sidebarFilter),
    [agents, pinnedIds, sidebarFilter],
  );

  const totalVisible =
    grouped.pending.length + grouped.running.length + grouped.unread.length + grouped.read.length;

  const userName = profile.displayName || activeAccount?.user?.displayName || 'RokBot';
  const userInitial = (userName.trim()[0] || 'R').toUpperCase();

  return (
    <aside
      data-testid="sidebar"
      className="h-full flex flex-col bg-[var(--rok-bg-sidebar)] border-r border-[var(--rok-border-subtle)] select-none relative"
    >
      {/* Compact brand + Search + `+` New dropdown + Notification bell */}
      <div className="px-3.5 pt-3 pb-2 flex items-center justify-between gap-2 relative">
        <div className="flex items-center gap-2 min-w-0">
          <RokBotLivingLogo state={offline ? 'error' : 'idle'} size={28} />
          <span className="text-[14px] font-bold tracking-tight truncate text-[var(--rok-text-primary)]">
            RokBot
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="sidebar-notifications-btn"
            data-notif-state={notifMuted ? 'muted' : unreadNotifCount > 0 ? 'unread' : 'active'}
            onClick={(e) => {
              if (e.shiftKey) {
                e.preventDefault();
                toggleNotifMute();
                return;
              }
              setNotificationsOpen(true);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              toggleNotifMute();
            }}
            aria-label={
              notifMuted
                ? bi('通知记录（已静音）', 'Notifications (muted)', lang)
                : bi('通知记录', 'Notifications', lang)
            }
            title={bi(
              notifMuted ? '已静音 · Shift/右键 取消静音' : 'Shift/右键 静音通知',
              notifMuted ? 'Muted · Shift/right-click to unmute' : 'Shift/right-click to mute',
              lang,
            )}
            className="rok-circle-btn !w-8 !h-8 relative"
          >
            {notifMuted ? (
              <BellOff className="w-3.5 h-3.5 text-[var(--rok-text-muted)]" />
            ) : (
              <Bell
                className={`w-3.5 h-3.5 ${
                  unreadNotifCount > 0
                    ? 'text-[var(--rok-blue-accent)]'
                    : 'text-[var(--rok-text-primary)]'
                }`}
              />
            )}
            {unreadNotifCount > 0 && (
              <span
                className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center ${
                  notifMuted ? 'bg-[var(--rok-text-muted)]' : 'bg-[var(--rok-blue-accent)]'
                }`}
              >
                {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
              </span>
            )}
          </button>

          <button
            type="button"
            data-testid="sidebar-search-toggle-btn"
            onClick={() => {
              if (isCompact) {
                setSearchOpen(true);
              } else {
                setFilterOpen((o) => !o);
              }
            }}
            aria-label={bi('搜索', 'Search', lang)}
            className={`rok-circle-btn !w-8 !h-8 ${
              filterOpen || sidebarFilter ? 'ring-1 ring-[var(--rok-blue-accent)]' : ''
            }`}
          >
            <Search className="w-3.5 h-3.5 text-[var(--rok-text-primary)]" />
          </button>

          <div className="relative">
            <button
              type="button"
              data-testid="sidebar-new-btn"
              onClick={() => setNewMenuOpen((o) => !o)}
              aria-label={bi('新建', 'New', lang)}
              aria-expanded={newMenuOpen}
              className="rok-circle-btn !w-8 !h-8"
            >
              <Plus className="w-4 h-4 text-[var(--rok-text-primary)]" />
            </button>

            {!isCompact && newMenuOpen && (
              <div
                data-testid="sidebar-new-dropdown"
                className="absolute right-0 top-10 w-44 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[14px] shadow-xl py-1.5 z-40 text-[13.5px]"
                onMouseLeave={() => setNewMenuOpen(false)}
              >
                <button
                  type="button"
                  data-testid="sidebar-new-bot-btn"
                  onClick={() => {
                    setNewMenuOpen(false);
                    setNewBotOpen(true);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  <span className="font-medium">{bi('新建 Bot', 'New Bot', lang)}</span>
                </button>
                <button
                  type="button"
                  data-testid="sidebar-new-group-btn"
                  onClick={() => {
                    setNewMenuOpen(false);
                    setNewGroupOpen(true);
                  }}
                  className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left cursor-pointer"
                >
                  <Users className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  <span className="font-medium">{bi('新建群聊', 'New Group', lang)}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inline filter bar (collapsible or visible when active) */}
      {(filterOpen || sidebarFilter) && (
        <div className="px-3 pb-2">
          <div className="flex items-center gap-2 h-8 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
            <Search className="w-3.5 h-3.5 text-[var(--rok-text-muted)] shrink-0" />
            <input
              type="search"
              data-testid="sidebar-search-input"
              value={sidebarFilter}
              onChange={(e) => setSidebarFilter(e.target.value)}
              placeholder={bi('筛选对话…', 'Filter chats…', lang)}
              className="flex-1 min-w-0 bg-transparent text-[13px] outline-none placeholder:text-[var(--rok-text-muted)]"
            />
            <button
              type="button"
              data-testid="sidebar-global-search-btn"
              onClick={() => setSearchOpen(true)}
              className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] cursor-pointer"
            >
              {bi('全文', 'All', lang)}
            </button>
          </div>
        </div>
      )}

      {/* Offline / needsModel banners */}
      {(offline || snapshotStale) && (
        <div
          data-testid="sidebar-offline-banner"
          className="mx-3 mb-2 px-3 py-1.5 rounded-[12px] bg-[var(--rok-warning)]/12 border border-[var(--rok-warning)]/30 text-[12px] flex items-center justify-between"
        >
          <span className="text-[var(--rok-warning)] font-medium">
            {bi('未连接到 Host', 'Not connected to Host', lang)}
          </span>
          <button
            type="button"
            onClick={() => void loadAgents()}
            className="text-[12px] font-semibold underline text-[var(--rok-text-primary)] cursor-pointer"
          >
            {bi('重试', 'Retry', lang)}
          </button>
        </div>
      )}

      {needsModel && (
        <div
          data-testid="sidebar-needs-model-banner"
          className="mx-3 mb-2 px-3 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between gap-2"
        >
          <span className="text-[12px] font-medium text-[var(--rok-text-primary)]">
            {bi('尚未配置模型', 'Model not configured', lang)}
          </span>
          <button
            type="button"
            onClick={() => openSettings('models')}
            className="px-2.5 py-1 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[11px] font-semibold cursor-pointer"
          >
            {bi('去配置', 'Configure', lang)}
          </button>
        </div>
      )}

      {/* 4 collapsible groups */}
      <div className="flex-1 overflow-y-auto px-2 pb-20 sm:pb-2">
        {totalVisible === 0 ? (
          <div
            data-testid="sidebar-empty"
            className="flex flex-col items-center justify-center text-center py-14 px-5"
          >
            <RokBotLivingLogo state="idle" size={52} className="mb-3 opacity-85" />
            <p className="text-[14.5px] font-medium text-[var(--rok-text-secondary)] mb-3">
              {sidebarFilter
                ? bi('没有匹配的会话', 'No matching chats', lang)
                : bi('还没有 Bot', 'No Bots yet', lang)}
            </p>
            {!sidebarFilter && (
              <button
                type="button"
                onClick={() => setNewBotOpen(true)}
                className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13px] font-semibold cursor-pointer"
              >
                {bi('新建 Bot', 'New Bot', lang)}
              </button>
            )}
          </div>
        ) : (
          (['pending', 'running', 'unread', 'read'] as RosterGroupKey[]).map((groupKey) => {
            const items = grouped[groupKey];
            if (items.length === 0) return null;
            const collapsed = collapsedSections[groupKey];
            const label = bi(GROUP_TITLES[groupKey].zh, GROUP_TITLES[groupKey].en, lang);

            return (
              <section key={groupKey} data-testid={`sidebar-group-${groupKey}`} className="mb-1">
                <button
                  type="button"
                  data-testid={`sidebar-group-toggle-${groupKey}`}
                  aria-expanded={!collapsed}
                  onClick={() => toggleSection(groupKey)}
                  className="w-full flex items-center gap-1.5 px-2.5 pt-2.5 pb-1 text-left text-[12px] font-semibold text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
                >
                  <span>
                    {label}
                    {collapsed ? ` · ${items.length}` : ''}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      collapsed ? '-rotate-90' : ''
                    }`}
                  />
                </button>

                {!collapsed && (
                  <div className="space-y-0.5">
                    {items.map((agent) => {
                      const isSelected = agent.id === selectedAgentId;
                      const isPinned = pinnedIds.includes(agent.id);
                      const members = agent.isGroup
                        ? (agent.memberIds ?? [])
                            .map((id) => agentMap.get(id))
                            .filter((x): x is AgentSummary => Boolean(x))
                        : [];
                      const preview = renderPreviewText(
                        agent,
                        groupKey,
                        draftPreviews[agent.id],
                        agentMap,
                        lang,
                      );
                      const timeStr = formatListTime(
                        agent.lastMessageAt ?? agent.lastActivityAt ?? agent.updatedAtMs,
                        lang,
                        userTimeZone,
                      );

                      return (
                        <div
                          key={agent.id}
                          data-testid={`sidebar-agent-${agent.id}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectAgent(agent.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectAgent(agent.id);
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setMenuAgent({ agent, x: e.clientX, y: e.clientY });
                          }}
                          onTouchStart={(e) => {
                            const touch = e.touches[0];
                            if (!touch) return;
                            const { clientX, clientY } = touch;
                            longPressTimer.current = setTimeout(() => {
                              setMenuAgent({ agent, x: clientX, y: clientY });
                            }, 450);
                          }}
                          onTouchEnd={() => {
                            if (longPressTimer.current) clearTimeout(longPressTimer.current);
                          }}
                          onTouchMove={() => {
                            if (longPressTimer.current) clearTimeout(longPressTimer.current);
                          }}
                          className={`min-h-[60px] px-2.5 py-2 rounded-[14px] flex items-center gap-2.5 cursor-pointer transition ${
                            isSelected
                              ? 'bg-[var(--rok-bg-surface-2)] shadow-[inset_0_0_0_1px_var(--rok-border-subtle)]'
                              : 'hover:bg-[var(--rok-bg-surface-2)]/60'
                          }`}
                        >
                          <RokBotLivingAvatar
                            id={agent.id}
                            name={agent.name}
                            avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
                avatarShape={(agent as { avatarShape?: string }).avatarShape}
                avatarColor={(agent as { avatarColor?: string }).avatarColor}
                            avatarUrl={agent.avatarUrl}
                            avatarDataUrl={agent.avatarDataUrl}
                            isGroup={agent.isGroup}
                            memberAgents={members}
                            showRunningDot={groupKey === 'running'}
                            showPendingDot={groupKey === 'pending'}
                            thinking={groupKey === 'running'}
                            dimmed={offline}
                            size={42}
                          />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="text-[14px] font-semibold truncate text-[var(--rok-text-primary)]">
                                  {agent.name}
                                </span>
                                {isPinned && (
                                  <Pin className="w-3 h-3 text-[var(--rok-text-muted)] shrink-0" />
                                )}
                              </div>
                              <span className="text-[11px] text-[var(--rok-text-muted)] shrink-0">
                                {timeStr}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <p className="text-[12.5px] text-[var(--rok-text-secondary)] truncate">
                                {preview.prefix && (
                                  <span
                                    className={
                                      preview.prefixDanger
                                        ? 'text-[var(--rok-danger)] font-medium'
                                        : groupKey === 'pending'
                                          ? 'text-[var(--rok-warning)] font-medium'
                                          : ''
                                    }
                                  >
                                    {preview.prefix}
                                  </span>
                                )}
                                {preview.text}
                              </p>
                              {groupKey === 'pending' && (
                                <span className="w-2 h-2 rounded-full bg-[var(--rok-warning)] shrink-0" />
                              )}
                              {groupKey === 'unread' && (
                                <span
                                  data-testid={`sidebar-unread-dot-${agent.id}`}
                                  className="w-2 h-2 rounded-full bg-[var(--rok-blue-accent)] shrink-0"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>

      {/* Pinned bottom bar matching rokbot-web-desktop.png */}
      <div className="px-3 py-2.5 border-t border-[var(--rok-border-subtle)] bg-[var(--rok-bg-sidebar)] flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="sidebar-settings-btn"
          onClick={() => openSettings('account')}
          aria-label={bi('个人资料与账号', 'Account', lang)}
          className="w-8 h-8 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-center text-[12px] font-bold text-[var(--rok-text-primary)] shrink-0 hover:bg-[var(--rok-bg-surface-2)] transition cursor-pointer overflow-hidden"
        >
          {profile.avatarDataUrl ? (
            <img src={profile.avatarDataUrl} alt={userName} className="w-full h-full object-cover" />
          ) : (
            userInitial
          )}
        </button>

        <button
          type="button"
          data-testid="sidebar-connectors-btn"
          onClick={() => openConnectors('catalog')}
          className="flex-1 h-9 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-xs text-[13px] font-semibold text-[var(--rok-text-primary)] flex items-center justify-center gap-1.5 hover:bg-[var(--rok-bg-surface-2)] transition cursor-pointer"
        >
          <LayoutGrid className="w-3.5 h-3.5 text-[var(--rok-text-secondary)]" />
          <span className="truncate">{bi('连接应用', 'Connectors', lang)}</span>
          {cuaStatus?.enabled && !cuaStatus.emergencyStopped && (
            <span
              title="CUA Ready"
              className="w-1.5 h-1.5 rounded-full bg-[var(--rok-success)] shrink-0"
            />
          )}
        </button>

        <button
          type="button"
          data-testid="sidebar-settings-gear"
          onClick={() => openSettings('account')}
          aria-label={bi('设置', 'Settings', lang)}
          className="rok-circle-btn !w-8 !h-8 shrink-0"
        >
          <Settings className="w-3.5 h-3.5 text-[var(--rok-text-primary)]" />
        </button>
      </div>

      {/* Mobile New sheet */}
      {isCompact && newMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end"
          onClick={() => setNewMenuOpen(false)}
        >
          <div
            className="w-full bg-[var(--rok-bg-card)] rounded-t-[28px] p-4 pb-8 space-y-2 border-t border-[var(--rok-border)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-[var(--rok-border)] mx-auto mb-3" />
            <h3 className="text-[17px] font-bold px-2 mb-2">{bi('新建', 'New', lang)}</h3>
            <button
              type="button"
              data-testid="sidebar-new-bot-btn"
              onClick={() => {
                setNewMenuOpen(false);
                setNewBotOpen(true);
              }}
              className="w-full flex items-center gap-3 p-3 rounded-[16px] hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              <div className="w-11 h-11 rounded-full border border-[var(--rok-border)] flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <div className="font-semibold text-[15px]">{bi('新建 Bot', 'New Bot', lang)}</div>
                <div className="text-[13px] text-[var(--rok-text-secondary)]">
                  {bi('创建一个新的专属 AI 助手', 'Create a new personal AI assistant', lang)}
                </div>
              </div>
            </button>
            <button
              type="button"
              data-testid="sidebar-new-group-btn"
              onClick={() => {
                setNewMenuOpen(false);
                setNewGroupOpen(true);
              }}
              className="w-full flex items-center gap-3 p-3 rounded-[16px] hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              <div className="w-11 h-11 rounded-full border border-[var(--rok-border)] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="font-semibold text-[15px]">{bi('新建群聊', 'New Group', lang)}</div>
                <div className="text-[13px] text-[var(--rok-text-secondary)]">
                  {bi('拉多个 Bot 在同一群聊中协作', 'Bring several Bots into one group chat', lang)}
                </div>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Row context menu */}
      {menuAgent && (
        <div
          className="fixed inset-0 z-50"
          onClick={() => setMenuAgent(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenuAgent(null);
          }}
        >
          <div
            style={{
              left: Math.min(menuAgent.x, (typeof window !== 'undefined' ? window.innerWidth : 400) - 210),
              top: Math.min(menuAgent.y, (typeof window !== 'undefined' ? window.innerHeight : 600) - 240),
            }}
            className="fixed w-48 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[14px] shadow-xl py-1.5 text-[14px]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                void togglePin(menuAgent.agent.id);
                setMenuAgent(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              <Pin className="w-4 h-4" />
              <span>
                {pinnedIds.includes(menuAgent.agent.id)
                  ? bi('取消置顶', 'Unpin', lang)
                  : bi('置顶', 'Pin', lang)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const isUnread =
                  menuAgent.agent.hasUnread || (menuAgent.agent.unreadCount ?? 0) > 0;
                void (isUnread
                  ? api.markAgentRead(menuAgent.agent.id)
                  : api.setAgentUnread(menuAgent.agent.id, true)
                ).then(() => loadAgents());
                setMenuAgent(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              <MailCheck className="w-4 h-4" />
              <span>
                {menuAgent.agent.hasUnread || (menuAgent.agent.unreadCount ?? 0) > 0
                  ? bi('标为已读', 'Mark read', lang)
                  : bi('标为未读', 'Mark unread', lang)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !menuAgent.agent.notifyOnUpdatesEnabled;
                void api
                  .setAgentNotifyOnUpdates(menuAgent.agent.id, next)
                  .then(() => loadAgents());
                setMenuAgent(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              {menuAgent.agent.notifyOnUpdatesEnabled ? (
                <BellOff className="w-4 h-4" />
              ) : (
                <Bell className="w-4 h-4" />
              )}
              <span>
                {menuAgent.agent.notifyOnUpdatesEnabled
                  ? bi('静音通知', 'Mute notifications', lang)
                  : bi('开启通知', 'Enable notifications', lang)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                void api
                  .setAgentHiddenFromSidebar(menuAgent.agent.id, true)
                  .then(() => loadAgents());
                setMenuAgent(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left"
            >
              <EyeOff className="w-4 h-4" />
              <span>{bi('从列表隐藏', 'Hide', lang)}</span>
            </button>
            <div className="my-1 border-t border-[var(--rok-border)]" />
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteAgent(menuAgent.agent);
                setMenuAgent(null);
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-[var(--rok-danger)] hover:bg-[var(--rok-danger)]/10 text-left"
            >
              <Trash2 className="w-4 h-4" />
              <span>{bi('删除', 'Delete', lang)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {confirmDeleteAgent && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteAgent(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[20px] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[17px] font-semibold">
              {bi(`删除 ${confirmDeleteAgent.name}？`, `Delete ${confirmDeleteAgent.name}?`, lang)}
            </h3>
            <p className="text-[14px] text-[var(--rok-text-secondary)]">
              {bi(
                '此操作将永久移除该 Bot 及其会话记录。',
                'This permanently removes this Bot and its conversation history.',
                lang,
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteAgent(null)}
                className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[14px] font-medium"
              >
                {bi('取消', 'Cancel', lang)}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteAgent;
                  setConfirmDeleteAgent(null);
                  void deleteAgents([target.id]).catch((err) => {
                    pushToast(err instanceof Error ? err.message : 'Delete failed', 'danger');
                  });
                }}
                className="h-9 px-4 rounded-full bg-[var(--rok-danger)] text-white text-[14px] font-semibold"
              >
                {bi('删除', 'Delete', lang)}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
