import { scopeId } from './policy.mjs';
import { errorCode } from './error-code.mjs';
import { applyMute } from './group-mute.mjs';
import { snowIdentity, snowRecipient } from './snowluma-identity.mjs';

const token = value => typeof value === 'string' && /^[a-z_]{1,40}$/.test(value) ? value : 'unknown';

// Bot-account mute state from authenticated OneBot group_ban notices plus a bounded
// read-only reconciliation on connect. Only allowed groups of this account change.
// The SDK leaves notice and member-info payloads untyped, so every field is validated
// and unusable data leaves the saved state unchanged.
export class SnowLumaMutes {
  constructor(channel) { this.channel = channel; }
  get controller() { return this.channel.controller; }
  // Metadata-only record of notices this application does not handle, so the
  // gateway's actual notice vocabulary can be confirmed from /debug.
  unhandled(event) {
    let scope = 'system';
    try { if (event.group_id != null) scope = `group:${snowIdentity(this.channel.account, event.group_id)}`; } catch {}
    this.controller.debug.record(scope, 'notice_unhandled', { eventType: `${token(event.notice_type)}:${token(event.sub_type)}` });
  }
  async notice(event) {
    if (event.notice_type !== 'group_ban') return false;
    if (!['ban', 'lift_ban'].includes(event.sub_type)) { this.unhandled(event); return true; }
    const account = this.channel.account; const target = String(event.user_id);
    const whole = target === '0';
    // Another member's mute is not bot state.
    if (!whole && target !== account) return true;
    let openid; try { openid = snowIdentity(account, event.group_id); } catch { return true; }
    const scope = `group:${openid}`; const id = scopeId(scope); const c = this.controller;
    const group = await c.groupAccess.read(id);
    if (!group?.allowed) return true;
    const at = Number.isSafeInteger(event.time) && event.time > 0 ? event.time * 1000 : Date.now();
    const ban = event.sub_type === 'ban';
    const duration = Number.isSafeInteger(event.duration) && event.duration > 0 ? event.duration : 0;
    // Group owners/administrators can still speak during a whole-group mute.
    const exempt = whole && ban ? await this.privileged(scope, event.group_id) : false;
    let applied = false;
    await c.groupAccess.update(id, record => {
      applied = applyMute(record, { at, whole, ban: ban && (whole || duration > 0), until: at + duration * 1000, exempt });
    });
    c.debug.record(scope, 'group_mute_changed', { kind: whole ? 'whole' : 'self',
      reason: !applied ? 'MUTE_NOTICE_STALE' : !ban ? 'MUTE_LIFTED' : exempt ? 'MUTE_EXEMPT' : 'GROUP_MUTED' });
    if (applied) await c.groupRuntime.configure();
    return true;
  }
  async privileged(scope, groupNumber) {
    try {
      const info = await this.channel.client.getGroupMemberInfo(Number(groupNumber), Number(this.channel.account), { noCache: true });
      if (['owner', 'admin', 'member'].includes(info?.role)) return info.role !== 'member';
      this.controller.debug.record(scope, 'group_mute_check_failed', { reason: 'MUTE_ROLE_UNAVAILABLE' });
    } catch (error) {
      this.controller.debug.record(scope, 'group_mute_check_failed', { reason: errorCode(error, 'MUTE_ROLE_CHECK_FAILED') });
    }
    return false; // Unknown role: conservatively treat the whole-group mute as applying.
  }
  // After connecting, read the bot's own personal mute deadline in allowed groups.
  // A whole-group mute cannot be read here and keeps its saved state.
  async reconcile(generation) {
    const ch = this.channel; const c = this.controller; let changed = false;
    const groups = (await c.groupAccess.records()).filter(group => group.allowed && c.acceptsChannelScope?.(`group:${group.openid}`) !== false).slice(0, 50);
    for (const group of groups) {
      if (generation !== ch.generation || ch.stopped) return;
      const scope = `group:${group.openid}`;
      let info;
      try { info = await ch.client.getGroupMemberInfo(snowRecipient(ch.account, group.openid), Number(ch.account), { noCache: true }); }
      catch (error) { c.debug.record(scope, 'group_mute_check_failed', { reason: errorCode(error, 'MUTE_STATE_CHECK_FAILED') }); continue; }
      const seconds = info?.shut_up_timestamp;
      if (!Number.isSafeInteger(seconds) || seconds < 0) { c.debug.record(scope, 'group_mute_check_failed', { reason: 'MUTE_STATE_UNAVAILABLE' }); continue; }
      if (generation !== ch.generation || ch.stopped) return;
      const now = Date.now(); const until = seconds * 1000 > now ? seconds * 1000 : null;
      if ((group.mutedUntil ?? null) === until || !(group.mutedUntil > now) && until === null) continue;
      await c.groupAccess.update(group.id, record => {
        if (applyMute(record, { at: now, ban: until !== null, until })) changed = true;
      }).catch(error => c.debug.record(scope, 'group_mute_check_failed', { reason: errorCode(error, 'MUTE_STATE_WRITE_FAILED') }));
      c.debug.record(scope, 'group_mute_changed', { kind: 'reconciled', reason: until ? 'GROUP_MUTED' : 'MUTE_LIFTED' });
    }
    if (changed) await c.groupRuntime.configure();
  }
}
