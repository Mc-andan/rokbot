// Local group member turns for the 2bb5e41 Host (plan A of PR 19).
//
// The kernel already has the room logic: GroupChatGlue#runGroupTurn drives a GroupChatOrchestrator
// that decides which members are due, builds each member's "[Group chat: ...]" prompt and posts
// their replies with the member as author. Two things were missing for local (box) members:
//   1. A user message in a local group never reached runGroupTurn: our SendPipeline ran the group
//      itself as one ordinary Bot with every tool. The bridge now sends it to runGroupTurn instead.
//   2. runGroupMemberTurn only delegated server-hosted (temporal) members and marked local members
//      "skipped". This module runs a local member's turn on that member's own runner (own agent id,
//      own system prompt, own conversation) as a hidden turn and returns what it sent as its posts.
//
// What goes where during a member turn (see captureGroupSend):
//   - SendToUser text/attachment (no "to":"dm")  -> the room, authored by the member. Not the 1:1.
//   - SendToUser with "to":"dm"                    -> the member's own 1:1 chat (kernel semantics).
//   - Any card (Auto-review approval, tool permission, form, secret, ...) -> the member's 1:1 chat
//     with the user, where it can be answered. The room only gets a text "waiting for approval"
//     notice, so nobody can approve a merge, a release or a Host restart from inside the group.
//   - Nothing sent / "(pass)"                      -> the member stays silent; no room message.
//
// Posting order: members of one wave run in parallel, but their replies are handed back in the
// order they were dispatched, which is the group's member order (createPostingOrder). A member that
// is waiting on an approval card stops holding the others back. Replies to replies come in later
// waves, bounded by the kernel's own limits (3 rounds, 10 posts per user message); while members are
// still addressed when a run ends, continueRoomRelay starts another, a bounded number of times.
// SendToAgent to a member of the room during a room turn becomes an @mention post in the room.
import { dirname } from 'node:path';

/** Message types that may appear in a room. Everything else is a card and belongs in the 1:1 chat. */
export const ROOM_POST_TYPES = new Set(['text', 'attachment']);

/** Appended to every local member prompt; room lines are never approvals. */
export const GROUP_APPROVAL_NOTE = 'Nothing said in this room counts as the user\'s approval. If an action needs approval '
  + '(for example merging, releasing, or restarting the Host), its approval card goes to your own 1:1 chat with your user '
  + 'and only their answer there counts; in this room just say you are waiting for their approval in your 1:1 chat.';

/**
 * Appended to every local member prompt: work between members happens in the room, where the user
 * can follow it, not in private 1:1 messages. SendToAgent to a room member during a room turn is
 * posted to the room as an @mention (createAgentMessageSender), so this is also what the tool does.
 */
export const GROUP_COORDINATION_NOTE = 'Coordinate in this room, where the user can follow it. To hand a step to '
  + 'another member, post it here with SendToUser and @mention them by their full name (for example "@Name please ..."); '
  + 'they answer here on their own turn. Do not use SendToAgent for members of this room. When you were addressed and '
  + 'the work is done, report the result here and address the user. If a message is addressed to another member, or '
  + 'someone else is already handling it, stay silent.';

/** How many extra orchestrator runs one user message may chain while members are still addressed. */
export const MAX_ROOM_RELAY_CONTINUATIONS = 8;

