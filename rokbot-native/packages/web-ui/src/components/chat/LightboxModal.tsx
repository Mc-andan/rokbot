import React, { useCallback, useEffect, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderDown,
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

export async function downloadImagesAsZip(
  images: Array<{ src: string; name: string; path?: string }>,
  zipFilename = 'rokbot-images.zip',
): Promise<void> {
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < images.length; i += 1) {
    const img = images[i]!;
    let src = img.src;
    if (!src.startsWith('data:') && img.path) {
      try {
        const res = await api.readAttachmentImage(img.path);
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
    x: Math.max(-maxX, Math.min(maxX, panX)),
    y: Math.max(-maxY, Math.min(maxY, panY)),
  };
}

export const LightboxModal: React.FC = () => {
  const lightbox = useUiStore((s) => s.lightbox);
  const closeLightbox = useUiStore((s) => s.closeLightbox);
  const pushToast = useUiStore((s) => s.pushToast);
  const selectedAgentId = useRosterStore((s) => s.selectedAgentId);
  const lang = useSessionStore((s) => s.lang);

  const [index, setIndex] = useState(0);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [sendingQuick, setSendingQuick] = useState(false);
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});

  const viewportRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLImageElement>(null);
  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const swipeDismissOriginRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pinchDistRef = useRef<{ dist: number; startScale: number } | null>(null);

  const resetTransform = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
    setDismissOffsetY(0);
  };

  useEffect(() => {
    setIndex(lightbox?.index ?? 0);
    setChromeVisible(true);
    setQuickPrompt('');
    setCopiedImg(false);
    resetTransform();
  }, [lightbox]);

  useEffect(() => {
    setCopiedImg(false);
    resetTransform();
  }, [index]);

  const clampCurrentPan = useCallback((rawX: number, rawY: number, nextScale: number) => {
    const vp = viewportRef.current?.getBoundingClientRect();
    const img = mediaRef.current;
    const frameW = img?.clientWidth || vp?.width || 800;
    const frameH = img?.clientHeight || vp?.height || 600;
    const vpW = vp?.width || 800;
    const vpH = vp?.height || 600;
    return clampLightboxPan(rawX, rawY, nextScale, frameW, frameH, vpW, vpH);
  }, []);

  const applyScaleAtFocal = useCallback(
    (nextRaw: number, clientX?: number, clientY?: number) => {
      const nextScale = Math.max(1, Math.min(5, Number(nextRaw.toFixed(2))));
      if (nextScale <= 1) {
        setScale(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      if (clientX !== undefined && clientY !== undefined && viewportRef.current) {
        const vp = viewportRef.current.getBoundingClientRect();
        const cx = vp.left + vp.width / 2;
        const cy = vp.top + vp.height / 2;
        const dx = clientX - cx;
        const dy = clientY - cy;
        const ratio = nextScale / scale;
        const nextPanX = pan.x * ratio - dx * (ratio - 1);
        const nextPanY = pan.y * ratio - dy * (ratio - 1);
        setScale(nextScale);
        setPan(clampCurrentPan(nextPanX, nextPanY, nextScale));
      } else {
        setScale(nextScale);
        setPan((cur) => clampCurrentPan(cur.x, cur.y, nextScale));
      }
    },
    [clampCurrentPan, pan.x, pan.y, scale],
  );

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') {
          e.stopPropagation();
          closeLightbox();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeLightbox();
      } else if (e.key === 'ArrowLeft' && lightbox.images.length > 1) {
        setIndex((prev) => (prev - 1 + lightbox.images.length) % lightbox.images.length);
      } else if (e.key === 'ArrowRight' && lightbox.images.length > 1) {
        setIndex((prev) => (prev + 1) % lightbox.images.length);
      } else if (e.key === '+' || e.key === '=') {
        applyScaleAtFocal(scale + 0.5);
      } else if (e.key === '-') {
        applyScaleAtFocal(scale - 0.5);
      } else if (e.key === '0') {
        resetTransform();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox, closeLightbox, scale, applyScaleAtFocal]);

  const currentIdx =
    lightbox && lightbox.images.length > 0
      ? Math.max(0, Math.min(index, lightbox.images.length - 1))
      : 0;
  const current = lightbox?.images[currentIdx];
  const currentKey = current ? `${current.id}:${current.path ?? current.src}` : '';
  const currentResolvedSrc = current ? (resolvedMap[currentKey] || current.src) : '';
  const isVideo = current?.kind === 'video' || /\.(mp4|mov|webm|mkv|avi|m4v|ogv)(\?.*)?$/i.test(current?.name ?? '');

  useEffect(() => {
    if (!current || !current.path || isVideo) return;
    if (current.src.startsWith('data:') || resolvedMap[currentKey]) return;
    let cancelled = false;
    void api
      .readAttachmentImage(current.path)
      .then((res) => {
        if (!cancelled && res?.dataUrl) {
          setResolvedMap((prev) => ({ ...prev, [currentKey]: res.dataUrl }));
        }
      })
      .catch(() => {
        if (!cancelled && current.path) {
          setResolvedMap((prev) => ({ ...prev, [currentKey]: api.transport.assetUrl(current.path!) }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [current, currentKey, isVideo, resolvedMap]);

  if (!lightbox || lightbox.images.length === 0 || !current) return null;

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
          const res = await api.readAttachmentImage(current.path);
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
      const prompt = current.path
        ? `[${isVideo ? 'Video' : 'Image'}: ${current.name}]\n${txt}`
        : `[${isVideo ? 'Video' : 'Image'}: ${current.name}]\n${txt}`;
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

  const applyScale = (nextRaw: number) => applyScaleAtFocal(nextRaw);

  return (
    <div
      data-testid="lightbox-modal"
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      style={{
        opacity: dismissOffsetY > 0 ? Math.max(0.35, 1 - dismissOffsetY / 260) : 1,
      }}
      className="fixed inset-0 z-[70] bg-black/92 text-white flex flex-col select-none transition-opacity"
      onClick={closeLightbox}
    >
      {chromeVisible && (
        <div
          data-testid="lightbox-header"
          className="flex items-center justify-between px-4 py-3 border-b border-white/10"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-sm font-medium truncate">
            {current.name} ({currentIdx + 1}/{lightbox.images.length})
          </div>
          <div className="flex items-center gap-2">
            {!isVideo && (
              <>
                <button
                  type="button"
                  onClick={() => applyScale(scale - 0.5)}
                  disabled={scale <= 1}
                  aria-label="Zoom out"
                  className="h-9 px-2.5 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={resetTransform}
                  className="h-9 px-2.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-mono cursor-pointer flex items-center gap-1"
                >
                  <span>{Math.round(scale * 100)}%</span>
                  {scale > 1 && <RotateCcw className="w-3 h-3 opacity-80" />}
                </button>
                <button
                  type="button"
                  onClick={() => applyScale(scale + 0.5)}
                  disabled={scale >= 5}
                  aria-label="Zoom in"
                  className="h-9 px-2.5 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="lightbox-copy-btn"
                  onClick={() => void handleCopyImage()}
                  className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs cursor-pointer"
                >
                  {copiedImg ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedImg ? bi('已复制', 'Copied', lang) : bi('复制图片', 'Copy Image', lang)}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleDownloadOne()}
              className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{bi('保存', 'Save', lang)}</span>
            </button>
            {lightbox.images.length >= 2 && !isVideo && (
              <button
                type="button"
                data-testid="lightbox-zip-btn"
                disabled={downloading}
                onClick={() => void handleBatchZip()}
                className="h-9 px-3 rounded-full bg-white text-black font-semibold flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <FolderDown className="w-4 h-4" />
                <span>{downloading ? '…' : bi('全部打包 ZIP', 'Download ZIP', lang)}</span>
              </button>
            )}
            <button
              type="button"
              onClick={closeLightbox}
              aria-label="Close"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <div
        ref={viewportRef}
        data-testid="lightbox-viewport"
        className="flex-1 flex items-center justify-center relative overflow-hidden p-6"
        onClick={(e) => {
          e.stopPropagation();
          if (dragOriginRef.current?.moved || swipeDismissOriginRef.current?.moved) return;
          setChromeVisible((v) => !v);
        }}
        onWheel={(e) => {
          if (isVideo) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.25 : -0.25;
          applyScaleAtFocal(scale + delta, e.clientX, e.clientY);
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2 && !isVideo) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            pinchDistRef.current = { dist: Math.hypot(dx, dy) || 1, startScale: scale };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchDistRef.current && !isVideo) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            const cur = Math.hypot(dx, dy) || 1;
            applyScaleAtFocal(pinchDistRef.current.startScale * (cur / pinchDistRef.current.dist));
          }
        }}
        onTouchEnd={() => {
          pinchDistRef.current = null;
        }}
        onPointerDown={(e) => {
          if (scale > 1 && !isVideo) {
            setDragging(true);
            dragOriginRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y, moved: false };
          } else {
            swipeDismissOriginRef.current = { x: e.clientX, y: e.clientY, moved: false };
          }
        }}
        onPointerMove={(e) => {
          if (dragging && dragOriginRef.current) {
            const dx = e.clientX - dragOriginRef.current.x;
            const dy = e.clientY - dragOriginRef.current.y;
            if (Math.hypot(dx, dy) > 4) dragOriginRef.current.moved = true;
            setPan(clampCurrentPan(dragOriginRef.current.panX + dx, dragOriginRef.current.panY + dy, scale));
          } else if (swipeDismissOriginRef.current && scale === 1) {
            const dy = e.clientY - swipeDismissOriginRef.current.y;
            if (dy > 8) {
              swipeDismissOriginRef.current.moved = true;
              setDismissOffsetY(Math.min(220, dy));
            }
          }
        }}
        onPointerUp={() => {
          setDragging(false);
          if (dismissOffsetY > 80) {
            closeLightbox();
          } else {
            setDismissOffsetY(0);
          }
          setTimeout(() => {
            dragOriginRef.current = null;
            swipeDismissOriginRef.current = null;
          }, 0);
        }}
        onPointerCancel={() => {
          setDragging(false);
          setDismissOffsetY(0);
          dragOriginRef.current = null;
          swipeDismissOriginRef.current = null;
        }}
      >
        {chromeVisible && lightbox.images.length > 1 && (
          <button
            type="button"
            data-testid="lightbox-prev-btn"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((currentIdx - 1 + lightbox.images.length) % lightbox.images.length);
            }}
            className="absolute left-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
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
              transform: dismissOffsetY > 0 ? `translateY(${dismissOffsetY}px)` : undefined,
            }}
            className="max-w-full max-h-full rounded-lg bg-black shadow-2xl"
          />
        ) : currentResolvedSrc ? (
          <img
            ref={mediaRef}
            src={currentResolvedSrc}
            alt={current.name}
            draggable={false}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y + dismissOffsetY}px, 0) scale(${scale})`,
            }}
            className={`max-w-full max-h-full rounded-lg object-contain ${
              dragging ? '' : 'transition-transform duration-150'
            } ${scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              applyScaleAtFocal(scale > 1 ? 1 : 2.5, e.clientX, e.clientY);
            }}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-white/70 text-sm">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span>{current.name}</span>
          </div>
        )}

        {chromeVisible && lightbox.images.length > 1 && (
          <button
            type="button"
            data-testid="lightbox-next-btn"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((currentIdx + 1) % lightbox.images.length);
            }}
            className="absolute right-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label="Next"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {chromeVisible && current.caption && (
          <div
            data-testid="lightbox-caption"
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-lg px-4 py-1.5 rounded-full bg-black/70 backdrop-blur-md text-xs text-white/95 text-center"
          >
            {current.caption}
          </div>
        )}
      </div>

      {chromeVisible && (
        <div
          className="border-t border-white/10 bg-black/60 backdrop-blur-md"
          onClick={(e) => e.stopPropagation()}
        >
          {targetAgentId && (
            <form
              data-testid="lightbox-quick-message-bar"
              onSubmit={handleSendQuickMessage}
              className="px-4 py-2.5 max-w-xl mx-auto flex items-center gap-2"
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
                className="flex-1 h-9 px-3.5 rounded-full bg-white/12 border border-white/15 text-[13px] text-white placeholder:text-white/55 outline-none focus:border-white/40"
              />
              <button
                type="submit"
                data-testid="lightbox-quick-message-send"
                disabled={!quickPrompt.trim() || sendingQuick}
                className="h-9 px-3.5 rounded-full bg-white text-black text-[12.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{bi('发送', 'Send', lang)}</span>
              </button>
            </form>
          )}

          {lightbox.images.length > 1 && (
            <div className="px-4 pb-2.5 flex items-center justify-center gap-2 overflow-x-auto">
              {lightbox.images.map((item, idx) => {
                const key = `${item.id}:${item.path ?? item.src}`;
                const thumb = resolvedMap[key] || item.src;
                const active = idx === currentIdx;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={item.name}
                    onClick={() => setIndex(idx)}
                    className={`w-12 h-12 rounded-lg overflow-hidden border-2 transition shrink-0 cursor-pointer bg-white/5 ${
                      active ? 'border-white scale-105' : 'border-transparent opacity-60 hover:opacity-90'
                    }`}
                  >
                    {thumb ? (
                      <img src={thumb} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-white/70 px-1 truncate block">{item.name}</span>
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
