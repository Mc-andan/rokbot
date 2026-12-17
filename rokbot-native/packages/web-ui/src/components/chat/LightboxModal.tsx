import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderDown,
  Forward,
  Loader2,
  RotateCcw,
  Send,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { bi } from '@/lib/i18n';
import { generateNonce, useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const CLICK_ZOOM_FACTOR = 2.5;
const KEY_ZOOM_STEP = 1.4;
const KEY_PAN_STEP = 40;
const WHEEL_ZOOM_SENSITIVITY = 0.0015;
const DRAG_SLOP_PX = 4;
const SWIPE_COMMIT_PX = 60;
const SWIPE_COMMIT_VEL = 0.35;
const DISMISS_COMMIT_PX = 96;
const ANIM_EASE = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';

function inferImageMime(filename: string, src?: string, headerMime?: string | null): string {
  if (src?.startsWith('data:')) {
    const m = /^data:([^;,]+)/i.exec(src);
    if (m?.[1]) return m[1];
  }
  if (headerMime && headerMime !== 'application/octet-stream') {
    return headerMime.split(';')[0]!.trim();
  }
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'heic') return 'image/heic';
  return 'image/png';
}

function decodeDataUrlBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function downloadImagesAsZip(
  images: Array<{ src: string; name: string; path?: string; agentId?: string }>,
  zipFilename = 'rokbot-images.zip',
): Promise<void> {
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < images.length; i += 1) {
    const img = images[i]!;
    let src = img.src;
    if (!src.startsWith('data:') && img.path) {
      try {
        const res = await api.readAttachmentImage(img.path, img.agentId);
        src = res.dataUrl;
      } catch {
        // fallback to fetching url
      }
    }
    let bytes: Uint8Array;
    if (src.startsWith('data:')) {
      bytes = decodeDataUrlBytes(src);
    } else {
      const resp = await fetch(src, { credentials: 'include' });
      bytes = new Uint8Array(await resp.arrayBuffer());
    }
    const safeName = img.name || `image-${i + 1}.png`;
    const uniqueName = entries[safeName] ? `${i + 1}-${safeName}` : safeName;
    entries[uniqueName] = bytes;
  }

  const zipped = zipSync(entries);
  await api.transport.saveFile(zipFilename, zipped, 'application/zip');
}

export function clampLightboxPan(
  panX: number,
  panY: number,
  scale: number,
  frameW: number,
  frameH: number,
  viewportW: number,
  viewportH: number,
): { x: number; y: number } {
  if (scale <= 1) return { x: 0, y: 0 };
  const maxX = Math.max(0, (frameW * scale - viewportW) / 2);
  const maxY = Math.max(0, (frameH * scale - viewportH) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, panX)) || 0,
    y: Math.max(-maxY, Math.min(maxY, panY)) || 0,
  };
}

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeMinimapRect(params: {
  frameW: number;
  frameH: number;
  viewportW: number;
  viewportH: number;
  scale: number;
  panX: number;
  panY: number;
}): { leftPct: number; topPct: number; widthPct: number; heightPct: number } | null {
  const { frameW, frameH, viewportW, viewportH, scale, panX, panY } = params;
  if (scale <= 1 || frameW <= 0 || frameH <= 0 || viewportW <= 0 || viewportH <= 0) {
    return null;
  }
  const scaledW = frameW * scale;
  const scaledH = frameH * scale;
  if (scaledW <= viewportW + 1 && scaledH <= viewportH + 1) return null;

  const leftEdge = viewportW / 2 + panX - scaledW / 2;
  const topEdge = viewportH / 2 + panY - scaledH / 2;

  const visX0 = clampVal((0 - leftEdge) / scaledW, 0, 1);
  const visX1 = clampVal((viewportW - leftEdge) / scaledW, 0, 1);
  const visY0 = clampVal((0 - topEdge) / scaledH, 0, 1);
  const visY1 = clampVal((viewportH - topEdge) / scaledH, 0, 1);

  if (visX1 <= visX0 || visY1 <= visY0) return null;

  const minSide = 0.16;
  let w = visX1 - visX0;
  let h = visY1 - visY0;
  let x0 = visX0;
  let y0 = visY0;
  if (w < minSide) {
    const cx = (visX0 + visX1) / 2;
    w = minSide;
    x0 = clampVal(cx - w / 2, 0, 1 - w);
  }
  if (h < minSide) {
    const cy = (visY0 + visY1) / 2;
    h = minSide;
    y0 = clampVal(cy - h / 2, 0, 1 - h);
  }

  return {
    leftPct: x0 * 100,
    topPct: y0 * 100,
    widthPct: w * 100,
    heightPct: h * 100,
  };
}

