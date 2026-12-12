import React, { useEffect, useState } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileCode2,
  FolderOpen,
  Layers,
  Monitor,
  Palette,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { ModelProfile } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore, type RightPanelTab } from '@/stores/ui-store';
import { api } from '@/transport';
import { Avatar } from '@/components/common/Avatar';
import { Modal } from '@/components/common/Modal';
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

  if (!agent) return null;

  const members = agent.isGroup
    ? agents.filter((a) => (agent.memberIds ?? []).includes(a.id))
    : [];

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

  const tabs: Array<{ id: RightPanelTab; label: string; icon: React.ReactNode }> = [
    { id: 'detail', label: bi('概览', 'Info', lang), icon: <FileCode2 className="w-3.5 h-3.5" /> },
    ...(!agent.isGroup
      ? [{ id: 'computer' as RightPanelTab, label: bi('电脑', 'Computer', lang), icon: <Monitor className="w-3.5 h-3.5" /> }]
      : []),
    { id: 'library', label: bi('资料', 'Library', lang), icon: <FolderOpen className="w-3.5 h-3.5" /> },
    { id: 'context', label: bi('上下文', 'Context', lang), icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'canvas', label: bi('画布', 'Canvas', lang), icon: <Palette className="w-3.5 h-3.5" /> },
  ];

  return (
    <aside
      data-testid="bot-detail-panel"
      className="h-full flex flex-col bg-[var(--rok-bg-paper)] border-l border-[var(--rok-border)]"
    >
      {/* Top bar */}
      <div className="h-14 px-3.5 border-b border-[var(--rok-border)] bg-[var(--rok-bg-header)] flex items-center justify-between">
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

      {/* Sub-navigation pills */}
      <div className="px-3 py-2 border-b border-[var(--rok-border)] flex items-center gap-1 overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`detail-tab-${t.id}`}
            onClick={() => setTab(t.id)}
            className={`h-7 px-2.5 rounded-full text-[12px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer ${
              tab === t.id
                ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === 'detail' && (
          <>
            {/* Hero */}
            <div className="flex flex-col items-center text-center pt-1">
              <button
                type="button"
                onClick={() => setAvatarModalOpen(true)}
                className="relative group cursor-pointer"
                title={bi('更换或 AI 生成头像', 'Change or AI generate avatar', lang)}
              >
                <Avatar
                  id={agent.id}
                  name={agent.name}
                  avatarUrl={agent.avatarUrl}
                  avatarDataUrl={agent.avatarDataUrl}
                  isGroup={agent.isGroup}
                  memberAgents={members}
                  size={88}
                />
                <span className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
              </button>
              <h2 className="text-[20px] font-bold mt-3">{agent.name}</h2>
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

            {/* Group members card */}
            {agent.isGroup && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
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
                      <Avatar id={m.id} name={m.name} avatarUrl={m.avatarUrl} size={32} />
                      <span className="text-[13.5px] font-medium truncate flex-1">{m.name}</span>
                    </div>
                  ))}
                </div>
                {memberAddOpen && (
                  <div className="pt-2 border-t border-[var(--rok-border)] space-y-1.5 max-h-40 overflow-y-auto">
                    {agents
                      .filter((a) => !a.isGroup)
                      .map((candidate) => {
                        const checked = (agent.memberIds ?? []).includes(candidate.id);
                        return (
                          <label
                            key={candidate.id}
                            className="flex items-center justify-between text-[13px] py-1 cursor-pointer"
                          >
                            <span>{candidate.name}</span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => void handleGroupMemberToggle(candidate.id)}
                            />
                          </label>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* Quick navigation card */}
            <div className="rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] divide-y divide-[var(--rok-border)] overflow-hidden">
              <button
                type="button"
                onClick={() => setTab('library')}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-[var(--rok-bg-surface-2)]/50 cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-[14.5px]">
                  <FolderOpen className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  <span>{bi('资料库', 'Library', lang)}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--rok-text-muted)]" />
              </button>
              {!agent.isGroup && (
                <button
                  type="button"
                  onClick={() => setTab('computer')}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-[var(--rok-bg-surface-2)]/50 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-[14.5px]">
                    <Monitor className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                    <span>{bi('电脑 (noVNC)', 'Computer (noVNC)', lang)}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[var(--rok-text-muted)]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('context')}
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-[var(--rok-bg-surface-2)]/50 cursor-pointer"
              >
                <span className="flex items-center gap-2.5 text-[14.5px]">
                  <Layers className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  <span>{bi('上下文用量', 'Context', lang)}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--rok-text-muted)]" />
              </button>
            </div>

            {/* Per-bot model route */}
            {!agent.isGroup && profiles.length > 0 && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2">
                <label className="block text-[13px] font-semibold text-[var(--rok-text-secondary)]">
                  {bi('专属模型路由', 'Model Route', lang)}
                </label>
                <select
                  data-testid="detail-model-select"
                  value={botProfileId}
                  onChange={(e) => void handleRouteChange(e.target.value)}
                  className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[13.5px] outline-none"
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

            {/* Persona / Instructions */}
            {agent.description && (
              <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-1">
                <div className="text-[12px] font-bold text-[var(--rok-text-secondary)] uppercase">
                  {bi('指令与人设', 'Instructions', lang)}
                </div>
                <p className="text-[13.5px] text-[var(--rok-text-primary)] whitespace-pre-wrap">
                  {agent.description}
                </p>
              </div>
            )}

            {/* Routines & Skills */}
            <div className="p-3.5 rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
              <div className="flex items-center gap-2 text-[14px] font-semibold mb-3">
                <Clock className="w-4 h-4" />
                <span>{bi('例行任务与技能', 'Routines & Skills', lang)}</span>
              </div>
              <RoutinesSubTab agentId={agent.id} />
            </div>

            {/* Notifications & Danger zone */}
            <div className="rounded-[var(--rok-radius-card)] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] divide-y divide-[var(--rok-border)]">
              <label className="px-4 py-3 flex items-center justify-between cursor-pointer">
                <span className="flex items-center gap-2.5 text-[14.5px]">
                  <Bell className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                  <span>{bi('通知', 'Notifications', lang)}</span>
                </span>
                <input
                  type="checkbox"
                  checked={agent.notifyOnUpdatesEnabled}
                  onChange={(e) =>
                    void api.setAgentNotifyOnUpdates(agent.id, e.target.checked).then(() => loadAgents())
                  }
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  void api.duplicateAgent(agent.id).then(() => {
                    void loadAgents();
                    pushToast(bi('已复制 Bot', 'Bot duplicated', lang), 'success');
                  })
                }
                className="w-full px-4 py-3 flex items-center gap-2.5 text-[14.5px] hover:bg-[var(--rok-bg-surface-2)]/50 text-left cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[var(--rok-text-secondary)]" />
                <span>{bi('复制 Bot', 'Duplicate', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => void deleteAgents([agent.id])}
                className="w-full px-4 py-3 flex items-center gap-2.5 text-[14.5px] text-[var(--rok-danger)] hover:bg-[var(--rok-danger)]/10 text-left cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{bi('删除', 'Delete', lang)}</span>
              </button>
            </div>
          </>
        )}

        {tab === 'computer' && <ComputerSubTab agentId={agent.id} />}
        {tab === 'library' && <LibrarySubTab agentId={agent.id} />}
        {tab === 'context' && <ContextSubTab agentId={agent.id} />}
        {tab === 'canvas' && <CanvasSubTab agentId={agent.id} />}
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
