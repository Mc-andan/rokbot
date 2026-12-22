import type { TolerantTranscriptEntry } from '@rokbot/protocol';
import type { EventBus } from '../events/bus.js';
import type { HostDatabase } from '../storage/db.js';
import { uuid } from '../util/ids.js';

/**
 * Recovers dangling `isRunning` / `isComposingMessage` agent states after a crash
 * or unclean restart by marking interrupted turns cleanly on startup.
 */
export function recoverInterruptedRuns(db: HostDatabase, bus: EventBus): number {
  const agents = db.listAgentRecordsForUser('', 'admin');
  let recovered = 0;
  const now = Date.now();

  for (const ag of agents) {
    if (!ag.isRunning && !ag.isComposingMessage) continue;
    const updated = db.updateAgentFields(ag.id, {
      isRunning: false,
      isComposingMessage: false,
    });
    const entry = db.appendTranscriptEntry(ag.id, {
      kind: 'turn-ended',
      id: `te-rec-${uuid().slice(0, 8)}`,
      status: 'interrupted',
      error: 'Host restarted while run was in progress',
      durationMs: 0,
      timestampMs: now,
    } as unknown as TolerantTranscriptEntry);

    bus.publish(
      'transcript',
      { type: 'appended', agentId: ag.id, entry },
      { ownerUserId: ag.ownerUserId, agentId: ag.id },
    );
    if (updated) {
      bus.publish(
        'agent-upserted',
        { activeAgentId: ag.id, agent: db.toAgentSummary(updated, true) },
        { ownerUserId: ag.ownerUserId, agentId: ag.id },
      );
    }
    recovered += 1;
  }

  return recovered;
}
