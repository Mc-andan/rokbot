import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useRosterStore } from '@/stores/roster-store';
import { resetWorkspaceForAccountSwitch, useSessionStore } from '@/stores/session-store';
import { useUiStore, type SettingsAnchor } from '@/stores/ui-store';
import { computeHostId, HostLocalCache } from '@/storage/local-cache';
import { getBootSnapshot, getDesktopBridge } from '@/transport/desktop-bridge';
import { ToastHost } from '@/components/common/ToastHost';
import { GlobalCanvasViewerHost } from '@/components/canvas/CanvasViewerModal';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';
import { LoginPage, parseConnectDeepLink } from '@/components/login/LoginPage';
import { PopoutChatShell } from '@/components/workspace/PopoutChatShell';
import { SpotlightShell } from '@/components/workspace/SpotlightShell';
import { mapDeepLinkAnchor, WorkspacePage } from '@/components/workspace/WorkspacePage';

export const App: React.FC = () => {
  const initialized = useSessionStore((s) => s.initialized);
  const authenticated = useSessionStore((s) => s.authenticated);
  const localePackVersion = useSessionStore((s) => s.localePackVersion);
  void localePackVersion;
  const initSession = useSessionStore((s) => s.initSession);
  const setAppearance = useSessionStore((s) => s.setAppearance);
  const route = useUiStore((s) => s.route);
  const setRoute = useUiStore((s) => s.setRoute);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const openSettings = useUiStore((s) => s.openSettings);
  const setCuaStatus = useUiStore((s) => s.setCuaStatus);
  const setPendingConnectLink = useUiStore((s) => s.setPendingConnectLink);

  useEffect(() => {
    void initSession().then((acc) => {
      const p = window.location.pathname;
      const h = window.location.hash;
      const params = new URLSearchParams(window.location.search);
      const connectUri = params.get('connect') ? parseConnectDeepLink(params.get('connect')!) : null;
      if (connectUri?.theme) {
        setAppearance(connectUri.theme);
      }
      if (params.get('connect') || params.get('url')) {
        setRoute('login');
        return;
      }
      if (!acc) return;
      if (p.endsWith('/login') || h === '#/login') {
        setRoute('login');
      } else if (params.get('tab') === 'connectors') {
        openConnectors('catalog');
      } else if (params.get('tab') === 'settings') {
        openSettings('account');
      }
    });
  }, [initSession, openConnectors, openSettings, setAppearance, setRoute]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const handleDeepLink = (link: Parameters<Parameters<typeof bridge.navigation.onDeepLink>[0]>[0]) => {
      if (link.kind === 'connect') {
        if (link.theme) setAppearance(link.theme);
        setPendingConnectLink(link);
        if (link.auto && link.password) {
          void useSessionStore
            .getState()
            .pair({
              gatewayUrl: link.url,
              username: link.username || 'admin',
              password: link.password,
            })
            .then(async () => {
              setPendingConnectLink(null);
              await Promise.all([
                useSessionStore.getState().refreshHostContext(),
                useRosterStore.getState().loadAgents(),
              ]);
              if (link.tab === 'connectors') openConnectors('catalog');
              else if (link.tab === 'settings') openSettings('account' as SettingsAnchor);
            })
            .catch(() => {
              setRoute('login');
            });
        } else {
          setRoute('login');
        }
      } else if (link.kind === 'agent') {
        const ui = useUiStore.getState();
        ui.closeSettings();
        ui.closeConnectors();
        ui.setNotificationsOpen(false);
        ui.setRoute('workspace');
        ui.setMobileView('chat');
        const roster = useRosterStore.getState();
        roster.selectAgent(link.agentId);
        if (!roster.agents.some((a) => a.id === link.agentId)) {
          void roster.loadAgents().then(() => {
            useRosterStore.getState().selectAgent(link.agentId);
          });
        }
      } else if (link.kind === 'settings') {
        openSettings(mapDeepLinkAnchor(link.anchor));
      } else if (link.kind === 'oauth-callback') {
        window.dispatchEvent(new CustomEvent('rokbot:oauth-callback', { detail: link }));
        if (link.error) {
          useUiStore.getState().pushToast(link.error, 'danger');
        } else {
          useUiStore.getState().pushToast('OAuth connected', 'success');
        }
      } else if (link.kind === 'template-import') {
        window.dispatchEvent(new CustomEvent('rokbot:template-import', { detail: link }));
      }
    };

    const unsubDeep = bridge.navigation.onDeepLink(handleDeepLink);
    void bridge.navigation.consumePendingDeepLink?.().then((pending) => {
      if (pending) handleDeepLink(pending);
    });

    let unsubCua: (() => void) | undefined;
    if (bridge.cua) {
      void bridge.cua.status().then(setCuaStatus).catch(() => undefined);
      unsubCua = bridge.cua.onStatusChanged((snap) => setCuaStatus(snap));
    }

    const unsubAccounts = bridge.accounts?.onChanged?.((active) => {
      const cur = useSessionStore.getState().activeAccount;
      if (!active) {
        useSessionStore.setState({
          authenticated: false,
          hadSession: false,
          activeAccount: null,
          hostId: null,
          cache: null,
        });
        resetWorkspaceForAccountSwitch({ restartSse: false });
        setRoute('login');
        return;
      }
      if (cur && cur.id === active.id) return;
      const hostId = computeHostId(active.gatewayUrl, active.deviceId);
      const cache = new HostLocalCache(hostId);
      void bridge.accounts.list().then((accounts) => {
        useSessionStore.setState({
          authenticated: true,
          hadSession: true,
          accounts,
          activeAccount: active,
          hostId,
          cache,
          soundId: cache.readSoundPref(),
          playNotificationSound: cache.readPlayNotificationSound(),
          hapticsEnabled: cache.readHapticsEnabled(),
        });
        resetWorkspaceForAccountSwitch({ loadFresh: true });
        setRoute('workspace');
      }).catch(() => undefined);
    });

    return () => {
      unsubDeep();
      unsubCua?.();
      unsubAccounts?.();
    };
  }, [openConnectors, openSettings, setAppearance, setCuaStatus, setPendingConnectLink, setRoute]);

  useEffect(() => {
    const syncFromUrl = () => {
      const p = window.location.pathname;
      const h = window.location.hash;
      if (p.endsWith('/login') || h === '#/login') {
        setRoute('login');
      } else if (useSessionStore.getState().authenticated) {
        setRoute('workspace');
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('hashchange', syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('hashchange', syncFromUrl);
    };
  }, [setRoute]);

  React.useEffect(() => {
    const p = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('theme') : null;
    if (p === 'dark' || p === 'light') {
      document.documentElement.dataset.theme = p;
      document.documentElement.classList.toggle('dark', p === 'dark');
    }
  }, []);

  if (!initialized) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center gap-3 bg-[var(--rok-bg-paper)] text-[var(--rok-text-muted)]">
        <RokBotLivingLogo state="connecting" size={52} />
        <Loader2 className="w-4 h-4 animate-spin opacity-60" />
      </div>
    );
  }

  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const boot = getBootSnapshot();
  const isSpotlightShell =
    searchParams?.get('spotlight') === '1' || boot?.windowRole === 'spotlight';
  const isPopoutShell =
    searchParams?.get('popout') === '1' || boot?.windowRole === 'popout';
  const popoutAgentId =
    searchParams?.get('agentId') || boot?.popoutAgentId || '';

  return (
    <>
      {route === 'login' || !authenticated ? (
        <LoginPage />
      ) : isSpotlightShell ? (
        <SpotlightShell />
      ) : isPopoutShell && popoutAgentId ? (
        <PopoutChatShell agentId={popoutAgentId} />
      ) : (
        <WorkspacePage />
      )}
      <GlobalCanvasViewerHost />
      <ToastHost />
    </>
  );
};

export default App;
