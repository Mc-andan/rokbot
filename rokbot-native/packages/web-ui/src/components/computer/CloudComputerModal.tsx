import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Clipboard,
  Copy,
  Crosshair,
  ExternalLink,
  Hand,
  Keyboard,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer,
  Play,
  RefreshCw,
  Scaling,
  Send,
  Touchpad,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ForeverBoxStatusResponse } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import {
  clampVncZoom,
  formatVncZoomPercent,
  pickWindowVncUrl,
  readLocalPointerMode,
  resolveBoxVncBaseUrl,
  saveLocalPointerMode,
  VNC_ZOOM_STEP,
  withVncQueryParams,
  type VncPointerMode,
  type VncStickyModifiers,
} from './vnc-helpers';

type VncScaleMode = 'scale' | 'off';

interface QuickKeyDef {
  id: string;
  label: string;
  keys: string[];
  keysyms: number[];
}

const QUICK_KEYS: ReadonlyArray<QuickKeyDef> = [
  { id: 'esc', label: 'Esc', keys: ['Escape'], keysyms: [0xff1b] },
  { id: 'tab', label: 'Tab', keys: ['Tab'], keysyms: [0xff09] },
  { id: 'enter', label: 'Enter', keys: ['Return'], keysyms: [0xff0d] },
  { id: 'backspace', label: '⌫', keys: ['BackSpace'], keysyms: [0xff08] },
  { id: 'ctrl-c', label: 'Ctrl+C', keys: ['Control_L', 'c'], keysyms: [0xffe3, 0x0063] },
  { id: 'ctrl-v', label: 'Ctrl+V', keys: ['Control_L', 'v'], keysyms: [0xffe3, 0x0076] },
  { id: 'alt-tab', label: 'Alt+Tab', keys: ['Alt_L', 'Tab'], keysyms: [0xffe9, 0xff09] },
  {
    id: 'ctrl-alt-del',
    label: 'Ctrl+Alt+Del',
    keys: ['Control_L', 'Alt_L', 'Delete'],
    keysyms: [0xffe3, 0xffe9, 0xffff],
  },
];

const EMPTY_MODS: VncStickyModifiers = { ctrl: false, alt: false, shift: false, meta: false };

function extractRemoteSize(data: Record<string, unknown>): { width: number; height: number } | null {
  const nested =
    data.resolution && typeof data.resolution === 'object'
      ? (data.resolution as Record<string, unknown>)
      : null;
  const rawW = data.width ?? data.desktopWidth ?? nested?.width;
  const rawH = data.height ?? data.desktopHeight ?? nested?.height;
  const w = typeof rawW === 'number' ? rawW : Number(rawW);
  const h = typeof rawH === 'number' ? rawH : Number(rawH);
  if (Number.isFinite(w) && Number.isFinite(h) && w >= 100 && h >= 100) {
    return { width: Math.round(w), height: Math.round(h) };
  }
  return null;
}

/**
 * Centered auto-fit Independent Cloud Computer workstation modal supporting
 * Watch vs Interactive Takeover ("接管控制" <-> "交还给 Bot"), adaptive/1:1 scaling,
 * clipboard sync, quick keys, multi-window switching, and fullscreen.
 */
