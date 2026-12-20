import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Download,
  ExternalLink,
  Languages,
  Monitor,
  Palette,
  Sparkles,
  Wand2,
  Webhook,
  X,
} from 'lucide-react';
import { bi, type Lang } from '@/lib/i18n';
import { useChatStore } from '@/stores/chat-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  type I18nText,
  type PluginActionResult,
  type PluginRuntimePayload,
  type PluginRuntimeSlotItem,
  type PluginSlotName,
  type PluginWidgetPayload,
} from '@/transport';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

function tI18n(text: I18nText | string | undefined, lang: Lang): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  return lang === 'zh' ? text.zh || text.en : text.en || text.zh;
}

// Track CSS custom properties modified by plugin themeTokens so disabling/uninstalling restores cleanly
const appliedThemeTokenKeys = new Set<string>();
const originalRootStyleValues = new Map<string, string>();

export function applyPluginThemeTokens(themeTokens: Record<string, string> | undefined | null): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;
  const nextTokens: Record<string, string> = {};

  if (themeTokens && typeof themeTokens === 'object') {
    for (const [rawKey, rawVal] of Object.entries(themeTokens)) {
      if (typeof rawVal !== 'string' || !rawVal.trim()) continue;
      if (rawKey.startsWith('--')) {
        nextTokens[rawKey] = rawVal.trim();
      } else if (rawKey === 'accentHex' && !themeTokens['--rok-blue-accent']) {
        nextTokens['--rok-blue-accent'] = rawVal.trim();
      }
    }
  }

  // Restore any previously applied token no longer present
  for (const prevKey of Array.from(appliedThemeTokenKeys)) {
    if (!(prevKey in nextTokens)) {
      const orig = originalRootStyleValues.get(prevKey);
      if (orig) {
        rootStyle.setProperty(prevKey, orig);
      } else {
        rootStyle.removeProperty(prevKey);
      }
      appliedThemeTokenKeys.delete(prevKey);
      originalRootStyleValues.delete(prevKey);
    }
  }

  // Apply active theme tokens
  for (const [key, val] of Object.entries(nextTokens)) {
    if (!appliedThemeTokenKeys.has(key)) {
      originalRootStyleValues.set(key, rootStyle.getPropertyValue(key));
      appliedThemeTokenKeys.add(key);
    }
    rootStyle.setProperty(key, val);
  }
}

export function resetAppliedPluginThemeTokensForTesting(): void {
  applyPluginThemeTokens({});
}

function renderSlotIcon(icon?: string): React.ReactNode {
  switch (icon) {
    case 'sparkles':
      return <Sparkles className="w-3.5 h-3.5" />;
    case 'palette':
      return <Palette className="w-3.5 h-3.5" />;
    case 'wand':
      return <Wand2 className="w-3.5 h-3.5" />;
    case 'chart':
      return <BarChart3 className="w-3.5 h-3.5" />;
    case 'languages':
      return <Languages className="w-3.5 h-3.5" />;
    case 'download':
      return <Download className="w-3.5 h-3.5" />;
    case 'webhook':
      return <Webhook className="w-3.5 h-3.5" />;
    case 'monitor':
    case 'desktop':
      return <Monitor className="w-3.5 h-3.5" />;
    default:
      return <Activity className="w-3.5 h-3.5" />;
  }
}

function dispatchInsertText(text: string, agentId?: string, onInsertText?: (t: string) => void): void {
  if (onInsertText) {
    onInsertText(text);
    return;
  }
  if (agentId) {
    const chat = useChatStore.getState();
    const prev = chat.draftByAgent[agentId]?.text ?? '';
    const next = prev ? `${prev}\n${text}` : text;
    chat.setDraftText(agentId, next);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('rokbot:plugin-insert-text', { detail: { agentId, text } }),
    );
  }
}

