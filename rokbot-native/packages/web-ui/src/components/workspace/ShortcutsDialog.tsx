import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';

interface ShortcutRow {
  keys: string[];
  labelZh: string;
  labelEn: string;
}

const SHORTCUT_GROUPS: Array<{ titleZh: string; titleEn: string; rows: ShortcutRow[] }> = [
  {
    titleZh: '全局导航 (Sand Shortcuts)',
    titleEn: 'Global Navigation',
    rows: [
      { keys: ['⌘/Ctrl', 'K'], labelZh: '命令面板与全局搜索', labelEn: 'Command Palette & Search' },
      { keys: ['⌘/Ctrl', 'B'], labelZh: '收起 / 展开 88px 侧边图标栏', labelEn: 'Toggle 88px Sidebar Rail' },
      { keys: ['⌘/Ctrl', '\\'], labelZh: '展开 / 收起右侧舞台面板', labelEn: 'Toggle Right Stage Pane' },
      { keys: ['⌘/Ctrl', 'N'], labelZh: '新建 Bot', labelEn: 'New Bot' },
      { keys: ['⌘/Ctrl', '/'], labelZh: '打开快捷键面板', labelEn: 'Open Keyboard Shortcuts' },
      { keys: ['Esc'], labelZh: '关闭当前浮层或查找栏', labelEn: 'Dismiss Popover or Find Bar' },
    ],
  },
  {
    titleZh: '会话与查找',
    titleEn: 'Chat & In-Page Find',
    rows: [
      { keys: ['⌘/Ctrl', 'F'], labelZh: '会话内高亮查找 (CSS Highlight)', labelEn: 'In-Chat Find Highlight' },
      { keys: ['↑', '↓'], labelZh: '在搜索与查找结果间导航', labelEn: 'Navigate Matches' },
      { keys: ['Enter'], labelZh: '发送消息 / 确认跳转', labelEn: 'Send Message / Jump' },
      { keys: ['Shift', 'Enter'], labelZh: '输入框换行', labelEn: 'New Line in Composer' },
    ],
  },
];

export const ShortcutsDialog: React.FC = () => {
  const open = useUiStore((s) => s.shortcutsOpen);
  const setOpen = useUiStore((s) => s.setShortcutsOpen);
  const lang = useSessionStore((s) => s.lang);

  if (!open) return null;

  return (
    <div
      data-testid="shortcuts-dialog-backdrop"
      className="rok-modal-backdrop fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={bi('键盘快捷键', 'Keyboard Shortcuts', lang)}
        className="rok-modal-pop w-full max-w-lg rounded-[20px] bg-[var(--rok-surface-elevated)] border border-[var(--rok-hairline-ring)] shadow-[var(--rok-shadow-floating)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--rok-border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-[15px]">
            <Keyboard className="w-4 h-4 text-[var(--rok-blue-accent)]" />
            <span>{bi('键盘快捷键', 'Keyboard Shortcuts', lang)}</span>
          </div>
          <button
            type="button"
            data-testid="shortcuts-dialog-close"
            onClick={() => setOpen(false)}
            className="w-8 h-8 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.titleEn} className="space-y-2">
              <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--rok-text-muted)]">
                {bi(group.titleZh, group.titleEn, lang)}
              </div>
              <div className="rounded-[14px] border border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)] bg-[var(--rok-bg-paper)]">
                {group.rows.map((row) => (
                  <div
                    key={row.labelEn}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px]"
                  >
                    <span className="text-[var(--rok-text-primary)]">
                      {bi(row.labelZh, row.labelEn, lang)}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {row.keys.map((k) => (
                        <kbd
                          key={k}
                          className="px-2 py-0.5 text-[11px] font-mono rounded-[6px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border)] text-[var(--rok-text-secondary)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
