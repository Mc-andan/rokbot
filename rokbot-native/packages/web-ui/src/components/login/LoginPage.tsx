import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Globe,
  KeyRound,
  Laptop,
  Moon,
  ShieldCheck,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { LogoAnimationState } from '@rokbot/design-tokens';
import { parseRokBotConnectUri } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import type { AppearanceMode } from '@/lib/theme';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { normalizePairingCode } from '@/transport';
import { getDesktopBridge } from '@/transport/desktop-bridge';
import { RokBotLivingLogo } from '@/components/common/LivingLogo';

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
  const pendingConnectLink = useUiStore((s) => s.pendingConnectLink);
  const setPendingConnectLink = useUiStore((s) => s.setPendingConnectLink);
  const pushToast = useUiStore((s) => s.pushToast);

  const [hostUrl, setHostUrl] = useState(defaultHostUrl);
  const [authMode, setAuthMode] = useState<'code' | 'password'>('code');
  const [pairingCode, setPairingCode] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedOpen, setSavedOpen] = useState(true);
  const [otpFocused, setOtpFocused] = useState(false);
  const [healthState, setHealthState] = useState<{
    status: 'probing' | 'online' | 'offline';
    version?: string;
  }>({ status: 'probing' });

  const otpInputRef = useRef<HTMLInputElement>(null);
  const autoPairedRef = useRef(false);

  const runPairWithCode = useCallback(
    async (targetUrl: string, rawCode: string) => {
      const code = normalizePairingCode(rawCode);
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
      setError(null);
      try {
        await pair({ gatewayUrl: targetUrl, pairingKey: code });
        setSucceeded(true);
        await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
      } catch (err) {
        setError(err instanceof Error ? err.message : bi('连接失败', 'Connection failed', lang));
      } finally {
        setSubmitting(false);
      }
    },
    [lang, pair, refreshHostContext],
  );

  // Apply pending desktop deep-link stored by App.tsx on cold start
  useEffect(() => {
    if (!pendingConnectLink) return;
    if (pendingConnectLink.theme) setAppearance(pendingConnectLink.theme);
    setHostUrl(pendingConnectLink.url);
    if (pendingConnectLink.code) {
      const clean = normalizePairingCode(pendingConnectLink.code).slice(0, 6);
      setAuthMode('code');
      setPairingCode(clean);
      if (pendingConnectLink.auto && !autoPairedRef.current) {
        autoPairedRef.current = true;
        void runPairWithCode(pendingConnectLink.url, clean);
      }
    }
    setPendingConnectLink(null);
  }, [pendingConnectLink, runPairWithCode, setAppearance, setPendingConnectLink]);

  // Parse `?connect=` or `?url=...&code=...` on mount + handle desktop deep-link
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const connectParam = params.get('connect');
    const parsedConnect = connectParam
      ? parseRokBotConnectUri(connectParam)
      : params.get('url')
        ? {
            url: params.get('url')!,
            code: params.get('code') ?? undefined,
            token: params.get('token') ?? undefined,
            auto: params.get('auto') === '1' || params.get('auto') === 'true',
            theme: (params.get('theme') === 'dark' || params.get('theme') === 'light'
              ? params.get('theme')
              : undefined) as 'light' | 'dark' | undefined,
          }
        : null;

    if (parsedConnect) {
      if (parsedConnect.theme) setAppearance(parsedConnect.theme);
      setHostUrl(parsedConnect.url);
      if (parsedConnect.code) {
        const clean = normalizePairingCode(parsedConnect.code).slice(0, 6);
        setAuthMode('code');
        setPairingCode(clean);
        if (parsedConnect.auto && !autoPairedRef.current) {
          autoPairedRef.current = true;
          void runPairWithCode(parsedConnect.url, clean);
        }
      }
    }

    const bridge = getDesktopBridge();
    if (!bridge) return;
    return bridge.navigation.onDeepLink((link) => {
      if (link.kind === 'connect') {
        if (link.theme) setAppearance(link.theme);
        setHostUrl(link.url);
        if (link.code) {
          const clean = normalizePairingCode(link.code).slice(0, 6);
          setAuthMode('code');
          setPairingCode(clean);
          if (link.auto) {
            void runPairWithCode(link.url, clean);
          }
        }
      }
    });
  }, [runPairWithCode, setAppearance]);

  // Live `/health` probe on hostUrl change
  useEffect(() => {
    const trimmed = hostUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(trimmed)) {
      setHealthState({ status: 'offline' });
      return;
    }
    let cancelled = false;
    setHealthState({ status: 'probing' });
    const timer = setTimeout(() => {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 3000);
      fetch(`${trimmed}/health`, { signal: ctrl.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json().catch(() => ({}))) as { version?: string };
          if (!cancelled) {
            setHealthState({ status: 'online', version: data.version });
          }
        })
        .catch(() => {
          if (!cancelled) setHealthState({ status: 'offline' });
        })
        .finally(() => clearTimeout(timeout));
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hostUrl]);

  const cycleAppearance = () => {
    const order: AppearanceMode[] = ['auto', 'light', 'dark'];
    const idx = order.indexOf(appearance);
    setAppearance(order[(idx + 1) % order.length]!);
  };

  const handlePasteHostOrUri = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (!text?.trim()) return;
      const trimmed = text.trim();
      const parsed = parseRokBotConnectUri(trimmed);
      if (parsed) {
        setHostUrl(parsed.url);
        if (parsed.code) {
          setAuthMode('code');
          setPairingCode(normalizePairingCode(parsed.code).slice(0, 6));
        }
        if (parsed.theme) setAppearance(parsed.theme);
        pushToast(bi('已识别连接链接', 'Connection link applied', lang), 'success');
      } else {
        setHostUrl(trimmed);
      }
    } catch {
      pushToast(bi('无法读取剪贴板', 'Clipboard unavailable', lang), 'warning');
    }
  };

  const handleOtpChange = (raw: string) => {
    const normalized = normalizePairingCode(raw).replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setPairingCode(normalized);
  };

  const handleOtpKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && pairingCode.length > 0) {
      // Native input handles deletion cleanly; ensure caret stays at end
      return;
    }
    if (e.key === 'Enter' && pairingCode.length === 6) {
      e.preventDefault();
      void runPairWithCode(hostUrl.trim(), pairingCode);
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
      await runPairWithCode(trimmedHost, pairingCode);
      return;
    }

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
      setSucceeded(true);
      await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : bi('登录失败', 'Sign in failed', lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchSaved = async (accountId: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await switchAccount(accountId);
      setSucceeded(true);
      await Promise.all([refreshHostContext(), useRosterStore.getState().loadAgents()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : bi('切换失败', 'Switch failed', lang));
    } finally {
      setSubmitting(false);
    }
  };

  const logoState: LogoAnimationState = submitting
    ? 'connecting'
    : error
      ? 'error'
      : succeeded
        ? 'success'
        : 'idle';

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
      className="min-h-full rok-login-backdrop text-[var(--rok-text-primary)] flex flex-col items-center justify-center px-4 py-8 relative"
    >
      {/* Top utility bar */}
      <div className="w-full max-w-[460px] flex items-center justify-between gap-2 mb-5">
        <span className="text-[15px] font-bold tracking-tight">RokBot</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="login-lang-btn"
            onClick={() => setLocaleMode(lang === 'zh' ? 'en' : 'zh')}
            className="h-9 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--rok-bg-surface-2)] transition cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{lang === 'zh' ? 'EN / 中' : '中 / EN'}</span>
          </button>
          <button
            type="button"
            data-testid="login-theme-btn"
            onClick={cycleAppearance}
            aria-label={bi('切换主题', 'Switch theme', lang)}
            className="h-9 px-3 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-xs font-semibold flex items-center gap-1.5 hover:bg-[var(--rok-bg-surface-2)] transition cursor-pointer"
          >
            {themeIcon}
            <span>{themeLabel}</span>
          </button>
        </div>
      </div>

      {/* Main elevated glass card */}
      <div
        className="w-full max-w-[460px] rok-glass border border-[var(--rok-border-subtle)] rounded-[24px] p-6 sm:p-7 space-y-5"
        style={{ boxShadow: '0 16px 48px var(--rok-shadow-ambient)' }}
      >
        {/* Hero */}
        <div className="flex flex-col items-center text-center">
          <RokBotLivingLogo state={logoState} size={64} className="mb-3" />
          <p className="text-[12.5px] font-medium text-[var(--rok-text-muted)]">
            RokBot · {bi('多端工作区', 'Connected Workspace', lang)}
          </p>
          <h1 className="text-[26px] font-bold tracking-tight mt-1">
            {bi('连接你的 RokBot', 'Connect your RokBot', lang)}
          </h1>
          <p className="text-[13.5px] text-[var(--rok-text-secondary)] mt-1 leading-relaxed max-w-[340px]">
            {bi(
              '输入 6 位配对码，或使用管理员密码登录工作区。',
              'Enter a 6-character pairing code or sign in with your password.',
              lang,
            )}
          </p>
        </div>

        {/* Collapsible Saved Accounts Dock */}
        {accounts.length > 0 && (
          <div
            data-testid="login-account-list"
            className="bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] rounded-[16px] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setSavedOpen((o) => !o)}
              className="w-full px-3.5 py-2.5 bg-[var(--rok-bg-surface-2)]/70 flex items-center justify-between text-xs font-bold text-[var(--rok-text-secondary)] uppercase tracking-wide cursor-pointer"
            >
              <span>
                {bi('已保存的 Host 账号', 'Saved Host Accounts', lang)} ({accounts.length})
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${savedOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {savedOpen && (
              <div className="divide-y divide-[var(--rok-border-subtle)]">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between px-3.5 py-2.5 hover:bg-[var(--rok-bg-surface-2)]/40 transition"
                  >
                    <button
                      type="button"
                      data-testid={`login-saved-account-${acc.id}`}
                      onClick={() => void handleSwitchSaved(acc.id)}
                      className="flex-1 text-left min-w-0 pr-2 cursor-pointer"
                    >
                      <div className="text-[14px] font-semibold truncate">{acc.label}</div>
                      <div className="text-[11.5px] text-[var(--rok-text-muted)] truncate">
                        {acc.gatewayUrl} {acc.user?.username ? `· @${acc.user.username}` : ''}
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSwitchSaved(acc.id)}
                        className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{bi('进入', 'Open', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeAccount(acc.id)}
                        aria-label={bi('移除账号', 'Remove account', lang)}
                        className="h-7 w-7 rounded-full flex items-center justify-center text-[var(--rok-text-muted)] hover:text-[var(--rok-danger)] hover:bg-[var(--rok-bg-surface-2)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Host URL + Live /health probe pill */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="rok-host-input"
                className="text-[12.5px] font-semibold text-[var(--rok-text-secondary)]"
              >
                {bi('Host 地址', 'Host address', lang)}
              </label>
              <span
                data-testid="login-health-pill"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  healthState.status === 'online'
                    ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                    : healthState.status === 'probing'
                      ? 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                      : 'bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
                }`}
              >
                {healthState.status === 'online' ? (
                  <Wifi className="w-3 h-3" />
                ) : (
                  <WifiOff className="w-3 h-3" />
                )}
                <span>
                  {healthState.status === 'online'
                    ? bi(
                        `在线${healthState.version ? ` · v${healthState.version}` : ''}`,
                        `Online${healthState.version ? ` · v${healthState.version}` : ''}`,
                        lang,
                      )
                    : healthState.status === 'probing'
                      ? bi('探测中…', 'Checking…', lang)
                      : bi('未连通', 'Offline', lang)}
                </span>
              </span>
            </div>

            <div className="flex gap-2">
              <input
                id="rok-host-input"
                data-testid="login-host-input"
                type="url"
                value={hostUrl}
                onChange={(e) => setHostUrl(e.target.value)}
                placeholder="http://127.0.0.1:18081"
                className="flex-1 h-10 px-3.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
              />
              <button
                type="button"
                onClick={() => void handlePasteHostOrUri()}
                title={bi('粘贴地址或 rokbot-local:// 链接', 'Paste URL or connect link', lang)}
                className="h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[12.5px] font-medium flex items-center gap-1.5 hover:opacity-80 cursor-pointer"
              >
                <ClipboardPaste className="w-4 h-4" />
                <span className="hidden sm:inline">{bi('粘贴', 'Paste', lang)}</span>
              </button>
            </div>
          </div>

          {/* Auth mode segmented toggle */}
          <div className="grid grid-cols-2 p-1 rounded-full bg-[var(--rok-bg-surface-2)]">
            <button
              type="button"
              data-testid="login-mode-code"
              onClick={() => {
                setAuthMode('code');
                setError(null);
              }}
              className={`h-9 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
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
              className={`h-9 rounded-full text-[13px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                authMode === 'password'
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] shadow-sm'
                  : 'text-[var(--rok-text-secondary)]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{bi('管理员密码', 'Password', lang)}</span>
            </button>
          </div>

          {authMode === 'code' ? (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="rok-code-input"
                  className="text-[12.5px] font-semibold text-[var(--rok-text-secondary)]"
                >
                  {bi('6 位配对码', '6-character pairing code', lang)}
                </label>
                <span className="text-[11px] text-[var(--rok-text-muted)] font-mono">
                  {pairingCode.length}/6
                </span>
              </div>

              {/* 6-cell interactive OTP pairing input backed by unified accessible input */}
              <div
                className="relative"
                onClick={() => otpInputRef.current?.focus()}
              >
                <div className="grid grid-cols-6 gap-2">
                  {Array.from({ length: 6 }, (_, idx) => {
                    const ch = pairingCode[idx] ?? '';
                    const isActive =
                      otpFocused &&
                      (idx === pairingCode.length || (pairingCode.length === 6 && idx === 5));
                    return (
                      <div
                        key={idx}
                        data-testid={`login-otp-cell-${idx}`}
                        className={`h-12 rounded-[14px] flex items-center justify-center text-[20px] font-mono font-bold tracking-wider transition border ${
                          isActive
                            ? 'border-[var(--rok-blue-accent)] ring-2 ring-[var(--rok-blue-accent)]/25 bg-[var(--rok-bg-card)]'
                            : ch
                              ? 'border-[var(--rok-border)] bg-[var(--rok-bg-card)]'
                              : 'border-[var(--rok-border-subtle)] bg-[var(--rok-bg-surface-2)]'
                        }`}
                      >
                        {ch || (
                          <span className="text-[var(--rok-text-muted)]/35 text-sm">·</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                <input
                  ref={otpInputRef}
                  id="rok-code-input"
                  data-testid="login-code-input"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="one-time-code"
                  value={pairingCode}
                  onFocus={() => setOtpFocused(true)}
                  onBlur={() => setOtpFocused(false)}
                  onChange={(e) => handleOtpChange(e.target.value)}
                  onKeyDown={handleOtpKeyDown}
                  aria-label={bi('6 位配对码', '6-character pairing code', lang)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-text"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="rok-username-input"
                  className="block text-[12.5px] font-semibold text-[var(--rok-text-secondary)] mb-1"
                >
                  {bi('用户名（管理员留空即可）', 'Username (optional for admin)', lang)}
                </label>
                <input
                  id="rok-username-input"
                  data-testid="login-username-input"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full h-11 px-3.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
                />
              </div>
              <div>
                <label
                  htmlFor="rok-password-input"
                  className="block text-[12.5px] font-semibold text-[var(--rok-text-secondary)] mb-1"
                >
                  {bi('密码 / Token', 'Password / Token', lang)}
                </label>
                <input
                  id="rok-password-input"
                  data-testid="login-password-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 px-3.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
                />
              </div>
            </div>
          )}

          {error && (
            <div
              data-testid="login-error"
              role="alert"
              className="px-3.5 py-2.5 rounded-[12px] bg-[var(--rok-danger)]/10 border border-[var(--rok-danger)]/30 text-[13px] text-[var(--rok-danger)] font-medium"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            data-testid="login-submit-btn"
            disabled={submitting}
            className="w-full h-11 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[15px] font-semibold hover:opacity-90 active:scale-[0.99] transition disabled:opacity-50 cursor-pointer"
          >
            {submitting ? bi('正在连接…', 'Connecting…', lang) : bi('连接', 'Connect', lang)}
          </button>
        </form>
      </div>
    </div>
  );
};