export const CloudComputerModal: React.FC = () => {
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const computerModal = useUiStore((s) => s.computerModal);
  const closeComputerModal = useUiStore((s) => s.closeComputerModal);
  const pushToast = useUiStore((s) => s.pushToast);
  const bumpForeverBoxRevision = useUiStore((s) => s.bumpForeverBoxRevision);

  const agentId = computerModal?.agentId ?? '';
  const boxRevision = useUiStore((s) => (agentId ? (s.foreverBoxRevisionByAgent[agentId] ?? 0) : 0));

  const agent = useMemo(
    () => (agentId ? (agents.find((a) => a.id === agentId) ?? null) : null),
    [agents, agentId],
  );

  const [box, setBox] = useState<ForeverBoxStatusResponse | null>(null);
  const [resolvedBaseUrl, setResolvedBaseUrl] = useState('');
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [scaleMode, setScaleMode] = useState<VncScaleMode>('scale');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeWindowIndex, setActiveWindowIndex] = useState<number | undefined>(undefined);
  const [remoteSize, setRemoteSize] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 800,
  });
  const [vncPhase, setVncPhase] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>(
    'connecting',
  );
  const [reloadNonce, setReloadNonce] = useState(0);

  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [remoteClipboard, setRemoteClipboard] = useState('');
  const [keysOpen, setKeysOpen] = useState(false);
  const [zoom, setZoom] = useState(1.0);
  const [pointerMode, setPointerMode] = useState<VncPointerMode>(() => readLocalPointerMode());
  const [stickyMods, setStickyMods] = useState<VncStickyModifiers>(EMPTY_MODS);
  const [watchBannerDimmed, setWatchBannerDimmed] = useState(false);

  const [stageBounds, setStageBounds] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  const modalRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialViewOnlyRef = useRef(true);
  const interactiveRef = useRef(false);

  const postVncCmd = useCallback((payload: Record<string, unknown>) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(payload, '*');
    } catch {
      // ignore cross-origin postMessage errors in restricted contexts
    }
  }, []);

  const loadStatus = useCallback(
    async (ensureIfStopped = false) => {
      if (!agentId) return;
      setRefreshing(true);
      try {
        let status = await api.getForeverBoxStatus(agentId);
        if (ensureIfStopped && status?.state !== 'running' && status?.state !== 'starting') {
          setStarting(true);
          try {
            status = await api.ensureForeverBox(agentId);
            bumpForeverBoxRevision(agentId);
          } finally {
            setStarting(false);
          }
        }
        setBox(status);
      } catch {
        setBox(null);
      } finally {
        setRefreshing(false);
      }
    },
    [agentId, bumpForeverBoxRevision],
  );

  // Reset modal state whenever opened for an agent
  useEffect(() => {
    if (!computerModal) return;
    const initInteractive = Boolean(computerModal.initialInteractive);
    initialViewOnlyRef.current = !initInteractive;
    interactiveRef.current = initInteractive;
    setInteractive(initInteractive);
    setScaleMode('scale');
    setIsFullscreen(false);
    setActiveWindowIndex(computerModal.windowIndex);
    setRemoteSize({ width: 1280, height: 800 });
    setVncPhase('connecting');
    setClipboardOpen(false);
    setClipboardText('');
    setRemoteClipboard('');
    setKeysOpen(false);
    setZoom(1.0);
    setPointerMode(readLocalPointerMode());
    setStickyMods(EMPTY_MODS);
    setWatchBannerDimmed(false);
    setBox(null);
    setResolvedBaseUrl('');
    void loadStatus(initInteractive);
  }, [computerModal, loadStatus]);

  // Reload status when SSE forever-box signal arrives
  useEffect(() => {
    if (!computerModal || boxRevision === 0) return;
    void loadStatus(false);
  }, [computerModal, boxRevision, loadStatus]);

  // Poll gently while box is starting
  useEffect(() => {
    if (!computerModal || box?.state !== 'starting') return;
    const timer = setInterval(() => {
      void loadStatus(false);
    }, 2000);
    return () => clearInterval(timer);
  }, [computerModal, box?.state, loadStatus]);

  const rawVncUrl = pickWindowVncUrl(box, activeWindowIndex);

  useEffect(() => {
    let cancelled = false;
    if (!computerModal || !rawVncUrl) {
      setResolvedBaseUrl('');
      return () => {
        cancelled = true;
      };
    }

    void resolveBoxVncBaseUrl(rawVncUrl).then((resolved) => {
      if (!cancelled) setResolvedBaseUrl(resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [computerModal, rawVncUrl]);

  // Auto-fade top watch pill slightly after 4.5s so it stays unobtrusive
  useEffect(() => {
    if (!computerModal || interactive) {
      setWatchBannerDimmed(false);
      return;
    }
    const timer = setTimeout(() => setWatchBannerDimmed(true), 4500);
    return () => clearTimeout(timer);
  }, [computerModal, interactive]);

  const stageVncSrc = useMemo(() => {
    if (!resolvedBaseUrl) return '';
    return withVncQueryParams(resolvedBaseUrl, {
      resize: scaleMode,
      autoconnect: 'true',
      view_only: initialViewOnlyRef.current ? 'true' : 'false',
      pointer_mode: pointerMode,
      ...(reloadNonce > 0 ? { _r: reloadNonce } : {}),
    });
    // Intentionally keep scaleMode/pointerMode out of stageVncSrc deps after mount so toggles use postMessage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedBaseUrl, reloadNonce]);

  // ResizeObserver for exact aspect-ratio auto-fit inside the stage
  useEffect(() => {
    const el = stageRef.current;
    if (!computerModal || !el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.floor(rect.width || el.clientWidth || 0);
      const h = Math.floor(rect.height || el.clientHeight || 0);
      setStageBounds((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', scheduleMeasure);
      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        window.removeEventListener('resize', scheduleMeasure);
      };
    }
    const ro = new ResizeObserver(() => scheduleMeasure());
    ro.observe(el);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [computerModal, isFullscreen]);

  // Listen to rokbotVnc postMessage updates from embedded noVNC iframe
  useEffect(() => {
    if (!computerModal) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source && iframeRef.current?.contentWindow && event.source !== iframeRef.current.contentWindow) {
        return;
      }
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object' || data.rokbotVnc !== 1) return;

      const size = extractRemoteSize(data);
      if (size) setRemoteSize(size);

      const rawPhase = data.phase ?? data.status ?? data.state;
      if (
        rawPhase === 'connecting' ||
        rawPhase === 'connected' ||
        rawPhase === 'disconnected' ||
        rawPhase === 'error'
      ) {
        setVncPhase(rawPhase);
      } else if (data.connected === true) {
        setVncPhase('connected');
      } else if (data.connected === false) {
        setVncPhase('disconnected');
      }

      if (typeof data.viewOnly === 'boolean' && data.connected === true) {
        interactiveRef.current = !data.viewOnly;
        setInteractive(!data.viewOnly);
      }

      if (typeof data.zoom === 'number' && Number.isFinite(data.zoom)) {
        setZoom(clampVncZoom(data.zoom));
      }

      if (data.pointerMode === 'trackpad' || data.pointerMode === 'direct') {
        setPointerMode(data.pointerMode);
      }

      if (typeof data.remoteClipboard === 'string') {
        setRemoteClipboard(data.remoteClipboard);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [computerModal]);

  // Escape key closes popovers first, or closes modal when NOT in interactive control mode
  useEffect(() => {
    if (!computerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (clipboardOpen || keysOpen) {
        e.stopPropagation();
        setClipboardOpen(false);
        setKeysOpen(false);
        return;
      }
      if (!interactive) {
        e.stopPropagation();
        closeComputerModal();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [computerModal, interactive, clipboardOpen, keysOpen, closeComputerModal]);

  if (!computerModal) return null;

  const handleTakeControl = () => {
    interactiveRef.current = true;
    setInteractive(true);
    initialViewOnlyRef.current = false;
    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: false });
    postVncCmd({ rokbotVncCmd: 'focus' });
  };

  const handleHandBack = async () => {
    interactiveRef.current = false;
    setInteractive(false);
    initialViewOnlyRef.current = true;
    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: true });
    try {
      await api.handBackForeverBox(agentId);
      bumpForeverBoxRevision(agentId);
      pushToast(bi('已交还给 Bot', 'Handed back to Bot', lang), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('交还控制权失败', 'Failed to hand back control', lang),
        'danger',
      );
    }
  };

  const handleStartComputer = async () => {
    setStarting(true);
    try {
      const res = await api.ensureForeverBox(agentId);
      setBox(res);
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

  const handleToggleScale = () => {
    const nextMode: VncScaleMode = scaleMode === 'scale' ? 'off' : 'scale';
    setScaleMode(nextMode);
    postVncCmd({ rokbotVncCmd: 'setResizeMode', mode: nextMode });
  };

  const handleSetZoom = (nextZoom: number) => {
    const clamped = clampVncZoom(nextZoom);
    setZoom(clamped);
    if (clamped <= 1.0) {
      postVncCmd({ rokbotVncCmd: 'resetZoom' });
    } else {
      postVncCmd({ rokbotVncCmd: 'setZoom', scale: clamped });
    }
  };

  const handleTogglePointerMode = () => {
    const nextMode: VncPointerMode = pointerMode === 'trackpad' ? 'direct' : 'trackpad';
    setPointerMode(nextMode);
    saveLocalPointerMode(nextMode);
    postVncCmd({ rokbotVncCmd: 'setPointerMode', mode: nextMode });
  };

  const handleRecenter = () => {
    postVncCmd({ rokbotVncCmd: 'recenter' });
  };

  const handleSendClipboard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clipboardText) return;
    postVncCmd({ rokbotVncCmd: 'sendClipboard', text: clipboardText });
    pushToast(bi('已同步至云电脑剪贴板', 'Sent to cloud clipboard', lang), 'success');
    setClipboardText('');
    setClipboardOpen(false);
  };

  const handlePasteFromLocalClipboard = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text) {
        setClipboardText(text);
        postVncCmd({ rokbotVncCmd: 'sendClipboard', text });
        pushToast(bi('已从本机粘贴并同步', 'Pasted & synced to cloud', lang), 'success');
      }
    } catch {
      pushToast(bi('无法读取系统剪贴板，请手动输入', 'Clipboard read blocked — paste manually', lang), 'info');
    }
  };

  const handleCopyRemoteClipboard = async () => {
    if (!remoteClipboard) return;
    try {
      await navigator.clipboard?.writeText(remoteClipboard);
      pushToast(bi('已复制远程剪贴板到本机', 'Copied remote clipboard locally', lang), 'success');
    } catch {
      setClipboardText(remoteClipboard);
      pushToast(bi('已填入输入框，请手动复制', 'Filled input — copy manually', lang), 'info');
    }
  };

  const hasActiveStickyMod = stickyMods.ctrl || stickyMods.alt || stickyMods.shift || stickyMods.meta;

  const handleSendQuickKey = (k: QuickKeyDef) => {
    if (hasActiveStickyMod && k.keys.length === 1) {
      postVncCmd({
        rokbotVncCmd: 'sendKey',
        key: k.keys[0],
        ctrl: stickyMods.ctrl,
        alt: stickyMods.alt,
        shift: stickyMods.shift,
        meta: stickyMods.meta,
      });
      setStickyMods(EMPTY_MODS);
    } else {
      postVncCmd({
        rokbotVncCmd: 'sendKey',
        key: k.label,
        keys: k.keys,
        keysyms: k.keysyms,
      });
    }
    postVncCmd({ rokbotVncCmd: 'focus' });
    setKeysOpen(false);
  };

  const handleSendModifiedKey = (key: string, code: string) => {
    postVncCmd({
      rokbotVncCmd: 'sendKey',
      key,
      code,
      ctrl: stickyMods.ctrl,
      alt: stickyMods.alt,
      shift: stickyMods.shift,
      meta: stickyMods.meta,
    });
    if (hasActiveStickyMod) {
      setStickyMods(EMPTY_MODS);
    }
    postVncCmd({ rokbotVncCmd: 'focus' });
  };

  const handlePopOut = () => {
    if (!stageVncSrc) return;
    window.open(stageVncSrc, '_blank', 'noopener,noreferrer');
  };

  const handleRefresh = () => {
    setReloadNonce((n) => n + 1);
    void loadStatus(false);
  };

  const handleToggleFullscreen = () => {
    setIsFullscreen((prev) => !prev);
  };

  const isRunning = box?.state === 'running';
  const isLive = isRunning && Boolean(stageVncSrc);
  const isStarting = starting || box?.state === 'starting';

  const statusText = isStarting
    ? bi('正在启动云电脑…', 'Starting cloud computer…', lang)
    : box?.state === 'error' || vncPhase === 'error'
      ? bi('连接异常', 'Connection error', lang)
      : !isRunning
        ? bi('未运行', 'Stopped', lang)
        : interactive
          ? bi('已接管控制', 'Controlling', lang)
          : bi('已连接 · 观看中', 'Connected · Watching', lang);

  const aspect = remoteSize.width / Math.max(1, remoteSize.height);
  const hasMeasuredStage = stageBounds.width > 0 && stageBounds.height > 0;
  const availW = Math.max(1, stageBounds.width - 16);
  const availH = Math.max(1, stageBounds.height - 16);
  const frameW = hasMeasuredStage ? Math.floor(Math.min(availW, availH * aspect)) : 0;
  const frameH = hasMeasuredStage ? Math.floor(frameW / aspect) : 0;

  const frameStyle: React.CSSProperties | undefined =
    scaleMode === 'off'
      ? { width: remoteSize.width, height: remoteSize.height }
      : hasMeasuredStage
        ? { width: frameW, height: frameH }
        : { width: '100%', height: '100%' };

  const windows = box?.windows ?? [];

  return (
    <div
      data-testid="cloud-computer-backdrop"
      className={`fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center ${
        isFullscreen ? 'p-0' : 'p-4'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !interactive) {
          closeComputerModal();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label={bi(`${agent?.name ?? 'Bot'} 的云电脑`, `${agent?.name ?? 'Bot'}'s Cloud Computer`, lang)}
        data-testid="cloud-computer-modal"
        className={
          isFullscreen
            ? 'w-screen h-screen bg-[#0B1120] text-[#F1F5F9] rounded-none border-0 shadow-2xl flex flex-col overflow-hidden'
            : 'w-[min(94vw,1440px)] h-[min(90vh,920px)] bg-[#0B1120] text-[#F1F5F9] rounded-[20px] border border-white/10 shadow-2xl flex flex-col overflow-hidden'
        }
      >
        {/* Top Workstation Bar */}
        <div
          data-testid="computer-top-bar"
          className="h-13 px-4 border-b border-white/10 bg-[#0F172A]/95 flex items-center justify-between gap-3 shrink-0 relative z-20"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {agent ? (
              <RokBotLivingAvatar
                id={agent.id}
                name={agent.name}
                avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
                avatarShape={(agent as { avatarShape?: string }).avatarShape}
                avatarColor={(agent as { avatarColor?: string }).avatarColor}
                avatarUrl={agent.avatarUrl}
                avatarDataUrl={agent.avatarDataUrl}
                size={28}
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                <Monitor className="w-4 h-4 text-sky-400" />
              </div>
            )}
            <span className="text-[14px] font-semibold truncate">
              {bi(`${agent?.name ?? 'Bot'} 的云电脑`, `${agent?.name ?? 'Bot'}'s Cloud Computer`, lang)}
            </span>

            <span
              data-testid="computer-status-pill"
              className={`px-2.5 py-0.5 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 shrink-0 border ${
                isStarting
                  ? 'bg-amber-500/15 text-amber-300 border-amber-400/25'
                  : interactive && isRunning
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                    : isRunning
                      ? 'bg-sky-500/15 text-sky-300 border-sky-400/25'
                      : 'bg-white/5 text-slate-400 border-white/10'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isStarting
                    ? 'bg-amber-400 animate-pulse'
                    : interactive && isRunning
                      ? 'bg-emerald-400'
                      : isRunning
                        ? 'bg-sky-400'
                        : 'bg-slate-500'
                }`}
              />
              <span>{statusText}</span>
            </span>

            <span
              data-testid="computer-resolution-chip"
              className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[11px] font-mono text-slate-300 shrink-0"
            >
              {remoteSize.width}×{remoteSize.height}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 relative">
            {isRunning &&
              (interactive ? (
                <button
                  type="button"
                  data-testid="computer-handback-btn"
                  onClick={() => void handleHandBack()}
                  className="h-8 px-3 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-200 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>{bi('交还给 Bot', 'Hand back to Bot', lang)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="computer-take-control-btn"
                  onClick={handleTakeControl}
                  className="h-8 px-3 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition shadow-sm"
                >
                  <Hand className="w-3.5 h-3.5" />
                  <span>{bi('接管控制', 'Take Control', lang)}</span>
                </button>
              ))}

            <div className="inline-flex items-center rounded-full bg-white/8 border border-white/10 overflow-hidden h-8 shrink-0 flex-nowrap">
              <button
                type="button"
                data-testid="computer-scale-toggle"
                onClick={handleToggleScale}
                title={bi('切换自适应 / 1:1', 'Toggle Fit / 1:1', lang)}
                className="h-full px-2.5 hover:bg-white/15 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition border-r border-white/10"
              >
                <Scaling className="w-3.5 h-3.5" />
                <span>{scaleMode === 'scale' ? bi('自适应', 'Fit', lang) : '1:1'}</span>
              </button>
              <button
                type="button"
                data-testid="computer-zoom-out-btn"
                onClick={() => handleSetZoom(zoom - VNC_ZOOM_STEP)}
                disabled={zoom <= 1.0}
                title={bi('缩小', 'Zoom out', lang)}
                aria-label={bi('缩小', 'Zoom out', lang)}
                className="h-full w-7 hover:bg-white/15 flex items-center justify-center cursor-pointer disabled:opacity-35 transition"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="computer-zoom-reset-btn"
                onClick={() => handleSetZoom(1.0)}
                title={bi('重置缩放至 100%', 'Reset zoom to 100%', lang)}
                className="h-full px-2 hover:bg-white/15 text-[11px] font-mono text-slate-200 cursor-pointer transition min-w-[44px]"
              >
                {formatVncZoomPercent(zoom)}
              </button>
              <button
                type="button"
                data-testid="computer-zoom-in-btn"
                onClick={() => handleSetZoom(zoom + VNC_ZOOM_STEP)}
                disabled={zoom >= 4.0}
                title={bi('放大', 'Zoom in', lang)}
                aria-label={bi('放大', 'Zoom in', lang)}
                className="h-full w-7 hover:bg-white/15 flex items-center justify-center cursor-pointer disabled:opacity-35 transition"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="computer-zoom-200-btn"
                onClick={() => handleSetZoom(zoom >= 1.99 ? 1.0 : 2.0)}
                title={bi('切换 200% 缩放', 'Toggle 200% zoom', lang)}
                className={`h-full px-2 text-[11px] font-mono border-l border-white/10 cursor-pointer transition ${
                  zoom >= 1.99 ? 'bg-sky-500/25 text-sky-300 font-semibold' : 'hover:bg-white/15 text-slate-300'
                }`}
              >
                200%
              </button>
            </div>

            <button
              type="button"
              data-testid="computer-pointer-mode-btn"
              onClick={handleTogglePointerMode}
              title={bi('切换指针模式（触控板 / 直触）', 'Toggle pointer mode (Trackpad / Direct)', lang)}
              className={`h-8 px-2.5 rounded-full border text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition ${
                pointerMode === 'trackpad'
                  ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                  : 'bg-white/8 hover:bg-white/15 border-white/10 text-slate-200'
              }`}
            >
              {pointerMode === 'trackpad' ? (
                <Touchpad className="w-3.5 h-3.5" />
              ) : (
                <MousePointer className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">
                {pointerMode === 'trackpad' ? bi('触控板', 'Trackpad', lang) : bi('直触', 'Direct', lang)}
              </span>
            </button>

            {pointerMode === 'trackpad' && (
              <button
                type="button"
                data-testid="computer-recenter-btn"
                onClick={handleRecenter}
                title={bi('指针回中', 'Recenter pointer', lang)}
                aria-label={bi('指针回中', 'Recenter pointer', lang)}
                className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center cursor-pointer transition"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                data-testid="computer-clipboard-btn"
                onClick={() => {
                  setKeysOpen(false);
                  setClipboardOpen((o) => !o);
                }}
                title={bi('同步剪贴板', 'Sync clipboard', lang)}
                aria-label={bi('同步剪贴板', 'Sync clipboard', lang)}
                className={`w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer transition ${
                  clipboardOpen
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                    : 'bg-white/8 hover:bg-white/15 border-white/10'
                }`}
              >
                <Clipboard className="w-3.5 h-3.5" />
              </button>

              {clipboardOpen && (
                <div
                  data-testid="computer-clipboard-popover"
                  className="absolute right-0 top-10 w-80 p-3 rounded-[14px] bg-[#1E293B] border border-white/15 shadow-2xl z-30 space-y-2.5"
                >
                  <form onSubmit={handleSendClipboard} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold text-slate-300">
                        {bi('发送到云电脑剪贴板', 'Send to Cloud Clipboard', lang)}
                      </span>
                      <button
                        type="button"
                        data-testid="computer-clipboard-paste-btn"
                        onClick={() => void handlePasteFromLocalClipboard()}
                        className="text-[11px] font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
                      >
                        {bi('从本机粘贴', 'Paste local', lang)}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        data-testid="computer-clipboard-input"
                        value={clipboardText}
                        onChange={(e) => setClipboardText(e.target.value)}
                        placeholder={bi('输入或粘贴文本…', 'Paste or type text…', lang)}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#0F172A] border border-white/10 text-[12px] text-white outline-none focus:border-sky-400/60"
                        autoFocus
                      />
                      <button
                        type="submit"
                        data-testid="computer-clipboard-send-btn"
                        disabled={!clipboardText}
                        className="h-8 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Send className="w-3 h-3" />
                        <span>{bi('发送', 'Send', lang)}</span>
                      </button>
                    </div>
                  </form>

                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-400">
                        {bi('云电脑剪贴板', 'Remote Clipboard', lang)}
                      </span>
                      <button
                        type="button"
                        data-testid="computer-clipboard-copy-remote-btn"
                        disabled={!remoteClipboard}
                        onClick={() => void handleCopyRemoteClipboard()}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 hover:text-emerald-200 disabled:opacity-35 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{bi('复制到本机', 'Copy', lang)}</span>
                      </button>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] border border-white/10 text-[11.5px] text-slate-300 font-mono truncate min-h-[28px]">
                      {remoteClipboard || bi('（暂无远程剪贴板内容）', '(Empty)', lang)}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                data-testid="computer-keys-btn"
                onClick={() => {
                  setClipboardOpen(false);
                  setKeysOpen((o) => !o);
                }}
                title={bi('快捷按键', 'Quick Keys', lang)}
                aria-label={bi('快捷按键', 'Quick Keys', lang)}
                className={`w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer transition ${
                  keysOpen
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                    : 'bg-white/8 hover:bg-white/15 border-white/10'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>

              {keysOpen && (
                <div
                  data-testid="computer-keys-popover"
                  className="absolute right-0 top-10 w-64 p-2 rounded-[14px] bg-[#1E293B] border border-white/15 shadow-2xl z-30 space-y-2"
                >
                  <div className="text-[10.5px] font-semibold text-slate-400 px-1">
                    {bi('粘滞修饰键', 'Sticky Modifiers', lang)}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['ctrl', 'Ctrl'],
                        ['alt', 'Alt'],
                        ['shift', 'Shift'],
                        ['meta', 'Win'],
                      ] as const
                    ).map(([modKey, label]) => {
                      const active = stickyMods[modKey];
                      return (
                        <button
                          key={modKey}
                          type="button"
                          data-testid={`computer-mod-${modKey}`}
                          onClick={() =>
                            setStickyMods((prev) => ({ ...prev, [modKey]: !prev[modKey] }))
                          }
                          className={`h-7 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer transition ${
                            active
                              ? 'bg-sky-500 text-slate-950 border-sky-400'
                              : 'bg-[#0F172A] text-slate-200 border-white/10 hover:bg-white/10'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-[10.5px] font-semibold text-slate-400 px-1 pt-0.5">
                    {bi('方向键', 'Arrows', lang)}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      data-testid="computer-key-arrow-left"
                      onClick={() => handleSendModifiedKey('ArrowLeft', 'ArrowLeft')}
                      className="h-7 rounded-lg bg-[#0F172A] hover:bg-white/10 border border-white/10 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid="computer-key-arrow-up"
                      onClick={() => handleSendModifiedKey('ArrowUp', 'ArrowUp')}
                      className="h-7 rounded-lg bg-[#0F172A] hover:bg-white/10 border border-white/10 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid="computer-key-arrow-down"
                      onClick={() => handleSendModifiedKey('ArrowDown', 'ArrowDown')}
                      className="h-7 rounded-lg bg-[#0F172A] hover:bg-white/10 border border-white/10 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      data-testid="computer-key-arrow-right"
                      onClick={() => handleSendModifiedKey('ArrowRight', 'ArrowRight')}
                      className="h-7 rounded-lg bg-[#0F172A] hover:bg-white/10 border border-white/10 flex items-center justify-center cursor-pointer"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="border-t border-white/10 pt-1.5 flex flex-col gap-1">
                    {QUICK_KEYS.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        data-testid={`computer-key-${k.id}`}
                        onClick={() => handleSendQuickKey(k)}
                        className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] font-mono text-slate-200 hover:bg-white/10 cursor-pointer transition"
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {isLive && (
              <button
                type="button"
                data-testid="computer-popout-btn"
                onClick={handlePopOut}
                title={bi('在新窗口打开', 'Open in new window', lang)}
                aria-label={bi('在新窗口打开', 'Open in new window', lang)}
                className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center cursor-pointer transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              data-testid="computer-refresh-btn"
              onClick={handleRefresh}
              title={bi('刷新画面', 'Refresh', lang)}
              aria-label={bi('刷新画面', 'Refresh', lang)}
              className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center cursor-pointer transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              data-testid="computer-fullscreen-btn"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? bi('退出全屏', 'Exit fullscreen', lang) : bi('全屏', 'Fullscreen', lang)}
              aria-label={isFullscreen ? bi('退出全屏', 'Exit fullscreen', lang) : bi('全屏', 'Fullscreen', lang)}
              className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center cursor-pointer transition"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              data-testid="computer-close-btn"
              onClick={closeComputerModal}
              title={bi('关闭', 'Close', lang)}
              aria-label={bi('关闭', 'Close', lang)}
              className="w-8 h-8 rounded-full bg-white/8 hover:bg-white/20 border border-white/10 flex items-center justify-center cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Auto-Fit Aspect Stage */}
        <div
          ref={stageRef}
          data-testid="computer-stage"
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = Math.exp(-e.deltaY * 0.004);
              handleSetZoom(zoom * factor);
            }
          }}
          className="flex-1 min-h-0 relative bg-[#070B14] flex items-center justify-center overflow-hidden p-2"
        >
          {isLive ? (
            <div
              data-testid="computer-stage-frame"
              style={frameStyle}
              className="relative rounded-[10px] overflow-hidden border border-white/10 bg-black shadow-2xl shrink-0"
            >
              <iframe
                ref={iframeRef}
                data-testid="novnc-iframe"
                title={bi(`${agent?.name ?? 'Bot'} 的云电脑`, `${agent?.name ?? 'Bot'}'s Cloud Computer`, lang)}
                src={stageVncSrc}
                onLoad={() => {
                  const wantInteractive = interactiveRef.current;
                  postVncCmd({ rokbotVncCmd: 'setViewOnly', value: !wantInteractive });
                  postVncCmd({ rokbotVncCmd: 'setResizeMode', mode: scaleMode });
                  postVncCmd({ rokbotVncCmd: 'setPointerMode', mode: pointerMode });
                  if (zoom > 1.0) {
                    postVncCmd({ rokbotVncCmd: 'setZoom', scale: zoom });
                  }
                  if (wantInteractive) {
                    postVncCmd({ rokbotVncCmd: 'focus' });
                  }
                }}
                className="w-full h-full border-0"
                allow="clipboard-read; clipboard-write"
              />
            </div>
          ) : (
            <div
              data-testid="computer-modal-placeholder"
              className="flex flex-col items-center justify-center gap-4 text-center p-6 max-w-md"
            >
              <div className="w-16 h-16 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                {isStarting ? (
                  <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
                ) : (
                  <Monitor className="w-8 h-8 text-slate-400" />
                )}
              </div>
              <div className="space-y-1">
                <div className="text-[15px] font-semibold text-slate-100">
                  {isStarting
                    ? bi('正在唤醒独立云电脑…', 'Waking up cloud computer…', lang)
                    : bi('云电脑尚未运行', 'Cloud computer is stopped', lang)}
                </div>
                <p className="text-[13px] text-slate-400">
                  {bi(
                    '启动后即可实时查看桌面画面，并随时接管鼠标与键盘控制。',
                    'Start the cloud computer to view the live desktop and take control anytime.',
                    lang,
                  )}
                </p>
              </div>
              <button
                type="button"
                data-testid="computer-modal-start-btn"
                disabled={isStarting}
                onClick={() => void handleStartComputer()}
                className="h-9 px-5 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 transition"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {isStarting
                    ? bi('正在启动云电脑…', 'Starting cloud computer…', lang)
                    : bi('启动云电脑', 'Start Cloud Computer', lang)}
                </span>
              </button>
            </div>
          )}

          {/* Slim fadeable top-center pill in Watch mode (kept clear of X11 bottom taskbar) */}
          {isLive && !interactive && (
            <button
              type="button"
              data-testid="computer-watch-hint"
              onClick={handleTakeControl}
              className={`absolute top-2.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-[#0F172A]/85 hover:bg-[#1E293B] border border-white/15 backdrop-blur-md text-[11.5px] text-slate-200 font-medium shadow-lg cursor-pointer transition-opacity duration-300 z-10 ${
                watchBannerDimmed ? 'opacity-65 hover:opacity-100' : 'opacity-100'
              }`}
            >
              {bi(
                '观看模式 · 点击「接管控制」以操作电脑',
                'Watch mode · Click "Take Control" to interact',
                lang,
              )}
            </button>
          )}
        </div>

        {/* Bottom window switcher strip when multiple windows are present */}
        {windows.length > 1 && (
          <div
            data-testid="computer-window-switcher"
            className="h-10 px-4 border-t border-white/10 bg-[#0F172A]/95 flex items-center gap-2 overflow-x-auto shrink-0"
          >
            <span className="text-[11px] font-semibold text-slate-400 shrink-0">
              {bi('窗口', 'Windows', lang)}
            </span>
            {windows.map((w, idx) => {
              const selected =
                activeWindowIndex !== undefined ? activeWindowIndex === w.windowIndex : idx === 0;
              return (
                <button
                  key={w.windowIndex}
                  type="button"
                  data-testid={`computer-window-tab-${w.windowIndex}`}
                  onClick={() => setActiveWindowIndex(w.windowIndex)}
                  className={`h-6 px-2.5 rounded-full text-[11.5px] font-medium shrink-0 cursor-pointer transition ${
                    selected
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  {bi(`窗口 ${w.windowIndex}`, `Window ${w.windowIndex}`, lang)}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
