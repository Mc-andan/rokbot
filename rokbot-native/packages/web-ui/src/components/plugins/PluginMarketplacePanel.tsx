import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Blocks,
  ExternalLink,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { bi, type Lang } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  type I18nText,
  type InstalledPluginRecord,
  type MarketplacePluginItem,
} from '@/transport';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';
import { PluginSlotRenderer } from './PluginSlotRenderer';

const PLUGIN_CATEGORIES: Array<{ id: string; zh: string; en: string }> = [
  { id: 'all', zh: '全部', en: 'All' },
  { id: 'ui', zh: '界面美化', en: 'UI & Theme' },
  { id: 'productivity', zh: '效率工具', en: 'Productivity' },
  { id: 'development', zh: '研发指标', en: 'Development' },
  { id: 'automation', zh: '自动化', en: 'Automation' },
  { id: 'ai', zh: 'AI 增强', en: 'AI' },
];

function labelOf(v: I18nText | string | undefined, lang: Lang): string {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return lang === 'zh' ? v.zh || v.en : v.en || v.zh;
}

export const PluginMarketplacePanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const appearance = useSessionStore((s) => s.appearance);
  const pushToast = useUiStore((s) => s.pushToast);
  const setPluginStudioOpen = useUiStore((s) => s.setPluginStudioOpen);
  const bumpPluginRuntimeRevision = useUiStore((s) => s.bumpPluginRuntimeRevision);
  const pluginRuntimeRevision = useUiStore((s) => s.pluginRuntimeRevision);
  const setPluginDrawer = useUiStore((s) => s.setPluginDrawer);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [marketItems, setMarketItems] = useState<MarketplacePluginItem[]>([]);
  const [installedRecords, setInstalledRecords] = useState<InstalledPluginRecord[]>([]);
  const [configOpenId, setConfigOpenId] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, unknown>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const lastToastRef = useRef<{ message: string; at: number } | null>(null);

  const pushDedupedToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' | 'danger' = 'info') => {
      const now = Date.now();
      const existing = useUiStore.getState().toasts;
      if (
        existing.some((t) => t.message === message) ||
        (lastToastRef.current &&
          lastToastRef.current.message === message &&
          now - lastToastRef.current.at < 2000)
      ) {
        return;
      }
      lastToastRef.current = { message, at: now };
      pushToast(message, tone);
    },
    [pushToast],
  );

  const load = useCallback(() => {
    void api
      .getPluginMarketplace(query, category)
      .then((res) => {
        const items = (res.items ?? []).filter((it) => !String(it.id).startsWith('mcp-'));
        setMarketItems(items);
      })
      .catch(() => setMarketItems([]));

    void api
      .listPlugins()
      .then((res) => {
        const localMachine = res.machines?.find((m) => m.machineId === 'local') ?? res.machines?.[0];
        const recs = ((localMachine?.plugins ?? []) as unknown as InstalledPluginRecord[]).filter(
          (p) => !String(p.id).startsWith('mcp-') && p.id !== 'cua-driver',
        );
        setInstalledRecords(recs);
      })
      .catch(() => setInstalledRecords([]));
  }, [category, query]);

  useEffect(() => {
    load();
  }, [load, pluginRuntimeRevision]);

  const installedById = new Map(installedRecords.map((r) => [r.id, r]));

  const handleInstall = async (pluginId: string) => {
    if (inFlightRef.current.has(pluginId)) return;
    inFlightRef.current.add(pluginId);
    setBusyId(pluginId);
    try {
      await api.installPlugin(pluginId);
      bumpPluginRuntimeRevision();
      load();
      pushDedupedToast(bi('插件已安装并启用', 'Plugin installed & enabled', lang), 'success');
    } catch (err) {
      pushDedupedToast(err instanceof Error ? err.message : bi('安装失败', 'Install failed', lang), 'danger');
    } finally {
      inFlightRef.current.delete(pluginId);
      setBusyId(null);
    }
  };

  const handleToggle = async (pluginId: string, enabled: boolean) => {
    if (inFlightRef.current.has(pluginId)) return;
    inFlightRef.current.add(pluginId);
    setBusyId(pluginId);
    try {
      await api.togglePlugin(pluginId, enabled);
      bumpPluginRuntimeRevision();
      load();
      pushDedupedToast(
        enabled ? bi('插件已启用', 'Plugin enabled', lang) : bi('插件已停用', 'Plugin disabled', lang),
        'info',
      );
    } catch (err) {
      pushDedupedToast(err instanceof Error ? err.message : bi('切换失败', 'Toggle failed', lang), 'danger');
    } finally {
      inFlightRef.current.delete(pluginId);
      setBusyId(null);
    }
  };

  const handleUninstall = async (pluginId: string) => {
    if (inFlightRef.current.has(pluginId)) return;
    inFlightRef.current.add(pluginId);
    setBusyId(pluginId);
    try {
      await api.uninstallPlugin(pluginId);
      bumpPluginRuntimeRevision();
      if (configOpenId === pluginId) setConfigOpenId(null);
      load();
      pushDedupedToast(bi('插件已卸载', 'Plugin uninstalled', lang), 'info');
    } catch (err) {
      pushDedupedToast(err instanceof Error ? err.message : bi('卸载失败', 'Uninstall failed', lang), 'danger');
    } finally {
      inFlightRef.current.delete(pluginId);
      setBusyId(null);
    }
  };

  const handleSaveConfig = async (pluginId: string) => {
    if (inFlightRef.current.has(pluginId)) return;
    inFlightRef.current.add(pluginId);
    setBusyId(pluginId);
    try {
      await api.updatePluginConfig(pluginId, configDraft);
      bumpPluginRuntimeRevision();
      load();
      setConfigOpenId(null);
      pushDedupedToast(bi('插件配置已应用', 'Plugin configuration applied', lang), 'success');
    } catch (err) {
      pushDedupedToast(err instanceof Error ? err.message : bi('保存失败', 'Save failed', lang), 'danger');
    } finally {
      inFlightRef.current.delete(pluginId);
      setBusyId(null);
    }
  };

  const handleOpenUiPanel = async (pluginId: string, title: string) => {
    try {
      const themeParam = appearance === 'dark' ? 'dark' : 'light';
      const ticketRes = await api.issuePluginUiTicket(pluginId);
      const rawUrl =
        ticketRes.uiUrl ||
        `/plugin-ui/${encodeURIComponent(pluginId)}/?ticket=${encodeURIComponent(ticketRes.ticket)}&theme=${themeParam}`;
      setPluginDrawer({
        pluginId,
        title,
        url: api.transport.assetUrl(rawUrl),
      });
    } catch {
      const fallbackUrl = api.transport.assetUrl(`/local/plugins/${encodeURIComponent(pluginId)}/ui`);
      setPluginDrawer({ pluginId, title, url: fallbackUrl });
    }
  };

  // Custom plugins installed that aren't in marketItems
  const customOnly = installedRecords.filter((rec) => !marketItems.some((m) => m.id === rec.id));

  return (
    <div data-testid="plugin-marketplace-panel" className="space-y-4">
      {/* Header & Studio CTA */}
      <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[14px] font-semibold flex items-center gap-2">
              <Blocks className="w-4 h-4 text-[var(--rok-blue-accent)]" />
              <span>{bi('插件扩展与 UI 引擎', 'Unified Plugin Platform', lang)}</span>
            </div>
            <p className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                '支持实时主题变量、声明式 UI 插槽、斜杠命令与自定义插件清单。MCP 与 OAuth 请在连接应用中心管理。',
                'Live CSS theme tokens, declarative UI slots, slash commands & custom manifests. Manage MCP/OAuth in Connectors.',
                lang,
              )}
            </p>
          </div>
          <button
            type="button"
            data-testid="open-plugin-studio-btn"
            onClick={() => setPluginStudioOpen(true)}
            className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{bi('创建自定义插件', 'Plugin Studio', lang)}</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[var(--rok-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="plugin-marketplace-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={bi('搜索官方与自定义插件…', 'Search plugins…', lang)}
              className="w-full h-9 pl-8 pr-3 rounded-[10px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-xs outline-none"
            />
          </div>
          <div className="flex items-center gap-1 overflow-x-auto rok-no-scrollbar">
            {PLUGIN_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                data-testid={`plugin-cat-${c.id}`}
                onClick={() => setCategory(c.id)}
                className={`h-8 px-3 rounded-full text-[11.5px] font-semibold shrink-0 cursor-pointer transition ${
                  category === c.id
                    ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                    : 'bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-secondary)]'
                }`}
              >
                {bi(c.zh, c.en, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active Settings Panel Plugin Slots */}
      <PluginSlotRenderer slot="settings.panel" />

      {/* Custom installed plugins */}
      {customOnly.length > 0 && (
        <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-2.5">
          <div className="text-[12px] font-medium text-[var(--rok-text-muted)] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[var(--rok-blue-accent)]" />
            <span>{bi('自定义插件', 'Custom Plugins', lang)} ({customOnly.length})</span>
          </div>
          <div className="divide-y divide-[var(--rok-border-subtle)]">
            {customOnly.map((rec) => (
              <div
                key={rec.id}
                data-testid={`plugin-card-${rec.id}`}
                className="py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13.5px] font-semibold truncate">
                      {labelOf(rec.nameI18n ?? rec.name, lang)}
                    </span>
                    <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)] font-semibold">
                      {bi('自定义', 'Custom', lang)}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--rok-text-muted)] truncate mt-0.5">
                    {labelOf(rec.descriptionI18n ?? rec.description, lang)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {rec.hasUi && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenUiPanel(rec.id, labelOf(rec.nameI18n ?? rec.name, lang))
                      }
                      className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{bi('面板', 'UI', lang)}</span>
                    </button>
                  )}
                  <RokBotSwitch
                    size="sm"
                    testId={`plugin-toggle-${rec.id}`}
                    disabled={busyId === rec.id}
                    checked={rec.enabled}
                    onChange={(checked) => void handleToggle(rec.id, checked)}
                  />
                  <button
                    type="button"
                    data-testid={`plugin-uninstall-${rec.id}`}
                    disabled={busyId === rec.id}
                    onClick={() => void handleUninstall(rec.id)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Marketplace Catalog Cards */}
      <div className="grid grid-cols-1 gap-2.5">
        {marketItems.length === 0 ? (
          <div className="p-6 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] text-center text-xs text-[var(--rok-text-muted)]">
            {bi('暂无匹配的插件', 'No matching plugins found', lang)}
          </div>
        ) : (
          marketItems.map((item) => {
            const installedRec = installedById.get(item.id);
            const isInstalled = Boolean(item.installed || installedRec);
            const isEnabled = Boolean(installedRec ? installedRec.enabled : item.enabled);
            const title = labelOf(item.name, lang);
            const desc = labelOf(item.description, lang);
            const schema = item.configSchema ?? [];
            const currentConfig = installedRec?.config ?? item.config ?? {};
            const isConfigOpen = configOpenId === item.id;

            return (
              <div
                key={item.id}
                data-testid={`plugin-card-${item.id}`}
                className="p-3.5 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[14px] font-semibold text-[var(--rok-text-primary)]">
                        {title}
                      </span>
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-[var(--rok-text-muted)]">
                        v{item.version}
                      </span>
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]">
                        {item.category}
                      </span>
                      {Object.keys(item.themeTokens ?? {}).length > 0 && (
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)] font-medium">
                          {bi('主题变量', 'Theme Tokens', lang)}
                        </span>
                      )}
                      {(item.slots?.length ?? 0) > 0 && (
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]">
                          {bi(`${item.slots!.length} 个插槽`, `${item.slots!.length} slots`, lang)}
                        </span>
                      )}
                      {(item.slashCommands?.length ?? 0) > 0 && (
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]">
                          {item.slashCommands!.map((s) => s.command).join(', ')}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--rok-text-secondary)] mt-1 leading-relaxed">
                      {desc}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isInstalled ? (
                      <button
                        type="button"
                        data-testid={`plugin-install-${item.id}`}
                        disabled={busyId === item.id}
                        onClick={() => void handleInstall(item.id)}
                        className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {busyId === item.id ? '…' : bi('安装', 'Install', lang)}
                      </button>
                    ) : (
                      <>
                        {item.hasUi && (
                          <button
                            type="button"
                            data-testid={`plugin-open-ui-${item.id}`}
                            onClick={() => void handleOpenUiPanel(item.id, title)}
                            className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{bi('面板', 'UI', lang)}</span>
                          </button>
                        )}
                        {schema.length > 0 && (
                          <button
                            type="button"
                            data-testid={`plugin-config-btn-${item.id}`}
                            onClick={() => {
                              if (isConfigOpen) {
                                setConfigOpenId(null);
                              } else {
                                setConfigDraft({ ...currentConfig });
                                setConfigOpenId(item.id);
                              }
                            }}
                            className="w-7 h-7 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer"
                            title={bi('配置', 'Configure', lang)}
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <RokBotSwitch
                          size="sm"
                          testId={`plugin-toggle-${item.id}`}
                          disabled={busyId === item.id}
                          checked={isEnabled}
                          onChange={(checked) => void handleToggle(item.id, checked)}
                        />
                        <button
                          type="button"
                          data-testid={`plugin-uninstall-${item.id}`}
                          disabled={busyId === item.id}
                          onClick={() => void handleUninstall(item.id)}
                          className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer disabled:opacity-50"
                          title={bi('卸载', 'Uninstall', lang)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isInstalled && isConfigOpen && schema.length > 0 && (
                  <div
                    data-testid={`plugin-config-panel-${item.id}`}
                    className="pt-2.5 border-t border-[var(--rok-border-subtle)] space-y-2.5"
                  >
                    {schema.map((field) => (
                      <div key={field.key} className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-[var(--rok-text-secondary)]">
                          {labelOf(field.label, lang)}
                        </span>
                        {field.type === 'boolean' ? (
                          <RokBotSwitch
                            size="sm"
                            checked={Boolean(configDraft[field.key] ?? field.defaultValue)}
                            onChange={(checked) =>
                              setConfigDraft((prev) => ({ ...prev, [field.key]: checked }))
                            }
                          />
                        ) : field.type === 'select' ? (
                          <select
                            value={String(configDraft[field.key] ?? field.defaultValue ?? '')}
                            onChange={(e) =>
                              setConfigDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-xs outline-none"
                          >
                            {(field.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={String(configDraft[field.key] ?? field.defaultValue ?? '')}
                            onChange={(e) =>
                              setConfigDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                            }
                            className="w-44 h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-xs outline-none"
                          />
                        )}
                      </div>
                    ))}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfigOpenId(null)}
                        className="h-7 px-3 rounded-full bg-[var(--rok-bg-card)] text-xs cursor-pointer"
                      >
                        {bi('取消', 'Cancel', lang)}
                      </button>
                      <button
                        type="button"
                        data-testid={`plugin-config-save-${item.id}`}
                        disabled={busyId === item.id}
                        onClick={() => void handleSaveConfig(item.id)}
                        className="h-7 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
                      >
                        {bi('保存并生效', 'Apply', lang)}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
