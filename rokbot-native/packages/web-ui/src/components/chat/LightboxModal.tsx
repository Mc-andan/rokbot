import React, { useState } from 'react';
import { zipSync } from 'fflate';
import { ChevronLeft, ChevronRight, Download, FolderDown, X, ZoomIn, ZoomOut } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';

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
  const [zoomed, setZoomed] = useState(false);
  const [downloading, setDownloading] = useState(false);

  if (!lightbox || lightbox.images.length === 0) return null;

  const currentIdx = Math.min(index || lightbox.index, lightbox.images.length - 1);
  const current = lightbox.images[currentIdx]!;

  const handleDownloadOne = async () => {
    try {
      if (current.src.startsWith('data:')) {
        await api.transport.saveFile(current.name, decodeDataUrlBytes(current.src), 'image/png');
      } else {
        const resp = await fetch(current.src, { credentials: 'include' });
        const buf = new Uint8Array(await resp.arrayBuffer());
        await api.transport.saveFile(current.name, buf, 'image/png');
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

  return (
    <div
      data-testid="lightbox-modal"
      className="fixed inset-0 z-[70] bg-black/90 text-white flex flex-col"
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
            onClick={() => setZoomed((z) => !z)}
            className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs cursor-pointer"
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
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
        className="flex-1 flex items-center justify-center relative overflow-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {lightbox.images.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((currentIdx - 1 + lightbox.images.length) % lightbox.images.length)}
            className="absolute left-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label="Previous"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={current.src}
          alt={current.name}
          className={`transition-transform duration-200 rounded-lg object-contain ${
            zoomed ? 'max-w-none scale-150 cursor-zoom-out' : 'max-w-full max-h-full cursor-zoom-in'
          }`}
          onClick={() => setZoomed((z) => !z)}
        />

        {lightbox.images.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((currentIdx + 1) % lightbox.images.length)}
            className="absolute right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
            aria-label="Next"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};
