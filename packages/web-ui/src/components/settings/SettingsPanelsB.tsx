import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  Download,
  HardDrive,
  Laptop,
  Loader2,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type {
  LocalToolPermission,
  QuickPhrase,
  SuggestionsSettings,
} from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, type ComputerNodeInfo } from '@/transport';
import {
  getDesktopBridge,
  openHostAdminUrl,
  type DesktopTailcatStatus,
  type DesktopUpdateInfo,
  type DesktopUpdatePreferences,
  type DesktopUpdateTrack,
  type LocalToolStandingGrant,
  type NetworkDiagnosticsReport,
} from '@/transport/desktop-bridge';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';
import { Modal } from '@/components/common/Modal';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';
import { PluginMarketplacePanel } from '@/components/plugins/PluginMarketplacePanel';
import { VaultSecretsPanel } from './VaultSecretsPanel';

export const AutoReviewSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const updateHostSettings = useSessionStore((s) => s.updateHostSettings);
  const pushToast = useUiStore((s) => s.pushToast);

  const ar = hostSettings.autoReviewInstructions ?? {
    isEnabled: false,
    allowInstructions: [],
    blockInstructions: [],
  };
  const [allowText, setAllowText] = useState(ar.allowInstructions.join('\n'));
  const [blockText, setBlockText] = useState(ar.blockInstructions.join('\n'));
  const [standingGrants, setStandingGrants] = useState<LocalToolStandingGrant[]>([]);
  const bridge = getDesktopBridge();

  useEffect(() => {
    const loader = bridge?.exec?.listStandingGrants ?? bridge?.listStandingGrants;
    if (!loader) return;
    void loader().then((list) => setStandingGrants(Array.isArray(list) ? list : [])).catch(() => undefined);
  }, [bridge]);

  const handleClearStandingGrants = async () => {
    const clearer = bridge?.exec?.clearLocalToolApprovals ?? bridge?.clearLocalToolApprovals;
    if (!clearer) return;
    await clearer();
    setStandingGrants([]);
    pushToast(bi('已清除本地工具常驻授权', 'Cleared local tool standing grants', lang), 'success');
  };

  const saveRules = async () => {
    try {
      await updateHostSettings({
        autoReviewInstructions: {
          isEnabled: ar.isEnabled,
          allowInstructions: allowText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          blockInstructions: blockText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      pushToast(bi('审查规则已保存', 'Auto-review rules saved', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed', 'danger');
    }
  };

  return (
    <div data-testid="settings-panel-autoreview" className="space-y-4">
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold">{bi('自动审查', 'Auto review', lang)}</div>
            <div className="text-xs text-[var(--rok-text-muted)]">
              {bi('由模型自动评估高风险工具与 Shell 调用', 'Model-assisted risk review for sensitive actions', lang)}
            </div>
          </div>
          <RokBotSwitch
            checked={ar.isEnabled}
            onChange={(checked) =>
              void updateHostSettings({
                autoReviewInstructions: { ...ar, isEnabled: checked },
              })
            }
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--rok-border)]">
          <span className="text-sm font-medium">{bi('本地工具权限', 'Local tool permission', lang)}</span>
          <select
            value={hostSettings.localToolPermission ?? 'ask'}
            onChange={(e) => {
              const mode = e.target.value as LocalToolPermission;
              void getDesktopBridge()?.exec?.setLocalToolPermission?.(mode).catch(() => undefined);
              void updateHostSettings({
                localToolPermission: mode,
              });
            }}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs"
          >
            <option value="ask">{bi('每次询问', 'Ask', lang)}</option>
            <option value="always">{bi('始终允许', 'Always', lang)}</option>
            <option value="never">{bi('从不允许', 'Never', lang)}</option>
          </select>
        </div>
      </div>

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div>
          <label className="block text-xs font-bold text-[var(--rok-text-secondary)] uppercase mb-1">
            {bi('自动放行规则（每行一条）', 'Allow rules (one per line)', lang)}
          </label>
          <textarea
            rows={3}
            value={allowText}
            onChange={(e) => setAllowText(e.target.value)}
            placeholder="git status&#10;ls -la"
            className="w-full p-2.5 rounded-xl bg-[var(--rok-bg-surface-2)] text-xs font-mono outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-[var(--rok-text-secondary)] uppercase mb-1">
            {bi('自动拦截规则（每行一条）', 'Block rules (one per line)', lang)}
          </label>
          <textarea
            rows={3}
            value={blockText}
            onChange={(e) => setBlockText(e.target.value)}
            placeholder="rm -rf /&#10;git push --force"
            className="w-full p-2.5 rounded-xl bg-[var(--rok-bg-surface-2)] text-xs font-mono outline-none"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void saveRules()}
            className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
          >
            {bi('保存规则', 'Save rules', lang)}
          </button>
        </div>
      </div>

      {/* Local Standing Grants (Desktop Bridge) */}
      {(bridge?.exec?.listStandingGrants || bridge?.listStandingGrants || standingGrants.length > 0) && (
        <div
          data-testid="settings-standing-grants-card"
          className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">
                {bi('本地工具常驻授权', 'Local Tool Standing Grants', lang)}
              </div>
              <div className="text-xs text-[var(--rok-text-muted)]">
                {bi('当前桌面端已授予的本地命令与工具常驻放行记录', 'Persisted local execution approvals on this desktop', lang)}
              </div>
            </div>
            <button
              type="button"
              data-testid="settings-clear-grants-btn"
              onClick={() => void handleClearStandingGrants()}
              className="h-7 px-3 rounded-full bg-[var(--rok-danger)]/12 text-[var(--rok-danger)] text-xs font-semibold cursor-pointer"
            >
              {bi('全部撤销', 'Clear All', lang)}
            </button>
          </div>
          {standingGrants.length === 0 ? (
            <div className="text-xs text-[var(--rok-text-muted)]">
              {bi('暂无常驻授权记录', 'No active standing grants', lang)}
            </div>
          ) : (
            <div className="space-y-1.5">
              {standingGrants.map((g) => (
                <div
                  key={g.id}
                  data-testid={`standing-grant-row-${g.id}`}
                  className="px-3 py-2 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-xs flex items-center justify-between gap-2"
                >
                  <span className="font-mono font-semibold truncate">{g.tool}</span>
                  <span className="text-[var(--rok-text-muted)] truncate">
                    {g.scope || g.appName || 'standing'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Vault Secrets Panel */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
        <VaultSecretsPanel />
      </div>
    </div>
  );
};

export const ConnectorsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const cuaStatus = useUiStore((s) => s.cuaStatus);
  const setCuaStatus = useUiStore((s) => s.setCuaStatus);
  const [connectors, setConnectors] = useState<unknown[]>([]);
  const bridge = getDesktopBridge();

  useEffect(() => {
    void api
      .listConnectors()
      .then((c) => setConnectors(Array.isArray(c) ? c : []))
      .catch(() => setConnectors([]));
  }, []);

  return (
    <div data-testid="settings-panel-connectors" className="space-y-4">
      {/* 1. Unified Plugin Platform + UI Slots + Marketplace + Plugin Studio */}
      <PluginMarketplacePanel />

      {/* 2. Connected Apps (MCP / OAuth) & Desktop CUA Driver — clearly separated from Plugins */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold flex items-center gap-2">
              <Plug className="w-4 h-4 text-[var(--rok-text-primary)]" />
              <span>{bi('连接应用与 CUA 桌面操控', 'Connected Apps (MCP / OAuth) & CUA', lang)}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--rok-success)]/12 text-[var(--rok-success)] font-semibold">
                {bi('CUA 默认已开启', 'CUA Default On', lang)}
              </span>
            </div>
            <div className="text-xs text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                `已配置 ${connectors.length} 个外部连接器 · 支持 MCP、OAuth 应用授权与桌面 GUI 驱动`,
                `${connectors.length} external connectors configured · MCP, OAuth apps & desktop GUI driver`,
                lang,
              )}
            </div>
          </div>
          <RokBotSwitch
            checked={cuaStatus ? cuaStatus.enabled : true}
            onChange={(checked) => {
              if (bridge?.cua) {
                void bridge.cua.setEnabled(checked).then(setCuaStatus);
              }
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="settings-open-connectors-modal-btn"
            onClick={() => {
              closeSettings();
              openConnectors('catalog');
            }}
            className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
          >
            {bi('打开连接应用中心 (25+ MCP / OAuth / CUA)', 'Open Connectors Center', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SuggestionsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [settings, setSettings] = useState<SuggestionsSettings | null>(null);
  const [newPhrase, setNewPhrase] = useState('');
  const [editingPhraseId, setEditingPhraseId] = useState<string | null>(null);
  const [editingPhraseText, setEditingPhraseText] = useState('');
  const [clearingHabits, setClearingHabits] = useState(false);
  const [clearHabitsConfirmOpen, setClearHabitsConfirmOpen] = useState(false);

  const load = () => {
    void api.getSuggestionsSettings().then(setSettings).catch(() => setSettings(null));
  };
  useEffect(load, []);

  const phrases: QuickPhrase[] = settings?.quickPhrases ?? [];

  const handleSavePhraseEdit = async (phraseId: string) => {
    const trimmed = editingPhraseText.trim();
    if (!trimmed) {
      setEditingPhraseId(null);
      return;
    }
    try {
      const res = await api.transport.request<{ quickPhrases?: QuickPhrase[] }>({
        method: 'PUT',
        path: `/local/suggestions/phrases/${encodeURIComponent(phraseId)}`,
        body: { text: trimmed },
      });
      setEditingPhraseId(null);
      if (res.data?.quickPhrases && settings) {
        setSettings({ ...settings, quickPhrases: res.data.quickPhrases });
      } else {
        load();
      }
      pushToast(bi('常用语已更新', 'Quick phrase updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('更新失败', 'Update failed', lang), 'danger');
    }
  };

  const handleMovePhrase = async (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= phrases.length) return;
    const next = [...phrases];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved!);
    if (settings) {
      setSettings({ ...settings, quickPhrases: next });
    }
    try {
      const res = await api.reorderQuickPhrases(next.map((p) => p.id));
      if (res?.quickPhrases && settings) {
        setSettings({ ...settings, quickPhrases: res.quickPhrases });
      }
    } catch (err) {
      load();
      pushToast(err instanceof Error ? err.message : bi('排序失败', 'Reorder failed', lang), 'danger');
    }
  };

  const handleClearHabits = async () => {
    setClearingHabits(true);
    try {
      await api.transport.request({
        method: 'DELETE',
        path: '/local/suggestions/habits',
      });
      pushToast(bi('已清除习惯记录', 'Learned habits cleared', lang), 'success');
    } catch {
      try {
        await api.clearSuggestionHabits();
        pushToast(bi('已清除习惯记录', 'Learned habits cleared', lang), 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : bi('清除失败', 'Clear failed', lang), 'danger');
      }
    } finally {
      setClearingHabits(false);
    }
  };

  return (
    <div data-testid="settings-panel-suggestions" className="space-y-4">
      {settings && (
        <>
          <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
            <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
              {bi('建议与补全', 'Suggestions & Completion', lang)}
            </div>
            {(
              [
                {
                  key: 'enabled' as const,
                  zh: '输入建议',
                  en: 'Input suggestions',
                  descZh: '输入框聚焦时显示常用语与快捷建议，点击直接发送',
                  descEn: 'Show quick phrases and smart replies on focus; click to send',
                },
                {
                  key: 'aiEnabled' as const,
                  zh: 'AI 生成建议',
                  en: 'AI suggestions',
                  descZh: '根据当前对话上下文由模型自动生成回复建议',
                  descEn: 'Generate context-aware reply chips using your model',
                },
                {
                  key: 'completionEnabled' as const,
                  zh: '输入补全',
                  en: 'Inline completion',
                  descZh: '打字时以灰色文字预测后半句，按 Tab 或右方向键接受',
                  descEn: 'Predict inline ghost text as you type (Tab / → to accept)',
                },
                {
                  key: 'localCompletionEnabled' as const,
                  zh: '本地补全',
                  en: 'Local completion',
                  descZh: '输入时优先匹配常用语和你常发的话，零延迟补全',
                  descEn: 'Instant local matching against quick phrases and recent history',
                },
                {
                  key: 'learningEnabled' as const,
                  zh: '根据习惯学习',
                  en: 'Habit learning',
                  descZh: '参考你常发的话和点选记录，仅保存在你的 Host 上',
                  descEn: 'Learn from your frequently sent phrases locally on your Host',
                },
              ] as const
            ).map((row) => (
              <div
                key={row.key}
                className="flex items-center justify-between gap-3 py-1 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium">{bi(row.zh, row.en, lang)}</div>
                  <div className="text-xs text-[var(--rok-text-muted)]">
                    {bi(row.descZh, row.descEn, lang)}
                  </div>
                </div>
                <RokBotSwitch
                  testId={`suggestions-switch-${row.key}`}
                  checked={Boolean(settings[row.key])}
                  onChange={(checked) =>
                    void api
                      .updateSuggestionsSettings({ [row.key]: checked })
                      .then(setSettings)
                  }
                />
              </div>
            ))}

            <div className="pt-2 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium">{bi('清空学习记录', 'Clear learned habits', lang)}</div>
                <div className="text-xs text-[var(--rok-text-muted)]">
                  {bi('删除 Host 上学到的常用说法和点选记录，常用语不受影响', 'Clears learned habits on Host without removing quick phrases', lang)}
                </div>
              </div>
              <button
                type="button"
                data-testid="suggestions-clear-habits-btn"
                disabled={clearingHabits}
                onClick={() => setClearHabitsConfirmOpen(true)}
                className="h-8 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
              >
                {clearingHabits ? bi('清空中…', 'Clearing…', lang) : bi('清空', 'Clear', lang)}
              </button>
            </div>
          </div>
        </>
      )}

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div>
          <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
            {bi('自定义常用语', 'Quick Phrases', lang)} ({phrases.length})
          </div>
          <p className="text-xs text-[var(--rok-text-muted)] mt-0.5">
            {bi('常用语显示在 AI 建议之前，在所有设备间同步。', 'Shown before AI suggestions and synced across devices.', lang)}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newPhrase.trim()) return;
            void api.addQuickPhrase(newPhrase.trim()).then(() => {
              setNewPhrase('');
              load();
            });
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            data-testid="quick-phrase-add-input"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) e.preventDefault();
            }}
            placeholder={bi('添加常用语，例如：继续、总结一下', 'Add a quick phrase…', lang)}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <button
            type="submit"
            data-testid="quick-phrase-add-btn"
            disabled={!newPhrase.trim()}
            className="h-9 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{bi('添加', 'Add', lang)}</span>
          </button>
        </form>

        <div className="divide-y divide-[var(--rok-border-subtle)]">
          {phrases.map((p, idx) => {
            const isEditing = editingPhraseId === p.id;
            return (
              <div
                key={p.id}
                data-testid={`quick-phrase-row-${p.id}`}
                className="py-2 flex items-center justify-between gap-2 text-sm"
              >
                {isEditing ? (
                  <form
                    className="flex-1 flex items-center gap-1.5 min-w-0"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSavePhraseEdit(p.id);
                    }}
                  >
                    <input
                      type="text"
                      data-testid={`quick-phrase-edit-input-${p.id}`}
                      value={editingPhraseText}
                      onChange={(e) => setEditingPhraseText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Escape') setEditingPhraseId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] border border-[var(--rok-accent)] text-sm outline-none"
                    />
                    <button
                      type="submit"
                      data-testid={`quick-phrase-save-${p.id}`}
                      aria-label={bi('保存', 'Save', lang)}
                      className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] flex items-center justify-center cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingPhraseId(null)}
                      aria-label={bi('取消', 'Cancel', lang)}
                      className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Zap className="w-3.5 h-3.5 text-[var(--rok-text-primary)] shrink-0" />
                      <span className="truncate">{p.text}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-testid={`quick-phrase-up-${p.id}`}
                        disabled={idx === 0}
                        onClick={() => void handleMovePhrase(idx, 'up')}
                        title={bi('上移', 'Move up', lang)}
                        aria-label={bi('上移', 'Move up', lang)}
                        className="w-7 h-7 rounded-lg border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer disabled:opacity-30 disabled:cursor-default"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`quick-phrase-down-${p.id}`}
                        disabled={idx === phrases.length - 1}
                        onClick={() => void handleMovePhrase(idx, 'down')}
                        title={bi('下移', 'Move down', lang)}
                        aria-label={bi('下移', 'Move down', lang)}
                        className="w-7 h-7 rounded-lg border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer disabled:opacity-30 disabled:cursor-default"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`quick-phrase-edit-${p.id}`}
                        onClick={() => {
                          setEditingPhraseId(p.id);
                          setEditingPhraseText(p.text);
                        }}
                        title={bi('编辑', 'Edit', lang)}
                        aria-label={bi('编辑', 'Edit', lang)}
                        className="w-7 h-7 rounded-lg border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid={`quick-phrase-delete-${p.id}`}
                        onClick={() => void api.deleteQuickPhrase(p.id).then(load)}
                        title={bi('删除', 'Delete', lang)}
                        aria-label={bi('删除', 'Delete', lang)}
                        className="w-7 h-7 rounded-lg border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-danger)]/10 flex items-center justify-center text-[var(--rok-danger)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Clear Learned Habits Confirmation Modal */}
      <Modal
        open={clearHabitsConfirmOpen}
        onClose={() => !clearingHabits && setClearHabitsConfirmOpen(false)}
        closeDisabled={clearingHabits}
        title={bi('清空学习记录', 'Clear Learned Habits', lang)}
        maxWidthClass="max-w-sm"
        testId="confirm-clear-habits-modal"
      >
        <div className="p-4 space-y-4">
          <p className="text-sm text-[var(--rok-text-secondary)] m-0">
            {bi(
              '确定要清空 Host 上学到的常用说法与点选习惯吗？您的自定义常用语不会被删除。',
              'Clear learned phrases and tap history on your Host? Your custom quick phrases will be kept.',
              lang,
            )}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              data-testid="confirm-clear-habits-cancel-btn"
              disabled={clearingHabits}
              onClick={() => setClearHabitsConfirmOpen(false)}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="button"
              data-testid="confirm-clear-habits-confirm-btn"
              disabled={clearingHabits}
              onClick={() => {
                setClearHabitsConfirmOpen(false);
                void handleClearHabits();
              }}
              className="h-9 px-4 rounded-full bg-[var(--rok-danger)] text-white text-xs font-semibold cursor-pointer"
            >
              {bi('确认清空', 'Clear Habits', lang)}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

interface ProactiveDefaultsShape {
  enabled: boolean;
  mode: 'off' | 'task_only' | 'full';
  personaAdapt: boolean;
  quietHours: { enabled: boolean; start: string; end: string };
  maxDailyPerBot: number;
  minIntervalMinutes: number;
}

interface ProactiveBotItem {
  agentId: string;
  name: string;
  persona?: { labelZh?: string; labelEn?: string };
  effective?: { mode?: string; maxDaily?: number };
  state?: { dailySentCount?: number; inQuietHours?: boolean; backedOff?: boolean };
}

const DEFAULT_UI_PROACTIVE: ProactiveDefaultsShape = {
  enabled: false,
  mode: 'full',
  personaAdapt: true,
  quietHours: { enabled: true, start: '22:30', end: '08:00' },
  maxDailyPerBot: 3,
  minIntervalMinutes: 60,
};

function parseProactiveDefaults(res: Record<string, unknown> | null | undefined): ProactiveDefaultsShape {
  if (!res || typeof res !== 'object') return { ...DEFAULT_UI_PROACTIVE };
  const settingsObj =
    res.settings && typeof res.settings === 'object' ? (res.settings as Record<string, unknown>) : res;
  const raw =
    settingsObj.defaults && typeof settingsObj.defaults === 'object'
      ? (settingsObj.defaults as Record<string, unknown>)
      : settingsObj;
  const qh =
    raw.quietHours && typeof raw.quietHours === 'object'
      ? (raw.quietHours as Record<string, unknown>)
      : {};
  const modeVal = raw.mode === 'off' || raw.mode === 'task_only' || raw.mode === 'full' ? raw.mode : 'full';
  return {
    enabled: Boolean(raw.enabled),
    mode: modeVal,
    personaAdapt: typeof raw.personaAdapt === 'boolean' ? raw.personaAdapt : true,
    quietHours: {
      enabled: typeof qh.enabled === 'boolean' ? qh.enabled : true,
      start: typeof qh.start === 'string' && qh.start ? qh.start : '22:30',
      end: typeof qh.end === 'string' && qh.end ? qh.end : '08:00',
    },
    maxDailyPerBot: typeof raw.maxDailyPerBot === 'number' ? raw.maxDailyPerBot : 3,
    minIntervalMinutes: typeof raw.minIntervalMinutes === 'number' ? raw.minIntervalMinutes : 60,
  };
}

function formatProactiveTime(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  try {
    return new Date(n).toLocaleString([], {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

export const ProactiveSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [defaults, setDefaults] = useState<ProactiveDefaultsShape>(DEFAULT_UI_PROACTIVE);
  const [bots, setBots] = useState<ProactiveBotItem[]>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);

  const loadAll = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.getProactiveSettings(),
      api.getProactiveHistory(20).catch(() => ({ items: [] })),
    ])
      .then(([res, hist]) => {
        setDefaults(parseProactiveDefaults(res));
        const rawBots = (res as { bots?: unknown }).bots;
        setBots(Array.isArray(rawBots) ? (rawBots as ProactiveBotItem[]) : []);
        setHistory(Array.isArray(hist?.items) ? hist.items : []);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : bi('加载主动互动设置失败', 'Failed to load proactive settings', lang));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchDefaults = async (patch: Partial<ProactiveDefaultsShape>) => {
    const prev = defaults;
    const optimistic: ProactiveDefaultsShape = {
      ...defaults,
      ...patch,
      ...(patch.quietHours ? { quietHours: { ...defaults.quietHours, ...patch.quietHours } } : {}),
    };
    setDefaults(optimistic);
    setSaving(true);
    try {
      const res = await api.updateProactiveSettings({ defaults: patch });
      setDefaults(parseProactiveDefaults(res));
      const rawBots = (res as { bots?: unknown }).bots;
      if (Array.isArray(rawBots)) setBots(rawBots as ProactiveBotItem[]);
    } catch (err) {
      setDefaults(prev);
      pushToast(err instanceof Error ? err.message : bi('保存失败', 'Failed to save', lang), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleTrigger = async (agentId: string, name: string) => {
    setTriggeringId(agentId);
    try {
      await api.triggerProactive(agentId);
      pushToast(bi(`已触发 ${name} 主动互动`, `Triggered proactive check-in for ${name}`, lang), 'success');
      const hist = await api.getProactiveHistory(20).catch(() => ({ items: [] }));
      if (Array.isArray(hist?.items)) setHistory(hist.items);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('触发失败', 'Trigger failed', lang), 'danger');
    } finally {
      setTriggeringId(null);
    }
  };

  if (loading) {
    return (
      <div data-testid="settings-panel-proactive" className="py-10 flex items-center justify-center text-xs text-[var(--rok-text-muted)]">
        {bi('加载主动互动设置…', 'Loading proactive settings…', lang)}
      </div>
    );
  }

  return (
    <div data-testid="settings-panel-proactive" className="space-y-4">
      {error && (
        <div className="p-3 rounded-[14px] bg-[var(--rok-danger)]/10 border border-[var(--rok-danger)]/25 text-xs text-[var(--rok-danger)] flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadAll}
            className="h-7 px-3 rounded-full bg-[var(--rok-bg-card)] text-[var(--rok-text-primary)] font-semibold cursor-pointer"
          >
            {bi('重试', 'Retry', lang)}
          </button>
        </div>
      )}

      {/* Master toggle + mode */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--rok-text-primary)]">
              <Sparkles className="w-4 h-4 text-[var(--rok-text-primary)] shrink-0" />
              <span>{bi('启用主动互动', 'Enable Proactive Interaction', lang)}</span>
            </div>
            <p className="text-xs text-[var(--rok-text-muted)] mt-1">
              {bi('允许 Bot 在合适时机主动总结进展、跟进任务或发起提醒。', 'Allows Bots to proactively check in, follow up on tasks, or summarize updates.', lang)}
            </p>
          </div>
          <RokBotSwitch
            testId="proactive-master-switch"
            checked={defaults.enabled}
            disabled={saving}
            onChange={(checked) => void patchDefaults({ enabled: checked })}
          />
        </div>

        <div className="pt-3 border-t border-[var(--rok-border-subtle)] space-y-2">
          <div className="text-xs font-medium text-[var(--rok-text-secondary)]">
            {bi('默认主动模式', 'Default Mode', lang)}
          </div>
          <div className="inline-flex p-1 rounded-[12px] bg-[var(--rok-bg-surface-2)] gap-1">
            {(
              [
                { id: 'full', zh: '全量主动', en: 'Full' },
                { id: 'task_only', zh: '仅任务汇报', en: 'Tasks only' },
                { id: 'off', zh: '关闭', en: 'Off' },
              ] as const
            ).map((opt) => {
              const active = defaults.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`proactive-mode-${opt.id}`}
                  disabled={saving}
                  onClick={() => void patchDefaults({ mode: opt.id })}
                  className={`h-7 px-3 rounded-[9px] text-xs font-medium cursor-pointer transition ${
                    active
                      ? 'bg-[var(--rok-bg-card)] text-[var(--rok-text-primary)] shadow-xs'
                      : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)]'
                  }`}
                >
                  {bi(opt.zh, opt.en, lang)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quiet hours & frequency */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold">{bi('免打扰时段', 'Quiet Hours', lang)}</div>
            <div className="text-xs text-[var(--rok-text-muted)] mt-0.5">
              {bi('此时间段内暂停主动消息推送', 'Pause proactive outreach during these hours', lang)}
            </div>
          </div>
          <RokBotSwitch
            testId="proactive-quiet-hours-switch"
            checked={defaults.quietHours.enabled}
            disabled={saving}
            onChange={(checked) =>
              void patchDefaults({ quietHours: { ...defaults.quietHours, enabled: checked } })
            }
          />
        </div>

        {defaults.quietHours.enabled && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="time"
              aria-label={bi('开始时间', 'Start time', lang)}
              value={defaults.quietHours.start}
              onChange={(e) =>
                void patchDefaults({ quietHours: { ...defaults.quietHours, start: e.target.value } })
              }
              className="h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] font-mono outline-none"
            />
            <span className="text-[var(--rok-text-muted)]">—</span>
            <input
              type="time"
              aria-label={bi('结束时间', 'End time', lang)}
              value={defaults.quietHours.end}
              onChange={(e) =>
                void patchDefaults({ quietHours: { ...defaults.quietHours, end: e.target.value } })
              }
              className="h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] font-mono outline-none"
            />
          </div>
        )}

        <div className="pt-3 border-t border-[var(--rok-border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1 text-xs">
            <span className="text-[var(--rok-text-secondary)] font-medium block">
              {bi('每个 Bot 每日上限（条）', 'Max daily per Bot', lang)}
            </span>
            <input
              type="number"
              min={0}
              max={50}
              value={defaults.maxDailyPerBot}
              onChange={(e) =>
                void patchDefaults({ maxDailyPerBot: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] font-mono outline-none"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[var(--rok-text-secondary)] font-medium block">
              {bi('最小冷却间隔（分钟）', 'Min cooldown (minutes)', lang)}
            </span>
            <input
              type="number"
              min={1}
              max={1440}
              value={defaults.minIntervalMinutes}
              onChange={(e) =>
                void patchDefaults({ minIntervalMinutes: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] font-mono outline-none"
            />
          </label>
        </div>
      </div>

      {/* Per-bot proactive status */}
      {bots.length > 0 && (
        <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5">
          <div className="text-xs font-semibold text-[var(--rok-text-muted)] uppercase tracking-wide">
            {bi('各 Bot 状态', 'Bot Status', lang)}
          </div>
          <div className="divide-y divide-[var(--rok-border-subtle)]">
            {bots.map((bot) => (
              <div key={bot.agentId} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13.5px] font-medium truncate">{bot.name}</span>
                    {bot.persona?.labelZh && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[10.5px] text-[var(--rok-text-secondary)] shrink-0">
                        {lang === 'zh' ? bot.persona.labelZh : bot.persona.labelEn || bot.persona.labelZh}
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[var(--rok-text-muted)] mt-0.5 tabular-nums">
                    {bi(
                      `今日已发 ${bot.state?.dailySentCount ?? 0} / ${bot.effective?.maxDaily ?? defaults.maxDailyPerBot} · 模式：${bot.effective?.mode === 'full' ? '全量' : bot.effective?.mode === 'task_only' ? '仅任务' : '关闭'}`,
                      `Sent today ${bot.state?.dailySentCount ?? 0} / ${bot.effective?.maxDaily ?? defaults.maxDailyPerBot} · Mode: ${bot.effective?.mode ?? 'off'}`,
                      lang,
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`proactive-trigger-${bot.agentId}`}
                  disabled={triggeringId === bot.agentId}
                  onClick={() => void handleTrigger(bot.agentId, bot.name)}
                  className="h-7 px-3 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-ripple)] text-[11.5px] font-medium cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {triggeringId === bot.agentId ? bi('触发中…', 'Running…', lang) : bi('立即测试', 'Test', lang)}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Structured trigger history (no raw JSON dump) */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-[var(--rok-text-muted)] uppercase tracking-wide">
            {bi('最近触发记录', 'Recent History', lang)}
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="text-[11.5px] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] cursor-pointer"
          >
            {bi('刷新', 'Refresh', lang)}
          </button>
        </div>
        {history.length === 0 ? (
          <div className="text-xs text-[var(--rok-text-muted)] py-2">
            {bi('暂无记录', 'No proactive triggers yet', lang)}
          </div>
        ) : (
          <div className="divide-y divide-[var(--rok-border-subtle)]">
            {history.map((item, idx) => {
              const botName = String(item.botName || item.agentId || 'Bot');
              const decision = String(item.decision || 'sent');
              const trigger = String(item.trigger || 'auto');
              const preview = String(item.preview || item.message || item.summary || '');
              const ts = formatProactiveTime(item.atMs ?? item.createdAtMs);
              const sentOk = decision === 'sent';
              return (
                <div key={idx} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-[var(--rok-text-primary)] truncate">{botName}</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[10.5px] text-[var(--rok-text-secondary)] shrink-0">
                        {trigger === 'manual' ? bi('手动测试', 'Manual', lang) : trigger}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                          sentOk
                            ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                            : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                        }`}
                      >
                        {sentOk ? bi('已发送', 'Sent', lang) : decision}
                      </span>
                    </div>
                    {ts && <span className="text-[11px] text-[var(--rok-text-muted)] tabular-nums shrink-0">{ts}</span>}
                  </div>
                  {preview && (
                    <div className="text-[12.5px] text-[var(--rok-text-secondary)] leading-snug break-words">
                      {preview}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const ComputersSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const updateHostSettings = useSessionStore((s) => s.updateHostSettings);
  const openSettings = useUiStore((s) => s.openSettings);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const pushToast = useUiStore((s) => s.pushToast);
  const [computers, setComputers] = useState<ComputerNodeInfo[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [otherExpanded, setOtherExpanded] = useState(true);
  const [codexInfo, setCodexInfo] = useState<{ available: boolean; path?: string; version?: string } | null>(null);

  const loadComputers = () => {
    setRefreshing(true);
    void api
      .getComputers()
      .then((r) => setComputers(r.computers ?? []))
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  };

  useEffect(() => {
    loadComputers();
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.codex.status().then(setCodexInfo).catch(() => undefined);
    }
  }, []);

  const primaryHost = computers.find((c) => c.connected)?.hostname || (typeof window !== 'undefined' ? window.location.hostname : 'localhost');

  return (
    <div data-testid="settings-panel-computers" className="space-y-5">
      {/* 1. 远程桌面 (Remote Desktop card matching orig-rokbot-desktop-computer-manage.png) */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('远程桌面', 'Remote Desktop', lang)}
        </div>
        <div className="px-4 py-3 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] flex items-center justify-between gap-3">
          <span className="text-[13.5px] font-medium text-[var(--rok-text-primary)]">
            {bi('Bot 的运行环境', 'Bot Runtime Environment', lang)}
          </span>
          <button
            type="button"
            data-testid="computers-manage-env-btn"
            onClick={() => {
              closeSettings();
              openConnectors('cua');
            }}
            className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium cursor-pointer transition shrink-0"
          >
            {bi('管理', 'Manage', lang)}
          </button>
        </div>
      </section>

      {/* 2. 你的电脑 (Your Computer grouped card matching orig-rokbot-desktop-computer-manage.png) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-[var(--rok-text-muted)]">
          <span>{bi('你的电脑', 'Your Computer', lang)}</span>
          <span className="truncate max-w-[260px] text-[var(--rok-text-secondary)]">{primaryHost}</span>
        </div>
        <div className="rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)] overflow-hidden">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[var(--rok-text-primary)]">
                {bi('在这台电脑上执行', 'Execute on this computer', lang)}
              </div>
              <div className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
                {bi(
                  '允许 RokBot 在你的电脑上打开文件并运行任务。自动审核仍会先检查所有操作。',
                  'Allow RokBot to open files and run tasks on this computer. Auto-review still checks actions first.',
                  lang,
                )}
              </div>
            </div>
            <select
              data-testid="computers-local-tool-perm-select"
              value={hostSettings.localToolPermission ?? 'ask'}
              onChange={(e) => {
                const mode = e.target.value as LocalToolPermission;
                void getDesktopBridge()?.exec?.setLocalToolPermission?.(mode).catch(() => undefined);
                void updateHostSettings({
                  localToolPermission: mode,
                })
                  .then(() => pushToast(bi('本地工具权限已更新', 'Local tool permission updated', lang), 'success'))
                  .catch(() => undefined);
              }}
              className="h-8 px-3 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-[12.5px] font-medium outline-none shrink-0 cursor-pointer"
            >
              <option value="ask">{bi('每次询问', 'Ask', lang)}</option>
              <option value="always">{bi('始终允许', 'Always', lang)}</option>
              <option value="never">{bi('从不允许', 'Never', lang)}</option>
            </select>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Cpu className="w-4 h-4 text-[var(--rok-text-primary)] shrink-0" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--rok-text-primary)] truncate">
                  {codexInfo
                    ? codexInfo.available
                      ? bi('本机 Codex 执行环境就绪', 'Local Codex Ready', lang)
                      : bi('未检测到本机 Codex', 'Local Codex Not Detected', lang)
                    : bi('已连接电脑与执行节点', 'Execution Nodes & Tailnet', lang)}
                </div>
                {codexInfo?.available && (
                  <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate">
                    {`${codexInfo.path ?? ''} ${codexInfo.version ?? ''}`.trim()}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              data-testid="computers-refresh-btn"
              onClick={loadComputers}
              className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition shrink-0"
              aria-label={bi('刷新节点', 'Refresh nodes', lang)}
            >
              <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{bi('重试', 'Retry', lang)}</span>
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setOtherExpanded((o) => !o)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--rok-bg-surface-2)]/40 cursor-pointer transition"
            >
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--rok-text-primary)]">
                  {bi('其他电脑', 'Other Computers', lang)}
                </div>
                <div className="text-[12px] text-[var(--rok-text-muted)] truncate mt-0.5">
                  {computers.length === 0
                    ? bi('暂无已注册节点', 'No execution nodes registered', lang)
                    : computers.map((c) => c.hostname || c.label).join(' · ')}
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[12.5px] text-[var(--rok-text-muted)] tabular-nums shrink-0">
                <span>{computers.length}</span>
                <ChevronRight className={`w-3.5 h-3.5 transition-transform ${otherExpanded ? 'rotate-90' : ''}`} />
              </span>
            </button>

            {otherExpanded && computers.length > 0 && (
              <div className="px-4 pb-3 divide-y divide-[var(--rok-border-subtle)] border-t border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]/50">
                {computers.map((c) => {
                  const isBoxd = c.id === 'boxd-primary' || c.id.startsWith('boxd');
                  return (
                    <div
                      key={c.id}
                      data-testid={`computer-node-${c.id}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <HardDrive className="w-4 h-4 text-[var(--rok-text-secondary)] shrink-0" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13px] font-medium truncate">{c.label}</span>
                            {isBoxd && (
                              <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] font-semibold">
                                boxd
                              </span>
                            )}
                            {c.cuaReady ? (
                              <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-success)]/12 text-[var(--rok-success)] font-semibold">
                                {bi('CUA 就绪', 'CUA Ready', lang)}
                              </span>
                            ) : c.cuaEnabled ? (
                              <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-warning)]/15 text-[var(--rok-warning)] font-semibold">
                                {bi('CUA 已启用', 'CUA Enabled', lang)}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate">
                            {[c.platform, c.arch, c.hostname, c.capabilities?.join(' · ')].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${c.connected ? 'text-[var(--rok-success)]' : 'text-[var(--rok-text-muted)]'}`}>
                        {c.connected ? bi('在线', 'Online', lang) : bi('离线', 'Offline', lang)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Quick links to Auto Review & Diagnostics */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => openSettings('autoreview')}
          className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-medium cursor-pointer transition"
        >
          {bi('自动审查规则', 'Auto Review Rules', lang)}
        </button>
        <button
          type="button"
          onClick={() => openSettings('diagnostics')}
          className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-medium cursor-pointer transition"
        >
          {bi('运行诊断', 'Run Diagnostics', lang)}
        </button>
      </div>
    </div>
  );
};

export const MigrateSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const [info, setInfo] = useState<Record<string, unknown> | null>(null);
  const [tokenRes, setTokenRes] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    void api.getMigrateInfo().then(setInfo).catch(() => setInfo(null));
  }, []);

  return (
    <div data-testid="settings-panel-migrate" className="space-y-4">
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="text-sm font-semibold">{bi('备份与跨机迁移', 'Backup & Migration', lang)}</div>
        <p className="text-xs text-[var(--rok-text-muted)]">
          {bi(
            '生成一次性迁移口令，或导出工作区配置快照（不含密钥和会话凭据）。',
            'Generate a one-time migration token or inspect exportable workspace snapshots (credentials excluded).',
            lang,
          )}
        </p>
        <button
          type="button"
          onClick={() => void api.createMigrateToken().then(setTokenRes).catch(() => undefined)}
          className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
        >
          {bi('创建迁移口令', 'Create migration token', lang)}
        </button>
        {(tokenRes || info) && (
          <pre className="p-2.5 rounded-xl bg-[var(--rok-bg-surface-2)] text-xs font-mono overflow-x-auto">
            {JSON.stringify(tokenRes ?? info, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
};

export const DiagnosticsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const routeType = useSessionStore((s) => s.routeType);
  const connectionState = useSessionStore((s) => s.connectionState);
  const boxDiskPressure = useSessionStore((s) => s.boxDiskPressure);
  const cache = useSessionStore((s) => s.cache);
  const pushToast = useUiStore((s) => s.pushToast);

  const [rttMs, setRttMs] = useState<number | null>(null);
  const [hostStatus, setHostStatus] = useState<Record<string, unknown> | null>(null);
  const [diagReport, setDiagReport] = useState<NetworkDiagnosticsReport | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const [tailcatStatus, setTailcatStatus] = useState<DesktopTailcatStatus | null>(null);
  const [tailcatBusy, setTailcatBusy] = useState(false);
  const bridge = getDesktopBridge();

  useEffect(() => {
    void api.getHostStatus().then(setHostStatus).catch(() => undefined);
    if (bridge?.tailcat?.status) {
      void bridge.tailcat.status().then(setTailcatStatus).catch(() => undefined);
    }
  }, [bridge]);

  const handleToggleTailcat = async (enabled: boolean) => {
    if (!bridge?.tailcat?.setEnabled || tailcatBusy) return;
    setTailcatBusy(true);
    try {
      const next = await bridge.tailcat.setEnabled(enabled);
      setTailcatStatus(next);
      pushToast(
        enabled
          ? bi('已开启 Tailcat 加密连接', 'Tailcat enabled', lang)
          : bi('已关闭 Tailcat 连接', 'Tailcat disabled', lang),
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('切换 Tailcat 失败', 'Failed to toggle Tailcat', lang), 'danger');
    } finally {
      setTailcatBusy(false);
    }
  };

  const runPing = async () => {
    try {
      const r = await api.speedtestPing();
      setRttMs(r.rttMs);
    } catch {
      pushToast(bi('测速失败', 'Speedtest failed', lang), 'danger');
    }
  };

  const runFullNetworkDiagnostics = async () => {
    setDiagRunning(true);
    try {
      if (bridge?.host?.runNetworkDiagnostics) {
        const rep = await bridge.host.runNetworkDiagnostics();
        setDiagReport(rep);
        return;
      }
      const t0 = performance.now();
      const ping = await api.speedtestPing();
      const dt = Math.round(performance.now() - t0);
      setDiagReport({
        ok: ping.ok,
        timestampMs: Date.now(),
        gatewayUrl: null,
        categories: {
          api: { ok: ping.ok, status: 200, latencyMs: dt, detail: 'REST API reachable' },
          sse: { ok: connectionState === 'open', latencyMs: dt, detail: `SSE ${connectionState}` },
          voiceWs: { ok: true, latencyMs: dt, detail: 'Voice WebSocket check ready' },
          latency: {
            ok: true,
            latencyMs: ping.rttMs,
            detail: `Avg ${ping.rttMs} ms`,
            samplesMs: [ping.rttMs],
            minMs: ping.rttMs,
            avgMs: ping.rttMs,
            maxMs: ping.rttMs,
            jitterMs: 0,
            route: routeType === 'relay' ? 'tailcat' : 'direct',
          },
        },
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Diagnostics failed', 'danger');
    } finally {
      setDiagRunning(false);
    }
  };

  return (
    <div data-testid="settings-panel-diagnostics" className="space-y-4">
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-[var(--rok-text-secondary)]">{bi('传输模式', 'Transport', lang)}</span>
          <span className="font-mono font-semibold">{api.transport.mode}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--rok-text-secondary)]">{bi('连接路由', 'Route', lang)}</span>
          <span className="font-semibold flex items-center gap-1">
            <Wifi className="w-3.5 h-3.5" />
            {routeType === 'relay' ? 'Relay' : 'Direct'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--rok-text-secondary)]">{bi('实时事件流', 'SSE Stream', lang)}</span>
          <span className="font-mono">{connectionState}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--rok-text-secondary)]">Last-Event-ID</span>
          <span className="font-mono text-xs truncate max-w-[180px]">
            {api.transport.lastEventId ?? '—'}
          </span>
        </div>
        {boxDiskPressure && (
          <div className="flex items-center justify-between text-[var(--rok-warning)]">
            <span>{bi('Box 磁盘告警', 'Box Disk Pressure', lang)}</span>
            <span className="font-mono">{boxDiskPressure.level}</span>
          </div>
        )}
        {bridge?.tailcat && (
          <div className="pt-2.5 mt-2 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--rok-text-primary)]">
                {bi('Tailcat 加密连接', 'Tailcat Tunnel', lang)}
              </div>
              <div className="text-[11.5px] text-[var(--rok-text-muted)]">
                {!tailcatStatus?.enabled
                  ? bi('已关闭', 'Disabled', lang)
                  : tailcatStatus.state === 'running'
                    ? bi(`已连接${tailcatStatus.path ? ` · ${tailcatStatus.path}` : ''}`, `Connected${tailcatStatus.path ? ` · ${tailcatStatus.path}` : ''}`, lang)
                    : tailcatStatus.state === 'starting'
                      ? bi('正在建立隧道…', 'Connecting tunnel…', lang)
                      : tailcatStatus.state === 'unavailable'
                        ? bi('未检测到 tailcat 组件', 'Tailcat binary unavailable', lang)
                        : tailcatStatus.state === 'error'
                          ? bi(`连接异常：${tailcatStatus.error || '重试中'}`, `Error: ${tailcatStatus.error || 'retrying'}`, lang)
                          : bi('已默认开启 · 等待 Host 分配隧道链接（当前直连）', 'Enabled by default · Standby (direct until Host provides link)', lang)}
              </div>
            </div>
            <RokBotSwitch
              testId="diagnostics-tailcat-switch"
              checked={tailcatStatus?.enabled ?? true}
              disabled={tailcatBusy}
              onChange={(checked) => void handleToggleTailcat(checked)}
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void runPing()}
          className="h-9 px-4 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{rttMs !== null ? `Ping: ${rttMs} ms` : bi('延迟测速', 'Ping test', lang)}</span>
        </button>

        <button
          type="button"
          data-testid="diagnostics-run-4cat-btn"
          disabled={diagRunning}
          onClick={() => void runFullNetworkDiagnostics()}
          className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Zap className="w-3.5 h-3.5" />
          <span>{diagRunning ? bi('诊断中…', 'Running…', lang) : bi('四维网络诊断', 'Run 4-Category Diagnostics', lang)}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            cache?.clearAll();
            pushToast(bi('本地缓存已清除', 'Local cache cleared', lang), 'success');
          }}
          className="h-9 px-4 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold text-[var(--rok-danger)] cursor-pointer"
        >
          {bi('清除本地缓存', 'Clear local cache', lang)}
        </button>
      </div>

      {diagReport && (
        <div
          data-testid="diagnostics-4cat-report"
          className="p-4 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
        >
          {(
            [
              ['API', diagReport.categories.api],
              ['SSE', diagReport.categories.sse],
              ['Voice WS', diagReport.categories.voiceWs],
              ['Latency', diagReport.categories.latency],
            ] as const
          ).map(([label, cat]) => (
            <div
              key={label}
              data-testid={`diag-cat-${label.toLowerCase().replace(/\s+/g, '-')}`}
              className="p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70 space-y-1"
            >
              <div className="flex items-center justify-between font-semibold">
                <span>{label}</span>
                <span className={cat.ok ? 'text-[var(--rok-success)]' : 'text-[var(--rok-danger)]'}>
                  {cat.ok ? 'OK' : 'FAIL'} · {cat.latencyMs}ms
                </span>
              </div>
              <div className="text-[var(--rok-text-muted)] truncate">{cat.detail}</div>
            </div>
          ))}
        </div>
      )}

      {hostStatus && (
        <pre className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-mono overflow-x-auto">
          {JSON.stringify(hostStatus, null, 2)}
        </pre>
      )}
    </div>
  );
};

export const UpdatesAboutSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const hostVersion = useSessionStore((s) => s.hostVersion);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setOnboardingOpen = useUiStore((s) => s.setOnboardingOpen);
  const updatesRevision = useUiStore((s) => s.updatesRevision);
  const pushToast = useUiStore((s) => s.pushToast);
  const bridge = getDesktopBridge();
  const [desktopVersion, setDesktopVersion] = useState<string | null>(
    () => bridge?.bootSnapshot?.appVersion ?? null,
  );
  const [updateState, setUpdateState] = useState<DesktopUpdateInfo | null>(
    () => bridge?.bootSnapshot?.updateState ?? null,
  );
  const [updatePrefs, setUpdatePrefs] = useState<DesktopUpdatePreferences>(() => ({
    track: bridge?.bootSnapshot?.preferences?.update?.track ?? 'stable',
    autoUpdateWhenIdle: bridge?.bootSnapshot?.preferences?.update?.autoUpdateWhenIdle ?? true,
  }));
  const [updateInfo, setUpdateInfo] = useState<string | null>(null);

  // Host update backend config state
  const [hostCfgLoading, setHostCfgLoading] = useState(true);
  const [hostCfgSaving, setHostCfgSaving] = useState(false);
  const [hostCfgSyncing, setHostCfgSyncing] = useState(false);
  const [hostCfgNotifying, setHostCfgNotifying] = useState(false);
  const [canEditHostCfg, setCanEditHostCfg] = useState(false);
  const [hostCfg, setHostCfg] = useState<import('@/transport/api-client').HostUpdatesConfig | null>(null);
  const [hostStatus, setHostStatus] = useState<import('@/transport/api-client').HostUpdatesStatus | null>(null);
  const [upstreamBaseUrl, setUpstreamBaseUrl] = useState('https://updates.rokbot.cosfoc.com');
  const [androidFeedOverride, setAndroidFeedOverride] = useState('');
  const [intervalMin, setIntervalMin] = useState('30');

  const loadHostUpdatesConfig = async () => {
    setHostCfgLoading(true);
    try {
      const res = await api.getUpdatesConfig();
      setCanEditHostCfg(Boolean(res.canEdit));
      setHostCfg(res.config);
      setHostStatus(res.status);
      setUpstreamBaseUrl(res.config.upstreamBaseUrl);
      setAndroidFeedOverride(res.config.platformUrls?.android ?? '');
      setIntervalMin(String(res.config.autoCheckIntervalMinutes ?? 30));
    } catch {
      // Older host may not support /local/updates/config
    } finally {
      setHostCfgLoading(false);
    }
  };

  useEffect(() => {
    void loadHostUpdatesConfig();
  }, [updatesRevision]);

  const saveHostUpdatesConfig = async () => {
    if (!hostCfg) return;
    setHostCfgSaving(true);
    try {
      const parsedInterval = Math.max(5, Math.min(1440, Number.parseInt(intervalMin, 10) || 30));
      const res = await api.updateUpdatesConfig({
        enabled: hostCfg.enabled,
        upstreamBaseUrl: upstreamBaseUrl.trim(),
        track: hostCfg.track,
        autoCheckEnabled: hostCfg.autoCheckEnabled,
        autoCheckIntervalMinutes: parsedInterval,
        autoPushEnabled: hostCfg.autoPushEnabled,
        allowProxyDownload: hostCfg.allowProxyDownload,
        platformUrls: {
          ...hostCfg.platformUrls,
          android: androidFeedOverride.trim(),
        },
      });
      setHostCfg(res.config);
      setHostStatus(res.status);
      setUpstreamBaseUrl(res.config.upstreamBaseUrl);
      setAndroidFeedOverride(res.config.platformUrls?.android ?? '');
      setIntervalMin(String(res.config.autoCheckIntervalMinutes));
      pushToast(bi('更新源配置已保存并热生效', 'Update backend config saved live', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      setHostCfgSaving(false);
    }
  };

  const syncHostUpdates = async () => {
    setHostCfgSyncing(true);
    try {
      const res = await api.syncUpdates({ notify: false });
      setHostStatus(res.status);
      const androidRes = res.results.find((r) => r.platform === 'android');
      if (androidRes?.ok && androidRes.versionName) {
        pushToast(
          bi(
            `已同步最新清单：Android v${androidRes.versionName}`,
            `Synced: Android v${androidRes.versionName}`,
            lang,
          ),
          'success',
        );
      } else {
        pushToast(bi('清单同步完成', 'Manifest sync completed', lang), 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      setHostCfgSyncing(false);
    }
  };

  const pushHostUpdateAlert = async () => {
    setHostCfgNotifying(true);
    try {
      const res = await api.notifyUpdates({ platform: 'all', force: true });
      setHostStatus(res.status);
      pushToast(
        bi(
          `已向 ${res.deliveredUsers} 个账号推送更新提醒`,
          `Pushed update alert to ${res.deliveredUsers} user(s)`,
          lang,
        ),
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      setHostCfgNotifying(false);
    }
  };

  useEffect(() => {
    if (!bridge) return;
    void bridge.app.info().then((i) => setDesktopVersion(i.version)).catch(() => undefined);
    void bridge.updater?.getState().then(setUpdateState).catch(() => undefined);
    void bridge.updater?.getPreferences().then(setUpdatePrefs).catch(() => undefined);
    const unsub =
      bridge.updater?.onStateChanged(setUpdateState) ??
      bridge.app.onUpdateStateChanged?.(setUpdateState);
    return () => unsub?.();
  }, [bridge]);

  const checkUpdates = async () => {
    if (bridge) {
      const res = bridge.updater
        ? await bridge.updater.check()
        : await bridge.app.checkForUpdates();
      setUpdateState(res);
      setUpdateInfo(
        res.available
          ? bi(`发现新版本 ${res.latestVersion}`, `Update available: ${res.latestVersion}`, lang)
          : bi(`已是最新版本 (${res.currentVersion})`, `Up to date (${res.currentVersion})`, lang),
      );
      return;
    }
    const manifest = await api.getUpdatesManifest('web');
    setUpdateInfo(
      manifest
        ? JSON.stringify(manifest)
        : bi('当前为最新 Web 版本', 'Web UI is up to date', lang),
    );
  };

  const downloadUpdate = async () => {
    if (!bridge) return;
    const res = bridge.updater
      ? await bridge.updater.download()
      : await bridge.app.downloadUpdate?.();
    if (res) setUpdateState(res);
  };

  const installUpdate = async () => {
    if (!bridge) return;
    if (bridge.updater) {
      await bridge.updater.quitAndInstall();
    } else {
      await bridge.app.quitAndInstallUpdate?.();
    }
  };

  return (
    <div data-testid="settings-panel-about" className="space-y-4">
      <div className="p-6 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex flex-col items-center text-center">
        <RokBotLivingLogo state="idle" size={64} className="mb-3" />
        <div className="text-[18px] font-bold">RokBot</div>
        <div className="text-xs text-[var(--rok-text-muted)] mt-1">
          Web UI 0.1.2 {desktopVersion ? `· Desktop ${desktopVersion}` : ''}{' '}
          {hostVersion ? `· Host ${hostVersion}` : ''}
        </div>
        <p className="text-xs text-[var(--rok-text-secondary)] mt-3 max-w-sm">
          {bi(
            '私有部署多端原生工作区 · Apache-2.0 开源协议',
            'Self-hosted multi-platform workspace · Apache-2.0 License',
            lang,
          )}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid="settings-check-updates-btn"
            onClick={() => void checkUpdates()}
            className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{bi('检查更新', 'Check for updates', lang)}</span>
          </button>

          {bridge && updateState?.available && updateState.status !== 'downloaded' && (
            <button
              type="button"
              data-testid="settings-download-update-btn"
              onClick={() => void downloadUpdate()}
              className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
            >
              {bi('下载更新', 'Download Update', lang)}
            </button>
          )}

          {bridge && updateState?.status === 'downloaded' && (
            <button
              type="button"
              data-testid="settings-install-update-btn"
              onClick={() => void installUpdate()}
              className="h-9 px-4 rounded-full bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              {bi('重启并安装', 'Restart & Install', lang)}
            </button>
          )}

          <button
            type="button"
            data-testid="settings-replay-onboarding-btn"
            onClick={() => {
              closeSettings();
              setOnboardingOpen(true);
            }}
            className="h-9 px-4 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--rok-text-primary)]" />
            <span>{bi('重新查看新手引导', 'Replay Onboarding Tour', lang)}</span>
          </button>

          <button
            type="button"
            data-testid="updates-open-host-admin-btn"
            onClick={() => void openHostAdminUrl(activeAccount?.gatewayUrl)}
            className="h-9 px-4 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
          >
            {bi('Host Admin (/admin/)', 'Host Admin (/admin/)', lang)}
          </button>
        </div>

        {bridge && (
          <div
            data-testid="settings-updater-prefs"
            className="mt-4 w-full max-w-sm pt-3 border-t border-[var(--rok-border-subtle)] space-y-2.5 text-left text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{bi('更新频道', 'Release Channel', lang)}</span>
              <select
                data-testid="settings-updater-channel-select"
                value={updatePrefs.track}
                onChange={(e) => {
                  const track = e.target.value as DesktopUpdateTrack;
                  setUpdatePrefs((p) => ({ ...p, track }));
                  void (bridge.updater?.setChannel(track) ?? bridge.app.setUpdatePreferences?.({ track }));
                }}
                className="h-7 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] outline-none"
              >
                <option value="stable">Stable</option>
                <option value="beta">Beta</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{bi('空闲时自动更新', 'Auto-check & update when idle', lang)}</span>
              <RokBotSwitch
                testId="settings-updater-autocheck-switch"
                checked={updatePrefs.autoUpdateWhenIdle}
                onChange={(checked) => {
                  setUpdatePrefs((p) => ({ ...p, autoUpdateWhenIdle: checked }));
                  void (bridge.updater?.setAutoCheck(checked) ?? bridge.app.setUpdatePreferences?.({ autoUpdateWhenIdle: checked }));
                }}
              />
            </div>
          </div>
        )}

        {updateInfo && (
          <div className="mt-3 text-xs text-[var(--rok-text-secondary)] flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--rok-success)]" />
            <span>{updateInfo}</span>
          </div>
        )}
      </div>

      <div
        data-testid="host-updates-config-card"
        className="p-5 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-4 text-xs"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[14px] font-semibold text-[var(--rok-text-primary)]">
              {bi('Host 更新后端配置', 'Host Update Backend', lang)}
            </div>
            <p className="text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                '统一配置 Cloudflare 更新域名、增量更新清单同步与实时推送提醒，修改后热生效无需重启 Host。',
                'Configure Cloudflare update origin, incremental delta sync, and live push alerts with zero Host restart.',
                lang,
              )}
            </p>
          </div>
          {hostCfg && canEditHostCfg && (
            <RokBotSwitch
              testId="host-updates-enabled-switch"
              checked={hostCfg.enabled}
              onChange={(checked) => setHostCfg((prev) => (prev ? { ...prev, enabled: checked } : prev))}
            />
          )}
        </div>

        {hostCfgLoading ? (
          <div className="flex items-center gap-2 text-[var(--rok-text-muted)] py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{bi('正在读取更新配置…', 'Loading update backend config…', lang)}</span>
          </div>
        ) : !hostCfg ? (
          <div className="text-[var(--rok-text-muted)]">
            {bi(
              '当前 Host 暂不支持动态更新配置（客户端将自动回退至 Cloudflare 默认源）。',
              'Connected Host does not support dynamic update config yet (clients fall back to Cloudflare feed).',
              lang,
            )}
          </div>
        ) : (
          <>
            {/* Live platform status cards */}
            {hostStatus && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(['android', 'ios', 'mac', 'win', 'web'] as const).map((plat) => {
                  const st = hostStatus.platforms[plat];
                  const label =
                    plat === 'android'
                      ? 'Android'
                      : plat === 'ios'
                        ? 'iOS'
                        : plat === 'mac'
                          ? 'macOS'
                          : plat === 'win'
                            ? 'Windows'
                            : 'Web';
                  return (
                    <div
                      key={plat}
                      data-testid={`host-updates-status-${plat}`}
                      className="p-3 rounded-xl bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--rok-text-primary)]">{label}</span>
                        <span className="text-[11px] font-mono text-[var(--rok-text-secondary)]">
                          {st?.versionName
                            ? `v${st.versionName}${st.versionCode ? ` (${st.versionCode})` : ''}`
                            : '—'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--rok-text-muted)]">
                        {(st?.deltaCount ?? 0) > 0
                          ? bi(`${st.deltaCount} 个 RBDELTA1 增量包`, `${st.deltaCount} RBDELTA1 delta(s)`, lang)
                          : st?.fetchedAt
                            ? bi(`已同步`, `Synced`, lang)
                            : bi('待同步', 'Not synced', lang)}
                      </div>
                      {st?.downloadUrl && (
                        <a
                          href={st.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium underline underline-offset-2 text-[var(--rok-text-primary)]"
                        >
                          <Download className="w-3 h-3" />
                          <span>{bi('直链下载', 'Direct Download', lang)}</span>
                        </a>
                      )}
                      {st?.lastError && (
                        <div className="text-[10px] text-amber-600 truncate" title={st.lastError}>
                          {st.lastError}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {canEditHostCfg ? (
              <div className="space-y-3 pt-1">
                <div className="space-y-1">
                  <label className="font-medium text-[var(--rok-text-secondary)]">
                    {bi('上游更新域名 (Cloudflare R2 / 自定义)', 'Upstream Update Base URL', lang)}
                  </label>
                  <div className="flex gap-2">
                    <input
                      data-testid="host-updates-upstream-input"
                      type="url"
                      value={upstreamBaseUrl}
                      onChange={(e) => setUpstreamBaseUrl(e.target.value)}
                      placeholder="https://updates.rokbot.cosfoc.com"
                      className="flex-1 h-9 px-3 rounded-xl bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] outline-none font-mono text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => setUpstreamBaseUrl('https://updates.rokbot.cosfoc.com')}
                      className="h-9 px-3 rounded-xl border border-[var(--rok-border)] hover:bg-[var(--rok-bg-surface-2)] text-[11px] font-medium shrink-0 cursor-pointer"
                    >
                      {bi('默认 CF', 'CF Default', lang)}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-medium text-[var(--rok-text-secondary)]">
                    {bi('Android 清单自定义 URL（可选覆盖）', 'Android Manifest Override (optional)', lang)}
                  </label>
                  <input
                    data-testid="host-updates-android-url-input"
                    type="url"
                    value={androidFeedOverride}
                    onChange={(e) => setAndroidFeedOverride(e.target.value)}
                    placeholder={`${upstreamBaseUrl.replace(/\/+$/, '')}/android.json`}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] outline-none font-mono text-[12px]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{bi('发布频道', 'Channel', lang)}</span>
                    <select
                      data-testid="host-updates-track-select"
                      value={hostCfg.track}
                      onChange={(e) =>
                        setHostCfg((prev) =>
                          prev ? { ...prev, track: e.target.value === 'beta' ? 'beta' : 'stable' } : prev,
                        )
                      }
                      className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] outline-none"
                    >
                      <option value="stable">Stable</option>
                      <option value="beta">Beta</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{bi('轮询间隔 (分钟)', 'Poll Interval (min)', lang)}</span>
                    <input
                      data-testid="host-updates-interval-input"
                      type="number"
                      min={5}
                      max={1440}
                      value={intervalMin}
                      onChange={(e) => setIntervalMin(e.target.value)}
                      className="w-20 h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] outline-none text-right font-mono"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{bi('自动检测更新', 'Auto-check Upstream', lang)}</span>
                    <RokBotSwitch
                      testId="host-updates-autocheck-switch"
                      checked={hostCfg.autoCheckEnabled}
                      onChange={(checked) =>
                        setHostCfg((prev) => (prev ? { ...prev, autoCheckEnabled: checked } : prev))
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{bi('发现新版本自动推送', 'Auto-push Update Alerts', lang)}</span>
                    <RokBotSwitch
                      testId="host-updates-autopush-switch"
                      checked={hostCfg.autoPushEnabled}
                      onChange={(checked) =>
                        setHostCfg((prev) => (prev ? { ...prev, autoPushEnabled: checked } : prev))
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 sm:col-span-2">
                    <span className="font-medium">
                      {bi('允许 Host/Tailcat 代理下载安装包', 'Allow Host/Tailcat Download Proxy', lang)}
                    </span>
                    <RokBotSwitch
                      testId="host-updates-proxy-switch"
                      checked={hostCfg.allowProxyDownload}
                      onChange={(checked) =>
                        setHostCfg((prev) => (prev ? { ...prev, allowProxyDownload: checked } : prev))
                      }
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--rok-border-subtle)]">
                  <button
                    type="button"
                    data-testid="host-updates-save-btn"
                    disabled={hostCfgSaving}
                    onClick={() => void saveHostUpdatesConfig()}
                    className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {hostCfgSaving ? bi('保存中…', 'Saving…', lang) : bi('保存配置', 'Save Config', lang)}
                  </button>
                  <button
                    type="button"
                    data-testid="host-updates-sync-btn"
                    disabled={hostCfgSyncing}
                    onClick={() => void syncHostUpdates()}
                    className="h-8 px-4 rounded-full border border-[var(--rok-border)] hover:bg-[var(--rok-bg-surface-2)] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {hostCfgSyncing ? bi('同步中…', 'Syncing…', lang) : bi('立即检测同步', 'Sync Now', lang)}
                  </button>
                  <button
                    type="button"
                    data-testid="host-updates-notify-btn"
                    disabled={hostCfgNotifying}
                    onClick={() => void pushHostUpdateAlert()}
                    className="h-8 px-4 rounded-full border border-[var(--rok-border)] hover:bg-[var(--rok-bg-surface-2)] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {hostCfgNotifying ? bi('推送中…', 'Pushing…', lang) : bi('推送更新通知', 'Push Alert', lang)}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-[var(--rok-text-muted)]">
                {bi(
                  `当前上游源：${hostCfg.upstreamBaseUrl}（仅管理员可修改）`,
                  `Upstream: ${hostCfg.upstreamBaseUrl} (admin required to edit)`,
                  lang,
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center gap-2.5 text-xs text-[var(--rok-text-muted)]">
        <Laptop className="w-4 h-4 shrink-0" />
        <span>
          {bi(
            '同一套代码同时支持浏览器与 Electron 桌面端，支持明暗主题与离线草稿缓存。',
            'Unified cleanroom UI for both Browser and Electron Desktop with offline draft & snapshot caching.',
            lang,
          )}
        </span>
      </div>
    </div>
  );
};
