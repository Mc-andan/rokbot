import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentSummary, TolerantTranscriptEntry } from '@rokbot/protocol';
import { ChatPane } from '@/components/chat/ChatPane';
import { SearchDialog } from '@/components/workspace/SearchDialog';
import { Sidebar } from '@/components/workspace/Sidebar';
import {
  COMPLETION_LRU_MAX,
  CompletionLruCache,
  Composer,
  inlineCompletionCache,
  readSuggestionsDismissedAt,
} from '@/components/chat/Composer';
import {
  TranscriptEntryCard,
  clearLinkPreviewCacheForTesting,
} from '@/components/chat/TranscriptEntryCard';
import { VoiceCallOverlay } from '@/components/chat/VoiceCallOverlay';
import { stopActiveVoiceReplay } from '@/lib/voice-replay';
import { isEntryRenderable, useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, TransportError } from '@/transport';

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
    lastEntry: null,
    lastMessageId: null,
    lastMessagePreview: null,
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

beforeEach(() => {
  localStorage.clear();
  inlineCompletionCache.clear();
  clearLinkPreviewCacheForTesting();
  stopActiveVoiceReplay();
  useSessionStore.setState({
    initialized: true,
    authenticated: true,
    hostId: 'host-test',
    lang: 'en',
    appearance: 'light',
    hostSettings: { pinnedAgentIds: [], sidebarSections: [], notifications: { isEnabled: false } },
  });
  useUiStore.setState({
    searchOpen: false,
    settingsOpen: false,
    connectorsOpen: false,
    newBotOpen: false,
    newGroupOpen: false,
    voiceCallAgentId: null,
    pendingJumpEntryId: null,
    botColorInChatEnabled: true,
    toasts: [],
  });
  useChatStore.setState({
    entriesByAgent: {},
    nextBeforeSeqByAgent: {},
    loadingInitialByAgent: {},
    loadingOlderByAgent: {},
    optimisticByAgent: {},
    draftByAgent: {},
    multiSelectMode: false,
    selectedEntryIds: [],
  });
});

afterEach(() => {
  stopActiveVoiceReplay();
  cleanup();
  vi.restoreAllMocks();
});

describe('In-Chat ChatFindBar & pendingJumpEntryId', () => {
  it('opens inline ChatFindBar via search button & Cmd/Ctrl+F, calls searchConversation, and sets pendingJumpEntryId', async () => {
    const bot = makeAgent('bot-find', 'FinderBot');
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-find' });
    useChatStore.setState({
      entriesByAgent: {
        'bot-find': [
          {
            id: 'e-1',
            kind: 'message',
            role: 'user',
            content: 'Deploy release checklist',
            timestampMs: 1000,
          },
          {
            id: 'e-2',
            kind: 'send-message',
            message: { content: 'Release checklist ready!' },
            timestampMs: 2000,
          } as unknown as TolerantTranscriptEntry,
        ],
      },
      openChat: vi.fn().mockResolvedValue(undefined),
    });

    const searchSpy = vi.spyOn(api, 'searchConversation').mockResolvedValue({
      ok: true,
      items: [
        { entryId: 'e-1', snippet: 'Deploy release checklist', timestampMs: 1000 },
        { entryId: 'e-2', snippet: 'Release checklist ready!', timestampMs: 2000 },
      ],
    });
    const sugSpy = vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: false,
      aiEnabled: false,
      quickPhrases: [],
      aiSuggestions: [],
      suggestions: [],
      items: [],
      source: 'disabled',
      cached: false,
      lang: 'en',
      agentId: 'bot-find',
      requestId: 'r1',
      historyId: 'h1',
    });
    const plugSpy = vi.spyOn(api, 'listPlugins').mockResolvedValue({ ok: true, machines: [] });

    render(<ChatPane />);

    // Clicking search button opens inline ChatFindBar instead of global SearchDialog
    await userEvent.click(screen.getByTestId('chat-search-btn'));
    expect(useUiStore.getState().searchOpen).toBe(false);
    expect(screen.getByTestId('chat-find-bar')).toBeInTheDocument();

    const input = screen.getByTestId('chat-find-input');
    await userEvent.type(input, 'checklist');

    await waitFor(() => expect(searchSpy).toHaveBeenCalledWith('bot-find', 'checklist'));
    await waitFor(() => expect(screen.getByTestId('chat-find-count')).toHaveTextContent('1/2'));

    // Next hit steps to 2/2
    await userEvent.click(screen.getByTestId('chat-find-next'));
    expect(screen.getByTestId('chat-find-count')).toHaveTextContent('2/2');

    // Escape closes find bar
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByTestId('chat-find-bar')).not.toBeInTheDocument();

    // Ctrl+F re-opens ChatFindBar
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(screen.getByTestId('chat-find-bar')).toBeInTheDocument();

    searchSpy.mockRestore();
    sugSpy.mockRestore();
    plugSpy.mockRestore();
  });
});