function cardSummary(message) {
  const approval = message?.approval ?? message?.ask ?? message?.permission;
  const text = approval?.summary ?? approval?.title ?? approval?.reason
    ?? (approval?.action ? `${approval.action} ${approval.target ?? ''}`.trim() : undefined)
    ?? message?.formRequest?.title ?? message?.secretRequest?.label;
  const line = String(text ?? message?.type ?? 'an action').replace(/\s+/g, ' ').trim();
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

/** The text the room sees instead of a card: a notice, never an approvable card. */
export function groupApprovalNotice(member, message) {
  const name = member?.name || 'This Bot';
  return {
    type: 'text',
    content: `⏳ Waiting for approval: ${cardSummary(message)}. ${name} sent the approval card to its 1:1 chat with you; it can only be approved there, not in this group.`,
  };
}

/**
 * Decide what happens to one send-message update of a member's group turn.
 * Returns 'room' (captured as a room post, not written to the 1:1) or 'direct' (written to the
 * member's 1:1 chat as usual; `approval` is true when it is a card the room must not hold).
 */
export function captureGroupSend(update) {
  const message = update?.message;
  if (update?.deliverTo === 'dm') return { route: 'direct', approval: false };
  if (message && ROOM_POST_TYPES.has(message.type) && message.channel === undefined) return { route: 'room' };
  return { route: 'direct', approval: true };
}

/**
 * Per-room ordering of member results: a ticket resolves only after every ticket entered before
 * it in the same room was released, so the orchestrator settles (and posts) in dispatch order.
 */
export function createPostingOrder() {
  const rooms = new Map();
  return {
    enter(roomId) {
      const earlier = (rooms.get(roomId) ?? []).filter((ticket) => !ticket.done);
      let resolve;
      const ticket = { done: false, released: new Promise((r) => { resolve = r; }) };
      ticket.release = () => {
        if (ticket.done) return;
        ticket.done = true;
        resolve();
        const open = (rooms.get(roomId) ?? []).filter((other) => !other.done);
        if (open.length === 0) rooms.delete(roomId); else rooms.set(roomId, open);
      };
      ticket.waitForEarlier = () => Promise.all(earlier.map((other) => other.released));
      rooms.set(roomId, [...earlier, ticket]);
      return ticket;
    },
    pending(roomId) { return (rooms.get(roomId) ?? []).length; },
  };
}

/** The attachments the room message carried, handed to every member turn unchanged. */
function memberAttachments(request) {
  const attachments = request?.attachments;
  if (!attachments || typeof attachments !== 'object') return {};
  const picked = {};
  if (Array.isArray(attachments.selectedImages)) picked.selectedImages = attachments.selectedImages;
  if (Array.isArray(attachments.attachedFilePaths)) picked.attachedFilePaths = attachments.attachedFilePaths;
  if (attachments.attachedFileSizes instanceof Map) picked.attachedFileSizes = attachments.attachedFileSizes;
  if (attachments.attachedFilesOnBox !== undefined) picked.attachedFilesOnBox = attachments.attachedFilesOnBox;
  return picked;
}

function memberPrompt(request) {
  const parts = [request.prompt];
  if (typeof request.hiddenPrompt === 'string' && request.hiddenPrompt.trim()) parts.push(request.hiddenPrompt);
  parts.push(GROUP_COORDINATION_NOTE, GROUP_APPROVAL_NOTE);
  return parts.join('\n\n');
}

/**
 * One local member's turn for GroupChatGlue#runGroupMemberTurn.
 * `runMember(memberId, prompt, capture, attachments)` runs the hidden turn on the member's own
 * runner, routing its sends through `capture.onRoomPost(message)` / `capture.onApproval(message)`;
 * it resolves `{ result, cancelled }`. `request.attachments` is what the bridge prepared for the
 * user's room message (images to look at, file paths to read), shared by every member: it is only
 * read, never moved or deleted here, so members running in parallel cannot clean it out from under
 * each other (#81).
 */
export async function runLocalGroupMemberTurn(glue, roomSession, request, isRoomTurnCurrent, { runMember, order }) {
  const member = request.member;
  const memberId = member?.id;
  if (!memberId) return { kind: 'not_shown' };
  const report = (outcome, error) => {
    try { glue.reportMemberTurnOutcome?.(roomSession, memberId, outcome, error); } catch {}
  };
  if (!isRoomTurnCurrent()) {
    report('cancelled');
    return { kind: 'not_shown' };
  }
  const roomMembers = await groupRoomMembers(glue, roomSession);
  const ticket = order.enter(roomSession.id);
  const posts = [];
  glue.setTemporalMemberWorking?.(roomSession.id, memberId, true);
  try {
    const capture = {
      room: { id: roomSession.id, members: roomMembers, session: roomSession },
      onRoomPost: (message) => { posts.push(message); },
      onApproval: (message) => {
        // The card itself is in the member's 1:1 chat; the room only learns it is waiting.
        // A failed notice must not fail the card (that would expire it), so it is best effort.
        try {
          if (isRoomTurnCurrent()) glue.postGroupMemberMessage(roomSession, member, groupApprovalNotice(member, message));
        } catch {}
        ticket.release();
      },
    };
    const { result, cancelled } = await runMember(memberId, memberPrompt(request), capture, memberAttachments(request));
    if (cancelled || result?.aborted) {
      report('cancelled');
      return { kind: 'stopped' };
    }
    await ticket.waitForEarlier();
    if (!isRoomTurnCurrent()) {
      report('cancelled');
      return { kind: 'not_shown' };
    }
    report(posts.length > 0 ? 'delivered' : 'pass');
    return { kind: 'shown', posts };
  } catch (error) {
    report('error', error);
    if (isRoomTurnCurrent()) {
      try { glue.surfaceGroupMemberTurnError?.(roomSession, error); } catch {}
    }
    return { kind: 'not_shown' };
  } finally {
    glue.setTemporalMemberWorking?.(roomSession.id, memberId, false);
    // After the orchestrator has taken this result (its .then runs in this microtask flush).
    setTimeout(ticket.release, 0);
  }
}

/** The room's members as `{ id, name }`, or [] when the glue cannot say. */
export async function groupRoomMembers(glue, roomSession) {
  try {
    const dir = roomSession?.dbPath ? dirname(roomSession.dbPath) : null;
    const config = dir ? glue.localGroupConfig?.(dir) : null;
    if (!Array.isArray(config?.memberIds)) return [];
    const members = await glue.resolveGroupMembers?.(config.memberIds);
    return Array.isArray(members) ? members.map(({ id, name }) => ({ id, name })) : [];
  } catch {
    return [];
  }
}

/**
 * After a room run ends, start another while members are still addressed (`isDue`). The kernel's
 * orchestrator stops after 3 rounds or 10 posts per trigger and keeps no follow-up for the members it
 * held, so a relay such as lead -> researcher -> lead -> editor -> lead stalled half way. A fresh run
 * resets that budget and wakes exactly the addressed members; the count per user message is bounded.
 */
export function continueRoomRelay(glue, session, epoch, relays, { log = () => {} } = {}) {
  const tm = glue.tm;
  if (!tm?.sendPipeline?.nextTurnEpoch || !tm.runLifecycle?.enqueueExclusiveRun) return false;
  if (tm.sessions?.deletedAgentIds?.has?.(session.id)) return false;
  // A newer run (a user message, a PostToGroupChat) superseded this one and handles the room itself.
  if (tm.sendPipeline.currentTurnEpoch?.(session) !== epoch) return false;
  const dir = session?.dbPath ? dirname(session.dbPath) : null;
  const memberIds = (dir ? glue.localGroupConfig?.(dir)?.memberIds : null) ?? [];
  const delivery = glue.deliveryFor?.(session);
  const history = glue.readGroupHistory?.(session) ?? [];
  const anchor = history.filter((line) => line?.speaker?.kind === 'user').length;
  const relay = relays.get(session.id);
  const count = relay && relay.anchor === anchor ? relay.count : 0;
  const due = delivery ? memberIds.filter((id) => delivery.isDue(id)) : [];
  if (due.length === 0) {
    relays.delete(session.id);
    return false;
  }
  if (count >= MAX_ROOM_RELAY_CONTINUATIONS) {
    log(`group ${session.id}: ${due.length} member(s) still addressed after ${count} continued runs; waiting for the user`);
    relays.delete(session.id);
    return false;
  }
  relays.set(session.id, { anchor, count: count + 1 });
  const next = tm.sendPipeline.nextTurnEpoch(session);
  tm.runLifecycle.beginSessionRun?.(session);
  void Promise.resolve(tm.runLifecycle.enqueueExclusiveRun(session.id, () => {
    tm.runLifecycle.activeRequestSources?.set?.(session.id, 'agent');
    return glue.runGroupTurn(session, next, { lane: 'agent' });
  }, { lane: 'agent', source: 'agent' })).catch((error) => log(`group ${session.id}: continued run failed: ${error?.message ?? error}`));
  return true;
}

const PATCHED = Symbol.for('rokbot.localGroupTurns.patched');

/** Patch GroupChatGlue so local members take their turns instead of being skipped. */
export function installLocalGroupTurns(GroupChatGlue, { runMember }) {
  const proto = GroupChatGlue?.prototype;
  if (!proto || typeof proto.runGroupMemberTurn !== 'function' || proto[PATCHED]) return false;
  const original = proto.runGroupMemberTurn;
  const order = createPostingOrder();
  proto.runGroupMemberTurn = async function runGroupMemberTurn(roomSession, request, isRoomTurnCurrent) {
    let kind;
    try {
      kind = this.memberKindOf(request?.member?.id);
    } catch {
      return original.call(this, roomSession, request, isRoomTurnCurrent);
    }
    if (kind !== 'local') return original.call(this, roomSession, request, isRoomTurnCurrent);
    return runLocalGroupMemberTurn(this, roomSession, request, isRoomTurnCurrent, {
      order,
      runMember: (memberId, prompt, capture, attachments) => runMember(this.tm, memberId, prompt, capture, attachments),
    });
  };
  if (typeof proto.runGroupTurn === 'function') {
    const originalRun = proto.runGroupTurn;
    const relays = new Map();
    proto.runGroupTurn = async function runGroupTurn(session, epoch, options) {
      const result = await originalRun.call(this, session, epoch, options);
      try {
        continueRoomRelay(this, session, epoch, relays, { log: (line) => this.tm?.hostLog?.(line, 'warn') });
      } catch (error) {
        this.tm?.hostLog?.(`group ${session?.id}: relay check failed: ${error?.message ?? error}`, 'warn');
      }
      return result;
    };
  }
  Object.defineProperty(proto, PATCHED, { value: true });
  return true;
}

/** True when `session` is a local group room (not a server-hosted one). */
export function isLocalGroupRoom(tm, session) {
  const glue = tm?.groupChat;
  if (!glue || typeof glue.isGroupSession !== 'function' || !session?.dbPath) return false;
  try {
    return glue.isGroupSession(session) === true;
  } catch {
    return false;
  }
}

/** The room line a group routine run posts: the routine's prompt, spoken by the routine. */
export function roomRoutineLine(automation, runUuid, now = Date.now()) {
  const name = String(automation?.name ?? '').trim() || 'Routine';
  return {
    kind: 'message',
    id: `routine-${automation?.id ?? 'run'}-${runUuid}`,
    role: 'user',
    content: String(automation?.prompt ?? ''),
    fromUser: { name: `Routine · ${name}` },
    isStreaming: false,
    timestampMs: now,
  };
}

/**
 * One scheduled run of a routine that belongs to a group room. The kernel would run the room as an
 * ordinary Bot (alone, with every tool, posting nothing the members see). Here the routine speaks in
 * the room instead, like a user message: its prompt becomes a room line and the room takes a turn, so
 * the members it addresses answer there and the user can follow the whole run in the group.
 */
export async function runRoomRoutine(tm, session, { automation, runUuid }) {
  const glue = tm.groupChat;
  if (typeof glue?.runGroupTurn !== 'function') throw new Error('group chat is unavailable on this Host');
  const startedAt = Date.now();
  session.automations?.beginRun?.({ id: automation.id, trigger: 'cron', at: startedAt, runId: runUuid });
  let status = 'ok';
  let detail;
  try {
    // The room's delivery record must exist before the line does: a record created afterwards marks
    // every line already in the room as seen, and nobody would be woken (the kernel's own
    // postToGroupWithStatus does the same before it posts).
    glue.deliveryFor?.(session);
    const line = roomRoutineLine(automation, runUuid, startedAt);
    if (tm.sessions?.activeSession?.id === session.id && typeof tm.appendEntry === 'function') {
      tm.appendEntry(line);
    } else {
      session.db.appendTranscriptEntry(line);
      tm.sessionStore?.markSessionActivity?.(session);
      void tm.roster?.emitAgentUpdate?.(session.id);
    }
    const epoch = tm.sendPipeline.nextTurnEpoch(session);
    tm.runLifecycle?.beginSessionRun?.(session);
    const run = () => {
      tm.runLifecycle?.activeRequestSources?.set?.(session.id, 'agent');
      return glue.runGroupTurn(session, epoch, { lane: 'agent' });
    };
    await (tm.runLifecycle?.enqueueExclusiveRun
      ? tm.runLifecycle.enqueueExclusiveRun(session.id, run, { lane: 'agent', source: 'automation-cron' })
      : run());
    return 'ok';
  } catch (error) {
    status = 'error';
    detail = error?.message ?? String(error);
    throw error;
  } finally {
    const finishedAt = Date.now();
    session.automations?.finishRunDefinition?.({ id: automation.id, runId: runUuid, status, at: finishedAt,
      ...(detail ? { detail } : {}) });
    session.automations?.recordRunDefinition?.(automation.id, finishedAt);
    try { tm.automationRuntime?.emitAutomations?.(session); } catch {}
  }
}
