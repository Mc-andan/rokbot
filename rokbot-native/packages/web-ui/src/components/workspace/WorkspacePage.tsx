import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { bi, formatBytes } from '@/lib/i18n';
import { useChatStore } from '@/stores/chat-store';
import { useOutboxStore } from '@/stores/outbox-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { startRealtimeSync, stopRealtimeSync } from '@/stores/sse-coordinator';
import { useUiStore, type SettingsAnchor } from '@/stores/ui-store';
import { api } from '@/transport';
import { getDesktopBridge } from '@/transport/desktop-bridge';
import { ChatPane } from '@/components/chat/ChatPane';
import { LightboxModal } from '@/components/chat/LightboxModal';
import { AccountSwitcherModal } from '@/components/common/AccountSwitcherModal';
import { isOnboardingCompleted, OnboardingTour } from '@/components/common/OnboardingTour';
import { BotDetailPanel } from '@/components/detail/BotDetailPanel';
import { PluginSandboxedDrawer } from '@/components/plugins/PluginSlotRenderer';
import { NewBotDialog } from './NewBotDialog';
import { NewGroupDialog } from './NewGroupDialog';
import { NotificationsDrawer } from './NotificationsDrawer';
import { SearchDialog } from './SearchDialog';
import { Sidebar } from './Sidebar';

