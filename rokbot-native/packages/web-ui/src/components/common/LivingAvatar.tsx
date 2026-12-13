import React, { useEffect, useId, useState } from 'react';
import {
  DEFAULT_BOT_AVATAR_STYLE,
  type BotAvatarStyleId,
} from '@rokbot/design-tokens';
import type { AgentSummary } from '@rokbot/protocol';
import { api } from '@/transport';
import {
  getAvatarShapePath,
  resolveAvatarColorHex,
  resolveAvatarShape,
} from '@/lib/avatar-shapes';

export interface LivingAvatarProps {
  id: string;
  name: string;
  avatarStyle?: BotAvatarStyleId | string | null;
  avatarUrl?: string | null;
  avatarDataUrl?: string | null;
  avatarColor?: string | null;
  /** Organic silhouette: blob | cloud | hex | heart | star | tile (default: blob). */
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
  if (raw) {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'official') return 'orb';
    if (VALID_STYLES.has(normalized as BotAvatarStyleId)) {
      return normalized as BotAvatarStyleId;
    }
  }
  return DEFAULT_BOT_AVATAR_STYLE;
}

function resolveBaseHex(raw: string | null | undefined, id: string): string {
  return resolveAvatarColorHex(raw, id);
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [16, 132, 254];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(baseHex: string, targetHex: string, amount: number): string {
  const [br, bg, bb] = parseHexRgb(baseHex);
  const [tr, tg, tb] = parseHexRgb(targetHex);
  const f = Math.max(0, Math.min(1, amount));
  const r = Math.round(br + (tr - br) * f);
  const g = Math.round(bg + (tg - bg) * f);
  const b = Math.round(bb + (tb - bb) * f);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const LivingStyleSvg: React.FC<{
  styleId: BotAvatarStyleId;
  baseColor: string;
  shapePath: string;
  size: number;
  thinking?: boolean;
}> = ({ styleId, baseColor, shapePath, size, thinking = false }) => {
  const uid = useId().replace(/:/g, '');
  const topColor = mixHex(baseColor, '#FFFFFF', 0.24);
  const botColor = mixHex(baseColor, '#0A0F1C', 0.34);
  const highlight = mixHex(baseColor, '#FFFFFF', 0.56);

  const sharedDefs = (
    <defs>
      <clipPath id={`${uid}-clip`}>
        <path d={shapePath} />
      </clipPath>
      <linearGradient id={`${uid}-body`} x1="50" y1="8" x2="50" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor={topColor} />
        <stop offset="52%" stopColor={baseColor} />
        <stop offset="100%" stopColor={botColor} />
      </linearGradient>
      <radialGradient id={`${uid}-gloss`} cx="36%" cy="30%" r="48%">
        <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.36" />
        <stop offset="55%" stopColor={highlight} stopOpacity="0.14" />
        <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
      </radialGradient>
    </defs>
  );

  const silhouetteBody = (
    <>
      <path d={shapePath} fill={`url(#${uid}-body)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        <ellipse
          cx="36"
          cy="30"
          rx="36"
          ry="28"
          transform="rotate(-18 36 30)"
          fill={`url(#${uid}-gloss)`}
        />
        <path
          d={shapePath}
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      </g>
    </>
  );

  if (styleId === 'chassis') {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        {sharedDefs}
        <g className={thinking ? 'rok-living-breathe' : undefined}>
          {silhouetteBody}
          <circle
            cx="74"
            cy="22"
            r="4.4"
            fill={highlight}
            className="rok-living-beacon"
          />
          <g transform="translate(40 54) rotate(-26)">
            <rect className="rok-living-blink" x="-5.1" y="-11.75" width="10.2" height="23.5" rx="5.1" fill="#FFFFFF" />
          </g>
          <g transform="translate(60 49) rotate(-26)">
            <rect className="rok-living-blink" x="-5.1" y="-9.5" width="10.2" height="19" rx="5.1" fill="#FFFFFF" />
          </g>
        </g>
      </svg>
    );
  }

  if (styleId === 'antenna') {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        {sharedDefs}
        <g className={thinking ? 'rok-living-breathe' : undefined}>
          {/* Twin spring antennae */}
          <path d="M36 27 Q34 17 30 9" stroke={baseColor} strokeWidth="4" strokeLinecap="round" />
          <path d="M64 27 Q66 17 70 9" stroke={baseColor} strokeWidth="4" strokeLinecap="round" />
          <circle cx="30" cy="9" r="4.4" fill={highlight} className="rok-living-beacon" />
          <circle cx="70" cy="9" r="4.4" fill={highlight} className="rok-living-beacon" />
          {/* Scaled organic body sitting cleanly below antennae */}
          <g transform="translate(8 15) scale(0.84)">
            {silhouetteBody}
          </g>
          {/* Dark glass pill visor + expressive eyes */}
          <rect x="28" y="44" width="44" height="24" rx="11" fill="#0F172A" />
          <g className="rok-living-blink">
            <ellipse cx="40.8" cy="56" rx="4" ry="5.8" fill="#FFFFFF" />
            <ellipse cx="59.2" cy="56" rx="4" ry="5.8" fill="#FFFFFF" />
            <circle cx="39.8" cy="54.2" r="1.3" fill={highlight} />
            <circle cx="58.2" cy="54.2" r="1.3" fill={highlight} />
          </g>
        </g>
      </svg>
    );
  }

  if (styleId === 'visor') {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        {sharedDefs}
        <g className={thinking ? 'rok-living-breathe' : undefined}>
          {silhouetteBody}
          {/* Chamfered dark cyber visor */}
          <rect
            x="25"
            y="41"
            width="50"
            height="22"
            rx="6.5"
            fill="#090D16"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.5"
          />
          {thinking ? (
            <rect
              x="31"
              y="48"
              width="38"
              height="8"
              rx="4"
              fill={highlight}
              className="rok-living-beacon"
            />
          ) : (
            <g className="rok-living-blink">
              <rect x="36" y="46.8" width="7" height="10.4" rx="2.6" fill={highlight} />
              <rect x="57" y="46.8" width="7" height="10.4" rx="2.6" fill={highlight} />
            </g>
          )}
        </g>
      </svg>
    );
  }

  if (styleId === 'pixel') {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        {sharedDefs}
        <g className={thinking ? 'rok-living-breathe' : undefined}>
          {silhouetteBody}
          {/* Rhythm equalizer bars above LED screen */}
          <rect x="38.5" y="32.5" width="5.6" height="2.8" rx="1" fill={highlight} />
          <rect
            x="47.2"
            y="32.5"
            width="5.6"
            height="2.8"
            rx="1"
            fill="#FFFFFF"
            className="rok-living-beacon"
          />
          <rect x="55.9" y="32.5" width="5.6" height="2.8" rx="1" fill={highlight} />
          {/* Dark LED display */}
          <rect x="29.5" y="39" width="41" height="32" rx="6" fill="#0B101B" />
          {/* Dot-matrix pixel eyes */}
          <g className="rok-living-blink">
            <rect x="39" y="48.5" width="3.6" height="3.6" rx="0.8" fill="#F8FAFC" />
            <rect x="39" y="53.5" width="3.6" height="3.6" rx="0.8" fill="#F8FAFC" />
            <rect x="53.4" y="48.5" width="3.6" height="3.6" rx="0.8" fill="#F8FAFC" />
            <rect x="53.4" y="53.5" width="3.6" height="3.6" rx="0.8" fill="#F8FAFC" />
          </g>
        </g>
      </svg>
    );
  }

  // Canonical #1 Official Default: 'orb' (流体光球 · 默认)
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
      {sharedDefs}
      <g className={thinking ? 'rok-living-breathe' : 'rok-living-breathe-idle'}>
        {silhouetteBody}

        {/* Iconic -24° tilted white pill eyes (left taller than right, gentle blink) */}
        <g transform="translate(40.5 52) rotate(-24)">
          <rect className="rok-living-blink" x="-4.6" y="-11" width="9.2" height="22" rx="4.6" fill="#FFFFFF" />
        </g>
        <g transform="translate(59.5 48) rotate(-24)">
          <rect className="rok-living-blink" x="-4.6" y="-9" width="9.2" height="18" rx="4.6" fill="#FFFFFF" />
        </g>

        {/* Subtle orbiting glowing satellite dot */}
        <g className={thinking ? 'rok-living-orbit-fast' : 'rok-living-orbit'}>
          <circle cx="84" cy="24" r="6.2" fill={highlight} fillOpacity="0.34" />
          <circle cx="84" cy="24" r="3.8" fill={highlight} />
        </g>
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

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl, avatarDataUrl]);

  const resolvedSrc = !imgFailed
    ? avatarDataUrl || (avatarUrl ? api.transport.assetUrl(avatarUrl) : '')
    : '';

  const styleId = resolveAvatarStyle(avatarStyle);
  const baseColor = resolveBaseHex(avatarColor, id);
  const shape = resolveAvatarShape(avatarShape);
  const shapePath = getAvatarShapePath(avatarShape);
  const photoClipId = `rok-photo-${useId().replace(/:/g, '')}`;

  // 1. Always check custom avatarUrl / avatarDataUrl FIRST — even for Group chats
  if (resolvedSrc) {
    return (
      <div
        data-testid={isGroup ? `group-avatar-custom-${id}` : `living-avatar-${styleId}`}
        data-avatar-shape={shape?.id ?? 'blob'}
        className={`relative shrink-0 select-none inline-flex items-center justify-center ${
          dimmed ? 'opacity-60' : ''
        } ${className}`}
        style={{ width: size, height: size }}
        aria-label={name}
      >
        {shape && !isGroup ? (
          <svg width={size} height={size} viewBox="0 0 100 100" aria-label={name}>
            <defs>
              <clipPath id={photoClipId}>
                <path d={shape.path} />
              </clipPath>
            </defs>
            <image
              href={resolvedSrc}
              x="0"
              y="0"
              width="100"
              height="100"
              preserveAspectRatio="xMidYMid slice"
              clipPath={`url(#${photoClipId})`}
              onError={() => setImgFailed(true)}
            />
          </svg>
        ) : (
          <img
            src={resolvedSrc}
            alt={name}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover rounded-full border border-[var(--rok-border)]"
          />
        )}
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
  }

  // 2. 2x2 Group Avatar Cluster when no custom group image
  if (isGroup) {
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
            const mColor = resolveBaseHex((m as { avatarColor?: string }).avatarColor, m.id);
            const mShapePath = getAvatarShapePath((m as { avatarShape?: string }).avatarShape);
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
                className="flex items-center justify-center"
                style={{ width: tileSize, height: tileSize }}
              >
                <LivingStyleSvg
                  styleId={mStyle}
                  baseColor={mColor}
                  shapePath={mShapePath}
                  size={tileSize}
                />
              </div>
            );
          })
        ) : (
          <LivingStyleSvg
            styleId={styleId}
            baseColor={baseColor}
            shapePath={shapePath}
            size={size - 4}
            thinking={thinking}
          />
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
      data-avatar-shape={shape?.id ?? 'blob'}
      className={`relative shrink-0 select-none inline-flex items-center justify-center ${
        dimmed ? 'opacity-60' : ''
      } ${className}`}
      style={{ width: size, height: size }}
      aria-label={name}
    >
      <LivingStyleSvg
        styleId={styleId}
        baseColor={baseColor}
        shapePath={shapePath}
        size={size}
        thinking={thinking || showRunningDot}
      />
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
