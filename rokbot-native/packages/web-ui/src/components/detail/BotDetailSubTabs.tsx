import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Hand,
  HardDrive,
  Lock,
  Monitor,
  Pause,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  AutomationSummary,
  BotToolPermissions,
  CanvasMetadata,
  ForeverBoxStatusResponse,
  InstalledConnector,
  LibraryFile,
  ToolPermissionLevel,
} from '@rokbot/protocol';
import { bi, formatBytes } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  type AutomationWebhookCredentialResponse,
  type ContextOverviewItem,
} from '@/transport';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';
import { BotScreenPreviewCard } from '@/components/computer/BotScreenPreviewCard';

function bytesToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

type RoutineItem = AutomationSummary & {
  triggerType?: 'cron' | 'webhook';
  webhook?: { id: string } | null;
};

function resolveRoutineTriggerType(r: RoutineItem): 'cron' | 'webhook' {
  if (r.triggerType === 'webhook' || r.schedule?.kind === 'webhook') return 'webhook';
  return 'cron';
}

function resolveRoutineCron(r: RoutineItem): string {
  return (r.schedule?.cron || r.cron || '').trim();
}

export const RoutinesSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const pushToast = useUiStore((s) => s.pushToast);

  const [routines, setRoutines] = useState<RoutineItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'cron' | 'webhook'>('cron');
  const [cron, setCron] = useState('0 9 * * *');
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  const [webhookCred, setWebhookCred] = useState<AutomationWebhookCredentialResponse | null>(null);
  const [credLoading, setCredLoading] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showHeader, setShowHeader] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const load = () => {
    void api
      .getAgentAutomations(agentId)
      .then((list) => setRoutines(Array.isArray(list) ? list : []))
      .catch(() => setRoutines([]));
  };

  useEffect(() => {
    setSelectedId(null);
    setFormMode('closed');
    load();
  }, [agentId]);

  const selectedRoutine = routines.find((r) => r.id === selectedId) ?? null;
  const selectedTriggerType = selectedRoutine ? resolveRoutineTriggerType(selectedRoutine) : null;

  useEffect(() => {
    setShowSecret(false);
    setShowHeader(false);
    setWebhookCred(null);
    if (!selectedRoutine || selectedTriggerType !== 'webhook') return;
    let cancelled = false;
    setCredLoading(true);
    void api
      .getAutomationWebhookCredential(agentId, selectedRoutine.id)
      .then((cred) => {
        if (!cancelled) setWebhookCred(cred);
      })
      .catch(() => {
        if (!cancelled) setWebhookCred(null);
      })
      .finally(() => {
        if (!cancelled) setCredLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, selectedRoutine?.id, selectedTriggerType]);

  const resolveGatewayFullUrl = (pathOrUrl: string): string => {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    const base =
      activeAccount?.gatewayUrl?.replace(/\/+$/, '') ||
      (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.origin
        : 'http://127.0.0.1:18081');
    return `${base}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
  };

  const copyText = async (key: string, value: string, labelZh: string, labelEn: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
      pushToast(bi(`已复制${labelZh}`, `Copied ${labelEn}`, lang), 'success');
    } catch {
      pushToast(bi('无法访问剪贴板', 'Clipboard unavailable', lang), 'warning');
    }
  };

  const openCreateForm = () => {
    setFormMode('create');
    setEditingId(null);
    setName('');
    setTriggerType('cron');
    setCron('0 9 * * *');
    setPrompt('');
  };

  const openEditForm = (routine: RoutineItem) => {
    setFormMode('edit');
    setEditingId(routine.id);
    setName(routine.name);
    setTriggerType(resolveRoutineTriggerType(routine));
    setCron(resolveRoutineCron(routine) || '0 9 * * *');
    setPrompt(routine.prompt);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        triggerType,
        ...(triggerType === 'cron' ? { cron: cron.trim() || '0 9 * * *' } : { cron: '' }),
        prompt: prompt.trim(),
        schedule:
          triggerType === 'webhook'
            ? { kind: 'webhook' as const }
            : { kind: 'cron' as const, cron: cron.trim() || '0 9 * * *' },
      };

      if (formMode === 'edit' && editingId) {
        const updated = await api.updateAgentAutomation(agentId, editingId, payload);
        setRoutines((prev) => prev.map((r) => (r.id === editingId ? updated : r)));
        setSelectedId(updated.id);
        setFormMode('closed');
        pushToast(bi('例行任务已更新', 'Routine updated', lang), 'success');
      } else {
        const created = await api.createAgentAutomation(agentId, {
          ...payload,
          enabled: true,
        });
        setRoutines((prev) => (prev.some((r) => r.id === created.id) ? prev : [...prev, created]));
        setFormMode('closed');
        if (resolveRoutineTriggerType(created) === 'webhook' || triggerType === 'webhook') {
          setSelectedId(created.id);
        }
        pushToast(bi('例行任务已创建', 'Routine created', lang), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const renderForm = () => (
    <form
      data-testid="routine-form"
      onSubmit={handleSubmitForm}
      className="p-3.5 rounded-[14px] bg-[var(--rok-bg-surface-2)]/75 border border-[var(--rok-border-subtle)] space-y-2.5"
    >
      <input
        type="text"
        required
        data-testid="routine-name-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={bi('任务名称', 'Routine name', lang)}
        className="w-full h-9 px-3 rounded-lg bg-[var(--rok-bg-card)] text-[13px] outline-none"
      />

      {/* Trigger type toggle: 定时计划 vs Webhook 触发 */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[10px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)]">
        <button
          type="button"
          data-testid="routine-trigger-cron"
          onClick={() => setTriggerType('cron')}
          className={`h-7 rounded-[7px] text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
            triggerType === 'cron'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>{bi('定时计划', 'Schedule', lang)}</span>
        </button>
        <button
          type="button"
          data-testid="routine-trigger-webhook"
          onClick={() => setTriggerType('webhook')}
          className={`h-7 rounded-[7px] text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition ${
            triggerType === 'webhook'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{bi('Webhook 触发', 'Webhook', lang)}</span>
        </button>
      </div>

      {triggerType === 'cron' && (
        <input
          type="text"
          data-testid="routine-cron-input"
          value={cron}
          onChange={(e) => setCron(e.target.value)}
          placeholder="0 9 * * *"
          className="w-full h-9 px-3 rounded-lg bg-[var(--rok-bg-card)] text-[13px] font-mono outline-none"
        />
      )}

      <textarea
        rows={3}
        required
        data-testid="routine-prompt-input"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={bi('指令提示词…', 'Instructions…', lang)}
        className="w-full p-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[13px] outline-none"
      />

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setFormMode('closed')}
          className="h-7 px-3 rounded-full bg-[var(--rok-bg-card)] text-xs cursor-pointer"
        >
          {bi('取消', 'Cancel', lang)}
        </button>
        <button
          type="submit"
          data-testid="routine-submit-btn"
          disabled={saving || !name.trim() || !prompt.trim()}
          className="h-7 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {saving ? bi('保存中…', 'Saving…', lang) : bi('保存', 'Save', lang)}
        </button>
      </div>
    </form>
  );

  // 1:1 RoutineDetail view
  if (selectedRoutine && formMode === 'closed') {
    const isWebhook = selectedTriggerType === 'webhook';
    const rawUrl = webhookCred?.url || webhookCred?.webhookUrl || (selectedRoutine.webhook?.id ? `/webhooks/trigger/${selectedRoutine.webhook.id}` : '');
    const fullUrl = rawUrl ? resolveGatewayFullUrl(rawUrl) : '';
    const secretVal = webhookCred?.secret || webhookCred?.key || '';
    const headerVal = webhookCred?.header || (secretVal ? `Authorization: Bearer ${secretVal}` : '');
    const maskedSecret = secretVal ? '••••••••••••••••••••••••' : '••••••••';
    const maskedHeader = secretVal ? 'Authorization: Bearer ••••••••••••' : 'Authorization: Bearer ••••••••';

    return (
      <div data-testid="routine-detail" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="routine-detail-back-btn"
            onClick={() => setSelectedId(null)}
            className="flex items-center gap-1 text-[14px] font-semibold text-[var(--rok-text-primary)] hover:opacity-80 min-w-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">{selectedRoutine.name}</span>
          </button>
          <span
            className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
              selectedRoutine.enabled
                ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
            }`}
          >
            {selectedRoutine.enabled ? bi('运行中', 'Active', lang) : bi('已暂停', 'Paused', lang)}
          </span>
        </div>

        {/* 指令 */}
        <div className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-1.5">
          <div className="text-[11.5px] font-semibold text-[var(--rok-text-muted)]">
            {bi('指令', 'Instructions', lang)}
          </div>
          <p className="text-[13.5px] leading-relaxed text-[var(--rok-text-primary)] whitespace-pre-wrap m-0">
            {selectedRoutine.prompt}
          </p>
        </div>

        {/* 何时运行 */}
        <div className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-1.5">
          <div className="text-[11.5px] font-semibold text-[var(--rok-text-muted)]">
            {bi('何时运行', 'When it runs', lang)}
          </div>
          <div className="flex items-center gap-2 text-[13.5px] text-[var(--rok-text-primary)]">
            {isWebhook ? (
              <>
                <Globe className="w-4 h-4 text-[var(--rok-blue-accent)] shrink-0" />
                <span>{bi('当 Webhook 被触发时', 'When webhook is triggered', lang)}</span>
              </>
            ) : (
              <>
                <Clock className="w-4 h-4 text-[var(--rok-text-secondary)] shrink-0" />
                <span className="font-mono">{resolveRoutineCron(selectedRoutine) || '0 9 * * *'}</span>
              </>
            )}
          </div>
        </div>

        {/* Conditional Webhook card ONLY when triggerType === 'webhook' */}
        {isWebhook && (
          <div
            data-testid="routine-webhook-card"
            className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-3"
          >
            <div className="text-[12.5px] font-bold text-[var(--rok-text-primary)]">Webhook</div>

            {credLoading ? (
              <div className="text-xs text-[var(--rok-text-muted)]">
                {bi('加载 Webhook 凭据…', 'Loading webhook credentials…', lang)}
              </div>
            ) : (
              <>
                {/* POST 到 */}
                <div className="space-y-1">
                  <div className="text-[11.5px] font-medium text-[var(--rok-text-muted)]">
                    {bi('POST 到', 'POST to', lang)}
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rok-bg-surface-2)]/70 text-[11.5px]">
                    <code
                      data-testid="routine-webhook-url"
                      className="flex-1 font-mono truncate text-[var(--rok-text-primary)]"
                    >
                      {fullUrl || '—'}
                    </code>
                    {fullUrl && (
                      <button
                        type="button"
                        data-testid="routine-webhook-copy-url"
                        onClick={() => void copyText('wh-url', fullUrl, '触发地址', 'URL')}
                        className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={bi('复制地址', 'Copy URL', lang)}
                      >
                        {copiedKey === 'wh-url' ? <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* 密钥 */}
                <div className="space-y-1">
                  <div className="text-[11.5px] font-medium text-[var(--rok-text-muted)]">
                    {bi('密钥', 'Secret', lang)}
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rok-bg-surface-2)]/70 text-[11.5px]">
                    <code
                      data-testid="routine-webhook-secret"
                      className="flex-1 font-mono truncate text-[var(--rok-text-primary)]"
                    >
                      {showSecret ? secretVal || '—' : maskedSecret}
                    </code>
                    <button
                      type="button"
                      data-testid="routine-webhook-toggle-secret"
                      onClick={() => setShowSecret((v) => !v)}
                      className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={showSecret ? bi('隐藏密钥', 'Hide secret', lang) : bi('显示密钥', 'Show secret', lang)}
                    >
                      {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {secretVal && (
                      <button
                        type="button"
                        data-testid="routine-webhook-copy-secret"
                        onClick={() => void copyText('wh-secret', secretVal, '密钥', 'secret')}
                        className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={bi('复制密钥', 'Copy secret', lang)}
                      >
                        {copiedKey === 'wh-secret' ? <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {/* 标头 Authorization: Bearer <key> */}
                <div className="space-y-1">
                  <div className="text-[11.5px] font-medium text-[var(--rok-text-muted)]">
                    {bi('标头', 'Header', lang)}
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--rok-bg-surface-2)]/70 text-[11.5px]">
                    <code
                      data-testid="routine-webhook-header"
                      className="flex-1 font-mono truncate text-[var(--rok-text-primary)]"
                    >
                      {showHeader ? headerVal || '—' : maskedHeader}
                    </code>
                    <button
                      type="button"
                      data-testid="routine-webhook-toggle-header"
                      onClick={() => setShowHeader((v) => !v)}
                      className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={showHeader ? bi('隐藏标头', 'Hide header', lang) : bi('显示标头', 'Show header', lang)}
                    >
                      {showHeader ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {headerVal && (
                      <button
                        type="button"
                        data-testid="routine-webhook-copy-header"
                        onClick={() => void copyText('wh-header', headerVal, '标头', 'header')}
                        className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={bi('复制标头', 'Copy header', lang)}
                      >
                        {copiedKey === 'wh-header' ? <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-[11.5px] leading-relaxed text-[var(--rok-text-muted)] m-0">
                  {bi(
                    '发送方使用此密钥进行身份验证：在 Webhook 请求中加入 “Authorization: Bearer <key>” 请求头',
                    'Senders authenticate with this key by including an "Authorization: Bearer <key>" header in the webhook request.',
                    lang,
                  )}
                </p>
              </>
            )}
          </div>
        )}

        {/* Bottom action bar: 暂停 / 测试 / 编辑 / 删除 */}
        <div className="grid grid-cols-4 gap-1.5 pt-1">
          <button
            type="button"
            data-testid="routine-action-toggle"
            onClick={() =>
              void api
                .setAgentAutomationEnabled(agentId, selectedRoutine.id, !selectedRoutine.enabled)
                .then(() => {
                  setRoutines((prev) =>
                    prev.map((r) =>
                      r.id === selectedRoutine.id ? { ...r, enabled: !r.enabled } : r,
                    ),
                  );
                  load();
                })
            }
            className="h-9 rounded-[12px] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            {selectedRoutine.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{selectedRoutine.enabled ? bi('暂停', 'Pause', lang) : bi('恢复', 'Resume', lang)}</span>
          </button>

          <button
            type="button"
            data-testid="routine-action-test"
            onClick={() =>
              void api.runAgentAutomationNow(agentId, selectedRoutine.id).then(() =>
                pushToast(bi('已触发测试运行', 'Test triggered', lang), 'success'),
              )
            }
            className="h-9 rounded-[12px] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{bi('测试', 'Test', lang)}</span>
          </button>

          <button
            type="button"
            data-testid="routine-action-edit"
            onClick={() => openEditForm(selectedRoutine)}
            className="h-9 rounded-[12px] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{bi('编辑', 'Edit', lang)}</span>
          </button>

          <button
            type="button"
            data-testid="routine-action-delete"
            onClick={() =>
              void api.deleteAgentAutomation(agentId, selectedRoutine.id).then(() => {
                setSelectedId(null);
                load();
                pushToast(bi('已删除例行任务', 'Routine deleted', lang), 'info');
              })
            }
            className="h-9 rounded-[12px] bg-[var(--rok-danger)]/10 hover:bg-[var(--rok-danger)]/20 text-[var(--rok-danger)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{bi('删除', 'Delete', lang)}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-testid="detail-routines-tab" className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('例行任务', 'Routines', lang)}
        </h3>
        <button
          type="button"
          data-testid="routine-create-btn"
          onClick={() => (formMode === 'create' ? setFormMode('closed') : openCreateForm())}
          className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{bi('新建', 'New', lang)}</span>
        </button>
      </div>

      {formMode !== 'closed' && renderForm()}

      {routines.length === 0 ? (
        <div className="text-[13px] text-[var(--rok-text-muted)] py-2">
          {bi('暂无例行任务', 'No routines yet', lang)}
        </div>
      ) : (
        <div className="space-y-2">
          {routines.map((r) => {
            const isWebhook = resolveRoutineTriggerType(r) === 'webhook';
            return (
              <div
                key={r.id}
                data-testid={`routine-item-${r.id}`}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setFormMode('closed');
                  setSelectedId(r.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFormMode('closed');
                    setSelectedId(r.id);
                  }
                }}
                className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)]/55 transition space-y-1.5 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[13.5px] truncate">{r.name}</span>
                  <span
                    className={`text-[10.5px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
                      r.enabled
                        ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                        : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                    }`}
                  >
                    {r.enabled ? bi('已启用', 'Active', lang) : bi('已暂停', 'Paused', lang)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--rok-text-muted)]">
                  {isWebhook ? (
                    <>
                      <Globe className="w-3.5 h-3.5 text-[var(--rok-blue-accent)] shrink-0" />
                      <span>{bi('当 Webhook 被触发时', 'When webhook is triggered', lang)}</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-mono">{resolveRoutineCron(r) || '0 9 * * *'}</span>
                    </>
                  )}
                </div>
                <p className="text-[12.5px] text-[var(--rok-text-secondary)] line-clamp-2 m-0">
                  {r.prompt}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const LibrarySubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [canEdit, setCanEdit] = useState(true);

  const load = () => {
    void api
      .listLibraryFiles(agentId)
      .then((res) => {
        setFiles(res.files ?? []);
        setTotalBytes(res.totalBytes ?? 0);
        setCanEdit(res.canEdit ?? true);
      })
      .catch(() => setFiles([]));
  };

  useEffect(load, [agentId]);

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    for (const file of Array.from(fileList)) {
      try {
        const base64 = bytesToBase64(await file.arrayBuffer());
        await api.uploadLibraryFile({
          agentId,
          fileName: file.name,
          contentType: file.type || 'application/octet-stream',
          base64,
        });
        load();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Upload failed', 'danger');
      }
    }
  };

  const handleDownload = async (f: LibraryFile) => {
    try {
      const b64 = await api.downloadLibraryFileBase64(agentId, f.name);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      await api.transport.saveFile(f.name, bytes, f.contentType);
    } catch {
      pushToast(bi('下载失败', 'Download failed', lang), 'danger');
    }
  };

  return (
    <div data-testid="detail-library-tab" className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] text-[var(--rok-text-muted)]">
          {bi(`共 ${files.length} 个文件 · ${formatBytes(totalBytes)}`, `${files.length} files · ${formatBytes(totalBytes)}`, lang)}
        </span>
        {canEdit && (
          <label className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{bi('上传', 'Upload', lang)}</span>
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUpload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        )}
      </div>

      {files.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[var(--rok-text-muted)]">
          {bi('资料库暂无文件', 'Library is empty', lang)}
        </div>
      ) : (
        <div className="divide-y divide-[var(--rok-border-subtle)] border border-[var(--rok-border-subtle)] rounded-[14px] bg-[var(--rok-bg-card)]">
          {files.map((f) => (
            <div key={f.name} className="px-3 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[var(--rok-text-muted)] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium truncate">{f.name}</div>
                  <div className="text-[11.5px] text-[var(--rok-text-muted)]">
                    {formatBytes(f.sizeBytes)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDownload(f)}
                  className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void api.deleteLibraryFile(agentId, f.name).then(load)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ContextSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [ctx, setCtx] = useState<ContextOverviewItem | null>(null);
  const [compacting, setCompacting] = useState(false);

  const load = () => {
    void api.getContextDetail(agentId, true).then(setCtx).catch(() => setCtx(null));
  };

  useEffect(load, [agentId]);

  const handleCompact = async () => {
    setCompacting(true);
    try {
      await api.compactContext(agentId, true);
      pushToast(bi('上下文已压缩', 'Context compacted', lang), 'success');
      load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Compact failed', 'danger');
    } finally {
      setCompacting(false);
    }
  };

  const used = ctx?.usedTokens ?? 0;
  const total = Math.max(1, ctx?.contextWindowTokens ?? 128000);
  const pct = Math.min(100, Math.round((used / total) * 100));

  return (
    <div data-testid="detail-context-tab" className="space-y-4">
      <div className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[13.5px] font-semibold">
            {bi('上下文占用', 'Context usage', lang)}
          </span>
          <span className="text-[12.5px] font-mono text-[var(--rok-text-secondary)]">
            {used.toLocaleString()} / {total.toLocaleString()} ({pct}%)
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-[var(--rok-bg-surface-2)] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              pct > 85
                ? 'bg-[var(--rok-danger)]'
                : pct > 65
                  ? 'bg-[var(--rok-warning)]'
                  : 'bg-[var(--rok-blue-accent)]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="detail-compact-btn"
            disabled={compacting}
            onClick={() => void handleCompact()}
            className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {compacting ? bi('压缩中…', 'Compacting…', lang) : bi('立即压缩', 'Compact now', lang)}
          </button>
        </div>
      </div>

      {ctx?.breakdown && (
        <div className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2">
          <div className="text-[12px] font-medium text-[var(--rok-text-muted)]">
            {bi('分类构成', 'Breakdown', lang)}
          </div>
          {Object.entries(ctx.breakdown).map(([k, v]) => (
            <div key={k} className="flex items-center justify-between text-[13px]">
              <span className="text-[var(--rok-text-secondary)]">{k}</span>
              <span className="font-mono">{Number(v).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ComputerSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const agent = useRosterStore((s) => s.agents.find((a) => a.id === agentId) ?? null);
  const openComputerModal = useUiStore((s) => s.openComputerModal);
  const bumpForeverBoxRevision = useUiStore((s) => s.bumpForeverBoxRevision);
  const pushToast = useUiStore((s) => s.pushToast);

  const [box, setBox] = useState<ForeverBoxStatusResponse | null>(null);
  const [vncSrc, setVncSrc] = useState<string>('');
  const [starting, setStarting] = useState(false);

  const handleStatusChange = useCallback(
    (nextBox: ForeverBoxStatusResponse | null, resolvedUrl: string) => {
      setBox(nextBox);
      setVncSrc(resolvedUrl);
    },
    [],
  );

  const handleRefresh = () => {
    bumpForeverBoxRevision(agentId);
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      const res = await api.ensureForeverBox(agentId);
      setBox(res);
      bumpForeverBoxRevision(agentId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to start computer', 'danger');
    } finally {
      setStarting(false);
    }
  };

  const handleHandBack = async () => {
    try {
      await api.handBackForeverBox(agentId);
      pushToast(bi('已交还给 Bot', 'Handed back to Bot', lang), 'success');
      bumpForeverBoxRevision(agentId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to hand back computer', 'danger');
    }
  };

  const handlePopOut = () => {
    if (!vncSrc) return;
    window.open(vncSrc, '_blank', 'noopener,noreferrer');
  };

  const isRunning = box?.state === 'running';
  const isLiveVnc = isRunning && Boolean(vncSrc);

  return (
    <div data-testid="detail-computer-tab" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] min-w-0">
          <HardDrive className="w-4 h-4 text-[var(--rok-text-secondary)] shrink-0" />
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isRunning
                ? 'bg-[var(--rok-success)]'
                : box?.state === 'starting'
                  ? 'bg-[var(--rok-warning)] animate-pulse'
                  : box?.state === 'error'
                    ? 'bg-[var(--rok-danger)]'
                    : 'bg-[var(--rok-text-muted)]/50'
            }`}
          />
          <span className="font-semibold truncate">
            {isRunning
              ? bi('运行中', 'Running', lang)
              : box?.state === 'starting'
                ? bi('启动中…', 'Starting…', lang)
                : box?.state === 'stopped'
                  ? bi('已停止', 'Stopped', lang)
                  : box?.state === 'error'
                    ? bi('连接异常', 'Error', lang)
                    : bi('空闲', 'Idle', lang)}
          </span>
        </div>

        <button
          type="button"
          data-testid="computer-refresh-btn"
          onClick={handleRefresh}
          className="w-8 h-8 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] flex items-center justify-center cursor-pointer shrink-0"
          aria-label={bi('刷新状态', 'Refresh status', lang)}
          title={bi('刷新状态', 'Refresh status', lang)}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <BotScreenPreviewCard
        agentId={agentId}
        agentName={agent?.name ?? 'Bot'}
        onStatusChange={handleStatusChange}
      />

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          data-testid="computer-open-modal-btn"
          onClick={() => openComputerModal(agentId, { initialInteractive: false })}
          className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>{bi('打开独立云电脑', 'Open Cloud Computer', lang)}</span>
        </button>

        {isRunning ? (
          <>
            <button
              type="button"
              data-testid="computer-tab-takeover-btn"
              onClick={() => openComputerModal(agentId, { initialInteractive: true })}
              className="h-8 px-3 rounded-full bg-[var(--rok-blue-accent)]/15 text-[var(--rok-blue-accent)] hover:bg-[var(--rok-blue-accent)]/25 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>{bi('接管控制', 'Take Control', lang)}</span>
            </button>

            <button
              type="button"
              data-testid="computer-handback-btn"
              onClick={() => void handleHandBack()}
              className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>{bi('交还给 Bot', 'Hand back to Bot', lang)}</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid="computer-open-vnc-btn"
            disabled={starting}
            onClick={() => void handleStart()}
            className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{starting ? bi('启动中…', 'Starting…', lang) : bi('启动云电脑', 'Start Computer', lang)}</span>
          </button>
        )}

        {isLiveVnc && (
          <button
            type="button"
            data-testid="computer-popout-btn"
            onClick={handlePopOut}
            title={bi('在新窗口打开', 'Open in new window', lang)}
            className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{bi('在新窗口打开', 'Open in new window', lang)}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const CanvasSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const [canvases, setCanvases] = useState<CanvasMetadata[]>([]);
  const [selectedCanvas, setSelectedCanvas] = useState<CanvasMetadata | null>(null);

  const load = () => {
    void api
      .listCanvases(agentId)
      .then((r) => setCanvases(r.canvases ?? []))
      .catch(() => setCanvases([]));
  };

  useEffect(load, [agentId]);

  const openCanvas = (c: CanvasMetadata) => {
    setSelectedCanvas(c);
    void api
      .getCanvas(c.id)
      .then((r) => setSelectedCanvas(r.canvas))
      .catch(() => undefined);
  };

  return (
    <div data-testid="detail-canvas-tab" className="space-y-3 pt-2 border-t border-[var(--rok-border-subtle)]">
      <div className="text-[12px] font-bold text-[var(--rok-text-secondary)] uppercase">
        {bi('Canvas 画布', 'Canvas', lang)}
      </div>
      {canvases.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[var(--rok-text-muted)]">
          {bi('暂无 Canvas 画布', 'No canvases yet', lang)}
        </div>
      ) : (
        <div className="space-y-2">
          {canvases.map((c) => (
            <div
              key={c.id}
              className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() => openCanvas(c)}
                className="flex-1 text-left min-w-0 cursor-pointer"
              >
                <div className="text-[13.5px] font-semibold truncate">{c.title || c.id}</div>
                <div className="text-[11.5px] text-[var(--rok-text-muted)]">{c.visibility}</div>
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    void api
                      .setCanvasVisibility(c.id, c.visibility === 'public' ? 'private' : 'public')
                      .then(load)
                  }
                  className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center"
                  title={c.visibility}
                >
                  {c.visibility === 'public' ? (
                    <Globe className="w-3.5 h-3.5 text-[var(--rok-blue-accent)]" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => openCanvas(c)}
                  className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center"
                >
                  {selectedCanvas?.id === c.id ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void api.deleteCanvas(c.id).then(load)}
                  className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedCanvas && (
        <div className="rounded-[14px] border border-[var(--rok-border)] overflow-hidden h-64 bg-white">
          <iframe
            title="Canvas Preview"
            sandbox="allow-scripts allow-same-origin"
            src={api.transport.assetUrl(selectedCanvas.appUrl)}
            className="w-full h-full border-0"
          />
        </div>
      )}
    </div>
  );
};

const CUA_TOOLS: ReadonlyArray<{ id: string; zh: string; en: string; mutating?: boolean }> = [
  { id: 'cua_screenshot', zh: '屏幕截图', en: 'Screenshot' },
  { id: 'cua_ui_tree', zh: '读取 UI 树', en: 'Inspect UI Tree' },
  { id: 'cua_click', zh: '鼠标点击', en: 'Pointer Click', mutating: true },
  { id: 'cua_type_text', zh: '键盘输入', en: 'Type Text', mutating: true },
  { id: 'cua_hotkey', zh: '快捷键组合', en: 'Hotkey Combo', mutating: true },
  { id: 'cua_launch_app', zh: '启动应用', en: 'Launch App', mutating: true },
  { id: 'cua_clipboard_write', zh: '写入剪贴板', en: 'Clipboard Write', mutating: true },
];

export const BotToolsSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const openConnectors = useUiStore((s) => s.openConnectors);
  const pushToast = useUiStore((s) => s.pushToast);

  const [botPerms, setBotPerms] = useState<BotToolPermissions | null>(null);
  const [connectors, setConnectors] = useState<InstalledConnector[]>([]);
  const [expandedConnectors, setExpandedConnectors] = useState<Record<string, boolean>>({
    'cua-driver': true,
  });

  useEffect(() => {
    void api
      .getBotToolPermissions(agentId)
      .then(setBotPerms)
      .catch(() =>
        setBotPerms({ agentId, defaultLevel: 'ask', tools: {}, connectors: {} }),
      );
    void api.listConnectors().then(setConnectors).catch(() => setConnectors([]));
  }, [agentId]);

  const persistPerms = async (next: BotToolPermissions) => {
    setBotPerms(next);
    try {
      const saved = await api.updateBotToolPermissions(agentId, {
        defaultLevel: next.defaultLevel,
        connectors: next.connectors,
        tools: next.tools,
      });
      if (saved) setBotPerms(saved);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('权限保存失败', 'Failed to save permissions', lang), 'danger');
    }
  };

  const handleConnectorLevel = (cid: string, lvl: ToolPermissionLevel) => {
    if (!botPerms) return;
    void persistPerms({
      ...botPerms,
      connectors: { ...botPerms.connectors, [cid]: lvl },
    });
  };

  const handleToolOverride = (toolId: string, rawVal: string) => {
    if (!botPerms) return;
    const nextTools = { ...(botPerms.tools ?? {}) };
    if (rawVal === 'inherit') {
      delete nextTools[toolId];
    } else {
      nextTools[toolId] = rawVal as ToolPermissionLevel;
    }
    void persistPerms({
      ...botPerms,
      tools: nextTools,
    });
  };

  const connectorIds = ['cua-driver', ...connectors.map((c) => c.id)];

  return (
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
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-[var(--rok-text-secondary)]">
              {bi('工具执行权限策略', 'Tool Permission Matrix', lang)}
            </span>
            <select
              data-testid="bot-tools-default-level"
              value={botPerms.defaultLevel}
              onChange={(e) =>
                void persistPerms({
                  ...botPerms,
                  defaultLevel: e.target.value as ToolPermissionLevel,
                })
              }
              className="h-7 px-2 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs"
            >
              <option value="allow">{bi('默认允许', 'Default: Allow', lang)}</option>
              <option value="ask">{bi('默认询问', 'Default: Ask', lang)}</option>
              <option value="deny">{bi('默认拒绝', 'Default: Deny', lang)}</option>
            </select>
          </div>

          <div className="divide-y divide-[var(--rok-border-subtle)]">
            {connectorIds.map((cid) => {
              const lvl = botPerms.connectors[cid] ?? botPerms.defaultLevel;
              const isCua = cid === 'cua-driver';
              const extraTools = Object.keys(botPerms.tools ?? {}).filter(
                (t) => !isCua && t.startsWith(`${cid}:`),
              );
              const hasSubTools = isCua || extraTools.length > 0;
              const expanded = Boolean(expandedConnectors[cid]);

              return (
                <div key={cid} className="py-2 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={!hasSubTools}
                      onClick={() =>
                        setExpandedConnectors((prev) => ({ ...prev, [cid]: !prev[cid] }))
                      }
                      className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer disabled:cursor-default"
                    >
                      {hasSubTools && (
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[var(--rok-text-muted)] shrink-0 transition-transform ${
                            expanded ? '' : '-rotate-90'
                          }`}
                        />
                      )}
                      <span className="text-xs font-mono font-semibold truncate">{cid}</span>
                    </button>
                    <select
                      data-testid={`bot-connector-perm-${cid}`}
                      value={lvl}
                      onChange={(e) =>
                        handleConnectorLevel(cid, e.target.value as ToolPermissionLevel)
                      }
                      className="h-7 px-2 rounded-lg bg-[var(--rok-bg-surface-2)] text-xs shrink-0"
                    >
                      <option value="allow">{bi('允许', 'Allow', lang)}</option>
                      <option value="ask">{bi('询问', 'Ask', lang)}</option>
                      <option value="deny">{bi('拒绝', 'Deny', lang)}</option>
                    </select>
                  </div>

                  {hasSubTools && expanded && (
                    <div
                      data-testid={`bot-tool-overrides-${cid}`}
                      className="pl-4 space-y-1.5 pt-1 border-l border-[var(--rok-border-subtle)] ml-1.5"
                    >
                      {isCua &&
                        CUA_TOOLS.map((tool) => {
                          const override = botPerms.tools?.[tool.id];
                          return (
                            <div
                              key={tool.id}
                              className="flex items-center justify-between gap-2 text-[11.5px]"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-[var(--rok-text-primary)] truncate block">
                                  {tool.id}
                                </span>
                                <span className="text-[10.5px] text-[var(--rok-text-muted)]">
                                  {bi(tool.zh, tool.en, lang)}
                                  {tool.mutating
                                    ? ` · ${bi('变更操作', 'Mutating', lang)}`
                                    : ` · ${bi('只读', 'Read-only', lang)}`}
                                </span>
                              </div>
                              <select
                                data-testid={`bot-tool-perm-${tool.id}`}
                                value={override ?? 'inherit'}
                                onChange={(e) => handleToolOverride(tool.id, e.target.value)}
                                className="h-6 px-2 rounded-md bg-[var(--rok-bg-surface-2)] text-[11px] shrink-0"
                              >
                                <option value="inherit">
                                  {bi('跟随连接器', 'Inherit', lang)}
                                </option>
                                <option value="allow">{bi('允许', 'Allow', lang)}</option>
                                <option value="ask">{bi('询问', 'Ask', lang)}</option>
                                <option value="deny">{bi('拒绝', 'Deny', lang)}</option>
                              </select>
                            </div>
                          );
                        })}

                      {!isCua &&
                        extraTools.map((toolId) => (
                          <div
                            key={toolId}
                            className="flex items-center justify-between gap-2 text-[11.5px]"
                          >
                            <span className="font-mono truncate">{toolId}</span>
                            <select
                              data-testid={`bot-tool-perm-${toolId}`}
                              value={botPerms.tools?.[toolId] ?? 'inherit'}
                              onChange={(e) => handleToolOverride(toolId, e.target.value)}
                              className="h-6 px-2 rounded-md bg-[var(--rok-bg-surface-2)] text-[11px] shrink-0"
                            >
                              <option value="inherit">{bi('跟随连接器', 'Inherit', lang)}</option>
                              <option value="allow">{bi('允许', 'Allow', lang)}</option>
                              <option value="ask">{bi('询问', 'Ask', lang)}</option>
                              <option value="deny">{bi('拒绝', 'Deny', lang)}</option>
                            </select>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
