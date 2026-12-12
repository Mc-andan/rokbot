import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { ToastHost } from '@/components/common/ToastHost';
import { LoginPage } from '@/components/login/LoginPage';
import { WorkspacePage } from '@/components/workspace/WorkspacePage';

export const App: React.FC = () => {
  const initialized = useSessionStore((s) => s.initialized);
  const authenticated = useSessionStore((s) => s.authenticated);
  const initSession = useSessionStore((s) => s.initSession);
  const route = useUiStore((s) => s.route);
  const setRoute = useUiStore((s) => s.setRoute);

  useEffect(() => {
    void initSession().then((acc) => {
      if (!acc) return;
      const p = window.location.pathname;
      const h = window.location.hash;
      if (p.endsWith('/login') || h === '#/login') {
        setRoute('login');
      }
    });
  }, [initSession, setRoute]);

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

  if (!initialized) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[var(--rok-bg-paper)] text-[var(--rok-text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <>
      {route === 'login' || !authenticated ? <LoginPage /> : <WorkspacePage />}
      <ToastHost />
    </>
  );
};

export default App;
