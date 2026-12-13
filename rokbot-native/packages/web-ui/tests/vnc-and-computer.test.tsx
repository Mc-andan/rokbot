import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandoffTranscriptEntry } from '@rokbot/protocol';
import { TranscriptEntryCard } from '@/components/chat/TranscriptEntryCard';
import { ComputerSubTab } from '@/components/detail/BotDetailSubTabs';
import { ComputersSettingsPanel } from '@/components/settings/SettingsPanelsB';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { BrowserTransport } from '@/transport/browser-transport';
import { DESKTOP_BRIDGE_VERSION, type RokBotDesktopBridge } from '@/transport/desktop-bridge';
import { DesktopTransport } from '@/transport/desktop-transport';

function makeBridge(overrides?: Partial<RokBotDesktopBridge['host']>): RokBotDesktopBridge {
  return {
    version: DESKTOP_BRIDGE_VERSION,
    platform: 'darwin',
    app: { info: vi.fn(), checkForUpdates: vi.fn(), openExternal: vi.fn() },
    accounts: {
      list: vi.fn().mockResolvedValue([]),
      active: vi.fn().mockResolvedValue(null),
      pair: vi.fn(),
      switchTo: vi.fn(),
      remove: vi.fn(),
      onChanged: vi.fn(() => () => {}),
    },
    host: {
      request: vi.fn(),
      rpc: vi.fn(),
      events: vi.fn(() => () => {}),
      onConnection: vi.fn(() => () => {}),
      assetUrl: (p) => `rokbot-host://acc1${p}`,
      resolveVncUrl: vi.fn(async (p) => `https://host.example.com:8443${p}`),
      ...overrides,
    },
    notify: { show: vi.fn(), playSound: vi.fn(), setBadge: vi.fn() },
    window: { minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn(), onFocus: vi.fn(() => () => {}) },
    navigation: { onDeepLink: vi.fn(() => () => {}), onMenuCommand: vi.fn(() => () => {}) },
    files: { save: vi.fn() },
    exec: { run: vi.fn() },
    plugins: { list: vi.fn(), callTool: vi.fn(), runAction: vi.fn() },
    codex: { status: vi.fn() },
    canvas: { urlFor: (a, c) => `rokbot-canvas://${a}/${c}` },
  };
}