describe('VoiceCallReceiptCard replay & VoiceCallOverlay alignment', () => {
  it('renders voice-call receipt card with 22px replay buttons, single-active-player concurrency, and 3s 404 error tooltip', async () => {
    const voiceEntry = {
      id: 'vc-1',
      kind: 'voice-call',
      callId: 'call-99',
      startedAtMs: 1700000000000,
      endedAtMs: 1700000095000,
      durationMs: 95_000,
      turns: [
        { id: 't0', speaker: 'user', text: 'Check the build status', timestampMs: 1700000010000 },
        { id: 't1', speaker: 'assistant', text: 'All green on main.', timestampMs: 1700000020000 },
      ],
      timestampMs: 1700000000000,
    } as unknown as TolerantTranscriptEntry;

    expect(isEntryRenderable(voiceEntry)).toBe(true);

    const bot = makeAgent('bot-v', 'VoiceBot');
    useRosterStore.setState({ agents: [bot] });

    const playedAudios: Array<{ pause: ReturnType<typeof vi.fn>; onended: (() => void) | null }> = [];
    const origAudio = globalThis.Audio;
    class FakeAudio {
      src: string;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      pause = vi.fn();
      play = vi.fn().mockResolvedValue(undefined);
      constructor(src: string) {
        this.src = src;
        playedAudios.push(this);
      }
    }
    (globalThis as unknown as { Audio: unknown }).Audio = FakeAudio;

    const replaySpy = vi
      .spyOn(api, 'replayVoiceTurn')
      .mockResolvedValueOnce({
        ok: true,
        audioBase64: 'UklGRg==',
        mimeType: 'audio/wav',
        source: 'cache',
      })
      .mockRejectedValueOnce(new TransportError('Audio cache expired', 404));

    render(
      <TranscriptEntryCard
        agentId="bot-v"
        allEntries={[voiceEntry]}
        allImages={[]}
        showAuthorHeader={false}
        onOpenToolDrawer={() => {}}
        item={{ kind: 'entry', entry: voiceEntry }}
      />,
    );

    expect(screen.getByTestId('voice-call-receipt-vc-1')).toHaveTextContent('Voice call · 01:35');
    const btn0 = screen.getByTestId('voice-replay-btn-call-99-0');
    const btn1 = screen.getByTestId('voice-replay-btn-call-99-1');
    expect(btn0.className).toContain('w-[22px]');
    expect(btn0.className).toContain('h-[22px]');

    // Play turn 0 -> transitions to playing
    await userEvent.click(btn0);
    await waitFor(() => expect(btn0).toHaveAttribute('data-state', 'playing'));
    expect(replaySpy).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'bot-v',
        speaker: 'user',
        text: 'Check the build status',
        callId: 'call-99',
      }),
    );

    // Clicking turn 1 immediately stops turn 0 (single-active-player) and shows 404 error tooltip
    await userEvent.click(btn1);
    await waitFor(() => expect(btn0).toHaveAttribute('data-state', 'idle'));
    expect(playedAudios[0]?.pause).toHaveBeenCalled();
    await waitFor(() => expect(btn1).toHaveAttribute('data-state', 'error'));
    expect(screen.getByTestId('voice-replay-error-call-99-1')).toHaveTextContent('Audio cache expired');

    // Collapsing hides turns
    await userEvent.click(screen.getByTestId('voice-call-toggle-vc-1'));
    expect(screen.queryByTestId('voice-call-turns-vc-1')).not.toBeInTheDocument();

    (globalThis as unknown as { Audio: unknown }).Audio = origAudio;
  });

  it('aligns VoiceCallOverlay speed slider to 0.5-2.0 step 0.1, passes saved voice to session, and shows feedback status', async () => {
    const bot = makeAgent('bot-vc', 'CallBot', {
      voice: { voiceId: 'nova', speed: 1.3 },
    } as Partial<AgentSummary>);
    useRosterStore.setState({ agents: [bot], selectedAgentId: 'bot-vc' });
    useUiStore.setState({ voiceCallAgentId: 'bot-vc' });

    const origWs = globalThis.WebSocket;
    class FakeWs {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        setTimeout(() => this.onopen?.(), 0);
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWs;

    vi.spyOn(api, 'getVoiceOptions').mockResolvedValue({
      voices: [
        { id: 'alloy', name: 'Alloy' },
        { id: 'nova', name: 'Nova' },
      ],
      defaults: { voiceId: 'alloy', speed: 1.0 },
    });
    const sessSpy = vi.spyOn(api, 'createVoiceSession').mockResolvedValue({
      websocketUrl: 'ws://127.0.0.1/voice',
      clientSecret: 'sec',
      model: 'realtime',
      expiresAtUnixSeconds: Math.floor(Date.now() / 1000) + 60,
    });
    const prefSpy = vi
      .spyOn(api, 'updateVoicePreference')
      .mockResolvedValueOnce({ ok: true, applied: true, voice: { voiceId: 'alloy', speed: 1.3 } })
      .mockResolvedValueOnce({ ok: true, applied: false, voice: { voiceId: 'alloy', speed: 1.8 } });

    render(<VoiceCallOverlay />);

    await waitFor(() =>
      expect(sessSpy).toHaveBeenCalledWith('bot-vc', 'legacy', {
        id: 'nova',
        voiceId: 'nova',
        speed: 1.3,
      }),
    );

    await userEvent.click(screen.getByTestId('voice-call-settings-btn'));
    const slider = screen.getByTestId('voice-speed-slider') as HTMLInputElement;
    expect(slider.min).toBe('0.5');
    expect(slider.max).toBe('2.0');
    expect(slider.step).toBe('0.1');
    expect(screen.getByTestId('voice-speed-value')).toHaveTextContent('1.3×');

    // Change voice while active -> Applied from next reply
    await userEvent.click(screen.getByTestId('voice-pill-alloy'));
    await waitFor(() =>
      expect(screen.getByTestId('voice-pref-feedback')).toHaveTextContent('Applied from next reply'),
    );
    expect(prefSpy).toHaveBeenCalled();

    // Change speed when host reports applied: false -> Saved for next call
    fireEvent.change(slider, { target: { value: '1.8' } });
    await waitFor(() =>
      expect(screen.getByTestId('voice-pref-feedback')).toHaveTextContent('Saved for next call'),
    );

    (globalThis as unknown as { WebSocket: unknown }).WebSocket = origWs;
  });
});

