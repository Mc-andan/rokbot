/**
 * Organic avatar silhouettes, expressed as objectBoundingBox-space (0..1) SVG paths
 * so they can be applied as a CSS `clip-path: url(#…)` on any square avatar.
 */
export type AvatarShapeId = 'circle' | 'blob' | 'cloud' | 'hex' | 'heart' | 'star' | 'tile';

function starPath(): string {
  const cx = 0.5;
  const cy = 0.53;
  const outer = 0.49;
  const inner = 0.25;
  const pts: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(4)},${(cy + r * Math.sin(a)).toFixed(4)}`);
  }
  return `M${pts.join(' L')} Z`;
}

export const AVATAR_SHAPES: ReadonlyArray<{ id: AvatarShapeId; zh: string; en: string; path: string }> = [
  { id: 'blob', zh: '软泥', en: 'Blob', path: 'M0.52,0.03 C0.76,0.02 0.97,0.2 0.96,0.46 C0.95,0.72 0.82,0.97 0.54,0.97 C0.26,0.97 0.03,0.8 0.04,0.5 C0.05,0.22 0.28,0.04 0.52,0.03 Z' },
  { id: 'cloud', zh: '云朵', en: 'Cloud', path: 'M0.26,0.88 C0.08,0.88 0.02,0.64 0.17,0.54 C0.11,0.3 0.34,0.14 0.5,0.28 C0.6,0.06 0.9,0.17 0.85,0.45 C1.01,0.52 0.99,0.86 0.76,0.88 Z' },
  { id: 'hex', zh: '六边', en: 'Hex', path: 'M0.5,0.02 L0.93,0.26 L0.93,0.74 L0.5,0.98 L0.07,0.74 L0.07,0.26 Z' },
  { id: 'heart', zh: '爱心', en: 'Heart', path: 'M0.5,0.93 C0.1,0.63 0.02,0.4 0.12,0.24 C0.22,0.08 0.42,0.1 0.5,0.28 C0.58,0.1 0.78,0.08 0.88,0.24 C0.98,0.4 0.9,0.63 0.5,0.93 Z' },
  { id: 'star', zh: '星形', en: 'Star', path: starPath() },
  { id: 'tile', zh: '方块', en: 'Tile', path: 'M0.3,0.04 H0.7 C0.88,0.04 0.96,0.12 0.96,0.3 V0.7 C0.96,0.88 0.88,0.96 0.7,0.96 H0.3 C0.12,0.96 0.04,0.88 0.04,0.7 V0.3 C0.04,0.12 0.12,0.04 0.3,0.04 Z' },
];

const BY_ID = new Map(AVATAR_SHAPES.map((s) => [s.id, s]));

export function resolveAvatarShape(raw?: string | null) {
  if (!raw) return null;
  return BY_ID.get(raw as AvatarShapeId) ?? null;
}

/** 7 vibrant swatches for new Bot avatars. */
export const AVATAR_SWATCHES = [
  '#2563EB',
  '#7C3AED',
  '#DB2777',
  '#F97316',
  '#10B981',
  '#06B6D4',
  '#F59E0B',
] as const;
