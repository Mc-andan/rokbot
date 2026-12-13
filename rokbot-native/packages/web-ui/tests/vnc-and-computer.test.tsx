import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSummary, HandoffTranscriptEntry, ModelRoutingConfig } from '@rokbot/protocol';
import { ChatPane } from '@/components/chat/ChatPane';
import { TranscriptEntryCard } from '@/components/chat/TranscriptEntryCard';
import { BotScreenPreviewCard } from '@/components/computer/BotScreenPreviewCard';
import { CloudComputerModal } from '@/components/computer/CloudComputerModal';
import { BotDetailPanel } from '@/components/detail/BotDetailPanel';
import { ComputersSettingsPanel } from '@/components/settings/SettingsPanelsB';
import { useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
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

function makeBot(id = 'bot-1', name = '沙盒架构师'): AgentSummary {
  return {
    id,
    name,
    isGroup: false,
    isRunning: false,
    isComposingMessage: false,
    unreadCount: 0,
    notifyOnUpdatesEnabled: true,
    hasCustomAvatar: false,
    memberIds: [],
  } as unknown as AgentSummary;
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
    useRosterStore.setState({
      agents: [makeBot()],
      selectedAgentId: 'bot-1',
    });
    useUiStore.setState({
      rightPanelOpen: false,
      rightPanelTab: 'detail',
      mobileView: 'chat',
      computerModal: null,
      foreverBoxRevisionByAgent: {},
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

  it('BotScreenPreviewCard renders placeholder when stopped, starts via ensureForeverBox, resolves VNC preview iframe, and opens CloudComputerModal on click', async () => {
    const statusSpy = vi.spyOn(api, 'getForeverBoxStatus').mockResolvedValue({
      agentId: 'bot-1',
      state: 'stopped',
      vncUrl: null,
    });
    const ensureSpy = vi.spyOn(api, 'ensureForeverBox').mockResolvedValue({
      agentId: 'bot-1',
      state: 'running',
      vncUrl: '/vnc/desktop/vnc.html?ticket=live-99',
    });

    const resolveVncSpy = vi.fn(async (p: string) => `http://127.0.0.1:18990${p}`);
    const origResolve = api.transport.resolveVncUrl;
    api.transport.resolveVncUrl = resolveVncSpy;

    try {
      render(<BotScreenPreviewCard agentId="bot-1" agentName="沙盒架构师" compact />);

      await waitFor(() => expect(statusSpy).toHaveBeenCalledWith('bot-1'));
      expect(screen.getByTestId('computer-preview-caption')).toHaveTextContent('沙盒架构师 的屏幕');
      expect(screen.queryByTestId('computer-preview-iframe')).not.toBeInTheDocument();
      expect(screen.getByTestId('computer-preview-start-btn')).toHaveTextContent('启动云电脑');

      await userEvent.click(screen.getByTestId('computer-preview-start-btn'));
      await waitFor(() => expect(ensureSpy).toHaveBeenCalledWith('bot-1'));

      const iframe = await screen.findByTestId('computer-preview-iframe');
      expect(resolveVncSpy).toHaveBeenCalledWith('/vnc/desktop/vnc.html?ticket=live-99');
      const src = iframe.getAttribute('src') ?? '';
      expect(src).toContain('http://127.0.0.1:18990/vnc/desktop/vnc.html');
      expect(src).toContain('ticket=live-99');
      expect(src).toContain('resize=scale');
      expect(src).toContain('autoconnect=true');
      expect(src).toContain('view_only=true');
      expect(screen.getByTestId('computer-preview-live-badge')).toHaveTextContent('运行中');

      await userEvent.click(screen.getByTestId('computer-preview-frame'));
      expect(useUiStore.getState().computerModal).toEqual({
        agentId: 'bot-1',
        initialInteractive: false,
      });
    } finally {
      api.transport.resolveVncUrl = origResolve;
    }
  });

  it('CloudComputerModal supports Watch <-> Take Control <-> Hand back, scale toggle, clipboard, quick keys, multi-window switcher, and resolution updates', async () => {
    vi.spyOn(api, 'getForeverBoxStatus').mockResolvedValue({
      agentId: 'bot-1',
      state: 'running',
      vncUrl: '/vnc/desktop/vnc.html?ticket=main-1',
      windows: [
        { windowIndex: 0, vncUrl: '/vnc/desktop/vnc.html?ticket=win-0' },
        { windowIndex: 1, vncUrl: '/vnc/fork/vnc.html?ticket=win-1' },
      ],
    });
    const handBackSpy = vi.spyOn(api, 'handBackForeverBox').mockResolvedValue(null);
    const resolveVncSpy = vi.fn(async (p: string) => `http://127.0.0.1:18990${p}`);
    const origResolve = api.transport.resolveVncUrl;
    api.transport.resolveVncUrl = resolveVncSpy;
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    try {
      useUiStore.getState().openComputerModal('bot-1', { initialInteractive: false });
      render(<CloudComputerModal />);

      expect(screen.getByTestId('cloud-computer-modal')).toBeInTheDocument();
      expect(screen.getByTestId('computer-top-bar')).toHaveTextContent('沙盒架构师 的云电脑');
      expect(screen.getByTestId('computer-resolution-chip')).toHaveTextContent('1280×800');

      const iframe = (await screen.findByTestId('novnc-iframe')) as HTMLIFrameElement;
      expect(iframe.getAttribute('src')).toContain('ticket=main-1');
      expect(iframe.getAttribute('src')).toContain('view_only=true');
      expect(screen.getByTestId('computer-status-pill')).toHaveTextContent('已连接 · 观看中');
      expect(screen.getByTestId('computer-watch-hint')).toBeInTheDocument();

      const postMessageMock = vi.fn();
      Object.defineProperty(iframe, 'contentWindow', {
        value: { postMessage: postMessageMock },
        configurable: true,
      });

      // Simulate rokbotVnc resolution update from iframe
      fireEvent(
        window,
        new MessageEvent('message', {
          data: { rokbotVnc: 1, phase: 'connected', width: 1920, height: 1080 },
        }),
      );
      await waitFor(() => {
        expect(screen.getByTestId('computer-resolution-chip')).toHaveTextContent('1920×1080');
      });

      // Switch Watch -> Take Control ("接管控制")
      await userEvent.click(screen.getByTestId('computer-take-control-btn'));
      expect(postMessageMock).toHaveBeenCalledWith({ rokbotVncCmd: 'setViewOnly', value: false }, '*');
      expect(postMessageMock).toHaveBeenCalledWith({ rokbotVncCmd: 'focus' }, '*');
      expect(screen.getByTestId('computer-status-pill')).toHaveTextContent('已接管控制');
      expect(screen.getByTestId('computer-handback-btn')).toHaveTextContent('交还给 Bot');
      expect(screen.queryByTestId('computer-watch-hint')).not.toBeInTheDocument();

      // Escape does NOT close modal while in interactive control mode
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(useUiStore.getState().computerModal).not.toBeNull();

      // Scale toggle: 自适应 -> 1:1 -> 自适应
      expect(screen.getByTestId('computer-scale-toggle')).toHaveTextContent('自适应');
      await userEvent.click(screen.getByTestId('computer-scale-toggle'));
      expect(postMessageMock).toHaveBeenCalledWith({ rokbotVncCmd: 'setResizeMode', mode: 'off' }, '*');
      expect(screen.getByTestId('computer-scale-toggle')).toHaveTextContent('1:1');

      // Clipboard sync
      await userEvent.click(screen.getByTestId('computer-clipboard-btn'));
      await userEvent.type(screen.getByTestId('computer-clipboard-input'), 'hello rokbot');
      await userEvent.click(screen.getByTestId('computer-clipboard-send-btn'));
      expect(postMessageMock).toHaveBeenCalledWith(
        { rokbotVncCmd: 'sendClipboard', text: 'hello rokbot' },
        '*',
      );

      // Quick keys
      await userEvent.click(screen.getByTestId('computer-keys-btn'));
      await userEvent.click(screen.getByTestId('computer-key-ctrl-c'));
      expect(postMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({ rokbotVncCmd: 'sendKey', key: 'Ctrl+C' }),
        '*',
      );

      // Multi-window switcher
      expect(screen.getByTestId('computer-window-switcher')).toBeInTheDocument();
      await userEvent.click(screen.getByTestId('computer-window-tab-1'));
      await waitFor(() => {
        expect(screen.getByTestId('novnc-iframe').getAttribute('src')).toContain('ticket=win-1');
      });

      // Pop-out window
      await userEvent.click(screen.getByTestId('computer-popout-btn'));
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringContaining('ticket=win-1'),
        '_blank',
        'noopener,noreferrer',
      );

      // Hand back to Bot ("交还给 Bot")
      await userEvent.click(screen.getByTestId('computer-handback-btn'));
      await waitFor(() => expect(handBackSpy).toHaveBeenCalledWith('bot-1'));
      expect(postMessageMock).toHaveBeenCalledWith({ rokbotVncCmd: 'setViewOnly', value: true }, '*');
      expect(screen.getByTestId('computer-take-control-btn')).toBeInTheDocument();

      // Escape closes modal when back in Watch mode
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(useUiStore.getState().computerModal).toBeNull();
    } finally {
      api.transport.resolveVncUrl = origResolve;
    }
  });

  it('BotDetailPanel uses detail-tab-computer ("电脑") instead of "浏览器", renders BotScreenPreviewCard in overview, and ComputerSubTab wires actions + Canvas 画布', async () => {
    vi.spyOn(api, 'getModelConfig').mockResolvedValue({
      ok: true,
      config: { profiles: [], botRoutes: {} } as unknown as ModelRoutingConfig,
      configured: true,
      needsModel: false,
      reload: { revision: '1', status: 'applied', error: null, updatedAt: new Date().toISOString() },
      canConfigureModel: true,
    });
    vi.spyOn(api, 'getForeverBoxStatus').mockResolvedValue({
      agentId: 'bot-1',
      state: 'running',
      vncUrl: '/vnc/desktop/vnc.html?ticket=tab-77',
    });
    vi.spyOn(api, 'listCanvases').mockResolvedValue({ canvases: [] });
    const handBackSpy = vi.spyOn(api, 'handBackForeverBox').mockResolvedValue(null);
    const resolveVncSpy = vi.fn(async (p: string) => `http://127.0.0.1:18990${p}`);
    const origResolve = api.transport.resolveVncUrl;
    api.transport.resolveVncUrl = resolveVncSpy;
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    try {
      useUiStore.setState({ rightPanelOpen: true, rightPanelTab: 'detail' });
      render(<BotDetailPanel />);

      const computerTab = screen.getByTestId('detail-tab-computer');
      expect(computerTab).toHaveTextContent('电脑');
      expect(screen.queryByTestId('detail-tab-browser')).not.toBeInTheDocument();
      expect(screen.queryByText('浏览器')).not.toBeInTheDocument();

      // Overview tab embeds BotScreenPreviewCard
      expect(screen.getByTestId('bot-screen-preview-card')).toBeInTheDocument();
      expect(screen.getByTestId('computer-preview-caption')).toHaveTextContent('沙盒架构师 的屏幕');

      // Switch to 电脑 tab
      await userEvent.click(computerTab);
      expect(await screen.findByTestId('detail-computer-tab')).toBeInTheDocument();
      expect(screen.getByTestId('detail-canvas-tab')).toHaveTextContent('Canvas 画布');

      await screen.findByTestId('computer-preview-iframe');
      expect(screen.getByTestId('computer-open-modal-btn')).toHaveTextContent('打开独立云电脑');
      expect(screen.getByTestId('computer-tab-takeover-btn')).toHaveTextContent('接管控制');

      await userEvent.click(screen.getByTestId('computer-popout-btn'));
      expect(openSpy).toHaveBeenCalledWith(
        'http://127.0.0.1:18990/vnc/desktop/vnc.html?ticket=tab-77',
        '_blank',
        'noopener,noreferrer',
      );

      await userEvent.click(screen.getByTestId('computer-tab-takeover-btn'));
      expect(useUiStore.getState().computerModal).toEqual({
        agentId: 'bot-1',
        initialInteractive: true,
      });

      await userEvent.click(screen.getByTestId('computer-handback-btn'));
      await waitFor(() => expect(handBackSpy).toHaveBeenCalledWith('bot-1'));
    } finally {
      api.transport.resolveVncUrl = origResolve;
    }
  });

  it('ChatPane header computer button opens CloudComputerModal and TranscriptEntryCard handoff wires computer takeover', async () => {
    vi.spyOn(useChatStore.getState(), 'openChat').mockResolvedValue(undefined);
    render(<ChatPane />);

    const headerBtn = screen.getByTestId('chat-open-computer-btn');
    await userEvent.click(headerBtn);
    expect(useUiStore.getState().computerModal).toEqual({
      agentId: 'bot-1',
      initialInteractive: false,
    });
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
