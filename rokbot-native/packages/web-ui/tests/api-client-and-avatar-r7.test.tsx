import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSummary } from '@rokbot/protocol';
import {
  ALL_AVATAR_SHAPES,
  AVATAR_SHAPE_PATHS,
  CANONICAL_AVATAR_COLORS,
  getAvatarShapePath,
  PICKER_AVATAR_SHAPES,
  resolveAvatarColorHex,
  resolveAvatarShape,
  type OrganicAvatarShapeId,
} from '@/lib/avatar-shapes';
import { RokBotLivingAvatar, resolveAvatarStyle } from '@/components/common/LivingAvatar';
import {
  RokBotApi,
  normalizeSuggestionUpdatedAt,
} from '@/transport/api-client';
import type { RokBotTransport } from '@/transport/transport';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeMockTransport() {
  const rpc = vi.fn().mockResolvedValue({});
  const request = vi.fn().mockResolvedValue({ data: {} });
  const transport = {
    mode: 'browser',
    routeType: 'direct',
    assetUrl: (p: string) => (p.startsWith('http') || p.startsWith('data:') ? p : `http://host${p}`),
    rpc,
    request,
    saveFile: vi.fn(),
    init: vi.fn(),
    pair: vi.fn(),
    listAccounts: vi.fn(),
    getActiveAccount: vi.fn(),
    switchAccount: vi.fn(),
    removeAccount: vi.fn(),
    openEventStream: vi.fn(),
    onConnectionState: vi.fn(),
  } as unknown as RokBotTransport;
  return { transport, rpc, request };
}

function makeMember(id: string, name: string): AgentSummary {
  return {
    id,
    name,
    title: '',
    description: '',
    role: 'assistant',
    createdAtMs: 1,
    updatedAtMs: 1,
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
    lastActivityAt: 0,
    awaitingUserResponse: null,
    notificationsEnabled: false,
    notifyOnUpdatesEnabled: true,
    isHiddenFromSidebar: false,
    origin: 'user',
    isGroup: false,
    memberIds: [],
  };
}

