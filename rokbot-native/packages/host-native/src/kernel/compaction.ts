import type { TolerantTranscriptEntry } from '@rokbot/protocol';
import type { EventBus } from '../events/bus.js';
import type { HostDatabase } from '../storage/db.js';
import { uuid } from '../util/ids.js';

/**
 * Auto-Compaction Controller for `@rokbot/host-native`.
 *
 * Monitors estimated context window utilization per agent and appends
 * a structured compaction checkpoint when usage crosses the summary threshold,
 * preserving the most recent turns verbatim.
 */

export interface CompactionCheckResult {
  compacted: boolean;
  entryCountBefore: number;
  entryCountRetained: number;
  summaryEntryId?: string;
}

export class AutoCompactionController {
  private readonly lastCompactAtMs = new Map<string, number>();

  constructor(
    private readonly db: HostDatabase,
    private readonly bus: EventBus,
  ) {}

  shouldCompact(agentId: string, estimatedTokens: number, summaryThresholdTokens: number): boolean {
    if (estimatedTokens < summaryThresholdTokens) return false;
    const last = this.lastCompactAtMs.get(agentId) ?? 0;
    return Date.now() - last > 30_000;
  }

  compactIfNeeded(params: {
    agentId: string;
    ownerUserId: string;
    estimatedTokens: number;
    summaryThresholdTokens: number;
    keepRecentEntries?: number;
  }): CompactionCheckResult {
    if (!this.shouldCompact(params.agentId, params.estimatedTokens, params.summaryThresholdTokens)) {
      return { compacted: false, entryCountBefore: 0, entryCountRetained: 0 };
    }
    const tail = this.db.getTranscriptTail(params.agentId, undefined, 2000).entries.filter(
      (e) => !(e as { branched?: boolean }).branched,
    );
    const keepRecent = Math.max(8, params.keepRecentEntries ?? 16);
    if (tail.length <= keepRecent) {
      return { compacted: false, entryCountBefore: tail.length, entryCountRetained: tail.length };
    }

    const toArchive = tail.slice(0, tail.length - keepRecent);
    const lines: string[] = [];
    for (const e of toArchive) {
      if (e.kind === 'message') {
        const msg = e as { role?: string; content?: string };
        const text = String(msg.content ?? '').replace(/\s+/g, ' ').trim();
        if (text) lines.push(`- ${msg.role ?? 'msg'}: ${text.slice(0, 140)}`);
      } else if (e.kind === 'send-message') {
        const sm = e as { message?: { content?: string } };
        const text = String(sm.message?.content ?? '').replace(/\s+/g, ' ').trim();
        if (text) lines.push(`- assistant: ${text.slice(0, 140)}`);
      }
      if (lines.length >= 24) break;
    }

    const summaryText =
      lines.length > 0
        ? `[Auto-compacted ${toArchive.length} earlier entries (~${params.estimatedTokens} tokens)]\n${lines.join('\n')}`
        : `[Auto-compacted ${toArchive.length} earlier entries]`;

    const summaryId = `cmp-${uuid().slice(0, 10)}`;
    const now = Date.now();
    const tx = this.db.db.transaction(() => {
      for (const old of toArchive) {
        if (old.id) {
          this.db.db
            .prepare('UPDATE transcript_entries SET branched = 1 WHERE agent_id = ? AND id = ?')
            .run(params.agentId, old.id);
        }
      }
      const entry = this.db.appendTranscriptEntry(params.agentId, {
        id: summaryId,
        kind: 'context-compaction',
        summary: summaryText,
        compactedCount: toArchive.length,
        timestampMs: now,
      } as unknown as TolerantTranscriptEntry);
      return entry;
    });

    const entry = tx();
    this.lastCompactAtMs.set(params.agentId, now);
    this.bus.publish(
      'transcript',
      { type: 'compacted', agentId: params.agentId, entry },
      { ownerUserId: params.ownerUserId, agentId: params.agentId },
    );

    return {
      compacted: true,
      entryCountBefore: tail.length,
      entryCountRetained: keepRecent,
      summaryEntryId: summaryId,
    };
  }
}
