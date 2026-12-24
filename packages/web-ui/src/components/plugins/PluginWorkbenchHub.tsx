import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Coffee,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Terminal,
  X,
} from 'lucide-react';
import { RokBotSelect } from '@/components/common/RokBotSelect';
import { CodingWorkbenchView } from '@/components/coding-workbench';
import { bi, type Lang } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  type AgyLanPortItem,
  type AgyMachineInfo,
  type I18nText,
  type PluginWorkbenchTabItem,
} from '@/transport';
import { resolvePluginPanelUrl, usePluginRuntime } from './PluginSlotRenderer';

function tI18n(text: I18nText | string | undefined, lang: Lang): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  return bi(text.zh || text.en, text.en || text.zh, lang);
}

const DEFAULT_FALLBACK_TABS: PluginWorkbenchTabItem[] = [
  {
    id: 'agy-remote',
    pluginId: 'agy-remote',
    title: { zh: 'Antigravity 远程', en: 'Antigravity Remote' },
    icon: 'monitor',
    renderMode: 'iframe',
    uiPath: '/plugins/agy-remote/',
    keepAlive: true,
    order: 10,
  },
  {
    id: 'coding-workbench',
    pluginId: 'coding-workbench',
    title: { zh: 'Codex / Claude 工作台', en: 'Coding Workbench' },
    icon: 'terminal',
    renderMode: 'native-component',
    componentId: 'coding-workbench',
    keepAlive: true,
    order: 20,
  },
  {
    id: 'agy-lan-ports',
    pluginId: 'agy-remote',
    title: { zh: '本地端口预览', en: 'Local Port Preview' },
    icon: 'globe',
    renderMode: 'ports-grid',
    keepAlive: true,
    order: 30,
  },
];

function renderTabIcon(icon?: string): React.ReactNode {
  switch (icon) {
    case 'terminal':
      return <Terminal className="w-3.5 h-3.5" />;
    case 'globe':
      return <Globe className="w-3.5 h-3.5" />;
    default:
      return <Monitor className="w-3.5 h-3.5" />;
  }
}

interface IframeTabPaneProps {
  tab: PluginWorkbenchTabItem;
  active: boolean;
  machineId?: string;
  conversationId?: string;
  appearance: 'light' | 'dark' | 'system' | 'auto';
  lang: Lang;
  reloadNonce: number;
}

const WorkbenchIframePane: React.FC<IframeTabPaneProps> = ({
  tab,
  active,
  machineId,
  conversationId,
  appearance,
  lang,
  reloadNonce,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const effectiveTheme = appearance === 'dark' ? 'dark' : 'light';
  const themeRef = useRef(effectiveTheme);
  const langRef = useRef(lang);
  themeRef.current = effectiveTheme;
  langRef.current = lang;

  const loadUrl = useCallback(async () => {
    setLoading(true);
    const basePath = tab.uiPath || `/plugins/${encodeURIComponent(tab.pluginId)}/`;
    const subPath =
      tab.pluginId === 'agy-remote' && conversationId
        ? `${basePath.replace(/\/+$/, '')}/c/${encodeURIComponent(conversationId)}`
        : basePath;
    const params = new URLSearchParams();
    params.set('theme', themeRef.current);
    params.set('lang', langRef.current === 'en' ? 'en' : 'zh');
    if (machineId) params.set('machine', machineId);

    try {
      const ticketRes = await api.issuePluginUiTicket(tab.pluginId);
      if (ticketRes.ticket) params.set('ticket', ticketRes.ticket);
      const rawUrl = `${subPath}${subPath.includes('?') ? '&' : '?'}${params.toString()}`;
      setResolvedUrl(await resolvePluginPanelUrl(rawUrl));
    } catch {
      const rawUrl = `${subPath}${subPath.includes('?') ? '&' : '?'}${params.toString()}`;
      setResolvedUrl(await resolvePluginPanelUrl(rawUrl));
    }
  }, [conversationId, machineId, tab.pluginId, tab.uiPath]);

  useEffect(() => {
    void loadUrl();
  }, [loadUrl, reloadNonce]);

  // Live theme + language sync without reloading the iframe
  useEffect(() => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'rokbot:theme',
          theme: effectiveTheme,
          lang: lang === 'en' ? 'en' : 'zh',
        },
        '*',
      );
    } catch {
      // ignore cross-origin postMessage restrictions
    }
  }, [effectiveTheme, lang]);

  return (
    <div
      data-testid={`workbench-pane-${tab.id}`}
      className={`relative w-full h-full ${active ? 'block' : 'hidden'}`}
    >
      {loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--rok-bg-paper)]/85 pointer-events-none">
          <div className="flex items-center gap-2 text-[13px] text-[var(--rok-text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--rok-blue-accent)]" />
            <span>{bi('正在加载工作台…', 'Loading workbench…', lang)}</span>
          </div>
        </div>
      )}
      {resolvedUrl && (
        <iframe
          ref={iframeRef}
          src={resolvedUrl}
          title={tI18n(tab.title, lang)}
          onLoad={() => {
            setLoading(false);
            try {
              iframeRef.current?.contentWindow?.postMessage(
                {
                  type: 'rokbot:theme',
                  theme: effectiveTheme,
                  lang: lang === 'en' ? 'en' : 'zh',
                },
                '*',
              );
            } catch {
              // ignore
            }
          }}
          className="w-full h-full border-0 bg-[var(--rok-bg-paper)]"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads allow-modals"
        />
      )}
    </div>
  );
};