describe('RokBotApi R7 endpoints and suggestion updatedAt normalization', () => {
  it('exposes all R7 search, voice replay, profile, phrases, message mutation, and link preview methods', async () => {
    const { transport, rpc, request } = makeMockTransport();
    const client = new RokBotApi(transport);

    rpc.mockResolvedValueOnce({ ok: true, query: 'hello', bots: [], matches: [{ entryId: 'e1', snippet: 'hello', timestampMs: 1 }], items: [{ entryId: 'e1', snippet: 'hello', timestampMs: 1 }] });
    const sm = await client.searchMessages({ query: 'hello', limit: 20 });
    expect(rpc).toHaveBeenCalledWith('searchMessages', { query: 'hello', limit: 20 });
    expect(sm.items).toHaveLength(1);

    rpc.mockResolvedValueOnce({ ok: true, items: [{ entryId: 'e2', snippet: 'hit', timestampMs: 2 }] });
    const sc = await client.searchConversation('bot-1', 'hit', 42);
    expect(rpc).toHaveBeenCalledWith('searchConversation', { agentId: 'bot-1', query: 'hit', beforeSeq: 42 });
    expect(sc.items[0]?.entryId).toBe('e2');

    request.mockResolvedValueOnce({ data: { ok: true, audioBase64: 'AAAA', mimeType: 'audio/wav', source: 'cache' } });
    const rep = await client.replayVoiceTurn({
      agentId: 'bot-1',
      speaker: 'assistant',
      text: 'Hi',
      voice: { voiceId: 'alloy', speed: 1.2 },
      callId: 'c1',
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        path: '/local/voice/replay',
        body: { agentId: 'bot-1', speaker: 'assistant', text: 'Hi', voice: { voiceId: 'alloy', speed: 1.2 }, callId: 'c1' },
      }),
    );
    expect(rep.audioBase64).toBe('AAAA');

    request.mockResolvedValueOnce({ data: { displayName: 'Alice', avatarDataUrl: null } });
    await client.updateProfile({ displayName: 'Alice' });
    expect(request).toHaveBeenCalledWith({
      method: 'PUT',
      path: '/local/profile',
      body: { displayName: 'Alice' },
    });

    request.mockResolvedValueOnce({ data: { ok: true } });
    await client.deleteProfileAvatar();
    expect(request).toHaveBeenCalledWith({ method: 'DELETE', path: '/local/profile/avatar' });

    request.mockResolvedValueOnce({ data: {} });
    await client.changePassword('oldpass', 'newpass');
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      path: '/local/account/password',
      body: { currentPassword: 'oldpass', newPassword: 'newpass' },
    });

    request.mockResolvedValueOnce({ data: { quickPhrases: [{ id: 'p1', text: 'Updated' }], updatedAt: 1734000000000 } });
    const qp = await client.updateQuickPhrase('p1', 'Updated');
    expect(request).toHaveBeenCalledWith({
      method: 'PUT',
      path: '/local/suggestions/phrases/p1',
      body: { text: 'Updated' },
    });
    expect(qp.updatedAt).toBe(new Date(1734000000000).toISOString());

    request.mockResolvedValueOnce({ data: { quickPhrases: [], updatedAt: '2026-12-13T00:00:00.000Z' } });
    const reordered = await client.reorderQuickPhrases(['p2', 'p1']);
    expect(reordered.updatedAt).toBe('2026-12-13T00:00:00.000Z');

    request.mockResolvedValueOnce({ data: {} });
    await client.clearSuggestionHabits();
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      path: '/local/suggestions/habits/clear',
      body: {},
    });

    rpc.mockResolvedValueOnce({ ok: true, agentId: 'bot-1', entry: { id: 'e1', kind: 'message' }, rerun: true, branchedIds: ['e2'] });
    await client.editMessage('bot-1', 'e1', 'Edited text', true);
    expect(rpc).toHaveBeenCalledWith('editMessage', {
      agentId: 'bot-1',
      entryId: 'e1',
      content: 'Edited text',
      rerun: true,
    });

    rpc.mockResolvedValueOnce({ ok: true, accepted: true, agentId: 'bot-1', branchedIds: ['e2'] });
    await client.regenerateMessage('bot-1', 'e2');
    expect(rpc).toHaveBeenCalledWith('regenerateMessage', { agentId: 'bot-1', entryId: 'e2' });

    rpc.mockResolvedValueOnce({ ok: true, agent: makeMember('b-new', 'Branch'), transcript: [], branchedFrom: { agentId: 'bot-1', entryId: 'e2' } });
    await client.branchConversation('bot-1', 'e2', 'My Branch');
    expect(rpc).toHaveBeenCalledWith('branchConversation', {
      id: 'bot-1',
      toEntryId: 'e2',
      name: 'My Branch',
    });

    request.mockResolvedValueOnce({
      data: {
        ok: true,
        cached: false,
        preview: {
          url: 'https://example.com',
          canonicalUrl: 'https://example.com',
          title: 'Example',
          description: 'Desc',
          siteName: 'Example',
          hostname: 'example.com',
          imageDataUrl: null,
          faviconDataUrl: null,
          fetchedAt: 1,
        },
      },
    });
    const lp = await client.getLinkPreview('https://example.com');
    expect(request).toHaveBeenCalledWith({
      method: 'POST',
      path: '/local/link-preview',
      body: { url: 'https://example.com' },
    });
    expect(lp.preview?.title).toBe('Example');
  });

  it('normalizes both ISO-8601 string and numeric epoch updatedAt in suggestion payloads', async () => {
    expect(normalizeSuggestionUpdatedAt('2026-12-13T10:00:00.000Z')).toBe('2026-12-13T10:00:00.000Z');
    expect(normalizeSuggestionUpdatedAt(1734000000000)).toBe(new Date(1734000000000).toISOString());
    expect(normalizeSuggestionUpdatedAt(1734000000)).toBe(new Date(1734000000 * 1000).toISOString());
    expect(normalizeSuggestionUpdatedAt(null)).toBeNull();

    const { transport, request } = makeMockTransport();
    const client = new RokBotApi(transport);
    request.mockResolvedValueOnce({
      data: {
        enabled: true,
        aiEnabled: true,
        completionEnabled: true,
        learningEnabled: true,
        localCompletionEnabled: false,
        quickPhrases: [],
        updatedAt: 1734000000000,
      },
    });
    const settings = await client.getSuggestionsSettings();
    expect(settings.updatedAt).toBe(new Date(1734000000000).toISOString());
  });
});

