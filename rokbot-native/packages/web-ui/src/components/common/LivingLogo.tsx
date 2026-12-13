import React, { useId } from 'react';
import { LOGO_ANIMATION, type LogoAnimationState } from '@rokbot/design-tokens';

export interface RokBotLivingLogoProps {
  state?: LogoAnimationState;
  size?: number;
  className?: string;
}

const CHASSIS_PATH =
  'M 340 148 C 408 148 476 144 540 144 C 618 144 664 60 756 56 C 836 52 892 104 884 176 C 878 214 932 272 956 368 C 964 464 960 564 948 656 C 928 816 820 924 636 944 C 532 956 424 960 324 952 C 156 938 76 836 68 668 C 62 548 64 424 72 336 C 84 200 184 148 340 148 Z';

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
          : state === 'connecting'
            ? '#2563EB'
            : '#38BDF8';

  const beaconColor =
    state === 'success'
      ? '#22C55E'
      : state === 'error'
        ? '#EF4444'
        : state === 'thinking'
          ? '#22D3EE'
          : '#38BDF8';

  const spinDuration = `${spec.cycleMs}ms`;
  const eyeColor = state === 'error' ? '#FEE2E2' : '#F5F5F4';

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
        viewBox="0 0 1024 1024"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible"
        aria-label="RokBot"
      >
        <defs>
          <linearGradient
            id={`${uid}-tile`}
            x1="287.55"
            y1="-104.66"
            x2="736.45"
            y2="1128.66"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#F4FBFE" />
            <stop offset="100%" stopColor="#C9EEF7" />
          </linearGradient>
          <linearGradient
            id={`${uid}-chassis`}
            x1="512"
            y1="56"
            x2="512"
            y2="960"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#242936" />
            <stop offset="100%" stopColor="#12141B" />
          </linearGradient>
          <radialGradient id={`${uid}-glow`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={haloColor} stopOpacity="0.34" />
            <stop offset="100%" stopColor={haloColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Soft breathing aurora glow */}
        <circle
          cx="512"
          cy="512"
          r="508"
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
              cx="512"
              cy="512"
              r="476"
              stroke={haloColor}
              strokeOpacity="0.24"
              strokeWidth="28"
            />
            <circle
              cx="512"
              cy="512"
              r="476"
              stroke={beaconColor}
              strokeWidth="34"
              strokeDasharray="620 2400"
              strokeLinecap="round"
              opacity="0.92"
            />
          </g>
        )}

        {state === 'success' && (
          <circle
            cx="512"
            cy="512"
            r="468"
            stroke={beaconColor}
            strokeWidth="26"
            opacity="0.45"
          />
        )}

        {/* Badge + organic chassis group (~80% of 1024 viewBox so aura & orbit fit cleanly) */}
        <g
          transform="translate(512 512) scale(0.80) translate(-512 -512)"
          className={state === 'idle' ? 'rok-living-breathe-idle' : state === 'thinking' ? 'rok-living-breathe' : undefined}
        >
          {/* Ice-blue frosted squircle badge without chunky inner borders */}
          <rect width="1024" height="1024" rx="296" fill={`url(#${uid}-tile)`} />
          <rect
            x="5"
            y="5"
            width="1014"
            height="1014"
            rx="291"
            fill="none"
            stroke="#0E4A5C"
            strokeOpacity="0.16"
            strokeWidth="10"
          />

          {/* Exact rokbot-logo.svg organic asymmetric chassis (0.76 scale inside badge) */}
          <g transform="translate(512 512) scale(0.76) translate(-512 -506)">
            <path
              d={CHASSIS_PATH}
              fill={`url(#${uid}-chassis)`}
              stroke="#303747"
              strokeWidth="20"
              strokeLinejoin="round"
            />

            {/* Twin -26 deg capsule eyes with blink / error squint */}
            <g
              className={state === 'idle' ? 'rok-living-blink' : undefined}
              transform={
                state === 'error'
                  ? 'translate(0 240) scale(1 0.54)'
                  : state === 'thinking'
                    ? 'translate(0 -16)'
                    : undefined
              }
            >
              <rect
                x="304"
                y="396"
                width="144"
                height="336"
                rx="72"
                fill={eyeColor}
                transform="rotate(-26 376 564)"
              />
              <rect
                x="576"
                y="370"
                width="144"
                height="268"
                rx="72"
                fill={eyeColor}
                transform="rotate(-26 648 504)"
              />
            </g>

            {/* Sky-blue status beacon dot */}
            <circle cx="768" cy="144" r="64" fill={beaconColor} opacity="0.28" />
            <circle
              cx="768"
              cy="144"
              r="42"
              fill={beaconColor}
              className="rok-living-beacon"
              style={{ animationDuration: spinDuration }}
            />
          </g>
        </g>
      </svg>
    </div>
  );
};

export interface RokBotMascotTileProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Lightweight static RokBot app-icon tile used by the floating-mascots Welcome backdrop.
 */
export const RokBotMascotTile: React.FC<RokBotMascotTileProps> = ({
  size = 112,
  className = '',
  style,
}) => {
  const uid = useId().replace(/:/g, '');
  return (
    <div
      aria-hidden="true"
      className={`select-none pointer-events-none ${className}`}
      style={{ width: size, height: size, ...style }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 1024 1024"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id={`${uid}-tile`}
            x1="287.55"
            y1="-104.66"
            x2="736.45"
            y2="1128.66"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#F4FBFE" />
            <stop offset="100%" stopColor="#D2F1FA" />
          </linearGradient>
          <linearGradient
            id={`${uid}-chassis`}
            x1="512"
            y1="56"
            x2="512"
            y2="960"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#242936" />
            <stop offset="100%" stopColor="#12141B" />
          </linearGradient>
        </defs>
        <rect width="1024" height="1024" rx="296" fill={`url(#${uid}-tile)`} />
        <rect
          x="6"
          y="6"
          width="1012"
          height="1012"
          rx="290"
          fill="none"
          stroke="#CBE8F0"
          strokeWidth="12"
        />
        <g transform="translate(512 512) scale(0.74) translate(-512 -506)">
          <path
            d={CHASSIS_PATH}
            fill={`url(#${uid}-chassis)`}
            stroke="#303747"
            strokeWidth="20"
            strokeLinejoin="round"
          />
          <rect
            x="304"
            y="396"
            width="144"
            height="336"
            rx="72"
            fill="#F5F5F4"
            transform="rotate(-26 376 564)"
          />
          <rect
            x="576"
            y="370"
            width="144"
            height="268"
            rx="72"
            fill="#F5F5F4"
            transform="rotate(-26 648 504)"
          />
          <circle cx="768" cy="144" r="42" fill="#38BDF8" />
        </g>
      </svg>
    </div>
  );
};
