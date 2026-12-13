/**
 * Message reaction helpers (pure, framework-free so they are trivially unit-testable).
 *
 * Canonical persisted shape on a transcript entry:
 *   reactions:   Record<emoji, count>
 *   myReactions: string[]            (emojis the current user has applied)
 * The reader is tolerant of a few alternative wire shapes sent by hosts.
 */

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '👎'] as const;

export const PICKER_REACTIONS = [
  '👍', '👎', '❤️', '🔥', '😂', '😮', '😢', '😡',
  '🎉', '👏', '🙏', '💯', '🤔', '😍', '😎', '🥳',
  '🤯', '😅', '🙌', '💪', '👀', '✅', '❌', '⭐',
  '🚀', '💡', '😴', '🤝',
] as const;

export interface ReactionPill {
  emoji: string;
  count: number;
  mine: boolean;
}

type ReactionHolder = {
  reactions?: unknown;
  myReactions?: unknown;
};

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/** Normalise whatever the wire gave us into an ordered list of pills. */
export function getReactionPills(entry: unknown): ReactionPill[] {
  const holder = (entry ?? {}) as ReactionHolder;
  const raw = holder.reactions;
  const mineSet = new Set(asStringArray(holder.myReactions));
  const out: ReactionPill[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const r = item as { emoji?: unknown; reaction?: unknown; count?: unknown; mine?: unknown; reacted?: unknown; byMe?: unknown };
      const emoji = typeof r.emoji === 'string' ? r.emoji : typeof r.reaction === 'string' ? r.reaction : '';
      const count = typeof r.count === 'number' ? r.count : 1;
      if (!emoji || count <= 0) continue;
      out.push({ emoji, count, mine: mineSet.has(emoji) || Boolean(r.mine ?? r.reacted ?? r.byMe) });
    }
  } else if (raw && typeof raw === 'object') {
    for (const [emoji, v] of Object.entries(raw as Record<string, unknown>)) {
      const count = typeof v === 'number' ? v : Array.isArray(v) ? v.length : 0;
      if (count <= 0) continue;
      out.push({ emoji, count, mine: mineSet.has(emoji) });
    }
  }
  return out;
}

export function hasReacted(entry: unknown, emoji: string): boolean {
  return getReactionPills(entry).some((p) => p.emoji === emoji && p.mine);
}

/** Returns a new entry with `emoji` toggled for the current user (optimistic). */
export function applyReactionToggle<T extends object>(entry: T, emoji: string): T {
  const pills = getReactionPills(entry);
  const reactions: Record<string, number> = {};
  const mine = new Set<string>();
  for (const p of pills) {
    reactions[p.emoji] = p.count;
    if (p.mine) mine.add(p.emoji);
  }
  if (mine.has(emoji)) {
    mine.delete(emoji);
    const next = (reactions[emoji] ?? 1) - 1;
    if (next <= 0) delete reactions[emoji];
    else reactions[emoji] = next;
  } else {
    mine.add(emoji);
    reactions[emoji] = (reactions[emoji] ?? 0) + 1;
  }
  return { ...entry, reactions, myReactions: [...mine] };
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}

export interface PopoverPosition {
  left: number;
  top: number;
  /** Whether the popover was flipped above its anchor. */
  placement: 'below' | 'above';
}

/**
 * Anchor a popover of `size` to `anchor`, clamped inside the viewport with `margin` padding.
 * Prefers below the anchor, flips above when there is no room.
 * `align` decides which anchor edge the popover lines up with.
 */
export function computePopoverPosition(
  anchor: Rect,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  opts: { margin?: number; gap?: number; align?: 'start' | 'end' } = {},
): PopoverPosition {
  const margin = opts.margin ?? 8;
  const gap = opts.gap ?? 6;
  const align = opts.align ?? 'start';

  let left = align === 'end' ? anchor.right - size.width : anchor.left;
  left = Math.max(margin, Math.min(left, viewport.width - size.width - margin));

  let placement: 'below' | 'above' = 'below';
  let top = anchor.bottom + gap;
  if (top + size.height > viewport.height - margin) {
    const above = anchor.top - gap - size.height;
    if (above >= margin) {
      top = above;
      placement = 'above';
    } else {
      top = Math.max(margin, viewport.height - size.height - margin);
    }
  }
  return { left, top, placement };
}

/** A point (e.g. right-click) is just a zero-size anchor. */
export function pointAnchor(x: number, y: number): Rect {
  return { left: x, right: x, top: y, bottom: y, width: 0, height: 0 };
}