describe('LivingAvatar & avatar-shapes R7 parity', () => {
  it('maps official style alias to orb and supports all 20 picker shapes + 12 canonical colors', () => {
    expect(resolveAvatarStyle('official')).toBe('orb');
    expect(resolveAvatarStyle('OFFICIAL')).toBe('orb');
    expect(resolveAvatarStyle('chassis')).toBe('chassis');

    const expected20: OrganicAvatarShapeId[] = [
      'blob',
      'cloud',
      'square',
      'sparkle',
      'clover',
      'heart',
      'flower',
      'teardrop',
      'tablet',
      'wedge',
      'house',
      'star',
      'hex',
      'squircle',
      'pebble',
      'shield',
      'gem',
      'dome',
      'leaf',
      'egg',
    ];
    expect(PICKER_AVATAR_SHAPES).toHaveLength(20);
    expect(ALL_AVATAR_SHAPES).toHaveLength(21);
    const pickerPaths = new Set(PICKER_AVATAR_SHAPES.map((s) => s.path));
    expect(pickerPaths.size).toBe(20);
    for (const id of [...expected20, 'tile' as OrganicAvatarShapeId]) {
      const resolved = resolveAvatarShape(id);
      expect(resolved?.id).toBe(id);
      expect(getAvatarShapePath(id)).toBe(AVATAR_SHAPE_PATHS[id]);
    }
    expect(resolveAvatarShape('squircle')?.id).toBe('squircle');
    expect(resolveAvatarShape('pebble')?.id).toBe('pebble');
    expect(resolveAvatarShape('rounded')?.id).toBe('tile');
    // Distinct silhouettes for previously collapsed shapes
    expect(AVATAR_SHAPE_PATHS.clover).not.toBe(AVATAR_SHAPE_PATHS.cloud);
    expect(AVATAR_SHAPE_PATHS.sparkle).not.toBe(AVATAR_SHAPE_PATHS.star);
    expect(AVATAR_SHAPE_PATHS.flower).not.toBe(AVATAR_SHAPE_PATHS.star);
    expect(AVATAR_SHAPE_PATHS.tablet).not.toBe(AVATAR_SHAPE_PATHS.tile);
    expect(AVATAR_SHAPE_PATHS.teardrop).not.toBe(AVATAR_SHAPE_PATHS.blob);

    // 12 canonical named colors + Tailwind hex compat
    expect(Object.keys(CANONICAL_AVATAR_COLORS)).toHaveLength(12);
    for (const [name, hex] of Object.entries(CANONICAL_AVATAR_COLORS)) {
      expect(resolveAvatarColorHex(name)).toBe(hex);
    }
    expect(resolveAvatarColorHex('#2563eb')).toBe('#2563EB');
    expect(resolveAvatarColorHex('#0f8')).toBe('#00FF88');
    expect(resolveAvatarColorHex('#1084fecc')).toBe('#1084FE');
  });

  it('renders custom avatarUrl/avatarDataUrl BEFORE 2x2 group mosaic and falls back to mosaic on error', () => {
    const members = [makeMember('m1', 'A'), makeMember('m2', 'B')];
    render(
      <RokBotLivingAvatar
        id="grp-custom"
        name="Design Group"
        isGroup
        memberAgents={members}
        avatarStyle="official"
        avatarShape="clover"
        avatarDataUrl="data:image/png;base64,iVBORw0KGgo="
        size={48}
      />,
    );

    expect(screen.getByTestId('group-avatar-custom-grp-custom')).toBeInTheDocument();
    expect(screen.queryByTestId('group-avatar-grp-custom')).not.toBeInTheDocument();
    const img = screen.getByAltText('Design Group');
    expect(img).toBeInTheDocument();

    // If custom image fails to load, gracefully falls back to 2x2 group mosaic
    fireEvent.error(img);
    expect(screen.getByTestId('group-avatar-grp-custom')).toBeInTheDocument();
  });
});
