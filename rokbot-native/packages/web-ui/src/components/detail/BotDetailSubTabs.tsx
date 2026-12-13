import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Globe,
  HardDrive,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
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
  WorkflowSummary,
} from '@rokbot/protocol';
import { bi, formatBytes } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api, type ContextOverviewItem } from '@/transport';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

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
        <h3 className="text-[13px] font-bold text-[var(--rok-text-secondary)] uppercase">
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
              className="p-3 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-1.5"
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
        <h3 className="text-[13px] font-bold text-[var(--rok-text-secondary)] uppercase mb-2">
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
                className="px-3 py-2 rounded-[12px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between text-[13.5px]"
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
        <div className="divide-y divide-[var(--rok-border)] border border-[var(--rok-border)] rounded-[14px] bg-[var(--rok-bg-card)]">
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
      <div className="p-3.5 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2.5">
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
        <div className="p-3.5 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] space-y-2">
          <div className="text-[12px] font-bold text-[var(--rok-text-secondary)] uppercase">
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
  const pushToast = useUiStore((s) => s.pushToast);
  const [box, setBox] = useState<ForeverBoxStatusResponse | null>(null);
  const [vncSrc, setVncSrc] = useState<string>('');
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const vncContainerRef = useRef<HTMLDivElement | null>(null);

  const loadStatus = useCallback(() => {
    setRefreshing(true);
    void api
      .getForeverBoxStatus(agentId)
      .then((res) => setBox(res))
      .catch(() => setBox(null))
      .finally(() => setRefreshing(false));
  }, [agentId]);

  useEffect(() => {
    setBox(null);
    setVncSrc('');
    loadStatus();
  }, [agentId, loadStatus]);

  useEffect(() => {
    let cancelled = false;
    const rawUrl = box?.state === 'running' ? box.vncUrl : null;
    if (!rawUrl) {
      setVncSrc('');
      return () => {
        cancelled = true;
      };
    }

    const resolvePromise = api.transport.resolveVncUrl
      ? api.transport.resolveVncUrl(rawUrl)
      : Promise.resolve(api.transport.assetUrl(rawUrl));

    void resolvePromise
      .then((resolved) => {
        if (!cancelled) setVncSrc(resolved || '');
      })
      .catch(() => {
        if (!cancelled) setVncSrc(api.transport.assetUrl(rawUrl));
      });

    return () => {
      cancelled = true;
    };
  }, [box?.state, box?.vncUrl]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === vncContainerRef.current));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleStart = async () => {
    setStarting(true);
    try {
      const res = await api.ensureForeverBox(agentId);
      setBox(res);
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
      loadStatus();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to hand back computer', 'danger');
    }
  };

  const handlePopOut = () => {
    if (!vncSrc) return;
    window.open(vncSrc, '_blank', 'noopener,noreferrer');
  };

  const handleToggleFullscreen = async () => {
    const el = vncContainerRef.current;
    if (!el || typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen?.();
      } else {
        await el.requestFullscreen?.();
      }
    } catch {
      // ignore if fullscreen is unsupported
    }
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
        <div className="flex items-center gap-1.5 shrink-0">
          {isLiveVnc && (
            <>
              <button
                type="button"
                data-testid="computer-popout-btn"
                onClick={handlePopOut}
                title={bi('在新窗口打开', 'Open in new window', lang)}
                aria-label={bi('在新窗口打开', 'Open in new window', lang)}
                className="h-8 px-2.5 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{bi('在新窗口打开', 'Pop out', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="computer-fullscreen-btn"
                onClick={() => void handleToggleFullscreen()}
                title={isFullscreen ? bi('退出全屏', 'Exit fullscreen', lang) : bi('全屏', 'Fullscreen', lang)}
                aria-label={isFullscreen ? bi('退出全屏', 'Exit fullscreen', lang) : bi('全屏', 'Fullscreen', lang)}
                className="w-8 h-8 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] flex items-center justify-center cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="computer-refresh-btn"
            onClick={loadStatus}
            className="w-8 h-8 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] flex items-center justify-center cursor-pointer"
            aria-label="Refresh"
            title={bi('刷新状态', 'Refresh status', lang)}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          {isRunning ? (
            <button
              type="button"
              data-testid="computer-handback-btn"
              onClick={() => void handleHandBack()}
              className="h-8 px-3 rounded-full bg-[var(--rok-bg-surface-2)] hover:bg-[var(--rok-border)] text-[12px] font-semibold cursor-pointer"
            >
              {bi('交还控制权', 'Hand back', lang)}
            </button>
          ) : (
            <button
              type="button"
              data-testid="computer-open-vnc-btn"
              disabled={starting}
              onClick={() => void handleStart()}
              className="h-8 px-3 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {starting ? bi('启动中…', 'Starting…', lang) : bi('连接桌面', 'Open VNC', lang)}
            </button>
          )}
        </div>
      </div>

      {isLiveVnc ? (
        <div
          ref={vncContainerRef}
          className="rounded-[14px] overflow-hidden border border-[var(--rok-border)] bg-black aspect-[16/10] min-h-[340px]"
        >
          <iframe
            data-testid="novnc-iframe"
            title="Bot Computer VNC"
            src={vncSrc}
            className="w-full h-full border-0"
            allow="clipboard-read; clipboard-write"
          />
        </div>
      ) : (
        <div
          data-testid="computer-launch-card"
          className="p-6 rounded-[14px] border border-dashed border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-center space-y-3"
        >
          <Monitor className="w-8 h-8 mx-auto text-[var(--rok-text-muted)] opacity-60" />
          <p className="text-[13px] text-[var(--rok-text-muted)]">
            {box?.state === 'starting'
              ? bi('云端桌面正在启动，请稍候或点击刷新…', 'Cloud desktop is starting, please wait or refresh…', lang)
              : box?.state === 'stopped'
                ? bi('云端桌面已休眠，点击「连接桌面」立即唤醒并接入实时画面', 'Desktop is stopped. Click "Open VNC" to wake and connect.', lang)
                : bi('点击「连接桌面」启动或接入 Bot 的实时图形桌面', 'Click "Open VNC" to view and control the Bot computer', lang)}
          </p>
          <button
            type="button"
            data-testid="computer-open-vnc-card-btn"
            disabled={starting}
            onClick={() => void handleStart()}
            className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {starting ? bi('启动中…', 'Starting…', lang) : bi('连接桌面', 'Open VNC', lang)}
          </button>
        </div>
      )}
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
    <div data-testid="detail-canvas-tab" className="space-y-3">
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
