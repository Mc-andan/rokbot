import React, { useState } from 'react';
import { Check, ClipboardPaste, Globe, KeyRound, Laptop, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import appIconUrl from '@/assets/logo/rokbot-app-icon.svg';
import { bi } from '@/lib/i18n';
import type { AppearanceMode } from '@/lib/theme';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { normalizePairingCode } from '@/transport';

function defaultHostUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:18081';
}

export const LoginPage: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const appearance = useSessionStore((s) => s.appearance);
  const setAppearance = useSessionStore((s) => s.setAppearance);
  const setLocaleMode = useSessionStore((s) => s.setLocaleMode);
  const accounts = useSessionStore((s) => s.accounts);
  const pair = useSessionStore((s) => s.pair);
  const switchAccount = useSessionStore((s) => s.switchAccount);
  const removeAccount = useSessionStore((s) => s.removeAccount);
  const refreshHostContext = useSessionStore((s) => s.refreshHostContext);
  const pushToast = useUiStore((s) => s.pushToast);

  const [hostUrl, setHostUrl] = useState(defaultHostUrl);
  const [authMode, setAuthMode] = useState<'code' | 'password'>('code');
  const [pairingCode, setPairingCode] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cycleAppearance = () => {
    const order: AppearanceMode[] = ['auto', 'light', 'dark'];
    const idx = order.indexOf(appearance);
    setAppearance(order[(idx + 1) % order.length]!);
  };

  const handlePasteHost = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text?.trim()) setHostUrl(text.trim());
    } catch {
      pushToast(bi('无法读取剪贴板', 'Clipboard unavailable', lang), 'warning');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedHost = hostUrl.trim();
    if (!trimmedHost) {
      setError(bi('请输入 Host 地址', 'Please enter Host address', lang));
      return;
    }

    if (authMode === 'code') {
      const code = normalizePairingCode(pairingCode);
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
        setError(
          bi(
            '请输入 6 位有效配对码（不含 I/O/1/0）',
            'Enter a 6-character pairing code (no I, O, 1, or 0)',
            lang,
          ),
        );
        return;
      }
      setSubmitting(true);
      try {
        await pair({ gatewayUrl: trimmedHost, pairingKey: code });
        await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
      } catch (err) {
        setError(err instanceof Error ? err.message : bi('连接失败', 'Connection failed', lang));
      } finally {
        setSubmitting(false);
      }
    } else {
      if (!password) {
        setError(bi('请输入密码', 'Please enter password', lang));
        return;
      }
      setSubmitting(true);
      try {
        await pair({
          gatewayUrl: trimmedHost,
          password,
          ...(username.trim() ? { username: username.trim() } : {}),
        });
        await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
      } catch (err) {
        setError(err instanceof Error ? err.message : bi('登录失败', 'Sign in failed', lang));
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleSwitchSaved = async (accountId: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await switchAccount(accountId);
      await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : bi('切换失败', 'Switch failed', lang));
    } finally {
      setSubmitting(false);
    }
  };

  const themeIcon =
    appearance === 'light' ? (
      <Sun className="w-4 h-4" />
    ) : appearance === 'dark' ? (
      <Moon className="w-4 h-4" />
    ) : (
      <Laptop className="w-4 h-4" />
    );

  const themeLabel =
    appearance === 'light'
      ? bi('浅色', 'Light', lang)
      : appearance === 'dark'
        ? bi('深色', 'Dark', lang)
        : bi('系统', 'System', lang);

  return (
    <div
      data-testid="login-page"
      className="min-h-full bg-[var(--rok-bg-paper)] text-[var(--rok-text-primary)] flex flex-col items-center justify-center px-4 py-8"
    >
      <div className="w-full max-w-[440px]">
        {/* Top utility row */}
        <div className="flex items-center justify-end gap-2 mb-6">
          <button
            type="button"
            data-testid="login-lang-btn"
            onClick={() => setLocaleMode(lang === 'zh' ? 'en' : 'zh')}
            className="h-9 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--rok-bg-surface-2)] transition"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'zh' ? '中 / EN' : 'EN / 中'}</span>
          </button>
          <button
            type="button"
            data-testid="login-theme-btn"
            onClick={cycleAppearance}
            aria-label={bi('切换主题', 'Switch theme', lang)}
            className="h-9 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--rok-bg-surface-2)] transition"
          >
            {themeIcon}
            <span>{themeLabel}</span>
          </button>
        </div>

        {/* Hero */}
        <div className="mb-6">
          <img
            src={appIconUrl}
            alt="RokBot"
            className="w-14 h-14 rounded-[16px] shadow-sm border border-[var(--rok-border)] mb-4"
          />
          <p className="text-[13px] font-medium text-[var(--rok-text-secondary)] mb-1">
            RokBot · {bi('多端工作区', 'Connected Workspace', lang)}
          </p>
          <h1 className="text-[28px] font-bold tracking-tight">
            {bi('连接你的 RokBot', 'Connect your RokBot', lang)}
          </h1>
          <p className="text-[14px] text-[var(--rok-text-secondary)] mt-1.5 leading-relaxed">
            {bi(
              '输入 Host 地址，使用 6 位配对码或管理员/账户密码完成配对。',
              'Enter the Host address, then pair with a 6-character code or your account/admin password.',
              lang,
            )}
          </p>
        </div>

        {/* Multi-account saved switcher */}
        {accounts.length > 0 && (
          <div
            data-testid="login-account-list"
            className="mb-5 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[var(--rok-radius-card)] overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-[var(--rok-border)] bg-[var(--rok-bg-header)] text-xs font-bold text-[var(--rok-text-secondary)] uppercase tracking-wide">
              {bi('已保存的 Host 账号', 'Saved Host Accounts', lang)}
            </div>
            <div className="divide-y divide-[var(--rok-border)]">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between px-4 py-3 hover:bg-[var(--rok-bg-surface-2)]/50 transition"
                >
                  <button
                    type="button"
                    data-testid={`login-saved-account-${acc.id}`}
                    onClick={() => void handleSwitchSaved(acc.id)}
                    className="flex-1 text-left min-w-0 pr-2"
                  >
                    <div className="text-[15px] font-medium truncate">{acc.label}</div>
                    <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
                      {acc.gatewayUrl} {acc.user?.username ? `· @${acc.user.username}` : ''}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleSwitchSaved(acc.id)}
                      className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{bi('进入', 'Open', lang)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeAccount(acc.id)}
                      aria-label={bi('移除账号', 'Remove account', lang)}
                      className="h-8 w-8 rounded-full flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-danger)] hover:bg-[var(--rok-bg-surface-2)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pairing form */}
        <form
          onSubmit={handleSubmit}
          className="bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[var(--rok-radius-card)] p-4 sm:p-5 space-y-4 shadow-sm"
        >
          <div>
            <label
              htmlFor="rok-host-input"
              className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1.5"
            >
              {bi('Host 地址', 'Host address', lang)}
            </label>
            <div className="flex gap-2">
              <input
                id="rok-host-input"
                data-testid="login-host-input"
                type="url"
                value={hostUrl}
                onChange={(e) => setHostUrl(e.target.value)}
                placeholder="http://127.0.0.1:18081"
                className="flex-1 h-11 px-3.5 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[15px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
              />
              <button
                type="button"
                onClick={() => void handlePasteHost()}
                className="h-11 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[13px] font-medium flex items-center gap-1.5 hover:opacity-80"
              >
                <ClipboardPaste className="w-4 h-4" />
                <span className="hidden sm:inline">{bi('粘贴', 'Paste', lang)}</span>
              </button>
            </div>
          </div>

          {/* Auth mode segmented toggle */}
          <div className="grid grid-cols-2 p-1 rounded-[var(--rok-radius-pill)] bg-[var(--rok-bg-surface-2)]">
            <button
              type="button"
              data-testid="login-mode-code"
              onClick={() => {
                setAuthMode('code');
                setError(null);
              }}
              className={`h-9 rounded-[var(--rok-radius-pill)] text-[13px] font-semibold flex items-center justify-center gap-1.5 transition ${
                authMode === 'code'
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] shadow-sm'
                  : 'text-[var(--rok-text-secondary)]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{bi('配对码', 'Pairing code', lang)}</span>
            </button>
            <button
              type="button"
              data-testid="login-mode-password"
              onClick={() => {
                setAuthMode('password');
                setError(null);
              }}
              className={`h-9 rounded-[var(--rok-radius-pill)] text-[13px] font-semibold flex items-center justify-center gap-1.5 transition ${
                authMode === 'password'
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] shadow-sm'
                  : 'text-[var(--rok-text-secondary)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{bi('账户密码', 'Password', lang)}</span>
            </button>
          </div>

          {authMode === 'code' ? (
            <div>
              <label
                htmlFor="rok-code-input"
                className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1.5"
              >
                {bi('6 位配对码', '6-digit pairing code', lang)}
              </label>
              <input
                id="rok-code-input"
                data-testid="login-code-input"
                type="text"
                autoComplete="one-time-code"
                value={pairingCode}
                onChange={(e) => setPairingCode(normalizePairingCode(e.target.value).slice(0, 6))}
                placeholder="HNJD3D"
                maxLength={8}
                className="w-full h-11 px-3.5 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[17px] font-mono tracking-[0.2em] uppercase outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="rok-username-input"
                  className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1.5"
                >
                  {bi('用户名（多用户 Host 可填）', 'Username (optional, multi-user Host)', lang)}
                </label>
                <input
                  id="rok-username-input"
                  data-testid="login-username-input"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full h-11 px-3.5 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[15px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
                />
              </div>
              <div>
                <label
                  htmlFor="rok-password-input"
                  className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1.5"
                >
                  {bi('密码', 'Password', lang)}
                </label>
                <input
                  id="rok-password-input"
                  data-testid="login-password-input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 px-3.5 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[15px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
                />
              </div>
            </div>
          )}

          {error && (
            <div
              data-testid="login-error"
              role="alert"
              className="px-3.5 py-2.5 rounded-[12px] bg-[var(--rok-danger)]/10 border border-[var(--rok-danger)]/30 text-[13px] text-[var(--rok-danger)]"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              data-testid="login-submit-btn"
              disabled={submitting}
              className="h-11 px-7 rounded-[var(--rok-radius-pill)] bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[15px] font-bold hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
            >
              {submitting ? bi('连接中…', 'Connecting…', lang) : bi('连接', 'Connect', lang)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
