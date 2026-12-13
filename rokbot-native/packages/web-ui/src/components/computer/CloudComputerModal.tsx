import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clipboard,
  Copy,
  Eye,
  Keyboard,
  Loader2,
  Minimize2,
  MoreHorizontal,
  MousePointer,
  Play,
  RotateCcw,
  Send,
  Undo2,
} from 'lucide-react';
import type { ForeverBoxStatusResponse } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import {
  clampVncZoom,
  formatVncZoomPercent,
  pickWindowVncUrl,
  readLocalPointerMode,
  resolveBoxVncBaseUrl,
  withVncQueryParams,
} from './vnc-helpers';

interface QuickKeyDef {
  id: string;
  label: string;
  keys: string[];
  keysyms: number[];
}

const QUICK_KEYS: ReadonlyArray<QuickKeyDef> = [
  { id: 'esc', label: 'Esc', keys: ['Escape'], keysyms: [0xff1b] },
  { id: 'tab', label: 'Tab', keys: ['Tab'], keysyms: [0xff09] },
  { id: 'ctrl-c', label: 'Ctrl+C', keys: ['Control_L', 'c'], keysyms: [0xffe3, 0x0063] },
  { id: 'ctrl-v', label: 'Ctrl+V', keys: ['Control_L', 'v'], keysyms: [0xffe3, 0x0076] },
  {
    id: 'ctrl-alt-del',
    label: 'Ctrl+Alt+Del',
    keys: ['Control_L', 'Alt_L', 'Delete'],
    keysyms: [0xffe3, 0xffe9, 0xffff],
  },
];

function focusComposerInput(): void {
  if (typeof document === 'undefined') return;
  const el = document.querySelector<HTMLElement>(
    '[data-testid="composer-input"], textarea[data-testid*="composer"], textarea',
  );
  if (el && typeof el.focus === 'function') {
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }
}

