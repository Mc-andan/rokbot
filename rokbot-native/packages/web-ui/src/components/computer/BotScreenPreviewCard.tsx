import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Monitor, Play } from 'lucide-react';
import type { ForeverBoxStatusResponse } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { pickWindowVncUrl, resolveBoxVncBaseUrl, withVncQueryParams } from './vnc-helpers';

export interface BotScreenPreviewCardProps {
  agentId: string;
  agentName: string;
  compact?: boolean;
  onStatusChange?: (box: ForeverBoxStatusResponse | null, resolvedBaseUrl: string) => void;
}

/**
 * Borderless live VNC screen preview card matching RokBot's right-panel
 * "{agentName} 的屏幕" monitor card, launching or expanding into CloudComputerModal.
 */
export const BotScreenPreviewCard: React.FC<BotScreenPreviewCardProps> = ({
  agentId,
  agentName,
  compact = false,
  onStatusChange,
}) => {
  const lang = useSessionStore((s) => s.lang);
  const openComputerModal = useUiStore((s) => s.openComputerModal);
  const pushToast = useUiStore((s) => s.pushToast);
  const bumpForeverBoxRevision = useUiStore((s) => s.bumpForeverBoxRevision);
  const boxRevision = useUiStore((s) => s.foreverBoxRevisionByAgent[agentId] ?? 0);

  const [box, setBox] = useState<ForeverBoxStatusResponse | null>(null);
  const [resolvedBaseUrl, setResolvedBaseUrl] = useState('');
  const [starting, setStarting] = useState(false);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const ignoreRevisionCountRef = useRef(0);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await api.getForeverBoxStatus(agentId);
      setBox(res);
    } catch {
      setBox(null);
    }
  }, [agentId]);

  useEffect(() => {
    setBox(null);
    setResolvedBaseUrl('');
    void fetchStatus();
  }, [agentId, fetchStatus]);

  useEffect(() => {
    if (boxRevision === 0) return;
    if (ignoreRevisionCountRef.current > 0) {
      ignoreRevisionCountRef.current -= 1;
      return;
    }
    void fetchStatus();
  }, [boxRevision, fetchStatus]);

  useEffect(() => {
    if (box?.state !== 'starting') return;
    const timer = setInterval(() => {
      void fetchStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [box?.state, fetchStatus]);

  const rawVncUrl = pickWindowVncUrl(box);

  useEffect(() => {
    let cancelled = false;
    if (!rawVncUrl) {
      setResolvedBaseUrl('');
      onStatusChangeRef.current?.(box, '');
      return () => {
        cancelled = true;
      };
    }

    void resolveBoxVncBaseUrl(rawVncUrl).then((resolved) => {
      if (cancelled) return;
      setResolvedBaseUrl(resolved);
      onStatusChangeRef.current?.(box, resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [rawVncUrl, box]);

  const previewVncSrc = useMemo(() => {
    if (!resolvedBaseUrl) return '';
    return withVncQueryParams(resolvedBaseUrl, {
      resize: 'scale',
      autoconnect: 'true',
      view_only: 'true',
    });
  }, [resolvedBaseUrl]);

  const handleStart = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setStarting(true);
    try {
      const res = await api.ensureForeverBox(agentId);
      setBox(res);
      ignoreRevisionCountRef.current += 1;
      bumpForeverBoxRevision(agentId);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('启动云电脑失败', 'Failed to start cloud computer', lang),
        'danger',
      );
    } finally {
      setStarting(false);
    }
  };

  const handleOpenModal = () => {
    openComputerModal(agentId, { initialInteractive: false });
  };

  const isRunningLive = box?.state === 'running' && Boolean(previewVncSrc);
  const isStarting = starting || box?.state === 'starting';

  return (
    <div data-testid="bot-screen-preview-card" className={compact ? 'w-full' : 'w-full space-y-1.5'}>
      {isRunningLive ? (
        <div
          role="button"
          tabIndex={0}
          data-testid="computer-preview-frame"
          aria-label={bi(`打开 ${agentName} 的云电脑`, `Open ${agentName}'s cloud computer`, lang)}
          onClick={handleOpenModal}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenModal();
            }
          }}
          className="aspect-[16/10] w-full rounded-[14px] bg-[#0B1120] border border-[var(--rok-border-subtle)] overflow-hidden relative group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rok-blue-accent)]"
        >
          <iframe
            data-testid="computer-preview-iframe"
            title={bi(`${agentName} 的屏幕`, `${agentName}'s Screen`, lang)}
            src={previewVncSrc}
            className="w-full h-full border-0 pointer-events-none select-none"
          />

          <span
            data-testid="computer-preview-live-badge"
            className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-xs border border-white/10 text-[10.5px] font-medium text-emerald-300 flex items-center gap-1 pointer-events-none"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>{bi('运行中', 'Running', lang)}</span>
          </span>

          <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
            <span className="px-3 py-1.5 rounded-full bg-white/15 border border-white/25 text-white text-[12px] font-semibold shadow-sm">
              {bi('点击放大并控制', 'Click to expand & control', lang)}
            </span>
          </div>
        </div>
      ) : (
        <div
          data-testid="computer-preview-placeholder"
          className="aspect-[16/10] w-full rounded-[14px] bg-[#0B1120] border border-[var(--rok-border-subtle)] overflow-hidden relative flex flex-col items-center justify-center gap-2.5 p-3 text-center text-slate-300"
        >
          {isStarting ? (
            <Loader2 className="w-6 h-6 text-sky-400 animate-spin" />
          ) : (
            <Monitor className="w-6 h-6 text-slate-400/80" />
          )}
          <button
            type="button"
            data-testid="computer-preview-start-btn"
            disabled={isStarting}
            onClick={(e) => void handleStart(e)}
            className="h-8 px-3.5 rounded-full bg-white/12 hover:bg-white/20 border border-white/15 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-60"
          >
            {isStarting ? (
              <span>{bi('正在启动云电脑…', 'Starting cloud computer…', lang)}</span>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>{bi('启动云电脑', 'Start Cloud Computer', lang)}</span>
              </>
            )}
          </button>
        </div>
      )}

      <div
        data-testid="computer-preview-caption"
        className="mt-1.5 text-center text-[12px] text-[var(--rok-text-secondary)] truncate"
      >
        {bi(`${agentName} 的屏幕`, `${agentName}'s Screen`, lang)}
      </div>
    </div>
  );
};
