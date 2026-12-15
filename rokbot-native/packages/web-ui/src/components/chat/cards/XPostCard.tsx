import React from 'react';
import { BadgeCheck, Heart, MessageCircle, Repeat2 } from 'lucide-react';

export interface XPostCardData {
  authorName?: string;
  handle?: string;
  verified?: boolean;
  text?: string;
  body?: string;
  createdAt?: string;
  url?: string;
  likes?: number | string;
  reposts?: number | string;
  replies?: number | string;
}

export const XPostCard: React.FC<{
  cardType: string;
  title?: string;
  subtitle?: string;
  data: XPostCardData;
}> = ({ cardType, title, subtitle, data }) => {
  const author = data.authorName || title || 'Account';
  const handle = data.handle || subtitle || '';
  const postText = data.text || data.body || '';

  return (
    <div
      data-testid={`rich-card-${cardType}`}
      className="rok-tier-elevated rounded-[18px] p-4 w-full max-w-[400px] text-[var(--rok-text-primary)] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <span className="text-[14px] font-bold truncate">{author}</span>
            {data.verified && <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />}
          </div>
          {handle && (
            <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
              {handle.startsWith('@') ? handle : `@${handle}`}
            </div>
          )}
        </div>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)]">
          X
        </span>
      </div>

      {postText && <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap m-0">{postText}</p>}

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--rok-hairline-ring)] text-[11.5px] text-[var(--rok-text-muted)]">
        <div className="flex items-center gap-3.5 tabular-nums">
          {data.replies !== undefined && (
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="w-3.5 h-3.5" />
              {data.replies}
            </span>
          )}
          {data.reposts !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Repeat2 className="w-3.5 h-3.5" />
              {data.reposts}
            </span>
          )}
          {data.likes !== undefined && (
            <span className="inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5" />
              {data.likes}
            </span>
          )}
        </div>
        {data.createdAt && <span className="truncate">{data.createdAt}</span>}
      </div>
    </div>
  );
};