/**
 * 1:1 #141414 Fullscreen Cloud Computer Stage matching RokBot's original BoxDesktopModal:
 * - Minimal 44px top bar (draggable spacer + right Exit Fullscreen icon only)
 * - 16:10 (1280/800) stage frame reserving 52px below for the floating control pill
 * - Watch mode ([👁 仅观看 | 取得控制权]) <-> Control mode ([↖ 你正在控制 | 停止 / 我完成了])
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
  const [interactive, setInteractive] = useState(false);
  const [activeWindowIndex, setActiveWindowIndex] = useState<number | undefined>(undefined);
  const [vncPhase, setVncPhase] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>(
    'connecting',
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const [watchHintActive, setWatchHintActive] = useState(false);

  const [moreOpen, setMoreOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [clipboardText, setClipboardText] = useState('');
  const [remoteClipboard, setRemoteClipboard] = useState('');
  const [zoom, setZoom] = useState(1.0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialViewOnlyRef = useRef(true);
  const interactiveRef = useRef(false);
  const watchHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusProbeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isMacDesktop =
    typeof window !== 'undefined' &&
    (window as { rokbotDesktop?: { platform?: string } }).rokbotDesktop?.platform === 'darwin';

  const postVncCmd = useCallback((payload: Record<string, unknown>) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(payload, '*');
    } catch {
      // ignore cross-origin postMessage errors in restricted contexts
    }
  }, []);

  const clearFocusProbeTimer = useCallback(() => {
    if (focusProbeTimerRef.current) {
      clearTimeout(focusProbeTimerRef.current);
      focusProbeTimerRef.current = null;
    }
  }, []);

  const focusRemoteCanvas = useCallback(() => {
    try {
      iframeRef.current?.focus();
    } catch {
      // ignore focus restrictions
    }
    postVncCmd({ rokbotVncCmd: 'focus' });
    clearFocusProbeTimer();
    focusProbeTimerRef.current = setTimeout(() => {
      focusProbeTimerRef.current = null;
      if (!interactiveRef.current) return;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      try {
        iframeRef.current?.focus();
      } catch {
        // ignore
      }
      postVncCmd({ rokbotVncCmd: 'focus' });
    }, 32);
  }, [postVncCmd, clearFocusProbeTimer]);

  const clearWatchHintTimer = useCallback(() => {
    if (watchHintTimerRef.current) {
      clearTimeout(watchHintTimerRef.current);
      watchHintTimerRef.current = null;
    }
  }, []);

  const triggerWatchHalo = useCallback(() => {
    if (interactiveRef.current) return;
    setWatchHintActive(true);
    clearWatchHintTimer();
    watchHintTimerRef.current = setTimeout(() => {
      setWatchHintActive(false);
      watchHintTimerRef.current = null;
    }, 2500);
  }, [clearWatchHintTimer]);

  const handleMinimize = useCallback(() => {
    clearWatchHintTimer();
    if (focusProbeTimerRef.current) {
      clearTimeout(focusProbeTimerRef.current);
      focusProbeTimerRef.current = null;
    }
    closeComputerModal();
    focusComposerInput();
  }, [clearWatchHintTimer, closeComputerModal]);

  const loadStatus = useCallback(
    async (ensureIfStopped = false) => {
      if (!agentId) return;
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
      }
    },
    [agentId, bumpForeverBoxRevision],
  );

  // Reset stage state when opened for an agent
  useEffect(() => {
    if (!computerModal) return;
    const initInteractive = Boolean(computerModal.initialInteractive);
    initialViewOnlyRef.current = !initInteractive;
    interactiveRef.current = initInteractive;
    setInteractive(initInteractive);
    setActiveWindowIndex(computerModal.windowIndex);
    setVncPhase('connecting');
    setWatchHintActive(false);
    setMoreOpen(false);
    setClipboardOpen(false);
    setKeysOpen(false);
    setClipboardText('');
    setRemoteClipboard('');
    setZoom(1.0);
    setBox(null);
    setResolvedBaseUrl('');
    void loadStatus(initInteractive);
    return () => {
      clearWatchHintTimer();
      if (focusProbeTimerRef.current) {
        clearTimeout(focusProbeTimerRef.current);
        focusProbeTimerRef.current = null;
      }
    };
  }, [computerModal, loadStatus, clearWatchHintTimer]);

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

  const stageVncSrc = useMemo(() => {
    if (!resolvedBaseUrl) return '';
    return withVncQueryParams(resolvedBaseUrl, {
      resize: 'scale',
      autoconnect: 'true',
      reconnect: 'true',
      view_only: initialViewOnlyRef.current ? 'true' : 'false',
      pointer_mode: readLocalPointerMode(),
      ...(initialViewOnlyRef.current ? {} : { sandInteractive: '1' }),
      ...(reloadNonce > 0 ? { _r: reloadNonce } : {}),
    });
  }, [resolvedBaseUrl, reloadNonce]);

  // Listen to rokbotVnc postMessage updates from embedded noVNC iframe
  useEffect(() => {
    if (!computerModal) return;
    const onMessage = (event: MessageEvent) => {
      if (
        event.source &&
        iframeRef.current?.contentWindow &&
        event.source !== iframeRef.current.contentWindow
      ) {
        return;
      }
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object' || data.rokbotVnc !== 1) return;

      if (data.event === 'watchClick') {
        triggerWatchHalo();
        return;
      }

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

      if (typeof data.remoteClipboard === 'string') {
        setRemoteClipboard(data.remoteClipboard);
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [computerModal, triggerWatchHalo]);

  // Escape closes popovers first, or minimizes stage when NOT in interactive control mode
  useEffect(() => {
    if (!computerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (clipboardOpen || keysOpen || moreOpen) {
        e.stopPropagation();
        setClipboardOpen(false);
        setKeysOpen(false);
        setMoreOpen(false);
        return;
      }
      if (!interactive) {
        e.stopPropagation();
        handleMinimize();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [computerModal, interactive, clipboardOpen, keysOpen, moreOpen, handleMinimize]);

  if (!computerModal) return null;

  const handleTakeControl = () => {
    clearWatchHintTimer();
    setWatchHintActive(false);
    interactiveRef.current = true;
    setInteractive(true);
    initialViewOnlyRef.current = false;
    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: false });
    focusRemoteCanvas();
  };

  const handleStopControl = () => {
    interactiveRef.current = false;
    setInteractive(false);
    initialViewOnlyRef.current = true;
    setMoreOpen(false);
    setClipboardOpen(false);
    setKeysOpen(false);
    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: true });
  };

  const handleHandBack = async () => {
    interactiveRef.current = false;
    setInteractive(false);
    initialViewOnlyRef.current = true;
    setMoreOpen(false);
    setClipboardOpen(false);
    setKeysOpen(false);
    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: true });
    try {
      await api.handBackForeverBox(agentId);
      bumpForeverBoxRevision(agentId);
      pushToast(bi('已交还给 Bot', 'Handed back to Bot', lang), 'success');
      handleMinimize();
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
        err instanceof Error ? err.message : bi('启动桌面失败', 'Failed to start desktop', lang),
        'danger',
      );
    } finally {
      setStarting(false);
    }
  };

  const handleResetZoom = () => {
    setZoom(1.0);
    postVncCmd({ rokbotVncCmd: 'resetZoom' });
    setMoreOpen(false);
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

  const handleSendQuickKey = (k: QuickKeyDef) => {
    postVncCmd({
      rokbotVncCmd: 'sendKey',
      key: k.label,
      keys: k.keys,
      keysyms: k.keysyms,
    });
    focusRemoteCanvas();
    setKeysOpen(false);
  };

  const isRunning = box?.state === 'running';
  const isLive = isRunning && Boolean(stageVncSrc);
  const isStarting = starting || box?.state === 'starting';
  const isError = box?.state === 'error' || vncPhase === 'error';
  const hasActiveHandoff = Boolean(box?.handoff);
  const subjectLabel = agent?.name ? `${agent.name}` : bi('桌面', 'desktop', lang);
  const windows = box?.windows ?? [];
  const showControlBar = isLive;

  return (
    <div
      ref={(node) => {
        if (node) node.dataset.state = interactive ? 'control' : 'watch';
      }}
      role="dialog"
      aria-modal="true"
      aria-label={bi(`${agent?.name ?? 'Bot'} 的云电脑`, `${agent?.name ?? 'Bot'}'s Cloud Computer`, lang)}
      data-testid="cloud-computer-modal"
      className="fixed inset-0 z-40 flex flex-col bg-[#141414] text-[#fcfcfc] select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          handleMinimize();
        }
      }}
    >
      {/* Minimal 44px Top Bar: empty draggable spacer + right Exit Fullscreen icon only */}
      <div
        data-testid="computer-top-bar"
        className={`h-11 shrink-0 flex items-center pr-2 ${isMacDesktop ? 'pl-[88px]' : 'pl-2'}`}
      >
        <div
          className="flex-1 h-full"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && e.detail === 1) {
              // Keep window drag clean without hijacking double-click
            }
          }}
        />
        <div
          className="flex items-center gap-2 shrink-0"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {hasActiveHandoff && !showControlBar && (
            <button
              type="button"
              data-testid="computer-top-done-btn"
              onClick={() => void handleHandBack()}
              className="h-7 px-3 rounded-full bg-[#fdfdfd] hover:bg-white text-[#141414] text-[12px] font-semibold cursor-pointer transition"
            >
              {bi('我完成了', "I'm done", lang)}
            </button>
          )}
          <button
            type="button"
            data-testid="computer-exit-fullscreen-btn"
            onClick={handleMinimize}
            title={bi('退出全屏', 'Exit fullscreen', lang)}
            aria-label={bi('退出全屏', 'Exit fullscreen', lang)}
            className="w-8 h-8 rounded-full text-white/85 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer transition"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stage Body */}
      <div
        className="flex-1 min-h-0 p-2 flex flex-col items-center justify-center"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            handleMinimize();
          }
        }}
      >
        <div
          data-testid="computer-stage"
          style={{ containerType: 'size' }}
          className="flex-1 min-h-0 w-full flex flex-col items-center justify-center"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              handleMinimize();
            }
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = Math.exp(-e.deltaY * 0.004);
              const nextZoom = clampVncZoom(zoom * factor);
              setZoom(nextZoom);
              if (nextZoom <= 1.0) {
                postVncCmd({ rokbotVncCmd: 'resetZoom' });
              } else {
                postVncCmd({ rokbotVncCmd: 'setZoom', scale: nextZoom });
              }
            }
          }}
        >
          {/* 16:10 Stage Frame (1280/800) reserving 52px vertically below for control bar */}
          <div
            data-testid="computer-stage-frame"
            className="relative rounded-[6px] overflow-hidden bg-[#f5f5f5]/[0.04] max-w-full max-h-full"
            style={{
              aspectRatio: '1280 / 800',
              width: showControlBar
                ? 'min(100cqw, calc((100cqh - 52px) * 1280 / 800))'
                : 'min(100cqw, calc(100cqh * 1280 / 800))',
              boxShadow: 'inset 0 0 0 0.5px rgba(252, 252, 252, 0.10)',
            }}
          >
            {isLive ? (
              <>
                <iframe
                  ref={iframeRef}
                  data-testid="novnc-iframe"
                  title={bi(`${agent?.name ?? 'Bot'} 的云电脑`, `${agent?.name ?? 'Bot'}'s Cloud Computer`, lang)}
                  src={stageVncSrc}
                  onLoad={() => {
                    const wantInteractive = interactiveRef.current;
                    postVncCmd({ rokbotVncCmd: 'setViewOnly', value: !wantInteractive });
                    postVncCmd({ rokbotVncCmd: 'setResizeMode', mode: 'scale' });
                    if (zoom > 1.0) {
                      postVncCmd({ rokbotVncCmd: 'setZoom', scale: zoom });
                    }
                    if (wantInteractive) {
                      focusRemoteCanvas();
                    }
                  }}
                  className="w-full h-full border-0"
                  allow="clipboard-read; clipboard-write"
                />
                {!interactive && (
                  <div
                    data-testid="computer-watch-overlay"
                    onPointerDown={triggerWatchHalo}
                    onClick={triggerWatchHalo}
                    className="absolute inset-0 z-10 cursor-pointer"
                  />
                )}
              </>
            ) : (
              <div
                data-testid="computer-modal-placeholder"
                className="w-full h-full flex flex-col items-center justify-center gap-3 text-center p-6"
              >
                {isStarting ? (
                  <>
                    <Loader2 className="w-6 h-6 text-white/80 animate-spin" />
                    <div className="text-[14px] font-medium text-white/85">
                      {bi('正在启动桌面', 'Starting desktop', lang)}
                    </div>
                  </>
                ) : isError ? (
                  <>
                    <div className="text-[14px] font-medium text-white/85">
                      {bi(`无法连接 ${subjectLabel}`, `Can't reach ${subjectLabel}`, lang)}
                    </div>
                    <button
                      type="button"
                      data-testid="computer-retry-btn"
                      onClick={() => {
                        setReloadNonce((n) => n + 1);
                        void loadStatus(false);
                      }}
                      className="h-8 px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-[13px] font-medium cursor-pointer transition"
                    >
                      {bi('重试', 'Retry', lang)}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="text-[14px] font-medium text-white/80">
                      {bi('正在启动桌面', 'Starting desktop', lang)}
                    </div>
                    <button
                      type="button"
                      data-testid="computer-modal-start-btn"
                      disabled={isStarting}
                      onClick={() => void handleStartComputer()}
                      className="h-9 px-4 rounded-full bg-[#fdfdfd] hover:bg-white text-[#141414] text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{bi('启动云电脑', 'Start Cloud Computer', lang)}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 52px Footer Row seated below stage frame (never overlaps X11 taskbar) */}
          {showControlBar && (
            <div className="h-[52px] shrink-0 flex items-center justify-center gap-2 relative z-20">
              <div
                data-testid="computer-control-bar"
                className="h-[36px] rounded-full pl-3 pr-1 flex items-center gap-2.5 bg-white text-[#141414] border border-black/10 shadow-[0_8px_24px_rgba(0,0,0,0.38)]"
              >
                {interactive ? (
                  <>
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#141414] whitespace-nowrap">
                      <MousePointer className="w-3.5 h-3.5 shrink-0" />
                      <span data-testid="computer-control-status">
                        {bi('你正在控制', "You're in control", lang)}
                      </span>
                    </div>
                    {hasActiveHandoff ? (
                      <button
                        type="button"
                        data-testid="computer-handback-btn"
                        onClick={() => void handleHandBack()}
                        className="h-[28px] px-3 rounded-full bg-[#141414] hover:bg-[#27272a] text-white text-[12.5px] font-semibold cursor-pointer transition whitespace-nowrap"
                      >
                        {bi('我完成了', "I'm done", lang)}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid="computer-stop-control-btn"
                        onClick={handleStopControl}
                        className="h-[28px] px-3 rounded-full bg-[#f4f4f5] hover:bg-[#e4e4e7] text-[#141414] text-[12.5px] font-semibold cursor-pointer transition whitespace-nowrap"
                      >
                        {bi('停止', 'Stop', lang)}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 text-[13px] font-medium text-[#52525b] whitespace-nowrap">
                      <Eye className="w-4 h-4 shrink-0" />
                      <span data-testid="computer-control-status">
                        {bi('仅观看', 'Watching', lang)}
                      </span>
                      {watchHintActive && (
                        <span
                          data-testid="computer-watch-click-hint"
                          className="text-[12px] text-[#71717a] pl-0.5"
                        >
                          · {bi('取得控制权后即可点击和输入', 'Take control to click and type', lang)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="computer-take-control-btn"
                      data-halo={watchHintActive ? 'true' : 'false'}
                      onClick={handleTakeControl}
                      className={`h-[28px] px-3 rounded-full bg-[#141414] hover:bg-[#27272a] text-white text-[12.5px] font-semibold cursor-pointer transition whitespace-nowrap ${
                        watchHintActive
                          ? 'ring-2 ring-sky-400/90 ring-offset-2 ring-offset-white animate-pulse'
                          : ''
                      }`}
                    >
                      {bi('取得控制权', 'Take control', lang)}
                    </button>
                  </>
                )}
              </div>

              {/* Compact Control-Mode Overflow Menu [⋯] — hidden in Watch mode */}
              {interactive && (
                <div className="relative">
                  <button
                    type="button"
                    data-testid="computer-more-btn"
                    onClick={() => {
                      clearFocusProbeTimer();
                      setMoreOpen((o) => !o);
                      setClipboardOpen(false);
                      setKeysOpen(false);
                    }}
                    title={bi('更多操作', 'More actions', lang)}
                    aria-label={bi('更多操作', 'More actions', lang)}
                    className="h-[36px] w-[36px] rounded-full bg-white hover:bg-[#f4f4f5] text-[#141414] border border-black/10 shadow-[0_8px_24px_rgba(0,0,0,0.38)] flex items-center justify-center cursor-pointer transition"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {moreOpen && (
                    <div
                      data-testid="computer-more-menu"
                      className="absolute bottom-11 right-0 w-56 p-1.5 rounded-[14px] bg-[#1f1f23] border border-white/12 text-[#fcfcfc] shadow-2xl space-y-0.5"
                    >
                      <button
                        type="button"
                        data-testid="computer-clipboard-btn"
                        onClick={() => {
                          setMoreOpen(false);
                          setKeysOpen(false);
                          setClipboardOpen(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-[12.5px] hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                      >
                        <Clipboard className="w-3.5 h-3.5 text-white/75" />
                        <span>{bi('剪贴板', 'Clipboard', lang)}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="computer-keys-btn"
                        onClick={() => {
                          setMoreOpen(false);
                          setClipboardOpen(false);
                          setKeysOpen(true);
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-[12.5px] hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                      >
                        <Keyboard className="w-3.5 h-3.5 text-white/75" />
                        <span>{bi('快捷按键', 'Quick keys', lang)}</span>
                      </button>

                      {zoom > 1.01 && (
                        <button
                          type="button"
                          data-testid="computer-zoom-reset-btn"
                          onClick={handleResetZoom}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-[12.5px] hover:bg-white/10 flex items-center justify-between gap-2 cursor-pointer transition"
                        >
                          <span className="flex items-center gap-2">
                            <RotateCcw className="w-3.5 h-3.5 text-white/75" />
                            <span>{bi('重置缩放', 'Reset zoom', lang)}</span>
                          </span>
                          <span className="text-[11px] font-mono text-white/60">
                            {formatVncZoomPercent(zoom)}
                          </span>
                        </button>
                      )}

                      {!hasActiveHandoff && (
                        <button
                          type="button"
                          data-testid="computer-handback-menu-btn"
                          onClick={() => void handleHandBack()}
                          className="w-full px-2.5 py-2 rounded-lg text-left text-[12.5px] hover:bg-white/10 flex items-center gap-2 cursor-pointer transition"
                        >
                          <Undo2 className="w-3.5 h-3.5 text-white/75" />
                          <span>{bi('交还给 Bot', 'Hand back to Bot', lang)}</span>
                        </button>
                      )}

                      {windows.length > 1 && (
                        <div className="pt-1 mt-1 border-t border-white/10 space-y-0.5" data-testid="computer-window-switcher">
                          {windows.map((w, idx) => {
                            const selected =
                              activeWindowIndex !== undefined
                                ? activeWindowIndex === w.windowIndex
                                : idx === 0;
                            return (
                              <button
                                key={w.windowIndex}
                                type="button"
                                data-testid={`computer-window-tab-${w.windowIndex}`}
                                onClick={() => {
                                  setActiveWindowIndex(w.windowIndex);
                                  setMoreOpen(false);
                                }}
                                className={`w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] cursor-pointer transition ${
                                  selected ? 'bg-white/15 font-semibold' : 'hover:bg-white/10 text-white/75'
                                }`}
                              >
                                {bi(`桌面 ${w.windowIndex}`, `Screen ${w.windowIndex}`, lang)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {clipboardOpen && (
                    <div
                      data-testid="computer-clipboard-popover"
                      className="absolute bottom-11 right-0 w-80 p-3 rounded-[14px] bg-[#1f1f23] border border-white/15 text-[#fcfcfc] shadow-2xl space-y-2.5"
                    >
                      <form onSubmit={handleSendClipboard} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-semibold text-white/80">
                            {bi('发送到云电脑剪贴板', 'Send to Cloud Clipboard', lang)}
                          </span>
                          <button
                            type="button"
                            data-testid="computer-clipboard-paste-btn"
                            onClick={() => void handlePasteFromLocalClipboard()}
                            className="text-[11px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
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
                            className="flex-1 h-8 px-2.5 rounded-lg bg-[#141414] border border-white/15 text-[12px] text-white outline-none focus:border-white/40"
                            autoFocus
                          />
                          <button
                            type="submit"
                            data-testid="computer-clipboard-send-btn"
                            disabled={!clipboardText}
                            className="h-8 px-2.5 rounded-lg bg-white hover:bg-white/90 text-[#141414] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Send className="w-3 h-3" />
                            <span>{bi('发送', 'Send', lang)}</span>
                          </button>
                        </div>
                      </form>

                      <div className="pt-2 border-t border-white/10 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white/60">
                            {bi('云电脑剪贴板', 'Remote Clipboard', lang)}
                          </span>
                          <button
                            type="button"
                            data-testid="computer-clipboard-copy-remote-btn"
                            disabled={!remoteClipboard}
                            onClick={() => void handleCopyRemoteClipboard()}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-35 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>{bi('复制到本机', 'Copy', lang)}</span>
                          </button>
                        </div>
                        <div className="px-2.5 py-1.5 rounded-lg bg-[#141414] border border-white/10 text-[11.5px] text-white/80 font-mono truncate min-h-[28px]">
                          {remoteClipboard || bi('（暂无远程剪贴板内容）', '(Empty)', lang)}
                        </div>
                      </div>
                    </div>
                  )}

                  {keysOpen && (
                    <div
                      data-testid="computer-keys-popover"
                      className="absolute bottom-11 right-0 w-52 p-1.5 rounded-[14px] bg-[#1f1f23] border border-white/15 text-[#fcfcfc] shadow-2xl space-y-1"
                    >
                      {QUICK_KEYS.map((k) => (
                        <button
                          key={k.id}
                          type="button"
                          data-testid={`computer-key-${k.id}`}
                          onClick={() => handleSendQuickKey(k)}
                          className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] font-mono text-white/90 hover:bg-white/10 cursor-pointer transition"
                        >
                          {k.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
