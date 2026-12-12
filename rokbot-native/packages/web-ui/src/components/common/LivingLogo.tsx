import React, { useId } from 'react';
import { LOGO_ANIMATION, type LogoAnimationState } from '@rokbot/design-tokens';

export interface RokBotLivingLogoProps {
  state?: LogoAnimationState;
  size?: number;
  className?: string;
}

export const RokBotLivingLogo: React.FC<RokBotLivingLogoProps> = ({
  state = 'idle',
  size = 56,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const spec = LOGO_ANIMATION[state] ?? LOGO_ANIMATION.idle;

  const haloColor =
    state === 'success'
      ? '#16A34A'
      : state === 'error'
        ? '#DC2626'
        : state === 'thinking'
          ? '#06B6D4'
          : '#2563EB';

  const beaconColor =
    state === 'success'
      ? '#22C55E'
      : state === 'error'
        ? '#EF4444'
        : state === 'connecting'
          ? '#38BDF8'
          : state === 'thinking'
            ? '#22D3EE'
            : '#38BDF8';

  const spinDuration = `${spec.cycleMs}ms`;

  return (
    <div
      data-testid="rokbot-living-logo"
      data-logo-state={state}
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
        aria-label="RokBot"
      >
        <defs>
          <linearGradient id={`${uid}-tile`} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1B1E28" />
            <stop offset="100%" stopColor="#0E1016" />
          </linearGradient>
          <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={haloColor} stopOpacity="0.34" />
            <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Ambient radial halo */}
        <circle
          cx="32"
          cy="32"
          r="30"
          fill={`url(#${uid}-glow)`}
          className={state === 'idle' ? 'rok-living-breathe' : 'rok-living-beacon'}
          style={{ animationDuration: spinDuration }}
        />

        {/* Orbiting status ring when connecting / thinking */}
        {(state === 'connecting' || state === 'thinking') && (
          <g
            className="rok-living-orbit-fast"
            style={{ animationDuration: state === 'connecting' ? '1200ms' : '1800ms' }}
          >
            <circle
              cx="32"
              cy="32"
              r="28.5"
              stroke={haloColor}
              strokeWidth="1.75"
              strokeDasharray="24 148"
              strokeLinecap="round"
              opacity="0.88"
            />
          </g>
        )}

        {/* Rounded glass chassis tile */}
        <rect
          x="7"
          y="7"
          width="50"
          height="50"
          rx="16"
          fill={`url(#${uid}-tile)`}
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1.2"
          className={state === 'idle' ? 'rok-living-breathe' : undefined}
        />

        {/* Corner status beacon */}
        <circle
          cx="48.5"
          cy="15.5"
          r="3.2"
          fill={beaconColor}
          className="rok-living-beacon"
          style={{ animationDuration: spinDuration }}
        />

        {/* Signature RokBot tilted pill eyes */}
        <g
          transform="rotate(-11 32 33)"
          className={state === 'thinking' ? 'rok-living-breathe' : undefined}
        >
          <rect x="22" y="25.5" width="6.2" height="14" rx="3.1" fill="#FFFFFF" />
          <rect x="35.8" y="25.5" width="6.2" height="14" rx="3.1" fill="#FFFFFF" />
        </g>

        {/* Subtle status glyph overlay for success / error */}
        {state === 'success' && (
          <circle cx="48.5" cy="15.5" r="5.5" stroke="#22C55E" strokeWidth="1.3" opacity="0.5" />
        )}
        {state === 'error' && (
          <circle cx="48.5" cy="15.5" r="5.5" stroke="#EF4444" strokeWidth="1.3" opacity="0.65" />
        )}
      </svg>
    </div>
  );
};
