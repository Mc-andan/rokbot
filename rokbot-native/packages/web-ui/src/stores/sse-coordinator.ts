import { playNotificationSound } from '@/lib/sounds';
import { api } from '@/transport';
import { getDesktopBridge, type Unsub } from '@/transport/desktop-bridge';
import { useChatStore } from './chat-store';
import { useOutboxStore } from './outbox-store';
import { classifyAgentGroup, isAgentActivelyViewed, useRosterStore } from './roster-store';
import { sanitizeDiskPressure, useSessionStore } from './session-store';
import { useUiStore } from './ui-store';

let activeUnsub: Unsub | null = null;
let resumeUnsub: Unsub | null = null;
let focusCleanup: (() => void) | null = null;
let storeUnsubRoster: (() => void) | null = null;
let storeUnsubSession: (() => void) | null = null;
let lastMarkReadSentAt = 0;

function markViewedAgentReadDebounced(agentId: string): void {
  const now = Date.now();
  if (now - lastMarkReadSentAt < 600) return;
  lastMarkReadSentAt = now;
  void api.markAgentRead?.(agentId)?.catch?.(() => undefined);
}

function resolveNotificationAgentId(n: { agentId?: string; deepLink?: string }): string | null {
  if (n.agentId) return n.agentId;
  const m = n.deepLink ? /agent\/([^/?#]+)/.exec(n.deepLink) : null;
  return m ? decodeURIComponent(m[1]!) : null;
}

export function computeUnreadBadgeCount(): number {
  const agents = useRosterStore.getState().agents;
  const agentAttention = agents.filter((a) => {
    if (a.isHiddenFromSidebar) return false;
    const g = classifyAgentGroup(a);
    return g === 'pending' || g === 'unread';
  }).length;
  const notifUnread = useSessionStore.getState().unreadNotificationCount;
  const activityUnread = useSessionStore.getState().activityInboxUnreadCount;
  return Math.max(0, agentAttention, notifUnread, activityUnread);
}

export function syncUnreadBadge(explicitCount?: number): void {
  const count = Math.max(0, explicitCount ?? computeUnreadBadgeCount());
  if (typeof document !== 'undefined') {
    document.title = count > 0 ? `(${count > 99 ? '99+' : count}) RokBot` : 'RokBot';
  }
  const bridge = getDesktopBridge();
  if (bridge?.notify?.setBadge) {
    void Promise.resolve(bridge.notify.setBadge(count)).catch(() => undefined);
  }
}

export function isRealtimeSyncActive(): boolean {
  return activeUnsub !== null;
}

export function startRealtimeSync(): Unsub {
  stopRealtimeSync();

  let wasClosed = false;

  const unsub = api.transport.subscribeEvents({
    onConnection: (status) => {
      if (status.stream !== 'events') return;
      useSessionStore.getState().setConnectionState(status.state);
      if (status.state === 'open') {
        // A live authenticated stream proves the session is real: a later 401 is a true expiry.
        useSessionStore.getState().markSessionActive();
      }
      if (status.state === 'open' && wasClosed) {
        wasClosed = false;
        void useRosterStore.getState().loadAgents();
        void useSessionStore.getState().loadModelSummary();
        void useSessionStore.getState().loadActivityInbox().catch(() => undefined);
        const selected = useRosterStore.getState().selectedAgentId;
        if (selected) {
          void useChatStore.getState().refreshTail(selected);
        }
        void useOutboxStore.getState().retryAllOnReconnect();
      } else if (status.state === 'closed' || status.state === 'connecting') {
        wasClosed = true;
      }
    },

    onAuthError: () => {
      const session = useSessionStore.getState();
      // Only announce expiry when an authenticated session actually existed. A stale/absent
      // credential on first boot must quietly land on the login screen without a flash toast.
      if (session.hadSession && session.authenticated) {
        useUiStore.getState().pushToast('认证已过期，请重新登录 / Session expired', 'warning');
      }
      useSessionStore.setState({ hadSession: false });
      void session.logout(false);
    },

    onNotification: (notif) => {
      const session = useSessionStore.getState();
      const notificationsEnabled = session.hostSettings.notifications?.isEnabled !== false;
      const playSound =
        session.playNotificationSound && session.hostSettings.playNotificationSound !== false;
      const notifAgentId = resolveNotificationAgentId(notif);
      const selectedAgentId = useRosterStore.getState().selectedAgentId;
      const isDocHidden = typeof document !== 'undefined' && document.hidden;
      const isDocFocused =
        typeof document !== 'undefined' &&
        !document.hidden &&
        (typeof document.hasFocus !== 'function' || document.hasFocus());
      const isViewingTarget =
        Boolean(notifAgentId) && selectedAgentId === notifAgentId && isDocFocused;

      if (isViewingTarget || !notificationsEnabled) {
        if (isViewingTarget) {
          void fetch(api.transport.assetUrl(`/notifications/${encodeURIComponent(notif.id)}/read`), {
            method: 'POST',
            credentials: 'include',
          }).catch(() => undefined);
        }
        return;
      }

      session.pushNotification(notif);
      syncUnreadBadge();

      if (notif.type === 'update') {
        const extra = notif as unknown as {
          targetPlatform?: string;
          versionName?: string;
          versionCode?: number;
          downloadUrl?: string;
          releaseNotes?: string;
        };
        if (extra.versionName) {
          useUiStore.getState().setAppUpdateNotice({
            platform: extra.targetPlatform || 'all',
            versionName: extra.versionName,
            versionCode: extra.versionCode,
            downloadUrl: extra.downloadUrl,
            releaseNotes: extra.releaseNotes || notif.body,
            source: 'push',
          });
        }
        useUiStore.getState().bumpUpdatesRevision();
        const b = getDesktopBridge();
        if (b?.updater?.check) {
          void b.updater.check().catch(() => undefined);
        }
      }

      const bridge = getDesktopBridge();
      if (bridge?.notify?.show) {
        // Main-process NotificationDecider already handles incoming Host SSE notifications
        // natively in Electron; avoid duplicate OS banners + overlapping sounds here.
      } else {
        if (playSound) {
          void playNotificationSound(session.soundId);
        }
        if (
          isDocHidden &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          try {
            const webNotif = new Notification(notif.title || 'RokBot', {
              body: notif.body,
              tag: notif.id,
            });
            webNotif.onclick = () => {
              if (typeof window !== 'undefined') window.focus();
              if (notifAgentId) {
                useRosterStore.getState().selectAgent(notifAgentId);
              }
              webNotif.close();
            };
          } catch {
            // ignore Notification constructor errors in restricted browsers
          }
        }
      }
    },

    onEvent: (env) => {
      switch (env.channel) {
        case 'agents': {
          const incoming = env.payload.agents;
          useRosterStore.getState().replaceAgents(incoming);
          const selectedId = useRosterStore.getState().selectedAgentId;
          if (selectedId && isAgentActivelyViewed(selectedId)) {
            const rawMatch = incoming.find((a) => a.id === selectedId);
            if (
              rawMatch &&
              (rawMatch.hasUnread ||
                (rawMatch.unreadCount ?? 0) > 0 ||
                (rawMatch.lastMessageAt ?? 0) > (rawMatch.lastViewedAt ?? 0))
            ) {
              markViewedAgentReadDebounced(selectedId);
            }
          }
          syncUnreadBadge();
          break;
        }
        case 'agent-upserted': {
          const incomingAgent = env.payload.agent;
          if (
            isAgentActivelyViewed(incomingAgent.id) &&
            (incomingAgent.hasUnread ||
              (incomingAgent.unreadCount ?? 0) > 0 ||
              (incomingAgent.lastMessageAt ?? 0) > (incomingAgent.lastViewedAt ?? 0))
          ) {
            useRosterStore.getState().upsertAgent({
              ...incomingAgent,
              hasUnread: false,
              unreadCount: 0,
              lastViewedAt: Math.max(Date.now(), incomingAgent.lastViewedAt ?? 0, incomingAgent.lastMessageAt ?? 0),
            });
            markViewedAgentReadDebounced(incomingAgent.id);
          } else {
            useRosterStore.getState().upsertAgent(incomingAgent);
          }
          syncUnreadBadge();
          break;
        }
        case 'agent-deleted': {
          useRosterStore.getState().removeAgent(env.payload.id);
          syncUnreadBadge();
          break;
        }
        case 'transcript': {
          const p = env.payload;
          if (p.type === 'appended' || p.type === 'updated') {
            useChatStore.getState().queueStreamingEntry(p.agentId, p.type, p.entry);
            if (p.type === 'appended' && isAgentActivelyViewed(p.agentId)) {
              const roster = useRosterStore.getState();
              const cur = roster.agents.find((a) => a.id === p.agentId);
              if (cur) {
                const ts = Math.max(Date.now(), cur.lastViewedAt ?? 0, cur.lastMessageAt ?? 0, p.entry.timestampMs ?? 0);
                roster.upsertAgent({
                  ...cur,
                  hasUnread: false,
                  unreadCount: 0,
                  lastViewedAt: ts,
                });
              }
              markViewedAgentReadDebounced(p.agentId);
              syncUnreadBadge();
            }
          } else if (p.type === 'snapshot') {
            useChatStore.getState().applyTranscriptSnapshot(p.activeAgentId, p.entries);
          } else if (p.type === 'removed') {
            useChatStore.getState().applyTranscriptRemoved(p.agentId, p.entryIds);
          }
          break;
        }
        case 'reasoning': {
          useChatStore
            .getState()
            .queueReasoningDelta(env.payload.agentId, env.payload.entryId, env.payload.delta);
          break;
        }
        case 'host-settings': {
          if ('fields' in env.payload) {
            const fields = Array.isArray(env.payload.fields) ? env.payload.fields : [];
            if (fields.includes('updates')) {
              useUiStore.getState().bumpUpdatesRevision();
            }
            void api.getHostSettings().then((s) => {
              useSessionStore.getState().setHostSettingsLocal(s);
            });
          } else {
            useSessionStore.getState().setHostSettingsLocal(env.payload);
          }
          break;
        }
        case 'model-config': {
          void useSessionStore.getState().loadModelSummary();
          break;
        }
        case 'box-disk-pressure': {
          useSessionStore.getState().setBoxDiskPressure(sanitizeDiskPressure(env.payload));
          break;
        }
        case 'tray': {
          void api.getTrays().then((trays) => {
            useSessionStore.setState({ trays: Array.isArray(trays) ? trays : [] });
          });
          break;
        }
        case 'forever-box': {
          const agentId = env.payload?.agentId;
          if (typeof agentId === 'string' && agentId) {
            useUiStore.getState().bumpForeverBoxRevision(agentId);
          }
          break;
        }
        case 'skills-review': {
          useUiStore.getState().bumpSkillsReviewRevision();
          break;
        }
        case 'voice-transfer': {
          const toAgentId = env.payload?.toAgentId;
          const greeting = env.payload?.handoffGreeting;
          const ui = useUiStore.getState();
          if (typeof toAgentId === 'string' && toAgentId && ui.voiceCallAgentId) {
            ui.setVoiceCallAgentId(toAgentId);
            ui.setVoiceCallMeta({ voiceCallPhase: 'live' });
            ui.pushToast(
              typeof greeting === 'string' && greeting
                ? greeting
                : `已转接通话 / Call transferred`,
              'info',
            );
          }
          break;
        }
        case 'activity-inbox': {
          void useSessionStore
            .getState()
            .loadActivityInbox()
            .then(() => syncUnreadBadge())
            .catch(() => undefined);
          break;
        }
        case 'voice-call-nudge': {
          const p = (env.payload ?? {}) as {
            agentId?: unknown;
            callId?: unknown;
            reason?: unknown;
            label?: unknown;
          };
          const agentId = typeof p.agentId === 'string' && p.agentId ? p.agentId : null;
          if (!agentId) break;
          const callId = typeof p.callId === 'string' && p.callId ? p.callId : undefined;
          const reason = typeof p.reason === 'string' && p.reason ? p.reason : undefined;
          const label = typeof p.label === 'string' && p.label ? p.label : undefined;
          const ui = useUiStore.getState();
          const alreadyInCallWithBot = ui.voiceCallAgentId === agentId && ui.voiceCallPhase !== 'idle';
          const matchesActiveCallId = Boolean(callId && ui.voiceCallFeedback?.callId === callId);
          if (alreadyInCallWithBot || matchesActiveCallId) {
            break;
          }
          useSessionStore.getState().setVoiceCallNudge({
            agentId,
            ...(callId ? { callId } : {}),
            ...(reason ? { reason } : {}),
            ...(label ? { label } : {}),
          });
          break;
        }
        default: {
          const rawChannel = (env as { channel?: string }).channel;
          if (rawChannel === 'task-progress') {
            useUiStore.getState().bumpTaskProgressRevision();
          } else if (rawChannel === 'notifications-read') {
            useSessionStore.getState().clearUnreadNotifications();
            syncUnreadBadge();
          } else if (rawChannel === 'app-update') {
            const p = ((env as { payload?: unknown }).payload ?? {}) as {
              platform?: unknown;
              versionName?: unknown;
              versionCode?: unknown;
              downloadUrl?: unknown;
              releaseNotes?: unknown;
              deltaCount?: unknown;
            };
            const versionName = typeof p.versionName === 'string' ? p.versionName.trim() : '';
            const platform = typeof p.platform === 'string' ? p.platform.trim() : 'all';
            if (versionName) {
              useUiStore.getState().setAppUpdateNotice({
                platform,
                versionName,
                ...(typeof p.versionCode === 'number' ? { versionCode: p.versionCode } : {}),
                ...(typeof p.downloadUrl === 'string' ? { downloadUrl: p.downloadUrl } : {}),
                ...(typeof p.releaseNotes === 'string' ? { releaseNotes: p.releaseNotes } : {}),
                ...(typeof p.deltaCount === 'number' ? { deltaCount: p.deltaCount } : {}),
                source: 'push',
              });
              useUiStore
                .getState()
                .pushToast(
                  `发现新版本 v${versionName} / Update v${versionName} available`,
                  'info',
                );
            }
            useUiStore.getState().bumpUpdatesRevision();
            const b = getDesktopBridge();
            if (b?.updater?.check) {
              void b.updater.check().catch(() => undefined);
            }
          }
          break;
        }
      }
    },
  });

  storeUnsubRoster = useRosterStore.subscribe((state, prev) => {
    if (state.agents !== prev.agents) {
      syncUnreadBadge();
    }
  });
  storeUnsubSession = useSessionStore.subscribe((state, prev) => {
    if (
      state.unreadNotificationCount !== prev.unreadNotificationCount ||
      state.activityInboxUnreadCount !== prev.activityInboxUnreadCount
    ) {
      syncUnreadBadge();
    }
  });
  syncUnreadBadge();

  const bridge = getDesktopBridge();
  if (bridge?.power?.onResume) {
    resumeUnsub = bridge.power.onResume(() => {
      void useRosterStore.getState().loadAgents();
      const selected = useRosterStore.getState().selectedAgentId;
      if (selected) {
        void useChatStore.getState().refreshTail(selected);
      }
      void useOutboxStore.getState().retryAllOnReconnect();
    });
  }

  let wasHiddenOrBlurred = false;
  let lastResumeRefreshAt = 0;
  const triggerResumeTailRefresh = (selectedId: string) => {
    const now = Date.now();
    if (now - lastResumeRefreshAt < 1500) return;
    lastResumeRefreshAt = now;
    void useChatStore.getState().refreshTail(selectedId);
  };
  const clearViewedOnActivate = (ev?: Event) => {
    if (ev?.type === 'visibilitychange' && document.visibilityState !== 'visible') {
      wasHiddenOrBlurred = true;
      return;
    }
    const returningFromHidden = wasHiddenOrBlurred || ev?.type === 'focus';
    if (document.visibilityState === 'visible') {
      wasHiddenOrBlurred = false;
    }
    const selectedId = useRosterStore.getState().selectedAgentId;
    if (!selectedId || !isAgentActivelyViewed(selectedId)) return;
    if (returningFromHidden) {
      triggerResumeTailRefresh(selectedId);
    }
    const cur = useRosterStore.getState().agents.find((a) => a.id === selectedId);
    if (
      cur &&
      (cur.hasUnread ||
        (cur.unreadCount ?? 0) > 0 ||
        (cur.lastMessageAt ?? 0) > (cur.lastViewedAt ?? 0))
    ) {
      useRosterStore.getState().upsertAgent(cur);
      markViewedAgentReadDebounced(selectedId);
      syncUnreadBadge();
    }
  };
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    window.addEventListener('focus', clearViewedOnActivate);
    document.addEventListener('visibilitychange', clearViewedOnActivate);
    focusCleanup = () => {
      window.removeEventListener('focus', clearViewedOnActivate);
      document.removeEventListener('visibilitychange', clearViewedOnActivate);
    };
  }

  activeUnsub = unsub;
  return unsub;
}

export function stopRealtimeSync(): void {
  if (focusCleanup) {
    focusCleanup();
    focusCleanup = null;
  }
  if (resumeUnsub) {
    resumeUnsub();
    resumeUnsub = null;
  }
  if (storeUnsubRoster) {
    storeUnsubRoster();
    storeUnsubRoster = null;
  }
  if (storeUnsubSession) {
    storeUnsubSession();
    storeUnsubSession = null;
  }
  if (activeUnsub) {
    activeUnsub();
    activeUnsub = null;
  }
}
