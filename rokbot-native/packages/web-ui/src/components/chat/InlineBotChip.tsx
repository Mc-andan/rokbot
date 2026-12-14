import React from 'react';
import { Users } from 'lucide-react';
import type { AgentSummary } from '@rokbot/protocol';
import { resolveAvatarColorHex } from '@/lib/avatar-shapes';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

export function renderHighlightedText(segment: string, query?: string): React.ReactNode {
  const q = query?.trim();
  if (!q) return segment;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(${escaped})`, 'gi');
  if (!re.test(segment)) return segment;
  return segment.split(re).map((chunk, i) =>
    chunk.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={i}
        data-testid="chat-find-mark"
        className="bg-[#FEF08A] dark:bg-[#854D0E]/70 text-inherit rounded-[3px] px-0.5"
      >
        {chunk}
      </mark>
    ) : (
      <React.Fragment key={i}>{chunk}</React.Fragment>
    ),
  );
}

export const InlineBotChip: React.FC<{
  agent: AgentSummary;
  inUserBubble?: boolean;
}> = ({ agent, inUserBubble = false }) => {
  const selectAgent = useRosterStore((s) => s.selectAgent);
  const hex = resolveAvatarColorHex(
    (agent as { avatarColor?: string }).avatarColor,
    agent.id,
  );

  return (
    <button
      type="button"
      data-testid={`mention-chip-${agent.id}`}
      onClick={(e) => {
        e.stopPropagation();
        selectAgent(agent.id);
      }}
      style={
        inUserBubble
          ? { backgroundColor: 'rgba(255, 255, 255, 0.18)' }
          : {
              backgroundColor: `color-mix(in srgb, ${hex} 13%, transparent)`,
              borderColor: `color-mix(in srgb, ${hex} 26%, transparent)`,
              color: hex,
            }
      }
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-full align-middle text-[13px] font-semibold cursor-pointer transition hover:opacity-85 active:opacity-60 ${
        inUserBubble ? 'text-current' : 'border'
      }`}
    >
      <RokBotLivingAvatar
        id={agent.id}
        name={agent.name}
        avatarStyle={(agent as { avatarStyle?: string }).avatarStyle}
        avatarShape={(agent as { avatarShape?: string }).avatarShape}
        avatarColor={(agent as { avatarColor?: string }).avatarColor}
        avatarUrl={agent.avatarUrl}
        avatarDataUrl={agent.avatarDataUrl}
        size={12}
      />
      <span>{agent.name}</span>
    </button>
  );
};

export const InlineEveryoneChip: React.FC<{ inUserBubble?: boolean }> = ({
  inUserBubble = false,
}) => {
  const lang = useSessionStore((s) => s.lang);
  return (
    <span
      data-testid="mention-chip-everyone"
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-full align-middle text-[13px] font-semibold ${
        inUserBubble
          ? 'bg-white/18 text-current'
          : 'bg-[var(--rok-blue-accent)]/12 text-[var(--rok-blue-accent)] border border-[var(--rok-blue-accent)]/25'
      }`}
    >
      <Users className="w-3 h-3 shrink-0" />
      <span>{bi('所有人', 'everyone', lang)}</span>
    </span>
  );
};

/**
 * Splits a plain text string into text fragments (with search highlighting) and clickable
 * 12px avatar-tinted inline `[Bot]` / `@everyone` chips.
 */
export function renderTextWithBotChips(
  text: string,
  agents: readonly AgentSummary[],
  opts?: { highlightQuery?: string; inUserBubble?: boolean },
): React.ReactNode {
  if (!text) return text;
  const hq = opts?.highlightQuery;
  const inUserBubble = Boolean(opts?.inUserBubble);

  if (!text.includes('@')) {
    return renderHighlightedText(text, hq);
  }

  // Sort known agent names longest-first so multi-word names match before prefixes
  const sortedNames = [...agents]
    .filter((a) => a.name && a.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  const byLowerName = new Map<string, AgentSummary>();
  for (const a of sortedNames) {
    byLowerName.set(a.name.toLowerCase(), a);
  }

  const escapedNames = sortedNames.map((a) =>
    a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const patternParts = ['everyone', '所有人', ...escapedNames];
  const re = new RegExp(`(@(?:${patternParts.join('|')}))(?=$|[\\s,.;:!?，。；：！？)）\\]】'"\`])`, 'gi');

  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyIdx = 0;

  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      out.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {renderHighlightedText(text.slice(lastIndex, m.index), hq)}
        </React.Fragment>,
      );
    }
    const token = m[1]!;
    const rawName = token.slice(1).toLowerCase();
    if (rawName === 'everyone' || rawName === '所有人') {
      out.push(<InlineEveryoneChip key={`c-${keyIdx++}`} inUserBubble={inUserBubble} />);
    } else {
      const matched = byLowerName.get(rawName);
      if (matched) {
        out.push(
          <InlineBotChip
            key={`c-${keyIdx++}`}
            agent={matched}
            inUserBubble={inUserBubble}
          />,
        );
      } else {
        out.push(
          <React.Fragment key={`t-${keyIdx++}`}>
            {renderHighlightedText(token, hq)}
          </React.Fragment>,
        );
      }
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex === 0) {
    return renderHighlightedText(text, hq);
  }
  if (lastIndex < text.length) {
    out.push(
      <React.Fragment key={`t-${keyIdx++}`}>
        {renderHighlightedText(text.slice(lastIndex), hq)}
      </React.Fragment>,
    );
  }
  return <>{out}</>;
}