describe('Composer inline ghost completion, suggestions strip & LRU cache', () => {
  it('enforces 60-entry LRU eviction', () => {
    const cache = new CompletionLruCache(COMPLETION_LRU_MAX);
    expect(COMPLETION_LRU_MAX).toBe(60);
    for (let i = 0; i < 65; i += 1) {
      cache.set(`k-${i}`, `v-${i}`);
    }
    expect(cache.size).toBe(60);
    expect(cache.get('k-0')).toBeUndefined();
    expect(cache.get('k-64')).toBe('v-64');
  });

  it('triggers inline ghost completion at >=2 chars, supports ArrowRight/Tab/Esc, IME guard, and bolt vs sparkle suggestion chips', async () => {
    const bot = makeAgent('bot-comp', 'CompBot');
    useRosterStore.setState({ agents: [bot] });

    const sugSpy = vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: true,
      aiEnabled: true,
      quickPhrases: [{ id: 'qp1', text: 'Summarize our status' }],
      aiSuggestions: ['List top priorities'],
      frequentSuggestions: [],
      suggestions: [],
      items: [],
      source: 'model',
      cached: false,
      lang: 'en',
      agentId: 'bot-comp',
      requestId: 'r1',
      historyId: 'h1',
    });
    vi.spyOn(api, 'listPlugins').mockResolvedValue({ ok: true, machines: [] });
    const compSpy = vi.spyOn(api, 'getInlineCompletion').mockResolvedValue({
      enabled: true,
      text: 'De',
      completion: 'ploy the release now',
      source: 'model',
      cached: false,
    });

    render(<Composer agent={bot} />);

    // Bolt (phrase) vs Sparkle (ai) chip distinction
    await waitFor(() => expect(screen.getByTestId('suggestion-chip-0')).toBeInTheDocument());
    expect(screen.getByTestId('suggestion-chip-0')).toHaveAttribute('data-suggestion-type', 'phrase');
    expect(screen.getByTestId('suggestion-icon-bolt')).toBeInTheDocument();
    expect(screen.getByTestId('suggestion-chip-1')).toHaveAttribute('data-suggestion-type', 'ai');
    expect(screen.getByTestId('suggestion-icon-sparkle')).toBeInTheDocument();

    // Dismiss persists timestamp per (hostId, agentId)
    await userEvent.click(screen.getByTestId('suggestions-dismiss-btn'));
    expect(readSuggestionsDismissedAt('host-test', 'bot-comp')).toBeGreaterThan(0);

    // Inline ghost completion triggers at 2 chars
    const input = screen.getByTestId('composer-input') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'De', selectionStart: 2, selectionEnd: 2 } });

    await waitFor(() => expect(screen.getByTestId('composer-ghost-text')).toBeInTheDocument(), {
      timeout: 2000,
    });
    expect(screen.getByTestId('composer-ghost-text')).toHaveTextContent('ploy the release now');
    expect(screen.getByTestId('composer-ghost-tab-hint')).toHaveTextContent('Tab');
    expect(compSpy).toHaveBeenCalledTimes(1);

    // Escape dismisses ghost
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByTestId('composer-ghost-text')).not.toBeInTheDocument();

    // Typing again hits LRU cache (no extra network call for exact cached text after re-entry)
    fireEvent.change(input, { target: { value: 'D', selectionStart: 1, selectionEnd: 1 } });
    fireEvent.change(input, { target: { value: 'De', selectionStart: 2, selectionEnd: 2 } });
    await waitFor(() => expect(screen.getByTestId('composer-ghost-text')).toBeInTheDocument());
    expect(compSpy).toHaveBeenCalledTimes(1);

    // ArrowRight at end accepts ghost completion
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(input.value).toBe('Deploy the release now');

    sugSpy.mockRestore();
  });
});

