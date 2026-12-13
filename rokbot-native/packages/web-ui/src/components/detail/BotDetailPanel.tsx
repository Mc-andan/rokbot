import React, { useEffect, useState } from 'react';
import {
  Bell,
  Brain,
  ChevronLeft,
  Clock,
  Copy,
  FileCode2,
  FolderOpen,
  Globe,
  Palette,
  Plug,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { BOT_AVATAR_STYLES, type BotAvatarStyleId } from '@rokbot/design-tokens';
import type {
  BotToolPermissions,
  InstalledConnector,
  ModelProfile,
  ToolPermissionLevel,
  WorkflowSummary,
} from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type RightPanelTab } from '@/stores/ui-store';
import { api } from '@/transport';
import {
  RokBotLivingAvatar,
  resolveAvatarStyle,
} from '@/components/common/LivingAvatar';
import { Modal } from '@/components/common/Modal';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';
import {
  CanvasSubTab,
  ComputerSubTab,
  ContextSubTab,
  LibrarySubTab,
  RoutinesSubTab,
} from './BotDetailSubTabs';

function fileToBase64Png(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const BotDetailPanel: React.FC<{ isCompact?: boolean }> = ({ isCompact = false }) => {
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const loadAgents = useRosterStore((s) => s.loadAgents);
  const upsertAgent = useRosterStore((s) => s.upsertAgent);
  const deleteAgents = useRosterStore((s) => s.deleteAgents);

  const tab = useUiStore((s) => s.rightPanelTab);
  const setTab = useUiStore((s) => s.setRightPanelTab);
  const setRightPanelOpen = useUiStore((s) => s.setRightPanelOpen);
  const setMobileView = useUiStore((s) => s.setMobileView);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const pushToast = useUiStore((s) => s.pushToast);

  const agent = agents.find((a) => a.id === selectedAgentId) ?? null;

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarPrompt, setAvatarPrompt] = useState('');
  const [avatarGenerating, setAvatarGenerating] = useState(false);
  const [generatedPreview, setGeneratedPreview] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [botProfileId, setBotProfileId] = useState('');
  const [memberAddOpen, setMemberAddOpen] = useState(false);

  const [botPerms, setBotPerms] = useState<BotToolPermissions | null>(null);
  const [connectors, setConnectors] = useState<InstalledConnector[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [proactiveCfg, setProactiveCfg] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (!agent) return;
    setEditName(agent.name);
    setEditTitle(agent.title ?? '');
    setEditDesc(agent.description ?? '');
  }, [agent]);

  useEffect(() => {
    if (!agent || agent.isGroup) return;
    void api
      .getModelConfig()
      .then((res) => {
        setProfiles(res.config.profiles ?? []);
        const route = res.config.botRoutes?.[agent.id];
        setBotProfileId(route?.profileId ?? '');
      })
      .catch(() => undefined);
  }, [agent]);

  useEffect(() => {
    if (!agent) return;
    if (tab === 'tools') {
      void api
        .getBotToolPermissions(agent.id)
        .then(setBotPerms)
        .catch(() =>
          setBotPerms({ agentId: agent.id, defaultLevel: 'ask', tools: {}, connectors: {} }),
        );
      void api.listConnectors().then(setConnectors).catch(() => setConnectors([]));
    } else if (tab === 'skills') {
      void api.getAgentWorkflows(agent.id).then(setWorkflows).catch(() => setWorkflows([]));
    } else if (tab === 'notifications') {
      void api.getBotProactive(agent.id).then(setProactiveCfg).catch(() => setProactiveCfg({}));
    }
  }, [agent, tab]);

  if (!agent) return null;

  const members = agent.isGroup
    ? agents.filter((a) => (agent.memberIds ?? []).includes(a.id))
    : [];

  const currentAvatarStyle = resolveAvatarStyle(
    (agent as { avatarStyle?: string }).avatarStyle,
  );

  const handleStyleChange = async (styleId: BotAvatarStyleId) => {
    // Optimistically update in roster store
    upsertAgent({ ...agent, avatarStyle: styleId } as typeof agent);
    try {
      const updated = await api.setAgentAvatarStyle(agent.id, styleId);
      upsertAgent({ ...updated, avatarStyle: styleId } as typeof agent);
      pushToast(bi('外观样式已更新', 'Appearance style updated', lang), 'success');
    } catch {
      // Keep local preview if older host endpoint is unavailable
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await api.updateAgent(agent.id, {
        name: editName.trim() || agent.name,
        title: editTitle.trim(),
        description: editDesc.trim(),
      });
      upsertAgent(updated);
      setEditOpen(false);
      pushToast(bi('已保存', 'Saved', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed', 'danger');
    }
  };

  const handleGenerateAvatar = async () => {
    if (!avatarPrompt.trim()) return;
    setAvatarGenerating(true);
    try {
      const res = await api.generateAvatar(avatarPrompt.trim(), undefined, agent.id);
      const b64 = res.imageBase64 ?? (res.dataUrl ? res.dataUrl.split(',')[1] : undefined);
      if (b64) {
        setGeneratedPreview(res.dataUrl ?? `data:image/png;base64,${b64}`);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Avatar generation failed', 'danger');
    } finally {
      setAvatarGenerating(false);
    }
  };

  const handleApplyGeneratedAvatar = async () => {
    if (!generatedPreview) return;
    const b64 = generatedPreview.split(',')[1] ?? '';
    try {
      const updated = await api.setAgentAvatarBytes(agent.id, b64);
      upsertAgent(updated);
      setAvatarModalOpen(false);
      setGeneratedPreview(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    }
  };

  const handleRouteChange = async (profileId: string) => {
    setBotProfileId(profileId);
    try {
      const current = await api.getModelConfig();
      const nextBotRoutes = { ...(current.config.botRoutes ?? {}) };
      if (!profileId) {
        delete nextBotRoutes[agent.id];
      } else {
        nextBotRoutes[agent.id] = { profileId, effort: 'default', fallbacks: [] };
      }
      await api.updateModelConfig({
        ...current.config,
        botRoutes: nextBotRoutes,
      });
      pushToast(bi('模型路由已更新', 'Bot model route updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed', 'danger');
    }
  };

  const handleGroupMemberToggle = async (memberId: string) => {
    const current = agent.memberIds ?? [];
    const exists = current.includes(memberId);
    if (!exists && current.length >= 6) {
      pushToast(bi('群聊最多 6 个成员', 'Max 6 members', lang), 'warning');
      return;
    }
    const next = exists ? current.filter((x) => x !== memberId) : [...current, memberId];
    if (next.length === 0) return;
    try {
      const res = await api.setGroupMembers(agent.id, next);
      upsertAgent(res.agent);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Update failed', 'danger');
    }
  };

  const normalizedTab: RightPanelTab =
    tab === 'library'
      ? 'files'
      : tab === 'context'
        ? 'memory'
        : tab === 'computer' || tab === 'canvas'
          ? 'browser'
          : tab;

  const tabs: Array<{ id: RightPanelTab; label: string; icon: React.ReactNode }> = [
    { id: 'detail', label: bi('概览', 'Info', lang), icon: <FileCode2 className="w-3.5 h-3.5" /> },
    { id: 'files', label: bi('文件', 'Files', lang), icon: <FolderOpen className="w-3.5 h-3.5" /> },
    { id: 'tools', label: bi('工具与权限', 'Tools', lang), icon: <Wrench className="w-3.5 h-3.5" /> },
    { id: 'skills', label: bi('技能', 'Skills', lang), icon: <Wand2 className="w-3.5 h-3.5" /> },
    { id: 'routines', label: bi('定时任务', 'Routines', lang), icon: <Clock className="w-3.5 h-3.5" /> },
    { id: 'notifications', label: bi('通知', 'Notify', lang), icon: <Bell className="w-3.5 h-3.5" /> },
    { id: 'memory', label: bi('记忆', 'Memory', lang), icon: <Brain className="w-3.5 h-3.5" /> },
    { id: 'browser', label: bi('浏览器', 'Browser', lang), icon: <Globe className="w-3.5 h-3.5" /> },
  ];

  return (
    <aside
      data-testid="bot-detail-panel"
      className="h-full flex flex-col bg-[var(--rok-bg-paper)] border-l border-[var(--rok-border-subtle)] overflow-hidden"
    >
      {/* Top bar */}
      <div className="h-14 px-3.5 border-b border-[var(--rok-border-subtle)] bg-[var(--rok-bg-header)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          {isCompact && (
            <button
              type="button"
              onClick={() => setMobileView('chat')}
              className="rok-circle-btn !w-8 !h-8"
              aria-label={bi('返回', 'Back', lang)}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          <span className="font-semibold text-[15px]">
            {agent.isGroup ? bi('群组详情', 'Group Detail', lang) : bi('Bot 详情', 'Bot Detail', lang)}
          </span>
        </div>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setRightPanelOpen(false)}
            className="rok-circle-btn !w-8 !h-8"
            aria-label={bi('收起面板', 'Close panel', lang)}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Horizontal segmented tabs — cleanly wrapped so ZERO tab icons clip at 340px */}
      <div className="px-3 py-2 border-b border-[var(--rok-border-subtle)] flex flex-wrap items-center gap-1.5 shrink-0">
        {tabs.map((t) => {
          const active = normalizedTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`detail-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition ${
                active
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {normalizedTab === 'detail' && (
          <>
            {/* Hero */}
            <div className="flex flex-col items-center text-center pt-1">
              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="relative group cursor-pointer"
                title={bi('更换或 AI 生成头像', 'Change or AI generate avatar', lang)}
              >
                <RokBotLivingAvatar
                  id={agent.id}
                  name={agent.name}
                  avatarStyle={currentAvatarStyle}
                  avatarShape={(agent as { avatarShape?: string }).avatarShape}
                  avatarColor={(agent as { avatarColor?: string }).avatarColor}
                  avatarUrl={agent.avatarUrl}
                  avatarDataUrl={agent.avatarDataUrl}
                  isGroup={agent.isGroup}
                  memberAgents={members}
                  size={80}
                />
                <span className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
              </button>
              <h2 className="text-[19px] font-bold mt-3">{agent.name}</h2>
              {agent.title && (
                <p className="text-[13px] text-[var(--rok-text-secondary)] mt-0.5">{agent.title}</p>
              )}
              <div className="flex items-center gap-2 mt-2.5">
                <button
                  type="button"
                  data-testid="detail-edit-btn"
                  onClick={() => setEditOpen(true)}
                  className="h-8 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-semibold cursor-pointer"
                >
                  {bi('编辑', 'Edit', lang)}
                </button>
                <button
                  type="button"
                  onClick={() => setAvatarModalOpen(true)}
                  className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-medium cursor-pointer"
                >
                  {bi('AI 头像', 'AI Avatar', lang)}
                </button>
              </div>
            </div>

            {/* Live 5-style Appearance Picker (orb #1 default) */}
            {!agent.isGroup && (
              <div
                data-testid="detail-avatar-style-picker"
                className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-bold text-[var(--rok-text-secondary)] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    {bi('外观样式', 'Appearance Style', lang)}
                  </span>
                  <span className="text-[11px] text-[var(--rok-text-muted)]">
                    {bi('流体光球 · 官方默认', 'Fluid Orb Default', lang)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {BOT_AVATAR_STYLES.map((st) => {
                    const selected = currentAvatarStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`avatar-style-${st.id}`}
                        onClick={() => void handleStyleChange(st.id)}
                        title={lang === 'zh' ? `${st.nameZh} · ${st.subtitleZh}` : `${st.nameEn} · ${st.subtitleEn}`}
                        className={`px-1.5 py-2 rounded-[12px] flex flex-col items-center gap-1 transition cursor-pointer border ${
                          selected
                            ? 'border-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)]/10'
                            : 'border-[var(--rok-border-subtle)] bg-[var(--rok-bg-surface-2)]/40 hover:bg-[var(--rok-bg-surface-2)]'
                        }`}
                      >
                        <RokBotLivingAvatar
                          id={agent.id}
                          name={agent.name}
                          avatarStyle={st.id}
                          avatarShape={(agent as { avatarShape?: string }).avatarShape}
                          avatarColor={st.accent}
                          size={34}
                        />
                        <span className="text-[11px] font-semibold whitespace-nowrap text-center leading-tight">
                          {lang === 'zh' ? st.nameZh : st.nameEn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Group members card */}
            {agent.isGroup && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[14px] font-semibold">
                    <Users className="w-4 h-4" />
                    <span>{bi(`成员 (${members.length}/6)`, `Members (${members.length}/6)`, lang)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMemberAddOpen((o) => !o)}
                    className="text-[12.5px] font-semibold text-[var(--rok-blue-accent)] cursor-pointer"
                  >
                    {memberAddOpen ? bi('完成', 'Done', lang) : bi('+ 管理', '+ Manage', lang)}
                  </button>
                </div>
                <div className="space-y-2">
                  {members.map((m) => (
                    <div key={m.id} className="flex items-center gap-2.5">
                      <RokBotLivingAvatar
                        id={m.id}
                        name={m.name}
                        avatarStyle={(m as { avatarStyle?: string }).avatarStyle}
                        avatarShape={(m as { avatarShape?: string }).avatarShape}
                        avatarColor={(m as { avatarColor?: string }).avatarColor}
                        avatarUrl={m.avatarUrl}
                        size={30}
                      />
                      <span className="text-[13.5px] font-medium truncate flex-1">{m.name}</span>
                    </div>
                  ))}
                </div>
                {memberAddOpen && (
                  <div className="pt-2 border-t border-[var(--rok-border-subtle)] space-y-1.5 max-h-40 overflow-y-auto">
                    {agents
                      .filter((a) => !a.isGroup)
                      .map((candidate) => {
                        const checked = (agent.memberIds ?? []).includes(candidate.id);
                        return (
                          <div
                            key={candidate.id}
                            className="flex items-center justify-between text-[13px] py-1"
                          >
                            <span>{candidate.name}</span>
                            <RokBotSwitch
                              size="sm"
                              checked={checked}
                              onChange={() => void handleGroupMemberToggle(candidate.id)}
                            />
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* Persona / Instructions */}
            {agent.description && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-1">
                <div className="text-[11.5px] font-bold text-[var(--rok-text-muted)] uppercase">
                  {bi('简介与人设', 'Bio & Instructions', lang)}
                </div>
                <p className="text-[13.5px] text-[var(--rok-text-primary)] whitespace-pre-wrap">
                  {agent.description}
                </p>
              </div>
            )}

            {/* Per-bot model route */}
            {!agent.isGroup && profiles.length > 0 && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2">
                <label className="block text-[12.5px] font-semibold text-[var(--rok-text-secondary)]">
                  {bi('专属模型路由', 'Model Route', lang)}
                </label>
                <select
                  data-testid="detail-model-select"
                  value={botProfileId}
                  onChange={(e) => void handleRouteChange(e.target.value)}
                  className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[13px] outline-none"
                >
                  <option value="">{bi('跟随默认路由', 'Follow default route', lang)}</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.model})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Quick actions */}
            <div className="rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)]">
              <button
                type="button"
                onClick={() =>
                  void api.duplicateAgent(agent.id).then(() => {
                    void loadAgents();
                    pushToast(bi('已复制 Bot', 'Bot duplicated', lang), 'success');
                  })
                }
                className="w-full px-4 py-3 flex items-center gap-2.5 text-[14px] hover:bg-[var(--rok-bg-surface-2)]/50 text-left cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                <span>{bi('复制 Bot', 'Duplicate', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => void deleteAgents([agent.id])}
                className="w-full px-4 py-3 flex items-center gap-2.5 text-[14px] text-[var(--rok-danger)] hover:bg-[var(--rok-danger)]/10 text-left cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{bi('删除', 'Delete', lang)}</span>
              </button>
            </div>
          </>
        )}

        {normalizedTab === 'files' && <LibrarySubTab agentId={agent.id} />}

        {normalizedTab === 'tools' && (
          <div data-testid="detail-tools-tab" className="space-y-3">
            <div className="p-3.5 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] flex items-center justify-between gap-2">
              <div>
                <div className="text-[13.5px] font-semibold">
                  {bi('连接器与桌面 CUA', 'Connectors & CUA', lang)}
                </div>
                <div className="text-[11.5px] text-[var(--rok-text-muted)]">
                  {bi('管理应用授权与图形驱动', 'Manage apps & GUI driver', lang)}
                </div>
              </div>
              <button
                type="button"
                data-testid="detail-open-connectors-btn"
                onClick={() => openConnectors('permissions')}
                className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plug className="w-3.5 h-3.5" />
                <span>{bi('管理应用', 'Manage', lang)}</span>
              </button>
            </div>

            {botPerms && (
              <div className="p-3.5 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5">
                <div className="text-xs font-bold uppercase text-[var(--rok-text-secondary)]">
                  {bi('工具执行权限策略', 'Tool Permission Matrix', lang)}
                </div>
                {['cua-driver', ...connectors.map((c) => c.id)].map((cid) => {
                  const lvl = botPerms.connectors[cid] ?? botPerms.defaultLevel;
                  return (
                    <div key={cid} className="flex items-center justify-between gap-2 py-1">
                      <span className="text-xs font-mono truncate">{cid}</span>
                      <select
                        value={lvl}
                        onChange={(e) => {
                          const nextLvl = e.target.value as ToolPermissionLevel;
                          const next = {
                            ...botPerms,
                            connectors: { ...botPerms.connectors, [cid]: nextLvl },
                          };
                          setBotPerms(next);
                          void api.updateBotToolPermissions(agent.id, {
                            defaultLevel: next.defaultLevel,
                            connectors: next.connectors,
                          });
                        }}
                        className="h-7 px-2 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs"
                      >
                        <option value="allow">{bi('允许', 'Allow', lang)}</option>
                        <option value="ask">{bi('询问', 'Ask', lang)}</option>
                        <option value="deny">{bi('拒绝', 'Deny', lang)}</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {normalizedTab === 'skills' && (
          <div data-testid="detail-skills-tab" className="space-y-3">
            <h3 className="text-[12.5px] font-bold text-[var(--rok-text-secondary)] uppercase">
              {bi('已绑定技能与工作流', 'Bound Skills & Workflows', lang)}
            </h3>
            {workflows.length === 0 ? (
              <div className="p-4 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-xs text-[var(--rok-text-muted)]">
                {bi('暂无已绑定技能', 'No skills bound yet', lang)}
              </div>
            ) : (
              <div className="space-y-2">
                {workflows.map((w) => (
                  <div
                    key={w.id}
                    className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] flex items-center justify-between text-[13.5px]"
                  >
                    <span className="font-medium truncate">{w.name}</span>
                    {w.publishedByCurrentUser && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]">
                        {bi('已发布', 'Published', lang)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {normalizedTab === 'routines' && <RoutinesSubTab agentId={agent.id} />}

        {normalizedTab === 'notifications' && (
          <div data-testid="detail-notifications-tab" className="space-y-3">
            <div className="p-4 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{bi('推送更新通知', 'Notify on updates', lang)}</span>
                <RokBotSwitch
                  checked={agent.notifyOnUpdatesEnabled}
                  onChange={(checked) =>
                    void api.setAgentNotifyOnUpdates(agent.id, checked).then(() => loadAgents())
                  }
                />
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--rok-border-subtle)]">
                <span className="text-sm font-medium">{bi('主动互动模式', 'Proactive outreach', lang)}</span>
                <RokBotSwitch
                  checked={Boolean(proactiveCfg.enabled)}
                  onChange={(checked) =>
                    void api
                      .updateBotProactive(agent.id, { ...proactiveCfg, enabled: checked })
                      .then(setProactiveCfg)
                      .catch(() => setProactiveCfg({ ...proactiveCfg, enabled: checked }))
                  }
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  void api
                    .testBotProactive(agent.id)
                    .then(() => pushToast(bi('已触发测试互动', 'Proactive test triggered', lang), 'success'))
                    .catch((err) => pushToast(err instanceof Error ? err.message : 'Failed', 'danger'))
                }
                className="w-full h-8 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
              >
                {bi('立即测试主动互动', 'Test proactive outreach', lang)}
              </button>
            </div>
          </div>
        )}

        {normalizedTab === 'memory' && <ContextSubTab agentId={agent.id} />}

        {normalizedTab === 'browser' && (
          <div className="space-y-4">
            <ComputerSubTab agentId={agent.id} />
            <CanvasSubTab agentId={agent.id} />
          </div>
        )}
      </div>

      {/* Edit name / title / persona modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={bi('编辑资料', 'Edit profile', lang)}
      >
        <form onSubmit={handleSaveProfile} className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('名称', 'Name', lang)}
            </label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('头衔', 'Subtitle', lang)}
            </label>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('指令 / 人设', 'Persona / Instructions', lang)}
            </label>
            <textarea
              rows={4}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full p-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[14px] outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-sm"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-sm font-semibold"
            >
              {bi('保存', 'Save', lang)}
            </button>
          </div>
        </form>
      </Modal>

      {/* Avatar upload / AI generate modal */}
      <Modal
        open={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        title={bi('设置头像', 'Change Avatar', lang)}
      >
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-3">
            <label className="flex-1 h-10 px-4 rounded-full bg-[var(--rok-bg-surface-2)] flex items-center justify-center gap-2 text-sm font-medium cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{bi('上传本地图片', 'Upload image', lang)}</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const b64 = await fileToBase64Png(f);
                  const updated = await api.setAgentAvatarBytes(agent.id, b64);
                  upsertAgent(updated);
                  setAvatarModalOpen(false);
                }}
              />
            </label>
          </div>

          <div className="border-t border-[var(--rok-border)] pt-3 space-y-2.5">
            <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
              {bi('AI 生成头像', 'AI Avatar Generator', lang)}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={avatarPrompt}
                onChange={(e) => setAvatarPrompt(e.target.value)}
                placeholder={bi('描述头像风格，例如：赛博猫咪工程师', 'Describe avatar style…', lang)}
                className="flex-1 h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
              />
              <button
                type="button"
                disabled={avatarGenerating || !avatarPrompt.trim()}
                onClick={() => void handleGenerateAvatar()}
                className="h-10 px-4 rounded-[12px] bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {avatarGenerating ? '…' : bi('生成', 'Generate', lang)}
              </button>
            </div>
            {generatedPreview && (
              <div className="flex flex-col items-center gap-3 pt-2">
                <img
                  src={generatedPreview}
                  alt="Generated avatar"
                  className="w-28 h-28 rounded-full object-cover border border-[var(--rok-border)]"
                />
                <button
                  type="button"
                  onClick={() => void handleApplyGeneratedAvatar()}
                  className="h-9 px-5 rounded-full bg-[var(--rok-blue-accent)] text-white text-sm font-semibold cursor-pointer"
                >
                  {bi('设为头像', 'Use this avatar', lang)}
                </button>
              </div>
            )}
          </div>
        </div>
      </Modal>
    </aside>
  );
};
