import React, { useState } from 'react';
import { avatarColorFor, avatarInitials } from '@rokbot/design-tokens';
import type { AgentSummary } from '@rokbot/protocol';
import { api } from '@/transport';

interface AvatarProps {
  id: string;
  name: string;
  avatarUrl?: string | null;
  avatarDataUrl?: string | null;
  size?: number;
  isGroup?: boolean;
  memberAgents?: AgentSummary[];
  showRunningDot?: boolean;
  dimmed?: boolean;
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  id,
  name,
  avatarUrl,
  avatarDataUrl,
  size = 48,
  isGroup = false,
  memberAgents = [],
  showRunningDot = false,
  dimmed = false,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedSrc = !imgFailed
    ? avatarDataUrl || (avatarUrl ? api.transport.assetUrl(avatarUrl) : '')
    : '';

  // Group 2x2 mosaic avatar when no custom group image
  if (isGroup && !resolvedSrc && memberAgents.length > 0) {
    const slice = memberAgents.slice(0, 4);
    const tileSize = Math.floor((size - 4) / 2);
    return (
      <div
        className={`relative shrink-0 rounded-full overflow-hidden border border-[var(--rok-border)] bg-[var(--rok-bg-surface-2)] p-[2px] grid grid-cols-2 gap-[1px] items-center justify-center ${
          dimmed ? 'opacity-60' : ''
        } ${className}`}
        style={{ width: size, height: size }}
      >
        {slice.map((m) => {
          const mSrc = m.avatarDataUrl || (m.avatarUrl ? api.transport.assetUrl(m.avatarUrl) : '');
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
              className="rounded-full flex items-center justify-center text-white font-semibold select-none"
              style={{
                width: tileSize,
                height: tileSize,
                backgroundColor: avatarColorFor(m.id),
                fontSize: Math.max(8, Math.floor(tileSize * 0.45)),
              }}
            >
              {avatarInitials(m.name)}
            </div>
          );
        })}
        {showRunningDot && (
          <span
            className="rok-running-pulse absolute bottom-0 right-0 rounded-full bg-[var(--rok-success)] border-2 border-[var(--rok-bg-paper)]"
            style={{ width: 12, height: 12 }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 rounded-full select-none ${dimmed ? 'opacity-60' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={name}
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover border border-[var(--rok-border)]"
        />
      ) : (
        <div
          className="w-full h-full rounded-full flex items-center justify-center text-white font-semibold"
          style={{
            backgroundColor: avatarColorFor(id),
            fontSize: Math.max(12, Math.floor(size * 0.38)),
          }}
        >
          {avatarInitials(name || 'R')}
        </div>
      )}
      {showRunningDot && (
        <span
          data-testid="avatar-running-dot"
          className="rok-running-pulse absolute bottom-0 right-0 rounded-full bg-[var(--rok-success)] border-2 border-[var(--rok-bg-paper)]"
          style={{ width: 12, height: 12 }}
        />
      )}
    </div>
  );
};