const LazySettingsModal = lazy(() =>
  import('@/components/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const LazyCloudComputerModal = lazy(() =>
  import('@/components/computer/CloudComputerModal').then((m) => ({
    default: m.CloudComputerModal,
  })),
);
const LazyConnectorsModal = lazy(() =>
  import('./ConnectorsModal').then((m) => ({ default: m.ConnectorsModal })),
);
const LazyPluginStudioModal = lazy(() =>
  import('@/components/plugins/PluginStudioModal').then((m) => ({ default: m.PluginStudioModal })),
);

function mapDeepLinkAnchor(anchor: string): SettingsAnchor {
  const a = anchor.toLowerCase();
  if (a.includes('usage') || a === 'billing' || a === 'plan') return 'usage';
  if (a.includes('model')) return 'models';
  if (a.includes('suggestion')) return 'suggestions';
  if (a.includes('proactive')) return 'proactive';
  if (a.includes('migrate')) return 'migrate';
  if (a.includes('update')) return 'updates';
  if (a === 'about') return 'about';
  if (a.includes('computer') || a.includes('desktop') || a.includes('execution')) return 'computers';
  if (a.includes('plugin') || a.includes('connector')) return 'connectors';
  if (a.includes('review')) return 'autoreview';
  if (a.includes('appearance') || a.includes('notification') || a.includes('sound')) return 'appearance';
  if (a.includes('diagnostic')) return 'diagnostics';
  return 'account';
}

function useWindowWidth(): number {
  const [w, setW] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  useEffect(() => {
    const onResize = () => setW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return w;
}

export const WorkspacePage: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const boxDiskPressure = useSessionStore((s) => s.boxDiskPressure);
  const trays = useSessionStore((s) => s.trays);
  const dismissTray = useSessionStore((s) => s.dismissTray);
  const refreshHostContext = useSessionStore((s) => s.refreshHostContext);
  const cache = useSessionStore((s) => s.cache);
  const botColorInChatEnabled = useSessionStore(
    (s) => Boolean(s.hostSettings.botColorInChatEnabled),
  );

  const agents = useRosterStore((s) => s.agents);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const selectAgent = useRosterStore((s) => s.selectAgent);
  const hydrateFromCache = useRosterStore((s) => s.hydrateFromCache);
  const loadAgents = useRosterStore((s) => s.loadAgents);

  const mobileView = useUiStore((s) => s.mobileView);
  const rightPanelOpen = useUiStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const toggleRightPanel = useUiStore((s) => s.toggleRightPanel);
  const sidebarWidth = useUiStore((s) => s.sidebarWidth);
  const setSidebarWidth = useUiStore((s) => s.setSidebarWidth);
  const openSettings = useUiStore((s) => s.openSettings);
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const connectorsOpen = useUiStore((s) => s.connectorsOpen);
  const computerModal = useUiStore((s) => s.computerModal);
  const pluginStudioOpen = useUiStore((s) => s.pluginStudioOpen);
  const setOnboardingOpen = useUiStore((s) => s.setOnboardingOpen);
  const setNewBotOpen = useUiStore((s) => s.setNewBotOpen);
  const setNewGroupOpen = useUiStore((s) => s.setNewGroupOpen);
  const setSearchOpen = useUiStore((s) => s.setSearchOpen);
  const authenticated = useSessionStore((s) => s.authenticated);
  const activeAccount = useSessionStore((s) => s.activeAccount);

  // Auto-show skippable 4-step OnboardingTour once per account/browser
  useEffect(() => {
    if (authenticated && activeAccount && !isOnboardingCompleted(activeAccount.id)) {
      setOnboardingOpen(true);
    }
  }, [authenticated, activeAccount, setOnboardingOpen]);

  const width = useWindowWidth();
  const isCompact = width < 600;
  const isExpanded = width >= 1024;

  // Persist right panel state
  useEffect(() => {
    cache?.writeRightPanelOpen(rightPanelOpen);
  }, [cache, rightPanelOpen]);

  // Inform desktop bridge which agent is actively viewed for NotificationDecider suppression
  useEffect(() => {
    const winBridge = (
      typeof window !== 'undefined'
        ? (window.rokbot?.window as
            | { setViewingAgent?: (id: string | null) => void | Promise<void> }
            | undefined)
        : undefined
    );
    try {
      void winBridge?.setViewingAgent?.(selectedAgentId ?? null);
    } catch {
      // ignore
    }
  }, [selectedAgentId]);

  // Initial load + SSE realtime sync
  useEffect(() => {
    hydrateFromCache();
    useOutboxStore.getState().hydrate();
    void Promise.all([refreshHostContext(), loadAgents()]);
    const unsubSse = startRealtimeSync();

    const onVisibility = () => {
      if (typeof document !== 'undefined') {
        void api.setWindowFocused(!document.hidden).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      unsubSse();
      stopRealtimeSync();
    };
  }, [hydrateFromCache, loadAgents, refreshHostContext]);

  // Desktop bridge deep links, menu commands, and window focus
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const unsubDeep = bridge.navigation.onDeepLink((link) => {
      if (link.kind === 'agent') {
        selectAgent(link.agentId);
      } else if (link.kind === 'settings') {
        openSettings(mapDeepLinkAnchor(link.anchor));
      }
    });

    const unsubMenu = bridge.navigation.onMenuCommand((cmd) => {
      if (cmd === 'new-bot') setNewBotOpen(true);
      else if (cmd === 'new-group') setNewGroupOpen(true);
      else if (cmd === 'search') setSearchOpen(true);
      else if (cmd === 'settings') openSettings('account');
      else if (cmd === 'toggle-right-panel') toggleRightPanel();
      else if (cmd === 'cua-emergency-stop') {
        useUiStore
          .getState()
          .pushToast(bi('CUA 已紧急停止', 'CUA emergency stop triggered', lang), 'warning');
      } else if (cmd === 'stop-run' && selectedAgentId) {
        void useChatStore.getState().interruptRun(selectedAgentId);
      } else if (cmd === 'prev-chat' || cmd === 'next-chat') {
        const list = useRosterStore.getState().agents.filter((a) => !a.isHiddenFromSidebar);
        if (list.length === 0) return;
        const idx = list.findIndex((a) => a.id === useRosterStore.getState().selectedAgentId);
        const delta = cmd === 'prev-chat' ? -1 : 1;
        const next = list[(idx + delta + list.length) % list.length];
        if (next) selectAgent(next.id);
      }
    });

    const unsubFocus = bridge.app ? undefined : undefined;
    const unsubWinFocus = bridge.window.onFocus((focused) => {
      void api.setWindowFocused(focused).catch(() => undefined);
    });

    return () => {
      unsubDeep();
      unsubMenu();
      unsubWinFocus();
      void unsubFocus;
    };
  }, [openSettings, selectAgent, selectedAgentId, setNewBotOpen, setNewGroupOpen, setSearchOpen, toggleRightPanel]);

  // Keyboard shortcuts (UX_SPEC §8.2)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (e.shiftKey) setNewGroupOpen(true);
        else setNewBotOpen(true);
        return;
      }
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (mod && e.key === ',') {
        e.preventDefault();
        openSettings('account');
        return;
      }
      if (mod && e.key === '.') {
        e.preventDefault();
        if (selectedAgentId) void useChatStore.getState().interruptRun(selectedAgentId);
        return;
      }
      if (mod && (e.key === '[' || e.key === ']')) {
        e.preventDefault();
        const visible = agents.filter((a) => !a.isHiddenFromSidebar);
        if (visible.length === 0) return;
        const idx = visible.findIndex((a) => a.id === selectedAgentId);
        const step = e.key === '[' ? -1 : 1;
        const next = visible[(idx + step + visible.length) % visible.length];
        if (next) selectAgent(next.id);
        return;
      }
      if (e.key === 'Escape') {
        const chat = useChatStore.getState();
        if (chat.multiSelectMode) {
          chat.exitMultiSelect();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [agents, openSettings, selectAgent, selectedAgentId, setNewBotOpen, setNewGroupOpen, setSearchOpen]);

  // Sidebar resize handle (desktop)
  const effectiveSidebarWidth = sidebarWidth === 264 ? 272 : sidebarWidth;
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveSidebarWidth;
    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(startW + (ev.clientX - startX));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      data-testid="workspace-page"
      data-bot-color-in-chat={botColorInChatEnabled ? '1' : '0'}
      className="h-full w-full flex flex-col bg-[var(--rok-bg-paper)] text-[var(--rok-text-primary)] overflow-hidden"
    >
      {/* Global disk pressure & tray banners */}
      {boxDiskPressure && (
        <div
          data-testid="disk-pressure-banner"
          className="px-4 py-1.5 bg-[var(--rok-warning)]/15 border-b border-[var(--rok-warning)]/30 text-xs flex items-center justify-center gap-2 text-[var(--rok-warning)] font-medium"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            {bi('容器磁盘空间不足', 'Box disk space low', lang)}
            {boxDiskPressure.freeBytes !== undefined
              ? ` (${formatBytes(boxDiskPressure.freeBytes)} free)`
              : ''}
          </span>
        </div>
      )}

      {trays.slice(0, 1).map((t) => (
        <div
          key={t.id}
          className="px-4 py-1.5 bg-[var(--rok-bg-header)] border-b border-[var(--rok-border)] text-xs flex items-center justify-between gap-2"
        >
          <span className="truncate font-medium">
            {t.title ? `${t.title}: ` : ''}
            {t.message}
          </span>
          <button
            type="button"
            onClick={() => void dismissTray(t.id)}
            className="text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}

      {/* Main layout columns */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {isCompact ? (
          <>
            {mobileView === 'list' && (
              <div className="w-full h-full">
                <Sidebar isCompact />
              </div>
            )}
            {mobileView === 'chat' && (
              <div className="w-full h-full flex flex-col">
                <ChatPane isCompact />
              </div>
            )}
            {mobileView === 'detail' && (
              <div className="w-full h-full">
                <BotDetailPanel isCompact />
              </div>
            )}
          </>
        ) : (
          <>
            <div style={{ width: isExpanded ? effectiveSidebarWidth : 272 }} className="h-full shrink-0">
              <Sidebar />
            </div>
            {isExpanded && (
              <div
                onMouseDown={startResize}
                className="w-1 cursor-col-resize hover:bg-[var(--rok-blue-accent)]/40 transition-colors shrink-0"
              />
            )}

            <div className="flex-1 min-w-0 h-full flex">
              <ChatPane />
            </div>

            {rightPanelOpen && selectedAgentId && (
              isExpanded ? (
                <div className="w-[340px] h-full shrink-0">
                  <BotDetailPanel />
                </div>
              ) : (
                <div
                  className="fixed inset-0 z-40 bg-black/30 flex justify-end"
                  onClick={() => setRightPanelOpen(false)}
                >
                  <div
                    className="w-[340px] max-w-[90vw] h-full"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <BotDetailPanel />
                  </div>
                </div>
              )
            )}
          </>
        )}
      </div>

      {/* Modals & overlays */}
      <NewBotDialog />
      <NewGroupDialog />
      <SearchDialog />
      <NotificationsDrawer />
      <AccountSwitcherModal />
      <OnboardingTour />
      <PluginSandboxedDrawer />
      <LightboxModal />
      <Suspense fallback={null}>
        {settingsOpen && <LazySettingsModal />}
        {connectorsOpen && <LazyConnectorsModal />}
        {computerModal && <LazyCloudComputerModal />}
        {pluginStudioOpen && <LazyPluginStudioModal />}
      </Suspense>
    </div>
  );
};
