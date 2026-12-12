import React from 'react';

export interface RokBotSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
  size?: 'sm' | 'md';
}

/**
 * Unified crisp high-contrast monochrome capsule switch used across
 * Web & Desktop settings, bot details, and connectors.
 */
export const RokBotSwitch: React.FC<RokBotSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  testId,
  size = 'md',
}) => {
  const trackW = size === 'sm' ? 'w-9' : 'w-11';
  const trackH = size === 'sm' ? 'h-5' : 'h-6';
  const thumbSize = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const translate = size === 'sm' ? 'translate-x-4' : 'translate-x-5';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={`relative inline-flex shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rok-blue-accent)] ${trackW} ${trackH} ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      }`}
      style={{
        backgroundColor: checked ? 'var(--rok-switch-track-on)' : 'var(--rok-switch-track-off)',
        border: checked ? '1px solid transparent' : '1px solid var(--rok-border)',
      }}
    >
      <span
        aria-hidden="true"
        className={`inline-block rounded-full shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${thumbSize} ${
          checked ? translate : 'translate-x-0'
        }`}
        style={{
          backgroundColor: checked ? 'var(--rok-switch-thumb-on)' : 'var(--rok-switch-thumb-off)',
        }}
      />
    </button>
  );
};
