import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Laptop,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { LocalToolPermission, PluginSummary, QuickPhrase, SuggestionsSettings } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, type ComputerNodeInfo } from '@/transport';
import { getDesktopBridge } from '@/transport/desktop-bridge';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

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
            onChange={(e) =>
              void updateHostSettings({
                localToolPermission: e.target.value as LocalToolPermission,
              })
            }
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
    </div>
  );
};

export const ConnectorsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const cuaStatus = useUiStore((s) => s.cuaStatus);
  const setCuaStatus = useUiStore((s) => s.setCuaStatus);
  const [plugins, setPlugins] = useState<Array<{ machineId: string; plugin: PluginSummary }>>([]);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketItems, setMarketItems] = useState<Array<Record<string, unknown>>>([]);
  const [connectors, setConnectors] = useState<unknown[]>([]);
  const bridge = getDesktopBridge();

  const load = () => {
    void api
      .listPlugins()
      .then((res) => {
        const list: Array<{ machineId: string; plugin: PluginSummary }> = [];
        for (const m of res.machines ?? []) {
          for (const p of m.plugins ?? []) list.push({ machineId: m.machineId, plugin: p });
        }
        setPlugins(list);
      })
      .catch(() => setPlugins([]));
    void api
      .listConnectors()
      .then((c) => setConnectors(Array.isArray(c) ? c : []))
      .catch(() => setConnectors([]));
  };

  useEffect(load, []);

  const searchMarket = () => {
    void api
      .searchMarketplace(marketQuery)
      .then((r) => setMarketItems(r.items ?? []))
      .catch(() => setMarketItems([]));
  };

  return (
    <div data-testid="settings-panel-connectors" className="space-y-4">
      {/* Featured CUA Driver & Full Connectors Center launcher */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-bold flex items-center gap-2">
              <span>{bi('CUA 图形驱动 (cua-driver)', 'CUA GUI Driver (cua-driver)', lang)}</span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--rok-success)]/12 text-[var(--rok-success)] font-semibold">
                {bi('默认已开启', 'Default On', lang)}
              </span>
            </div>
            <div className="text-xs text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                '本地屏幕采集、UI 树与键鼠驱动，支持 CmdOrCtrl+Shift+. 一键急停',
                'Native screen, UI tree & input driver with CmdOrCtrl+Shift+. emergency stop',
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
            {bi('打开连接应用中心 (25+ 应用 / CUA 调试)', 'Open Connectors Center', lang)}
          </button>
        </div>
      </div>

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('已安装插件', 'Installed Plugins', lang)} ({plugins.length})
        </div>
        {plugins.length === 0 ? (
          <div className="text-xs text-[var(--rok-text-muted)]">
            {bi('暂无已安装插件', 'No plugins installed', lang)}
          </div>
        ) : (
          <div className="divide-y divide-[var(--rok-border)]">
            {plugins.map(({ machineId, plugin }) => (
              <div key={`${machineId}-${plugin.id}`} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{plugin.name}</div>
                  <div className="text-xs text-[var(--rok-text-muted)] truncate">
                    {plugin.description} · v{plugin.version}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <RokBotSwitch
                    size="sm"
                    checked={plugin.enabled}
                    onChange={(checked) =>
                      void api.togglePlugin(plugin.id, checked, machineId).then(load)
                    }
                  />
                  <button
                    type="button"
                    onClick={() => void api.uninstallPlugin(plugin.id, machineId).then(load)}
                    className="text-[var(--rok-danger)] p-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Marketplace search */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('插件市场', 'Plugin Marketplace', lang)}
        </div>
        <div className="flex gap-2">
          <input
            type="search"
            value={marketQuery}
            onChange={(e) => setMarketQuery(e.target.value)}
            placeholder={bi('搜索插件…', 'Search plugins…', lang)}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <button
            type="button"
            onClick={searchMarket}
            className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{bi('搜索', 'Search', lang)}</span>
          </button>
        </div>
        {marketItems.map((item, i) => {
          const id = String(item.id ?? i);
          const name = String(item.name ?? id);
          return (
            <div key={id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
              <div className="min-w-0">
                <div className="font-semibold truncate">{name}</div>
                <div className="text-[var(--rok-text-muted)] truncate">
                  {String(item.description ?? '')}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void api
                    .installPlugin(id)
                    .then(() => {
                      pushToast(bi('安装成功', 'Installed', lang), 'success');
                      load();
                    })
                    .catch((err) => pushToast(err instanceof Error ? err.message : 'Install failed', 'danger'))
                }
                className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] font-semibold cursor-pointer"
              >
                {bi('安装', 'Install', lang)}
              </button>
            </div>
          );
        })}
      </div>

      {/* Connectors */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          <Plug className="w-3.5 h-3.5" />
          <span>{bi('MCP 连接器', 'MCP Connectors', lang)}</span>
        </div>
        {connectors.length === 0 ? (
          <div className="text-xs text-[var(--rok-text-muted)]">
            {bi('暂无外部连接器', 'No connectors configured', lang)}
          </div>
        ) : (
          <pre className="text-xs font-mono bg-[var(--rok-bg-surface-2)] p-2 rounded-lg overflow-x-auto">
            {JSON.stringify(connectors, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
};

export const SuggestionsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [settings, setSettings] = useState<SuggestionsSettings | null>(null);
  const [newPhrase, setNewPhrase] = useState('');

  const load = () => {
    void api.getSuggestionsSettings().then(setSettings).catch(() => setSettings(null));
  };
  useEffect(load, []);

  const phrases: QuickPhrase[] = settings?.quickPhrases ?? [];

  return (
    <div data-testid="settings-panel-suggestions" className="space-y-4">
      {settings && (
        <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
          {[
            { key: 'enabled' as const, zh: '启用输入建议', en: 'Enable suggestions' },
            { key: 'aiEnabled' as const, zh: 'AI 智能建议', en: 'AI suggestions' },
            { key: 'completionEnabled' as const, zh: '行内补全提示', en: 'Inline completion' },
            { key: 'learningEnabled' as const, zh: '输入习惯学习', en: 'Habit learning' },
          ].map((row) => (
            <div key={row.key} className="flex items-center justify-between text-sm">
              <span>{bi(row.zh, row.en, lang)}</span>
              <RokBotSwitch
                checked={Boolean(settings[row.key])}
                onChange={(checked) =>
                  void api
                    .updateSuggestionsSettings({ [row.key]: checked })
                    .then(setSettings)
                }
              />
            </div>
          ))}
        </div>
      )}

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('常用短语', 'Quick Phrases', lang)}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newPhrase}
            onChange={(e) => setNewPhrase(e.target.value)}
            placeholder={bi('新增常用语…', 'Add a quick phrase…', lang)}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (!newPhrase.trim()) return;
              void api.addQuickPhrase(newPhrase.trim()).then(() => {
                setNewPhrase('');
                load();
              });
            }}
            className="h-9 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{bi('添加', 'Add', lang)}</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--rok-border)]">
          {phrases.map((p) => (
            <div key={p.id} className="py-2 flex items-center justify-between text-sm">
              <span>{p.text}</span>
              <button
                type="button"
                onClick={() => void api.deleteQuickPhrase(p.id).then(load)}
                className="text-[var(--rok-danger)] p-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            void api
              .clearSuggestionHabits()
              .then(() => pushToast(bi('已清除习惯记录', 'Habits cleared', lang), 'success'))
          }
          className="h-8 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
        >
          {bi('清除输入习惯记录', 'Clear learned habits', lang)}
        </button>
      </div>
    </div>
  );
};

export const ProactiveSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);

  useEffect(() => {
    void api.getProactiveSettings().then(setSettings).catch(() => undefined);
    void api.getProactiveHistory(20).then((r) => setHistory(r.items ?? [])).catch(() => undefined);
  }, []);

  return (
    <div data-testid="settings-panel-proactive" className="space-y-4">
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="w-4 h-4 text-[var(--rok-blue-accent)]" />
            <span>{bi('主动互动', 'Proactive interaction', lang)}</span>
          </div>
          <RokBotSwitch
            checked={Boolean(settings.enabled)}
            onChange={(checked) =>
              void api
                .updateProactiveSettings({ enabled: checked })
                .then(setSettings)
            }
          />
        </div>
        <p className="text-xs text-[var(--rok-text-muted)]">
          {bi('允许 Bot 在合适时机主动总结进展或发起提醒。', 'Allows Bots to proactively check in or summarize updates.', lang)}
        </p>
      </div>

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('最近触发记录', 'Recent History', lang)}
        </div>
        {history.length === 0 ? (
          <div className="text-xs text-[var(--rok-text-muted)]">
            {bi('暂无记录', 'No proactive triggers yet', lang)}
          </div>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="text-xs py-1 border-b border-[var(--rok-border)] last:border-0">
              {JSON.stringify(item)}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const ComputersSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const [computers, setComputers] = useState<ComputerNodeInfo[]>([]);
  const [codexInfo, setCodexInfo] = useState<{ available: boolean; path?: string; version?: string } | null>(null);

  useEffect(() => {
    void api.getComputers().then((r) => setComputers(r.computers ?? [])).catch(() => undefined);
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.codex.status().then(setCodexInfo).catch(() => undefined);
    }
  }, []);

  return (
    <div data-testid="settings-panel-computers" className="space-y-4">
      {codexInfo && (
        <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-4 h-4 text-[var(--rok-blue-accent)]" />
            <div>
              <div className="text-sm font-semibold">{bi('本机 Codex 执行环境', 'Desktop Local Codex', lang)}</div>
              <div className="text-xs text-[var(--rok-text-muted)]">
                {codexInfo.available ? `${codexInfo.path ?? ''} ${codexInfo.version ?? ''}` : bi('未检测到', 'Not detected', lang)}
              </div>
            </div>
          </div>
          <span className={`text-xs font-semibold ${codexInfo.available ? 'text-[var(--rok-success)]' : 'text-[var(--rok-text-muted)]'}`}>
            {codexInfo.available ? bi('就绪', 'Ready', lang) : bi('不可用', 'Unavailable', lang)}
          </span>
        </div>
      )}

      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('已连接电脑与执行节点', 'Computers & Execution Nodes', lang)}
        </div>
        {computers.length === 0 ? (
          <div className="text-xs text-[var(--rok-text-muted)]">
            {bi('暂无已注册节点', 'No execution nodes registered', lang)}
          </div>
        ) : (
          computers.map((c) => (
            <div key={c.id} className="py-2 flex items-center justify-between border-b border-[var(--rok-border)] last:border-0">
              <div className="flex items-center gap-2.5">
                <HardDrive className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                <div>
                  <div className="text-sm font-medium">{c.label}</div>
                  <div className="text-xs text-[var(--rok-text-muted)]">{c.platform}</div>
                </div>
              </div>
              <span className={`text-xs font-semibold ${c.connected ? 'text-[var(--rok-success)]' : 'text-[var(--rok-text-muted)]'}`}>
                {c.connected ? bi('在线', 'Online', lang) : bi('离线', 'Offline', lang)}
              </span>
            </div>
          ))
        )}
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

  useEffect(() => {
    void api.getHostStatus().then(setHostStatus).catch(() => undefined);
  }, []);

  const runPing = async () => {
    try {
      const r = await api.speedtestPing();
      setRttMs(r.rttMs);
    } catch {
      pushToast(bi('测速失败', 'Speedtest failed', lang), 'danger');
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
          onClick={() => {
            cache?.clearAll();
            pushToast(bi('本地缓存已清除', 'Local cache cleared', lang), 'success');
          }}
          className="h-9 px-4 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold text-[var(--rok-danger)] cursor-pointer"
        >
          {bi('清除本地缓存', 'Clear local cache', lang)}
        </button>
      </div>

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
  const [desktopVersion, setDesktopVersion] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<string | null>(null);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (bridge) {
      void bridge.app.info().then((i) => setDesktopVersion(i.version)).catch(() => undefined);
    }
  }, []);

  const checkUpdates = async () => {
    const bridge = getDesktopBridge();
    if (bridge) {
      const res = await bridge.app.checkForUpdates();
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

  return (
    <div data-testid="settings-panel-about" className="space-y-4">
      <div className="p-6 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex flex-col items-center text-center">
        <RokBotLivingLogo state="idle" size={64} className="mb-3" />
        <div className="text-[18px] font-bold">RokBot</div>
        <div className="text-xs text-[var(--rok-text-muted)] mt-1">
          Web UI 0.1.0 {desktopVersion ? `· Desktop ${desktopVersion}` : ''}{' '}
          {hostVersion ? `· Host ${hostVersion}` : ''}
        </div>
        <p className="text-xs text-[var(--rok-text-secondary)] mt-3 max-w-sm">
          {bi(
            'Cleanroom 多端原生工作区 · Apache-2.0 开源协议',
            'Cleanroom multi-platform workspace · Apache-2.0 License',
            lang,
          )}
        </p>

        <button
          type="button"
          onClick={() => void checkUpdates()}
          className="mt-4 h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{bi('检查更新', 'Check for updates', lang)}</span>
        </button>

        {updateInfo && (
          <div className="mt-3 text-xs text-[var(--rok-text-secondary)] flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--rok-success)]" />
            <span>{updateInfo}</span>
          </div>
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
