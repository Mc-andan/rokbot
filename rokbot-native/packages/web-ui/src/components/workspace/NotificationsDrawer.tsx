import React, { useEffect } from 'react';
import { Bell } from 'lucide-react';
import { bi, formatListTime } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { Modal } from '@/components/common/Modal';

export const NotificationsDrawer: React.FC = () => {
  const open = useUiStore((s) => s.notificationsOpen);
  const setOpen = useUiStore((s) => s.setNotificationsOpen);
  const lang = useSessionStore((s) => s.lang);
  const notifications = useSessionStore((s) => s.notifications);
  const clearUnread = useSessionStore((s) => s.clearUnreadNotifications);
  const selectAgent = useRosterStore((s) => s.selectAgent);

  useEffect(() => {
    if (open) clearUnread();
  }, [open, clearUnread]);

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={bi('通知记录', 'Notifications', lang)}
      testId="notifications-modal"
    >
      <div className="divide-y divide-[var(--rok-border)] max-h-[65vh] overflow-y-auto">
        {notifications.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-[var(--rok-text-muted)]">
            <Bell className="w-8 h-8 mb-2 opacity-50" />
            <span className="text-[14px]">{bi('暂无通知', 'No notifications yet', lang)}</span>
          </div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (n.agentId) selectAgent(n.agentId);
                setOpen(false);
              }}
              className="w-full px-4 py-3 text-left hover:bg-[var(--rok-bg-surface-2)]/60 transition cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14.5px] font-semibold">{n.title}</span>
                <span className="text-[12px] text-[var(--rok-text-muted)]">
                  {formatListTime(Date.parse(n.createdAt), lang)}
                </span>
              </div>
              <p className="text-[13.5px] text-[var(--rok-text-secondary)] mt-0.5 line-clamp-2">
                {n.body}
              </p>
            </button>
          ))
        )}
      </div>
    </Modal>
  );
};
