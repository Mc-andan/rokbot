import React, { useId, useState } from 'react';
import {
  avatarColorFor,
  DEFAULT_BOT_AVATAR_STYLE,
  type BotAvatarStyleId,
} from '@rokbot/design-tokens';
import type { AgentSummary } from '@rokbot/protocol';
import { api } from '@/transport';
import { resolveAvatarShape } from '@/lib/avatar-shapes';

export interface LivingAvatarProps {
  id: string;
  name: string;
  avatarStyle?: BotAvatarStyleId | string | null;
  avatarUrl?: string | null;
  avatarDataUrl?: string | null;
  avatarColor?: string | null;
  /** Organic silhouette: blob | cloud | hex | heart | star | tile (default: circle). */
  avatarShape?: string | null;
  size?: number;
  isGroup?: boolean;
  memberAgents?: AgentSummary[];
  showRunningDot?: boolean;
  showPendingDot?: boolean;
  thinking?: boolean;
  dimmed?: boolean;
  className?: string;
}

const VALID_STYLES = new Set<BotAvatarStyleId>(['orb', 'chassis', 'antenna', 'visor', 'pixel']);

export function resolveAvatarStyle(raw?: string | null): BotAvatarStyleId {
  if (raw && VALID_STYLES.has(raw as BotAvatarStyleId)) {
    return raw as BotAvatarStyleId;
  }
  return DEFAULT_BOT_AVATAR_STYLE;
}

function shiftTint(hex: string): string {
  // Pair a complementary highlight/deep tone for fluid gradients without needing external libs
  const map: Record<string, string> = {
    '#2563EB': '#06B6D4',
    '#06B6D4': '#3B82F6',
    '#7C3AED': '#EC4899',
    '#059669': '#14B8A6',
    '#10B981': '#06B6D4',
    '#D97706': '#F97316',
    '#F97316': '#F59E0B',
    '#DB2777': '#8B5CF6',
    '#0891B2': '#6366F1',
    '#4F46E5': '#06B6D4',
  };
  return map[hex.toUpperCase()] ?? '#38BDF8';
}

