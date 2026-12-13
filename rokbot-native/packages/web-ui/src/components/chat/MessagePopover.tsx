import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SmilePlus } from 'lucide-react';
import {
  PICKER_REACTIONS,
  QUICK_REACTIONS,
  computePopoverPosition,
  type Rect,
} from '@/lib/reactions';

export interface MessagePopoverAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  dividerBefore?: boolean;
}

export interface MessagePopoverProps {
  anchor: Rect;
  align?: 'start' | 'end';
  /** Emojis the current user already applied (rendered with an active highlight). */
  activeEmojis: string[];
  actions: MessagePopoverAction[];
  onReact: (emoji: string) => void;
  onClose: () => void;
  moreLabel?: string;
  reactionsOnly?: boolean;
  testId?: string;
}

const POPOVER_WIDTH = 252;

/**
 * Anchored message popover: frosted 6-emoji quick reaction bar (+ 28-emoji picker)
 * above a delicate action menu. Position is clamped inside the viewport.
 */
export const MessagePopover: React.FC<MessagePopoverProps> = ({
  anchor,
  align = 'start',
  activeEmojis,
  actions,
  onReact,
  onClose,
  moreLabel = 'More reactions',
  reactionsOnly = false,
  testId = 'message-popover',
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; placement: 'below' | 'above' }>(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    return computePopoverPosition(anchor, { width: POPOVER_WIDTH, height: 300 }, { width: vw, height: vh }, { align });
  });

  useLayoutEffect(() => {
    const el = ref.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const height = el?.offsetHeight || 300;
    const width = el?.offsetWidth || POPOVER_WIDTH;
    setPos(computePopoverPosition(anchor, { width, height }, { width: vw, height: vh }, { align }));
  }, [anchor, align, pickerOpen]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onResize = () => onClose();
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [onClose]);

  const active = new Set(activeEmojis);

  const emojiButton = (emoji: string, size: 'lg' | 'md') => (
    <button
      key={emoji}
      type="button"
      data-testid={`${size === 'lg' ? 'reaction' : 'picker'}-option-${emoji}`}
      aria-label={emoji}
      aria-pressed={active.has(emoji)}
      onClick={() => {
        onReact(emoji);
        onClose();
      }}
      className={`rok-reaction-btn flex items-center justify-center rounded-full cursor-pointer ${
        size === 'lg' ? 'w-8 h-8 text-[19px]' : 'w-8 h-8 text-[18px]'
      } ${
        active.has(emoji)
          ? 'bg-[var(--rok-text-primary)]/12 ring-1 ring-[var(--rok-text-primary)]/40'
          : 'hover:bg-[var(--rok-bg-surface-2)]'
      }`}
    >
      {emoji}
    </button>
  );

  return createPortal(
    <div
      data-testid={`${testId}-backdrop`}
      className="fixed inset-0 z-[70]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        ref={ref}
        data-testid={testId}
        data-placement={pos.placement}
        style={
          {
            left: pos.left,
            top: pos.top,
            width: POPOVER_WIDTH,
            '--rok-pop-origin': pos.placement === 'below' ? '50% 0%' : '50% 100%',
          } as React.CSSProperties
        }
        className="rok-pop-spring fixed flex flex-col gap-1.5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Frosted quick-reaction pill bar */}
        <div
          data-testid="reaction-bar"
          className="rok-pop-glass rounded-full px-2 py-1 flex items-center justify-between gap-0.5"
        >
          {QUICK_REACTIONS.map((e) => emojiButton(e, 'lg'))}
          <button
            type="button"
            data-testid="reaction-more-btn"
            aria-label={moreLabel}
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((v) => !v)}
            className={`rok-reaction-btn w-8 h-8 rounded-full flex items-center justify-center cursor-pointer text-[var(--rok-text-secondary)] ${
              pickerOpen ? 'bg-[var(--rok-bg-surface-2)]' : 'hover:bg-[var(--rok-bg-surface-2)]'
            }`}
          >
            <SmilePlus className="w-4 h-4" />
          </button>
        </div>

        {pickerOpen && (
          <div
            data-testid="reaction-picker"
            className="rok-pop-glass rok-pop-spring rounded-[18px] p-2 grid grid-cols-7 gap-0.5 justify-items-center"
          >
            {PICKER_REACTIONS.map((e) => emojiButton(e, 'md'))}
          </div>
        )}

        {/* Action menu */}
        {!reactionsOnly && actions.length > 0 && (
          <div
            data-testid="message-action-menu"
            className="rok-pop-glass rounded-[16px] py-1.5 text-[13.5px] overflow-hidden"
          >
            {actions.map((a) => (
              <React.Fragment key={a.id}>
                {a.dividerBefore && <div className="my-1 border-t border-[var(--rok-border-subtle)]" />}
                <button
                  type="button"
                  data-testid={`message-action-${a.id}`}
                  onClick={() => {
                    a.onSelect();
                    onClose();
                  }}
                  className={`rok-menu-item w-full pl-3.5 pr-3.5 py-2 flex items-center gap-2.5 text-left cursor-pointer ${
                    a.danger
                      ? 'text-[var(--rok-danger)] hover:bg-[var(--rok-danger)]/10'
                      : 'text-[var(--rok-text-primary)] hover:bg-[var(--rok-bg-surface-2)]'
                  }`}
                >
                  {a.icon}
                  <span>{a.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

/** Interactive reaction badges rendered under a bubble. */
export const ReactionPills: React.FC<{
  pills: Array<{ emoji: string; count: number; mine: boolean }>;
  onToggle: (emoji: string) => void;
  align?: 'start' | 'end';
}> = ({ pills, onToggle, align = 'start' }) => {
  if (pills.length === 0) return null;
  return (
    <div
      data-testid="reaction-pills"
      className={`flex flex-wrap gap-1 mt-1 px-0.5 ${align === 'end' ? 'justify-end' : 'justify-start'}`}
    >
      {pills.map((p) => (
        <button
          key={p.emoji}
          type="button"
          data-testid={`reaction-pill-${p.emoji}`}
          aria-pressed={p.mine}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(p.emoji);
          }}
          className={`rok-reaction-pill h-6 px-2 rounded-full border text-[12px] font-medium flex items-center gap-1 cursor-pointer ${
            p.mine
              ? 'bg-[var(--rok-text-primary)]/10 border-[var(--rok-text-primary)]/45 text-[var(--rok-text-primary)]'
              : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border)] text-[var(--rok-text-secondary)] hover:border-[var(--rok-text-muted)]'
          }`}
        >
          <span className="text-[13px] leading-none">{p.emoji}</span>
          <span className="tabular-nums">{p.count}</span>
        </button>
      ))}
    </div>
  );
};
