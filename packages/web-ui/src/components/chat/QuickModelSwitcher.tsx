import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, Clock, Cpu, ExternalLink, Loader2, RefreshCw, Search, Settings2 } from 'lucide-react';
import type { AgentSummary, EffortLevel, ModelSummaryProfile } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';

interface QuickModelSwitcherProps {
  agent: AgentSummary;
  className?: string;
  popoverDirection?: 'up' | 'down';
  compact?: boolean;
}

const EFFORT_LABELS: Record<string, { zh: string; en: string }> = {
  default: { zh: '默认', en: 'Default' },
  auto: { zh: '自动', en: 'Auto' },
  minimal: { zh: '极低', en: 'Min' },
  low: { zh: '低', en: 'Low' },
  medium: { zh: '中', en: 'Med' },
  high: { zh: '高', en: 'High' },
  xhigh: { zh: '极高', en: 'XHigh' },
  max: { zh: '最大', en: 'Max' },
};

function formatEffortLabel(effort: string, lang: import('@/lib/i18n').Lang): string {
  const entry = EFFORT_LABELS[effort];
  if (entry) return bi(entry.zh, entry.en, lang);
  return effort;
}

function formatContextBadge(tokens?: number): string | null {
  if (!tokens || tokens <= 0) return null;
  const k = Math.round(tokens / 1000);
  if (k >= 1000) return `${(k / 1000).toFixed(k % 1000 === 0 ? 0 : 1)}M`;
  return `${k}K`;
}