interface PortsGridPaneProps {
  active: boolean;
  machineId?: string;
  lang: Lang;
  reloadNonce: number;
  onOpenPort: (port: AgyLanPortItem) => void;
}

const WorkbenchPortsGridPane: React.FC<PortsGridPaneProps> = ({
  active,
  machineId,
  lang,
  reloadNonce,
  onOpenPort,
}) => {
  const [ports, setPorts] = useState<AgyLanPortItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    void api
      .getAgyLanPorts(machineId)
      .then((list) => {
        if (!cancelled) setPorts(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, machineId, reloadNonce]);

  return (
    <div
      data-testid="workbench-pane-agy-lan-ports"
      className={`w-full h-full overflow-y-auto p-6 bg-[var(--rok-bg-paper)] ${active ? 'block' : 'hidden'}`}
    >
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[16px] font-bold text-[var(--rok-text-primary)]">
              {bi('本地开发端口预览', 'Local Dev Port Preview', lang)}
            </h3>
            <p className="text-[12.5px] text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                '通过 RokBot 安全隧道直接访问目标电脑上的本地 Web 服务',
                'Preview local web services on the target machine over the RokBot tunnel',
                lang,
              )}
            </p>
          </div>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[var(--rok-text-muted)]" />}
        </div>

        {ports.length === 0 ? (
          <div className="rounded-[18px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] p-10 text-center text-[13px] text-[var(--rok-text-muted)]">
            {loading
              ? bi('正在扫描本地端口…', 'Scanning local ports…', lang)
              : bi('暂未检测到运行中的本地 Web 服务', 'No running local web services detected', lang)}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {ports.map((p) => (
              <button
                key={p.port}
                type="button"
                onClick={() => onOpenPort(p)}
                className="p-4 rounded-[16px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] hover:border-[var(--rok-blue-accent)]/50 text-left transition cursor-pointer flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[15px] font-bold font-mono text-[var(--rok-text-primary)]">
                    :{p.port}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--rok-text-muted)]" />
                </div>
                <div className="text-[13px] font-medium text-[var(--rok-text-secondary)] truncate">
                  {p.title || p.process || bi('本地服务', 'Local Service', lang)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const PluginWorkbenchHub: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const appearance = useSessionStore((s) => s.appearance);
  const workspaceMode = useUiStore((s) => s.workspaceMode);
  const activeTabId = useUiStore((s) => s.activeWorkbenchTabId);
  const mountedTabs = useUiStore((s) => s.mountedWorkbenchTabs);
  const workbenchParams = useUiStore((s) => s.workbenchParams);
  const openWorkbenchTab = useUiStore((s) => s.openWorkbenchTab);
  const closeWorkbench = useUiStore((s) => s.closeWorkbench);
  const pushToast = useUiStore((s) => s.pushToast);

  const { runtime } = usePluginRuntime();
  const [machines, setMachines] = useState<AgyMachineInfo[]>([]);
  const [selectedMachineId, setSelectedMachineId] = useState<string>('');
  const [reloadCounter, setReloadCounter] = useState<Record<string, number>>({});
  const [caffeinateBusy, setCaffeinateBusy] = useState(false);

  const tabs = useMemo(() => {
    const raw = runtime?.workbenchTabs;
    if (Array.isArray(raw) && raw.length > 0) {
      return [...raw].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
    }
    return DEFAULT_FALLBACK_TABS;
  }, [runtime?.workbenchTabs]);

  const effectiveActiveTabId = useMemo(() => {
    if (activeTabId && tabs.some((t) => t.id === activeTabId)) return activeTabId;
    return tabs[0]?.id ?? 'agy-remote';
  }, [activeTabId, tabs]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === effectiveActiveTabId) ?? tabs[0],
    [effectiveActiveTabId, tabs],
  );

  useEffect(() => {
    if (workspaceMode !== 'workbench') return;
    void api.listAgyMachines().then((list) => {
      setMachines(list);
      const paramMachine = workbenchParams[effectiveActiveTabId]?.machineId;
      if (paramMachine) {
        setSelectedMachineId(paramMachine);
      } else if (!selectedMachineId && list.length > 0) {
        setSelectedMachineId(list[0]!.machineId);
      }
    });
  }, [effectiveActiveTabId, selectedMachineId, workbenchParams, workspaceMode]);

  const activeMachine = useMemo(
    () => machines.find((m) => m.machineId === selectedMachineId) ?? machines[0] ?? null,
    [machines, selectedMachineId],
  );

  // Sync deep-link / handoff machineId when it changes
  useEffect(() => {
    const pm = workbenchParams[effectiveActiveTabId]?.machineId;
    if (pm && pm !== selectedMachineId) {
      setSelectedMachineId(pm);
    }
  }, [effectiveActiveTabId, selectedMachineId, workbenchParams]);

  const handleToggleCaffeinate = async () => {
    if (caffeinateBusy) return;
    setCaffeinateBusy(true);
    try {
      const next = !(activeMachine?.caffeinate?.enabled ?? false);
      const res = await api.executePluginAction('agy-remote', {
        actionId: 'caffeinate',
        payload: {
          enabled: next,
          ...(activeMachine?.machineId ? { machineId: activeMachine.machineId } : {}),
        },
      });
      const enabled = Boolean((res.data as { enabled?: boolean } | undefined)?.enabled ?? next);
      setMachines((prev) =>
        prev.map((m) =>
          m.machineId === activeMachine?.machineId
            ? { ...m, caffeinate: { ...(m.caffeinate ?? { pid: null, since: null }), enabled } }
            : m,
        ),
      );
      pushToast(
        enabled
          ? bi('已开启防休眠', 'Keep-awake enabled', lang)
          : bi('已关闭防休眠', 'Keep-awake disabled', lang),
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('切换防休眠失败', 'Failed to toggle keep-awake', lang), 'danger');
    } finally {
      setCaffeinateBusy(false);
    }
  };

  const handleReloadActive = () => {
    if (!activeTab) return;
    setReloadCounter((prev) => ({ ...prev, [activeTab.id]: (prev[activeTab.id] ?? 0) + 1 }));
  };

  const handleOpenExternal = async () => {
    if (!activeTab || activeTab.renderMode !== 'iframe') return;
    const basePath = activeTab.uiPath || `/plugins/${encodeURIComponent(activeTab.pluginId)}/`;
    try {
      const ticketRes = await api.issuePluginUiTicket(activeTab.pluginId);
      const rawUrl = ticketRes.ticket
        ? `${basePath}${basePath.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(ticketRes.ticket)}`
        : basePath;
      const url = await resolvePluginPanelUrl(rawUrl);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      const url = await resolvePluginPanelUrl(basePath);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const isVisible = workspaceMode === 'workbench';
  const hasAnyMounted = mountedTabs.length > 0 || isVisible;
  if (!hasAnyMounted) return null;

  const mountedSet = new Set(mountedTabs);
  if (isVisible && effectiveActiveTabId) mountedSet.add(effectiveActiveTabId);

  const showAgyControls = activeTab?.pluginId === 'agy-remote';

  return (
    <div
      data-testid="plugin-workbench-hub"
      aria-hidden={!isVisible || undefined}
      className={`flex-1 min-w-0 h-full flex flex-col bg-[var(--rok-bg-paper)] ${
        isVisible ? 'flex' : 'hidden'
      }`}
    >
      {/* Persistent workbench header */}
      <header className="rok-titlebar-drag h-12 px-3 border-b border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]/90 flex items-center justify-between gap-2 shrink-0">
        <div className="rok-titlebar-no-drag flex items-center gap-1 min-w-0 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const active = tab.id === effectiveActiveTabId;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`workbench-tab-${tab.id}`}
                onClick={() => openWorkbenchTab(tab.id)}
                className={`h-8 px-3 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition shrink-0 ${
                  active
                    ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] shadow-xs'
                    : 'text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)] hover:text-[var(--rok-text-primary)]'
                }`}
              >
                {renderTabIcon(tab.icon)}
                <span>{tI18n(tab.title, lang)}</span>
              </button>
            );
          })}
        </div>

        <div className="rok-titlebar-no-drag flex items-center gap-1.5 shrink-0">
          {showAgyControls && machines.length > 0 && (
            <RokBotSelect
              size="pill"
              testId="workbench-machine-select"
              value={selectedMachineId || machines[0]?.machineId || ''}
              options={machines.map((m) => ({
                value: m.machineId,
                label: `${m.hubOnline ? '● ' : '○ '}${m.label}`,
              }))}
              onChange={(val) => setSelectedMachineId(val)}
            />
          )}
          {showAgyControls && (
            <button
              type="button"
              data-testid="workbench-caffeinate-btn"
              disabled={caffeinateBusy}
              onClick={() => void handleToggleCaffeinate()}
              title={bi('防休眠', 'Keep awake', lang)}
              className={`h-8 px-2.5 rounded-full border text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer transition ${
                activeMachine?.caffeinate?.enabled
                  ? 'border-amber-500/40 bg-amber-500/12 text-amber-600 dark:text-amber-400'
                  : 'border-[var(--rok-border)] bg-[var(--rok-bg-paper)] text-[var(--rok-text-secondary)] hover:bg-[var(--rok-bg-surface-2)]'
              }`}
            >
              <Coffee className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{bi('防休眠', 'Awake', lang)}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="workbench-reload-btn"
            onClick={handleReloadActive}
            aria-label={bi('刷新', 'Reload', lang)}
            title={bi('刷新', 'Reload', lang)}
            className="w-8 h-8 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-paper)] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {activeTab?.renderMode === 'iframe' && (
            <button
              type="button"
              data-testid="workbench-external-btn"
              onClick={() => void handleOpenExternal()}
              aria-label={bi('在浏览器打开', 'Open externally', lang)}
              title={bi('在浏览器打开', 'Open externally', lang)}
              className="w-8 h-8 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-paper)] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)] cursor-pointer transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            data-testid="workbench-close-btn"
            onClick={closeWorkbench}
            aria-label={bi('返回聊天', 'Back to chat', lang)}
            title={bi('返回聊天', 'Back to chat', lang)}
            className="h-8 px-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-paper)] hover:bg-[var(--rok-bg-surface-2)] text-[12px] font-medium inline-flex items-center gap-1 text-[var(--rok-text-secondary)] cursor-pointer transition"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{bi('聊天', 'Chat', lang)}</span>
          </button>
        </div>
      </header>

      {/* Keep-alive tab content */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {tabs.map((tab) => {
          if (!mountedSet.has(tab.id)) return null;
          const active = isVisible && tab.id === effectiveActiveTabId;
          const params = workbenchParams[tab.id];
          const nonce = reloadCounter[tab.id] ?? 0;

          if (tab.renderMode === 'native-component' && tab.componentId === 'coding-workbench') {
            return (
              <div
                key={tab.id}
                data-testid={`workbench-pane-${tab.id}`}
                className={`w-full h-full overflow-hidden p-3 sm:p-4 bg-[var(--rok-bg-paper)] ${
                  active ? 'block' : 'hidden'
                }`}
              >
                <CodingWorkbenchView
                  initialPrompt={params?.prompt}
                  initialPromptNonce={params?.promptNonce}
                />
              </div>
            );
          }

          if (tab.renderMode === 'ports-grid') {
            return (
              <WorkbenchPortsGridPane
                key={tab.id}
                active={active}
                machineId={selectedMachineId || params?.machineId}
                lang={lang}
                reloadNonce={nonce}
                onOpenPort={(p) => {
                  const targetUrl = `/plugins/agy-remote/__lan/${p.port}/`;
                  void resolvePluginPanelUrl(targetUrl).then((url) => {
                    if (url) window.open(url, '_blank', 'noopener,noreferrer');
                  });
                }}
              />
            );
          }

          return (
            <WorkbenchIframePane
              key={tab.id}
              tab={tab}
              active={active}
              machineId={selectedMachineId || params?.machineId}
              conversationId={params?.conversationId}
              appearance={appearance}
              lang={lang}
              reloadNonce={nonce}
            />
          );
        })}
      </div>
    </div>
  );
};
