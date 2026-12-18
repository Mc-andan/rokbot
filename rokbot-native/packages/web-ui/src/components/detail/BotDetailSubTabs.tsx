import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Hand,
  HardDrive,
  Loader2,
  Lock,
  Monitor,
  Pause,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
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
  LibraryLink,
  LibraryPage,
  LibraryUnifiedItem,
  ToolPermissionLevel,
} from '@rokbot/protocol';
import { bi, formatBytes, formatListTime } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  TransportError,
  type AutomationWebhookCredentialResponse,
  type ComputerNodeInfo,
  type ContextOverviewItem,
  type RoutineRunRecord,
  type WebhookDeliveryLog,
  type WebhookTestDelivery,
} from '@/transport';
import {
  AudioNowPlayingModal,
  DocumentPreviewModal,
  resolveFileVisual,
} from '@/components/chat/AttachmentPreview';
import { Modal } from '@/components/common/Modal';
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

type RoutineTriggerKind = 'cron' | 'webhook' | 'event' | 'manual';

type RoutineItem = AutomationSummary & {
  triggerType?: RoutineTriggerKind | string;
  timeZone?: string;
  eventTrigger?: Record<string, unknown>;
  webhook?: { id: string } | null;
};

const ROUTINE_TIMEZONES = [
  'Asia/Shanghai',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'UTC',
];

const CRON_VISUAL_PRESETS = [
  { labelZh: '每天 09:00', labelEn: 'Daily 09:00', cron: '0 9 * * *' },
  { labelZh: '每小时', labelEn: 'Hourly', cron: '0 * * * *' },
  { labelZh: '工作日 09:00', labelEn: 'Weekdays 09:00', cron: '0 9 * * 1-5' },
  { labelZh: '每周一 10:00', labelEn: 'Mondays 10:00', cron: '0 10 * * 1' },
];