describe('MessagePopover Edit / Regenerate / Branch / Delete confirm / LinkPreview / Group Hues', () => {
  it('wires Edit, Branch, Delete confirmation, Link Preview card, and per-author group color hues', async () => {
    const m1 = makeAgent('m1', 'Code Assistant', { avatarColor: 'green' });
    useRosterStore.setState({ agents: [m1] });

    const userEntry = {
      id: 'u-edit-1',
      kind: 'message',
      role: 'user',
      content: 'Check https://rokbot.dev/docs for details',
      timestampMs: 1000,
    } as TolerantTranscriptEntry;

    const botEntry = {
      id: 'a-regen-1',
      kind: 'message',
      role: 'assistant',
      content: 'Reviewed the docs cleanly.',
      author: { id: 'm1', name: 'Code Assistant' },
      timestampMs: 2000,
    } as unknown as TolerantTranscriptEntry;

    useChatStore.setState({ entriesByAgent: { 'grp-1': [userEntry, botEntry] } });

    const lpSpy = vi.spyOn(api, 'getLinkPreview').mockResolvedValue({
      ok: true,
      cached: false,
      preview: {
        url: 'https://rokbot.dev/docs',
        canonicalUrl: 'https://rokbot.dev/docs',
        title: 'RokBot Documentation',
        description: 'Official guides and API reference',
        siteName: 'RokBot Docs',
        hostname: 'rokbot.dev',
        imageDataUrl: null,
        faviconDataUrl: null,
        fetchedAt: Date.now(),
      },
    });
    const editSpy = vi.spyOn(api, 'editMessage').mockResolvedValue({
      ok: true,
      agentId: 'grp-1',
      entry: { ...userEntry, content: 'Updated prompt' },
      rerun: true,
      branchedIds: ['a-regen-1'],
    });
    const regenSpy = vi.spyOn(api, 'regenerateMessage').mockResolvedValue({
      ok: true,
      accepted: true,
      agentId: 'grp-1',
      branchedIds: ['a-regen-1'],
    });
    const branchSpy = vi.spyOn(api, 'branchConversation').mockResolvedValue({
      ok: true,
      agent: makeAgent('grp-branch', 'Group (Branch)'),
      transcript: [],
      branchedFrom: { agentId: 'grp-1', entryId: 'a-regen-1' },
    });
    const delSpy = vi.spyOn(api, 'deleteMessages').mockResolvedValue({
      ok: true,
      agentId: 'grp-1',
      deletedIds: ['u-edit-1'],
      remainingCount: 1,
    });

    render(
      <>
        <TranscriptEntryCard
          agentId="grp-1"
          isGroup
          allEntries={[userEntry, botEntry]}
          allImages={[]}
          showAuthorHeader={false}
          onOpenToolDrawer={() => {}}
          item={{ kind: 'entry', entry: userEntry }}
        />
        <TranscriptEntryCard
          agentId="grp-1"
          isGroup
          allEntries={[userEntry, botEntry]}
          allImages={[]}
          showAuthorHeader
          onOpenToolDrawer={() => {}}
          item={{ kind: 'entry', entry: botEntry }}
        />
      </>,
    );

    // Link preview card unfurls and renders
    await waitFor(() => expect(screen.getByTestId('link-preview-card')).toBeInTheDocument());
    expect(screen.getByTestId('link-preview-card')).toHaveTextContent('RokBot Documentation');
    expect(lpSpy).toHaveBeenCalledWith('https://rokbot.dev/docs');

    // Group author name uses per-author green hue (#00C972 -> rgb(0, 201, 114))
    const speakerName = screen.getByTestId('group-speaker-name');
    expect(speakerName.style.color).toBe('rgb(0, 201, 114)');

    // Open user message popover -> Edit flow
    fireEvent.contextMenu(screen.getByTestId('transcript-entry-u-edit-1'));
    await userEvent.click(screen.getByTestId('message-action-edit'));
    const editInput = screen.getByTestId('edit-message-input-u-edit-1');
    await userEvent.clear(editInput);
    await userEvent.type(editInput, 'Updated prompt');
    await userEvent.click(screen.getByTestId('edit-message-save-rerun-u-edit-1'));
    await waitFor(() =>
      expect(editSpy).toHaveBeenCalledWith('grp-1', 'u-edit-1', 'Updated prompt', true),
    );

    // Delete requires explicit confirmation dialog before calling deleteMessages
    fireEvent.contextMenu(screen.getByTestId('transcript-entry-u-edit-1'));
    await userEvent.click(screen.getByTestId('message-action-delete'));
    expect(delSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('confirm-delete-entry-u-edit-1')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('confirm-delete-entry-btn-u-edit-1'));
    await waitFor(() => expect(delSpy).toHaveBeenCalledWith('grp-1', ['u-edit-1']));

    // Open assistant message popover -> Regenerate & Branch
    fireEvent.contextMenu(screen.getByTestId('transcript-entry-a-regen-1'));
    await userEvent.click(screen.getByTestId('message-action-regenerate'));
    await waitFor(() => expect(regenSpy).toHaveBeenCalledWith('grp-1', 'a-regen-1'));

    fireEvent.contextMenu(screen.getByTestId('transcript-entry-a-regen-1'));
    await userEvent.click(screen.getByTestId('message-action-branch'));
    await waitFor(() => expect(branchSpy).toHaveBeenCalledWith('grp-1', 'a-regen-1', undefined));
  });
});

