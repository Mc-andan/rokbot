import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  KeyRound,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Volume2,
} from 'lucide-react';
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
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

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
  const switchAccount = useSessionStore((s) => s.switchAccount);
  const logout = useSessionStore((s) => s.logout);
  const refreshHostContext = useSessionStore((s) => s.refreshHostContext);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setRoute = useUiStore((s) => s.setRoute);
  const pushToast = useUiStore((s) => s.pushToast);

  const [displayName, setDisplayName] = useState(profile.displayName ?? '');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateProfile({
        displayName: displayName.trim(),
        avatarDataUrl: profile.avatarDataUrl ?? null,
      });
      await refreshHostContext();
      pushToast(bi('个人资料已保存', 'Profile saved', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curPw || !newPw) return;
    try {
      await api.changePassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      pushToast(bi('密码已更新', 'Password updated', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    }
  };

  return (
    <div data-testid="settings-panel-account" className="space-y-5">
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center gap-3.5">
        <Avatar
          id={activeAccount?.deviceId ?? 'user'}
          name={profile.displayName || activeAccount?.label || 'RokBot'}
          avatarDataUrl={profile.avatarDataUrl}
          size={56}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-bold truncate">
            {profile.displayName || activeAccount?.user?.displayName || 'RokBot User'}
          </div>
          <div className="text-[12.5px] text-[var(--rok-text-muted)] truncate">
            {activeAccount?.gatewayUrl}
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3"
      >
        <div className="text-[13px] font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('个人资料', 'Profile', lang)}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={bi('显示名称', 'Display name', lang)}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
          />
          <button
            type="submit"
            className="h-9 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
          >
            {bi('保存', 'Save', lang)}
          </button>
        </div>
      </form>

      {/* Multi-account switcher */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-bold text-[var(--rok-text-secondary)] uppercase">
            {bi('已连接 Host 账号', 'Host Accounts', lang)}
          </span>
          <button
            type="button"
            onClick={() => {
              closeSettings();
              setRoute('login');
            }}
            className="text-xs font-semibold text-[var(--rok-blue-accent)] cursor-pointer"
          >
            {bi('+ 添加 Host', '+ Add Host', lang)}
          </button>
        </div>
        <div className="divide-y divide-[var(--rok-border)]">
          {accounts.map((acc) => (
            <div key={acc.id} className="py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{acc.label}</div>
                <div className="text-xs text-[var(--rok-text-muted)] truncate">{acc.gatewayUrl}</div>
              </div>
              {acc.id === activeAccount?.id ? (
                <span className="text-xs font-semibold text-[var(--rok-success)] flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  {bi('当前', 'Active', lang)}
                </span>
              ) : (
                <button
                  type="button"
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
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Password change */}
      <form
        onSubmit={handleChangePassword}
        className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5"
      >
        <div className="text-[13px] font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('修改密码', 'Change Password', lang)}
        </div>
        <input
          type="password"
          value={curPw}
          onChange={(e) => setCurPw(e.target.value)}
          placeholder={bi('当前密码', 'Current password', lang)}
          className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
        />
        <input
          type="password"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
          placeholder={bi('新密码', 'New password', lang)}
          className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!curPw || !newPw}
            className="h-8 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold disabled:opacity-40 cursor-pointer"
          >
            {bi('更新密码', 'Update password', lang)}
          </button>
        </div>
      </form>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="settings-logout-btn"
          onClick={() => {
            closeSettings();
            void logout(false);
          }}
          className="h-10 px-5 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[var(--rok-danger)] text-sm font-semibold flex items-center gap-2 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{bi('退出登录', 'Sign out', lang)}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            closeSettings();
            void logout(true);
          }}
          className="h-10 px-5 rounded-full bg-[var(--rok-danger)] text-white text-sm font-semibold cursor-pointer"
        >
          {bi('撤销本设备授权', 'Revoke this device', lang)}
        </button>
      </div>
    </div>
  );
};

export const ModelsSettingsPanel: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);

  const [config, setConfig] = useState<ModelRoutingConfig | null>(null);
  const [canConfigure, setCanConfigure] = useState(true);
  const [adminPw, setAdminPw] = useState('');
  const [testing, setTesting] = useState(false);
  const [newProviderName, setNewProviderName] = useState('');
  const [newProviderFormat, setNewProviderFormat] = useState<'openai' | 'openai-responses' | 'anthropic'>('openai');
  const [newProviderUrl, setNewProviderUrl] = useState('https://api.openai.com/v1');
  const [newProviderKey, setNewProviderKey] = useState('');
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileModel, setNewProfileModel] = useState('');
  const [newProfileProviderId, setNewProfileProviderId] = useState('');

  const load = () => {
    void api
      .getModelConfig()
      .then((res) => {
        setConfig(res.config);
        setCanConfigure(res.canConfigureModel ?? true);
        if (!newProfileProviderId && res.config.providers[0]) {
          setNewProfileProviderId(res.config.providers[0].id);
        }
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

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await api.testModelConfig({});
      pushToast(
        res.ok
          ? bi(`测试成功 (${res.latencyMs ?? 0}ms)`, `Test OK (${res.latencyMs ?? 0}ms)`, lang)
          : res.message || 'Test failed',
        res.ok ? 'success' : 'danger',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Test failed', 'danger');
    } finally {
      setTesting(false);
    }
  };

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
      </div>
    );
  }

  return (
    <div data-testid="settings-panel-models" className="space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('默认路由 & 测试', 'Default Route & Diagnostics', lang)}
        </h3>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTest()}
            className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
          >
            {testing ? '…' : bi('测试连接', 'Test', lang)}
          </button>
          <button
            type="button"
            onClick={() => void api.forceModelReload().then(() => pushToast('Reload triggered', 'info'))}
            className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{bi('重载', 'Reload', lang)}</span>
          </button>
        </div>
      </div>

      {/* Default route */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <label className="block text-xs font-semibold text-[var(--rok-text-secondary)]">
          {bi('默认模型档案', 'Default profile', lang)}
        </label>
        <select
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
          className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-sm outline-none"
        >
          <option value="">{bi('未指定', 'None', lang)}</option>
          {config.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.model})
            </option>
          ))}
        </select>
      </div>

      {/* 6 Scenario Routes */}
      <div
        data-testid="models-scenario-routes"
        className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3"
      >
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('6 个场景专属路由', '6 Scenario Routes', lang)}
        </div>
        <div className="space-y-2.5">
          {SCENARIOS.map((sc) => {
            const cur = config.scenarioRoutes?.[sc.key]?.profileId ?? '';
            return (
              <div key={sc.key} className="flex items-center justify-between gap-3">
                <span className="text-[13.5px] font-medium shrink-0">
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
                  className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none max-w-[220px]"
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

      {/* Providers list + add */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('模型服务商', 'Providers', lang)} ({config.providers.length})
        </div>
        <div className="space-y-2">
          {config.providers.map((prov) => (
            <div
              key={prov.id}
              className="px-3 py-2 rounded-[12px] bg-[var(--rok-bg-surface-2)] flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">{prov.name}</div>
                <div className="text-[var(--rok-text-muted)] truncate">
                  {prov.apiFormat} · {prov.baseUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void saveConfig({
                    ...config,
                    providers: config.providers.filter((p) => p.id !== prov.id),
                  })
                }
                className="text-[var(--rok-danger)] p-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <input
            type="text"
            value={newProviderName}
            onChange={(e) => setNewProviderName(e.target.value)}
            placeholder={bi('名称 (如 OpenAI)', 'Name', lang)}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          />
          <select
            value={newProviderFormat}
            onChange={(e) => setNewProviderFormat(e.target.value as typeof newProviderFormat)}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          >
            <option value="openai">OpenAI Chat</option>
            <option value="openai-responses">OpenAI Responses</option>
            <option value="anthropic">Anthropic</option>
          </select>
          <input
            type="url"
            value={newProviderUrl}
            onChange={(e) => setNewProviderUrl(e.target.value)}
            placeholder="Base URL"
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          />
          <input
            type="password"
            value={newProviderKey}
            onChange={(e) => setNewProviderKey(e.target.value)}
            placeholder="API Key"
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            if (!newProviderName.trim()) return;
            const id = `prov-${Date.now()}`;
            void saveConfig({
              ...config,
              providers: [
                ...config.providers,
                {
                  id,
                  name: newProviderName.trim(),
                  apiFormat: newProviderFormat,
                  baseUrl: newProviderUrl.trim(),
                  ...(newProviderKey ? { apiKey: newProviderKey } : {}),
                },
              ],
            });
            setNewProviderName('');
            setNewProviderKey('');
          }}
          className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{bi('添加服务商', 'Add provider', lang)}</span>
        </button>
      </div>

      {/* Add profile */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('模型档案', 'Profiles', lang)} ({config.profiles.length})
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="text"
            value={newProfileName}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder={bi('档案名称', 'Profile name', lang)}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          />
          <input
            type="text"
            value={newProfileModel}
            onChange={(e) => setNewProfileModel(e.target.value)}
            placeholder="gpt-5 / claude-4"
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          />
          <select
            value={newProfileProviderId}
            onChange={(e) => setNewProfileProviderId(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs outline-none"
          >
            {config.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!newProfileName.trim() || !newProfileModel.trim() || !newProfileProviderId) return;
            void saveConfig({
              ...config,
              profiles: [
                ...config.profiles,
                {
                  id: `prof-${Date.now()}`,
                  name: newProfileName.trim(),
                  model: newProfileModel.trim(),
                  providerId: newProfileProviderId,
                },
              ],
            });
            setNewProfileName('');
            setNewProfileModel('');
          }}
          className="h-8 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{bi('添加档案', 'Add profile', lang)}</span>
        </button>
      </div>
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
  const appearance = useSessionStore((s) => s.appearance);
  const localeMode = useSessionStore((s) => s.localeMode);
  const soundId = useSessionStore((s) => s.soundId);
  const hapticsEnabled = useSessionStore((s) => s.hapticsEnabled);
  const hostSettings = useSessionStore((s) => s.hostSettings);

  const setAppearance = useSessionStore((s) => s.setAppearance);
  const setLocaleMode = useSessionStore((s) => s.setLocaleMode);
  const setSoundId = useSessionStore((s) => s.setSoundId);
  const setHapticsEnabled = useSessionStore((s) => s.setHapticsEnabled);
  const updateHostSettings = useSessionStore((s) => s.updateHostSettings);
  const pushToast = useUiStore((s) => s.pushToast);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setNotificationsOpen = useUiStore((s) => s.setNotificationsOpen);

  const [frequency, setFrequency] = useState<'every-reply' | 'task-complete'>('every-reply');

  useEffect(() => {
    void api
      .getNotificationSettings()
      .then((r) => setFrequency(r.frequency))
      .catch(() => undefined);
  }, []);

  const autoTz = !hostSettings.userTimeZoneOverride;
  const localTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';

  return (
    <div data-testid="settings-panel-appearance" className="space-y-4">
      {/* Theme */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('外观主题', 'Appearance', lang)}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['auto', 'light', 'dark'] as AppearanceMode[]).map((m) => (
            <button
              key={m}
              type="button"
              data-testid={`settings-theme-${m}`}
              onClick={() => setAppearance(m)}
              className={`h-9 rounded-full text-xs font-semibold cursor-pointer ${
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

      {/* Language */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          {bi('语言', 'Language', lang)}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['zh', 'en', 'auto'] as LocaleMode[]).map((l) => (
            <button
              key={l}
              type="button"
              data-testid={`settings-lang-${l}`}
              onClick={() => setLocaleMode(l)}
              className={`h-9 rounded-full text-xs font-semibold cursor-pointer ${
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

      {/* Timezone */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">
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
          className="w-full h-9 px-3 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-xs outline-none disabled:opacity-50"
        >
          {Array.from(new Set([localTz, ...TIMEZONES])).map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
      </div>

      {/* 5 Notification Sounds Preview (from design-tokens assets) */}
      <div
        data-testid="settings-sounds-list"
        className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5"
      >
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--rok-text-secondary)] uppercase">
          <Volume2 className="w-3.5 h-3.5" />
          <span>{bi('提示音预览（5 种）', 'Notification Sounds (5)', lang)}</span>
        </div>
        <div className="space-y-1.5">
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
      </div>

      {/* Haptics & Notification frequency */}
      <div className="p-4 rounded-[18px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{bi('触感反馈', 'Haptics', lang)}</span>
          <RokBotSwitch
            checked={hapticsEnabled}
            onChange={(checked) => {
              setHapticsEnabled(checked);
              if (checked) triggerHaptic();
            }}
          />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{bi('启用通知', 'Notifications enabled', lang)}</span>
          <RokBotSwitch
            checked={hostSettings.notifications?.isEnabled ?? false}
            onChange={(checked) =>
              void updateHostSettings({ notifications: { isEnabled: checked } })
            }
          />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{bi('通知频率', 'Frequency', lang)}</span>
          <select
            value={frequency}
            onChange={(e) => {
              const f = e.target.value as 'every-reply' | 'task-complete';
              setFrequency(f);
              void api.updateNotificationSettings(f);
            }}
            className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs"
          >
            <option value="every-reply">{bi('每条回复', 'Every reply', lang)}</option>
            <option value="task-complete">{bi('仅任务完成', 'Task complete only', lang)}</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="h-8 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 inline mr-1" />
            {bi('发送测试推送', 'Send test push', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
