import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface RokBotSelectOption {
  value: string;
  label: string;
  subtitle?: string;
}

export const RokBotSelect: React.FC<{
  id?: string;
  testId?: string;
  value: string;
  options: RokBotSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
}> = ({
  id,
  testId,
  value,
  options,
  onChange,
  placeholder = '请选择',
  searchable,
  searchPlaceholder = '搜索…',
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; width: number }>({
    left: 0,
    top: 0,
    width: 220,
  });

  const showSearch = searchable ?? options.length > 8;
  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(q)),
    );
  }, [options, query]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const width = Math.max(rect.width, 180);
    const estH = Math.min(288, filtered.length * 36 + (showSearch ? 48 : 16));
    const spaceBelow = vh - rect.bottom - 10;
    const openUp = spaceBelow < estH && rect.top > estH + 12;
    const left = Math.max(8, Math.min(vw - width - 8, rect.left));
    const top = openUp ? Math.max(8, rect.top - estH - 6) : Math.min(vh - estH - 8, rect.bottom + 6);
    setCoords({ left, top, width });
  }, [open, filtered.length, showSearch]);

  useEffect(() => {
    if (!open) return;
    if (showSearch) {
      const raf = requestAnimationFrame(() => searchRef.current?.focus());
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
      setQuery('');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        data-testid={testId}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
          setQuery('');
        }}
        className={`w-full h-10 px-3 rounded-[12px] border transition flex items-center justify-between gap-2 text-[13.5px] text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? 'border-[var(--rok-text-primary)]/40 bg-[var(--rok-bg-card)] ring-2 ring-[var(--rok-text-primary)]/10'
            : 'border-[var(--rok-border-subtle)] bg-[var(--rok-bg-surface-2)]/75 hover:bg-[var(--rok-bg-surface-2)]'
        } ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-[var(--rok-text-primary)]' : 'text-[var(--rok-text-muted)]'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[var(--rok-text-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            data-testid={testId ? `${testId}-listbox` : 'rokbot-select-listbox'}
            style={{ left: coords.left, top: coords.top, width: coords.width }}
            className="fixed z-[95] rounded-[14px] bg-[#FFFFFF] dark:bg-[#1E1E22] border border-[var(--rok-border)] shadow-[0_14px_38px_rgba(0,0,0,0.20)] overflow-hidden"
          >
            {showSearch && (
              <div className="p-2 border-b border-[var(--rok-border-subtle)]">
                <div className="h-8 px-2.5 rounded-[9px] bg-[var(--rok-bg-surface-2)] flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-[var(--rok-text-muted)] shrink-0" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full bg-transparent text-[12.5px] text-[var(--rok-text-primary)] placeholder:text-[var(--rok-text-muted)] outline-none"
                  />
                </div>
              </div>
            )}
            <div className="max-h-[232px] overflow-y-auto p-1.5 space-y-0.5">
              {filtered.length === 0 ? (
                <div className="px-3 py-4 text-center text-[12px] text-[var(--rok-text-muted)]">
                  无匹配项
                </div>
              ) : (
                filtered.map((opt) => {
                  const selected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                        setQuery('');
                      }}
                      className={`w-full px-2.5 py-2 rounded-[9px] flex items-center justify-between gap-2 text-left text-[13px] cursor-pointer transition ${
                        selected
                          ? 'bg-[#F0F1F4] dark:bg-[#2C2C34] font-semibold text-[var(--rok-text-primary)]'
                          : 'text-[var(--rok-text-primary)] hover:bg-[#F6F6F8] dark:hover:bg-[#26262C]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{opt.label}</span>
                        {opt.subtitle && (
                          <span className="block truncate text-[11px] text-[var(--rok-text-muted)] font-normal">
                            {opt.subtitle}
                          </span>
                        )}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--rok-text-primary)]" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