export const LightboxModal: React.FC = () => {
  const lightbox = useUiStore((s) => s.lightbox);
  const closeLightbox = useUiStore((s) => s.closeLightbox);
  const pushToast = useUiStore((s) => s.pushToast);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const lang = useSessionStore((s) => s.lang);

  const [index, setIndex] = useState(0);
  const [scale, setScale] = useState(MIN_SCALE);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [animatedTransform, setAnimatedTransform] = useState(false);
  const [gestureActive, setGestureActive] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [slideEnterOffsetX, setSlideEnterOffsetX] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [sendingQuick, setSendingQuick] = useState(false);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [forwardCaption, setForwardCaption] = useState('');
  const [forwarding, setForwarding] = useState(false);
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});
  const agents = useRosterStore((s) => s.agents);
  const forwardTargets = useMemo(
    () => agents.filter((a) => !a.isHiddenFromSidebar && !a.isGroup),
    [agents],
  );

  const viewportRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLImageElement>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const wheelCooldownRef = useRef(0);
  const scaleRef = useRef(MIN_SCALE);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  scaleRef.current = scale;
  panRef.current = pan;

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    originPanX: number;
    originPanY: number;
    mode: 'undecided' | 'pan' | 'swipe-x' | 'dismiss-y';
    moved: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    originPanX: 0,
    originPanY: 0,
    mode: 'undecided',
    moved: false,
  });
  const pinchDistRef = useRef<{ dist: number; startScale: number } | null>(null);

  const resetTransform = useCallback((animate = false) => {
    setAnimatedTransform(animate);
    setScale(MIN_SCALE);
    setPan({ x: 0, y: 0 });
    setDragOffsetX(0);
    setDismissOffsetY(0);
    setGestureActive(false);
  }, []);

  useEffect(() => {
    setIndex(lightbox?.index ?? 0);
    setChromeVisible(true);
    setQuickPrompt('');
    setForwardOpen(false);
    setForwardCaption('');
    setCopiedImg(false);
    setNaturalSize(null);
    setSlideEnterOffsetX(0);
    resetTransform(false);
  }, [lightbox, resetTransform]);

  useEffect(() => {
    setCopiedImg(false);
    setForwardOpen(false);
    setNaturalSize(null);
    resetTransform(false);
  }, [index, resetTransform]);

  // Animate incoming slide position back to 0 when navigating between items
  useEffect(() => {
    if (slideEnterOffsetX === 0) return;
    const raf = requestAnimationFrame(() => {
      setAnimatedTransform(true);
      setSlideEnterOffsetX(0);
    });
    return () => cancelAnimationFrame(raf);
  }, [slideEnterOffsetX]);

  // Center active thumbnail in filmstrip
  useEffect(() => {
    activeThumbRef.current?.scrollIntoView?.({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [index, lightbox?.images.length]);

  const totalImages = lightbox?.images.length ?? 0;
  const currentIdx =
    lightbox && totalImages > 0 ? Math.max(0, Math.min(index, totalImages - 1)) : 0;

  const navigateToIndex = useCallback(
    (nextIdx: number, directionHint = 0) => {
      if (totalImages <= 1) return;
      const wrapped = ((nextIdx % totalImages) + totalImages) % totalImages;
      if (wrapped === currentIdx) return;
      const dir = directionHint !== 0 ? directionHint : wrapped > currentIdx ? 1 : -1;
      setDragOffsetX(0);
      setSlideEnterOffsetX(dir > 0 ? 48 : -48);
      setIndex(wrapped);
    },
    [currentIdx, totalImages],
  );

  const clampCurrentPan = useCallback((rawX: number, rawY: number, nextScale: number) => {
    const vp = viewportRef.current?.getBoundingClientRect();
    const img = mediaRef.current;
    const frameW = img?.clientWidth || vp?.width || 800;
    const frameH = img?.clientHeight || vp?.height || 600;
    const vpW = vp?.width || 800;
    const vpH = vp?.height || 600;
    return clampLightboxPan(rawX, rawY, nextScale, frameW, frameH, vpW, vpH);
  }, []);

  useEffect(() => {
    if (!lightbox) return;
    const onResize = () => {
      if (scaleRef.current > MIN_SCALE) {
        setPan((p) => clampCurrentPan(p.x, p.y, scaleRef.current));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [lightbox, clampCurrentPan]);

  const applyScaleAtFocal = useCallback(
    (nextRaw: number, clientX?: number, clientY?: number, animate = true) => {
      const nextScale = Number(clampVal(nextRaw, MIN_SCALE, MAX_SCALE).toFixed(3));
      const curScale = scaleRef.current;
      const curPan = panRef.current;
      setAnimatedTransform(animate);

      if (nextScale <= MIN_SCALE) {
        setScale(MIN_SCALE);
        setPan({ x: 0, y: 0 });
        return;
      }

      if (clientX !== undefined && clientY !== undefined && viewportRef.current) {
        const vp = viewportRef.current.getBoundingClientRect();
        const cx = vp.left + vp.width / 2;
        const cy = vp.top + vp.height / 2;
        const ratio = nextScale / curScale;
        const offsetX = clientX - cx - curPan.x;
        const offsetY = clientY - cy - curPan.y;
        const rawNextX = clientX - cx - offsetX * ratio;
        const rawNextY = clientY - cy - offsetY * ratio;
        setScale(nextScale);
        setPan(clampCurrentPan(rawNextX, rawNextY, nextScale));
      } else {
        setScale(nextScale);
        setPan(clampCurrentPan(curPan.x, curPan.y, nextScale));
      }
    },
    [clampCurrentPan],
  );

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeLightbox();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeLightbox();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        applyScaleAtFocal(scaleRef.current * KEY_ZOOM_STEP, undefined, undefined, true);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        applyScaleAtFocal(scaleRef.current / KEY_ZOOM_STEP, undefined, undefined, true);
      } else if (e.key === '0') {
        e.preventDefault();
        resetTransform(true);
      } else if (scaleRef.current > MIN_SCALE) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setAnimatedTransform(true);
          setPan((p) => clampCurrentPan(p.x + KEY_PAN_STEP, p.y, scaleRef.current));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setAnimatedTransform(true);
          setPan((p) => clampCurrentPan(p.x - KEY_PAN_STEP, p.y, scaleRef.current));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setAnimatedTransform(true);
          setPan((p) => clampCurrentPan(p.x, p.y + KEY_PAN_STEP, scaleRef.current));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setAnimatedTransform(true);
          setPan((p) => clampCurrentPan(p.x, p.y - KEY_PAN_STEP, scaleRef.current));
        }
      } else if (e.key === 'ArrowLeft' && totalImages > 1) {
        e.preventDefault();
        navigateToIndex(currentIdx - 1, -1);
      } else if (e.key === 'ArrowRight' && totalImages > 1) {
        e.preventDefault();
        navigateToIndex(currentIdx + 1, 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    lightbox,
    closeLightbox,
    applyScaleAtFocal,
    resetTransform,
    clampCurrentPan,
    totalImages,
    currentIdx,
    navigateToIndex,
  ]);

  const current = lightbox?.images[currentIdx];
  const currentKey = current ? `${current.id}:${current.path ?? current.src}` : '';
  const currentResolvedSrc = current ? (resolvedMap[currentKey] || current.src) : '';
  const isVideo =
    current?.kind === 'video' || /\.(mp4|mov|webm|mkv|avi|m4v|ogv)(\?.*)?$/i.test(current?.name ?? '');

  const requestedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!lightbox || lightbox.images.length === 0) return;
    let cancelled = false;
    for (const item of lightbox.images) {
      if (!item.path || item.src?.startsWith('data:')) continue;
      const isVid = item.kind === 'video' || /\.(mp4|mov|webm|mkv|avi|m4v|ogv)(\?.*)?$/i.test(item.name ?? '');
      if (isVid) continue;
      const key = `${item.id}:${item.path}`;
      if (requestedKeysRef.current.has(key)) continue;
      requestedKeysRef.current.add(key);
      void (item.agentId
        ? api.readAttachmentImage(item.path, item.agentId)
        : api.readAttachmentImage(item.path)
      )
        .then((res) => {
          if (!cancelled && res?.dataUrl) {
            setResolvedMap((prev) => (prev[key] ? prev : { ...prev, [key]: res.dataUrl }));
          }
        })
        .catch(() => {
          if (!cancelled && item.path) {
            setResolvedMap((prev) =>
              prev[key] ? prev : { ...prev, [key]: api.transport.assetUrl(item.path!) },
            );
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [lightbox]);

  const minimapRect = useMemo(() => {
    if (isVideo || scale <= MIN_SCALE) return null;
    const vp = viewportRef.current?.getBoundingClientRect();
    const img = mediaRef.current;
    if (!vp || !img) return null;
    return computeMinimapRect({
      frameW: img.clientWidth,
      frameH: img.clientHeight,
      viewportW: vp.width,
      viewportH: vp.height,
      scale,
      panX: pan.x,
      panY: pan.y,
    });
  }, [isVideo, scale, pan.x, pan.y]);

  if (!lightbox || totalImages === 0 || !current) return null;

  const handleCopyImage = async () => {
    if (!currentResolvedSrc || isVideo) return;
    try {
      let blob: Blob;
      if (currentResolvedSrc.startsWith('data:')) {
        const mime = inferImageMime(current.name, currentResolvedSrc);
        const bytes = decodeDataUrlBytes(currentResolvedSrc);
        blob = new Blob([new Uint8Array(bytes)], { type: mime });
      } else {
        const resp = await fetch(currentResolvedSrc, { credentials: 'include' });
        blob = await resp.blob();
      }
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
      } else {
        await navigator.clipboard?.writeText(currentResolvedSrc);
      }
      setCopiedImg(true);
      setTimeout(() => setCopiedImg(false), 1500);
      pushToast(bi('已复制图片', 'Image copied', lang), 'success');
    } catch {
      pushToast(bi('复制图片失败', 'Copy image failed', lang), 'warning');
    }
  };

  const handleDownloadOne = async () => {
    try {
      let src = currentResolvedSrc;
      if (!isVideo && !src.startsWith('data:') && current.path) {
        try {
          const res = current.agentId
            ? await api.readAttachmentImage(current.path, current.agentId)
            : await api.readAttachmentImage(current.path);
          src = res.dataUrl;
        } catch {
          // fallback to fetch src
        }
      }
      if (src.startsWith('data:')) {
        const mime = inferImageMime(current.name, src);
        await api.transport.saveFile(current.name, decodeDataUrlBytes(src), mime);
      } else if (src) {
        const resp = await fetch(src, { credentials: 'include' });
        const buf = new Uint8Array(await resp.arrayBuffer());
        const mime = inferImageMime(current.name, undefined, resp.headers.get('content-type'));
        await api.transport.saveFile(current.name, buf, mime);
      }
    } catch {
      pushToast(bi('下载失败', 'Download failed', lang), 'danger');
    }
  };

  const handleForwardToBot = async (targetBotId: string, targetBotName: string) => {
    if (forwarding || isVideo) return;
    setForwarding(true);
    try {
      let src = currentResolvedSrc;
      if (!src.startsWith('data:') && current.path) {
        const res = await api.readAttachmentImage(
          current.path,
          current.agentId || selectedAgentId || undefined,
        );
        src = res.dataUrl;
      }
      let bytes: Uint8Array;
      if (src.startsWith('data:')) {
        bytes = decodeDataUrlBytes(src);
      } else if (src) {
        const resp = await fetch(src, { credentials: 'include' });
        bytes = new Uint8Array(await resp.arrayBuffer());
      } else {
        throw new Error(bi('无法读取图片数据', 'Unable to read image bytes', lang));
      }
      const filename = current.name || 'image.png';
      const uploaded = await api.uploadAttachment({
        agentId: targetBotId,
        filename,
        bytesBase64: uint8ToBase64(bytes),
      });
      await api.sendPrompt({
        agentId: targetBotId,
        clientNonce: generateNonce(),
        prompt: forwardCaption.trim() || bi('转发的图片', 'Forwarded image', lang),
        attachmentPaths: [uploaded.path],
        attachmentNames: [filename],
      });
      setForwardOpen(false);
      setForwardCaption('');
      pushToast(bi(`已转发给 ${targetBotName}`, `Forwarded to ${targetBotName}`, lang), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : bi('转发失败', 'Forward failed', lang),
        'danger',
      );
    } finally {
      setForwarding(false);
    }
  };

  const handleBatchZip = async () => {
    setDownloading(true);
    try {
      await downloadImagesAsZip(lightbox.images);
      pushToast(bi('已打包下载 ZIP', 'ZIP downloaded', lang), 'success');
    } catch {
      pushToast(bi('ZIP 打包失败', 'ZIP export failed', lang), 'danger');
    } finally {
      setDownloading(false);
    }
  };

  const targetAgentId = current.agentId || selectedAgentId;

  const handleSendQuickMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = quickPrompt.trim();
    if (!txt || !targetAgentId || sendingQuick) return;
    setSendingQuick(true);
    try {
      const prompt = `[${isVideo ? 'Video' : 'Image'}: ${current.name}]\n${txt}`;
      await api.sendPrompt({
        agentId: targetAgentId,
        clientNonce: generateNonce(),
        prompt,
        ...(current.path ? { attachmentPaths: [current.path], attachmentNames: [current.name] } : {}),
      });
      void useChatStore.getState().refreshTail(targetAgentId);
      setQuickPrompt('');
      pushToast(bi('已发送', 'Sent', lang), 'success');
      closeLightbox();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : bi('发送失败', 'Send failed', lang), 'danger');
    } finally {
      setSendingQuick(false);
    }
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, form, video')) return;

    const pid = e.pointerId ?? 0;
    e.currentTarget.setPointerCapture?.(pid);
    gestureRef.current = {
      pointerId: pid,
      startX: e.clientX ?? 0,
      startY: e.clientY ?? 0,
      startTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      originPanX: panRef.current.x,
      originPanY: panRef.current.y,
      mode: scaleRef.current > MIN_SCALE && !isVideo ? 'pan' : 'undecided',
      moved: false,
    };
    if (scaleRef.current > MIN_SCALE && !isVideo) {
      setGestureActive(true);
      setAnimatedTransform(false);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    const pid = e.pointerId ?? 0;
    if (g.pointerId === null || g.pointerId !== pid) return;
    const dx = (e.clientX ?? 0) - g.startX;
    const dy = (e.clientY ?? 0) - g.startY;

    if (!g.moved && Math.hypot(dx, dy) > DRAG_SLOP_PX) {
      g.moved = true;
      setGestureActive(true);
      setAnimatedTransform(false);
      if (g.mode === 'undecided') {
        if (Math.abs(dx) >= Math.abs(dy)) {
          g.mode = 'swipe-x';
        } else {
          g.mode = 'dismiss-y';
        }
      }
    }

    if (!g.moved) return;

    if (g.mode === 'pan') {
      setPan(clampCurrentPan(g.originPanX + dx, g.originPanY + dy, scaleRef.current));
    } else if (g.mode === 'swipe-x') {
      const atStartEdge = currentIdx === 0 && dx > 0;
      const atEndEdge = currentIdx === totalImages - 1 && dx < 0;
      const damped = totalImages <= 1 || atStartEdge || atEndEdge ? dx * 0.28 : dx;
      setDragOffsetX(damped);
    } else if (g.mode === 'dismiss-y') {
      setDismissOffsetY(dy >= 0 ? Math.min(320, dy) : Math.max(-48, dy * 0.25));
    }
  };

  const handleViewportPointerUpOrCancel = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const g = gestureRef.current;
    const pid = e.pointerId ?? 0;
    if (g.pointerId === null || g.pointerId !== pid) return;

    if (e.currentTarget.hasPointerCapture?.(pid)) {
      e.currentTarget.releasePointerCapture?.(pid);
    }

    const rawDx = (e.clientX ?? g.startX) - g.startX;
    const rawDy = (e.clientY ?? g.startY) - g.startY;
    const elapsed = Math.max(
      16,
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - g.startTime,
    );
    const vx = rawDx / elapsed;
    const vy = rawDy / elapsed;
    const mode = g.mode;
    const wasMoved = g.moved;

    g.pointerId = null;
    setGestureActive(false);

    if (cancelled) {
      setAnimatedTransform(true);
      setDragOffsetX(0);
      setDismissOffsetY(0);
      setTimeout(() => {
        g.moved = false;
      }, 0);
      return;
    }

    if (mode === 'swipe-x' && wasMoved) {
      if (totalImages > 1 && (rawDx <= -SWIPE_COMMIT_PX || vx <= -SWIPE_COMMIT_VEL) && currentIdx < totalImages - 1) {
        navigateToIndex(currentIdx + 1, 1);
      } else if (totalImages > 1 && (rawDx >= SWIPE_COMMIT_PX || vx >= SWIPE_COMMIT_VEL) && currentIdx > 0) {
        navigateToIndex(currentIdx - 1, -1);
      } else {
        setAnimatedTransform(true);
        setDragOffsetX(0);
      }
    } else if (mode === 'dismiss-y' && wasMoved) {
      if (rawDy > DISMISS_COMMIT_PX || (rawDy > 40 && vy > SWIPE_COMMIT_VEL)) {
        closeLightbox();
      } else {
        setAnimatedTransform(true);
        setDismissOffsetY(0);
      }
    } else if (mode === 'pan') {
      setAnimatedTransform(false);
    }

    setTimeout(() => {
      g.moved = false;
      g.mode = 'undecided';
    }, 0);
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isVideo) return;
    // Horizontal trackpad two-finger swipe to switch slides at 1x zoom
    if (
      scaleRef.current <= MIN_SCALE &&
      !e.ctrlKey &&
      !e.metaKey &&
      totalImages > 1 &&
      Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5 &&
      Math.abs(e.deltaX) > 22
    ) {
      e.preventDefault();
      const now = Date.now();
      if (now - wheelCooldownRef.current < 320) return;
      wheelCooldownRef.current = now;
      if (e.deltaX > 0 && currentIdx < totalImages - 1) {
        navigateToIndex(currentIdx + 1, 1);
      } else if (e.deltaX < 0 && currentIdx > 0) {
        navigateToIndex(currentIdx - 1, -1);
      }
      return;
    }

    e.preventDefault();
    const modeMultiplier = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const sensitivity = e.ctrlKey || e.metaKey ? 0.008 : WHEEL_ZOOM_SENSITIVITY;
    const factor = Math.exp(-e.deltaY * modeMultiplier * sensitivity);
    applyScaleAtFocal(scaleRef.current * factor, e.clientX, e.clientY, false);
  };

  const isTinyBitmap =
    naturalSize !== null && naturalSize.w > 0 && naturalSize.h > 0 && naturalSize.w < 180 && naturalSize.h < 180;

  const dismissDistance = Math.abs(dismissOffsetY);
  const dismissScale = dismissOffsetY > 0 ? Math.max(0.84, 1 - dismissOffsetY / 850) : 1;
  const backdropDimOpacity = dismissOffsetY > 0 ? Math.max(0.22, 1 - dismissOffsetY / 280) : 1;
  const showFloatingChrome = chromeVisible && dismissDistance < 8;
  const effectiveTx = pan.x + dragOffsetX + slideEnterOffsetX;
  const effectiveTy = pan.y + dismissOffsetY;
  const effectiveScale = scale * dismissScale;

  const iconBtnCls =
    'w-8 h-8 rounded-full bg-black/[0.06] hover:bg-black/[0.12] dark:bg-white/[0.11] dark:hover:bg-white/[0.20] text-[#1C1C1E] dark:text-white/95 backdrop-blur-md flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-default';

  return (
    <div
      data-testid="lightbox-modal"
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      data-dismiss-dragging={dismissDistance > 0 ? 'true' : undefined}
      className="fixed inset-0 z-[70] text-[#1C1C1E] dark:text-[#F5F5F7] flex flex-col select-none"
      onClick={() => {
        if (!gestureRef.current.moved && scale <= MIN_SCALE) {
          closeLightbox();
        }
      }}
    >
      {/* Dedicated smooth backdrop dim layer so media stays crisp during drag-down dismiss */}
      <div
        data-testid="lightbox-backdrop"
        aria-hidden="true"
        style={{ opacity: backdropDimOpacity }}
        className="absolute inset-0 bg-[#F6F6F8] dark:bg-[#161618] transition-opacity duration-150 pointer-events-none"
      />
      {/* Floating minimal top chrome (upstream LH style — no heavy border header bar) */}
      {showFloatingChrome && (
        <div
          data-testid="lightbox-header"
          className="absolute top-3 left-4 right-4 z-20 pointer-events-none flex items-center justify-between gap-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 max-w-[46vw] px-3 py-1.5 rounded-full bg-black/[0.05] dark:bg-white/[0.09] backdrop-blur-md text-[12.5px] font-medium text-[#3A3A3C] dark:text-white/90 truncate">
            <span className="truncate">
              {current.name} ({currentIdx + 1}/{totalImages})
            </span>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {!isVideo && (
              <div className="inline-flex items-center gap-1 px-1 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.09] backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => applyScaleAtFocal(scale / KEY_ZOOM_STEP)}
                  disabled={scale <= MIN_SCALE}
                  aria-label="Zoom out"
                  title={bi('缩小 (-)', 'Zoom out (-)', lang)}
                  className="w-7 h-7 rounded-full hover:bg-black/[0.08] dark:hover:bg-white/[0.14] flex items-center justify-center cursor-pointer disabled:opacity-35 transition"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => resetTransform(true)}
                  title={bi('重置缩放 (0)', 'Reset zoom (0)', lang)}
                  className="h-7 px-2 rounded-full hover:bg-black/[0.08] dark:hover:bg-white/[0.14] text-[11.5px] font-mono tabular-nums cursor-pointer inline-flex items-center gap-1 transition"
                >
                  <span>{Math.round(scale * 100)}%</span>
                  {scale > MIN_SCALE && <RotateCcw className="w-3 h-3 opacity-75" />}
                </button>
                <button
                  type="button"
                  onClick={() => applyScaleAtFocal(scale * KEY_ZOOM_STEP)}
                  disabled={scale >= MAX_SCALE}
                  aria-label="Zoom in"
                  title={bi('放大 (+)', 'Zoom in (+)', lang)}
                  className="w-7 h-7 rounded-full hover:bg-black/[0.08] dark:hover:bg-white/[0.14] flex items-center justify-center cursor-pointer disabled:opacity-35 transition"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!isVideo && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="lightbox-forward-btn"
                  disabled={forwarding || forwardTargets.length === 0}
                  onClick={() => setForwardOpen((v) => !v)}
                  aria-label={bi('转发给 Bot', 'Forward to Bot', lang)}
                  title={bi('转发给 Bot', 'Forward to Bot', lang)}
                  className={iconBtnCls}
                >
                  {forwarding ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Forward className="w-3.5 h-3.5" />
                  )}
                </button>
                {forwardOpen && (
                  <div
                    data-testid="lightbox-forward-popover"
                    className="rok-pop-glass rok-popover-spring absolute right-0 top-10 w-60 rounded-[16px] p-2 z-30 shadow-[var(--rok-shadow-popover)] border border-[var(--rok-border-subtle)] bg-[var(--rok-bg-card)] text-[var(--rok-text-primary)] space-y-2"
                  >
                    <div className="px-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--rok-text-muted)]">
                      {bi('转发给 Bot', 'Forward to Bot', lang)}
                    </div>
                    <input
                      type="text"
                      data-testid="lightbox-forward-caption"
                      value={forwardCaption}
                      onChange={(e) => setForwardCaption(e.target.value)}
                      placeholder={bi('附言（可选）', 'Caption (optional)', lang)}
                      className="w-full h-7 px-2.5 rounded-[10px] bg-[var(--rok-bg-surface-2)] text-[12px] outline-none"
                    />
                    <div className="max-h-44 overflow-y-auto space-y-0.5">
                      {forwardTargets.map((bot) => (
                        <button
                          key={bot.id}
                          type="button"
                          data-testid={`lightbox-forward-target-${bot.id}`}
                          disabled={forwarding}
                          onClick={() => void handleForwardToBot(bot.id, bot.name)}
                          className="w-full px-2.5 py-1.5 rounded-[10px] text-left text-[12.5px] font-medium hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate">{bot.name}</span>
                          <Send className="w-3 h-3 text-[var(--rok-text-muted)] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isVideo && (
              <button
                type="button"
                data-testid="lightbox-copy-btn"
                onClick={() => void handleCopyImage()}
                aria-label={copiedImg ? bi('已复制', 'Copied', lang) : bi('复制图片', 'Copy Image', lang)}
                title={copiedImg ? bi('已复制', 'Copied', lang) : bi('复制图片', 'Copy Image', lang)}
                className={iconBtnCls}
              >
                {copiedImg ? (
                  <Check className="w-4 h-4 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleDownloadOne()}
              aria-label={bi('保存', 'Save', lang)}
              title={bi('保存', 'Save', lang)}
              className={iconBtnCls}
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            {totalImages >= 2 && !isVideo && (
              <button
                type="button"
                data-testid="lightbox-zip-btn"
                disabled={downloading}
                onClick={() => void handleBatchZip()}
                aria-label={bi('全部打包 ZIP', 'Download ZIP', lang)}
                title={bi('全部打包 ZIP', 'Download ZIP', lang)}
                className="h-8 px-2.5 rounded-full bg-black/[0.06] hover:bg-black/[0.12] dark:bg-white/[0.11] dark:hover:bg-white/[0.20] text-[#1C1C1E] dark:text-white/95 backdrop-blur-md inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition"
              >
                <FolderDown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{downloading ? '…' : 'ZIP'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={closeLightbox}
              aria-label="Close"
              title={bi('关闭 (Esc)', 'Close (Esc)', lang)}
              className={iconBtnCls}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main media stage with horizontal swipe, focal-point zoom, pan & pull-to-dismiss */}
      <div
        ref={viewportRef}
        data-testid="lightbox-viewport"
        style={{
          touchAction: 'none',
          cursor:
            scale > MIN_SCALE
              ? gestureActive
                ? 'grabbing'
                : 'grab'
              : 'zoom-out',
        }}
        className="flex-1 flex items-center justify-center relative overflow-hidden px-12 pt-14 pb-6 rok-lightbox-enter"
        onClick={(e) => {
          e.stopPropagation();
          if (gestureRef.current.moved) return;
          if (e.target === e.currentTarget && scale <= MIN_SCALE) {
            closeLightbox();
            return;
          }
          setChromeVisible((v) => !v);
        }}
        onWheel={handleStageWheel}
        onTouchStart={(e) => {
          if (e.touches.length === 2 && !isVideo) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            pinchDistRef.current = { dist: Math.hypot(dx, dy) || 1, startScale: scaleRef.current };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchDistRef.current && !isVideo) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            const cur = Math.hypot(dx, dy) || 1;
            const cx = (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2;
            const cy = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2;
            applyScaleAtFocal(
              pinchDistRef.current.startScale * (cur / pinchDistRef.current.dist),
              cx,
              cy,
              false,
            );
          }
        }}
        onTouchEnd={() => {
          pinchDistRef.current = null;
        }}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={(e) => handleViewportPointerUpOrCancel(e, false)}
        onPointerCancel={(e) => handleViewportPointerUpOrCancel(e, true)}
      >
        {showFloatingChrome && totalImages > 1 && (
          <button
            type="button"
            data-testid="lightbox-prev-btn"
            onClick={(e) => {
              e.stopPropagation();
              navigateToIndex(currentIdx - 1, -1);
            }}
            className="absolute left-3.5 z-20 w-9 h-9 rounded-full bg-black/[0.06] hover:bg-black/[0.13] dark:bg-white/[0.12] dark:hover:bg-white/[0.22] text-[#1C1C1E] dark:text-white backdrop-blur-md flex items-center justify-center cursor-pointer transition hover:scale-105"
            aria-label="Previous"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {isVideo && currentResolvedSrc ? (
          <video
            data-testid="lightbox-video-player"
            src={currentResolvedSrc}
            poster={current.posterUrl}
            controls
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: `translate3d(${dragOffsetX + slideEnterOffsetX}px, ${dismissOffsetY}px, 0) scale(${dismissScale})`,
              transition: !gestureActive && animatedTransform ? ANIM_EASE : 'none',
            }}
            className="max-w-full max-h-full rounded-[12px] bg-black shadow-[0_12px_40px_rgba(0,0,0,0.28)]"
          />
        ) : currentResolvedSrc ? (
          <img
            ref={mediaRef}
            src={currentResolvedSrc}
            alt={current.name}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (gestureRef.current.moved) return;
              if (e.altKey) {
                applyScaleAtFocal(scaleRef.current / CLICK_ZOOM_FACTOR, e.clientX, e.clientY, true);
              } else if (scaleRef.current >= MAX_SCALE || scaleRef.current > MIN_SCALE + 0.05) {
                resetTransform(true);
              } else {
                applyScaleAtFocal(scaleRef.current * CLICK_ZOOM_FACTOR, e.clientX, e.clientY, true);
              }
            }}
            style={{
              transform: `translate3d(${effectiveTx}px, ${effectiveTy}px, 0) scale(${effectiveScale})`,
              transition: !gestureActive && animatedTransform ? ANIM_EASE : 'none',
              ...(isTinyBitmap
                ? { minWidth: `${Math.min(240, naturalSize!.w * 2)}px`, imageRendering: 'auto' as const }
                : {}),
            }}
            className={`max-w-[calc(100vw-96px)] max-h-[calc(100vh-190px)] rounded-[10px] object-contain shadow-[0_8px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_14px_44px_rgba(0,0,0,0.5)] ${
              scale > MIN_SCALE ? (gestureActive ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
            }`}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-[var(--rok-text-muted)] text-sm">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span>{current.name}</span>
          </div>
        )}

        {showFloatingChrome && totalImages > 1 && (
          <button
            type="button"
            data-testid="lightbox-next-btn"
            onClick={(e) => {
              e.stopPropagation();
              navigateToIndex(currentIdx + 1, 1);
            }}
            className="absolute right-3.5 z-20 w-9 h-9 rounded-full bg-black/[0.06] hover:bg-black/[0.13] dark:bg-white/[0.12] dark:hover:bg-white/[0.22] text-[#1C1C1E] dark:text-white backdrop-blur-md flex items-center justify-center cursor-pointer transition hover:scale-105"
            aria-label="Next"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Floating bottom dock: caption, quick-reply pill, and upstream 48x48 filmstrip with minimap */}
      {showFloatingChrome && (current.caption || targetAgentId || totalImages > 1) && (
        <div
          className="pb-4 px-4 flex flex-col items-center gap-2.5 w-full max-w-[760px] mx-auto pointer-events-none z-20"
          onClick={(e) => e.stopPropagation()}
        >
          {current.caption && (
            <div
              data-testid="lightbox-caption"
              className="pointer-events-auto max-w-lg px-3.5 py-1 rounded-full bg-black/[0.06] dark:bg-white/[0.10] backdrop-blur-md text-[12px] text-[#3A3A3C] dark:text-white/90 text-center"
            >
              {current.caption}
            </div>
          )}

          {targetAgentId && (
            <form
              data-testid="lightbox-quick-message-bar"
              onSubmit={handleSendQuickMessage}
              className="pointer-events-auto w-full max-w-[520px] flex items-center gap-1.5 p-1 pl-3.5 rounded-full bg-white/85 dark:bg-white/[0.09] border border-black/[0.08] dark:border-white/[0.14] shadow-[0_4px_18px_rgba(0,0,0,0.06)] dark:shadow-none backdrop-blur-md"
            >
              <input
                type="text"
                data-testid="lightbox-quick-message-input"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder={
                  isVideo
                    ? bi('针对这段视频发消息…', 'Message about video…', lang)
                    : bi('针对这张图片发消息…', 'Message about image…', lang)
                }
                className="flex-1 h-8 bg-transparent text-[13px] text-[#1C1C1E] dark:text-white placeholder:text-[#8E8E93] dark:placeholder:text-white/50 outline-none"
              />
              <button
                type="submit"
                data-testid="lightbox-quick-message-send"
                disabled={!quickPrompt.trim() || sendingQuick}
                className="h-8 px-3.5 rounded-full bg-[#1C1C1E] text-white dark:bg-white dark:text-[#1C1C1E] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 transition"
              >
                <Send className="w-3 h-3" />
                <span>{bi('发送', 'Send', lang)}</span>
              </button>
            </form>
          )}

          {totalImages > 1 && (
            <div className="pointer-events-auto max-w-full flex items-center justify-center gap-2 overflow-x-auto py-1 px-2 rok-no-scrollbar">
              {lightbox.images.map((item, idx) => {
                const key = `${item.id}:${item.path ?? item.src}`;
                const thumb = resolvedMap[key] || item.src;
                const active = idx === currentIdx;
                return (
                  <button
                    key={key}
                    ref={active ? activeThumbRef : null}
                    type="button"
                    aria-label={item.name}
                    aria-current={active || undefined}
                    onClick={() => navigateToIndex(idx)}
                    className={`relative w-12 h-12 rounded-[8px] overflow-hidden transition shrink-0 cursor-pointer bg-black/[0.06] dark:bg-white/[0.08] ${
                      active
                        ? 'ring-2 ring-[#1C1C1E] dark:ring-white ring-offset-2 ring-offset-[#F6F6F8] dark:ring-offset-[#161618] scale-[1.04]'
                        : 'opacity-55 hover:opacity-90'
                    }`}
                  >
                    {thumb ? (
                      <img src={thumb} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-[var(--rok-text-muted)] px-1 truncate block">
                        {item.name}
                      </span>
                    )}
                    {active && minimapRect && (
                      <span
                        aria-hidden="true"
                        data-testid="lightbox-minimap-frame"
                        style={{
                          left: `${minimapRect.leftPct}%`,
                          top: `${minimapRect.topPct}%`,
                          width: `${minimapRect.widthPct}%`,
                          height: `${minimapRect.heightPct}%`,
                        }}
                        className="absolute border-[1.5px] border-white rounded-[3px] shadow-[0_0_0_999px_rgba(0,0,0,0.42)] pointer-events-none"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
