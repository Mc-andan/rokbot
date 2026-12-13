import React, { useEffect, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import { ChevronLeft, ChevronRight, Download, FolderDown, Loader2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { bi } from '@/lib/i18n';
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

export const LightboxModal: React.FC = () => {
  const lightbox = useUiStore((s) => s.lightbox);
  const closeLightbox = useUiStore((s) => s.closeLightbox);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);

  const [index, setIndex] = useState(0);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [resolvedMap, setResolvedMap] = useState<Record<string, string>>({});

  const dragOriginRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pinchDistRef = useRef<{ dist: number; startScale: number } | null>(null);

  const resetTransform = () => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    setIndex(lightbox?.index ?? 0);
    resetTransform();
  }, [lightbox]);

  useEffect(() => {
    resetTransform();
  }, [index]);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeLightbox();
      } else if (e.key === 'ArrowLeft' && lightbox.images.length > 1) {
        setIndex((prev) => (prev - 1 + lightbox.images.length) % lightbox.images.length);
      } else if (e.key === 'ArrowRight' && lightbox.images.length > 1) {
        setIndex((prev) => (prev + 1) % lightbox.images.length);
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(5, Number((s + 0.5).toFixed(2))));
      } else if (e.key === '-') {
        setScale((s) => {
          const next = Math.max(1, Number((s - 0.5).toFixed(2)));
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === '0') {
        resetTransform();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox, closeLightbox]);

  const currentIdx =
    lightbox && lightbox.images.length > 0
      ? Math.max(0, Math.min(index, lightbox.images.length - 1))
      : 0;
  const current = lightbox?.images[currentIdx];
  const currentKey = current ? `${current.id}:${current.path ?? current.src}` : '';
  const currentResolvedSrc = current ? (resolvedMap[currentKey] || current.src) : '';

  useEffect(() => {
    if (!current || !current.path) return;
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
  }, [current, currentKey, resolvedMap]);

  if (!lightbox || lightbox.images.length === 0 || !current) return null;

  const handleDownloadOne = async () => {
    try {
      let src = currentResolvedSrc;
      if (!src.startsWith('data:') && current.path) {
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

  const applyScale = (nextRaw: number) => {
    const next = Math.max(1, Math.min(5, Number(nextRaw.toFixed(2))));
    setScale(next);
    if (next <= 1) setPan({ x: 0, y: 0 });
  };

  return (
    <div
      data-testid="lightbox-modal"
      role="dialog"
      aria-modal="true"
      aria-label={current.name}
      className="fixed inset-0 z-[70] bg-black/92 text-white flex flex-col select-none"
      onClick={closeLightbox}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-sm font-medium truncate">
          {current.name} ({currentIdx + 1}/{lightbox.images.length})
        </div>
        <div className="flex items-center gap-2">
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
            onClick={() => void handleDownloadOne()}
            className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{bi('保存', 'Save', lang)}</span>
          </button>
          {lightbox.images.length >= 2 && (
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

      <div
        className="flex-1 flex items-center justify-center relative overflow-hidden p-6"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.25 : -0.25;
          applyScale(scale + delta);
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            pinchDistRef.current = { dist: Math.hypot(dx, dy) || 1, startScale: scale };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchDistRef.current) {
            const dx = e.touches[0]!.clientX - e.touches[1]!.clientX;
            const dy = e.touches[0]!.clientY - e.touches[1]!.clientY;
            const cur = Math.hypot(dx, dy) || 1;
            applyScale(pinchDistRef.current.startScale * (cur / pinchDistRef.current.dist));
          }
        }}
        onTouchEnd={() => {
          pinchDistRef.current = null;
        }}
        onPointerDown={(e) => {
          if (scale <= 1) return;
          setDragging(true);
          dragOriginRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
        }}
        onPointerMove={(e) => {
          if (!dragging || !dragOriginRef.current) return;
          setPan({
            x: dragOriginRef.current.panX + (e.clientX - dragOriginRef.current.x),
            y: dragOriginRef.current.panY + (e.clientY - dragOriginRef.current.y),
          });
        }}
        onPointerUp={() => {
          setDragging(false);
          dragOriginRef.current = null;
        }}
        onPointerCancel={() => {
          setDragging(false);
          dragOriginRef.current = null;
        }}
      >
        {lightbox.images.length > 1 && (
          <button
            type="button"
            data-testid="lightbox-prev-btn"
            onClick={() => setIndex((currentIdx - 1 + lightbox.images.length) % lightbox.images.length)}
            className="absolute left-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label="Previous"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {currentResolvedSrc ? (
          <img
            src={currentResolvedSrc}
            alt={current.name}
            draggable={false}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            }}
            className={`max-w-full max-h-full rounded-lg object-contain ${
              dragging ? '' : 'transition-transform duration-150'
            } ${scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
            onDoubleClick={() => applyScale(scale > 1 ? 1 : 2.5)}
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-white/70 text-sm">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span>{current.name}</span>
          </div>
        )}

        {lightbox.images.length > 1 && (
          <button
            type="button"
            data-testid="lightbox-next-btn"
            onClick={() => setIndex((currentIdx + 1) % lightbox.images.length)}
            className="absolute right-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label="Next"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {lightbox.images.length > 1 && (
        <div
          className="px-4 py-2.5 border-t border-white/10 flex items-center justify-center gap-2 overflow-x-auto"
          onClick={(e) => e.stopPropagation()}
        >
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
  );
};
