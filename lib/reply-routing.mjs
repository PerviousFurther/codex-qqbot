import { setTimeout as delay } from 'node:timers/promises';
import { groupTaskAccess } from './group-policy.mjs';
import { groupMuted } from './group-mute.mjs';
import { deliveryFailure, deliveryMetadata } from './delivery-errors.mjs';
import { randomUUID } from 'node:crypto';
import { groupLabel } from './group-label.mjs';
import { scopeId } from './policy.mjs';
import { assertDeliveryAccess, assertReplyAccess } from './reply-access.mjs';
import { snowRecipient } from './snowluma-identity.mjs';

// QQ selection resolves only this turn's authorized private recipient directory.
function privateQq(scope) {
  const match = /^c2c:sl~([1-9]\d{4,15})~([1-9]\d{4,15})$/.exec(scope);
  if (!match) return null;
  try { return String(snowRecipient(match[1], scope.slice(4))); }
  catch { return null; }
}

export class ReplyRouting {
  constructor(controller) { this.controller = controller; }
  async session(source, requestId, isActive, assertSource = async () => {}, { currentOnly = false, kind = 'batch' } = {}) {
    const c = this.controller;
    const current = { scope: source, epoch: c.lane(source).epoch };
    const targets = new Map();
    const privateTargets = new Map();
    const add = (id, scope, label, role) => {
      if (c.acceptsChannelScope?.(scope) === false) return;
      const qq = scope.startsWith('c2c:') ? privateQq(scope) : null;
      const target = { scope, label, role, ...(qq ? { qq } : {}), epoch: c.lane(scope).epoch };
      targets.set(id, target);
      if (qq) privateTargets.set(`qq:${qq}`, target);
    };
    if (!currentOnly) {
      const contacts = await c.replyContacts.records();
      const contactsByScope = new Map(contacts.map(contact => [`c2c:${contact.openid}`, contact]));
      for (const [index, openid] of c.admins.entries()) {
        const scope = `c2c:${openid}`;
        if (scope !== source && !contactsByScope.get(scope)?.blocked) add(`admin:${index + 1}`, scope, `机管私聊 ${index + 1}`, 'administrator');
      }
      for (const group of await c.groupAccess.records()) {
        const scope = `group:${group.openid}`;
        if (scope !== source && group.allowed && group.push && !group.taskBlocked && !group.pushPending && !groupMuted(group)) {
          add(`group:${group.id}`, scope, groupLabel(group), 'group');
        }
      }
      for (const contact of contacts) {
        const scope = `c2c:${contact.openid}`;
        if (scope !== source && !c.admins.includes(contact.openid) && !contact.blocked) {
          add(`private:${contact.id}`, scope, contact.name ? `私聊：${contact.name}` : `私聊 ${contact.id.slice(0, 6)}`, 'private_contact');
        }
      }
    }
    const assert = async (target, sourceOwner) => {
      await assertReplyAccess(source, c, isActive);
      await assertSource(sourceOwner);
      await assertDeliveryAccess(target.scope, c, isActive);
      if (c.lane(target.scope).epoch !== target.epoch) throw new Error('REPLY_TURN_EXPIRED');
      if (target.scope.startsWith('c2c:')) {
        const contact = await c.replyContacts.get(target.scope);
        if (contact?.blocked || !c.admins.includes(target.scope.slice(4)) && !contact) throw new Error('REPLY_TARGET_NOT_ALLOWED');
      }
    };
    return {
      targets: [{ id: 'current', label: '当前对话' }, ...Array.from(targets, ([id, target]) => ({
        id, label: target.label, role: target.role, ...(target.qq ? { qq: target.qq } : {}),
      }))],
      send: async (id, text, media, stillActive = () => true, file) => {
        const sendingActive = () => isActive() && stillActive();
        const target = id === 'current' && (file || currentOnly) ? current : targets.get(id) ?? privateTargets.get(id);
        if (!target || !c.sendRoutedReply) throw new Error('REPLY_TARGET_NOT_ALLOWED');
        let reserved = false; let privateReserved = false; const owner = file ? `file:${randomUUID()}` : randomUUID();
        const groupId = target.scope.startsWith('group:') ? scopeId(target.scope) : null;
        const beforeCommit = async () => {
          if (!sendingActive()) throw new Error('REPLY_TURN_EXPIRED');
          for (;;) {
            if (!sendingActive()) throw new Error('REPLY_TURN_EXPIRED');
            try { await assert(target, target === current && reserved ? owner : undefined); break; }
            catch (error) {
              if (!file || error.message !== 'GROUP_SENDING_BUSY' || !sendingActive()) throw error;
              await delay(25);
            }
          }
          if (groupId) {
            const group = await c.groupAccess.read(groupId);
            if (target === current) {
              const access = groupTaskAccess(group, kind, { owner: reserved ? owner : undefined });
              if (!access.canReply) throw new Error(access.reason);
            } else if (!group?.allowed || !group.push || group.taskBlocked) throw new Error('GROUP_SENDING_PAUSED');
            else if (groupMuted(group)) throw new Error('GROUP_MUTED');
            if (reserved && (!group.pushPending || group.pushOwner !== owner)) throw new Error('GROUP_SENDING_PAUSED');
          }
        };
        const beforeSend = async () => {
          for (;;) {
            await beforeCommit();
            try {
              if (groupId) {
                await c.groupAccess.update(groupId, group => {
                  if (target === current) {
                    const access = groupTaskAccess(group, kind);
                    if (!access.canReply) throw new Error(access.reason);
                  } else {
                    if (!group.allowed || !group.push || group.taskBlocked) throw new Error('GROUP_SENDING_PAUSED');
                    if (groupMuted(group)) throw new Error('GROUP_MUTED');
                    if (group.pushPending) throw new Error(file ? 'GROUP_SENDING_BUSY' : 'GROUP_SENDING_PAUSED');
                  }
                  group.pushPending = true; group.pushOwner = owner; reserved = true;
                });
              } else {
                privateReserved = true;
              }
              break;
            } catch (error) {
              if (!file || error.message !== 'GROUP_SENDING_BUSY') throw error;
              if (!sendingActive()) throw new Error('REPLY_TURN_EXPIRED');
              await delay(25);
            }
          }
        };
        try {
          await c.sendRoutedReply(target.scope, text, sendingActive, beforeSend, media, beforeCommit, file);
          if (reserved) {
            try { await c.groupAccess.update(groupId, group => { if (group.pushOwner !== owner) return; group.pushPending = false; delete group.pushOwner; }); }
            catch (error) {
              if (!file) throw error;
              // QQ has already accepted this file. State cleanup must not erase
              // that fact or cause a second publication under a new job ID.
              c.debug.record(source, 'file_send_state_failed', { requestId, reason: 'FILE_SEND_STATE_FAILED' });
              void c.stopConversation(target.scope, 'SEND_FAILED').catch(() => c.debug.record(source, 'task_stop_failed', { requestId, reason: 'SEND_FAILED' }));
              await c.notifyAdmins?.({ scope: source, requestId, reason: 'FILE_SEND_STATE_FAILED' }).catch(() => {});
              return;
            }
          }
          c.debug.record(source, 'routed_reply_sent', { requestId, kind: groupId ? 'group' : c.admins.includes(target.scope.slice(4)) ? 'admin' : 'private' });
        } catch (error) {
          const failure = deliveryFailure(error, { path: currentOnly ? 'scheduled_reply' : file ? 'routed_file' : 'routed_reply', reserved: reserved || privateReserved });
          const unconfirmed = failure.kind === 'unconfirmed';
          if (reserved) await c.groupAccess.update(groupId, group => { if (group.pushOwner !== owner) return; group.pushPending = false; delete group.pushOwner; if (!['rate_limited', 'canceled'].includes(failure.kind)) group.pushError = unconfirmed ? '发送结果未确认，可能已送达；本轮不再发送，后续任务保持启用。' : '发送失败或送达不确定，已停止任务'; });
          if (failure.stopTasks) {
            const stopping = c.stopConversation(target.scope, 'SEND_FAILED');
            // Current-chat delivery is part of the turn that reset must drain.
            // Start cancellation now, but never await that job's own cleanup.
            if (target.scope === source) void stopping.catch(() => c.debug.record(source, 'task_stop_failed', { requestId, reason: 'SEND_FAILED' }));
            else await stopping;
          }
          c.debug.record(source, 'routed_reply_failed', { requestId, reason: unconfirmed ? failure.reason : /^[A-Z_]{3,80}$/.test(error.message) ? error.message : 'QQ_REPLY_FAILED', ...deliveryMetadata(error) });
          if (unconfirmed || currentOnly && failure.stopTasks) await c.notifyAdmins?.({ scope: source, requestId,
            reason: unconfirmed ? failure.reason : groupId ? 'QQ_PUSH_FAILED' : 'QQ_REPLY_FAILED' }).catch(() => {});
          throw unconfirmed ? Object.assign(new Error(failure.reason), deliveryMetadata(error)) : error;
        }
      },
    };
  }
}
