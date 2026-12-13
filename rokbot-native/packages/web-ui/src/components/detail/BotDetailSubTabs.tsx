import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Hand,
  HardDrive,
  History,
  Lock,
  Monitor,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  Undo2,
  Upload,
  Webhook,
} from 'lucide-react';
import type {
  AutomationSummary,
  BotToolPermissions,
  CanvasMetadata,
  ForeverBoxStatusResponse,
  InstalledConnector,
  LibraryFile,
  ToolPermissionLevel,
  WorkflowSummary,
} from '@rokbot/protocol';
import { bi, formatBytes, formatListTime } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import {
  api,
  type ContextOverviewItem,
  type WebhookDeliveryLog,
  type WebhookRecord,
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

export const RoutinesSubTab: React.FC<{ agentId: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const pushToast = useUiStore((s) => s.pushToast);
  const [automations, setAutomations] = useState<AutomationSummary[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [cron, setCron] = useState('0 9 * * *');
  const [prompt, setPrompt] = useState('');

  const load = () => {
    void api.getAgentAutomations(agentId).then(setAutomations).catch(() => setAutomations([]));
    void api.getAgentWorkflows(agentId).then(setWorkflows).catch(() => setWorkflows([]));
  };

  useEffect(load, [agentId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    try {
      await api.createAgentAutomation(agentId, {
        name: name.trim(),
        cron: cron.trim() || '0 9 * * *',
        prompt: prompt.trim(),
        enabled: true,
      });
      setName('');
      setPrompt('');
      setCreating(false);
      load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed', 'danger');
    }
  };

  return (
    <div data-testid="detail-routines-tab" className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[12px] font-medium text-[var(--rok-text-muted)]">
          {bi('定时任务', 'Automations', lang)}
        </h3>
        <button
          type="button"
          onClick={() => setCreating((c) => !c)}
          className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[12px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{bi('新建', 'New', lang)}</span>
        </button>
      </div>

      {creating && (
        <form
          onSubmit={handleCreate}
          className="p-3 rounded-[14px] bg-[var(--rok-bg-surface-2)] space-y-2"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bi('任务名称', 'Name', lang)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[13px] outline-none"
          />
          <input
            type="text"
            value={cron}
            onChange={(e) => setCron(e.target.value)}
            placeholder="0 9 * * *"
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[13px] font-mono outline-none"
          />
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={bi('执行提示词…', 'Prompt…', lang)}
            className="w-full p-2.5 rounded-lg bg-[var(--rok-bg-card)] text-[13px] outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-7 px-3 rounded-full text-xs"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold"
            >
              {bi('保存', 'Save', lang)}
            </button>
          </div>
        </form>
      )}

      {automations.length === 0 ? (
        <div className="text-[13px] text-[var(--rok-text-muted)] py-2">
          {bi('暂无定时任务', 'No automations yet', lang)}
        </div>
      ) : (
        <div className="space-y-2">
          {automations.map((a) => (
            <div
              key={a.id}
              className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[13.5px] truncate">{a.name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void api.runAgentAutomationNow(agentId, a.id).then(() =>
                        pushToast(bi('已触发运行', 'Triggered', lang), 'success'),
                      )
                    }
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center"
                    title={bi('立即运行', 'Run now', lang)}
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                  <RokBotSwitch
                    size="sm"
                    checked={a.enabled}
                    onChange={(checked) =>
                      void api
                        .setAgentAutomationEnabled(agentId, a.id, checked)
                        .then(load)
                    }
                  />
                  <button
                    type="button"
                    onClick={() => void api.deleteAgentAutomation(agentId, a.id).then(load)}
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-[11.5px] font-mono text-[var(--rok-text-muted)]">{a.cron}</div>
              <p className="text-[12.5px] text-[var(--rok-text-secondary)] line-clamp-2">
                {a.prompt}
              </p>
            </div>
          ))}
        </div>
      )}

      <div className="pt-2">
        <h3 className="text-[12px] font-medium text-[var(--rok-text-muted)] mb-2">
          {bi('技能与工作流', 'Skills & Workflows', lang)}
        </h3>
        {workflows.length === 0 ? (
          <div className="text-[13px] text-[var(--rok-text-muted)]">
            {bi('暂无已绑定技能', 'No workflows bound', lang)}
          </div>
        ) : (
          <div className="space-y-1.5">
            {workflows.map((w) => (
              <div
                key={w.id}
                className="px-3 py-2 rounded-[12px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] flex items-center justify-between text-[13.5px]"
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

const WEBHOOK_EVENTS = [
  'message.created',
  'reply.completed',
  'approval.requested',
  'task.completed',
] as const;

export const WebhookSubTab: React.FC<{ agentId?: string }> = ({ agentId }) => {
  const lang = useSessionStore((s) => s.lang);
  const activeAccount = useSessionStore((s) => s.activeAccount);
  const agents = useRosterStore((s) => s.agents);
  const pushToast = useUiStore((s) => s.pushToast);

  const [webhooks, setWebhooks] = useState<WebhookRecord[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [direction, setDirection] = useState<'inbound' | 'outbound' | 'both'>('both');
  const [targetUrl, setTargetUrl] = useState('');
  const [selectedAgentId, setSelectedAgentId] = useState<string>(agentId ?? '');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([...WEBHOOK_EVENTS]);
  const [saving, setSaving] = useState(false);
  const [revealedSecret, setRevealedSecret] = useState<{
    id: string;
    name: string;
    secret: string;
    inboundUrl: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [openLogsId, setOpenLogsId] = useState<string | null>(null);
  const [logsById, setLogsById] = useState<Record<string, WebhookDeliveryLog[]>>({});
  const [testingId, setTestingId] = useState<string | null>(null);

  const load = useCallback(() => {
    void api
      .listWebhooks(agentId)
      .then(setWebhooks)
      .catch(() => setWebhooks([]));
  }, [agentId]);

  useEffect(() => {
    load();
  }, [load]);

  const resolveInboundFullUrl = (inboundPath: string): string => {
    const base =
      activeAccount?.gatewayUrl?.replace(/\/+$/, '') ||
      (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
        ? window.location.origin
        : 'http://127.0.0.1:18081');
    return `${base}${inboundPath.startsWith('/') ? inboundPath : `/${inboundPath}`}`;
  };

  const copyText = async (key: string, text: string, labelZh: string, labelEn: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
      pushToast(bi(`已复制${labelZh}`, `Copied ${labelEn}`, lang), 'success');
    } catch {
      pushToast(bi('无法访问剪贴板', 'Clipboard unavailable', lang), 'warning');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const targetAgent = agentId ?? (selectedAgentId || null);
      const res = await api.createWebhook({
        name: name.trim(),
        ...(targetAgent ? { agentId: targetAgent } : {}),
        direction,
        ...(direction !== 'inbound' && targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
        events: selectedEvents.length > 0 ? selectedEvents : [...WEBHOOK_EVENTS],
        enabled: true,
      });
      setRevealedSecret({
        id: res.id,
        name: res.webhook.name,
        secret: res.secret,
        inboundUrl: res.webhook.inboundUrl,
      });
      setName('');
      setTargetUrl('');
      setCreating(false);
      load();
      pushToast(bi('Webhook 已创建', 'Webhook created', lang), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('创建失败', 'Create failed', lang), 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (wh: WebhookRecord) => {
    setTestingId(wh.id);
    try {
      const res = await api.testWebhook(wh.id);
      pushToast(
        res.ok
          ? bi(`测试成功 (${res.delivery?.statusCode ?? 200})`, `Test OK (${res.delivery?.statusCode ?? 200})`, lang)
          : res.delivery?.error || bi('测试投递失败', 'Test delivery failed', lang),
        res.ok ? 'success' : 'danger',
      );
      load();
      if (openLogsId === wh.id) {
        const logs = await api.getWebhookLogs(wh.id).catch(() => []);
        setLogsById((prev) => ({ ...prev, [wh.id]: logs }));
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('测试失败', 'Test failed', lang), 'danger');
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleLogs = async (webhookId: string) => {
    if (openLogsId === webhookId) {
      setOpenLogsId(null);
      return;
    }
    setOpenLogsId(webhookId);
    const logs = await api.getWebhookLogs(webhookId).catch(() => []);
    setLogsById((prev) => ({ ...prev, [webhookId]: logs }));
  };

  return (
    <div data-testid="detail-webhook-tab" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--rok-text-muted)]">
          <Webhook className="w-3.5 h-3.5" />
          <span>
            {bi('Webhook 自动化触发与回调', 'Webhooks (Inbound & Outbound HMAC)', lang)} ({webhooks.length})
          </span>
        </div>
        <button
          type="button"
          data-testid="webhook-create-toggle-btn"
          onClick={() => setCreating((c) => !c)}
          className="h-7 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{bi('新建', 'New', lang)}</span>
        </button>
      </div>

      {revealedSecret && (
        <div
          data-testid="webhook-secret-once-banner"
          className="p-3.5 rounded-[14px] bg-[var(--rok-blue-accent)]/8 border border-[var(--rok-blue-accent)]/30 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[var(--rok-blue-accent)]">
              {bi(`「${revealedSecret.name}」HMAC 签名密钥（仅显示一次）`, `HMAC Secret for "${revealedSecret.name}" (shown once)`, lang)}
            </span>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-[11px] text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
            >
              {bi('关闭', 'Dismiss', lang)}
            </button>
          </div>
          <div className="flex items-center gap-2 bg-[var(--rok-bg-card)] px-2.5 py-1.5 rounded-lg border border-[var(--rok-border-subtle)]">
            <code className="flex-1 font-mono text-[11px] break-all">{revealedSecret.secret}</code>
            <button
              type="button"
              data-testid="webhook-copy-secret-btn"
              onClick={() =>
                void copyText('secret', revealedSecret.secret, ' HMAC 密钥', 'HMAC secret')
              }
              className="h-6 px-2 rounded bg-[var(--rok-bg-surface-2)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copiedKey === 'secret' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{bi('复制', 'Copy', lang)}</span>
            </button>
          </div>
        </div>
      )}

      {creating && (
        <form
          data-testid="webhook-create-form"
          onSubmit={handleCreate}
          className="p-3.5 rounded-[14px] bg-[var(--rok-bg-surface-2)]/70 border border-[var(--rok-border-subtle)] space-y-2.5"
        >
          <input
            type="text"
            required
            data-testid="webhook-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bi('Webhook 名称，如 CI 构建通知', 'Webhook name', lang)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-xs outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              data-testid="webhook-direction-select"
              value={direction}
              onChange={(e) => setDirection(e.target.value as typeof direction)}
              className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-xs outline-none"
            >
              <option value="both">{bi('双向 (Inbound + Outbound)', 'Both (Inbound & Outbound)', lang)}</option>
              <option value="inbound">{bi('仅入站触发 (Inbound)', 'Inbound only', lang)}</option>
              <option value="outbound">{bi('仅出站推送 (Outbound)', 'Outbound only', lang)}</option>
            </select>

            {!agentId && (
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-xs outline-none"
              >
                <option value="">{bi('全局 Webhook (不绑定 Bot)', 'Global Webhook', lang)}</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {direction !== 'inbound' && (
            <input
              type="url"
              required={direction === 'outbound'}
              data-testid="webhook-target-url-input"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://hooks.example.com/rokbot"
              className="w-full h-8 px-2.5 rounded-lg bg-[var(--rok-bg-card)] text-xs font-mono outline-none"
            />
          )}

          <div className="flex flex-wrap gap-1.5">
            {WEBHOOK_EVENTS.map((ev) => {
              const active = selectedEvents.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() =>
                    setSelectedEvents((prev) =>
                      prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
                    )
                  }
                  className={`h-6 px-2 rounded-full text-[10.5px] font-mono cursor-pointer transition ${
                    active
                      ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                      : 'bg-[var(--rok-bg-card)] text-[var(--rok-text-muted)]'
                  }`}
                >
                  {ev}
                </button>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-7 px-3 rounded-full bg-[var(--rok-bg-card)] text-xs cursor-pointer"
            >
              {bi('取消', 'Cancel', lang)}
            </button>
            <button
              type="submit"
              data-testid="webhook-create-submit-btn"
              disabled={saving || !name.trim()}
              className="h-7 px-3.5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {saving ? bi('创建中…', 'Creating…', lang) : bi('创建', 'Create', lang)}
            </button>
          </div>
        </form>
      )}

      {webhooks.length === 0 ? (
        <div className="p-4 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-center text-xs text-[var(--rok-text-muted)]">
          {bi('暂无 Webhook 配置，点击「新建」创建入站或出站签名 Webhook。', 'No webhooks yet. Click New to create an inbound/outbound HMAC webhook.', lang)}
        </div>
      ) : (
        <div className="space-y-2">
          {webhooks.map((wh) => {
            const fullInboundUrl = resolveInboundFullUrl(wh.inboundUrl);
            const logs = logsById[wh.id] ?? [];
            const logsOpen = openLogsId === wh.id;
            return (
              <div
                key={wh.id}
                data-testid={`webhook-card-${wh.id}`}
                className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[13.5px] font-semibold truncate">{wh.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-secondary)] font-mono">
                        {wh.direction}
                      </span>
                      {wh.lastStatus !== null && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                            wh.lastStatus >= 200 && wh.lastStatus < 300
                              ? 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
                              : 'bg-[var(--rok-danger)]/12 text-[var(--rok-danger)]'
                          }`}
                        >
                          HTTP {wh.lastStatus}
                        </span>
                      )}
                    </div>
                    {wh.targetUrl && (
                      <div className="text-[11px] font-mono text-[var(--rok-text-muted)] truncate mt-0.5">
                        → {wh.targetUrl}
                      </div>
                    )}
                  </div>
                  <RokBotSwitch
                    size="sm"
                    testId={`webhook-toggle-${wh.id}`}
                    checked={wh.enabled}
                    onChange={(checked) =>
                      void api.updateWebhook(wh.id, { enabled: checked }).then(() => load())
                    }
                  />
                </div>

                {(wh.direction === 'inbound' || wh.direction === 'both') && (
                  <div className="flex items-center gap-1.5 bg-[var(--rok-bg-surface-2)]/60 px-2.5 py-1.5 rounded-lg text-[11px]">
                    <span className="text-[var(--rok-text-muted)] shrink-0">Inbound:</span>
                    <code className="flex-1 font-mono truncate">{wh.inboundUrl}</code>
                    <button
                      type="button"
                      data-testid={`webhook-copy-url-${wh.id}`}
                      onClick={() => void copyText(`url-${wh.id}`, fullInboundUrl, '触发地址', 'trigger URL')}
                      className="h-6 px-2 rounded bg-[var(--rok-bg-card)] border border-[var(--rok-border-subtle)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedKey === `url-${wh.id}` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{bi('复制 URL', 'Copy URL', lang)}</span>
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`webhook-test-${wh.id}`}
                      disabled={testingId === wh.id}
                      onClick={() => void handleTest(wh)}
                      className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      <span>{testingId === wh.id ? '…' : bi('测试', 'Test', lang)}</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`webhook-logs-btn-${wh.id}`}
                      onClick={() => void handleToggleLogs(wh.id)}
                      className="h-7 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <History className="w-3 h-3" />
                      <span>{bi('日志', 'Logs', lang)}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid={`webhook-delete-${wh.id}`}
                    onClick={() =>
                      void api.deleteWebhook(wh.id).then(() => {
                        load();
                        pushToast(bi('已删除 Webhook', 'Webhook deleted', lang), 'info');
                      })
                    }
                    className="w-7 h-7 rounded-full hover:bg-[var(--rok-danger)]/10 text-[var(--rok-danger)] flex items-center justify-center cursor-pointer"
                    aria-label={bi('删除', 'Delete', lang)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {logsOpen && (
                  <div
                    data-testid={`webhook-logs-panel-${wh.id}`}
                    className="pt-2 border-t border-[var(--rok-border-subtle)] space-y-1.5 max-h-44 overflow-y-auto"
                  >
                    {logs.length === 0 ? (
                      <div className="text-[11px] text-[var(--rok-text-muted)] py-2 text-center">
                        {bi('暂无投递日志', 'No delivery logs yet', lang)}
                      </div>
                    ) : (
                      logs.map((log) => (
                        <div
                          key={log.id}
                          className="p-2 rounded-lg bg-[var(--rok-bg-surface-2)]/50 text-[11px] space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 font-mono font-semibold">
                              <span className={log.ok ? 'text-[var(--rok-success)]' : 'text-[var(--rok-danger)]'}>
                                {log.statusCode}
                              </span>
                              {log.latencyMs !== null && (
                                <span className="text-[var(--rok-text-muted)]">{log.latencyMs}ms</span>
                              )}
                              {log.signatureValid !== null && (
                                <span className="text-[10px] px-1 rounded bg-[var(--rok-bg-card)]">
                                  HMAC:{log.signatureValid ? '✓' : '✗'}
                                </span>
                              )}
                            </span>
                            <span className="text-[10px] text-[var(--rok-text-muted)]">
                              {formatListTime(log.receivedAtMs, lang)}
                            </span>
                          </div>
                          {log.error && <div className="text-[var(--rok-danger)]">{log.error}</div>}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
