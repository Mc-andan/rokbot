import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSummary, ModelRoutingConfig, UsageReportResponse } from '@rokbot/protocol';
import { GOLDEN_MODEL_ROUTING, GOLDEN_USAGE_REPORT } from '@rokbot/protocol/fixtures';
import { ChatPane } from '@/components/chat/ChatPane';
import { Composer } from '@/components/chat/Composer';
import { LightboxModal } from '@/components/chat/LightboxModal';
import {
  MarkdownContent,
  normalizeCodeLanguage,
  normalizeStreamingMarkdown,
} from '@/components/chat/MarkdownContent';
import { TranscriptEntryCard } from '@/components/chat/TranscriptEntryCard';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';
import { BotDetailPanel } from '@/components/detail/BotDetailPanel';
import { LoginPage } from '@/components/login/LoginPage';
import { SettingsModal } from '@/components/settings/SettingsModal';
import { ConnectorsModal } from '@/components/workspace/ConnectorsModal';
import { NewGroupDialog } from '@/components/workspace/NewGroupDialog';
import { Sidebar } from '@/components/workspace/Sidebar';
import { useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';

function makeAgent(id: string, name: string, patch: Partial<AgentSummary> = {}): AgentSummary {
  return {
    id,
    name,
    title: 'Assistant',
    description: '',
    role: 'assistant',
    createdAtMs: 1000,
    updatedAtMs: 1000,
    isActive: false,
    isRunning: false,
    isComposingMessage: false,
    lastEntry: { kind: 'text', text: 'Latest reply' },
    lastMessageId: null,
    lastMessagePreview: 'Latest reply',
    lastMessagePreviewSource: null,
    lastMessageAuthorId: null,
    newestEntryId: null,
    hasUnread: false,
    unreadCount: 0,
    lastViewedAt: 0,
    lastActivityAt: 1000,
    awaitingUserResponse: null,
    notificationsEnabled: false,
    notifyOnUpdatesEnabled: true,
    isHiddenFromSidebar: false,
    origin: 'user',
    isGroup: false,
    memberIds: [],
    ...patch,
  };
}

describe('UI components', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      initialized: true,
      authenticated: false,
      accounts: [],
      lang: 'zh',
      appearance: 'light',
      hostSettings: { pinnedAgentIds: [], sidebarSections: [], notifications: { isEnabled: false } },
    });
  });

  it('renders password-only LoginPage with theme toggle, password visibility, and zero pairing-code UI', async () => {
    const pairSpy = vi.fn().mockResolvedValue({
      id: 'h1',
      gatewayUrl: 'http://127.0.0.1:18081',
      deviceId: 'd1',
      label: 'Host',
      pairedAt: 1,
    });
    useSessionStore.setState({ pair: pairSpy });

    render(<LoginPage />);
    expect(screen.getByTestId('login-page')).toBeInTheDocument();
    expect(screen.getByTestId('welcome-ambient-glow').className).toContain('z-0');
    expect(screen.getByTestId('welcome-mascots-layer').className).toContain('z-10');
    expect(screen.queryByTestId('login-code-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('login-mode-code')).not.toBeInTheDocument();

    const userInput = screen.getByTestId('login-username-input') as HTMLInputElement;
    const passInput = screen.getByTestId('login-password-input') as HTMLInputElement;
    expect(passInput.type).toBe('password');
    await userEvent.click(screen.getByTestId('login-password-toggle'));
    expect(passInput.type).toBe('text');

    await userEvent.type(userInput, 'alice');
    await userEvent.type(passInput, 'secret123');
    await userEvent.click(screen.getByTestId('login-submit-btn'));

    expect(pairSpy).toHaveBeenCalledWith({
      gatewayUrl: window.location.origin,
      username: 'alice',
      password: 'secret123',
    });

    await userEvent.click(screen.getByTestId('login-theme-btn'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('renders Sidebar 4 collapsible groups and enforces max 6 bots in NewGroupDialog', async () => {
    const bots = Array.from({ length: 7 }, (_, i) =>
      makeAgent(`bot-${i + 1}`, `Bot ${i + 1}`, {
        pendingAction: i === 0 ? { kind: 'approval', since: 1, entryId: 'e1' } : undefined,
        isRunning: i === 1,
        hasUnread: i === 2,
      }),
    );

    useRosterStore.setState({
      agents: bots,
      selectedAgentId: 'bot-1',
      listArrangement: 'lastMessage',
      collapsedSections: { pending: false, running: false, unread: false, read: false, custom: {} },
      draftPreviews: { 'bot-4': 'unsent note' },
    });
    useUiStore.setState({ newGroupOpen: true, notificationsOpen: false, toasts: [] });

    render(
      <>
        <Sidebar />
        <NewGroupDialog />
      </>,
    );

    const bellBtn = screen.getByTestId('sidebar-notifications-btn');
    expect(bellBtn).toHaveAttribute('data-arrangement', 'lastMessage');
    expect(bellBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('sidebar-group-pending')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-group-running')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-group-unread')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-group-read')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-unread-dot-bot-3')).toBeInTheDocument();

    // Collapse read section -> shows count badge
    await userEvent.click(screen.getByTestId('sidebar-group-toggle-read'));
    expect(screen.getByTestId('sidebar-group-toggle-read')).toHaveTextContent('已读 · 4');

    // Single click on Bell toggles BOT grouping ('official') arrangement & persists in localStorage
    await userEvent.click(bellBtn);
    expect(bellBtn).toHaveAttribute('data-arrangement', 'official');
    expect(bellBtn).toHaveAttribute('aria-pressed', 'false');
    expect(localStorage.getItem('rokbot.listArrangement')).toBe('official');
    expect(screen.getByTestId('sidebar-official-groups')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-group-pending')).not.toBeInTheDocument();
    expect(useUiStore.getState().toasts.some((t) => t.message === '会话列表：默认 BOT 分组')).toBe(true);

    // Single click again restores grouped ('lastMessage') arrangement
    await userEvent.click(bellBtn);
    expect(bellBtn).toHaveAttribute('data-arrangement', 'lastMessage');
    expect(localStorage.getItem('rokbot.listArrangement')).toBe('lastMessage');
    expect(screen.getByTestId('sidebar-group-pending')).toBeInTheDocument();
    expect(
      useUiStore
        .getState()
        .toasts.some((t) => t.message === '会话列表：待处理 → 进行中 → 未读 → 已读，按最后消息排序'),
    ).toBe(true);

    // Right-click on Bell opens NotificationsDrawer
    fireEvent.contextMenu(bellBtn);
    expect(useUiStore.getState().notificationsOpen).toBe(true);
    useUiStore.setState({ notificationsOpen: false });

    // Shift+click on Bell also opens NotificationsDrawer without toggling arrangement
    fireEvent.click(bellBtn, { shiftKey: true });
    expect(useUiStore.getState().notificationsOpen).toBe(true);
    expect(bellBtn).toHaveAttribute('data-arrangement', 'lastMessage');

    // Try selecting 7 bots in NewGroupDialog -> capped at 6/6
    for (let i = 1; i <= 7; i += 1) {
      await userEvent.click(screen.getByTestId(`new-group-member-bot-${i}`));
    }
    expect(screen.getByTestId('new-group-count')).toHaveTextContent('6/6');
  });

  it('renders approval card with countdown + actions and handles resolveApproval', async () => {
    const resolveSpy = vi.spyOn(useChatStore.getState(), 'resolveApproval').mockResolvedValue();

    render(
      <TranscriptEntryCard
        agentId="bot-1"
        allEntries={[]}
        allImages={[]}
        showAuthorHeader={false}
        onOpenToolDrawer={() => {}}
        item={{
          kind: 'entry',
          entry: {
            id: 'apr-1',
            kind: 'approval',
            requestId: 'req-1',
            approvalType: 'auto-review-approval',
            status: 'pending',
            title: 'Your Desktop',
            subtitle: 'Use your desktop',
            command: 'git push origin main',
            expiresAtMs: Date.now() + 125_000,
            timestampMs: Date.now(),
          },
        }}
      />,
    );

    expect(screen.getByTestId('approval-card-apr-1')).toBeInTheDocument();
    expect(screen.getByTestId('approval-countdown-apr-1')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('approval-allow-apr-1'));
    expect(resolveSpy).toHaveBeenCalledWith('bot-1', 'apr-1', 'auto-review-approval', 'allow-once');
    resolveSpy.mockRestore();
  });

  it('renders Composer with suggestions, send<->stop switch, and @ / menus', async () => {
    const sugSpy = vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: true,
      aiEnabled: true,
      quickPhrases: [{ id: 'q1', text: '总结一下' }],
      aiSuggestions: ['下一步怎么做？'],
      frequentSuggestions: [],
      completionCandidates: [],
      learningEnabled: false,
      localCompletionEnabled: false,
      suggestions: ['总结一下'],
      items: [],
      source: 'model',
      cached: false,
      lang: 'zh',
      agentId: 'bot-1',
      requestId: 'req-1',
      historyId: 'hist-1',
    });
    const plugSpy = vi.spyOn(api, 'listPlugins').mockResolvedValue({
      ok: true,
      machines: [
        {
          machineId: 'm1',
          hostname: 'local',
          platform: 'darwin',
          connected: true,
          plugins: [{ id: 'github', name: 'GitHub', description: 'PRs', version: '1.0', enabled: true, running: true, hasUi: false }],
        },
      ],
    });
    const compSpy = vi.spyOn(api, 'getInlineCompletion').mockResolvedValue({
      enabled: false,
      text: '',
      completion: '',
      source: 'disabled',
      cached: false,
    });

    const bot = makeAgent('bot-1', 'Coder', { isRunning: true });
    useRosterStore.setState({ agents: [bot, makeAgent('bot-2', 'Reviewer')] });

    render(<Composer agent={bot} />);

    // Running + empty -> Stop button visible
    expect(screen.getByTestId('composer-stop-btn')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('总结一下')).toBeInTheDocument());

    // Typing `@` shows mention menu
    const input = screen.getByTestId('composer-input');
    fireEvent.change(input, { target: { value: '@Rev' } });
    expect(screen.getByTestId('composer-mention-menu')).toBeInTheDocument();
    expect(screen.getByTestId('composer-send-btn')).toBeInTheDocument();

    // Typing `/` shows plugin slash menu
    fireEvent.change(input, { target: { value: '/git' } });
    expect(screen.getByTestId('composer-slash-menu')).toBeInTheDocument();

    // Idle + empty -> shows BOTH mic dictation button and solid voice-call waveform button
    fireEvent.change(input, { target: { value: '' } });
    const idleBot = makeAgent('bot-idle', 'IdleBot', { isRunning: false });
    useUiStore.setState({ voiceCallAgentId: null });
    render(<Composer agent={idleBot} />);
    expect(screen.getByTestId('composer-mic-btn')).toBeInTheDocument();
    const waveBtn = screen.getByTestId('composer-voice-wave-btn');
    expect(waveBtn).toBeInTheDocument();
    await userEvent.click(waveBtn);
    expect(useUiStore.getState().voiceCallAgentId).toBe('bot-idle');

    sugSpy.mockRestore();
    plugSpy.mockRestore();
    compSpy.mockRestore();
  });

  it('renders 2-pane SettingsModal with General style chooser, 6 scenario routes, usage SVG chart, 5 sounds, and Computers', async () => {
    const modelCfg: ModelRoutingConfig = {
      ...(GOLDEN_MODEL_ROUTING.config as ModelRoutingConfig),
    };
    const modelSpy = vi.spyOn(api, 'getModelConfig').mockResolvedValue({
      ok: true,
      config: modelCfg,
      configured: true,
      needsModel: false,
      reload: { revision: '1', status: 'applied', error: null, updatedAt: new Date().toISOString() },
      canConfigureModel: true,
    });
    const usageSpy = vi
      .spyOn(api, 'getUsageReport')
      .mockResolvedValue(GOLDEN_USAGE_REPORT as UsageReportResponse);
    const compSpy = vi
      .spyOn(api, 'getComputers')
      .mockResolvedValue({ available: true, computers: [] });

    useUiStore.setState({ settingsOpen: true, settingsSection: 'account' });

    render(<SettingsModal />);
    expect(screen.getByTestId('general-bot-style-grid')).toBeInTheDocument();
    expect(screen.getByTestId('settings-list-arrangement-switch')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('settings-nav-models'));
    await waitFor(() => expect(screen.getByTestId('models-scenario-routes')).toBeInTheDocument());
    expect(screen.getByTestId('scenario-route-suggestions')).toBeInTheDocument();
    expect(screen.getByTestId('scenario-route-compaction')).toBeInTheDocument();
    expect(screen.getByTestId('scenario-route-memory')).toBeInTheDocument();
    expect(screen.getByTestId('scenario-route-autoReview')).toBeInTheDocument();
    expect(screen.getByTestId('scenario-route-subagent')).toBeInTheDocument();
    expect(screen.getByTestId('scenario-route-automation')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('settings-nav-usage'));
    await waitFor(() => expect(screen.getByTestId('usage-svg-chart')).toBeInTheDocument());

    await userEvent.click(screen.getByTestId('settings-nav-appearance'));
    expect(screen.getByTestId('settings-sounds-list')).toBeInTheDocument();
    expect(screen.getByTestId('sound-preview-ping-1-open-blip')).toBeInTheDocument();
    expect(screen.getByTestId('sound-preview-ping-5-chime-b')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('settings-nav-computers'));
    await waitFor(() => expect(screen.getByTestId('settings-panel-computers')).toBeInTheDocument());
    expect(screen.getByTestId('computers-local-tool-perm-select')).toBeInTheDocument();

    modelSpy.mockRestore();
    usageSpy.mockRestore();
    compSpy.mockRestore();
  });

  it('resolves LightboxModal path images via readAttachmentImage, allows index 0 nav, and closes on Escape', async () => {
    const readImgSpy = vi
      .spyOn(api, 'readAttachmentImage')
      .mockResolvedValue({ dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });

    useUiStore.setState({
      lightbox: {
        index: 1,
        images: [
          { id: 'img-0', name: 'first.png', path: '/tmp/a/first.png', src: '' },
          { id: 'img-1', name: 'second.png', path: '/tmp/a/second.png', src: '' },
        ],
      },
    });

    render(<LightboxModal />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('second.png (2/2)');

    await waitFor(() => expect(readImgSpy).toHaveBeenCalledWith('/tmp/a/second.png'));
    await waitFor(() => {
      const img = screen.getByAltText('second.png') as HTMLImageElement;
      expect(img.src).toContain('data:image/png;base64');
    });

    // Navigate back to index 0
    await userEvent.click(screen.getByTestId('lightbox-prev-btn'));
    expect(screen.getByRole('dialog')).toHaveTextContent('first.png (1/2)');
    await waitFor(() => expect(readImgSpy).toHaveBeenCalledWith('/tmp/a/first.png'));

    // Escape closes LightboxModal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUiStore.getState().lightbox).toBeNull();
    readImgSpy.mockRestore();
  });

  it('renders RokBotSwitch, RokBotLivingLogo, and RokBotLivingAvatar (orb #1 default + 2x2 group)', async () => {
    const onChange = vi.fn();
    render(
      <>
        <RokBotSwitch checked={false} onChange={onChange} testId="unit-switch" />
        <RokBotLivingLogo state="thinking" size={48} />
        <RokBotLivingAvatar id="b1" name="OrbBot" size={40} />
        <RokBotLivingAvatar
          id="g1"
          name="Team"
          isGroup
          memberAgents={[makeAgent('m1', 'A'), makeAgent('m2', 'B'), makeAgent('m3', 'C')]}
          size={40}
        />
      </>,
    );

    const sw = screen.getByTestId('unit-switch');
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);

    expect(screen.getByTestId('rokbot-living-logo')).toHaveAttribute('data-logo-state', 'thinking');
    const orbAvatar = screen.getByTestId('living-avatar-orb');
    expect(orbAvatar).toBeInTheDocument();
    expect(orbAvatar).toHaveAttribute('data-avatar-shape', 'blob');
    expect(orbAvatar.querySelector('svg')).toHaveAttribute('viewBox', '0 0 100 100');
    expect(orbAvatar.innerHTML).toContain('rotate(-24)');
    expect(screen.getByTestId('group-avatar-g1')).toBeInTheDocument();
  });

  it('renders MarkdownContent elevated GFM table card, code block aliases, and streaming fence guard', () => {
    expect(normalizeCodeLanguage('ts')).toBe('typescript');
    expect(normalizeCodeLanguage('py')).toBe('python');
    expect(normalizeStreamingMarkdown('```ts\nconst x = 1', true)).toBe('```ts\nconst x = 1\n```');

    render(
      <MarkdownContent
        content={
          '| Item | Status |\n| --- | --- |\n| Disk | 61% |\n\n```ts\nconst ok = true;\n```'
        }
      />,
    );

    expect(screen.getByTestId('markdown-table-card')).toBeInTheDocument();
    expect(screen.getByTestId('markdown-code-block')).toBeInTheDocument();
  });

  it('renders single-column BotDetailPanel with context compact CTA and model/subpage drill-downs', async () => {
    const bot = makeAgent('bot-1', 'Coder');
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-1' });
    useUiStore.setState({ rightPanelTab: 'detail', rightPanelOpen: true });

    const modelSpy = vi.spyOn(api, 'getModelConfig').mockResolvedValue({
      ok: true,
      config: GOLDEN_MODEL_ROUTING.config as ModelRoutingConfig,
      configured: true,
      needsModel: false,
      reload: { revision: '1', status: 'applied', error: null, updatedAt: new Date().toISOString() },
      canConfigureModel: true,
    });
    const styleSpy = vi.spyOn(api, 'setAgentAvatarStyle').mockResolvedValue({
      ...bot,
      avatarStyle: 'antenna',
    } as AgentSummary);
    const boxSpy = vi.spyOn(api, 'getForeverBoxStatus').mockResolvedValue({
      agentId: 'bot-1',
      state: 'stopped',
      vncUrl: null,
    });
    const ctxSpy = vi.spyOn(api, 'getContextDetail').mockResolvedValue({
      agentId: 'bot-1',
      usedTokens: 12000,
      remainingTokens: 116000,
      contextWindowTokens: 128000,
    });
    const compactSpy = vi.spyOn(api, 'compactContext').mockResolvedValue({ ok: true });

    render(<BotDetailPanel />);

    expect(screen.queryByTestId('detail-tab-detail')).not.toBeInTheDocument();
    expect(screen.getByText('还没有简介，点编辑补充这个 Bot 的用途。')).toBeInTheDocument();
    expect(screen.getByTestId('detail-nav-model')).toBeInTheDocument();
    expect(screen.getByTestId('detail-nav-usage')).toBeInTheDocument();
    expect(screen.getByTestId('detail-compact-context-btn')).toHaveTextContent('强制压缩上下文');
    expect(screen.getByTestId('detail-tab-files')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-tools')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-skills')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-routines')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-notifications')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-memory')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-computer')).toBeInTheDocument();
    expect(screen.getByTestId('detail-tab-computer')).toHaveTextContent('电脑');

    await userEvent.click(screen.getByTestId('detail-compact-context-btn'));
    await waitFor(() => expect(compactSpy).toHaveBeenCalledWith('bot-1', true));

    // Drill down into Model & Appearance sub-view
    await userEvent.click(screen.getByTestId('detail-nav-model'));
    expect(screen.getByTestId('detail-avatar-style-picker')).toBeInTheDocument();
    expect(screen.getByTestId('avatar-style-orb')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('avatar-style-antenna'));
    await waitFor(() => expect(styleSpy).toHaveBeenCalledWith('bot-1', 'antenna'));

    // Back returns to root Bot 详情 view
    await userEvent.click(screen.getByTestId('detail-subview-back-btn'));
    expect(screen.getByTestId('detail-nav-model')).toBeInTheDocument();

    modelSpy.mockRestore();
    styleSpy.mockRestore();
    boxSpy.mockRestore();
    ctxSpy.mockRestore();
    compactSpy.mockRestore();
  });

  it('renders ConnectorsModal with default-enabled CUA card and category filters', async () => {
    const bot = makeAgent('bot-1', 'Coder');
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-1' });
    useUiStore.setState({ connectorsOpen: true, connectorsTab: 'catalog' });

    const catSpy = vi.spyOn(api, 'getConnectorsCatalog').mockResolvedValue([]);
    const listSpy = vi.spyOn(api, 'listConnectors').mockResolvedValue([]);
    const accSpy = vi.spyOn(api, 'listConnectorAccounts').mockResolvedValue([]);
    const compSpy = vi.spyOn(api, 'getComputers').mockResolvedValue({ available: true, computers: [] });
    const permSpy = vi.spyOn(api, 'getBotToolPermissions').mockResolvedValue({
      agentId: 'bot-1',
      defaultLevel: 'ask',
      tools: {},
      connectors: {},
    });

    render(<ConnectorsModal />);

    expect(screen.getByTestId('connectors-modal')).toBeInTheDocument();
    expect(screen.getByTestId('connectors-cua-card')).toBeInTheDocument();
    expect(screen.getByTestId('cua-driver-switch')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('cua-browser-runtime-badge')).toBeInTheDocument();
    expect(screen.getByTestId('connector-card-mcp-filesystem')).toBeInTheDocument();
    expect(screen.getByTestId('connector-cat-office')).toBeInTheDocument();

    catSpy.mockRestore();
    listSpy.mockRestore();
    accSpy.mockRestore();
    compSpy.mockRestore();
    permSpy.mockRestore();
  });

  it('supports custom BOT sidebarSections create, rename, move-to-group, and delete in official mode', async () => {
    const bots = [
      makeAgent('bot-1', '研发助手'),
      makeAgent('bot-2', '运维值班'),
      makeAgent('bot-3', '设计搭档'),
    ];
    const updateSettingsSpy = vi.fn().mockImplementation(async (patch) => {
      const cur = useSessionStore.getState().hostSettings;
      useSessionStore.setState({ hostSettings: { ...cur, ...patch } });
    });

    useSessionStore.setState({
      hostSettings: {
        pinnedAgentIds: ['bot-1'],
        sidebarSections: [{ id: 'sec-1', name: '核心团队', agentIds: ['bot-2'] }],
        notifications: { isEnabled: false },
      },
      updateHostSettings: updateSettingsSpy,
    });
    useRosterStore.setState({
      agents: bots,
      selectedAgentId: 'bot-1',
      listArrangement: 'official',
      collapsedSections: { pending: false, running: false, unread: false, read: false, custom: {} },
    });

    render(<Sidebar />);

    expect(screen.getByTestId('sidebar-official-groups')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-section-pinned')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-section-sec-1')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-section-others')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-section-count-sec-1')).toHaveTextContent('1');

    // Open + menu -> 新建分组 modal -> create new section
    await userEvent.click(screen.getByTestId('sidebar-new-btn'));
    await userEvent.click(screen.getByTestId('sidebar-new-section-btn'));
    expect(screen.getByTestId('new-section-modal')).toBeInTheDocument();
    await userEvent.type(screen.getByTestId('new-section-name-input'), '日常协作');
    await userEvent.click(screen.getByTestId('new-section-bot-bot-3'));
    await userEvent.click(screen.getByTestId('new-section-submit-btn'));

    await waitFor(() => expect(updateSettingsSpy).toHaveBeenCalled());
    const latestSections = useSessionStore.getState().hostSettings.sidebarSections ?? [];
    expect(latestSections.some((s) => s.name === '日常协作' && s.agentIds.includes('bot-3'))).toBe(true);

    // Context menu -> Move to Group on bot-3
    fireEvent.contextMenu(screen.getByTestId('sidebar-agent-bot-3'));
    await userEvent.click(screen.getByTestId('sidebar-menu-move-group'));
    await userEvent.click(screen.getByTestId('sidebar-move-to-section-sec-1'));
    await waitFor(() => {
      const sec1 = (useSessionStore.getState().hostSettings.sidebarSections ?? []).find(
        (s) => s.id === 'sec-1',
      );
      expect(sec1?.agentIds).toContain('bot-3');
    });

    // Inline rename sec-1
    await userEvent.click(screen.getByTestId('sidebar-section-rename-sec-1'));
    const renameInput = screen.getByTestId('sidebar-section-rename-input-sec-1');
    await userEvent.clear(renameInput);
    await userEvent.type(renameInput, '核心研发{enter}');
    await waitFor(() => {
      const sec1 = (useSessionStore.getState().hostSettings.sidebarSections ?? []).find(
        (s) => s.id === 'sec-1',
      );
      expect(sec1?.name).toBe('核心研发');
    });

    // Delete sec-1
    await userEvent.click(screen.getByTestId('sidebar-section-delete-sec-1'));
    await waitFor(() => {
      const remaining = useSessionStore.getState().hostSettings.sidebarSections ?? [];
      expect(remaining.some((s) => s.id === 'sec-1')).toBe(false);
    });
  });

  it('renders Group Chat member attribution and Composer quick @Member strip', async () => {
    const m1 = makeAgent('m1', '研发助手', { avatarShape: 'hex', avatarColor: '#2563EB' });
    const m2 = makeAgent('m2', '运维助手', { avatarShape: 'cloud', avatarColor: '#7C3AED' });
    const grp = makeAgent('grp-1', '发布协作群', { isGroup: true, memberIds: ['m1', 'm2'] });

    useRosterStore.setState({ agents: [grp, m1, m2], selectedAgentId: 'grp-1' });
    useChatStore.setState({ draftByAgent: {} });

    const sugSpy = vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: false,
      aiEnabled: false,
      quickPhrases: [],
      aiSuggestions: [],
      frequentSuggestions: [],
      completionCandidates: [],
      learningEnabled: false,
      localCompletionEnabled: false,
      suggestions: [],
      items: [],
      source: 'disabled',
      cached: false,
      lang: 'zh',
      agentId: 'grp-1',
      requestId: 'r1',
      historyId: 'h1',
    });
    const plugSpy = vi.spyOn(api, 'listPlugins').mockResolvedValue({ ok: true, machines: [] });

    render(
      <>
        <TranscriptEntryCard
          agentId="grp-1"
          isGroup
          allEntries={[]}
          allImages={[]}
          showAuthorHeader
          onOpenToolDrawer={() => {}}
          item={{
            kind: 'entry',
            entry: {
              id: 'msg-g1',
              kind: 'message',
              role: 'assistant',
              content: '桌面端与网页端已升至 1.7.0',
              author: { id: 'm1', name: '研发助手' },
              timestampMs: Date.now(),
            } as unknown as import('@rokbot/protocol').TolerantTranscriptEntry,
          }}
        />
        <Composer agent={grp} />
      </>,
    );

    expect(screen.getByTestId('group-speaker-avatar-m1')).toBeInTheDocument();
    expect(screen.getByTestId('group-speaker-header')).toHaveTextContent('研发助手');
    expect(screen.getByTestId('composer-group-mention-strip')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('quick-mention-m2'));
    expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('@运维助手 ');

    sugSpy.mockRestore();
    plugSpy.mockRestore();
  });

  it('renders floating VoiceCallOverlay inside ChatPane without hiding chat or composer, and opens settings/transcript', async () => {
    const bot = makeAgent('bot-v1', '研发助手');
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-v1' });
    useUiStore.setState({ voiceCallAgentId: 'bot-v1' });
    useChatStore.setState({
      entriesByAgent: { 'bot-v1': [] },
      draftByAgent: {},
      openChat: vi.fn().mockResolvedValue(undefined),
    });

    const optsSpy = vi.spyOn(api, 'getVoiceOptions').mockResolvedValue({
      voices: [
        { id: 'gentle-female', name: '温柔女声' },
        { id: 'calm-narrator', name: '沉稳解说' },
      ],
      speeds: [0.75, 1.0, 1.25, 1.5],
      defaults: { voiceId: '', speed: 1.0 },
    });
    const prefSpy = vi.spyOn(api, 'updateVoicePreference').mockResolvedValue(undefined);
    const sentFrames: string[] = [];
    const origWs = globalThis.WebSocket;
    class FakeWebSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        setTimeout(() => this.onopen?.(), 0);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        this.readyState = 3;
      }
    }
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
    const sessSpy = vi.spyOn(api, 'createVoiceSession').mockResolvedValue({
      websocketUrl: 'ws://127.0.0.1:18081/local/voice/ws',
      clientSecret: 'sec-123',
      expiresAt: Date.now() + 60_000,
    } as unknown as import('@rokbot/protocol').VoiceSessionResponse);
    const sugSpy = vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: false,
      aiEnabled: false,
      quickPhrases: [],
      aiSuggestions: [],
      frequentSuggestions: [],
      completionCandidates: [],
      learningEnabled: false,
      localCompletionEnabled: false,
      suggestions: [],
      items: [],
      source: 'disabled',
      cached: false,
      lang: 'zh',
      agentId: 'bot-v1',
      requestId: 'r1',
      historyId: 'h1',
    });
    const plugSpy = vi.spyOn(api, 'listPlugins').mockResolvedValue({ ok: true, machines: [] });

    render(<ChatPane />);

    const overlay = screen.getByTestId('voice-call-overlay');
    expect(overlay).toBeInTheDocument();
    // Must be floating pointer-events-none overlay (NEVER opaque fixed inset-0)
    expect(overlay.className).toContain('pointer-events-none');
    expect(overlay.className).not.toContain('inset-0');
    // Chat transcript & Composer remain visible and interactive underneath!
    expect(screen.getByTestId('transcript-list')).toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toBeInTheDocument();

    // Open Call Settings drawer
    await userEvent.click(screen.getByTestId('voice-call-settings-btn'));
    expect(screen.getByTestId('voice-call-settings-panel')).toBeInTheDocument();
    expect(screen.getByTestId('voice-pill-auto')).toHaveTextContent('自动 (按 Bot 匹配)');
    await userEvent.click(screen.getByTestId('voice-speed-reset-btn'));
    expect(prefSpy).toHaveBeenCalled();

    // Open Live Transcript & send text over active Voice WebSocket
    await userEvent.click(screen.getByTestId('voice-call-transcript-btn'));
    await userEvent.type(screen.getByTestId('voice-call-send-input'), '发版进度如何');
    await userEvent.click(screen.getByTestId('voice-call-send-btn'));
    await waitFor(() => {
      expect(
        sentFrames.some((f) => f.includes('conversation.item.create') && f.includes('发版进度如何')),
      ).toBe(true);
    });

    (globalThis as unknown as { WebSocket: unknown }).WebSocket = origWs;
    optsSpy.mockRestore();
    prefSpy.mockRestore();
    sessSpy.mockRestore();
    sugSpy.mockRestore();
    plugSpy.mockRestore();
  });

  it('resets LivingAvatar imgFailed when avatarUrl/avatarDataUrl changes and supports all 4 Avatar Studio flows', async () => {
    // 1. LivingAvatar resets imgFailed when new avatarDataUrl/avatarUrl arrives
    const { rerender } = render(
      <RokBotLivingAvatar
        id="av-1"
        name="Ava"
        avatarUrl="/avatars/broken.png"
        size={48}
      />,
    );
    const brokenImg = screen.getByAltText('Ava');
    fireEvent.error(brokenImg);
    // Falls back to living SVG when image fails
    expect(screen.queryByAltText('Ava')).not.toBeInTheDocument();

    // Updating avatarDataUrl resets imgFailed so new image renders immediately
    rerender(
      <RokBotLivingAvatar
        id="av-1"
        name="Ava"
        avatarDataUrl="data:image/png;base64,iVBORw0KGgo="
        size={48}
      />,
    );
    expect(screen.getByAltText('Ava')).toBeInTheDocument();

    // 2. Full Avatar Studio modal flows in BotDetailPanel
    const bot = makeAgent('bot-av', 'AvatarBot', {
      avatarUrl: '/avatars/bot-av.png',
      avatarShape: 'blob',
      avatarColor: '#2563EB',
    });
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-av' });
    useUiStore.setState({ rightPanelTab: 'detail', rightPanelOpen: true });

    const modelSpy = vi.spyOn(api, 'getModelConfig').mockResolvedValue({
      ok: true,
      config: GOLDEN_MODEL_ROUTING.config as ModelRoutingConfig,
      configured: true,
      needsModel: false,
      reload: { revision: '1', status: 'applied', error: null, updatedAt: new Date().toISOString() },
      canConfigureModel: true,
    });
    const updateAgentSpy = vi
      .spyOn(api, 'updateAgent')
      .mockImplementation(async (_id, patch) => ({ ...bot, ...patch }) as AgentSummary);
    const genSpy = vi.spyOn(api, 'generateAvatar').mockResolvedValue({
      imageBase64: 'iVBORw0KGgo=',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    const setBytesSpy = vi
      .spyOn(api, 'setAgentAvatarBytes')
      .mockImplementation(async (_id, b64) => ({
        ...bot,
        avatarUrl: b64 ? '/avatars/bot-av.png?v=2' : null,
        avatarDataUrl: b64 ? `data:image/png;base64,${b64}` : null,
      }));

    render(<BotDetailPanel />);
    await userEvent.click(screen.getByTestId('detail-avatar-studio-btn'));
    expect(screen.getByTestId('avatar-studio-modal')).toBeInTheDocument();

    // Flow 1: Custom organic shape & color
    await userEvent.click(screen.getByTestId('avatar-studio-shape-hex'));
    await waitFor(() => expect(updateAgentSpy).toHaveBeenCalledWith('bot-av', { avatarShape: 'hex' }));
    await userEvent.click(screen.getByTestId('avatar-studio-color-7C3AED'));
    await waitFor(() =>
      expect(updateAgentSpy).toHaveBeenCalledWith('bot-av', { avatarColor: '#7C3AED' }),
    );

    // Flow 3: AI generate with preset chip + apply
    await userEvent.click(screen.getByTestId('avatar-preset-cyber-engineer'));
    expect((screen.getByTestId('avatar-studio-prompt-input') as HTMLInputElement).value).toContain(
      '赛博',
    );
    await userEvent.click(screen.getByTestId('avatar-studio-generate-btn'));
    await waitFor(() => expect(screen.getByTestId('avatar-studio-preview-img')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('avatar-studio-apply-btn'));
    await waitFor(() => expect(setBytesSpy).toHaveBeenCalledWith('bot-av', 'iVBORw0KGgo='));

    // Flow 4: Reopen and Clear custom avatar -> restores living Bot
    await userEvent.click(screen.getByTestId('detail-avatar-studio-btn'));
    await userEvent.click(screen.getByTestId('avatar-studio-clear-btn'));
    await waitFor(() => expect(setBytesSpy).toHaveBeenCalledWith('bot-av', ''));

    modelSpy.mockRestore();
    updateAgentSpy.mockRestore();
    genSpy.mockRestore();
    setBytesSpy.mockRestore();
  });
});