describe('VNC resolution & Cloud Computer UX', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      initialized: true,
      authenticated: true,
      accounts: [],
      lang: 'zh',
      appearance: 'light',
      hostSettings: { pinnedAgentIds: [], sidebarSections: [], notifications: { isEnabled: false } },
    });
    useUiStore.setState({
      rightPanelOpen: false,
      rightPanelTab: 'detail',
      mobileView: 'chat',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('DesktopTransport.resolveVncUrl delegates to bridge.host.resolveVncUrl and BrowserTransport returns resolved URL', async () => {
    const resolveMock = vi.fn(async (p: string) => `http://127.0.0.1:18990${p}`);
    const desktop = new DesktopTransport(makeBridge({ resolveVncUrl: resolveMock }));

    const resolved = await desktop.resolveVncUrl('/vnc/desktop/vnc.html?ticket=abc');
    expect(resolveMock).toHaveBeenCalledWith('/vnc/desktop/vnc.html?ticket=abc');
    expect(resolved).toBe('http://127.0.0.1:18990/vnc/desktop/vnc.html?ticket=abc');
    expect(resolved.startsWith('rokbot-host://')).toBe(false);

    // Absolute URL passes through untouched
    expect(await desktop.resolveVncUrl('https://host.example.com/vnc/desktop/vnc.html?ticket=t-1')).toBe(
      'https://host.example.com/vnc/desktop/vnc.html?ticket=t-1',
    );

    // Fallback when preload omits resolveVncUrl
    const fallbackDesktop = new DesktopTransport(makeBridge({ resolveVncUrl: undefined }));
    expect(await fallbackDesktop.resolveVncUrl('/vnc/desktop/vnc.html?ticket=abc')).toBe(
      'rokbot-host://acc1/vnc/desktop/vnc.html?ticket=abc',
    );

    // BrowserTransport resolves cleanly
    const browser = new BrowserTransport(vi.fn() as unknown as typeof fetch);
    expect(await browser.resolveVncUrl('/vnc/desktop/vnc.html?ticket=web-1')).toBe(
      '/vnc/desktop/vnc.html?ticket=web-1',
    );
  });

  it('ComputerSubTab hides iframe when stopped, launches via ensureForeverBox, resolves VNC URL, and supports pop-out', async () => {
    const statusSpy = vi.spyOn(api, 'getForeverBoxStatus').mockResolvedValue({
      agentId: 'bot-1',
      state: 'stopped',
      vncUrl: '/vnc/desktop/vnc.html?ticket=stale',
    });
    const ensureSpy = vi.spyOn(api, 'ensureForeverBox').mockResolvedValue({
      agentId: 'bot-1',
      state: 'running',
      vncUrl: '/vnc/desktop/vnc.html?ticket=live-99',
    });
    const handBackSpy = vi.spyOn(api, 'handBackForeverBox').mockResolvedValue(null);

    const resolveVncSpy = vi.fn(async (p: string) => `http://127.0.0.1:18990${p}`);
    const origResolve = api.transport.resolveVncUrl;
    api.transport.resolveVncUrl = resolveVncSpy;
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    try {
      render(<ComputerSubTab agentId="bot-1" />);

      await waitFor(() => expect(statusSpy).toHaveBeenCalledWith('bot-1'));
      expect(screen.queryByTestId('novnc-iframe')).not.toBeInTheDocument();
      expect(screen.getByTestId('computer-launch-card')).toBeInTheDocument();

      await userEvent.click(screen.getByTestId('computer-open-vnc-card-btn'));
      await waitFor(() => expect(ensureSpy).toHaveBeenCalledWith('bot-1'));

      const iframe = await screen.findByTestId('novnc-iframe');
      expect(iframe).toHaveAttribute('src', 'http://127.0.0.1:18990/vnc/desktop/vnc.html?ticket=live-99');
      expect(resolveVncSpy).toHaveBeenCalledWith('/vnc/desktop/vnc.html?ticket=live-99');

      await userEvent.click(screen.getByTestId('computer-popout-btn'));
      expect(openSpy).toHaveBeenCalledWith(
        'http://127.0.0.1:18990/vnc/desktop/vnc.html?ticket=live-99',
        '_blank',
        'noopener,noreferrer',
      );

      statusSpy.mockResolvedValueOnce({
        agentId: 'bot-1',
        state: 'stopped',
        vncUrl: null,
      });
      await userEvent.click(screen.getByTestId('computer-handback-btn'));
      await waitFor(() => expect(handBackSpy).toHaveBeenCalledWith('bot-1'));
      await waitFor(() => expect(screen.queryByTestId('novnc-iframe')).not.toBeInTheDocument());
    } finally {
      api.transport.resolveVncUrl = origResolve;
    }
  });

  it('TranscriptEntryCard handoff card wires handleTakeOver to openDetailTab("computer")', async () => {
    const onOpenDetailTab = vi.fn();
    const handoffEntry: HandoffTranscriptEntry = {
      id: 'h-1',
      kind: 'handoff',
      timestampMs: Date.now(),
      target: 'user',
      reason: 'Need manual captcha login',
      status: 'active',
      resolved: false,
    };

    render(
      <TranscriptEntryCard
        agentId="bot-1"
        item={{ kind: 'entry', entry: handoffEntry }}
        allEntries={[handoffEntry]}
        allImages={[]}
        showAuthorHeader={false}
        onOpenToolDrawer={vi.fn()}
        onOpenDetailTab={onOpenDetailTab}
      />,
    );

    expect(screen.getByTestId('handoff-card-h-1')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('handoff-takeover-h-1'));
    expect(onOpenDetailTab).toHaveBeenCalledWith('computer');
  });

  it('ComputersSettingsPanel surfaces cuaReady and boxd status badges clearly', async () => {
    vi.spyOn(api, 'getComputers').mockResolvedValue({
      available: true,
      computers: [
        {
          id: 'mac-node-1',
          label: 'Studio Mac',
          connected: true,
          platform: 'darwin',
          arch: 'arm64',
          cuaEnabled: true,
          cuaReady: true,
          capabilities: ['gui', 'exec'],
        },
        {
          id: 'boxd-primary',
          label: 'BoxD Execution Computer',
          connected: true,
          platform: 'linux',
          cuaEnabled: false,
          cuaReady: false,
          capabilities: ['gui', 'exec'],
        },
      ],
    });

    render(<ComputersSettingsPanel />);

    const macNode = await screen.findByTestId('computer-node-mac-node-1');
    expect(macNode).toHaveTextContent('Studio Mac');
    expect(macNode).toHaveTextContent('CUA 就绪');

    const boxdNode = screen.getByTestId('computer-node-boxd-primary');
    expect(boxdNode).toHaveTextContent('BoxD Execution Computer');
    expect(boxdNode).toHaveTextContent('boxd');
  });
});
