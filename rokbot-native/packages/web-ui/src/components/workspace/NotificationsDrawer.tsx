import React, { useEffect } from 'react';
import { Bell, BellOff, CheckCheck, Send, Trash2 } from 'lucide-react';
import { bi, formatListTime } from '@/lib/i18n';
import { api } from '@/transport';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { Modal } from '@/components/common/Modal';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

/** Resolve the chat a notification points at (explicit agentId, else a `…/agent/<id>` deep link). */
export function notificationAgentId(n: { agentId?: string; deepLink?: string }): string | null {
  if (n.agentId) return n.agentId;
  const m = n.deepLink ? /agent\/([^/?#]+)/.exec(n.deepLink) : null;
  return m ? decodeURIComponent(m[1]!) : null;
}

export const NotificationsDrawer: React.FC = () => {
  const open = useUiStore((s) => s.notificationsOpen);
  const setOpen = useUiStore((s) => s.setNotificationsOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const notifications = useSessionStore((s) => s.notifications);
  const unreadIds = useSessionStore((s) => s.unreadNotificationIds);
  const unreadCount = useSessionStore((s) => s.unreadNotificationCount);
  const enabled = useSessionStore((s) => s.hostSettings.notifications?.isEnabled ?? false);
  const clearUnread = useSessionStore((s) => s.clearUnreadNotifications);
  const markRead = useSessionStore((s) => s.markNotificationRead);
  const clearAll = useSessionStore((s) => s.clearNotifications);
  const setEnabled = useSessionStore((s) => s.setNotificationsEnabled);
  const selectAgent = useRosterStore((s) => s.selectAgent);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);

  useEffect(() => {
    if (!open) return;
    if (unreadCount > 0 || unreadIds.length > 0) {
      clearUnread();
      void api.markNotificationsReadAll().catch(() => undefined);
    }
  }, [open, unreadCount, unreadIds.length, clearUnread]);

  const unread = new Set(unreadIds);
  const fail = (err: unknown, fallback: string) =>
    pushToast(err instanceof Error ? err.message : fallback, 'danger');

  const btnCls =
    'h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors hover:bg-[var(--rok-border)] disabled:opacity-40 disabled:cursor-default';

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={bi('通知记录', 'Notifications', lang)}
      testId="notifications-modal"
    >
      {/* Master toggle */}
      <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-[var(--rok-border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          {enabled ? (
            <Bell className="w-4 h-4 text-[var(--rok-text-primary)]" />
          ) : (
            <BellOff className="w-4 h-4 text-[var(--rok-text-muted)]" />
          )}
          <div className="min-w-0">
            <div className="text-[14px] font-semibold">
              {bi('接收通知', 'Notifications', lang)}
            </div>
            <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
              {enabled
                ? bi('新消息将提醒你', 'You will be alerted to new replies', lang)
                : bi('已静音，不会提示', 'Muted — no alerts', lang)}
            </div>
          </div>
        </div>
        <RokBotSwitch
          checked={enabled}
          testId="notifications-master-switch"
          ariaLabel={bi('接收通知', 'Notifications', lang)}
          onChange={(v) => void setEnabled(v).catch((e) => fail(e, 'Update failed'))}
        />
      </div>

      {/* Actions */}
      <div className="px-4 py-2.5 flex flex-wrap items-center gap-2 border-b border-[var(--rok-border)]">
        <button
          type="button"
          data-testid="notifications-mark-all-read"
          disabled={unreadCount === 0 && unreadIds.length === 0}
          onClick={() => {
            clearUnread();
            void api.markNotificationsReadAll().catch(() => undefined);
          }}
          className={btnCls}
        >
          <CheckCheck className="w-3.5 h-3.5" />
          {bi('全部已读', 'Mark all read', lang)}
        </button>
        <button
          type="button"
          data-testid="notifications-clear"
          disabled={notifications.length === 0}
          onClick={() => void clearAll().catch((e) => fail(e, 'Clear failed'))}
          className={btnCls}
        >
          <Trash2 className="w-3.5 h-3.5" />
          {bi('清空', 'Clear', lang)}
        </button>
        <button
          type="button"
          data-testid="notifications-send-test"
          onClick={() =>
            void api
              .sendTestNotification(selectedAgentId ?? undefined)
              .then(() => pushToast(bi('测试通知已发送', 'Test notification sent', lang), 'success'))
              .catch((e) => fail(e, 'Test failed'))
          }
          className={`${btnCls} ml-auto`}
        >
          <Send className="w-3.5 h-3.5" />
          {bi('发送测试通知', 'Send test', lang)}
        </button>
      </div>

      <div className="divide-y divide-[var(--rok-border)] max-h-[55vh] overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-[var(--rok-text-muted)]">
            <Bell className="w-8 h-8 mb-2 opacity-50" />
            <span className="text-[14px]">{bi('暂无通知', 'No notifications yet', lang)}</span>
          </div>
        ) : (
          notifications.map((n) => {
            const target = notificationAgentId(n);
            const isUnread = unread.has(n.id);
            return (
              <button
                key={n.id}
                type="button"
                data-testid={`notification-item-${n.id}`}
                onClick={() => {
                  markRead(n.id);
                  if (target) selectAgent(target);
                  setOpen(false);
                }}
                className="w-full px-4 py-3 text-left hover:bg-[var(--rok-bg-surface-2)]/60 transition cursor-pointer flex gap-2.5"
              >
                <span
                  className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${
                    isUnread ? 'bg-[var(--rok-blue-accent)]' : 'bg-transparent'
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-[14.5px] ${isUnread ? 'font-semibold' : 'font-medium'}`}>
                      {n.title}
                    </span>
                    <span className="text-[12px] text-[var(--rok-text-muted)] shrink-0">
                      {formatListTime(Date.parse(n.createdAt), lang)}
                    </span>
                  </span>
                  <span className="block text-[13.5px] text-[var(--rok-text-secondary)] mt-0.5 line-clamp-2">
                    {n.body}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </Modal>
  );
};