export function usePluginRuntime(agentId?: string): {
  runtime: PluginRuntimePayload | null;
  loading: boolean;
  refresh: () => void;
} {
  const authenticated = useSessionStore((s) => s.authenticated);
  const pluginRuntimeRevision = useUiStore((s) => s.pluginRuntimeRevision);
  const [runtime, setRuntime] = useState<PluginRuntimePayload | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!authenticated && typeof api.getPluginRuntime !== 'function') return;
    let cancelled = false;
    setLoading(true);
    void api
      .getPluginRuntime(agentId)
      .then((res) => {
        if (cancelled) return;
        setRuntime(res);
        applyPluginThemeTokens(res?.themeTokens ?? {});
      })
      .catch(() => {
        if (!cancelled) {
          setRuntime(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, authenticated]);

  useEffect(() => {
    const cleanup = load();
    return cleanup;
  }, [load, pluginRuntimeRevision]);

  return { runtime, loading, refresh: load };
}

interface WidgetRendererProps {
  widget: PluginWidgetPayload;
  pluginId: string;
  slotDefId: string;
  agentId?: string;
  lang: Lang;
  onAction: (
    pluginId: string,
    slotDefId: string,
    actionId?: string,
    payload?: Record<string, unknown>,
    insertText?: string,
  ) => void;
}

const PluginWidgetRenderer: React.FC<WidgetRendererProps> = ({
  widget,
  pluginId,
  slotDefId,
  lang,
  onAction,
}) => {
  const [activeTab, setActiveTab] = useState(() =>
    widget.type === 'tabs' ? widget.activeTabId || widget.tabs[0]?.id || '' : '',
  );
  const [formState, setFormState] = useState<Record<string, unknown>>(() => {
    if (widget.type !== 'form') return {};
    const init: Record<string, unknown> = {};
    for (const f of widget.fields ?? []) {
      init[f.key] = f.defaultValue ?? (f.type === 'boolean' ? false : f.type === 'select' ? f.options?.[0] ?? '' : '');
    }
    return init;
  });

  if (widget.type === 'stat_grid') {
    const items = widget.items ?? [];
    return (
      <div className="space-y-2" data-testid={`plugin-widget-stat_grid-${slotDefId}`}>
        {widget.title && (
          <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
            {tI18n(widget.title, lang)}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70 border border-[var(--rok-border-subtle)]"
            >
              <div className="text-[11px] text-[var(--rok-text-muted)] truncate">
                {tI18n(item.label, lang)}
              </div>
              <div
                className={`text-[15px] font-bold font-mono mt-0.5 ${
                  item.tone === 'accent'
                    ? 'text-[var(--rok-blue-accent)]'
                    : item.tone === 'success'
                      ? 'text-[var(--rok-success)]'
                      : item.tone === 'warn'
                        ? 'text-[var(--rok-warning)]'
                        : 'text-[var(--rok-text-primary)]'
                }`}
              >
                {String(item.value)}
              </div>
              {item.delta && (
                <div className="text-[10.5px] text-[var(--rok-text-muted)] mt-0.5 truncate">
                  {item.delta}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (widget.type === 'kv_list') {
    return (
      <div className="space-y-1.5" data-testid={`plugin-widget-kv_list-${slotDefId}`}>
        {widget.title && (
          <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
            {tI18n(widget.title, lang)}
          </div>
        )}
        <div className="divide-y divide-[var(--rok-border-subtle)]">
          {(widget.items ?? []).map((item, idx) => (
            <div key={idx} className="py-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-[var(--rok-text-secondary)]">{tI18n(item.key, lang)}</span>
              <span className="font-mono font-medium text-[var(--rok-text-primary)] truncate max-w-[60%]">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (widget.type === 'progress') {
    const max = Math.max(1, widget.max ?? 100);
    const pct = Math.min(100, Math.max(0, Math.round((widget.value / max) * 100)));
    const unitSuffix = widget.unit ? ` ${widget.unit}` : '';
    return (
      <div className="space-y-1.5" data-testid={`plugin-widget-progress-${slotDefId}`}>
        <div
          data-testid={`plugin-widget-progress-header-${slotDefId}`}
          className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs"
        >
          <span className="font-medium text-[var(--rok-text-secondary)] whitespace-nowrap">
            {tI18n(widget.label, lang)}
          </span>
          <span className="font-mono text-[11px] tabular-nums text-[var(--rok-text-muted)] whitespace-nowrap">
            {widget.value} / {max}
            {unitSuffix} ({pct}%)
          </span>
        </div>
        <div className="h-2 rounded-full bg-[var(--rok-bg-surface-2)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--rok-blue-accent)] transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
        {widget.hint && (
          <div className="text-[11px] text-[var(--rok-text-muted)]">{tI18n(widget.hint, lang)}</div>
        )}
      </div>
    );
  }

  if (widget.type === 'tabs') {
    const tabs = widget.tabs ?? [];
    const current = tabs.find((t) => t.id === activeTab) ?? tabs[0];
    return (
      <div className="space-y-2.5" data-testid={`plugin-widget-tabs-${slotDefId}`}>
        <div className="flex items-center gap-1.5 overflow-x-auto rok-no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`h-7 px-3 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition ${
                current?.id === t.id
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
              }`}
            >
              {tI18n(t.label, lang)}
            </button>
          ))}
        </div>
        {current && (
          <PluginWidgetRenderer
            widget={current.body}
            pluginId={pluginId}
            slotDefId={`${slotDefId}-${current.id}`}
            lang={lang}
            onAction={onAction}
          />
        )}
      </div>
    );
  }

  if (widget.type === 'markdown') {
    return (
      <div className="space-y-1.5" data-testid={`plugin-widget-markdown-${slotDefId}`}>
        {widget.title && (
          <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
            {tI18n(widget.title, lang)}
          </div>
        )}
        <div className="text-xs leading-relaxed">
          <MarkdownContent content={widget.content} />
        </div>
      </div>
    );
  }

  if (widget.type === 'button_row') {
    return (
      <div className="space-y-2" data-testid={`plugin-widget-button_row-${slotDefId}`}>
        {widget.title && (
          <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
            {tI18n(widget.title, lang)}
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          {(widget.buttons ?? []).map((btn) => (
            <button
              key={btn.id}
              type="button"
              data-testid={`plugin-widget-btn-${pluginId}-${btn.id}`}
              onClick={() => onAction(pluginId, slotDefId, btn.actionId, btn.payload, btn.insertText)}
              className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer transition ${
                btn.style === 'primary'
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                  : btn.style === 'danger'
                    ? 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
                    : 'bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[var(--rok-text-primary)]'
              }`}
            >
              {tI18n(btn.label, lang)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (widget.type === 'form') {
    return (
      <form
        data-testid={`plugin-widget-form-${slotDefId}`}
        onSubmit={(e) => {
          e.preventDefault();
          onAction(pluginId, slotDefId, widget.actionId, formState);
        }}
        className="space-y-2.5"
      >
        {widget.title && (
          <div className="text-[12px] font-semibold text-[var(--rok-text-secondary)]">
            {tI18n(widget.title, lang)}
          </div>
        )}
        {(widget.fields ?? []).map((field) => (
          <div key={field.key} className="space-y-1">
            {field.type === 'boolean' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">{tI18n(field.label, lang)}</span>
                <RokBotSwitch
                  size="sm"
                  checked={Boolean(formState[field.key])}
                  onChange={(checked) => setFormState((prev) => ({ ...prev, [field.key]: checked }))}
                />
              </div>
            ) : (
              <>
                <label className="block text-[11.5px] font-medium text-[var(--rok-text-secondary)]">
                  {tI18n(field.label, lang)}
                </label>
                {field.type === 'select' ? (
                  <select
                    value={String(formState[field.key] ?? '')}
                    onChange={(e) => setFormState((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className="w-full h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-xs outline-none"
                  >
                    {(field.options ?? []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.type === 'number' ? 'number' : 'text'}
                    required={field.required}
                    value={String(formState[field.key] ?? '')}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                    className="w-full h-8 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-xs outline-none"
                  />
                )}
              </>
            )}
          </div>
        ))}
        <div className="flex justify-end">
          <button
            type="submit"
            className="h-7 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
          >
            {widget.submitLabel ? tI18n(widget.submitLabel, lang) : bi('提交', 'Submit', lang)}
          </button>
        </div>
      </form>
    );
  }

  return null;
};

interface PluginSlotRendererProps {
  slot: PluginSlotName;
  agentId?: string;
  onInsertText?: (text: string) => void;
  className?: string;
  compact?: boolean;
}

export const PluginSlotRenderer: React.FC<PluginSlotRendererProps> = ({
  slot,
  agentId,
  onInsertText,
  className = '',
  compact = false,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const bumpPluginRuntimeRevision = useUiStore((s) => s.bumpPluginRuntimeRevision);
  const setPluginDrawer = useUiStore((s) => s.setPluginDrawer);
  const { runtime } = usePluginRuntime(agentId);

  const [overrideWidgets, setOverrideWidgets] = useState<Record<string, PluginWidgetPayload>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const lastToastRef = useRef<{ message: string; at: number } | null>(null);

  const pushDedupedToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' | 'danger' = 'info') => {
      const now = Date.now();
      const existing = useUiStore.getState().toasts;
      if (
        existing.some((t) => t.message === message) ||
        (lastToastRef.current &&
          lastToastRef.current.message === message &&
          now - lastToastRef.current.at < 2000)
      ) {
        return;
      }
      lastToastRef.current = { message, at: now };
      pushToast(message, tone);
    },
    [pushToast],
  );

  const items: PluginRuntimeSlotItem[] = runtime?.slots?.[slot] ?? [];

  const handleActionResult = useCallback(
    async (
      pluginId: string,
      slotDefId: string,
      pluginTitle: string,
      result: PluginActionResult,
    ) => {
      if (result.toast) {
        pushDedupedToast(tI18n(result.toast, lang), result.ok ? 'success' : 'warning');
      }
      if (result.insertText) {
        dispatchInsertText(result.insertText, agentId, onInsertText);
      }
      if (result.widget) {
        setOverrideWidgets((prev) => ({ ...prev, [`${pluginId}:${slotDefId}`]: result.widget! }));
      }
      if (result.openPanelUrl) {
        let resolvedUrl = result.openPanelUrl;
        if (
          (resolvedUrl.startsWith('/plugin-ui/') || resolvedUrl.startsWith('/plugins/agy-remote')) &&
          !resolvedUrl.includes('ticket=')
        ) {
          try {
            const ticketRes = await api.issuePluginUiTicket(pluginId);
            if (ticketRes.uiUrl) {
              resolvedUrl = ticketRes.uiUrl;
            } else if (ticketRes.ticket) {
              const sep = resolvedUrl.includes('?') ? '&' : '?';
              resolvedUrl = `${resolvedUrl}${sep}ticket=${encodeURIComponent(ticketRes.ticket)}`;
            }
          } catch {
            // fallback to local authenticated route if ticket endpoint unavailable
          }
        }
        setPluginDrawer({
          pluginId,
          title: pluginTitle || pluginId,
          url: api.transport.assetUrl(resolvedUrl),
        });
      }
      bumpPluginRuntimeRevision();
    },
    [agentId, bumpPluginRuntimeRevision, lang, onInsertText, pushDedupedToast, setPluginDrawer],
  );

  const triggerAction = useCallback(
    async (
      pluginId: string,
      slotDefId: string,
      actionId?: string,
      payload?: Record<string, unknown>,
      directInsertText?: string,
    ) => {
      if (directInsertText) {
        dispatchInsertText(directInsertText, agentId, onInsertText);
      }
      if (!actionId) return;
      const key = `${pluginId}:${slotDefId}:${actionId}`;
      if (inFlightRef.current.has(key)) return;
      inFlightRef.current.add(key);
      setBusyKey(key);
      try {
        const res = await api.executePluginAction(pluginId, {
          actionId,
          slotId: slotDefId,
          ...(agentId ? { agentId } : {}),
          ...(payload ? { payload } : {}),
        });
        const item = items.find((i) => i.pluginId === pluginId && i.slotDefId === slotDefId);
        await handleActionResult(pluginId, slotDefId, tI18n(item?.pluginName, lang) || pluginId, res);
      } catch (err) {
        pushDedupedToast(err instanceof Error ? err.message : bi('插件操作失败', 'Plugin action failed', lang), 'danger');
      } finally {
        inFlightRef.current.delete(key);
        setBusyKey(null);
      }
    },
    [agentId, handleActionResult, items, lang, onInsertText, pushDedupedToast],
  );

  if (items.length === 0) return null;

  const isInlineSlot =
    slot === 'chat.header.actions' || slot === 'chat.composer.actions' || slot === 'chat.banner';

  return (
    <div
      data-testid={`plugin-slot-${slot}`}
      className={`${
        isInlineSlot ? 'flex flex-wrap items-center gap-1.5' : 'space-y-2.5'
      } ${className}`}
    >
      {items.map((item) => {
        const key = `${item.pluginId}:${item.slotDefId}`;
        const activeWidget = overrideWidgets[key] ?? item.widget;
        const isBusy = busyKey?.startsWith(key);

        if (item.kind === 'badge') {
          return (
            <div key={key} className="space-y-2">
              <button
                type="button"
                data-testid={`plugin-slot-item-${item.pluginId}-${item.slotDefId}`}
                disabled={Boolean(isBusy)}
                onClick={() => void triggerAction(item.pluginId, item.slotDefId, item.actionId)}
                className="h-7 px-2.5 rounded-full border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]/90 hover:bg-[var(--rok-bg-surface-2)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
                title={tI18n(item.title, lang)}
              >
                <span className="text-[var(--rok-blue-accent)]">{renderSlotIcon(item.icon)}</span>
                <span>{tI18n(item.badgeText ?? item.title, lang)}</span>
              </button>
              {activeWidget && (
                <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)]">
                  <PluginWidgetRenderer
                    widget={activeWidget}
                    pluginId={item.pluginId}
                    slotDefId={item.slotDefId}
                    agentId={agentId}
                    lang={lang}
                    onAction={(pId, sId, aId, pl, ins) => void triggerAction(pId, sId, aId, pl, ins)}
                  />
                </div>
              )}
            </div>
          );
        }

        if (item.kind === 'button') {
          return (
            <div key={key} className={activeWidget ? 'w-full space-y-2' : ''}>
              <button
                type="button"
                data-testid={`plugin-slot-item-${item.pluginId}-${item.slotDefId}`}
                disabled={Boolean(isBusy)}
                onClick={() => void triggerAction(item.pluginId, item.slotDefId, item.actionId)}
                title={tI18n(item.title, lang)}
                className={`${
                  compact
                    ? 'h-7 px-2.5 text-[11.5px]'
                    : 'h-8 px-3 text-[12px]'
                } rounded-full border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)]/90 hover:bg-[var(--rok-bg-surface-2)] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition shrink-0`}
              >
                <span className="text-[var(--rok-blue-accent)]">{renderSlotIcon(item.icon)}</span>
                <span>{tI18n(item.title, lang)}</span>
              </button>
              {activeWidget && (
                <div className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] relative">
                  <button
                    type="button"
                    aria-label={bi('收起', 'Close', lang)}
                    onClick={() =>
                      setOverrideWidgets((prev) => {
                        const next = { ...prev };
                        delete next[key];
                        return next;
                      })
                    }
                    className="absolute top-2 right-2 w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <PluginWidgetRenderer
                    widget={activeWidget}
                    pluginId={item.pluginId}
                    slotDefId={item.slotDefId}
                    agentId={agentId}
                    lang={lang}
                    onAction={(pId, sId, aId, pl, ins) => void triggerAction(pId, sId, aId, pl, ins)}
                  />
                </div>
              )}
            </div>
          );
        }

        return (
          <div
            key={key}
            data-testid={`plugin-slot-item-${item.pluginId}-${item.slotDefId}`}
            className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--rok-text-secondary)] min-w-0">
                <span className="text-[var(--rok-blue-accent)] shrink-0">{renderSlotIcon(item.icon)}</span>
                <span className="truncate">{tI18n(item.title, lang)}</span>
              </div>
              <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)] whitespace-nowrap shrink-0">
                {tI18n(item.pluginName, lang)}
              </span>
            </div>
            {activeWidget && (
              <PluginWidgetRenderer
                widget={activeWidget}
                pluginId={item.pluginId}
                slotDefId={item.slotDefId}
                agentId={agentId}
                lang={lang}
                onAction={(pId, sId, aId, pl, ins) => void triggerAction(pId, sId, aId, pl, ins)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

export const PluginSandboxedDrawer: React.FC = () => {
  const drawer = useUiStore((s) => s.pluginDrawer);
  const setDrawer = useUiStore((s) => s.setPluginDrawer);
  const lang = useSessionStore((s) => s.lang);

  if (!drawer) return null;

  const isInteractiveApp =
    drawer.pluginId === 'agy-remote' || drawer.url.includes('/plugins/agy-remote');

  return (
    <div
      data-testid="plugin-sandboxed-drawer"
      className={`fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex ${
        isInteractiveApp ? 'items-center justify-center p-2 sm:p-4' : 'justify-end'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setDrawer(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={
          isInteractiveApp
            ? 'w-[96vw] h-[94vh] max-w-[1440px] rounded-2xl overflow-hidden bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-2xl flex flex-col'
            : 'w-full max-w-[480px] h-full bg-[var(--rok-bg-card)] border-l border-[var(--rok-border)] shadow-2xl flex flex-col'
        }
      >
        <div className="h-12 px-4 border-b border-[var(--rok-border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">{drawer.title}</div>
            <div className="text-[11px] font-mono text-[var(--rok-text-muted)] truncate">
              {isInteractiveApp ? `${drawer.pluginId} · RokBot Tunnel` : `${drawer.pluginId} · sandboxed`}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <a
              href={drawer.url}
              target="_blank"
              rel="noopener noreferrer"
              className="w-8 h-8 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-secondary)]"
              title={bi('在新窗口打开', 'Open in new window', lang)}
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              type="button"
              data-testid="plugin-drawer-close-btn"
              onClick={() => setDrawer(null)}
              className="w-8 h-8 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
              aria-label={bi('关闭', 'Close', lang)}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {isInteractiveApp ? (
          <iframe
            data-testid="plugin-interactive-iframe"
            title={drawer.title}
            allow="clipboard-read; clipboard-write; microphone; camera; fullscreen"
            src={drawer.url}
            className="flex-1 w-full border-0 bg-[var(--rok-bg-paper)]"
          />
        ) : (
          <iframe
            data-testid="plugin-sandboxed-iframe"
            title={drawer.title}
            sandbox=""
            src={drawer.url}
            className="flex-1 w-full border-0 bg-[var(--rok-bg-paper)]"
          />
        )}
      </div>
    </div>
  );
};
