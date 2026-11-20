// QQ mute state of the bot account in one group. A mute is platform state, not a
// stop: collection continues, tasks do not start, and nothing persists SEND_FAILED.
// Fields on the group record: mutedUntil (ms, personal mute), wholeMuted (whole-group
// mute that applies to the bot), muteChangedAt (ordering), muteEndedAt (last lift).
const ms = value => Number.isSafeInteger(value) && value > 0 ? value : null;

export function groupMuted(group, now = Date.now()) {
  if (!group) return false;
  return group.wholeMuted === true || (ms(group.mutedUntil) ?? 0) > now;
}

// Only messages after the latest mute ended may trigger a discussion batch, so the
// muted backlog is never answered automatically; it stays readable as history.
export function muteEndedAt(group, now = Date.now()) {
  const until = ms(group?.mutedUntil);
  return Math.max(ms(group?.muteEndedAt) ?? 0, until !== null && until <= now ? until : 0);
}

// Pure transition for one authenticated notice or reconciliation result. Returns
// false for stale input (older than the last applied change).
export function applyMute(group, { at, whole = false, ban, until = null, exempt = false }) {
  if (!Number.isSafeInteger(at) || at <= 0) return false;
  if ((ms(group.muteChangedAt) ?? 0) > at) return false;
  const wasMuted = groupMuted(group, at);
  if (whole) group.wholeMuted = ban && !exempt;
  else group.mutedUntil = ban && ms(until) !== null && until > at ? until : null;
  group.muteChangedAt = at;
  if (wasMuted && !groupMuted(group, at)) group.muteEndedAt = at;
  return true;
}