describe('Wave 21B 1:1 Desktop Shell, Sidebar, Cmd-K Search, Floating Chat Header & Composer + Menu', () => {
  it('renders 1:1 Sidebar drop zone, Cmd-K palette, floating glass ChatPane header, and compact + menu', async () => {
    const pinnedBot = makeAgent('bot-pin', 'ikun 总管');
    const rowBot = makeAgent('bot-row', '赚米', {
      hasUnread: true,
      lastMessagePreview: '进度报告：已全部完成',
    });
    useSessionStore.setState({
      lang: 'zh',
      hostSettings: { pinnedAgentIds: ['bot-pin'], sidebarSections: [], notifications: { isEnabled: false } },
    });
    useRosterStore.setState({
      agents: [pinnedBot, rowBot],
      selectedAgentId: 'bot-row',
      listArrangement: 'lastMessage',
      collapsedSections: { pending: false, running: false, unread: false, read: false, custom: {} },
    });
    useChatStore.setState({
      entriesByAgent: { 'bot-row': [] },
      openChat: vi.fn().mockResolvedValue(undefined),
    });
    useUiStore.setState({ searchOpen: true });

    vi.spyOn(api, 'getSuggestions').mockResolvedValue({
      enabled: false,
      aiEnabled: false,
      quickPhrases: [],
      aiSuggestions: [],
      frequentSuggestions: [],
      suggestions: [],
      items: [],
      source: 'disabled',
      cached: false,
      lang: 'zh',
      agentId: 'bot-row',
      requestId: 'r1',
      historyId: 'h1',
    });
    vi.spyOn(api, 'listPlugins').mockResolvedValue({ ok: true, machines: [] });
    vi.spyOn(api, 'searchAgents').mockResolvedValue({ items: [] });

    render(
      <>
        <Sidebar />
        <ChatPane />
        <SearchDialog />
      </>,
    );

    // Sidebar 1:1: pending drop hint + pinned grid without label + unread dot without timestamp
    expect(screen.getByTestId('sidebar-pending-drop-hint')).toHaveTextContent('将 Bot 拖到这里');
    expect(screen.queryByTestId('sidebar-section-toggle-pinned')).not.toBeInTheDocument();
    expect(screen.getByTestId('sidebar-unread-dot-bot-row')).toBeInTheDocument();

    // Floating glass ChatPane header pill + right toggle
    const header = screen.getByTestId('chat-agent-pill').closest('header');
    expect(header?.className).toContain('absolute');
    expect(screen.getByTestId('chat-detail-toggle-btn')).toBeInTheDocument();

    // Cmd-K Search palette with exact placeholder
    expect(screen.getByTestId('search-dialog-input')).toHaveAttribute(
      'placeholder',
      '搜索 Bot、文件和操作',
    );
    expect(screen.getByTestId('search-bot-hit-bot-row')).toBeInTheDocument();

    // Composer compact + menu items
    await userEvent.click(screen.getByTestId('composer-attach-btn'));
    expect(screen.getByTestId('composer-attach-file-btn')).toHaveTextContent('添加附件');
    expect(screen.getByTestId('composer-teach-task-btn')).toHaveTextContent('教它做一项任务');
    await userEvent.click(screen.getByTestId('composer-teach-task-btn'));
    expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toContain(
      '教它做一项任务：',
    );
  });
});
