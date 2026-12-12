import React from 'react';
import {
  Activity,
  BarChart3,
  Cpu,
  FolderSync,
  HardDrive,
  Info,
  Palette,
  Plug,
  ShieldCheck,
  Sparkles,
  User,
  Wand2,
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
} from './SettingsPanelsB';

const NAV_ITEMS: Array<{ id: SettingsAnchor; zh: string; en: string; icon: React.ReactNode }> = [
  { id: 'account', zh: '账号与资料', en: 'Account', icon: <User className="w-4 h-4" /> },
  { id: 'models', zh: '模型与路由', en: 'Models', icon: <Cpu className="w-4 h-4" /> },
  { id: 'usage', zh: '用量统计', en: 'Usage', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'appearance', zh: '外观与音效', en: 'Appearance & Sound', icon: <Palette className="w-4 h-4" /> },
  { id: 'autoreview', zh: '自动审查', en: 'Auto Review', icon: <ShieldCheck className="w-4 h-4" /> },
  { id: 'connectors', zh: '连接器与插件', en: 'Connectors & Plugins', icon: <Plug className="w-4 h-4" /> },
  { id: 'suggestions', zh: '建议与常用语', en: 'Suggestions', icon: <Wand2 className="w-4 h-4" /> },
  { id: 'proactive', zh: '主动互动', en: 'Proactive', icon: <Sparkles className="w-4 h-4" /> },
  { id: 'computers', zh: '电脑与执行节点', en: 'Computers', icon: <HardDrive className="w-4 h-4" /> },
  { id: 'migrate', zh: '备份与迁移', en: 'Backup & Migrate', icon: <FolderSync className="w-4 h-4" /> },
  { id: 'diagnostics', zh: '运行诊断', en: 'Diagnostics', icon: <Activity className="w-4 h-4" /> },
  { id: 'about', zh: '更新与关于', en: 'Updates & About', icon: <Info className="w-4 h-4" /> },
];

export const SettingsModal: React.FC = () => {
  const open = useUiStore((s) => s.settingsOpen);
  const active = useUiStore((s) => s.settingsSection);
  const openSettings = useUiStore((s) => s.openSettings);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const lang = useSessionStore((s) => s.lang);

  if (!open) return null;

  const activeNav = NAV_ITEMS.find((n) => n.id === active) ?? NAV_ITEMS[0]!;

  return (
    <div
      data-testid="settings-modal"
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeSettings();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[740px] h-[90vh] sm:h-[620px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border)] rounded-t-[28px] sm:rounded-[22px] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="h-14 px-4 border-b border-[var(--rok-border)] bg-[var(--rok-bg-header)] flex items-center justify-between shrink-0">
          <h2 className="text-[17px] font-bold">
            {bi('设置中心', 'Settings', lang)} · {bi(activeNav.zh, activeNav.en, lang)}
          </h2>
          <button
            type="button"
            data-testid="settings-close-btn"
            onClick={closeSettings}
            aria-label={bi('关闭设置', 'Close settings', lang)}
            className="rok-circle-btn !w-8 !h-8"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Nav list (horizontal scroll on mobile, left rail on desktop) */}
          <nav className="sm:w-52 border-b sm:border-b-0 sm:border-r border-[var(--rok-border)] bg-[var(--rok-bg-paper)] p-2 flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto shrink-0">
            {NAV_ITEMS.map((item) => {
              const isSelected = active === item.id || (active === 'updates' && item.id === 'about');
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`settings-nav-${item.id}`}
                  onClick={() => openSettings(item.id)}
                  className={`px-3 py-2 rounded-[12px] text-[13px] font-medium flex items-center gap-2.5 shrink-0 cursor-pointer transition ${
                    isSelected
                      ? 'bg-[var(--rok-bg-surface-2)] font-semibold text-[var(--rok-text-primary)]'
                      : 'text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)]/50'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{bi(item.zh, item.en, lang)}</span>
                </button>
              );
            })}
          </nav>

          {/* Content pane */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {active === 'account' && <AccountSettingsPanel />}
            {active === 'models' && <ModelsSettingsPanel />}
            {active === 'usage' && <UsageSettingsPanel />}
            {active === 'appearance' && <AppearanceSettingsPanel />}
            {active === 'autoreview' && <AutoReviewSettingsPanel />}
            {active === 'connectors' && <ConnectorsSettingsPanel />}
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
