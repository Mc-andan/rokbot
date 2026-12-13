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
  RotateCcw,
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
  AgentSummary,
  BotToolPermissions,
  InstalledConnector,
  ModelProfile,
  ToolPermissionLevel,
  WorkflowSummary,
} from '@rokbot/protocol';
import { AVATAR_SHAPES, AVATAR_SWATCHES } from '@/lib/avatar-shapes';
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

const AI_AVATAR_PRESETS: ReadonlyArray<{ id: string; zh: string; en: string; promptZh: string; promptEn: string }> = [
  {
    id: 'cyber-engineer',
    zh: '赛博工程师',
    en: 'Cyber Engineer',
    promptZh: '赛博朋克风格的友善机器人工程师头像，干净极简插画',
    promptEn: 'Friendly cyberpunk robot engineer avatar, clean minimal illustration',
  },
  {
    id: 'starry-cat',
    zh: '星空猫咪',
    en: 'Starry Cat',
    promptZh: '星空主题的可爱猫咪助手头像，柔和发光质感',
    promptEn: 'Cute starry night cat assistant avatar, soft glowing palette',
  },
  {
    id: 'warm-shiba',
    zh: '温暖柴犬',
    en: 'Warm Shiba',
    promptZh: '温暖治愈的微笑柴犬头像，现代扁平插画风格',
    promptEn: 'Warm smiling shiba inu avatar, modern flat vector illustration',
  },
  {
    id: 'minimal-geo',
    zh: '极简几何',
    en: 'Minimal Geo',
    promptZh: '极简几何流体美学头像，高级渐变配色',
    promptEn: 'Minimal geometric fluid aesthetic avatar, crisp gradient colors',
  },
];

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

