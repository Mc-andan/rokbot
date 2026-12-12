import fs from 'node:fs/promises';
import path from 'node:path';

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

export interface DisplayWorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 820;
const MIN_WIDTH = 520;
const MIN_HEIGHT = 480;

export function sanitizeWindowBounds(
  saved: Partial<WindowBounds> | null | undefined,
  displays: readonly DisplayWorkArea[],
): WindowBounds {
  const width =
    typeof saved?.width === 'number' && Number.isFinite(saved.width)
      ? Math.max(MIN_WIDTH, Math.round(saved.width))
      : DEFAULT_WIDTH;
  const height =
    typeof saved?.height === 'number' && Number.isFinite(saved.height)
      ? Math.max(MIN_HEIGHT, Math.round(saved.height))
      : DEFAULT_HEIGHT;
  const isMaximized = saved?.isMaximized === true;

  if (typeof saved?.x !== 'number' || typeof saved?.y !== 'number' || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    return { width, height, isMaximized };
  }

  const x = Math.round(saved.x);
  const y = Math.round(saved.y);

  // Ensure at least a 100x80 corner of the window remains visible on some active display.
  if (displays.length > 0) {
    const visible = displays.some((d) => {
      const overlapW = Math.min(x + width, d.x + d.width) - Math.max(x, d.x);
      const overlapH = Math.min(y + height, d.y + d.height) - Math.max(y, d.y);
      return overlapW >= 100 && overlapH >= 80;
    });
    if (!visible) {
      return { width, height, isMaximized };
    }
  }

  return { x, y, width, height, isMaximized };
}

export class WindowStateStore {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async load(displays: readonly DisplayWorkArea[]): Promise<WindowBounds> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<WindowBounds>;
      return sanitizeWindowBounds(parsed, displays);
    } catch {
      return sanitizeWindowBounds(null, displays);
    }
  }

  async save(bounds: WindowBounds): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(bounds, null, 2), 'utf8');
  }
}
