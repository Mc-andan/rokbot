import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Cpu,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { BOT_AVATAR_STYLES, type BotAvatarStyleId } from '@rokbot/design-tokens';
import type {
  ModelRoutingConfig,
  ScenarioKey,
  UsageReportResponse,
} from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { playNotificationSound, SOUND_OPTIONS, triggerHaptic } from '@/lib/sounds';
import type { AppearanceMode, LocaleMode } from '@/lib/theme';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { Avatar } from '@/components/common/Avatar';
import { RokBotLivingAvatar, resolveAvatarStyle } from '@/components/common/LivingAvatar';
import { Modal } from '@/components/common/Modal';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

async function fileToResizedPngDataUrl(file: File, targetSize = 256): Promise<string> {
  const readRaw = () =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return readRaw();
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
    if (!ctx) return readRaw();
    const iw = img.naturalWidth || img.width || targetSize;
    const ih = img.naturalHeight || img.height || targetSize;
    const scale = Math.max(targetSize / iw, targetSize / ih);
    const sw = targetSize / scale;
    const sh = targetSize / scale;
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
    return canvas.toDataURL('image/png');
  } catch {
    return readRaw();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const SCENARIOS: Array<{ key: ScenarioKey; zh: string; en: string }> = [
  { key: 'suggestions', zh: '输入框建议', en: 'Input suggestions' },
  { key: 'compaction', zh: '上下文压缩', en: 'Context compaction' },
  { key: 'memory', zh: '记忆提取', en: 'Memory extraction' },
  { key: 'autoReview', zh: '自动审核', en: 'Auto review' },
  { key: 'subagent', zh: '子 Agent 执行', en: 'Subagent execution' },
  { key: 'automation', zh: '定时任务', en: 'Automations' },
];

const TIMEZONES = [
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'UTC',
];

export const AccountSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const profile = useSessionStore((s) => s.profile);
  const accounts = useSessionStore((s) => s.accounts);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const routeType = useSessionStore((s) => s.routeType);
  const appearance = useSessionStore((s) => s.appearance);
  const localeMode = useSessionStore((s) => s.localeMode);
  const hostSettings = useSessionStore((s) => s.hostSettings);
  const setAppearance = useSessionStore((s) => s.setAppearance);
  const setLocaleMode = useSessionStore((s) => s.setLocaleMode);
  const updateHostSettings = useSessionStore((s) => s.updateHostSettings);
  const pair = useSessionStore((s) => s.pair);
  const switchAccount = useSessionStore((s) => s.switchAccount);
  const removeAccount = useSessionStore((s) => s.removeAccount);
  const logout = useSessionStore((s) => s.logout);
  const refreshHostContext = useSessionStore((s) => s.refreshHostContext);
  const listArrangement = useRosterStore((s) => s.listArrangement);
  const setListArrangement = useRosterStore((s) => s.setListArrangement);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const agents = useRosterStore((s) => s.agents);
  const upsertAgent = useRosterStore((s) => s.upsertAgent);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setAccountSwitcherOpen = useUiStore((s) => s.setAccountSwitcherOpen);
  const pushToast = useUiStore((s) => s.pushToast);

  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [accountManageOpen, setAccountManageOpen] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;
  const [selectedStyleChoice, setSelectedStyleChoice] = useState<string>(() => {
    try {
      return localStorage.getItem('rokbot.defaultAvatarStyle') || 'orb';
    } catch {
      return 'orb';
    }
  });

  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [addHostUrl, setAddHostUrl] = useState(
    activeAccount?.gatewayUrl ||
      (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.origin
        : 'http://127.0.0.1:18081'),
  );
  const [addUsername, setAddUsername] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName ?? '');
  }, [profile.displayName]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const trimmed = displayName.trim();
      await api.updateProfile({
        displayName: trimmed,
        avatarDataUrl: profile.avatarDataUrl ?? null,
      });
      useSessionStore.setState((s) => ({
        profile: { ...s.profile, displayName: trimmed },
      }));
      await refreshHostContext();
      pushToast(bi('个人资料已保存', 'Profile saved', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    }
  };

  const handleUploadUserAvatar = async (file: File) => {
    setAvatarBusy(true);
    try {
      const dataUrl = await fileToResizedPngDataUrl(file, 256);
      useSessionStore.setState((s) => ({
        profile: { ...s.profile, avatarDataUrl: dataUrl },
      }));
      await api.updateProfile({
        displayName: displayName.trim() || profile.displayName || '',
        avatarDataUrl: dataUrl,
      });
      await refreshHostContext();
      setAvatarModalOpen(false);
      pushToast(bi('个人头像已更新', 'Profile photo updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('上传失败', 'Upload failed', lang), 'danger');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveUserAvatar = async () => {
    setAvatarBusy(true);
    try {
      useSessionStore.setState((s) => ({
        profile: { ...s.profile, avatarDataUrl: null },
      }));
      await api.updateProfile({
        displayName: displayName.trim() || profile.displayName || '',
        avatarDataUrl: null,
      });
      await refreshHostContext();
      setAvatarModalOpen(false);
      pushToast(bi('个人头像已移除', 'Profile photo removed', lang), 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('移除失败', 'Remove failed', lang), 'danger');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPw || !newPw) return;
    if (confirmPw && confirmPw !== newPw) {
      pushToast(bi('两次输入的新密码不一致', 'New passwords do not match', lang), 'warning');
      return;
    }
    setPwBusy(true);
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setConfirmPw('');
      setPwModalOpen(false);
      pushToast(bi('密码已更新', 'Password updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    } finally {
      setPwBusy(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = addHostUrl.trim();
    if (!trimmedUrl || !addPassword) return;
    setAddBusy(true);
    setAddError(null);
    try {
      await pair({
        gatewayUrl: trimmedUrl,
        password: addPassword,
        ...(addUsername.trim() ? { username: addUsername.trim() } : {}),
      });
      setAddUsername('');
      setAddPassword('');
      setAddAccountOpen(false);
      void Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
      pushToast(bi('已添加并切换到新账号', 'Added & switched to account', lang), 'success');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : bi('登录失败', 'Sign in failed', lang));
    } finally {
      setAddBusy(false);
    }
  };

  const autoTz = !hostSettings.userTimeZoneOverride;
  const localTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';

  const styleCards: Array<{
    key: string;
    styleId: BotAvatarStyleId;
    nameZh: string;
    nameEn: string;
    subZh: string;
    subEn: string;
    accent: string;
    isDefault?: boolean;
  }> = [
    ...BOT_AVATAR_STYLES.map((st) => ({
      key: st.id,
      styleId: st.id,
      nameZh: st.nameZh,
      nameEn: st.nameEn,
      subZh: st.subtitleZh,
      subEn: st.subtitleEn,
      accent: st.accent,
      isDefault: st.default,
    })),
    {
      key: 'official',
      styleId: 'orb',
      nameZh: '官方原版',
      nameEn: 'Official',
      subZh: '保留官方动态流体球',
      subEn: 'Official living fluid orb',
      accent: '#1084FE',
    },
  ];

  const handleSelectBotStyle = async (choiceKey: string, styleId: BotAvatarStyleId) => {
    setSelectedStyleChoice(choiceKey);
    try {
      localStorage.setItem('rokbot.defaultAvatarStyle', choiceKey);
    } catch {
      // ignore
    }
    if (selectedAgent && !selectedAgent.isGroup) {
      upsertAgent({ ...selectedAgent, avatarStyle: styleId } as typeof selectedAgent);
      try {
        const updated = await api.setAgentAvatarStyle(selectedAgent.id, styleId);
        upsertAgent({ ...updated, avatarStyle: styleId } as typeof selectedAgent);
      } catch {
        // keep optimistic preview
      }
    }
    pushToast(bi('Bot 图标风格已更新', 'Bot icon style updated', lang), 'success');
  };

  const activeStyleKey = selectedAgent && !selectedAgent.isGroup
    ? resolveAvatarStyle((selectedAgent as { avatarStyle?: string }).avatarStyle)
    : selectedStyleChoice;

  return (
    <div data-testid="settings-panel-account" className="space-y-5">
      {/* 1. 账户 (Account card matching orig-rokbot-desktop-settings.png) */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('账户', 'Account', lang)}
        </div>
        <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              data-testid="account-avatar-edit-btn"
              onClick={() => setAvatarModalOpen(true)}
              aria-label={bi('更换个人头像', 'Change profile photo', lang)}
              title={bi('点击更换或移除个人头像', 'Click to upload or remove photo', lang)}
              className="relative group shrink-0 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rok-blue-accent)]"
            >
              <Avatar
                id={activeAccount?.deviceId ?? 'user'}
                name={profile.displayName || activeAccount?.label || 'RokBot'}
                avatarDataUrl={profile.avatarDataUrl}
                size={48}
              />
              {avatarBusy && (
                <span className="absolute inset-0 rounded-full bg-black/45 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 text-white animate-spin" />
                </span>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-xs flex items-center justify-center text-[var(--rok-text-primary)] opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="w-2.5 h-2.5" />
              </span>
            </button>

            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[var(--rok-text-primary)] truncate">
                {profile.displayName || activeAccount?.user?.displayName || activeAccount?.label || 'RokBot User'}
              </div>
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--rok-text-muted)] mt-0.5 flex-wrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--rok-success)] shrink-0" />
                <span>{bi('已连接', 'Connected', lang)}</span>
                <span>·</span>
                <span className="truncate max-w-[160px]">
                  {activeAccount?.label || 'RokBot Host'}
                </span>
                {activeAccount?.user?.role && (
                  <span className="text-[10.5px] px-1.5 py-0.5 rounded-full border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] font-medium shrink-0">
                    {activeAccount.user.role === 'admin'
                      ? bi('管理员', 'Admin', lang)
                      : bi('成员', 'Member', lang)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              data-testid="settings-switch-account-btn"
              onClick={() => {
                closeSettings();
                setAccountSwitcherOpen(true);
              }}
              className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium cursor-pointer transition"
            >
              {bi('切换账号', 'Switch Account', lang)}
            </button>
            <button
              type="button"
              data-testid="account-manage-btn"
              onClick={() => setAccountManageOpen(true)}
              className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium cursor-pointer transition"
            >
              {bi('账户与资料', 'Profile & Host', lang)}
            </button>
            <button
              type="button"
              data-testid="settings-logout-btn"
              onClick={() => {
                closeSettings();
                void logout(false);
              }}
              className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12.5px] font-medium cursor-pointer transition"
            >
              {bi('退出登录', 'Sign out', lang)}
            </button>
          </div>
        </div>
      </section>

      {/* 2. Bot 动态图标 (6-style chooser grid matching orig-rokbot-desktop-settings.png) */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('Bot 动态图标', 'Bot Living Icons', lang)}
        </div>
        <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3">
          <div>
            <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)]">
              {bi('风格选择', 'Style Selection', lang)}
            </div>
            <p className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
              {bi(
                '每个主题均完整保留全部有机轮廓与各自配色（快速添加与外观编辑同步），也可随时切回官方原版。',
                'Every theme preserves all organic silhouettes & colors and can switch back to the official orb anytime.',
                lang,
              )}
            </p>
          </div>

          <div data-testid="general-bot-style-grid" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {styleCards.map((st) => {
              const selected =
                activeStyleKey === st.key ||
                (st.key === 'orb' && selectedStyleChoice === 'official' && !selectedAgent);
              return (
                <button
                  key={st.key}
                  type="button"
                  data-testid={`general-bot-style-${st.key}`}
                  onClick={() => void handleSelectBotStyle(st.key, st.styleId)}
                  className={`relative p-3 rounded-[14px] border flex flex-col items-center text-center gap-1.5 cursor-pointer transition ${
                    selected
                      ? 'border-[var(--rok-text-primary)]/35 bg-[var(--rok-bg-card)] shadow-xs'
                      : 'border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] hover:border-[var(--rok-border)]'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-2 right-2 w-4.5 h-4.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                    </span>
                  )}
                  <RokBotLivingAvatar
                    id={`preview-${st.key}`}
                    name={st.nameZh}
                    avatarStyle={st.styleId}
                    avatarColor={st.accent}
                    size={36}
                  />
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[12.5px] font-semibold text-[var(--rok-text-primary)]">
                      {lang === 'zh' ? st.nameZh : st.nameEn}
                    </span>
                    {st.isDefault && (
                      <span className="text-[10px] px-1.5 py-0 rounded-full border border-[var(--rok-border)] text-[var(--rok-text-muted)] font-medium">
                        {bi('默认', 'Default', lang)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--rok-text-muted)] line-clamp-1">
                    {lang === 'zh' ? st.subZh : st.subEn}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. 会话列表 (Conversation list sorting toggle matching orig-rokbot-desktop-settings.png) */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('会话列表', 'Conversation List', lang)}
        </div>
        <div className="rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)]">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)]">
                {bi('按最后消息时间排列', 'Sort by last message time', lang)}
              </div>
              <div className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
                {bi(
                  '最新消息在前，分为「待处理」「进行中」「未读」「已读」四组，与安卓端一致；关闭后恢复默认排列。',
                  'Newest first across Needs attention, In progress, Unread, Read groups.',
                  lang,
                )}
              </div>
            </div>
            <RokBotSwitch
              testId="settings-list-arrangement-switch"
              checked={listArrangement === 'lastMessage'}
              onChange={(checked) => setListArrangement(checked ? 'lastMessage' : 'official')}
            />
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-[var(--rok-text-primary)]">
                {bi('在聊天中使用 Bot 主题色', 'Use Bot accent color in chat', lang)}
              </div>
              <div className="text-[12px] text-[var(--rok-text-muted)] mt-0.5">
                {bi(
                  '使用 Bot 头像颜色点缀群聊名称与强调元素',
                  'Tint speaker accents with each Bot avatar color',
                  lang,
                )}
              </div>
            </div>
            <RokBotSwitch
              testId="settings-bot-color-switch"
              checked={Boolean(hostSettings.botColorInChatEnabled)}
              onChange={(checked) =>
                void updateHostSettings({ botColorInChatEnabled: checked })
              }
            />
          </div>
        </div>
      </section>

      {/* 4. 外观与语言 */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('外观与语言', 'Appearance & Language', lang)}
        </div>
        <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[13.5px] font-medium">{bi('外观主题', 'Appearance', lang)}</span>
            <div className="flex items-center gap-1.5">
              {(['auto', 'light', 'dark'] as AppearanceMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  data-testid={`settings-theme-${m}`}
                  onClick={() => setAppearance(m)}
                  className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer transition ${
                    appearance === m
                      ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                      : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
                  }`}
                >
                  {m === 'auto' ? bi('系统', 'System', lang) : m === 'light' ? bi('浅色', 'Light', lang) : bi('深色', 'Dark', lang)}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[13.5px] font-medium">{bi('语言', 'Language', lang)}</span>
            <div className="flex items-center gap-1.5">
              {(['zh', 'en', 'auto'] as LocaleMode[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  data-testid={`settings-lang-${l}`}
                  onClick={() => setLocaleMode(l)}
                  className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer transition ${
                    localeMode === l
                      ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                      : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
                  }`}
                >
                  {l === 'zh' ? '简体中文' : l === 'en' ? 'English' : bi('自动', 'Auto', lang)}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[13.5px] font-medium">
                {bi('自动设置时区', 'Set time zone automatically', lang)}
              </span>
              <RokBotSwitch
                checked={autoTz}
                onChange={(checked) =>
                  void updateHostSettings({
                    userTimeZoneOverride: !checked,
                    userTimeZone: localTz,
                  })
                }
              />
            </div>
            <select
              disabled={autoTz}
              value={hostSettings.userTimeZone || localTz}
              onChange={(e) =>
                void updateHostSettings({
                  userTimeZoneOverride: true,
                  userTimeZone: e.target.value,
                })
              }
              className="w-full h-8 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-xs outline-none disabled:opacity-50"
            >
              {Array.from(new Set([localTz, ...TIMEZONES])).map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Account & Host Connections Modal */}
      <Modal
        open={accountManageOpen}
        onClose={() => setAccountManageOpen(false)}
        title={bi('账户与连接', 'Accounts & Connections', lang)}
        testId="account-manage-modal"
      >
        <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
          <form onSubmit={handleSaveProfile} className="space-y-2">
            <div className="text-xs font-semibold text-[var(--rok-text-secondary)]">
              {bi('个人资料', 'Profile', lang)}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="account-display-name-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) e.preventDefault();
                }}
                placeholder={bi('显示名称', 'Display name', lang)}
                className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
              />
              <button
                type="submit"
                data-testid="account-save-profile-btn"
                className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
              >
                {bi('保存', 'Save', lang)}
              </button>
            </div>
          </form>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--rok-text-secondary)]">
                {bi('已连接 Host 账号', 'Host Accounts', lang)} ({accounts.length})
              </span>
              <button
                type="button"
                data-testid="settings-add-account-btn"
                onClick={() => {
                  setAddError(null);
                  setAddAccountOpen(true);
                }}
                className="text-xs font-semibold text-[var(--rok-blue-accent)] flex items-center gap-1 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{bi('添加账号', 'Add Account', lang)}</span>
              </button>
            </div>
            <div className="divide-y divide-[var(--rok-border-subtle)]">
              {accounts.map((acc) => {
                const isActive = acc.id === activeAccount?.id;
                return (
                  <div key={acc.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium truncate">{acc.label}</span>
                        {acc.user?.role && (
                          <span className="text-[10.5px] px-1.5 py-0 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] shrink-0">
                            {acc.user.role === 'admin'
                              ? bi('管理员', 'Admin', lang)
                              : bi('成员', 'Member', lang)}
                          </span>
                        )}
                        {isActive && routeType && (
                          <span className="text-[10.5px] px-1.5 py-0 rounded-full bg-[var(--rok-success)]/12 text-[var(--rok-success)] shrink-0">
                            {routeType === 'relay' ? 'Relay' : 'Direct'}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--rok-text-muted)] truncate">
                        {acc.user?.username ? `@${acc.user.username} · ` : ''}
                        {acc.gatewayUrl}
                      </div>
                    </div>
                    {isActive ? (
                      <span className="text-xs font-semibold text-[var(--rok-success)] flex items-center gap-1 shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        {bi('当前', 'Active', lang)}
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`account-switch-${acc.id}`}
                          onClick={() =>
                            void switchAccount(acc.id).then(() => {
                              void refreshHostContext();
                              void useRosterStore.getState().loadAgents();
                            })
                          }
                          className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
                        >
                          {bi('切换', 'Switch', lang)}
                        </button>
                        <button
                          type="button"
                          data-testid={`account-remove-${acc.id}`}
                          onClick={() =>
                            void removeAccount(acc.id).then(() =>
                              pushToast(bi('已移除账号', 'Account removed', lang), 'info'),
                            )
                          }
                          aria-label={bi('移除账号', 'Remove account', lang)}
                          className="h-7 w-7 rounded-full flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-danger)] hover:bg-[var(--rok-danger)]/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="account-change-password-btn"
              onClick={() => setPwModalOpen(true)}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{bi('修改密码', 'Change Password', lang)}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAccountManageOpen(false);
                closeSettings();
                void logout(true);
              }}
              className="h-9 px-4 rounded-full bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{bi('撤销本设备授权', 'Revoke this device', lang)}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* User Profile Avatar Upload/Crop/Remove Modal */}
      <Modal
        open={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        title={bi('个人头像', 'Profile Photo', lang)}
        testId="user-avatar-modal"
      >
        <div className="p-4 space-y-4">
          <div className="flex items-center gap-4 p-3 rounded-[16px] bg-[var(--rok-bg-surface-2)]/70 border border-[var(--rok-border-subtle)]">
            <Avatar
              id={activeAccount?.deviceId ?? 'user'}
              name={profile.displayName || activeAccount?.label || 'RokBot'}
              avatarDataUrl={profile.avatarDataUrl}
              size={64}
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate">
                {profile.displayName || activeAccount?.user?.displayName || 'RokBot User'}
              </div>
              <div className="text-xs text-[var(--rok-text-muted)]">
                {bi('自动居中裁切为 256×256 PNG', 'Auto center-cropped to 256×256 PNG', lang)}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="w-full h-10 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center gap-2 text-sm font-semibold cursor-pointer hover:opacity-90 transition">
              <Upload className="w-4 h-4" />
              <span>
                {avatarBusy
                  ? bi('处理中…', 'Uploading…', lang)
                  : bi('上传新头像 (256×256 PNG)', 'Upload Photo (256×256 PNG)', lang)}
              </span>
              <input
                data-testid="user-avatar-upload-input"
                type="file"
                accept="image/*"
                className="hidden"
                disabled={avatarBusy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadUserAvatar(f);
                }}
              />
            </label>

            {profile.avatarDataUrl && (
              <button
                type="button"
                data-testid="user-avatar-remove-btn"
                disabled={avatarBusy}
                onClick={() => void handleRemoveUserAvatar()}
                className="w-full h-9 px-4 rounded-full bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                {bi('移除当前头像', 'Remove photo', lang)}
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Change Password Modal (POST /local/account/password) */}
      <Modal
        open={pwModalOpen}
        onClose={() => setPwModalOpen(false)}
        title={bi('修改密码', 'Change Password', lang)}
        testId="change-password-modal"
      >
        <form onSubmit={handleChangePassword} className="p-4 space-y-3">
          <input
            type="password"
            data-testid="change-pw-current-input"
            value={curPw}
            onChange={(e) => setCurPw(e.target.value)}
            placeholder={bi('当前密码', 'Current password', lang)}
            className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <input
            type="password"
            data-testid="change-pw-new-input"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder={bi('新密码', 'New password', lang)}
            className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <input
            type="password"
            data-testid="change-pw-confirm-input"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            placeholder={bi('确认新密码（可选）', 'Confirm new password', lang)}
            className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPwModalOpen(false)}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              data-testid="change-pw-submit-btn"
              disabled={pwBusy || !curPw || !newPw}
              className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              {pwBusy ? bi('更新中…', 'Updating…', lang) : bi('更新密码', 'Update password', lang)}
            </button>
          </div>
        </form>
      </Modal>

      {/* In-Place Add Another Account Modal */}
      <Modal
        open={addAccountOpen}
        onClose={() => setAddAccountOpen(false)}
        title={bi('登录另一个账号', 'Sign in another account', lang)}
        testId="add-account-modal"
      >
        <form onSubmit={handleAddAccount} className="p-4 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('Host 地址', 'Host URL', lang)}
            </label>
            <input
              type="url"
              required
              data-testid="add-account-url-input"
              value={addHostUrl}
              onChange={(e) => setAddHostUrl(e.target.value)}
              placeholder="http://127.0.0.1:18081"
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('用户名', 'Username', lang)}
            </label>
            <input
              type="text"
              data-testid="add-account-username-input"
              value={addUsername}
              onChange={(e) => setAddUsername(e.target.value)}
              placeholder="admin"
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
              {bi('密码', 'Password', lang)}
            </label>
            <input
              type="password"
              required
              data-testid="add-account-password-input"
              value={addPassword}
              onChange={(e) => setAddPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
            />
          </div>
          {addError && (
            <div className="px-3 py-2 rounded-[10px] bg-[var(--rok-danger)]/10 text-xs text-[var(--rok-danger)]">
              {addError}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setAddAccountOpen(false)}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              data-testid="add-account-submit-btn"
              disabled={addBusy || !addHostUrl.trim() || !addPassword}
              className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              {addBusy ? bi('登录中…', 'Signing in…', lang) : bi('登录并切换', 'Sign in & switch', lang)}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const ModelsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const pushToast = useUiStore((s) => s.pushToast);

  const [config, setConfig] = useState<ModelRoutingConfig | null>(null);
  const [canConfigure, setCanConfigure] = useState(true);
  const [adminPw, setAdminPw] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const isAdmin = activeAccount?.user?.role === 'admin';
  const hostUrl = activeAccount?.gatewayUrl ? activeAccount.gatewayUrl.replace(/\/+$/, '') : '';
  const adminPortalUrl = hostUrl ? `${hostUrl}/admin/` : '';

  const load = () => {
    void api
      .getModelConfig()
      .then((res) => {
        setConfig(res.config);
        setCanConfigure(res.canConfigureModel ?? true);
      })
      .catch(() => setCanConfigure(false));
  };

  useEffect(load, []);

  const saveConfig = async (next: ModelRoutingConfig) => {
    try {
      const res = await api.updateModelConfig(next as ModelRoutingConfig);
      setConfig(res.config);
      pushToast(bi('模型配置已保存', 'Model configuration saved', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed', 'danger');
    }
  };

  const handleStepUp = async (e: React.FormEvent) => {
    e.preventDefault();
    api.transport.setAdminPassword(adminPw);
    load();
  };

  const handleTestDefaultModel = async (profileId: string | undefined) => {
    if (!profileId) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testModelConfig({ profileId });
      const msg = res.ok
        ? bi(
            `默认模型响应正常（${res.latencyMs}ms）：${res.reply || res.model}`,
            `Default model OK (${res.latencyMs}ms): ${res.reply || res.model}`,
            lang,
          )
        : res.message || bi('模型测试未通过', 'Model test failed', lang);
      setTestResult({ ok: res.ok, text: msg });
      pushToast(msg, res.ok ? 'success' : 'warning');
    } catch (err) {
      const msg = err instanceof Error ? err.message : bi('测试默认模型失败', 'Default model test failed', lang);
      setTestResult({ ok: false, text: msg });
      pushToast(msg, 'danger');
    } finally {
      setTesting(false);
    }
  };

  const hostAdminCard = (
    <div
      data-testid="models-host-admin-note"
      className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-2.5"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--rok-text-primary)]">
            {bi('Host 管理后台（/admin/ → 模型与路由）', 'Host Admin Console (/admin/ -> Models & Routing)', lang)}
          </div>
          <p className="text-[12px] text-[var(--rok-text-muted)] leading-relaxed">
            {bi(
              '免费与本地模型预设、服务商通道及 API Key 统一在 Host 管理后台（/admin/ → 模型与路由）中配置，客户端仅选择已配置档案。',
              'Free/local model presets, providers, and API keys are configured in Host Admin (/admin/ -> Models & Routing). Clients select from configured profiles.',
              lang,
            )}
          </p>
        </div>
        {isAdmin && adminPortalUrl ? (
          <a
            data-testid="models-host-admin-link"
            href={adminPortalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 hover:opacity-90 transition"
          >
            <span>{bi('打开 Host 管理后台', 'Open Host Admin', lang)}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : (
          <span
            data-testid="models-host-admin-member-hint"
            className="text-[11.5px] text-[var(--rok-text-muted)] shrink-0"
          >
            {bi(
              '仅管理员可在 Host 管理后台配置服务商与密钥',
              'Admin access on Host is required to edit providers & keys',
              lang,
            )}
          </span>
        )}
      </div>
    </div>
  );

  if (!config) {
    return (
      <div data-testid="settings-panel-models" className="space-y-4">
        {!canConfigure ? (
          <form
            onSubmit={handleStepUp}
            className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3"
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <KeyRound className="w-4 h-4 text-[var(--rok-warning)]" />
              <span>{bi('需要管理员密码以配置模型', 'Admin password required for model settings', lang)}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={adminPw}
                onChange={(e) => setAdminPw(e.target.value)}
                placeholder={bi('输入管理员密码', 'Admin password', lang)}
                className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold"
              >
                {bi('解锁', 'Unlock', lang)}
              </button>
            </div>
          </form>
        ) : (
          <div className="py-8 text-center text-sm text-[var(--rok-text-muted)]">
            {bi('加载模型配置…', 'Loading model configuration…', lang)}
          </div>
        )}
        {hostAdminCard}
      </div>
    );
  }

  const defaultProfile =
    config.profiles.find((p) => p.id === config.defaultRoute?.profileId) ?? null;
  const defaultProvider = defaultProfile
    ? config.providers.find((pr) => pr.id === defaultProfile.providerId) ?? null
    : null;

  return (
    <div data-testid="settings-panel-models" className="space-y-4">
      {/* 1. Current Default Model status + Test Default Model */}
      <div
        data-testid="models-current-status"
        className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-[11px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4 text-[var(--rok-blue-accent)]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[12px] font-medium text-[var(--rok-text-muted)]">
                  {bi('当前默认模型', 'Current Default Model', lang)}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                    defaultProfile
                      ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                      : 'bg-[var(--rok-warning)]/12 text-[var(--rok-warning)]'
                  }`}
                >
                  {defaultProfile ? bi('已就绪', 'Active', lang) : bi('未指定', 'Unset', lang)}
                </span>
              </div>
              <div className="text-[14px] font-semibold text-[var(--rok-text-primary)] truncate mt-0.5">
                {defaultProfile
                  ? `${defaultProfile.name} (${defaultProfile.model})`
                  : bi('尚未选择默认模型档案', 'No default profile selected', lang)}
              </div>
              <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate mt-0.5">
                {defaultProvider
                  ? `${defaultProvider.name} · ${defaultProvider.apiFormat}`
                  : bi(
                      `共 ${config.profiles.length} 个已配置模型档案`,
                      `${config.profiles.length} configured profiles`,
                      lang,
                    )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="models-test-default-btn"
              disabled={testing || !defaultProfile}
              onClick={() => void handleTestDefaultModel(defaultProfile?.id)}
              className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3" />}
              <span>{testing ? bi('测试中…', 'Testing…', lang) : bi('测试默认模型', 'Test Default Model', lang)}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void api.forceModelReload().then(() => pushToast(bi('已触发模型重载', 'Reload triggered', lang), 'info'))
              }
              className="h-8 px-3 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-medium flex items-center gap-1 cursor-pointer transition"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{bi('重载', 'Reload', lang)}</span>
            </button>
          </div>
        </div>

        {testResult && (
          <div
            data-testid="models-test-result"
            className={`px-3 py-2 rounded-[10px] text-xs flex items-center gap-2 ${
              testResult.ok
                ? 'bg-[var(--rok-success)]/10 text-[var(--rok-success)]'
                : 'bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{testResult.text}</span>
          </div>
        )}
      </div>

      {/* 2. Configured Model Profiles Route Selector */}
      <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="models-default-route-select"
            className="text-[13px] font-semibold text-[var(--rok-text-primary)]"
          >
            {bi('已配置模型档案路由', 'Configured Model Profiles', lang)}
          </label>
          <span className="text-[11px] text-[var(--rok-text-muted)] tabular-nums">
            {config.profiles.length}
          </span>
        </div>
        <select
          id="models-default-route-select"
          data-testid="models-default-route-select"
          value={config.defaultRoute?.profileId ?? ''}
          onChange={(e) => {
            const profileId = e.target.value;
            void saveConfig({
              ...config,
              defaultRoute: profileId
                ? {
                    profileId,
                    effort: config.defaultRoute?.effort ?? 'default',
                    fallbacks: config.defaultRoute?.fallbacks ?? [],
                  }
                : null,
            });
          }}
          className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-sm outline-none"
        >
          <option value="">{bi('未指定', 'None', lang)}</option>
          {config.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.model})
            </option>
          ))}
        </select>
      </div>

      {/* 3. 6 Scenario Routes */}
      <div
        data-testid="models-scenario-routes"
        className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3"
      >
        <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
          {bi('6 个场景专属路由', '6 Scenario Routes', lang)}
        </div>
        <div className="space-y-2.5">
          {SCENARIOS.map((sc) => {
            const cur = config.scenarioRoutes?.[sc.key]?.profileId ?? '';
            return (
              <div key={sc.key} className="flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium shrink-0">
                  {bi(sc.zh, sc.en, lang)}
                </span>
                <select
                  data-testid={`scenario-route-${sc.key}`}
                  value={cur}
                  onChange={(e) => {
                    const val = e.target.value;
                    const nextSc = { ...(config.scenarioRoutes ?? {}) };
                    if (!val) delete nextSc[sc.key];
                    else nextSc[sc.key] = { profileId: val, effort: 'default' };
                    void saveConfig({ ...config, scenarioRoutes: nextSc });
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-xs outline-none max-w-[220px]"
                >
                  <option value="">{bi('沿用默认路由', 'Default route', lang)}</option>
                  {config.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Host Admin Console note */}
      {hostAdminCard}
    </div>
  );
};

export const UsageSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const [range, setRange] = useState<'today' | '7d' | '30d'>('7d');
  const [report, setReport] = useState<UsageReportResponse | null>(null);

  useEffect(() => {
    void api
      .getUsageReport({ range, limit: 20 })
      .then(setReport)
      .catch(() => setReport(null));
  }, [range]);

  const totals = report?.totals;
  const buckets = report?.buckets ?? [];
  const maxVal = Math.max(1, ...buckets.map((c) => c.total ?? c.input + c.output));
  const byModel = report?.dimensions?.model ?? [];

  return (
    <div data-testid="settings-panel-usage" className="space-y-4">
      <div className="flex gap-2">
        {(['today', '7d', '30d'] as const).map((r) => (
          <button
            key={r}
            type="button"
            data-testid={`usage-range-${r}`}
            onClick={() => setRange(r)}
            className={`h-8 px-4 rounded-full text-xs font-semibold cursor-pointer ${
              range === r
                ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
            }`}
          >
            {r === 'today' ? bi('今天', 'Today', lang) : r === '7d' ? bi('近 7 天', '7 Days', lang) : bi('近 30 天', '30 Days', lang)}
          </button>
        ))}
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
          <div className="text-[11px] text-[var(--rok-text-muted)]">{bi('总 Token', 'Total Tokens', lang)}</div>
          <div className="text-[18px] font-bold font-mono mt-0.5">
            {(totals?.total ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
          <div className="text-[11px] text-[var(--rok-text-muted)]">{bi('输入', 'Input', lang)}</div>
          <div className="text-[18px] font-bold font-mono mt-0.5">
            {(totals?.input ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
          <div className="text-[11px] text-[var(--rok-text-muted)]">{bi('输出', 'Output', lang)}</div>
          <div className="text-[18px] font-bold font-mono mt-0.5">
            {(totals?.output ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
          <div className="text-[11px] text-[var(--rok-text-muted)]">{bi('缓存命中率', 'Cache Hit', lang)}</div>
          <div className="text-[18px] font-bold font-mono mt-0.5">
            {totals?.cacheHitRate != null ? `${Math.round(totals.cacheHitRate * 100)}%` : '—'}
          </div>
        </div>
      </div>

      {/* SVG bar chart */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)]">
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--rok-text-secondary)] uppercase mb-3">
          <Activity className="w-3.5 h-3.5" />
          <span>{bi('用量趋势', 'Token Trend', lang)}</span>
        </div>
        {buckets.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--rok-text-muted)]">
            {bi('暂无统计数据', 'No usage data yet', lang)}
          </div>
        ) : (
          <svg
            data-testid="usage-svg-chart"
            viewBox={`0 0 ${Math.max(240, buckets.length * 28)} 120`}
            className="w-full h-36"
          >
            {buckets.map((pt, i) => {
              const total = pt.total ?? pt.input + pt.output;
              const h = Math.max(4, Math.round((total / maxVal) * 86));
              const x = i * 28 + 6;
              return (
                <g key={pt.start}>
                  <rect
                    x={x}
                    y={96 - h}
                    width={16}
                    height={h}
                    rx={4}
                    fill="var(--rok-blue-accent)"
                  />
                  <text
                    x={x + 8}
                    y={112}
                    textAnchor="middle"
                    fontSize="8"
                    fill="var(--rok-text-muted)"
                  >
                    {pt.start.slice(5, 10)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Model breakdown */}
      {byModel.length > 0 && (
        <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2">
          <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
            {bi('按模型分布', 'By Model', lang)}
          </div>
          {byModel.map((row) => (
            <div key={row.key} className="flex items-center justify-between text-xs py-1">
              <span className="font-mono truncate pr-2">{row.label || row.key}</span>
              <span className="font-mono text-[var(--rok-text-secondary)]">
                {row.total.toLocaleString()} ({row.requests})
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AppearanceSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const soundId = useSessionStore((s) => s.soundId);
  const playNotificationSoundEnabled = useSessionStore((s) => s.playNotificationSound);
  const hapticsEnabled = useSessionStore((s) => s.hapticsEnabled);
  const hostSettings = useSessionStore((s) => s.hostSettings);

  const setSoundId = useSessionStore((s) => s.setSoundId);
  const setPlayNotificationSound = useSessionStore((s) => s.setPlayNotificationSound);
  const setHapticsEnabled = useSessionStore((s) => s.setHapticsEnabled);
  const updateHostSettings = useSessionStore((s) => s.updateHostSettings);
  const pushToast = useUiStore((s) => s.pushToast);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setNotificationsOpen = useUiStore((s) => s.setNotificationsOpen);

  const [frequency, setFrequency] = useState<'every-reply' | 'task-complete'>('every-reply');
  const [browserNotifPerm, setBrowserNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  useEffect(() => {
    void api
      .getNotificationSettings()
      .then((r) => setFrequency(r.frequency))
      .catch(() => undefined);
  }, []);

  return (
    <div data-testid="settings-panel-appearance" className="space-y-5">
      {/* Notification preferences */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('通知设置', 'Notification Preferences', lang)}
        </div>
        <div className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13.5px] font-medium">{bi('启用通知', 'Notifications enabled', lang)}</div>
              <div className="text-[12px] text-[var(--rok-text-muted)]">
                {bi('接收 Bot 回复与任务完成提醒', 'Receive alerts for Bot replies and completed tasks', lang)}
              </div>
            </div>
            <RokBotSwitch
              testId="settings-notifications-enabled-switch"
              checked={hostSettings.notifications?.isEnabled ?? false}
              onChange={(checked) =>
                void updateHostSettings({ notifications: { isEnabled: checked } })
              }
            />
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-3">
            <div>
              <div className="text-[13.5px] font-medium">
                {bi('播放通知提示音', 'Play notification sound', lang)}
              </div>
              <div className="text-[12px] text-[var(--rok-text-muted)]">
                {bi('独立控制声音播放，关闭后仅显示静默横幅', 'Control alert audio independently from banners', lang)}
              </div>
            </div>
            <RokBotSwitch
              testId="settings-play-sound-switch"
              checked={playNotificationSoundEnabled && hostSettings.playNotificationSound !== false}
              onChange={(checked) => setPlayNotificationSound(checked)}
            />
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] flex items-center justify-between">
            <span className="text-[13.5px] font-medium">{bi('通知频率', 'Frequency', lang)}</span>
            <select
              value={frequency}
              onChange={(e) => {
                const f = e.target.value as 'every-reply' | 'task-complete';
                setFrequency(f);
                void api.updateNotificationSettings(f);
              }}
              className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
            >
              <option value="every-reply">{bi('每条回复', 'Every reply', lang)}</option>
              <option value="task-complete">{bi('仅任务完成', 'Task complete only', lang)}</option>
            </select>
          </div>

          <div className="pt-3 border-t border-[var(--rok-border-subtle)] flex items-center justify-between">
            <span className="text-[13.5px] font-medium">{bi('触感反馈', 'Haptics', lang)}</span>
            <RokBotSwitch
              checked={hapticsEnabled}
              onChange={(checked) => {
                setHapticsEnabled(checked);
                if (checked) triggerHaptic();
              }}
            />
          </div>

          {browserNotifPerm !== 'unsupported' && (
            <div className="flex items-center justify-between pt-3 border-t border-[var(--rok-border-subtle)] text-xs">
              <span className="text-[var(--rok-text-secondary)]">
                {bi('浏览器通知权限', 'Browser notification permission', lang)}:{' '}
                <strong className="text-[var(--rok-text-primary)]">{browserNotifPerm}</strong>
              </span>
              {browserNotifPerm !== 'granted' && (
                <button
                  type="button"
                  data-testid="settings-request-browser-notif-btn"
                  onClick={() => {
                    if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
                      void Notification.requestPermission().then((p) => setBrowserNotifPerm(p));
                    }
                  }}
                  className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] font-semibold cursor-pointer"
                >
                  {bi('请求授权', 'Request permission', lang)}
                </button>
              )}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="settings-open-notifications-btn"
              onClick={() => {
                closeSettings();
                setNotificationsOpen(true);
              }}
              className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 inline mr-1" />
              {bi('通知中心', 'Notifications Center', lang)}
            </button>

            <button
              type="button"
              onClick={() =>
                void api
                  .testPush()
                  .then(() => pushToast(bi('已发送测试通知', 'Test notification sent', lang), 'success'))
                  .catch(() => pushToast(bi('推送测试失败', 'Push test failed', lang), 'danger'))
              }
              className="h-8 px-4 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5 inline mr-1" />
              {bi('发送测试推送', 'Send test push', lang)}
            </button>
          </div>
        </div>
      </section>

      {/* 5 Notification Sounds Preview (from design-tokens assets) */}
      <section className="space-y-2">
        <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('提示音预览（5 种）', 'Notification Sounds (5)', lang)}
        </div>
        <div
          data-testid="settings-sounds-list"
          className="p-4 rounded-[16px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rok-text-secondary)] mb-1">
            <Volume2 className="w-3.5 h-3.5" />
            <span>{bi('选择并试听提醒音效', 'Choose and preview alert sound', lang)}</span>
          </div>
          {SOUND_OPTIONS.map((s) => (
            <div
              key={s.id}
              className={`px-3 py-2 rounded-[12px] flex items-center justify-between ${
                soundId === s.id
                  ? 'bg-[var(--rok-bg-surface-2)] font-semibold'
                  : 'hover:bg-[var(--rok-bg-surface-2)]/50'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSoundId(s.id);
                  void playNotificationSound(s.id);
                }}
                className="flex-1 text-left text-sm flex items-center gap-2 cursor-pointer"
              >
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                    soundId === s.id ? 'border-[var(--rok-blue-accent)] bg-[var(--rok-blue-accent)] text-white' : 'border-[var(--rok-border)]'
                  }`}
                >
                  {soundId === s.id && <Check className="w-2.5 h-2.5" />}
                </span>
                <span>{bi(s.labelZh, s.labelEn, lang)}</span>
              </button>
              <button
                type="button"
                data-testid={`sound-preview-${s.id}`}
                onClick={() => void playNotificationSound(s.id)}
                className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>{bi('试听', 'Preview', lang)}</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
