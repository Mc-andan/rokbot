import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  maxWidthClass?: string;
  testId?: string;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  maxWidthClass = 'max-w-md',
  testId,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid={testId}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[1px] sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${maxWidthClass} max-h-[92vh] flex flex-col bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-t-[28px] sm:rounded-[20px] shadow-2xl overflow-hidden`}
      >
        {title !== undefined && (
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--rok-border)] bg-[var(--rok-bg-header)]">
            <h2 className="text-[17px] font-semibold text-[var(--rok-text-primary)] truncate">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭 / Close"
              className="rok-circle-btn !w-8 !h-8"
              data-testid={testId ? `${testId}-close` : undefined}
            >
              <X className="w-4 h-4 text-[var(--rok-text-primary)]" />
            </button>
          </div>
        )}
        <div className="overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};
