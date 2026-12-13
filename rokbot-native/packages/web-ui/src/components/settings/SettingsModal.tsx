import React from 'react';
import {
  Bell,
  Cpu,
  Info,
  LayoutGrid,
  Monitor,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type SettingsAnchor } from '@/stores/ui-store';
import {
  AccountSettingsPanel,
  AppearanceSettingsPanel,
  ModelsSettingsPanel,
  UsageSettingsPanel,
} from './SettingsPanelsA';
import {
  AutoReviewSettingsPanel,
  ComputersSettingsPanel,
  ConnectorsSettingsPanel,
  DiagnosticsSettingsPanel,
  MigrateSettingsPanel,
  ProactiveSettingsPanel,
  SuggestionsSettingsPanel,
  UpdatesAboutSettingsPanel,
  WebhooksSettingsPanel,
} from './SettingsPanelsB';

interface NavGroupItem {
  id: SettingsAnchor;
  zh: string;
  en: string;
}

interface NavGroup {
  key: string;
  zh: string;
  en: string;
  icon: React.ReactNode;
  showCount?: boolean;
  items: NavGroupItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'general',
    zh: '通用与外观',
    en: 'General',
    icon: <SlidersHorizontal className="w-3.5 h-3.5" />,
    showCount: true,
    items: [
      { id: 'account', zh: '通用', en: 'General' },
      { id: 'suggestions', zh: '输入建议', en: 'Suggestions' },
    ],
  },
  {
    key: 'notifications',
    zh: '通知',
    en: 'Notifications',
    icon: <Bell className="w-3.5 h-3.5" />,
    showCount: true,
    items: [
      { id: 'appearance', zh: '通知', en: 'Notifications' },
      { id: 'proactive', zh: '主动互动', en: 'Proactive' },
    ],
  },
  {
    key: 'models',
    zh: '模型与用量',
    en: 'Models & Usage',
    icon: <Cpu className="w-3.5 h-3.5" />,
    showCount: true,
    items: [
      { id: 'models', zh: '模型配置', en: 'Models' },
      { id: 'usage', zh: '模型用量', en: 'Usage' },
    ],
  },
  {
    key: 'plugins',
    zh: '插件与集成',
    en: 'Plugins & Integrations',
    icon: <LayoutGrid className="w-3.5 h-3.5" />,
    showCount: true,
    items: [
      { id: 'connectors', zh: '插件扩展与连接', en: 'Plugins & Apps' },
      { id: 'webhooks', zh: 'Webhook', en: 'Webhooks' },
    ],
  },
  {
    key: 'computers',
    zh: '电脑与数据',
    en: 'Computers & Data',
    icon: <Monitor className="w-3.5 h-3.5" />,
    showCount: true,
    items: [
      { id: 'computers', zh: '电脑', en: 'Computers' },
      { id: 'migrate', zh: '数据与迁移', en: 'Data & Migration' },
    ],
  },
  {
    key: 'about',
    zh: '关于',
    en: 'About',
    icon: <Info className="w-3.5 h-3.5" />,
    items: [{ id: 'updates', zh: '关于与更新', en: 'About & Updates' }],
  },
];

function resolveTitle(active: SettingsAnchor, lang: 'zh' | 'en'): string {
  if (active === 'autoreview') return bi('自动审查', 'Auto Review', lang);
  if (active === 'diagnostics') return bi('运行诊断', 'Diagnostics', lang);
  if (active === 'about') return bi('更新', 'Updates', lang);
  for (const g of NAV_GROUPS) {
    const found = g.items.find((it) => it.id === active);
    if (found) return bi(found.zh, found.en, lang);
  }
  return bi('通用', 'General', lang);
}