async function fileToResizedPngBase64(file: File, targetSize = 256): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return fileToBase64Png(file);
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error('decode-timeout')), 2000);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error('decode-error'));
      };
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fileToBase64Png(file);
    const iw = img.naturalWidth || img.width || targetSize;
    const ih = img.naturalHeight || img.height || targetSize;
    const scale = Math.max(targetSize / iw, targetSize / ih);
    const sw = targetSize / scale;
    const sh = targetSize / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
    const dataUrl = canvas.toDataURL('image/png');
    const comma = dataUrl.indexOf(',');
    return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  } catch {
    return fileToBase64Png(file);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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
  const [avatarUploading, setAvatarUploading] = useState(false);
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

  const currentAvatarShape = (agent as { avatarShape?: string }).avatarShape ?? 'blob';
  const currentAvatarColor = (agent as { avatarColor?: string }).avatarColor ?? AVATAR_SWATCHES[0];
  const hasCustomAvatarImage = Boolean(agent.avatarUrl || agent.avatarDataUrl);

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

  const handleShapeChange = async (shapeId: string) => {
    upsertAgent({ ...agent, avatarShape: shapeId } as typeof agent);
    try {
      const updated = await api.updateAgent(agent.id, { avatarShape: shapeId });
      upsertAgent({ ...updated, avatarShape: shapeId } as typeof agent);
      pushToast(bi('头像轮廓已更新', 'Avatar shape updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('更新失败', 'Update failed', lang), 'danger');
    }
  };

  const handleColorChange = async (colorHex: string) => {
    upsertAgent({ ...agent, avatarColor: colorHex } as typeof agent);
    try {
      const updated = await api.updateAgent(agent.id, { avatarColor: colorHex });
      upsertAgent({ ...updated, avatarColor: colorHex } as typeof agent);
      pushToast(bi('头像配色已更新', 'Avatar color updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('更新失败', 'Update failed', lang), 'danger');
    }
  };

  const handleUploadAvatarFile = async (file: File) => {
    setAvatarUploading(true);
    try {
      const b64 = await fileToResizedPngBase64(file, 256);
      const updated = await api.setAgentAvatarBytes(agent.id, b64);
      upsertAgent(updated);
      setGeneratedPreview(null);
      pushToast(bi('头像已更新', 'Avatar updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('上传头像失败', 'Avatar upload failed', lang), 'danger');
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleClearCustomAvatar = async () => {
    setAvatarUploading(true);
    try {
      const updated = await api.setAgentAvatarBytes(agent.id, '');
      upsertAgent({
        ...agent,
        ...updated,
        avatarUrl: null,
        avatarDataUrl: null,
      });
      setGeneratedPreview(null);
      pushToast(bi('已恢复默认灵动头像', 'Restored default living avatar', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('清除头像失败', 'Clear avatar failed', lang), 'danger');
    } finally {
      setAvatarUploading(false);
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
      setGeneratedPreview(null);
      setAvatarModalOpen(false);
      pushToast(bi('AI 头像已应用', 'AI avatar applied', lang), 'success');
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
    if (next.length === 0) {
      pushToast(bi('群聊至少需要保留 1 个成员', 'Group requires at least 1 member', lang), 'warning');
      return;
    }
    try {
      const res = await api.setGroupMembers(agent.id, next);
      const updated = (res && 'agent' in res ? res.agent : res) as AgentSummary;
      upsertAgent(updated ?? { ...agent, memberIds: next });
      pushToast(
        exists
          ? bi('已移除群成员', 'Removed group member', lang)
          : bi('已添加群成员', 'Added group member', lang),
        'success',
      );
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
                  data-testid="detail-avatar-studio-btn"
                  onClick={() => setAvatarModalOpen(true)}
                  className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-medium cursor-pointer"
                >
                  {bi('设置头像', 'Avatar Studio', lang)}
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
                  <div
                    data-testid="group-member-manager"
                    className="pt-2 border-t border-[var(--rok-border-subtle)] space-y-1.5 max-h-44 overflow-y-auto"
                  >
                    {agents
                      .filter((a) => !a.isGroup)
                      .map((candidate) => {
                        const checked = (agent.memberIds ?? []).includes(candidate.id);
                        return (
                          <div
                            key={candidate.id}
                            className="flex items-center justify-between gap-2 text-[13px] py-1"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <RokBotLivingAvatar
                                id={candidate.id}
                                name={candidate.name}
                                avatarStyle={(candidate as { avatarStyle?: string }).avatarStyle}
                                avatarShape={(candidate as { avatarShape?: string }).avatarShape}
                                avatarColor={(candidate as { avatarColor?: string }).avatarColor}
                                avatarUrl={candidate.avatarUrl}
                                avatarDataUrl={candidate.avatarDataUrl}
                                size={24}
                              />
                              <span className="truncate">{candidate.name}</span>
                            </div>
                            <RokBotSwitch
                              size="sm"
                              testId={`group-member-toggle-${candidate.id}`}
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

      {/* Full Avatar Studio Modal: Shape/Color/Style + Upload + AI Generate + Clear */}
      <Modal
        open={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        title={bi('设置头像', 'Avatar Studio', lang)}
        testId="avatar-studio-modal"
      >
        <div className="p-4 space-y-4 max-h-[76vh] overflow-y-auto">
          {/* Live Hero Preview */}
          <div className="flex items-center gap-4 p-3.5 rounded-[18px] bg-[var(--rok-bg-surface-2)]/70 border border-[var(--rok-border-subtle)]">
            <RokBotLivingAvatar
              id={agent.id}
              name={agent.name}
              avatarStyle={currentAvatarStyle}
              avatarShape={currentAvatarShape}
              avatarColor={currentAvatarColor}
              avatarUrl={agent.avatarUrl}
              avatarDataUrl={agent.avatarDataUrl}
              isGroup={agent.isGroup}
              memberAgents={members}
              size={64}
              thinking
            />
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-semibold truncate">{agent.name}</div>
              <div className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
                {hasCustomAvatarImage
                  ? bi('当前使用自定义图片头像', 'Using custom photo avatar', lang)
                  : bi('当前使用灵动有机轮廓头像', 'Using organic living Bot avatar', lang)}
              </div>
            </div>
            <button
              type="button"
              data-testid="avatar-studio-clear-btn"
              disabled={avatarUploading}
              onClick={() => void handleClearCustomAvatar()}
              title={bi('清除自定义头像并恢复默认灵动头像', 'Clear custom avatar & restore living Bot', lang)}
              className="h-8 px-3 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12px] font-medium flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{bi('恢复默认', 'Reset', lang)}</span>
            </button>
          </div>

          {/* 1. Custom Organic Shape, Vibrant Color & Style */}
          {!agent.isGroup && (
            <div data-testid="avatar-studio-custom" className="space-y-3">
              <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
                {bi('自定义轮廓与配色', 'Custom Shape & Color', lang)}
              </div>

              {/* 6 Organic Shapes */}
              <div className="grid grid-cols-3 gap-1.5">
                {AVATAR_SHAPES.map((sh) => {
                  const selected = currentAvatarShape.toLowerCase() === sh.id;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      data-testid={`avatar-studio-shape-${sh.id}`}
                      aria-pressed={selected}
                      onClick={() => void handleShapeChange(sh.id)}
                      className={`h-10 px-2.5 rounded-[12px] border flex items-center gap-1.5 cursor-pointer transition ${
                        selected
                          ? 'border-[var(--rok-text-primary)] bg-[var(--rok-bg-surface-2)] font-semibold'
                          : 'border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                      }`}
                    >
                      <svg width="20" height="20" viewBox="0 0 100 100" aria-hidden="true">
                        <path d={sh.path} fill={currentAvatarColor} />
                      </svg>
                      <span className="text-[12px] truncate">
                        {lang === 'zh' ? sh.zh : sh.en}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 7 Vibrant Swatches */}
              <div className="flex items-center gap-2.5 flex-wrap pt-0.5">
                {AVATAR_SWATCHES.map((c) => {
                  const selected = currentAvatarColor.toLowerCase() === c.toLowerCase();
                  return (
                    <button
                      key={c}
                      type="button"
                      data-testid={`avatar-studio-color-${c.slice(1)}`}
                      aria-pressed={selected}
                      aria-label={c}
                      onClick={() => void handleColorChange(c)}
                      className={`w-7 h-7 rounded-full cursor-pointer transition-transform hover:scale-110 ${
                        selected
                          ? 'ring-2 ring-offset-2 ring-[var(--rok-text-primary)] ring-offset-[var(--rok-bg-card)]'
                          : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  );
                })}
              </div>

              {/* 5 Living Styles */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {BOT_AVATAR_STYLES.map((st) => {
                  const selected = currentAvatarStyle === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      data-testid={`avatar-studio-style-${st.id}`}
                      aria-pressed={selected}
                      onClick={() => void handleStyleChange(st.id)}
                      className={`h-7 px-2.5 rounded-full text-[12px] font-medium border cursor-pointer transition ${
                        selected
                          ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-transparent'
                          : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                      }`}
                    >
                      {lang === 'zh' ? st.nameZh : st.nameEn}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Upload Local Image (256x256 PNG) */}
          <div className="border-t border-[var(--rok-border-subtle)] pt-3 space-y-2">
            <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
              {bi('上传本地图片', 'Upload Local Image', lang)}
            </div>
            <label className="w-full h-10 px-4 rounded-full bg-[var(--rok-bg-surface-2)] hover:opacity-90 flex items-center justify-center gap-2 text-sm font-medium cursor-pointer transition">
              <Upload className="w-4 h-4" />
              <span>
                {avatarUploading
                  ? bi('处理中…', 'Uploading…', lang)
                  : bi('选择图片（自动裁切 256×256 PNG）', 'Choose image (256×256 PNG)', lang)}
              </span>
              <input
                data-testid="avatar-studio-upload-input"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadAvatarFile(f);
                }}
              />
            </label>
          </div>

          {/* 3. AI Auto-Generate Avatar with 4 Presets */}
          <div
            data-testid="avatar-studio-ai"
            className="border-t border-[var(--rok-border-subtle)] pt-3 space-y-2.5"
          >
            <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
              {bi('AI 自动生成头像', 'AI Avatar Generator', lang)}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {AI_AVATAR_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`avatar-preset-${preset.id}`}
                  onClick={() => setAvatarPrompt(lang === 'zh' ? preset.promptZh : preset.promptEn)}
                  className="h-7 px-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)]/70 hover:bg-[var(--rok-bg-surface-2)] text-[12px] font-medium cursor-pointer transition"
                >
                  {lang === 'zh' ? preset.zh : preset.en}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                data-testid="avatar-studio-prompt-input"
                value={avatarPrompt}
                onChange={(e) => setAvatarPrompt(e.target.value)}
                placeholder={bi('描述头像风格，例如：赛博工程师', 'Describe avatar style…', lang)}
                className="flex-1 h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-sm outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
              />
              <button
                type="button"
                data-testid="avatar-studio-generate-btn"
                disabled={avatarGenerating || !avatarPrompt.trim()}
                onClick={() => void handleGenerateAvatar()}
                className="h-10 px-4 rounded-[12px] bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-sm font-semibold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {avatarGenerating ? '…' : bi('生成', 'Generate', lang)}
              </button>
            </div>

            {generatedPreview && (
              <div className="flex flex-col items-center gap-3 pt-2">
                <img
                  data-testid="avatar-studio-preview-img"
                  src={generatedPreview}
                  alt="Generated avatar"
                  className="w-32 h-32 rounded-[24px] object-cover border border-[var(--rok-border)] shadow-sm"
                />
                <button
                  type="button"
                  data-testid="avatar-studio-apply-btn"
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
