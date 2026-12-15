import type { AgentRecord, HostDatabase } from '../storage/db.js';

/**
 * Multi-Bot Group Chat Orchestrator with `@mention` routing and anti-loop guard.
 */

export class GroupOrchestrator {
  readonly maxHops: number;

  constructor(
    private readonly db: HostDatabase,
    maxHops = 4,
  ) {
    this.maxHops = Math.max(1, maxHops);
  }

  selectInitialSpeakers(group: AgentRecord, promptText: string): AgentRecord[] {
    const memberIds = this.db.getGroupMemberIds(group.id);
    const members = memberIds
      .map((id) => this.db.getAgentRecord(id))
      .filter((m): m is AgentRecord => m !== null && !m.isGroup);
    if (members.length === 0) return [];

    const lower = promptText.toLowerCase();
    const mentioned = members.filter(
      (m) => lower.includes(`@${m.name.toLowerCase()}`) || lower.includes(`@${m.id.toLowerCase()}`),
    );
    if (mentioned.length > 0) return mentioned;
    return members.slice(0, Math.min(3, members.length));
  }

  extractFollowUpMentions(
    group: AgentRecord,
    fromSpeakerId: string,
    replyText: string,
    alreadySpokenIds: Set<string>,
    currentHop: number,
  ): AgentRecord[] {
    if (currentHop >= this.maxHops || !replyText.trim()) return [];
    const memberIds = this.db.getGroupMemberIds(group.id);
    const members = memberIds
      .map((id) => this.db.getAgentRecord(id))
      .filter((m): m is AgentRecord => m !== null && !m.isGroup && m.id !== fromSpeakerId);

    const lower = replyText.toLowerCase();
    return members.filter(
      (m) =>
        !alreadySpokenIds.has(m.id) &&
        (lower.includes(`@${m.name.toLowerCase()}`) || lower.includes(`@${m.id.toLowerCase()}`)),
    );
  }
}