export const SettingsModal: React.FC = () => {
  const open = useUiStore((s) => s.settingsOpen);
  const active = useUiStore((s) => s.settingsSection);
  const openSettings = useUiStore((s) => s.openSettings);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const lang = useSessionStore((s) => s.lang);

  if (!open) return null;

  const activeTitle = resolveTitle(active, lang);

  return (
    <div
      data-testid="settings-modal"
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeSettings();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full sm:w-[820px] max-w-[94vw] h-[90vh] sm:h-[640px] max-h-[88vh] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-t-[24px] sm:rounded-[20px] shadow-2xl flex flex-col sm:flex-row overflow-hidden"
      >
        {/* Left Rail — 220px grouped navigation matching orig-rokbot-desktop-settings.png */}
        <nav
          aria-label={bi('设置导航', 'Settings navigation', lang)}
          className="w-full sm:w-[220px] bg-[var(--rok-bg-sidebar)] border-b sm:border-b-0 sm:border-r border-[var(--rok-border-subtle)] p-3 flex sm:flex-col gap-2 sm:gap-2.5 overflow-x-auto sm:overflow-y-auto shrink-0"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.key} className="flex sm:flex-col gap-0.5 shrink-0">
              <div className="hidden sm:flex items-center justify-between px-2.5 py-1 text-[12px] font-medium text-[var(--rok-text-muted)] select-none">
                <span className="flex items-center gap-2 min-w-0">
                  {group.icon}
                  <span className="truncate">{bi(group.zh, group.en, lang)}</span>
                </span>
                {group.showCount && (
                  <span className="text-[11px] tabular-nums">{group.items.length}</span>
                )}
              </div>

              {group.items.map((item) => {
                const isSelected =
                  active === item.id || (item.id === 'updates' && active === 'about');
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`settings-nav-${item.id}`}
                    onClick={() => openSettings(item.id)}
                    className={`h-8 px-3 sm:pl-7 sm:pr-2.5 rounded-[9px] text-[13px] flex items-center text-left whitespace-nowrap shrink-0 cursor-pointer transition ${
                      isSelected
                        ? 'bg-[var(--rok-ripple)] font-semibold text-[var(--rok-text-primary)]'
                        : 'text-[var(--rok-text-primary)]/85 hover:bg-[var(--rok-bg-surface-2)]/60 font-medium'
                    }`}
                  >
                    <span className="truncate">{bi(item.zh, item.en, lang)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Right Content Pane — clean section header + bare × close button */}
        <div className="flex-1 min-w-0 min-h-0 bg-[var(--rok-bg-card)] flex flex-col overflow-hidden">
          <div className="h-14 px-5 sm:px-7 flex items-center justify-between shrink-0">
            <h2 className="text-[17px] font-bold text-[var(--rok-text-primary)] truncate">
              {activeTitle}
            </h2>
            <button
              type="button"
              data-testid="settings-close-btn"
              onClick={closeSettings}
              aria-label={bi('关闭设置', 'Close settings', lang)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] hover:bg-[var(--rok-bg-surface-2)] cursor-pointer transition shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 sm:px-7 pb-7 pt-1">
            {active === 'account' && <AccountSettingsPanel />}
            {active === 'models' && <ModelsSettingsPanel />}
            {active === 'usage' && <UsageSettingsPanel />}
            {active === 'appearance' && <AppearanceSettingsPanel />}
            {active === 'autoreview' && <AutoReviewSettingsPanel />}
            {active === 'connectors' && <ConnectorsSettingsPanel />}
            {active === 'webhooks' && <WebhooksSettingsPanel />}
            {active === 'suggestions' && <SuggestionsSettingsPanel />}
            {active === 'proactive' && <ProactiveSettingsPanel />}
            {active === 'computers' && <ComputersSettingsPanel />}
            {active === 'migrate' && <MigrateSettingsPanel />}
            {active === 'diagnostics' && <DiagnosticsSettingsPanel />}
            {(active === 'updates' || active === 'about') && <UpdatesAboutSettingsPanel />}
          </div>
        </div>
      </div>
    </div>
  );
};