const LivingStyleSvg: React.FC<{
  styleId: BotAvatarStyleId;
  baseColor: string;
  size: number;
  thinking?: boolean;
}> = ({ styleId, baseColor, size, thinking = false }) => {
  const uid = useId().replace(/:/g, '');
  const altColor = shiftTint(baseColor);

  if (styleId === 'chassis') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-ch`} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={altColor} />
            <stop offset="100%" stopColor={baseColor} />
          </linearGradient>
        </defs>
        <rect
          x="5"
          y="5"
          width="54"
          height="54"
          rx="19"
          fill={`url(#${uid}-ch)`}
          className={thinking ? 'rok-living-breathe' : undefined}
        />
        <ellipse cx="22" cy="14" rx="11" ry="4" fill="rgba(255,255,255,0.25)" />
        <circle cx="51" cy="14" r="3" fill="#FFFFFF" opacity="0.88" className="rok-living-beacon" />
        <g transform="rotate(-8 32 33)">
          <rect x="22" y="25" width="6.2" height="14" rx="3.1" fill="#FFFFFF" />
          <rect x="35.8" y="25" width="6.2" height="14" rx="3.1" fill="#FFFFFF" />
        </g>
      </svg>
    );
  }

  if (styleId === 'antenna') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-ant`} x1="8" y1="12" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={altColor} />
            <stop offset="100%" stopColor={baseColor} />
          </linearGradient>
        </defs>
        {/* Twin spring antennae */}
        <path d="M21 15 L17 7" stroke={baseColor} strokeWidth="3.2" strokeLinecap="round" />
        <path d="M43 15 L47 7" stroke={baseColor} strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="16.5" cy="6.5" r="3.4" fill={altColor} className="rok-living-beacon" />
        <circle cx="47.5" cy="6.5" r="3.4" fill={altColor} className="rok-living-beacon" />
        {/* Organic body */}
        <path
          d="M12 31C12 19 20 13 32 13C44 13 52 19 52 31C52 46 45 55 32 55C19 55 12 46 12 31Z"
          fill={`url(#${uid}-ant)`}
          className={thinking ? 'rok-living-breathe' : undefined}
        />
        {/* Glass visor plate */}
        <rect x="17" y="23" width="30" height="18" rx="9" fill="#0F172A" fillOpacity="0.86" />
        <rect x="23" y="28.5" width="5.2" height="7" rx="2.6" fill="#FFFFFF" />
        <rect x="35.8" y="28.5" width="5.2" height="7" rx="2.6" fill="#FFFFFF" />
      </svg>
    );
  }

  if (styleId === 'visor') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-vis`} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={altColor} />
            <stop offset="100%" stopColor={baseColor} />
          </linearGradient>
        </defs>
        {/* Chamfered hex shell */}
        <polygon
          points="32,4 56,16 56,48 32,60 8,48 8,16"
          fill={`url(#${uid}-vis)`}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <rect x="13" y="23" width="38" height="16" rx="8" fill="#111827" />
        {/* Scan bar */}
        <rect
          x="19"
          y="28.5"
          width="9"
          height="5"
          rx="2.5"
          fill="#38BDF8"
          className={thinking ? 'rok-living-beacon' : undefined}
        />
        <rect
          x="36"
          y="28.5"
          width="9"
          height="5"
          rx="2.5"
          fill="#38BDF8"
          className={thinking ? 'rok-living-beacon' : undefined}
        />
      </svg>
    );
  }

  if (styleId === 'pixel') {
    return (
      <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-px`} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={altColor} />
            <stop offset="100%" stopColor={baseColor} />
          </linearGradient>
        </defs>
        <rect x="7" y="7" width="50" height="50" rx="14" fill={`url(#${uid}-px)`} />
        <rect x="15" y="18" width="34" height="24" rx="6" fill="#0B1117" />
        {/* Dot-matrix eyes */}
        <rect x="21" y="25" width="5" height="9" rx="1.5" fill="#34D399" />
        <rect x="38" y="25" width="5" height="9" rx="1.5" fill="#34D399" />
        {/* Rhythm equalizer bar */}
        <rect x="22" y="47" width="4" height="4" rx="1" fill="#FFFFFF" opacity="0.85" />
        <rect
          x="30"
          y="45"
          width="4"
          height="6"
          rx="1"
          fill="#FFFFFF"
          opacity="0.95"
          className="rok-living-beacon"
        />
        <rect x="38" y="47" width="4" height="4" rx="1" fill="#FFFFFF" opacity="0.85" />
      </svg>
    );
  }

  // Canonical #1 Official Default: 'orb' (流体光球 · 官方默认)
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={`${uid}-orb-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="65%" stopColor={altColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={altColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-orb-bg`} cx="36%" cy="28%" r="74%">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="28%" stopColor={altColor} />
          <stop offset="72%" stopColor={baseColor} />
          <stop offset="100%" stopColor="#0B1220" />
        </radialGradient>
        <radialGradient id={`${uid}-orb-core`} cx="60%" cy="65%" r="55%">
          <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.58" />
          <stop offset="100%" stopColor={baseColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-orb-sheen`} cx="30%" cy="22%" r="44%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.68" />
          <stop offset="65%" stopColor="#FFFFFF" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft outer atmospheric halo */}
      <circle cx="32" cy="32" r="31" fill={`url(#${uid}-orb-halo)`} />

      {/* Breathing organic sphere */}
      <g className={thinking ? 'rok-living-breathe' : undefined}>
        <circle
          cx="32"
          cy="32"
          r="26.5"
          fill={`url(#${uid}-orb-bg)`}
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
        />
        <circle cx="32" cy="32" r="26" fill={`url(#${uid}-orb-core)`} />
        <ellipse cx="24" cy="19" rx="12" ry="7.5" transform="rotate(-18 24 19)" fill={`url(#${uid}-orb-sheen)`} />
        <path
          d="M14 39C18 48 27 53 38 51"
          stroke="rgba(255,255,255,0.24)"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>

      {/* Subtle orbital ring + glowing satellite particle */}
      <g className={thinking ? 'rok-living-orbit-fast' : 'rok-living-orbit'}>
        <circle
          cx="32"
          cy="32"
          r="29.5"
          stroke="#FFFFFF"
          strokeOpacity="0.28"
          strokeWidth="1.1"
          strokeDasharray="18 168"
          strokeLinecap="round"
        />
        <circle cx="56.5" cy="15.5" r="2.7" fill="#FFFFFF" fillOpacity="0.95" />
      </g>

      {/* Signature RokBot tilted pill eyes */}
      <g transform="rotate(-10 32 32)">
        <rect x="21.5" y="24.2" width="6" height="13.8" rx="3" fill="#FFFFFF" />
        <rect x="35.5" y="24.2" width="6" height="13.8" rx="3" fill="#FFFFFF" />
      </g>
    </svg>
  );
};

export const RokBotLivingAvatar: React.FC<LivingAvatarProps> = ({
  id,
  name,
  avatarStyle,
  avatarUrl,
  avatarDataUrl,
  avatarColor,
  avatarShape,
  size = 48,
  isGroup = false,
  memberAgents = [],
  showRunningDot = false,
  showPendingDot = false,
  thinking = false,
  dimmed = false,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedSrc = !imgFailed
    ? avatarDataUrl || (avatarUrl ? api.transport.assetUrl(avatarUrl) : '')
    : '';

  const styleId = resolveAvatarStyle(avatarStyle);
  const baseColor = avatarColor || avatarColorFor(id);
  const shape = resolveAvatarShape(avatarShape);
  const clipId = `rok-shape-${useId().replace(/:/g, '')}`;

  // 2x2 Group Avatar Cluster when no custom group image
  if (isGroup && !resolvedSrc) {
    const slice = memberAgents.slice(0, 4);
    const tileSize = Math.max(10, Math.floor((size - 6) / 2));
    return (
      <div
        data-testid={`group-avatar-${id}`}
        className={`relative shrink-0 rounded-full overflow-hidden border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] p-[2px] grid grid-cols-2 gap-[1px] place-items-center ${
          dimmed ? 'opacity-60' : ''
        } ${className}`}
        style={{ width: size, height: size }}
        aria-label={name}
      >
        {slice.length > 0 ? (
          slice.map((m) => {
            const mSrc = m.avatarDataUrl || (m.avatarUrl ? api.transport.assetUrl(m.avatarUrl) : '');
            const mStyle = resolveAvatarStyle((m as { avatarStyle?: string }).avatarStyle);
            const mColor = (m as { avatarColor?: string }).avatarColor || avatarColorFor(m.id);
            return mSrc ? (
              <img
                key={m.id}
                src={mSrc}
                alt={m.name}
                className="rounded-full object-cover"
                style={{ width: tileSize, height: tileSize }}
              />
            ) : (
              <div
                key={m.id}
                className="rounded-full overflow-hidden flex items-center justify-center"
                style={{ width: tileSize, height: tileSize }}
              >
                <LivingStyleSvg styleId={mStyle} baseColor={mColor} size={tileSize} />
              </div>
            );
          })
        ) : (
          <LivingStyleSvg styleId={styleId} baseColor={baseColor} size={size - 4} thinking={thinking} />
        )}
        {showRunningDot && (
          <span
            data-testid="avatar-running-dot"
            className="rok-running-pulse absolute bottom-0 right-0 rounded-full bg-[var(--rok-success)] border-2 border-[var(--rok-bg-paper)]"
            style={{ width: Math.max(9, Math.round(size * 0.25)), height: Math.max(9, Math.round(size * 0.25)) }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      data-testid={`living-avatar-${styleId}`}
      data-avatar-shape={shape?.id ?? 'circle'}
      className={`relative shrink-0 ${shape ? '' : 'rounded-full'} select-none inline-flex items-center justify-center ${
        dimmed ? 'opacity-60' : ''
      } ${className}`}
      style={{ width: size, height: size }}
      aria-label={name}
    >
      {shape && (
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            <clipPath id={clipId} clipPathUnits="objectBoundingBox">
              <path d={shape.path} />
            </clipPath>
          </defs>
        </svg>
      )}
      <div
        className={`w-full h-full flex items-center justify-center ${shape ? '' : 'rounded-full'}`}
        style={shape ? { clipPath: `url(#${clipId})` } : undefined}
      >
        {resolvedSrc ? (
          <img
            src={resolvedSrc}
            alt={name}
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover ${
              shape ? '' : 'rounded-full border border-[var(--rok-border)]'
            }`}
          />
        ) : (
          <LivingStyleSvg
            styleId={styleId}
            baseColor={baseColor}
            size={size}
            thinking={thinking || showRunningDot}
          />
        )}
      </div>
      {showRunningDot && (
        <span
          data-testid="avatar-running-dot"
          className="rok-running-pulse absolute bottom-0 right-0 rounded-full bg-[var(--rok-success)] border-2 border-[var(--rok-bg-paper)]"
          style={{ width: Math.max(9, Math.round(size * 0.25)), height: Math.max(9, Math.round(size * 0.25)) }}
        />
      )}
      {!showRunningDot && showPendingDot && (
        <span
          className="absolute bottom-0 right-0 rounded-full bg-[var(--rok-warning)] border-2 border-[var(--rok-bg-paper)]"
          style={{ width: Math.max(9, Math.round(size * 0.25)), height: Math.max(9, Math.round(size * 0.25)) }}
        />
      )}
    </div>
  );
};