function resolveRoutineTriggerType(r: RoutineItem): RoutineTriggerKind {
  if (r.triggerType === 'webhook' || r.schedule?.kind === 'webhook') return 'webhook';
  if (r.triggerType === 'event' || r.schedule?.kind === 'event') return 'event';
  if (r.triggerType === 'manual' || r.schedule?.kind === 'manual') return 'manual';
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
  const [triggerType, setTriggerType] = useState<RoutineTriggerKind>('cron');
  const [cron, setCron] = useState('0 9 * * *');
  const [timeZone, setTimeZone] = useState<string>(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
    } catch {
      return 'Asia/Shanghai';
    }
  });
  const [eventName, setEventName] = useState('file.changed');
  const [prompt, setPrompt] = useState('');
  const [saving, setSaving] = useState(false);

  const [webhookCred, setWebhookCred] = useState<AutomationWebhookCredentialResponse | null>(null);
  const [credLoading, setCredLoading] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [showHeader, setShowHeader] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [runs, setRuns] = useState<RoutineRunRecord[]>([]);
  const [runsCursor, setRunsCursor] = useState<string | null>(null);
  const [runsLoading, setRunsLoading] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});
  const [testingRun, setTestingRun] = useState(false);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookTestDelivery, setWebhookTestDelivery] = useState<WebhookTestDelivery | null>(null);
  const [webhookTestStatus, setWebhookTestStatus] = useState<number | null>(null);
  const [webhookTestError, setWebhookTestError] = useState<string | null>(null);
  const [webhookLogsOpen, setWebhookLogsOpen] = useState(false);
  const [webhookLogsLoading, setWebhookLogsLoading] = useState(false);
  const [webhookLogs, setWebhookLogs] = useState<WebhookDeliveryLog[]>([]);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Per-routine serialization queue to prevent rapid toggle races
  const toggleQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const latestEnabledIntentRef = useRef<Map<string, boolean>>(new Map());

  const load = useCallback(() => {
    void api
      .getAgentAutomations(agentId)
      .then((list) => setRoutines(Array.isArray(list) ? list : []))
      .catch(() => setRoutines([]));
  }, [agentId]);

  useEffect(() => {
    setSelectedId(null);
    setFormMode('closed');
    setTestStatus(null);
    setDeleteConfirmOpen(false);
    load();
  }, [agentId, load]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const selectedRoutine = routines.find((r) => r.id === selectedId) ?? null;
  const selectedTriggerType = selectedRoutine ? resolveRoutineTriggerType(selectedRoutine) : null;

  const loadRuns = useCallback(
    (automationId: string, cursor?: string) => {
      setRunsLoading(true);
      if (cursor) {
        void api
          .listAutomationRuns(automationId, { cursor, limit: 10 })
          .then((page) => {
            const extra = (Array.isArray(page?.runs) ? page.runs : []) as unknown as RoutineRunRecord[];
            setRuns((prev) => [...prev, ...extra]);
            setRunsCursor(page?.nextCursor ?? null);
          })
          .catch(() => setRunsCursor(null))
          .finally(() => setRunsLoading(false));
        return;
      }
      void api
        .getAutomationRuns(agentId, automationId, 10)
        .then((list) => {
          const items = Array.isArray(list) ? list : [];
          setRuns(items);
          setRunsCursor(null);
          if (items.length === 10 && typeof api.listAutomationRuns === 'function') {
            void api
              .listAutomationRuns(automationId, { limit: 10 })
              .then((page) => {
                if (page?.nextCursor) setRunsCursor(page.nextCursor);
              })
              .catch(() => undefined);
          }
        })
        .catch(() => setRuns([]))
        .finally(() => setRunsLoading(false));
    },
    [agentId],
  );

  const handleRerun = async (automationId: string) => {
    if (rerunning) return;
    setRerunning(true);
    try {
      await api.rerunAutomation(automationId);
      pushToast(bi('已触发重新运行', 'Triggered rerun', lang), 'success');
      loadRuns(automationId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rerun failed', 'danger');
    } finally {
      setRerunning(false);
    }
  };

  useEffect(() => {
    setShowSecret(false);
    setShowHeader(false);
    setWebhookCred(null);
    setWebhookTestDelivery(null);
    setWebhookTestStatus(null);
    setWebhookTestError(null);
    setWebhookLogsOpen(false);
    setWebhookLogs([]);
    setRuns([]);
    setExpandedRunIds({});
    setTestStatus(null);
    if (!selectedRoutine) return;
    loadRuns(selectedRoutine.id);
    if (selectedTriggerType !== 'webhook') return;
    let cancelled = false;
    setCredLoading(true);
    void api
      .getAutomationWebhookCredential(agentId, selectedRoutine.id)
      .then((cred) => {
        if (!cancelled) {
          setWebhookCred(cred);
          const wid = cred?.webhookId || selectedRoutine.webhook?.id;
          if (wid && typeof api.getWebhookLogs === 'function') {
            void api
              .getWebhookLogs(wid)
              .then((logs) => {
                if (!cancelled) setWebhookLogs(Array.isArray(logs) ? logs : []);
              })
              .catch(() => undefined);
          }
        }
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
  }, [agentId, selectedRoutine?.id, selectedTriggerType, loadRuns]);

  const loadWebhookLogs = useCallback(async (webhookId: string) => {
    if (!webhookId || typeof api.getWebhookLogs !== 'function') return;
    setWebhookLogsLoading(true);
    try {
      const logs = await api.getWebhookLogs(webhookId);
      setWebhookLogs(Array.isArray(logs) ? logs : []);
    } catch {
      setWebhookLogs([]);
    } finally {
      setWebhookLogsLoading(false);
    }
  }, []);

  const handleTestWebhook = async (webhookId: string) => {
    if (!webhookId || testingWebhook) return;
    setTestingWebhook(true);
    setWebhookTestDelivery(null);
    setWebhookTestStatus(null);
    setWebhookTestError(null);
    try {
      const res = await api.testWebhook(webhookId);
      const status =
        typeof res?.delivery?.statusCode === 'number'
          ? res.delivery.statusCode
          : res?.ok
            ? 200
            : null;
      const delivery = res?.delivery ?? {
        ok: Boolean(res?.ok),
        ...(status !== null ? { statusCode: status } : {}),
      };
      setWebhookTestStatus(status);
      setWebhookTestDelivery(delivery);
      if (delivery.ok) {
        pushToast(bi('Webhook 测试投递成功', 'Webhook test delivered', lang), 'success');
      } else {
        pushToast(delivery.error || bi('Webhook 测试未通过', 'Webhook test failed', lang), 'warning');
      }
      await loadWebhookLogs(webhookId);
    } catch (err) {
      const status = err instanceof TransportError && err.status > 0 ? err.status : null;
      const msg = err instanceof Error ? err.message : bi('Webhook 测试失败', 'Webhook test failed', lang);
      setWebhookTestStatus(status);
      setWebhookTestError(msg);
      pushToast(msg, 'danger');
      await loadWebhookLogs(webhookId);
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleSerializedToggle = (routineId: string, nextEnabled: boolean) => {
    const previous = routines.find((r) => r.id === routineId)?.enabled ?? !nextEnabled;
    latestEnabledIntentRef.current.set(routineId, nextEnabled);
    setRoutines((prev) =>
      prev.map((r) => (r.id === routineId ? { ...r, enabled: nextEnabled } : r)),
    );

    const prevChain = toggleQueueRef.current.get(routineId) ?? Promise.resolve();
    const nextChain = prevChain
      .catch(() => undefined)
      .then(async () => {
        try {
          await api.setAgentAutomationEnabled(agentId, routineId, nextEnabled);
        } catch (err) {
          if (latestEnabledIntentRef.current.get(routineId) === nextEnabled) {
            setRoutines((prev) =>
              prev.map((r) => (r.id === routineId ? { ...r, enabled: previous } : r)),
            );
            pushToast(err instanceof Error ? err.message : bi('切换失败', 'Toggle failed', lang), 'danger');
          }
        }
      });
    toggleQueueRef.current.set(routineId, nextChain);
  };

  const handleTestRoutine = async (routineId: string) => {
    setTestingRun(true);
    setTestStatus(null);
    try {
      await api.runAgentAutomationNow(agentId, routineId);
      const okMsg = bi('测试运行已触发', 'Test run triggered', lang);
      setTestStatus({ ok: true, text: okMsg });
      pushToast(okMsg, 'success');
      loadRuns(routineId);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : bi('测试运行失败', 'Test run failed', lang);
      setTestStatus({ ok: false, text: errMsg });
      pushToast(errMsg, 'danger');
    } finally {
      setTestingRun(false);
    }
  };

  const handleConfirmDeleteRoutine = async () => {
    if (!selectedRoutine) return;
    setDeleting(true);
    try {
      await api.deleteAgentAutomation(agentId, selectedRoutine.id);
      setDeleteConfirmOpen(false);
      setSelectedId(null);
      load();
      pushToast(bi('已删除例行任务', 'Routine deleted', lang), 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('删除失败', 'Delete failed', lang), 'danger');
    } finally {
      setDeleting(false);
    }
  };

  const resolveGatewayFullUrl = (pathOrUrl: string): string => {
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    const base =
      activeAccount?.gatewayUrl?.replace(/\/+$/, '') ||
      (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.origin
        : 'http://192.168.31.169:18990');
    return `${base}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
  };

  const copyText = async (key: string, value: string, labelZh: string, labelEn: string) => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1500);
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
    setEventName('file.changed');
    setPrompt('');
  };

  const openEditForm = (routine: RoutineItem) => {
    setFormMode('edit');
    setEditingId(routine.id);
    setName(routine.name);
    setTriggerType(resolveRoutineTriggerType(routine));
    setCron(resolveRoutineCron(routine) || '0 9 * * *');
    if (routine.timeZone || routine.schedule?.timeZone) {
      setTimeZone(routine.timeZone || routine.schedule?.timeZone || timeZone);
    }
    setPrompt(routine.prompt);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        triggerType: triggerType as 'cron' | 'webhook' | 'event' | 'manual',
        ...(triggerType === 'cron' ? { cron: cron.trim() || '0 9 * * *', timeZone } : { cron: '' }),
        ...(triggerType === 'event' ? { eventTrigger: { event: eventName } } : {}),
        prompt: prompt.trim(),
        schedule:
          triggerType === 'webhook'
            ? { kind: 'webhook' as const }
            : triggerType === 'event'
              ? { kind: 'event' as const }
              : triggerType === 'manual'
                ? { kind: 'manual' as const }
                : { kind: 'cron' as const, cron: cron.trim() || '0 9 * * *', timeZone },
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

      {/* Trigger type toggle: 定时 / Webhook / 事件 / 手动 */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)]">
        <button
          type="button"
          data-testid="routine-trigger-cron"
          onClick={() => setTriggerType('cron')}
          className={`h-7 rounded-[7px] text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
            triggerType === 'cron'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <Clock className="w-3 h-3" />
          <span>{bi('定时', 'Cron', lang)}</span>
        </button>
        <button
          type="button"
          data-testid="routine-trigger-webhook"
          onClick={() => setTriggerType('webhook')}
          className={`h-7 rounded-[7px] text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
            triggerType === 'webhook'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <Globe className="w-3 h-3" />
          <span>Webhook</span>
        </button>
        <button
          type="button"
          data-testid="routine-trigger-event"
          onClick={() => setTriggerType('event')}
          className={`h-7 rounded-[7px] text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
            triggerType === 'event'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <span>{bi('事件', 'Event', lang)}</span>
        </button>
        <button
          type="button"
          data-testid="routine-trigger-manual"
          onClick={() => setTriggerType('manual')}
          className={`h-7 rounded-[7px] text-[11.5px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
            triggerType === 'manual'
              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
              : 'text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)]'
          }`}
        >
          <span>{bi('手动', 'Manual', lang)}</span>
        </button>
      </div>

      {triggerType === 'cron' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1">
            {CRON_VISUAL_PRESETS.map((preset) => (
              <button
                key={preset.cron}
                type="button"
                data-testid={`routine-cron-preset-${preset.cron}`}
                onClick={() => setCron(preset.cron)}
                className={`h-6 px-2 rounded-full text-[11px] font-medium cursor-pointer ${
                  cron === preset.cron
                    ? 'bg-[var(--rok-blue-accent)] text-white'
                    : 'bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)]'
                }`}
              >
                {bi(preset.labelZh, preset.labelEn, lang)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <input
              type="text"
              data-testid="routine-cron-input"
              value={cron}
              onChange={(e) => setCron(e.target.value)}
              placeholder="0 9 * * *"
              className="w-full h-9 px-3 rounded-lg bg-[var(--rok-bg-card)] text-[13px] font-mono outline-none"
            />
            <select
              data-testid="routine-tz-select"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[12px] outline-none"
            >
              {Array.from(new Set([timeZone, ...ROUTINE_TIMEZONES])).map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {triggerType === 'event' && (
        <select
          data-testid="routine-event-select"
          value={eventName}
          onChange={(e) => setEventName(e.target.value)}
          className="w-full h-9 px-3 rounded-lg bg-[var(--rok-bg-card)] text-[12.5px] outline-none"
        >
          <option value="file.changed">{bi('文件变更时 (file.changed)', 'On file change (file.changed)', lang)}</option>
          <option value="message.mentioned">{bi('被 @ 提及时 (message.mentioned)', 'On mention (message.mentioned)', lang)}</option>
          <option value="task.completed">{bi('后台任务完成时 (task.completed)', 'On task completion (task.completed)', lang)}</option>
        </select>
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
    const resolvedWebhookId = webhookCred?.webhookId || selectedRoutine.webhook?.id || '';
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
                        data-copied={copiedKey === 'wh-url' ? 'true' : 'false'}
                        onClick={() => void copyText('wh-url', fullUrl, '触发地址', 'URL')}
                        className={`h-6 px-1.5 rounded-md flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-all ${
                          copiedKey === 'wh-url'
                            ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)] font-semibold text-[11px]'
                            : 'hover:bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)]'
                        }`}
                        aria-label={bi('复制地址', 'Copy URL', lang)}
                      >
                        {copiedKey === 'wh-url' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>{bi('已复制 ✓', 'Copied ✓', lang)}</span>
                          </>
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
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
                      className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={showSecret ? bi('隐藏密钥', 'Hide secret', lang) : bi('显示密钥', 'Show secret', lang)}
                    >
                      {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {secretVal && (
                      <button
                        type="button"
                        data-testid="routine-webhook-copy-secret"
                        data-copied={copiedKey === 'wh-secret' ? 'true' : 'false'}
                        onClick={() => void copyText('wh-secret', secretVal, '密钥', 'secret')}
                        className={`h-6 px-1.5 rounded-md flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-all ${
                          copiedKey === 'wh-secret'
                            ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)] font-semibold text-[11px]'
                            : 'hover:bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)]'
                        }`}
                        aria-label={bi('复制密钥', 'Copy secret', lang)}
                      >
                        {copiedKey === 'wh-secret' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>{bi('已复制 ✓', 'Copied ✓', lang)}</span>
                          </>
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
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
                      className="w-6 h-6 rounded hover:bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)] flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={showHeader ? bi('隐藏标头', 'Hide header', lang) : bi('显示标头', 'Show header', lang)}
                    >
                      {showHeader ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    {headerVal && (
                      <button
                        type="button"
                        data-testid="routine-webhook-copy-header"
                        data-copied={copiedKey === 'wh-header' ? 'true' : 'false'}
                        onClick={() => void copyText('wh-header', headerVal, '标头', 'header')}
                        className={`h-6 px-1.5 rounded-md flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-all ${
                          copiedKey === 'wh-header'
                            ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)] font-semibold text-[11px]'
                            : 'hover:bg-[var(--rok-bg-card)] text-[var(--rok-text-secondary)]'
                        }`}
                        aria-label={bi('复制标头', 'Copy header', lang)}
                      >
                        {copiedKey === 'wh-header' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>{bi('已复制 ✓', 'Copied ✓', lang)}</span>
                          </>
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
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

                {resolvedWebhookId && (
                  <div className="pt-2 border-t border-[var(--rok-border-subtle)] space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="routine-webhook-test-btn"
                        disabled={testingWebhook}
                        onClick={() => void handleTestWebhook(resolvedWebhookId)}
                        className="h-7 px-3 rounded-full bg-[var(--rok-blue-accent)]/12 hover:bg-[var(--rok-blue-accent)]/20 text-[var(--rok-blue-accent)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {testingWebhook ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Play className="w-3 h-3" />
                        )}
                        <span>{bi('测试 Webhook', 'Test Webhook', lang)}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="routine-webhook-logs-toggle"
                        aria-expanded={webhookLogsOpen}
                        onClick={() => {
                          const next = !webhookLogsOpen;
                          setWebhookLogsOpen(next);
                          if (next) void loadWebhookLogs(resolvedWebhookId);
                        }}
                        className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[var(--rok-text-secondary)] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>
                          {bi('投递日志', 'Delivery Logs', lang)}
                          {webhookLogs.length > 0 ? ` (${webhookLogs.length})` : ''}
                        </span>
                        <ChevronDown
                          className={`w-3 h-3 transition-transform ${webhookLogsOpen ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>

                    {(webhookTestDelivery || webhookTestError) && (
                      <div
                        data-testid="routine-webhook-test-result"
                        className={`px-2.5 py-1.5 rounded-lg text-[11.5px] flex items-center justify-between gap-2 ${
                          webhookTestDelivery?.ok
                            ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                            : 'bg-[var(--rok-danger)]/12 text-[var(--rok-danger)]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono font-semibold shrink-0">
                            {webhookTestStatus !== null
                              ? `HTTP ${webhookTestStatus}`
                              : webhookTestDelivery?.ok
                                ? 'HTTP 200'
                                : 'ERR'}
                          </span>
                          <span className="truncate">
                            {webhookTestError ||
                              webhookTestDelivery?.error ||
                              (webhookTestDelivery?.ok
                                ? bi('投递成功', 'Delivered', lang)
                                : bi('投递失败', 'Failed', lang))}
                          </span>
                        </div>
                        {typeof webhookTestDelivery?.latencyMs === 'number' && (
                          <span className="font-mono text-[10.5px] shrink-0">
                            {webhookTestDelivery.latencyMs}ms
                          </span>
                        )}
                      </div>
                    )}

                    {webhookLogsOpen && (
                      <div
                        data-testid="routine-webhook-logs"
                        className="rounded-lg bg-[var(--rok-bg-surface-2)]/60 border border-[var(--rok-border-subtle)] divide-y divide-[var(--rok-border-subtle)] max-h-56 overflow-y-auto"
                      >
                        {webhookLogsLoading ? (
                          <div className="p-2.5 text-[11.5px] text-[var(--rok-text-muted)]">
                            {bi('加载日志…', 'Loading logs…', lang)}
                          </div>
                        ) : webhookLogs.length === 0 ? (
                          <div className="p-2.5 text-[11.5px] text-[var(--rok-text-muted)]">
                            {bi('暂无投递记录', 'No webhook deliveries yet', lang)}
                          </div>
                        ) : (
                          webhookLogs.map((log) => (
                            <div key={log.id} className="p-2 space-y-1 text-[11px]">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`px-1.5 py-0 rounded font-mono font-semibold ${
                                      log.ok
                                        ? 'bg-[var(--rok-success)]/15 text-[var(--rok-success)]'
                                        : 'bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
                                    }`}
                                  >
                                    {log.statusCode}
                                  </span>
                                  {typeof log.latencyMs === 'number' && (
                                    <span className="font-mono text-[var(--rok-text-muted)]">
                                      {log.latencyMs}ms
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10.5px] text-[var(--rok-text-muted)]">
                                  {formatListTime(log.receivedAtMs, lang)}
                                </span>
                              </div>
                              {log.error && (
                                <div className="text-[var(--rok-danger)] truncate">{log.error}</div>
                              )}
                              {log.payloadJson && (
                                <pre className="m-0 p-1.5 rounded bg-[var(--rok-bg-card)] text-[10px] font-mono text-[var(--rok-text-secondary)] overflow-x-auto max-h-16">
                                  {log.payloadJson.slice(0, 240)}
                                </pre>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {testStatus && (
          <div
            data-testid="routine-test-status"
            className={`px-3 py-2 rounded-[10px] text-xs font-medium ${
              testStatus.ok
                ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                : 'bg-[var(--rok-danger)]/12 text-[var(--rok-danger)]'
            }`}
          >
            {testStatus.text}
          </div>
        )}

        {/* Bottom action bar: 暂停 / 测试 / 编辑 / 删除 */}
        <div className="grid grid-cols-4 gap-1.5 pt-1">
          <button
            type="button"
            data-testid="routine-action-toggle"
            onClick={() => handleSerializedToggle(selectedRoutine.id, !selectedRoutine.enabled)}
            className="h-9 rounded-[12px] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            {selectedRoutine.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{selectedRoutine.enabled ? bi('暂停', 'Pause', lang) : bi('恢复', 'Resume', lang)}</span>
          </button>

          <button
            type="button"
            data-testid="routine-action-test"
            disabled={testingRun}
            onClick={() => void handleTestRoutine(selectedRoutine.id)}
            className="h-9 rounded-[12px] bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            {testingRun ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>{testingRun ? bi('运行中…', 'Running…', lang) : bi('测试', 'Test', lang)}</span>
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
            onClick={() => setDeleteConfirmOpen(true)}
            className="h-9 rounded-[12px] bg-[var(--rok-danger)]/10 hover:bg-[var(--rok-danger)]/20 text-[var(--rok-danger)] text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{bi('删除', 'Delete', lang)}</span>
          </button>
        </div>

        {/* Recent Runs History (limit 10, expandable rows) */}
        <div
          data-testid="routine-run-history"
          className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[var(--rok-text-muted)]">
              {bi('最近运行记录', 'Recent Runs', lang)} ({runs.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="routine-rerun-btn"
                disabled={rerunning}
                onClick={() => void handleRerun(selectedRoutine.id)}
                className="text-[11px] font-semibold text-[var(--rok-blue-accent)] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Play className="w-3 h-3" />
                <span>{bi('重跑', 'Rerun', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="routine-runs-refresh"
                onClick={() => loadRuns(selectedRoutine.id)}
                className="text-[11px] text-[var(--rok-text-secondary)] hover:text-[var(--rok-text-primary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${runsLoading ? 'animate-spin' : ''}`} />
                <span>{bi('刷新', 'Refresh', lang)}</span>
              </button>
            </div>
          </div>
          {runsLoading && runs.length === 0 ? (
            <div className="py-3 flex justify-center text-[var(--rok-text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : runs.length === 0 ? (
            <div className="py-2 text-xs text-[var(--rok-text-muted)]">
              {bi('暂无运行记录', 'No runs recorded yet', lang)}
            </div>
          ) : (
            <div data-testid="routine-runs-list" className="divide-y divide-[var(--rok-border-subtle)]">
              {runs.map((run) => {
                const expanded = Boolean(expandedRunIds[run.id]);
                const isOk = run.status === 'ok' || run.status === 'success';
                const isErr = run.status === 'error' || run.status === 'failed';
                const dur =
                  typeof run.durationMs === 'number'
                    ? run.durationMs >= 1000
                      ? `${(run.durationMs / 1000).toFixed(1)}s`
                      : `${run.durationMs}ms`
                    : '—';
                return (
                  <div key={run.id} data-testid={`routine-run-row-${run.id}`} className="py-2 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      data-testid={`routine-run-toggle-${run.id}`}
                      onClick={() =>
                        setExpandedRunIds((prev) => ({ ...prev, [run.id]: !prev[run.id] }))
                      }
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase shrink-0 ${
                            isOk
                              ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                              : isErr
                                ? 'bg-[var(--rok-danger)]/12 text-[var(--rok-danger)]'
                                : 'bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)]'
                          }`}
                        >
                          {run.status}
                        </span>
                        <span className="text-[11.5px] text-[var(--rok-text-secondary)] truncate">
                          {run.startedAtMs ? formatListTime(run.startedAtMs, lang) : run.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-mono text-[var(--rok-text-muted)]">
                        <span>{dur}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${
                            expanded ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </button>
                    {expanded && (
                      <div
                        data-testid={`routine-run-output-${run.id}`}
                        className="mt-2 p-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)]/70 text-[11.5px] font-mono whitespace-pre-wrap break-words text-[var(--rok-text-primary)]"
                      >
                        {run.error || run.output || run.summary || bi('无输出详情', 'No output recorded', lang)}
                      </div>
                    )}
                  </div>
                );
              })}
              {runsCursor && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    data-testid="routine-runs-load-more"
                    disabled={runsLoading}
                    onClick={() => loadRuns(selectedRoutine.id, runsCursor)}
                    className="h-7 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium cursor-pointer"
                  >
                    {bi('加载更多记录', 'Load more runs', lang)}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <Modal
          open={deleteConfirmOpen}
          onClose={() => !deleting && setDeleteConfirmOpen(false)}
          closeDisabled={deleting}
          title={bi('删除例行任务', 'Delete Routine', lang)}
          maxWidthClass="max-w-sm"
          testId="routine-delete-confirm-modal"
        >
          <div className="p-4 space-y-4">
            <p className="text-sm text-[var(--rok-text-secondary)] m-0">
              {bi(
                `确定要删除例行任务“${selectedRoutine.name}”吗？此操作无法撤销。`,
                `Delete routine "${selectedRoutine.name}"? This action cannot be undone.`,
                lang,
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                data-testid="routine-delete-cancel-btn"
                disabled={deleting}
                onClick={() => setDeleteConfirmOpen(false)}
                className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer"
              >
                {bi('取消', 'Cancel', lang)}
              </button>
              <button
                type="button"
                data-testid="routine-delete-confirm-btn"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteRoutine()}
                className="h-9 px-4 rounded-full bg-[var(--rok-danger)] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{bi('确认删除', 'Delete', lang)}</span>
              </button>
            </div>
          </div>
        </Modal>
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
                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <span
                      className={`text-[10.5px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
                        r.enabled
                          ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                          : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
                      }`}
                    >
                      {r.enabled ? bi('已启用', 'Active', lang) : bi('已暂停', 'Paused', lang)}
                    </span>
                    <RokBotSwitch
                      size="sm"
                      testId={`routine-row-switch-${r.id}`}
                      ariaLabel={r.name}
                      checked={r.enabled}
                      onChange={(checked) => handleSerializedToggle(r.id, checked)}
                    />
                  </div>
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
  const openLightbox = useUiStore((s) => s.openLightbox);
  const openStageItem = useUiStore((s) => s.openStageItem);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [canEdit, setCanEdit] = useState(true);
  const [kindTab, setKindTab] = useState<'all' | 'file' | 'doc' | 'canvas' | 'link' | 'page'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<'newest' | 'name' | 'size'>('newest');
  const [unifiedItems, setUnifiedItems] = useState<LibraryUnifiedItem[]>([]);
  const [links, setLinks] = useState<LibraryLink[]>([]);
  const [pages, setPages] = useState<LibraryPage[]>([]);
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [showNewLinkForm, setShowNewLinkForm] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageContent, setNewPageContent] = useState('');
  const [showNewPageForm, setShowNewPageForm] = useState(false);
  const [audioPreview, setAudioPreview] = useState<{ file: LibraryFile; src: string } | null>(null);
  const [docPreview, setDocPreview] = useState<LibraryFile | null>(null);
  const [openingName, setOpeningName] = useState<string | null>(null);

  const load = useCallback(() => {
    void api
      .listLibraryFiles(agentId)
      .then((res) => {
        setFiles(res.files ?? []);
        setTotalBytes(res.totalBytes ?? 0);
        setCanEdit(res.canEdit ?? true);
      })
      .catch(() => setFiles([]));

    if (typeof api.listUnifiedLibrary === 'function') {
      void api
        .listUnifiedLibrary({
          agentId,
          ...(kindTab !== 'all' ? { kind: kindTab } : {}),
          ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
          sort: sortMode,
        })
        .then((res) => setUnifiedItems(Array.isArray(res?.items) ? res.items : []))
        .catch(() => setUnifiedItems([]));
    }
    if ((kindTab === 'all' || kindTab === 'link') && typeof api.listLibraryLinks === 'function') {
      void api
        .listLibraryLinks({ agentId })
        .then((res) => setLinks(Array.isArray(res?.links) ? res.links : []))
        .catch(() => setLinks([]));
    }
    if ((kindTab === 'all' || kindTab === 'page') && typeof api.listLibraryPages === 'function') {
      void api
        .listLibraryPages({ agentId })
        .then((res) => setPages(Array.isArray(res?.pages) ? res.pages : []))
        .catch(() => setPages([]));
    }
  }, [agentId, kindTab, searchQuery, sortMode]);

  useEffect(() => {
    load();
  }, [load]);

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

  const handlePreviewFile = async (f: LibraryFile) => {
    const visual = resolveFileVisual(f.name, f.contentType);
    if (visual.category === 'image') {
      setOpeningName(f.name);
      try {
        const b64 = await api.downloadLibraryFileBase64(agentId, f.name);
        const mime = f.contentType || 'image/png';
        openLightbox([{ id: `lib-${f.name}`, name: f.name, src: `data:${mime};base64,${b64}` }], 0);
      } catch {
        pushToast(bi('图片加载失败', 'Image preview failed', lang), 'danger');
      } finally {
        setOpeningName(null);
      }
      return;
    }
    if (visual.category === 'audio') {
      setOpeningName(f.name);
      try {
        const b64 = await api.downloadLibraryFileBase64(agentId, f.name);
        const mime = f.contentType || 'audio/mpeg';
        setAudioPreview({ file: f, src: `data:${mime};base64,${b64}` });
      } catch {
        pushToast(bi('音频加载失败', 'Audio preview failed', lang), 'danger');
      } finally {
        setOpeningName(null);
      }
      return;
    }
    setDocPreview(f);
  };

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLinkUrl.trim()) return;
    try {
      await api.createLibraryLink({
        agentId,
        url: newLinkUrl.trim(),
        ...(newLinkTitle.trim() ? { title: newLinkTitle.trim() } : {}),
      });
      setNewLinkUrl('');
      setNewLinkTitle('');
      setShowNewLinkForm(false);
      load();
      pushToast(bi('已保存链接到资料库', 'Link saved to library', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save link failed', 'danger');
    }
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPageTitle.trim()) return;
    try {
      await api.createLibraryPage({
        agentId,
        title: newPageTitle.trim(),
        content: newPageContent,
      });
      setNewPageTitle('');
      setNewPageContent('');
      setShowNewPageForm(false);
      load();
      pushToast(bi('已创建知识页面', 'Library page created', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Create page failed', 'danger');
    }
  };

  const filteredFiles = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q ? files.filter((f) => f.name.toLowerCase().includes(q)) : [...files];
    if (sortMode === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortMode === 'size') list.sort((a, b) => b.sizeBytes - a.sizeBytes);
    else list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    return list;
  }, [files, searchQuery, sortMode]);

  return (
    <div data-testid="detail-library-tab" className="space-y-3">
      {/* Unified Library Hub Kind Tabs + Search + Sort */}
      <div className="flex items-center gap-1 flex-wrap">
        {(['all', 'file', 'doc', 'canvas', 'link', 'page'] as const).map((k) => (
          <button
            key={k}
            type="button"
            data-testid={`library-kind-tab-${k}`}
            onClick={() => setKindTab(k)}
            className={`h-7 px-2.5 rounded-full text-[11.5px] font-medium cursor-pointer ${
              kindTab === k
                ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)]'
            }`}
          >
            {k === 'all'
              ? bi('全部', 'All', lang)
              : k === 'file'
                ? bi('文件', 'Files', lang)
                : k === 'doc'
                  ? bi('文档', 'Docs', lang)
                  : k === 'canvas'
                    ? bi('画布', 'Canvas', lang)
                    : k === 'link'
                      ? bi('链接', 'Links', lang)
                      : bi('页面', 'Pages', lang)}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          data-testid="library-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={bi('搜索资料库…', 'Search library…', lang)}
          className="flex-1 min-w-0 h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] outline-none"
        />
        <select
          data-testid="library-sort-select"
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as 'newest' | 'name' | 'size')}
          className="h-8 px-2 rounded-full bg-[var(--rok-bg-surface-2)] text-[11.5px] outline-none"
        >
          <option value="newest">{bi('最新', 'Newest', lang)}</option>
          <option value="name">{bi('名称', 'Name', lang)}</option>
          <option value="size">{bi('大小', 'Size', lang)}</option>
        </select>
      </div>

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[12px] text-[var(--rok-text-muted)]">
          {bi(`共 ${files.length} 个文件 · ${formatBytes(totalBytes)}`, `${files.length} files · ${formatBytes(totalBytes)}`, lang)}
        </span>
        {canEdit && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="library-add-link-btn"
              onClick={() => setShowNewLinkForm((v) => !v)}
              className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium cursor-pointer"
            >
              + {bi('链接', 'Link', lang)}
            </button>
            <button
              type="button"
              data-testid="library-add-page-btn"
              onClick={() => setShowNewPageForm((v) => !v)}
              className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium cursor-pointer"
            >
              + {bi('页面', 'Page', lang)}
            </button>
            <label className="h-7 px-2.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
              <Upload className="w-3 h-3" />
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
          </div>
        )}
      </div>

      {showNewLinkForm && (
        <form
          data-testid="library-new-link-form"
          onSubmit={handleCreateLink}
          className="p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70 space-y-2"
        >
          <input
            type="url"
            required
            data-testid="library-link-url-input"
            value={newLinkUrl}
            onChange={(e) => setNewLinkUrl(e.target.value)}
            placeholder="https://example.com"
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[12px] outline-none"
          />
          <input
            type="text"
            data-testid="library-link-title-input"
            value={newLinkTitle}
            onChange={(e) => setNewLinkTitle(e.target.value)}
            placeholder={bi('标题（可选）', 'Title (optional)', lang)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[12px] outline-none"
          />
          <div className="flex justify-end gap-1.5">
            <button type="submit" data-testid="library-link-submit-btn" className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[11px] font-semibold cursor-pointer">
              {bi('保存链接', 'Save Link', lang)}
            </button>
          </div>
        </form>
      )}

      {showNewPageForm && (
        <form
          data-testid="library-new-page-form"
          onSubmit={handleCreatePage}
          className="p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70 space-y-2"
        >
          <input
            type="text"
            required
            data-testid="library-page-title-input"
            value={newPageTitle}
            onChange={(e) => setNewPageTitle(e.target.value)}
            placeholder={bi('页面标题', 'Page title', lang)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[12px] outline-none"
          />
          <textarea
            rows={3}
            data-testid="library-page-content-input"
            value={newPageContent}
            onChange={(e) => setNewPageContent(e.target.value)}
            placeholder={bi('Markdown 内容…', 'Markdown content…', lang)}
            className="w-full p-2 rounded-lg bg-[var(--rok-bg-card)] text-[12px] outline-none"
          />
          <div className="flex justify-end gap-1.5">
            <button type="submit" data-testid="library-page-submit-btn" className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[11px] font-semibold cursor-pointer">
              {bi('保存页面', 'Save Page', lang)}
            </button>
          </div>
        </form>
      )}

      {(kindTab === 'all' || kindTab === 'link') && links.length > 0 && (
        <div data-testid="library-links-list" className="space-y-1.5">
          {links.map((lk) => (
            <div
              key={lk.id}
              data-testid={`library-link-row-${lk.id}`}
              className="px-3 py-2 rounded-[12px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] flex items-center justify-between gap-2"
            >
              <a
                href={lk.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 text-[12.5px] font-medium text-[var(--rok-blue-accent)] truncate"
              >
                {lk.title || lk.url}
              </a>
              <button
                type="button"
                data-testid={`library-link-delete-${lk.id}`}
                onClick={() => void api.deleteLibraryLink(lk.id).then(load)}
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {(kindTab === 'all' || kindTab === 'page') && pages.length > 0 && (
        <div data-testid="library-pages-list" className="space-y-1.5">
          {pages.map((pg) => (
            <div
              key={pg.id}
              data-testid={`library-page-row-${pg.id}`}
              className="px-3 py-2 rounded-[12px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() =>
                  openStageItem({
                    id: `page-${pg.id}`,
                    kind: 'markdown',
                    title: pg.title,
                    content: pg.content,
                    agentId,
                  })
                }
                className="min-w-0 flex-1 text-left text-[12.5px] font-medium truncate cursor-pointer"
              >
                {pg.title}
              </button>
              <button
                type="button"
                data-testid={`library-page-delete-${pg.id}`}
                onClick={() => void api.deleteLibraryPage(pg.id).then(load)}
                className="w-6 h-6 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {kindTab !== 'all' && kindTab !== 'file' && kindTab !== 'link' && kindTab !== 'page' && (
        <div data-testid="library-unified-list" className="space-y-1.5">
          {unifiedItems.length === 0 ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--rok-text-muted)]">
              {bi('暂无该类型内容', 'No items for this category', lang)}
            </div>
          ) : (
            unifiedItems.map((it) => (
              <button
                key={it.id}
                type="button"
                data-testid={`library-unified-row-${it.id}`}
                onClick={() =>
                  openStageItem({
                    id: it.id,
                    kind: it.kind === 'canvas' ? 'canvas' : 'markdown',
                    title: it.title,
                    subtitle: it.subtitle,
                    url: it.url ?? undefined,
                    agentId,
                  })
                }
                className="w-full text-left px-3 py-2 rounded-[12px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] text-[12.5px] font-medium truncate cursor-pointer"
              >
                {it.title}
              </button>
            ))
          )}
        </div>
      )}

      {(kindTab === 'all' || kindTab === 'file') && (
        filteredFiles.length === 0 ? (
        <div className="py-6 text-center text-[13px] text-[var(--rok-text-muted)]">
          {bi('资料库暂无文件', 'Library is empty', lang)}
        </div>
      ) : (
        <div className="divide-y divide-[var(--rok-border-subtle)] border border-[var(--rok-border-subtle)] rounded-[14px] bg-[var(--rok-bg-card)] overflow-hidden">
          {filteredFiles.map((f) => {
            const visual = resolveFileVisual(f.name, f.contentType);
            const Icon = visual.Icon;
            const isOpening = openingName === f.name;
            return (
              <div
                key={f.name}
                data-testid={`library-file-row-${f.name}`}
                className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-[var(--rok-bg-surface-2)]/40 transition"
              >
                <button
                  type="button"
                  data-testid={`library-file-open-${f.name}`}
                  onClick={() => void handlePreviewFile(f)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    style={{
                      backgroundColor: `color-mix(in srgb, ${visual.color} 14%, transparent)`,
                      color: visual.color,
                    }}
                    className="w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0"
                  >
                    {isOpening ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium truncate">{f.name}</div>
                    <div className="text-[11.5px] text-[var(--rok-text-muted)]">
                      {formatBytes(f.sizeBytes)}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`library-file-preview-${f.name}`}
                    onClick={() => void handlePreviewFile(f)}
                    aria-label={bi('预览', 'Preview', lang)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid={`library-file-download-${f.name}`}
                    onClick={() => void handleDownload(f)}
                    aria-label={bi('下载', 'Download', lang)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {canEdit && (
                    <button
                      type="button"
                      data-testid={`library-file-delete-${f.name}`}
                      onClick={() => void api.deleteLibraryFile(agentId, f.name).then(load)}
                      aria-label={bi('删除', 'Delete', lang)}
                      className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {audioPreview && (
        <AudioNowPlayingModal
          open
          onClose={() => setAudioPreview(null)}
          src={audioPreview.src}
          name={audioPreview.file.name}
          lang={lang}
          onDownload={() => void handleDownload(audioPreview.file)}
        />
      )}

      {docPreview && (
        <DocumentPreviewModal
          open
          onClose={() => setDocPreview(null)}
          agentId={agentId}
          name={docPreview.name}
          mimeType={docPreview.contentType}
          streamUrl={api.transport.assetUrl(
            `/local/files/content?agentId=${encodeURIComponent(agentId)}&name=${encodeURIComponent(docPreview.name)}`,
          )}
          loadBase64={() => api.downloadLibraryFileBase64(agentId, docPreview.name)}
          lang={lang}
          onDownload={() => void handleDownload(docPreview)}
        />
      )}
    </div>
  );
};

export const ContextSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [ctx, setCtx] = useState<ContextOverviewItem | null>(null);
  const [compacting, setCompacting] = useState(false);

  const [memoryContent, setMemoryContent] = useState('');
  const [savedMemoryContent, setSavedMemoryContent] = useState('');
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  const load = useCallback(() => {
    void api.getContextDetail(agentId, true).then(setCtx).catch(() => setCtx(null));
  }, [agentId]);

  const loadMemory = useCallback(() => {
    setMemoryLoading(true);
    setMemoryError(null);
    void api
      .getAgentMemory(agentId)
      .then((res) => {
        setMemoryContent(res.content ?? '');
        setSavedMemoryContent(res.content ?? '');
      })
      .catch((err) => {
        setMemoryError(err instanceof Error ? err.message : bi('读取记忆失败', 'Failed to load memory', lang));
      })
      .finally(() => setMemoryLoading(false));
  }, [agentId, lang]);

  useEffect(() => {
    load();
    loadMemory();
  }, [load, loadMemory]);

  const handleSaveMemory = async () => {
    setMemorySaving(true);
    setMemoryError(null);
    try {
      const res = await api.updateAgentMemory(agentId, { content: memoryContent });
      const next = res.content ?? memoryContent;
      setMemoryContent(next);
      setSavedMemoryContent(next);
      pushToast(bi('Bot 记忆已保存', 'Bot memory saved', lang), 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : bi('保存记忆失败', 'Failed to save memory', lang);
      setMemoryError(msg);
      pushToast(msg, 'danger');
    } finally {
      setMemorySaving(false);
    }
  };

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
  const memoryDirty = memoryContent !== savedMemoryContent;

  return (
    <div data-testid="detail-context-tab" className="space-y-4">
      {/* Bot Memory Viewer / Editor */}
      <div
        data-testid="bot-memory-panel"
        className="p-3.5 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Brain className="w-4 h-4 text-[var(--rok-blue-accent)]" />
            <span>{bi('Bot 持久记忆', 'Bot Memory', lang)}</span>
            {memoryDirty && (
              <span className="text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--rok-warning)]/15 text-[var(--rok-warning)] font-medium">
                {bi('未保存', 'Unsaved', lang)}
              </span>
            )}
          </div>
          <button
            type="button"
            data-testid="bot-memory-reload-btn"
            disabled={memoryLoading}
            onClick={loadMemory}
            className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${memoryLoading ? 'animate-spin' : ''}`} />
            <span>{bi('刷新', 'Reload', lang)}</span>
          </button>
        </div>

        {memoryError && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[var(--rok-danger)]/10 text-[11.5px] text-[var(--rok-danger)]">
            {memoryError}
          </div>
        )}

        <textarea
          rows={6}
          data-testid="bot-memory-textarea"
          value={memoryContent}
          onChange={(e) => setMemoryContent(e.target.value)}
          disabled={memoryLoading}
          placeholder={
            memoryLoading
              ? bi('读取记忆中…', 'Loading memory…', lang)
              : bi('暂无记忆内容，可直接在此编辑并保存…', 'No memory recorded yet. Edit and save here…', lang)
          }
          className="w-full p-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[12.5px] font-mono leading-relaxed outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--rok-text-muted)] font-mono tabular-nums">
            {memoryContent.length} {bi('字符', 'chars', lang)}
          </span>
          <button
            type="button"
            data-testid="bot-memory-save-btn"
            disabled={memorySaving || memoryLoading || !memoryDirty}
            onClick={() => void handleSaveMemory()}
            className="h-8 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {memorySaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{memorySaving ? bi('保存中…', 'Saving…', lang) : bi('保存记忆', 'Save Memory', lang)}</span>
          </button>
        </div>
      </div>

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
  const [computers, setComputers] = useState<ComputerNodeInfo[]>([]);
  const [selectedComputerId, setSelectedComputerId] = useState<string>('default');
  const [awayPaused, setAwayPaused] = useState(false);
  const [clipboardText, setClipboardText] = useState('');

  useEffect(() => {
    void api
      .getComputers()
      .then((res) => {
        const list = Array.isArray(res?.computers) ? res.computers : [];
        setComputers(list);
        if (list[0]?.id) setSelectedComputerId(list[0].id);
      })
      .catch(() => setComputers([]));
  }, [agentId]);

  const handleSyncClipboardToComputer = async () => {
    if (!clipboardText.trim()) return;
    try {
      await api.sendComputerCuaCommand(agentId, 'clipboard_write', { text: clipboardText });
      pushToast(bi('已同步剪贴板到云电脑', 'Synced clipboard to Computer', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Clipboard sync failed', 'danger');
    }
  };

  const handleReadClipboardFromComputer = async () => {
    try {
      const res = await api.sendComputerCuaCommand(agentId, 'clipboard_read', {});
      const text = String((res as { text?: string; output?: string })?.text ?? (res as { output?: string })?.output ?? '');
      if (text) {
        setClipboardText(text);
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(text).catch(() => undefined);
        }
        pushToast(bi('已读取云电脑剪贴板', 'Pulled clipboard from Computer', lang), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Clipboard read failed', 'danger');
    }
  };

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

      {/* Multi-computer node switcher + Away-Pause + Bidirectional Clipboard */}
      {computers.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--rok-text-muted)]">{bi('主机节点', 'Node', lang)}</span>
          <select
            data-testid="computer-node-switcher"
            value={selectedComputerId}
            onChange={(e) => setSelectedComputerId(e.target.value)}
            className="h-7 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] outline-none"
          >
            {computers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label || c.hostname || c.id} ({c.platform})
              </option>
            ))}
          </select>
        </div>
      )}

      {awayPaused && (
        <div
          data-testid="computer-away-pause-banner"
          className="p-2.5 rounded-[12px] bg-amber-500/12 border border-amber-500/30 text-xs flex items-center justify-between gap-2"
        >
          <span>{bi('已开启离开暂停：自动操控已挂起', 'Away-Pause active: autonomous actions paused', lang)}</span>
          <button
            type="button"
            onClick={() => setAwayPaused(false)}
            className="h-6 px-2.5 rounded-full bg-amber-500 text-white font-semibold cursor-pointer"
          >
            {bi('恢复', 'Resume', lang)}
          </button>
        </div>
      )}

      <div
        data-testid="computer-clipboard-sync"
        className="p-2.5 rounded-[12px] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] space-y-2"
      >
        <div className="flex items-center justify-between text-[11.5px]">
          <span className="font-semibold text-[var(--rok-text-secondary)]">
            {bi('双向剪贴板同步', 'Bidirectional Clipboard Sync', lang)}
          </span>
          <button
            type="button"
            data-testid="computer-away-pause-btn"
            onClick={() => setAwayPaused((v) => !v)}
            className="text-[11px] font-medium text-[var(--rok-blue-accent)] cursor-pointer"
          >
            {awayPaused ? bi('取消离开暂停', 'Disable Away-Pause', lang) : bi('离开时暂停', 'Away-Pause', lang)}
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            data-testid="computer-clipboard-input"
            value={clipboardText}
            onChange={(e) => setClipboardText(e.target.value)}
            placeholder={bi('粘贴文本以发送到云电脑…', 'Clipboard text…', lang)}
            className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-[var(--rok-bg-surface-2)] text-[12px] outline-none"
          />
          <button
            type="button"
            data-testid="computer-clipboard-push-btn"
            onClick={() => void handleSyncClipboardToComputer()}
            className="h-7 px-2 rounded-lg bg-[var(--rok-bg-surface-2)] text-[11px] font-medium cursor-pointer"
          >
            {bi('发送', 'Push', lang)}
          </button>
          <button
            type="button"
            data-testid="computer-clipboard-pull-btn"
            onClick={() => void handleReadClipboardFromComputer()}
            className="h-7 px-2 rounded-lg bg-[var(--rok-bg-surface-2)] text-[11px] font-medium cursor-pointer"
          >
            {bi('拉取', 'Pull', lang)}
          </button>
        </div>
      </div>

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
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const pushToast = useUiStore((s) => s.pushToast);
  const taskProgressRevision = useUiStore((s) => s.taskProgressRevision);
  const [canvases, setCanvases] = useState<CanvasMetadata[]>([]);
  const [selectedCanvas, setSelectedCanvas] = useState<(CanvasMetadata & { html?: string }) | null>(null);
  const [selectedCanvasHtml, setSelectedCanvasHtml] = useState<string>('');
  const [copiedCanvasId, setCopiedCanvasId] = useState<string | null>(null);

  const loadSelectedFrame = useCallback((c: CanvasMetadata & { html?: string }) => {
    void api
      .getCanvas(c.id)
      .then(async (r) => {
        const nextCanvas = (r?.canvas ?? c) as CanvasMetadata & { html?: string };
        const inlineHtml = nextCanvas.html ?? (r as { html?: string })?.html;
        setSelectedCanvas(nextCanvas);
        if (typeof inlineHtml === 'string' && inlineHtml) {
          setSelectedCanvasHtml(inlineHtml);
        } else if (typeof api.getCanvasFrameHtml === 'function') {
          const frameHtml = await api.getCanvasFrameHtml(c.id).catch(() => '');
          setSelectedCanvasHtml(frameHtml);
        }
      })
      .catch(() => undefined);
  }, []);

  const load = useCallback(() => {
    void api
      .listCanvases(agentId)
      .then((r) => {
        const list = r.canvases ?? [];
        setCanvases(list);
      })
      .catch(() => setCanvases([]));
  }, [agentId]);

  useEffect(() => {
    load();
  }, [load, taskProgressRevision]);

  useEffect(() => {
    if (!selectedCanvas?.id || taskProgressRevision === 0) return;
    loadSelectedFrame(selectedCanvas);
  }, [taskProgressRevision, selectedCanvas?.id, loadSelectedFrame]);

  const openCanvas = (c: CanvasMetadata) => {
    setSelectedCanvas(c);
    setSelectedCanvasHtml('');
    loadSelectedFrame(c);
  };

  const resolvePublicCanvasUrl = (publicUrl: string): string => {
    if (/^https?:\/\//i.test(publicUrl)) return publicUrl;
    const base =
      activeAccount?.gatewayUrl?.replace(/\/+$/, '') ||
      (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.origin
        : '');
    return base ? `${base}${publicUrl.startsWith('/') ? publicUrl : `/${publicUrl}`}` : publicUrl;
  };

  const handleCopyPublicUrl = async (c: CanvasMetadata) => {
    if (!c.publicUrl) return;
    const fullUrl = resolvePublicCanvasUrl(c.publicUrl);
    try {
      await navigator.clipboard?.writeText(fullUrl);
      setCopiedCanvasId(c.id);
      setTimeout(() => setCopiedCanvasId((cur) => (cur === c.id ? null : cur)), 1500);
      pushToast(bi('已复制公开链接', 'Public URL copied', lang), 'success');
    } catch {
      pushToast(bi('复制失败', 'Copy failed', lang), 'danger');
    }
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
                {c.visibility === 'public' && c.publicUrl && (
                  <button
                    type="button"
                    data-testid="canvas-copy-public-url"
                    onClick={() => void handleCopyPublicUrl(c)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center cursor-pointer"
                    title={bi('复制公开链接', 'Copy Public Link', lang)}
                    aria-label={bi('复制公开链接', 'Copy Public Link', lang)}
                  >
                    {copiedCanvasId === c.id ? (
                      <Check className="w-3.5 h-3.5 text-[var(--rok-success)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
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
            data-testid="canvas-preview-iframe"
            title="Canvas Preview"
            sandbox="allow-scripts"
            srcDoc={selectedCanvasHtml || undefined}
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