export const QuickModelSwitcher: React.FC<QuickModelSwitcherProps> = ({
  agent,
  className = '',
  popoverDirection = 'up',
  compact = false,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const authenticated = useSessionStore((s) => s.authenticated);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const modelSummary = useSessionStore((s) => s.modelSummary);
  const loadModelSummary = useSessionStore((s) => s.loadModelSummary);
  const switchBotModelRoute = useSessionStore((s) => s.switchBotModelRoute);
  const openSettings = useUiStore((s) => s.openSettings);
  const pushToast = useUiStore((s) => s.pushToast);

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [switching, setSwitching] = useState(false);
  const [refreshingOAuth, setRefreshingOAuth] = useState(false);
  const [applyNotice, setApplyNotice] = useState<{
    applied: 'immediate' | 'next_turn';
    label: string;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!modelSummary && authenticated) {
      void loadModelSummary();
    }
  }, [modelSummary, authenticated, loadModelSummary]);

  useEffect(() => {
    setOpen(false);
    setSearch('');
    setApplyNotice(null);
  }, [agent.id]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const profiles = modelSummary?.profiles ?? [];
  const defaultRoute = modelSummary?.defaultRoute ?? null;
  const botRoute = modelSummary?.botRoutes?.[agent.id] ?? null;
  const effectiveRoute = botRoute ?? defaultRoute;
  const isCustomRoute = Boolean(botRoute?.profileId);

  const defaultProfile = useMemo(
    () =>
      defaultRoute?.profileId
        ? profiles.find((p) => p.id === defaultRoute.profileId) ?? null
        : null,
    [profiles, defaultRoute?.profileId],
  );

  const effectiveProfile = useMemo(
    () =>
      effectiveRoute?.profileId
        ? profiles.find((p) => p.id === effectiveRoute.profileId) ?? null
        : null,
    [profiles, effectiveRoute?.profileId],
  );

  const effectiveEffort: EffortLevel = (effectiveRoute?.effort ?? 'default') as EffortLevel;
  const supportedEfforts = useMemo<EffortLevel[]>(() => {
    if (effectiveProfile?.efforts && effectiveProfile.efforts.length > 0) {
      return effectiveProfile.efforts.includes('default')
        ? effectiveProfile.efforts
        : (['default', ...effectiveProfile.efforts] as EffortLevel[]);
    }
    return ['default', 'low', 'medium', 'high'];
  }, [effectiveProfile]);

  const groupedProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? profiles.filter((p) =>
          `${p.name} ${p.model} ${p.providerName} ${p.providerId}`.toLowerCase().includes(q),
        )
      : profiles;
    const groups = new Map<
      string,
      { providerId: string; providerName: string; authType: string; items: ModelSummaryProfile[] }
    >();
    for (const p of filtered) {
      const key = p.providerId || 'default';
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(p);
      } else {
        groups.set(key, {
          providerId: key,
          providerName: p.providerName || p.providerId || 'Provider',
          authType: p.authType ?? 'api-key',
          items: [p],
        });
      }
    }
    return Array.from(groups.values());
  }, [profiles, search]);

  const showApplyNotice = (applied: 'immediate' | 'next_turn', label: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setApplyNotice({ applied, label });
    noticeTimerRef.current = setTimeout(
      () => setApplyNotice(null),
      applied === 'next_turn' ? 5000 : 3500,
    );
  };

  const handleSelectProfile = async (profile: ModelSummaryProfile | null) => {
    if (switching || agent.isGroup) return;
    setSwitching(true);
    try {
      let targetEffort: EffortLevel | undefined;
      let label: string;
      if (profile === null) {
        label = defaultProfile?.model || defaultProfile?.name || bi('Host 默认', 'Host Default', lang);
      } else {
        const nextSupported = profile.efforts;
        targetEffort =
          nextSupported && nextSupported.length > 0 && !nextSupported.includes(effectiveEffort)
            ? 'default'
            : effectiveEffort;
        label = profile.model || profile.name;
      }

      const res = await switchBotModelRoute(agent.id, {
        profileId: profile ? profile.id : null,
        ...(targetEffort ? { effort: targetEffort } : {}),
      });
      setOpen(false);
      showApplyNotice(res.applied, label);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('模型切换失败', 'Failed to switch model', lang),
        'danger',
      );
    } finally {
      setSwitching(false);
    }
  };

  const handleSelectEffort = async (effort: EffortLevel) => {
    if (switching || agent.isGroup) return;
    const targetProfileId = botRoute?.profileId ?? defaultRoute?.profileId ?? null;
    if (!targetProfileId) return;
    setSwitching(true);
    try {
      const res = await switchBotModelRoute(agent.id, {
        profileId: targetProfileId,
        effort,
      });
      const label = `${effectiveProfile?.model || effectiveProfile?.name || targetProfileId} (${formatEffortLabel(effort, lang)})`;
      showApplyNotice(res.applied, label);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('推理强度更新失败', 'Failed to update effort', lang),
        'danger',
      );
    } finally {
      setSwitching(false);
    }
  };

  if (agent.isGroup) {
    return (
      <div className={`inline-flex items-center gap-1.5 ${className}`}>
        <button
          type="button"
          data-testid="quick-model-switcher"
          disabled
          aria-disabled="true"
          title={bi(
            '群聊中每位成员 Bot 使用各自配置的模型路由',
            "Group chats inherit each speaking bot's configured model route",
            lang,
          )}
          className="h-7 px-2.5 rounded-full border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-surface-2)]/55 text-[11.5px] font-medium text-[var(--rok-text-muted)] inline-flex items-center gap-1.5 opacity-75 cursor-not-allowed max-w-[220px]"
        >
          <Cpu className="w-3 h-3 shrink-0" />
          <span className="truncate">{bi('按发言 Bot 模型', 'Per-speaker model', lang)}</span>
        </button>
      </div>
    );
  }

  const displayLabel = effectiveProfile
    ? effectiveProfile.name || effectiveProfile.model
    : effectiveRoute?.profileId
      ? effectiveRoute.profileId
      : bi('默认模型', 'Host Default', lang);

  const authType = effectiveProfile?.authType;
  const accountLabel = effectiveProfile?.accountLabel;
  const oauthStatus = effectiveProfile?.oauthStatus;
  const isOAuthIssue = authType === 'oauth' && (oauthStatus === 'expired' || oauthStatus === 'error');
  const isAdmin = activeAccount?.user?.role === 'admin';
  const canEditDefault = Boolean(modelSummary?.canEditDefaultRoute || isAdmin);
  const hostUrl = activeAccount?.gatewayUrl ? activeAccount.gatewayUrl.replace(/\/+$/, '') : '';
  const adminModelsUrl = hostUrl ? `${hostUrl}/admin/#models` : '';
  const firstExpiredOAuthProfile = profiles.find(
    (p) => p.authType === 'oauth' && (p.oauthStatus === 'expired' || p.oauthStatus === 'error'),
  ) ?? null;
  const hasAnyOAuthIssue = Boolean(firstExpiredOAuthProfile);

  const handleRefreshOAuth = async (prof: ModelSummaryProfile) => {
    if (refreshingOAuth) return;
    setRefreshingOAuth(true);
    try {
      await api.refreshModelOAuth({ profileId: prof.id, providerId: prof.providerId });
      await loadModelSummary();
      pushToast(bi('OAuth 授权已刷新', 'OAuth credentials refreshed', lang), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('OAuth 刷新失败', 'OAuth refresh failed', lang),
        'danger',
      );
    } finally {
      setRefreshingOAuth(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-flex items-center gap-1.5 min-w-0 ${className}`}>
      <button
        type="button"
        data-testid="quick-model-switcher"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={switching}
        onClick={() => {
          if (!modelSummary) void loadModelSummary();
          setOpen((v) => !v);
        }}
        title={
          effectiveProfile
            ? `${effectiveProfile.providerName} · ${effectiveProfile.model}`
            : bi('切换当前 Bot 模型', 'Switch model for this Bot', lang)
        }
        className={`h-7 pl-2 pr-2 rounded-full border text-[11.5px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer max-w-[280px] min-w-0 disabled:opacity-60 ${
          open
            ? 'border-[var(--rok-accent)] bg-[var(--rok-bg-card)] text-[var(--rok-text-primary)] shadow-xs'
            : 'border-[var(--rok-border-subtle)] bg-[var(--rok-bg-surface-2)]/70 hover:bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
        }`}
      >
        {switching ? (
          <Loader2 className="w-3 h-3 animate-spin text-[var(--rok-text-primary)] shrink-0" />
        ) : (
          <Cpu className="w-3 h-3 text-[var(--rok-text-primary)] shrink-0" />
        )}
        <span className="truncate font-semibold text-[var(--rok-text-primary)]">
          {displayLabel}
        </span>

        {authType && authType !== 'none' && (
          <span
            data-testid="quick-model-auth-badge"
            className={`px-1.5 py-0 rounded-full text-[9.5px] font-semibold leading-[1.45] shrink-0 max-w-[130px] truncate ${
              isOAuthIssue
                ? 'bg-[var(--rok-danger)]/14 text-[var(--rok-danger)]'
                : authType === 'oauth'
                  ? 'bg-[var(--rok-success)]/14 text-[var(--rok-success)]'
                  : 'bg-[var(--rok-bg-card)] text-[var(--rok-text-muted)] border border-[var(--rok-border-subtle)]'
            }`}
          >
            {authType === 'oauth'
              ? accountLabel
                ? `OAuth · ${accountLabel}`
                : 'OAuth'
              : 'API'}
          </span>
        )}

        {isOAuthIssue && (
          <span
            data-testid="quick-model-oauth-expired-badge"
            className="px-1.5 py-0 rounded-full text-[9.5px] font-semibold leading-[1.45] shrink-0 bg-[var(--rok-warning)]/18 text-[var(--rok-warning)] inline-flex items-center gap-0.5"
          >
            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
            <span>{oauthStatus === 'error' ? bi('异常', 'Error', lang) : bi('已过期', 'Expired', lang)}</span>
          </span>
        )}

        {!compact && (
          <span
            data-testid="quick-model-origin-badge"
            className={`hidden sm:inline-block px-1.5 py-0 rounded-full text-[9.5px] font-medium leading-[1.45] shrink-0 ${
              isCustomRoute
                ? 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
                : 'bg-[var(--rok-bg-card)]/80 text-[var(--rok-text-muted)]'
            }`}
          >
            {isCustomRoute ? bi('专属', 'Custom', lang) : bi('默认', 'Inherited default', lang)}
          </span>
        )}

        {supportedEfforts.length > 1 && effectiveEffort !== 'default' && (
          <span
            data-testid="quick-model-effort-badge"
            className="px-1.5 py-0 rounded-full bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-[9.5px] font-semibold text-[var(--rok-text-secondary)] leading-[1.45] shrink-0"
          >
            {formatEffortLabel(effectiveEffort, lang)}
          </span>
        )}

        <ChevronDown
          className={`w-3 h-3 text-[var(--rok-text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {applyNotice && (
        <span
          data-testid="quick-model-apply-notice"
          data-applied={applyNotice.applied}
          className={`h-6 px-2 rounded-full text-[11px] font-medium inline-flex items-center gap-1 shrink-0 truncate max-w-[200px] ${
            applyNotice.applied === 'immediate'
              ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
              : 'bg-[var(--rok-warning)]/15 text-[var(--rok-warning)]'
          }`}
        >
          {applyNotice.applied === 'immediate' ? (
            <>
              <Check className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {bi(`已切换至 ${applyNotice.label}`, `Switched to ${applyNotice.label}`, lang)}
              </span>
            </>
          ) : (
            <>
              <Clock className="w-3 h-3 shrink-0" />
              <span className="truncate">
                {bi('已应用，下一轮生效', 'Applied for next turn', lang)}
              </span>
            </>
          )}
        </span>
      )}

      {open && (
        <div
          data-testid="quick-model-popover"
          role="listbox"
          aria-label={bi('选择 Bot 模型', 'Select Bot model', lang)}
          className={`rok-pop-glass rok-pop-spring rok-popover-spring absolute ${
            popoverDirection === 'down' ? 'top-full mt-2' : 'bottom-full mb-2'
          } left-0 w-[310px] max-w-[calc(100vw-32px)] rounded-[16px] p-1.5 z-40 shadow-[var(--rok-shadow-popover)] border border-[var(--rok-border-subtle)] space-y-1.5`}
        >
          {/* Compact Search filter */}
          {profiles.length > 0 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--rok-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                data-testid="quick-model-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={bi('搜索模型或服务商…', 'Search models or providers…', lang)}
                className="w-full h-7 pl-8 pr-2.5 rounded-[9px] bg-[var(--rok-bg-surface-2)] text-[12px] outline-none placeholder:text-[var(--rok-text-muted)]"
              />
            </div>
          )}

          {/* Use Host Default option */}
          <button
            type="button"
            role="option"
            aria-selected={!isCustomRoute}
            data-testid="quick-model-option-default"
            disabled={switching}
            onClick={() => void handleSelectProfile(null)}
            className={`w-full px-2.5 py-2 rounded-[10px] text-left flex items-center justify-between gap-2 cursor-pointer transition ${
              !isCustomRoute
                ? 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
                : 'hover:bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                <span>{bi('使用 Host 默认模型', 'Use Host Default', lang)}</span>
              </div>
              <div className="text-[11px] text-[var(--rok-text-muted)] truncate">
                {defaultProfile
                  ? `${defaultProfile.name} · ${defaultProfile.model}`
                  : bi('跟随系统默认路由', 'Follow global default route', lang)}
              </div>
            </div>
            {!isCustomRoute && <Check className="w-3.5 h-3.5 text-[var(--rok-accent)] shrink-0" />}
          </button>

          {/* Profiles grouped by provider */}
          {groupedProfiles.length > 0 ? (
            <div className="max-h-[280px] overflow-y-auto space-y-1.5 pr-0.5">
              {groupedProfiles.map((group) => (
                <div key={group.providerId} className="space-y-0.5">
                  <div className="px-2 py-0.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[var(--rok-text-muted)]">
                    <span className="truncate">{group.providerName}</span>
                    {group.authType !== 'none' && (
                      <span
                        className={`px-1.5 py-0 rounded-full text-[9.5px] font-semibold ${
                          group.authType === 'oauth'
                            ? 'bg-[var(--rok-success)]/14 text-[var(--rok-success)]'
                            : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                        }`}
                      >
                        {group.authType === 'oauth' ? 'OAuth' : 'API'}
                      </span>
                    )}
                  </div>
                  {group.items.map((prof) => {
                    const isSelected = botRoute?.profileId === prof.id;
                    const isInherited = !botRoute && defaultRoute?.profileId === prof.id;
                    const ctxLabel = formatContextBadge(prof.contextWindowTokens);
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-testid={`quick-model-profile-${prof.id}`}
                        disabled={switching}
                        onClick={() => void handleSelectProfile(prof)}
                        className={`w-full px-2.5 py-1.5 rounded-[10px] text-left flex items-center justify-between gap-2 cursor-pointer transition ${
                          isSelected
                            ? 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
                            : 'hover:bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[12.5px] font-semibold truncate">{prof.name}</span>
                            {prof.authType && prof.authType !== 'none' && (
                              <span
                                className={`px-1 py-0 rounded text-[9.5px] font-semibold shrink-0 max-w-[130px] truncate ${
                                  prof.authType === 'oauth' &&
                                  (prof.oauthStatus === 'expired' || prof.oauthStatus === 'error')
                                    ? 'bg-[var(--rok-danger)]/14 text-[var(--rok-danger)]'
                                    : prof.authType === 'oauth'
                                      ? 'bg-[var(--rok-success)]/14 text-[var(--rok-success)]'
                                      : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                                }`}
                              >
                                {prof.authType === 'oauth'
                                  ? prof.accountLabel
                                    ? `OAuth · ${prof.accountLabel}`
                                    : 'OAuth'
                                  : 'API'}
                              </span>
                            )}
                            {prof.authType === 'oauth' &&
                              (prof.oauthStatus === 'expired' || prof.oauthStatus === 'error') && (
                                <span
                                  data-testid={`quick-model-profile-expired-${prof.id}`}
                                  className="px-1.5 py-0 rounded-full text-[9.5px] font-semibold shrink-0 bg-[var(--rok-warning)]/18 text-[var(--rok-warning)]"
                                >
                                  {prof.oauthStatus === 'error'
                                    ? bi('异常', 'Error', lang)
                                    : bi('已过期', 'Expired', lang)}
                                </span>
                              )}
                            {isInherited && (
                              <span className="text-[9.5px] px-1.5 py-0 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)] shrink-0">
                                {bi('默认', 'Default', lang)}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--rok-text-muted)] truncate flex items-center gap-1.5">
                            <span className="truncate">{prof.model}</span>
                            {ctxLabel && <span className="shrink-0 opacity-75">· {ctxLabel}</span>}
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[var(--rok-accent)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : (
            <div className="px-2.5 py-3 text-center space-y-2">
              <div className="text-[12px] text-[var(--rok-text-muted)]">
                {profiles.length === 0
                  ? bi('暂未配置可用模型档案', 'No model profiles configured yet', lang)
                  : bi('未找到匹配的模型', 'No matching models', lang)}
              </div>
              {profiles.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    openSettings('models');
                  }}
                  className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>{bi('查看模型设置', 'Model Settings', lang)}</span>
                </button>
              )}
            </div>
          )}

          {/* Admin re-auth & inline OAuth refresh notice for expired/error OAuth profiles */}
          {hasAnyOAuthIssue && (canEditDefault || (isAdmin && adminModelsUrl)) && (
            <div className="pt-1.5 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] text-[var(--rok-warning)] truncate">
                {bi('部分 OAuth 授权已过期', 'OAuth credentials expired', lang)}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {canEditDefault && firstExpiredOAuthProfile && (
                  <button
                    type="button"
                    data-testid="quick-model-oauth-refresh"
                    disabled={refreshingOAuth}
                    onClick={() => void handleRefreshOAuth(firstExpiredOAuthProfile)}
                    className="h-6 px-2 rounded-full bg-[var(--rok-warning)]/18 hover:bg-[var(--rok-warning)]/28 text-[var(--rok-warning)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-2.5 h-2.5 ${refreshingOAuth ? 'animate-spin' : ''}`} />
                    <span>{bi('刷新', 'Refresh', lang)}</span>
                  </button>
                )}
                {isAdmin && adminModelsUrl && (
                  <a
                    data-testid="quick-model-admin-oauth-link"
                    href={adminModelsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-semibold text-[var(--rok-text-primary)] hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    <span>{bi('后台续期', 'Admin Models', lang)}</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Effort selector pills */}
          {(effectiveProfile || effectiveRoute?.profileId) && supportedEfforts.length > 0 && (
            <div
              data-testid="quick-model-effort-row"
              className="pt-2 border-t border-[var(--rok-border-subtle)] flex items-center justify-between gap-2"
            >
              <span className="text-[11px] font-medium text-[var(--rok-text-muted)] shrink-0">
                {bi('推理强度', 'Effort', lang)}
              </span>
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--rok-bg-surface-2)] overflow-x-auto rok-no-scrollbar">
                {supportedEfforts.map((ef) => {
                  const active = effectiveEffort === ef;
                  return (
                    <button
                      key={ef}
                      type="button"
                      data-testid={`quick-model-effort-${ef}`}
                      disabled={switching}
                      onClick={() => void handleSelectEffort(ef)}
                      className={`h-5 px-2 rounded-full text-[10.5px] font-semibold transition cursor-pointer shrink-0 ${
                        active
                          ? 'bg-[var(--rok-bg-card)] text-[var(--rok-text-primary)] shadow-xs'
                          : 'text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)]'
                      }`}
                    >
                      {formatEffortLabel(ef, lang)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
