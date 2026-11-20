import { groupMuted, muteEndedAt } from './group-mute.mjs';

const bounded = (value, fallback, min, max) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;

const contextValue = (value, fallback) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;

// Shared execution/sending gates. Scheduler state never grants these permissions.
export function groupTaskAccess(group, kind, { owner } = {}) {
  const deny = reason => ({ canRun: false, canReply: false, reason });
  if (!group?.allowed || group.leftAt) return deny('GROUP_NOT_AUTHORIZED');
  if (group.taskBlocked) return deny('GROUP_SENDING_PAUSED');
  // Muted: keep collecting, but start no model work and send nothing.
  if (groupMuted(group)) return deny('GROUP_MUTED');
  const busy = group.pushPending && (!owner || group.pushOwner !== owner);
  if (!['batch', 'scheduled'].includes(kind)) return deny('GROUP_TASK_INVALID');
  if (!group.listen) return deny('COLLECTION_DISABLED');

  const reason = busy ? 'GROUP_SENDING_BUSY' : kind === 'batch' && !group.engage ? 'ENGAGE_DISABLED' : null;
  return { canRun: true, canReply: reason === null, reason };
}

export function groupPolicy(group) {
  const value = group.schedule ?? {};
  return { maxMessages: bounded(value.maxMessages, 20, 5, 500), maxChars: bounded(value.maxChars, 1000, 200, 20000),
    maxWaitSeconds: bounded(value.maxWaitSeconds, 180, 10, 3600),
    contextMinutes: contextValue(value.contextMinutes, 10), contextMessages: contextValue(value.contextMessages, 40) };
}

// Pure decision policy, shared by scheduling and the administrator diagnostics page.
export function groupDecision(group, status, now = Date.now()) {
  const policy = groupPolicy(group);
  if (!group.allowed || group.taskBlocked || !group.listen) return { kind: 'disabled', due: null, policy };
  if (groupMuted(group, now)) return { kind: 'muted', due: null, policy };
  // After a mute ends, only a newly arrived message can trigger the next batch.
  if (status.pendingCount && !(status.lastMessageAt > muteEndedAt(group, now))) return { kind: 'waiting', due: null, policy };
  const countReached = status.pendingCount >= policy.maxMessages;
  const charsReached = status.pendingChars >= policy.maxChars;
  const batchDue = group.listen && status.pendingCount ? Math.max(
    status.pendingMentions > 0 || countReached || charsReached ? now : status.lastMessageAt + policy.maxWaitSeconds * 1000,
    status.retryAt) : Infinity;
  return Number.isFinite(batchDue) ? { kind: 'batch', due: batchDue,
    reason: status.pendingMentions > 0 ? 'mention' : charsReached ? 'chars' : countReached ? 'count' : 'wait', policy }
    : { kind: 'waiting', due: null, policy };
}
