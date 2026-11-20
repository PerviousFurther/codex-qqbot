import { SnowLumaDrain, MemoryPressure } from '../lib/snowluma-drain.mjs';
import { serveSnowMaintenance, callSnowMaintenance } from '../lib/snowluma-maintenance.mjs';
import { snowGatewayConfig } from '../lib/snowluma-config.mjs';
// Offline regression checks only: temporary state and fake model/QQ transports.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../lib/store.mjs';
import { GroupContext } from '../lib/group-context.mjs';
import { MessageRecords } from '../lib/message-records.mjs';
import { MessageImages } from '../lib/message-images.mjs';
import { GroupAccess } from '../lib/group-access.mjs';
import { ConversationRequests } from '../lib/conversation-requests.mjs';
import { GroupReplies } from '../lib/group-replies.mjs';
import { GroupSettings } from '../lib/group-settings.mjs';
import { groupPolicy, groupDecision, groupTaskAccess } from '../lib/group-policy.mjs';
import { groupMuted } from '../lib/group-mute.mjs';
import { scopeId } from '../lib/policy.mjs';
import { contextTime } from '../lib/context-time.mjs';
import { registerGroupMemory } from '../lib/group-memory-tools.mjs';
import { AdminNotifications } from '../lib/admin-notifications.mjs';
import { ChatDelivery } from '../lib/chat-delivery.mjs';
import { ChatResponse } from '../lib/chat-response.mjs';
import { DeliveryDiagnostics } from '../lib/delivery-errors.mjs';
import { VideoController } from '../lib/controller.mjs';
import { ScheduledSharing, sharingWindow, validSharingWindow } from '../lib/scheduled-sharing.mjs';
import { agentInput } from '../lib/agent-input.mjs';

const originalAdminIds = process.env.WATCH_ADMIN_IDS;
const root = await mkdtemp(join(tmpdir(), 'watch-group-check-'));
const store = new Store(root); const context = new GroupContext(store);
const images = new MessageImages(store), records = new MessageRecords(store, images);
const appendGroup = async message => {
  message.kind = 'group';
  message.structure = await records.capture(`group:${message.groupOpenid}`, message, null, true);
  return context.append(message);
};
const scope = 'group:fixture'; const id = scopeId(scope);
let closeTools; let controller;
try {
  {
    // Scheduled private/group turns use the real controller, routing and delivery owners.
    const fixtureStore = new Store(join(root, 'scheduled-sharing'));
    let now = Date.parse('2026-11-05T10:00:00+08:00'), calls = 0, ordinaryCalls = 0, phase = 'send', accepted = [], notices = [], feedbackReports = [];
    const timers = new Set();
    const clock = { setTimeout: (callback, delay) => { const timer = { callback, at: now + delay }; timers.add(timer); return timer; },
      clearTimeout: timer => timers.delete(timer) };
    let signalStarted; const started = () => new Promise(resolve => { signalStarted = resolve; });
    let task;
    const adapter = { reset: async () => {}, close: async () => {}, compact: async () => false,
      run: async options => {
        if (options.replyMode !== 'scheduled') {
          ordinaryCalls++; await options.onInputAccepted(); now += 120000;
          return { sharedState: null };
        }
        calls++;
        assert.equal(options.replyMode, 'scheduled'); assert.equal(options.allowProjectFiles, false);
        assert.equal(options.onChatContext, undefined); assert.equal(options.onWebDomainRequest, undefined);
        assert.deepEqual(options.replyTargets.map(row => row.id), ['current']);
        assert.equal(task.lane(options.scope).events.active.canReadMessages,
          options.scope.startsWith('c2c:') || phase === 'intake');
        await options.onInputAccepted();
        if (phase === 'quiet-boundary') {
          signalStarted();
          await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }));
          await assert.rejects(options.onReply('must not send during quiet hours'), /REPLY_TURN_EXPIRED/);
        } else if (phase === 'intake') {
          await task.groupRuntime.observe({ kind: 'group', groupOpenid: 'sl~123456~777777', senderId: 'participant',
            messageId: 'scheduled-live-input', content: 'a new discussion message' });
          const events = await options.onEvents();
          assert.equal(events.events.length, 1);
          assert.equal(events.events[0].kind, 'group_batch');
          assert(events.events[0].data.messages.some(row => row.messageId === 'scheduled-live-input'));
          assert.equal((await task.groupContext.batchStatus(options.scope)).pendingCount, 0);
        } else if (phase === 'revoke') {
          await task.scheduledSharing.handle('c2c:operator', '/sharing group:777777 off');
          await assert.rejects(options.onReply('must not send'), /REPLY_TURN_EXPIRED/);
        } else if (phase !== 'silent') {
          if (phase === 'monitored') {
            options.onUpdate({ kind: 'tool', name: 'read_webpage', arguments: 'ARGUMENT_SENTINEL' });
            options.onUpdate({ kind: 'tool-result', name: 'read_webpage', status: 'completed', elapsedMs: 500, result: 'RESULT_SENTINEL' });
          }
          await options.onReply('A public recommendation https://example.org/article');
        }
        if (phase === 'long') now += 300000;
        return { sharedState: null, replyAnswerSent: phase === 'send' ? 1 : 0 };
      } };
    task = new VideoController({ store: fixtureStore, admins: ['operator'], adapter });
    task.scheduledSharing = new ScheduledSharing(task, () => now, clock);
    task.groupScheduler.close(); // This fixture drives group batches explicitly, never via real timers.
    task.notifyAdmins = async report => { notices.push(report.reason); if (report.reason === 'TASK_FEEDBACK') feedbackReports.push(report); };
    const delivery = new ChatDelivery({ diagnostics: new DeliveryDiagnostics(),
      assertCanContinue: () => {}, historyEpoch: scope => task.lane(scope).epoch,
      notifyAdmins: report => task.notifyAdmins(report),
      rememberReply: (scope, content, result) => task.messageRecords.captureReply(scope, content, result),
      transport: async (target, content, guards) => {
        await guards.beforeCommit();
        if (phase === 'uncertain') throw Object.assign(new Error('SNOWLUMA_TIMEOUT'),
          { delivery: 'uncertain', transportStage: 'submit', transportCode: 'TIMEOUT' });
        if (phase === 'limited') throw Object.assign(new Error('QQ_RATE_LIMITED'), { httpStatus: 429 });
        if (phase === 'failed') throw new Error('FIXTURE_SEND_FAILED');
        guards.onDispatch(); accepted.push({ target, content }); return { id: `accepted-${accepted.length}` };
      } });
    task.sendRoutedReply = (scope, text, isActive, beforeSend, media, beforeCommit, file) =>
      delivery.send(scope, { text, media, file }, { isActive, beforeSend, beforeCommit, history: true });
    try {
      const admin = 'c2c:operator', groupScope = 'group:sl~123456~777777';
      const scheduler = () => task.scheduledSharing;
      const timerFor = scope => scheduler().entries.get(scope)?.timer;
      const fire = async scope => {
        const timer = timerFor(scope); assert(timer, `missing timer for ${scope}`);
        now = Math.max(now, timer.at); timers.delete(timer); await timer.callback();
      };
      const group = await task.groupAccess.observe('sl~123456~777777');
      await task.groupAccess.update(group.id, g => { g.allowed = true; g.listen = true; g.engage = false; g.push = false; });
      assert.deepEqual(await scheduler().records(), {});
      // Public selectors use known SnowLuma numbers, with kind separation and no
      // hash/# aliases. Viewing cannot enable work or rewrite stored scopes.
      await task.replyContacts.observe({ kind: 'c2c', senderId: 'sl~123456~777777', messageId: 'same-number' });
      await task.replyContacts.observe({ kind: 'c2c', senderId: 'legacy-openid', messageId: 'legacy-contact' });
      const menu = await scheduler().handle(admin, '/sharing');
      const commands = menu.buttons.rows.flat().map(item => item.command);
      assert(commands.includes('/sharing group:777777'));
      assert(commands.includes('/sharing qq:777777'));
      assert(commands.every(command => !command.includes('#')));
      assert(!commands.some(command => command.includes(scopeId('c2c:legacy-openid'))));
      assert.deepEqual(await scheduler().records(), {});
      await scheduler().handle(admin, '/sharing qq:777777 interval 23');
      assert.equal((await scheduler().records())[scopeId('c2c:sl~123456~777777')].minutes, 23);
      assert.equal((await scheduler().records())[group.id], undefined);
      const beforeInvalid = await scheduler().records();
      for (const command of ['/sharing invalid on', '/sharing qq:000777777 on'])
        await scheduler().handle(admin, command);
      await assert.rejects(scheduler().handle(admin, '/sharing qq:999999 on'), /CONVERSATION_NOT_ALLOWED/);
      assert.deepEqual(await scheduler().records(), beforeInvalid);
      await scheduler().start();
      await scheduler().handle(admin, '/sharing current interval 10');
      await scheduler().handle(admin, '/sharing current window all');
      await scheduler().handle(admin, '/sharing current on');
      await scheduler().handle(admin, '/sharing group:777777 interval 20');
      await scheduler().handle(admin, '/sharing group:777777 window all');
      await scheduler().handle(admin, '/sharing group:777777 on');
      assert.equal(timers.size, 2);
      await scheduler().handle(admin, '/sharing current interval 0');
      assert.equal((await scheduler().records())[scopeId(admin)].minutes, 10);
      const duplicate = timerFor(admin); now = duplicate.at; timers.delete(duplicate);
      await Promise.all([duplicate.callback(), duplicate.callback()]);
      assert.equal(calls, 1); assert.equal(accepted.length, 1);
      assert.equal(timerFor(admin).at, now + 600000);
      assert.equal((await task.messageRecords.contextPage(admin)).items.length, 1);
      // Actual queue admission cancels one chat's timer; other foreground work never blocks this group.
      const stale = timerFor(admin); let releaseWork, signalWork;
      const workStarted = new Promise(resolve => { signalWork = resolve; });
      const work = task.changeConversation(admin, async () => { signalWork(); await new Promise(resolve => { releaseWork = resolve; }); });
      await workStarted;
      assert.equal(timerFor(admin), null); assert(task.foregroundPending());
      await stale.callback(); assert.equal(calls, 1);
      await fire(groupScope); assert.equal(calls, 2); assert.equal(accepted.length, 2);
      const groupDue = timerFor(groupScope).at;
      const queued = task.requests.queue(admin, async () => { now += 120000; assert.equal(timerFor(admin), null); });
      now += 300000; releaseWork(); await Promise.all([work, queued]);
      assert.equal(timerFor(admin).at, now + 600000);
      assert.equal(timerFor(groupScope).at, groupDue);
      assert.equal(task.lane(admin).queuedTasks, 0);
      await assert.rejects(task.requests.queue(admin, async () => { now += 1000; throw new Error('FIXTURE_QUEUE_FAILURE'); }), /FIXTURE_QUEUE_FAILURE/);
      assert.equal(timerFor(admin).at, now + 600000);
      await task.requests.queue(admin, async () => {}); // A rejection does not poison the common queue.
      await task.changeConversation(admin, async () => { now += 2000; });
      assert.equal(task.lane(admin).pending, 0); assert.equal(timerFor(admin).at, now + 600000);
      await assert.rejects(task.changeConversation(admin, async () => { throw new Error('FIXTURE_CHANGE_FAILED'); }), /FIXTURE_CHANGE_FAILED/);
      assert.equal(task.lane(admin).pending, 0); assert.equal(timerFor(admin).at, now + 600000);
      await task.requests.enqueue({ who: { private: true, admin: true, scope: admin },
        message: { kind: 'c2c', senderId: 'operator', messageId: 'normal-private-request', content: 'hello' },
        text: 'hello', reply: async () => {}, ignored: () => assert.fail('ordinary private request was ignored') });
      assert.equal(ordinaryCalls, 1); assert.equal(timerFor(admin).at, now + 600000);
      await task.groupRuntime.observe({ kind: 'group', groupOpenid: 'sl~123456~777777', senderId: 'participant',
        messageId: 'normal-group-request', content: 'a normal collected message' });
      const normalBatch = await task.groupContext.batchStatus(groupScope);
      await task.requests.process(await task.groupAccess.read(group.id), { kind: 'batch', reason: 'wait', status: normalBatch });
      assert.equal(ordinaryCalls, 2); assert.equal(timerFor(groupScope).at, now + 1200000);
      now += 1000; await task.conversationMaintenance.refresh(admin, null, false);
      assert.equal(timerFor(admin).at, now + 600000);
      await scheduler().handle(admin, '/sharing current off');
      assert.equal(timerFor(admin), null);
      phase = 'long'; await fire(groupScope);
      assert.equal(timerFor(groupScope).at, now + 1200000); // Completion, never the start time.
      const beforeSilence = accepted.length;
      phase = 'silent'; await fire(groupScope); assert.equal(accepted.length, beforeSilence);
      assert.equal(timerFor(groupScope).at, now + 1200000);
      assert.equal(feedbackReports.length, 0); // The source monitor switch is off.
      // Scheduled turns reuse the background-task monitor lifecycle; only the trigger differs.
      await task.groupAccess.update(group.id, g => { g.toolMonitor = true; });
      phase = 'monitored'; await fire(groupScope);
      assert.deepEqual(feedbackReports.map(report => report.text),
        ['开始处理任务。', '开始读取网页。', '读取网页已完成（用时 0.5 秒）。', '本次处理已结束。']);
      assert(feedbackReports.every(report => report.scope === groupScope && report.taskKind === 'scheduled'));
      assert(!JSON.stringify(feedbackReports).includes('SENTINEL'));
      await task.groupAccess.update(group.id, g => { g.toolMonitor = false; }); feedbackReports.length = 0;
      assert.equal(timerFor(groupScope).at, now + 1200000);
      // Disconnect/restart arm fresh cooldowns; there is no overdue claim or catch-up work.
      task.transportReady = false; scheduler().suspend(); assert.equal(timers.size, 0);
      now += 86400000; task.transportReady = true; await scheduler().resume();
      assert.equal(timerFor(groupScope).at, now + 1200000);
      scheduler().close(); task.scheduledSharing = new ScheduledSharing(task, () => now, clock);
      now += 86400000; await scheduler().start();
      assert.equal(timerFor(groupScope).at, now + 1200000);
      phase = 'revoke'; await fire(groupScope);
      assert.equal((await scheduler().records())[group.id].enabled, false); assert.equal(timerFor(groupScope), null);
      // Saved stops remain authoritative after a schedule is explicitly enabled.
      await task.stopConversation(groupScope);
      await scheduler().handle(admin, '/sharing group:777777 on');
      const stoppedCalls = calls; await fire(groupScope); assert.equal(calls, stoppedCalls);
      assert.equal((await task.groupAccess.read(group.id)).taskBlocked, 'ADMIN_STOPPED');
      await task.groupAccess.update(group.id, g => { g.taskBlocked = null; });
      phase = 'uncertain'; const epoch = task.lane(groupScope).epoch; const beforeFailures = accepted.length;
      await fire(groupScope); assert.equal(task.lane(groupScope).epoch, epoch);
      assert.equal((await scheduler().records())[group.id].enabled, true);
      assert.equal((await task.groupAccess.read(group.id)).taskBlocked, null);
      assert.equal((await task.groupAccess.read(group.id)).pushPending, false);
      assert(notices.includes('QQ_SEND_UNCONFIRMED'));
      phase = 'limited'; await fire(groupScope);
      assert.equal((await task.groupAccess.read(group.id)).taskBlocked, null);
      assert.equal((await task.groupAccess.read(group.id)).pushPending, false);
      phase = 'failed'; await fire(groupScope);
      await task.groupAccess.tail; await scheduler().queue.idle;
      assert.equal((await task.groupAccess.read(group.id)).taskBlocked, 'SEND_FAILED');
      assert.equal((await scheduler().records())[group.id].enabled, false);
      assert.equal(accepted.length, beforeFailures); assert(notices.includes('QQ_PUSH_FAILED'));
      await task.replyContacts.observe({ kind: 'c2c', senderId: 'sl~123456~888888', messageId: 'contact-message' });
      const contactScope = 'c2c:sl~123456~888888';
      await scheduler().handle(admin, '/sharing qq:888888 window all');
      await scheduler().handle(admin, '/sharing qq:888888 on');
      phase = 'send'; await fire(contactScope);
      assert.equal(accepted.length, beforeFailures + 1);
      await fixtureStore.write(task.chatAccess.path, { publicPrivateChat: false });
      const beforePrivateDenial = calls; await fire(contactScope); assert.equal(calls, beforePrivateDenial);
      await fixtureStore.write(task.chatAccess.path, { publicPrivateChat: true });
      await task.replyContacts.block(contactScope); await fire(contactScope); assert.equal(calls, beforePrivateDenial);
      await task.stopConversation(contactScope); assert.equal(timerFor(contactScope), null);
      // Scope/revision checks also apply after upload/reservation, independently of timer cancellation.
      await task.groupAccess.update(group.id, g => { g.taskBlocked = null; g.pushError = null; });
      await scheduler().handle(admin, '/sharing group:777777 on');
      const revision = (await scheduler().records())[group.id].revision;
      const currentOnly = await task.replyRouting.session(groupScope, 'upload-check', () => true,
        owner => scheduler().check(groupScope, revision, () => true, owner), { currentOnly: true, kind: 'scheduled' });
      await assert.rejects(currentOnly.send('admin:1', 'forbidden'), /REPLY_TARGET_NOT_ALLOWED/);
      const normalSend = task.sendRoutedReply;
      task.sendRoutedReply = async (_scope, _text, _active, beforeSend, _media, beforeCommit) => {
        await beforeSend(); await scheduler().handle(admin, '/sharing group:777777 off'); await beforeCommit();
        assert.fail('revoked scheduled send reached submission');
      };
      await assert.rejects(currentOnly.send('current', 'cancelled before submission'), /REPLY_TURN_EXPIRED/);
      task.sendRoutedReply = normalSend;
      const revoked = await task.groupAccess.read(group.id);
      assert.equal(revoked.pushPending, false); assert.equal(revoked.taskBlocked, null); assert.equal(revoked.pushError, null);
      await scheduler().handle(admin, '/sharing group:777777 on');
      const enabled = (await scheduler().records())[group.id];
      await task.groupAccess.update(group.id, g => { g.listen = false; });
      await assert.rejects(scheduler().check(groupScope, enabled.revision), /COLLECTION_DISABLED/);
      await task.groupAccess.update(group.id, g => { g.listen = true; g.engage = true; });
      phase = 'intake'; await fire(groupScope);
      await task.groupAccess.update(group.id, g => { g.engage = false; });
      // Half-open Beijing windows, cross-midnight ranges, and invalid settings preserving the old value.
      const at = text => Date.parse(`2026-11-05T${text}+08:00`), day = 86400000;
      assert.equal(sharingWindow(at('23:00:00'), '08:00-23:00').nextAt, at('08:00:00') + day);
      assert.equal(sharingWindow(at('07:59:59'), '08:00-23:00').nextAt, at('08:00:00'));
      assert.equal(sharingWindow(at('08:00:00'), '08:00-23:00').nextAt, at('08:00:00'));
      assert.equal(sharingWindow(at('22:00:00'), '22:00-06:00').endAt, at('06:00:00') + day);
      assert.equal(sharingWindow(at('03:00:00'), '22:00-06:00').endAt, at('06:00:00'));
      assert.equal(sharingWindow(at('06:00:00'), '22:00-06:00').nextAt, at('22:00:00'));
      assert(!validSharingWindow('08:00-08:00')); assert(!validSharingWindow('25:00-06:00'));
      await scheduler().handle(admin, '/sharing group:777777 window 25:00-06:00');
      assert.equal((await scheduler().records())[group.id].window, 'all');
      now = at('22:30:00');
      await scheduler().handle(admin, '/sharing group:777777 window 08:00-23:00');
      phase = 'silent'; await fire(groupScope); assert.equal(timerFor(groupScope).at, at('08:00:00') + day);
      // Upload completion cannot publish during quiet hours even if the timer callback is delayed.
      now = at('22:30:00'); await scheduler().handle(admin, '/sharing group:777777 window 08:00-23:00');
      const quietRevision = (await scheduler().records())[group.id].revision;
      const quietRouting = await task.replyRouting.session(groupScope, 'quiet-upload', () => true,
        owner => scheduler().check(groupScope, quietRevision, () => true, owner), { currentOnly: true, kind: 'scheduled' });
      task.sendRoutedReply = async (_scope, _text, _active, beforeSend, _media, beforeCommit) => {
        await beforeSend(); now = at('23:00:00'); await beforeCommit();
        assert.fail('quiet-window upload reached submission');
      };
      await assert.rejects(quietRouting.send('current', 'quiet upload'), /REPLY_TURN_EXPIRED/);
      assert.equal((await task.groupAccess.read(group.id)).pushPending, false);
      assert.equal((await task.groupAccess.read(group.id)).taskBlocked, null);
      task.sendRoutedReply = normalSend;
      now = at('22:30:00'); await scheduler().handle(admin, '/sharing group:777777 window 08:00-23:00');
      phase = 'quiet-boundary'; const modelStarted = started();
      const beginning = timerFor(groupScope); now = beginning.at; timers.delete(beginning);
      const active = beginning.callback(); await modelStarted;
      const closing = timerFor(groupScope); assert.equal(closing.at, at('23:00:00'));
      now = closing.at; timers.delete(closing); closing.callback(); await active;
      assert.equal(timerFor(groupScope).at, at('08:00:00') + day);
      assert.equal(task.lane(groupScope).active, null);
      assert.equal(timers.size, 1);
    } finally { await task.close(); }
  }
  {
    assert.throws(() => new VideoController({ store, admins: [], claimFirstAdmin: true }), /ADMIN_IDENTITY_REQUIRED/);
    const { assertMessageAccess } = await import('../lib/message-access.mjs');
    const authStore = new Store(join(root, 'explicit-auth'));
    await authStore.write(join(authStore.root, 'admin.json'), { openid: 'former-admin' });
    await authStore.write(join(authStore.root, 'chat-access.json'), { publicPrivateChat: false });
    const previousLegacy = process.env.WATCH_ADMIN_OPENIDS;
    try {
      delete process.env.WATCH_ADMIN_IDS;
      process.env.WATCH_ADMIN_OPENIDS = 'former-admin';
      await assert.rejects(assertMessageAccess('c2c:former-admin', authStore), /PRIVATE_CHAT_DISABLED/);
      process.env.WATCH_ADMIN_IDS = 'current-admin';
      await assertMessageAccess('c2c:current-admin', authStore);
      await assert.rejects(assertMessageAccess('c2c:former-admin', authStore), /PRIVATE_CHAT_DISABLED/);
      assert.deepEqual(await authStore.read(join(authStore.root, 'admin.json')), { openid: 'former-admin' });
    } finally {
      if (previousLegacy === undefined) delete process.env.WATCH_ADMIN_OPENIDS;
      else process.env.WATCH_ADMIN_OPENIDS = previousLegacy;
      if (originalAdminIds === undefined) delete process.env.WATCH_ADMIN_IDS;
      else process.env.WATCH_ADMIN_IDS = originalAdminIds;
    }
  }
  {
let busy = true, paused = false, sealed = false, now = 0;
const d = new SnowLumaDrain({ busy: () => busy, pause: () => paused = true,
 resume: async () => paused = false, seal: async () => sealed = true, now: () => now });
let { token } = await d.command({ action: 'begin' });
assert(paused); assert.equal((await d.command({action:'seal',token})).status,'busy');
await d.arrival(); assert(!paused); assert.equal((await d.command({action:'seal',token})).status,'expired');
({ token } = await d.command({action:'begin'})); busy = false;
assert.equal((await d.command({action:'seal',token})).status,'sealed'); assert(sealed);
now = 120001; await d.expire(); assert(!paused);
const p = new MemoryPressure(); assert(!p.sample(90,0)); assert(!p.sample(84,300000));
assert(!p.sample(90,300001)); assert(p.sample(90,600001)); p.attempted(600001); assert(!p.sample(99,600002));

const socket = join(root, 'maintenance.sock');
const close = await serveSnowMaintenance(socket, d);
try {
 const result = await callSnowMaintenance(socket, {action:'begin'});
 assert.equal(result.status,'draining');
 assert.equal((await callSnowMaintenance(socket,{action:'seal',token:'wrong'})).status,'expired');
 assert.equal((await callSnowMaintenance(socket,{action:'resume',token:result.token})).status,'resumed');
} finally { await close(); }
const config = {networks:{httpServers:[{port:3000,accessToken:'fixture-http'}],wsServers:[{port:3001,accessToken:'fixture-ws'}]},statusCommand:{enabled:true}};
const configured = snowGatewayConfig(config);
assert.equal(configured.config.statusCommand.enabled,false);
assert.equal(configured.config.networks.wsServers[0].messageFormat,'array');
assert.equal(configured.config.networks.httpServers[0].host,'0.0.0.0');
assert.equal(config.statusCommand.enabled,true);
assert.throws(()=>snowGatewayConfig({networks:{httpServers:[],wsServers:[]}}), /AMBIGUOUS/);
  }
  {
    const { SnowLumaChannel } = await import('../lib/snowluma-channel.mjs');
    const { EventEmitter } = await import('node:events');
    class FakeClient {
      events = new EventEmitter(); isConnected = false;
      on(name, listener) { this.events.on(name, listener); return () => this.events.off(name, listener); }
      once(name, listener) { this.events.once(name, listener); return () => this.events.off(name, listener); }
      onEvent(listener) { return this.on('event', listener); }
      async connect() { this.isConnected = true; this.events.emit('open'); }
      async getLoginInfo() { return { user_id: 123456 }; }
      // Read-only member info for mute reconciliation and whole-group exemptions.
      async getGroupMemberInfo(groupId, userId, options) {
        assert.equal(userId, 123456); assert.equal(options.noCache, true); assert(Number.isSafeInteger(groupId));
        return { role: this.memberRole ?? 'member', shut_up_timestamp: this.shutUp ?? 0 };
      }
      async getGroupList(options) {
        assert.equal(options.noCache, true);
        return [{ group_id: 777777, group_name: 'Synthetic group' }, { group_id: 888888, group_name: 'New group' }];
      }
      close() { if (this.isConnected) { this.isConnected = false; this.events.emit('close'); } }
    }
    const client = new FakeClient(); const delivered = [], queued = [];
    const c = new VideoController({ store: new Store(join(root, 'snow-channel')), admins: ['sl~123456~654321'],
      adapter: { reset: async () => {}, close: async () => {} } });
    // This fixture checks channel intake and UI, not timed model execution.
    // Collection still registers groups; synthetic notices must not start jobs.
    c.groupScheduler.close();
    const channel = new SnowLumaChannel({account:'123456',wsToken:'fixture',controller:c,client,
      transport:{send:async(target,body,guards)=>{await guards.beforeCommit();guards.onDispatch();delivered.push({target,body});return {id:'1'};}}});
    try {
      const legacy = await c.groupAccess.observe('legacy-openid');
      await c.groupAccess.update(legacy.id, g => { g.allowed = true; g.listen = true; g.push = true; });
      await channel.start(); await channel.activate();
      assert(!c.groupScheduler.entries.has(legacy.id));
      assert(!c.acceptsChannelScope('group:legacy-openid'));
      assert(!c.acceptsChannelScope('c2c:sl~777777~654321'));
      c.requests.enqueue = async value => { queued.push(value); await c.requests.capture(value.who.scope,value.message,value.who.admin); };
      const event = {post_type:'message',message_type:'private',self_id:123456,user_id:654321,message_id:1,time:Date.now()/1000,message:[{type:'text',data:{text:'hello'}}]};
      await channel.receive(event); await channel.receive(event);
      assert.equal(queued.length,1); assert(queued[0].who.admin);
      assert.equal((await c.replyContacts.records())[0].openid,'sl~123456~654321');
      await channel.receive({...event,message_id:2,self_id:777777}); assert.equal(queued.length,1);
      await channel.receive({...event,message_id:2,user_id:123456}); assert.equal(queued.length,1);
      await channel.receive({...event,message_id:3,message:[{type:'text',data:{text:'/unknown-fixture'}}]});
      assert.equal(queued.length,1); assert(delivered.length > 0);
      const group = await c.groupAccess.observe('sl~123456~777777');
      await c.groupAccess.update(group.id,g=>{g.allowed=true;g.listen=true;g.engage=false;});
      await channel.receive({...event,message_type:'group',group_id:777777,message_id:4});
      assert(await c.messageRecords.find('group:sl~123456~777777','slmsg~4')); assert.equal(queued.length,1);
      // Events admitted by an old connection must not enter a new model turn
      // after an asynchronous drain or capture boundary, even after reconnect.
      for (const boundary of ['drain', 'capture']) {
        const owner = boundary === 'drain' ? channel.drain : c.groupRuntime;
        const method = boundary === 'drain' ? 'arrival' : 'observe';
        const original = owner[method];
        let release, entered;
        const paused = new Promise(resolve => { entered = resolve; });
        owner[method] = async () => { entered(); await new Promise(resolve => { release = resolve; }); };
        const count = queued.length;
        const pending = channel.receive({ ...event, message_id: boundary === 'drain' ? 20 : 21 });
        await paused;
        client.close(); await channel.resetting;
        await channel.start();
        release(); await pending;
        owner[method] = original;
        assert.equal(queued.length, count);
      }
      // Exercise operator entry points through the authenticated new channel.
      c.adapter.models = async () => [{ id: 'fixture', name: 'Fixture', isDefault: true,
        efforts: [{ id: 'low' }], defaultEffort: 'low' }];
      const queuedBeforeMenus = queued.length;
      let menuId = 100;
      for (const command of ['/help', '/status', '/settings', '/settings chat', '/settings data',
        '/settings display', '/settings browsing', '/preferences', '/persona', '/models', '/thinking',
        '/groups', `/group view ${group.id}`, '/memory', '/files', '/media', '/contents',
        '/history', '/context-sharing', '/web-access', '/debug']) {
        const before = delivered.length;
        await channel.receive({ ...event, message_id: menuId++, message: [{ type: 'text', data: { text: command } }] });
        const replies = delivered.slice(before);
        assert(replies.length > 0, command);
        assert(replies.every(item => item.target.targetId === 'sl~123456~654321'), command);
        assert(replies.some(item => item.body.text || item.body.file), command);
        assert(!replies.some(item => item.body.text?.includes('服务提醒')), command);
        if (command === '/debug') assert(replies.some(item => item.body.file?.name.endsWith('.txt')));
      }
      assert.equal(queued.length, queuedBeforeMenus);
      for (const type of ['image', 'record', 'video', 'file']) {
        await channel.receive({ ...event, message_id: menuId++, message: [{ type, data: { name: 'fixture' } }] });
        assert.equal(queued.at(-1).message.attachments.length, 1);
        assert(queued.at(-1).message.structure);
      }
      assert.equal(queued.length, queuedBeforeMenus + 4);
      const groupBeforeRefresh = await c.groupAccess.read(group.id);
      const menu = await c.groupSettings.menu();
      assert(menu.text.includes('Synthetic group（群号：777777）'));
      assert(menu.text.includes('New group（群号：888888）'));
      assert(!menu.buttons.rows.flat().some(item => item.command.includes(legacy.id)));
      const discovered = await c.groupAccess.read(scopeId('group:sl~123456~888888'));
      assert.equal(discovered.allowed, false); assert.equal(discovered.listen, false); assert.equal(discovered.push, false);
      assert.deepEqual(await c.groupAccess.read(group.id), groupBeforeRefresh);
      assert.equal((await c.groupAccess.read(legacy.id)).allowed, true);
      await c.groupAccess.membership('sl~123456~888888', false, Date.now());
      await c.groupSettings.menu();
      assert.equal(await c.groupAccess.read(discovered.id), null);
      const getGroups = client.getGroupList;
      client.getGroupList = async () => { throw new Error('PRIVATE_UPSTREAM_ERROR'); };
      const cachedMenu = await c.groupSettings.menu();
      assert(cachedMenu.text.includes('刷新失败')); assert(cachedMenu.text.includes('777777'));
      assert(!cachedMenu.text.includes('PRIVATE_UPSTREAM_ERROR'));
      client.getGroupList = async () => {
        client.close(); await channel.resetting; await channel.start();
        return [{ group_id: 999999, group_name: 'Stale response' }];
      };
      assert((await c.groupSettings.menu()).text.includes('刷新失败'));
      assert.equal(await c.groupAccess.read(scopeId('group:sl~123456~999999')), null);
      client.getGroupList = getGroups;
      const numbered = await c.groupCommands.prepare( {
        rows: [[{ label: '查看本群', command: `/group view ${group.id}` }]] });
      const selection = numbered.rows[0][0].command;
      assert.equal(selection, '/group view 777777');
      const fileCommand = `/files ${group.id} view ${'f'.repeat(32)}`;
      const fileControls = await c.groupCommands.prepare( { rows: [[{ label: '群文件', command: fileCommand }]] });
      const fileReference = fileControls.rows[0][0].command;
      assert.equal(fileReference, `/files 777777 view ${'f'.repeat(32)}`);
      assert.equal((await c.groupCommands.resolve( fileReference)).text, fileCommand);
      assert((await c.groupCommands.resolve( fileReference.replace('777777', '888888'))).error);

      assert.equal((await c.groupCommands.resolve( '/group allow 777777')).text, `/group allow ${group.id}`);
      assert((await c.groupCommands.resolve( '/group view 999999')).error);
      const beforeSelection = delivered.length;
      await channel.receive({ ...event, message_id: menuId++, message: [{ type: 'text', data: { text: selection } }] });
      const selectionReplies = delivered.slice(beforeSelection);
      assert(selectionReplies.some(item => item.body.text.includes('Synthetic group')));
      const actions = selectionReplies.flatMap(item => item.body.buttons?.rows.flat() ?? []);
      assert(actions.some(item => item.command.includes('777777')));
      assert(actions.some(item => item.command === '/sharing group:777777'));
      assert(!actions.some(item => item.command.startsWith('/action ')));
      assert(actions.every(item => !item.command.includes(group.id)));
      assert.equal(queued.length, queuedBeforeMenus + 4);
      // Slash text and the model shortcut are ordinary collected group input,
      // including from a bound administrator or a QQ group owner.
      const beforeDenied = delivered.length;
      const pendingBeforeCommands = (await c.groupContext.batchStatus('group:sl~123456~777777')).pendingCount;
      const taskBlockedBeforeCommands = (await c.groupAccess.read(group.id)).taskBlocked;
      for (const text of ['/help', '/settings', '/unknown-fixture', '/files current view invalid', '/stop', '切换模型']) {
        const messageId = menuId++;
        await channel.receive({ ...event, message_type: 'group', group_id: 777777, message_id: messageId,
          user_id: messageId % 2 ? 654321 : 999999,
          sender: { role: 'owner' }, message: [{ type: 'text', data: { text } }] });
        const record = await c.messageRecords.find('group:sl~123456~777777', `slmsg~${messageId}`);
        assert(record.components.some(part => part.type === 'text' && part.text === text));
      }
      assert.equal(delivered.length, beforeDenied);
      assert.equal((await c.groupContext.batchStatus('group:sl~123456~777777')).pendingCount, pendingBeforeCommands + 6);
      assert.equal((await c.groupAccess.read(group.id)).taskBlocked, taskBlockedBeforeCommands);
      assert.equal(queued.length, queuedBeforeMenus + 4);
      // Ordinary private recipients receive the original text in the model
      // queue, with no command UI, reference lookup or sharing mutation.
      const privateBefore = queued.length;
      for (const text of ['/help', '/settings', '/unknown-fixture', '/files current view invalid', '/context-sharing on', '切换模型']) {
        await channel.receive({ ...event, user_id: 999999, message_id: menuId++, message: [{ type: 'text', data: { text } }] });
        assert.equal(queued.at(-1).text, text); assert.equal(queued.at(-1).who.admin, false);
      }
      assert.equal(queued.length, privateBefore + 6); assert.equal(delivered.length, beforeDenied);
      assert.equal((await c.adminSettings.read('c2c:sl~123456~999999')).shareContext, false);
      // Administrator private shortcuts still render menus before inference.
      const adminBefore = queued.length;
      await channel.receive({ ...event, message_id: menuId++, message: [{ type: 'text', data: { text: '切换模型' } }] });
      assert.equal(queued.length, adminBefore); assert(delivered.length > beforeDenied);
      let notices=0; c.groupLifecycle.handle=async value=>{notices++;assert.equal(value.groupId,'sl~123456~777777');assert.equal(value.at,1000);};
      // Pokes use the ordinary private queue; denied notices stay silent. Group
      // interactions are collected without entering that private queue.
      const pokeNotice = { self_id: 123456, post_type: 'notice', notice_type: 'notify', sub_type: 'poke',
        user_id: 654321, sender_id: 654321, target_id: 123456, time: Date.now()/1000 };
      const queueCount = queued.length;
      await channel.receive(pokeNotice);
      assert.equal(queued.length, queueCount + 1);
      assert.equal(queued.at(-1).message.interactionNotice, true);
      const contactCount = (await c.replyContacts.records()).length;
      const sendCount = delivered.length;
      await c.chatAccess.handle('/chat-access private off');
      await channel.receive({ ...pokeNotice, user_id: 888888, sender_id: 888888 });
      assert.equal(queued.length, queueCount + 1); assert.equal(delivered.length, sendCount);
      assert.equal((await c.replyContacts.records()).length, contactCount);
      await c.groupAccess.update(group.id, g => { g.allowed = true; g.listen = true; g.engage = false; });
      const groupScope = 'group:sl~123456~777777';
      const beforeNotice = (await c.groupContext.batchStatus(groupScope)).pendingCount;
      await channel.receive({ ...pokeNotice, group_id: 777777 });
      const pokeStatus = await c.groupContext.batchStatus(groupScope);
      assert.equal(pokeStatus.pendingCount, beforeNotice + 1);
      assert(pokeStatus.pendingMentions > 0);
      assert.equal(groupDecision(await c.groupAccess.read(group.id),pokeStatus).due <= Date.now(),true);
      assert.equal(queued.length, queueCount + 1); assert.equal(delivered.length, sendCount);
      await c.groupAccess.update(group.id, g => { g.listen = false; });
      await channel.receive({ ...pokeNotice, group_id: 777777 });
      assert.equal((await c.groupContext.batchStatus(groupScope)).pendingCount, beforeNotice + 1);
      await c.groupAccess.update(group.id, g => { g.listen = true; });
      await c.chatAccess.handle('/chat-access private on');
      // Bot mutes are QQ platform state: collection continues, tasks stop starting,
      // nothing persists SEND_FAILED, and the muted backlog never triggers by itself.
      {
        const read = () => c.groupAccess.read(group.id);
        const base = Math.floor(Date.now() / 1000) - 60;
        const muteNotice = extra => ({ self_id: 123456, post_type: 'notice', notice_type: 'group_ban', group_id: 777777, operator_id: 654321, ...extra });
        // Whole-group mute applies to an ordinary member, not to a group administrator.
        client.memberRole = 'admin'; await channel.receive(muteNotice({ sub_type: 'ban', user_id: 0, duration: 0, time: base }));
        assert.equal(groupMuted(await read()), false);
        client.memberRole = 'member'; await channel.receive(muteNotice({ sub_type: 'ban', user_id: 0, duration: 0, time: base + 1 }));
        assert.equal(groupMuted(await read()), true); assert.equal(groupTaskAccess(await read(), 'batch').reason, 'GROUP_MUTED');
        await channel.receive(muteNotice({ sub_type: 'lift_ban', user_id: 0, duration: 0, time: base + 2 }));
        assert.equal(groupMuted(await read()), false);
        // Reconciliation reads only the bot's own deadline and can set or clear it.
        client.shutUp = Math.floor(Date.now() / 1000) + 600; await channel.mutes.reconcile(channel.generation);
        assert.equal(groupMuted(await read()), true);
        client.shutUp = 0; await channel.mutes.reconcile(channel.generation);
        assert.equal(groupMuted(await read()), false);
        // Another member's mute and a stale notice change nothing.
        await channel.receive(muteNotice({ sub_type: 'ban', user_id: 999999, duration: 600, time: Math.ceil(Date.now() / 1000) + 1 }));
        assert.equal(groupMuted(await read()), false);
        await channel.receive(muteNotice({ sub_type: 'ban', user_id: 123456, duration: 600, time: base + 3 }));
        assert.equal(groupMuted(await read()), false);
        const banAt = Math.ceil(Date.now() / 1000) + 1;
        await channel.receive(muteNotice({ sub_type: 'ban', user_id: 123456, duration: 600, time: banAt }));
        const muted = await read();
        assert.equal(groupMuted(muted, banAt * 1000 + 1), true); assert.equal(muted.mutedUntil, (banAt + 600) * 1000);
        assert(!muted.taskBlocked);
        // Muted groups leave other chats' send directory; scheduled work treats it as cancellation.
        await c.groupAccess.update(group.id, g => { g.push = true; });
        const mutedRoute = await c.replyRouting.session('c2c:sl~123456~654321', 'muted-route', () => true);
        assert(!mutedRoute.targets.some(target => target.id === `group:${group.id}`));
        await c.groupAccess.update(group.id, g => { g.push = false; });
        const { deliveryFailure } = await import('../lib/delivery-errors.mjs');
        for (const path of ['scheduled_reply', 'routed_file', 'group_reply'])
          assert.equal(deliveryFailure(new Error('GROUP_MUTED'), { path }).kind, 'canceled');
        // Messages are still collected while muted, but no batch is scheduled.
        const before = (await c.groupContext.batchStatus(groupScope)).pendingCount;
        await channel.receive({ ...event, message_type: 'group', group_id: 777777, message_id: menuId++, user_id: 999999,
          sender: {}, message: [{ type: 'text', data: { text: 'said while muted' } }] });
        const mutedStatus = await c.groupContext.batchStatus(groupScope);
        assert.equal(mutedStatus.pendingCount, before + 1);
        assert.deepEqual(Object.values((({ kind, due }) => ({ kind, due }))(groupDecision(muted, mutedStatus, banAt * 1000 + 1))), ['muted', null]);
        // A send rejection racing with the known mute is not the common stop path.
        const raceEpoch = c.lane(groupScope).epoch;
        c.createGroupReplies({}).onState('group_push_failed', { scope: groupScope, requestId: 'muted-race' });
        await Promise.allSettled([...channel.pending]);
        assert.equal(c.lane(groupScope).epoch, raceEpoch); assert(!(await read()).taskBlocked);
        // After the lift, only a message newer than the lift may trigger the batch.
        await channel.receive(muteNotice({ sub_type: 'lift_ban', user_id: 123456, duration: 0, time: banAt + 1 }));
        const lifted = await read(); const liftedAt = (banAt + 1) * 1000;
        assert.equal(groupMuted(lifted, liftedAt), false); assert.equal(lifted.muteEndedAt, liftedAt);
        assert.equal(groupDecision(lifted, { ...mutedStatus, lastMessageAt: liftedAt - 1 }, liftedAt + 10).kind, 'waiting');
        assert.equal(groupDecision(lifted, { ...mutedStatus, lastMessageAt: liftedAt + 1 }, liftedAt + 10).kind, 'batch');
        await c.groupAccess.update(group.id, g => { g.push = true; });
        assert((await c.replyRouting.session('c2c:sl~123456~654321', 'lifted-route', () => true)).targets.some(target => target.id === `group:${group.id}`));
        await c.groupAccess.update(group.id, g => { g.push = false; });
        // Other notices are recorded only as fixed type tokens.
        await channel.receive({ self_id: 123456, post_type: 'notice', notice_type: 'group_card', sub_type: 'PRIVATE VALUE', group_id: 777777, user_id: 5, card_new: 'PRIVATE_CARD' });
        assert.equal(c.debug.read(groupScope).eventTypes['group_card:unknown'], 1);
        assert(!JSON.stringify(c.debug.read(groupScope)).includes('PRIVATE'));
        await c.groupAccess.update(group.id, g => { delete g.mutedUntil; delete g.wholeMuted; delete g.muteChangedAt; delete g.muteEndedAt; });
      }
      await channel.receive({self_id:123456,post_type:'notice',notice_type:'group_decrease',group_id:777777,user_id:654321,time:1});
      assert.equal(notices,0);
      await channel.receive({self_id:123456,post_type:'notice',notice_type:'group_decrease',group_id:777777,user_id:123456,time:1});assert.equal(notices,1);
      const route=await c.replyRouting.session('c2c:sl~123456~654321','fixture',()=>true);
      assert(!route.targets.some(t=>t.id===`group:${legacy.id}`));
      const targets = await c.taskControls.targets('c2c:sl~123456~654321');
      assert(!targets.some(target => target.id === legacy.id));
      const shared = await c.chatContext.session('c2c:sl~123456~654321', async () => {})({ operation: 'list', offset: 0, limit: 20 });
      assert.equal(shared.items.length, 1);
      assert.equal(shared.items[0].label, 'Synthetic group');
      const { diagnosticReport } = await import('../lib/diagnostic-report.mjs');
      const report = await diagnosticReport(c, 'c2c:sl~123456~654321');
      assert(!report.file.text.includes(legacy.id));

      const beforeUnconfirmedEpoch = c.lane(groupScope).epoch;
      c.createGroupReplies({}).onState('group_reply_unconfirmed', { scope: groupScope, requestId: 'synthetic-unconfirmed',
        reason: 'QQ_SEND_UNCONFIRMED', kind: 'chat', delivery: 'uncertain', transportStage: 'submit', transportCode: 'TIMEOUT' });
      await Promise.allSettled([...channel.pending]);
      assert(!(await c.groupAccess.read(group.id)).taskBlocked);
      assert.equal(c.lane(groupScope).epoch, beforeUnconfirmedEpoch);
      assert.equal(c.debug.read(groupScope).latest.group_reply_unconfirmed.reason, 'QQ_SEND_UNCONFIRMED');
      // Group diagnostics retain sanitized transport uncertainty through the
      // actual channel owner; the existing terminal-stop policy still applies.
      c.createGroupReplies({}).onState('group_push_failed', { scope: groupScope, requestId: 'synthetic-timeout',
        reason: 'QQ_PUSH_FAILED', kind: 'chat', delivery: 'uncertain', transportStage: 'submit', transportCode: 'TIMEOUT' });
      await Promise.allSettled([...channel.pending]);
      assert.equal((await c.groupAccess.read(group.id)).taskBlocked, 'SEND_FAILED');
      const failure = c.debug.read(groupScope).latest.group_push_failed;
      assert.equal(failure.delivery, 'uncertain'); assert.equal(failure.transportStage, 'submit');
      assert.equal(failure.transportCode, 'TIMEOUT');
      c.createGroupReplies({}).onState('group_push_failed', { scope: groupScope, requestId: 'synthetic-api-error',
        reason: 'QQ_PUSH_FAILED', kind: 'chat', httpStatus: 200, bizCode: 100, transportStage: 'submit',
        transportCode: 'API_ERROR', transportAction: 'send_group_msg', platformReason: 'SEND_REJECTED', platformCode: 120,
        wording: 'PRIVATE_WORDING' });
      await Promise.allSettled([...channel.pending]);
      const apiFailure = c.debug.read(groupScope).latest.group_push_failed;
      assert.equal(apiFailure.httpStatus, 200); assert.equal(apiFailure.bizCode, 100);
      assert.equal(apiFailure.transportAction, 'send_group_msg'); assert.equal(apiFailure.platformReason, 'SEND_REJECTED');
      assert.equal(apiFailure.platformCode, 120); assert(!JSON.stringify(apiFailure).includes('PRIVATE_WORDING'));
      await Promise.allSettled([...channel.pending]);
      const {token}=await channel.drain.command({action:'begin'});
      assert.equal((await channel.drain.command({action:'seal',token})).status,'sealed');
      assert(!channel.ready); assert(c.draining);
      await channel.drain.command({action:'resume',token});assert(channel.ready);assert(!c.draining);
      assert.equal((await c.groupAccess.read(legacy.id)).push,true);
    } finally { const stopped=channel.stop(); await c.close(); await stopped; }
  }

  const now = Date.now();
  const group = { id, openid: 'fixture', allowed: true, listen: true, engage: true, observedAt: new Date(now).toISOString() };
  const status = { pendingCount: 1, pendingChars: 1, firstPendingAt: now - 600000,
    lastMessageAt: now - 10000, lastBatchAt: now, retryAt: 0 };
  assert.equal(groupDecision(group, status, now).due, now + 170000);
  assert.equal(groupDecision(group, { ...status, lastMessageAt: now }, now).due, now + 180000);
  assert.equal(groupDecision(group, { ...status, lastMessageAt: now - 180000 }, now).due, now);
  assert.equal(groupDecision(group, { ...status, pendingCount: 20 }, now).due, now);
  assert.equal(groupDecision(group, { ...status, pendingChars: 1000 }, now).due, now);
  assert.equal(groupDecision({ ...group, schedule: { minIntervalSeconds: 3600 } }, { ...status, pendingCount: 20 }, now).due, now);
  assert.equal(groupDecision(group, { ...status, pendingCount: 20, retryAt: now + 5000 }, now).due, now + 5000);
  assert.deepEqual(groupDecision(group, { ...status, pendingMentions: 1 }, now),
    { ...groupDecision(group, status, now), due: now, reason: 'mention' });
  assert.equal(groupDecision(group, { ...status, pendingMentions: 1, retryAt: now + 5000 }, now).due, now + 5000);
  assert.equal(groupDecision({ ...group, taskBlocked: 'SEND_FAILED' }, { ...status, pendingMentions: 1 }, now).due, null);
  assert.equal(groupDecision({ ...group, listen: false }, { ...status, pendingMentions: 1 }, now).due, null);
  assert.equal(groupDecision({...group,push:true},{...status,pendingCount:0},now).kind,'waiting');
  assert.equal(groupPolicy(group).contextMinutes, 10);
  assert.equal(groupPolicy(group).contextMessages, 40);
  for (const value of [0, 1, 100000, Number.MAX_SAFE_INTEGER]) {
    const policy = groupPolicy({ schedule: { contextMinutes: value, contextMessages: value } });
    assert.equal(policy.contextMinutes, value); assert.equal(policy.contextMessages, value);
  }
  for (const value of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const policy = groupPolicy({ schedule: { contextMinutes: value, contextMessages: value } });
    assert.equal(policy.contextMinutes, 10); assert.equal(policy.contextMessages, 40);
  }
  const configurableScope = 'group:configurable-context';
  for (let i = 0; i < 45; i++) await appendGroup({ groupOpenid: 'configurable-context', senderId: 'fixture',
    messageId: `configurable-${i}`, content: 'x'.repeat(1100), timestamp: new Date(now - 3600000).toISOString() });
  assert.equal((await context.snapshot(configurableScope, { batch: true })).messages.length, 0);
  assert.equal((await context.snapshot(configurableScope, { batch: true, contextMinutes: 0 })).messages.length, 40);
  const unlimited = await context.snapshot(configurableScope, { batch: true, contextMinutes: 0, contextMessages: 0 });
  assert.equal(unlimited.messages.length, 45);
  const modelInput = agentInput({ text: '', groupContext: unlimited });
  assert.equal(modelInput.split('\n[/Message]').length - 1, 45);
  for (const row of unlimited.messages) assert(modelInput.includes(row.message.messageId));
  assert(JSON.stringify(unlimited.messages).length > 12000);
  assert.equal((await context.snapshot(configurableScope, { batch: true, contextMinutes: 100000, contextMessages: 1 })).messages.length, 1);
  assert.equal((await context.batchStatus(configurableScope, { contextMinutes: 0 })).pendingCount, 45);
  assert.equal((await context.snapshot(configurableScope, { batch: true, contextMinutes: Number.MAX_SAFE_INTEGER, contextMessages: Number.MAX_SAFE_INTEGER })).messages.length, 45);
  await context.markSupplied(configurableScope, unlimited.messages.map(row => row.messageId), unlimited.epoch);
  assert.equal((await context.snapshot(configurableScope, { batch: true, contextMinutes: 0, contextMessages: 0 })).messages.length, 0);

  assert.equal(contextTime('2026-10-25T04:09:37Z'), '26/10/25-12:09');
  assert.equal(contextTime('2026-12-31T16:05:00Z'), '27/01/01-00:05');

  for (const [messageId, ago, senderId] of [['old', 660000, 'old-member'], ['recent', 300000, 'member'], ['latest', 1000, 'member']]) {
    await appendGroup({ groupOpenid: 'fixture', senderId, messageId, content: messageId,
      senderName: senderId, botMentioned: messageId !== 'recent', timestamp: new Date(now - ago).toISOString() });
  }
  assert.equal((await context.batchStatus(scope)).pendingMentions, 1);
  assert.deepEqual((await context.snapshot(scope)).messages, []);
  let snapshot = await context.snapshot(scope, { batch: true });
  assert.deepEqual(snapshot.messages.map(row => row.messageId), ['recent', 'latest']);
  assert.deepEqual(snapshot.participants.map(row => row.openid), ['member']);
  assert(snapshot.messages.every(row => !('isBotAdmin' in row)));
  assert.equal(snapshot.timezone, 'Asia/Shanghai');
  snapshot = await context.snapshot(scope, { contextMinutes: 1, batch: true });
  assert.deepEqual(snapshot.messages.map(row => row.messageId), ['latest']);
  await context.markSupplied(scope, ['recent', 'latest'], snapshot.epoch);
  await context.acknowledgeBatch(scope, snapshot.latestRevision, snapshot.epoch);
  assert.equal((await context.batchStatus(scope)).pendingCount, 0);
  assert.equal((await context.batchStatus(scope)).pendingMentions, 0);
  assert.equal((await context.recall(scope, { since: new Date(now - 900000).toISOString() })).messages.length, 3);
  const prefix = await context.recall(scope, { for_compaction: true });
  await context.compact(scope, prefix.receipt, 'old topic');
  assert.equal((await context.snapshot(scope)).summary, undefined);
  assert.equal((await context.recall(scope)).summary, undefined);

  await store.write(join(root, 'groups', `${id}.json`), group);
  const tools = new Map();
  closeTools = registerGroupMemory((name, _description, _schema, action) => tools.set(name, action), scope, store);
  const recalled = (await tools.get('recall_group_context')({}))[0].single();
  assert.deepEqual(recalled.messages.map(row => row.messageId), ['recent', 'latest']);
  const older = (await tools.get('recall_group_context')({ since: new Date(now - 900000).toISOString() }))[0].single();
  assert.equal(older.messages.length, 3);
  await store.write(join(root, 'groups', `${id}.json`), { ...group, schedule: { ...group.schedule, contextMinutes: 0 } });
  assert.equal((await tools.get('recall_group_context')({}))[0].single().messages.length, 3);
  await store.write(join(root, 'groups', `${id}.json`), group);

  // Notification options must not resume a stopped group or release another sender's reservation.
  const stopped = { ...group, taskBlocked: 'SEND_FAILED', pushPending: true, pushOwner: 'existing' };
  const settings = new GroupSettings({ groups: { read: async () => stopped, update: async (_id, change) => { await change(stopped); return stopped; } }, changed: async () => {} });
  assert(!JSON.stringify(settings.more(stopped)).includes('回复额度提醒'));
  await settings.handle(`/group tool-monitor-on ${id}`, 'c2c:admin');
  assert.equal(stopped.toolMonitor, true);
  await settings.handle(`/group tool-monitor-off ${id}`, 'c2c:admin');
  assert.equal(stopped.toolMonitor, false);
  assert.equal(stopped.taskBlocked, 'SEND_FAILED');
  assert.equal(stopped.pushOwner, 'existing');
  for (const field of ['context', 'messages']) {
    for (const value of ['0', '1', '100000']) {
      await settings.handle(`/group schedule ${id} ${field} ${value}`, 'c2c:admin');
      assert.equal(groupPolicy(stopped)[field === 'context' ? 'contextMinutes' : 'contextMessages'], Number(value));
    }
    await settings.handle(`/group schedule ${id} ${field} -1`, 'c2c:admin');
    assert.equal(groupPolicy(stopped)[field === 'context' ? 'contextMinutes' : 'contextMessages'], 100000);
  }
  assert.equal(stopped.taskBlocked, 'SEND_FAILED'); assert.equal(stopped.pushOwner, 'existing');

  assert(!settings.schedule(group).buttons.rows.flat().some(button => button.command.includes('interval')));

  // Group progress and tool events go to the shared administrator notifier;
  // only substantive answers use the group sender/reservation path.
  const progressLane = { tail: Promise.resolve(), epoch: 0, pending: 0, active: null, failures: 0 };
  const progressMessages = []; const progressEvents = []; const feedback = [];
  let progressSender; let progressRuns = 0; let silent = false;
  const progressGroups = new GroupAccess(store);
  const progressReplyOptions = { groups: progressGroups, send: async (_openid, text, options) => {
    await options.beforeSend(); progressMessages.push(text);
  }, diagnose: () => 'failed', onState: (state, details) => progressEvents.push({ state, ...details }) };
  const progressTasks = new ConversationRequests({ groupAccess: progressGroups, groupContext: context, store, lane: () => progressLane,
    foregroundPending: () => false, closed: false, debug: { record() {} }, reportTaskFailure: async () => {},
    notifyAdmins: async report => feedback.push(report),
    createGroupReplies: options => progressSender = new GroupReplies({ ...progressReplyOptions, ...options }),
    run: async (_scope, _text, _checkpoint, options) => {
      progressRuns++;
      options.onUpdate({ kind: 'tool', name: 'get_webpage_subtitles', arguments: 'PARAMETER_SENTINEL' });
      options.onUpdate({ kind: 'tool', name: 'get_webpage_subtitles' });
      options.onUpdate({ kind: 'tool-result', name: 'get_webpage_subtitles', status: 'completed', elapsedMs: 1250, result: 'BODY_SENTINEL' });
      options.onUpdate({ kind: 'explanation', text: 'COMMENTARY_SENTINEL' });
      options.onUpdate({ kind: 'answer' });
      if (!silent && options.onReply) await options.onReply('substantive answer', () => true);
      return { replyAttempted: !silent && options.onReply ? 1 : 0, groupRevision: 0,
        groupEpoch: (await context.batchStatus(scope)).epoch, startedAt: new Date().toISOString() };
    } });
  const progressTrigger = { kind: 'batch', reason: 'mention', status: await context.batchStatus(scope) };
  const saveProgressGroup = value => store.write(progressGroups.path(id), { ...group, ...value });
  await saveProgressGroup({ toolMonitor: true }); await progressTasks.process(group, progressTrigger);
  assert.equal(feedback.length, 5); assert.equal(progressSender.sent, 1);
  assert(!feedback.some(report => report.text.includes('正在准备回复')));
  assert.deepEqual(progressMessages, ['substantive answer']);
  const beforeMonitor = feedback.length;
  await saveProgressGroup({ toolMonitor: true }); await progressTasks.process(group, progressTrigger);
  const monitored = feedback.slice(beforeMonitor);
  assert.equal(monitored.length, 5);
  assert.equal(monitored.filter(report => report.text === '开始读取网页字幕。').length, 2);
  assert(monitored.some(report => report.text.includes('已完成（用时 1.3 秒）')));
  assert(monitored.every(report => report.scope === scope && report.reason === 'TASK_FEEDBACK'));
  assert(!JSON.stringify(monitored).includes('SENTINEL'));
  assert(progressMessages.every(text => text === 'substantive answer'));
  const beforeDisabled = feedback.length;
  await saveProgressGroup({ toolMonitor: false }); await progressTasks.process(group, progressTrigger);
  assert.equal(feedback.length, beforeDisabled);
  silent = true; await saveProgressGroup({ toolMonitor: true }); await progressTasks.process(group, progressTrigger);
  assert.equal(progressSender.sent, 0);
  const beforeCollectionOnly = feedback.length;
  await saveProgressGroup({ toolMonitor: true, engage: false }); await progressTasks.process(group, progressTrigger);
  assert.equal(feedback.length, beforeCollectionOnly);
  const beforePause = progressRuns;
  await saveProgressGroup({ toolMonitor: true, taskBlocked: 'SEND_FAILED' }); await progressTasks.process(group, progressTrigger);
  assert.equal(progressRuns, beforePause);
  // Notification failure never becomes a failed group sender or swallows answers.
  silent = false; progressTasks.controller.notifyAdmins = async () => { throw new Error('NOTICE_SEND_FAILED'); };
  await saveProgressGroup({ toolMonitor: true }); await progressTasks.process(group, progressTrigger);
  assert.equal(progressSender.failed, false); assert.equal(progressSender.sent, 1);
  assert.equal(progressMessages.at(-1), 'substantive answer');
  await saveProgressGroup({});

  const sent = []; const debug = { record() {} };
  const noticeController = { admins: ['admin'], debug, groupAccess: { read: async () => group } };
  const delivery = new ChatDelivery({ diagnostics: new DeliveryDiagnostics(), onState() {},
    assertCanContinue: async () => {}, transport: async (target, { text }, { beforeCommit }) => {
      await beforeCommit();
      if (text === 'limited') throw Object.assign(new Error('QQ_RATE_LIMITED'), { httpStatus: 429 });
      sent.push({ target, text }); return {};
    }, notifyAdmins: report => notices.send(report) });
  const notices = new AdminNotifications(noticeController, delivery);
  const response = new ChatResponse({ message: { kind: 'group', groupOpenid: 'fixture', requestId: 'request',
    replyTarget: { scope: 'group', targetId: 'fixture', msgId: 'incoming' } }, delivery, debug, onState() {} });
  for (let i = 0; i < 6; i++) await response.send({ event: 'reply-part', text: `part ${i}` });
  assert.equal(sent.filter(row => row.target.scope === 'group').length, 6);
  assert.equal(sent.filter(row => row.target.scope === 'c2c').length, 0);
  assert.equal(sent.filter(row => row.target.scope === 'group').at(-1).target.msgId, 'incoming');
  // A typed rejection notifies administrators without blocking subsequent sends.
  let timer;
  try {
    await Promise.race([
      assert.rejects(delivery.send(scope, 'limited'), /QQ_RATE_LIMITED/),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('notification deadlock')), 1000); }),
    ]);
  } finally { clearTimeout(timer); }
  assert.equal(sent.filter(row => row.target.scope === 'c2c').length, 1);
  await assert.rejects(delivery.send(scope, 'limited', { isActive: () => true, beforeSend: async () => {} }), /QQ_RATE_LIMITED/);
  assert.equal(sent.filter(row => row.target.scope === 'c2c').length, 2);

  const privateResponse = new ChatResponse({ message: { kind: 'c2c', senderId: 'user', requestId: 'private-request',
    replyTarget: { scope: 'c2c', targetId: 'user', msgId: 'private-incoming' } }, delivery, debug, onState() {} });
  for (let i = 0; i < 5; i++) await privateResponse.send({ event: 'reply-part', text: `private ${i}` });
  assert.equal(sent.filter(row => row.target.targetId === 'user' && row.target.msgId).length, 5);
  assert.equal(sent.filter(row => row.target.targetId === 'admin').length, 2);

  // Expired group threads are detached, while live threads and private threads are reused.
  let resets = 0; let calls = 0;
  const adapter = { reset: async () => { resets++; }, run: async options => {
    calls++; assert.equal(options.groupContext, null); await options.onCheckpoint({ threadId: `thread-${calls}` });
    await options.onInputAccepted();
    return { sharedState: null };
  }, compact: async () => true };
  controller = new VideoController({ adapter, store, admins: ['admin'] });
  // Membership evidence is channel-neutral; departure wins equal timestamps,
  // delayed joins cannot restore grants, and official payloads are not decoded.
  const memberScope = 'group:membership-fixture'; const memberId = scopeId(memberScope);
  await controller.groupLifecycle.handle({ eventType: 'GROUP_ADD_ROBOT', data: { group_openid: 'membership-fixture' }, receivedAt: now });
  assert.equal(await controller.groupAccess.read(memberId), null);
  await controller.groupLifecycle.handle({ groupId: 'membership-fixture', joined: true, at: now });
  assert.equal((await controller.groupAccess.read(memberId)).allowed, false);
  await controller.groupAccess.update(memberId, value => { value.allowed = true; value.listen = true; });
  await controller.groupLifecycle.handle({ groupId: 'membership-fixture', joined: false, at: now + 100 });
  const departed = await store.read(controller.groupAccess.path(memberId), null);
  assert.equal(departed.allowed, false); assert.equal(departed.cleanupPending, false);
  await controller.groupLifecycle.handle({ groupId: 'membership-fixture', joined: true, at: now + 100 });
  assert.equal(await controller.groupAccess.read(memberId), null);
  assert.equal((await store.read(controller.groupAccess.path(memberId), null)).leftAt, departed.leftAt);
  await controller.groupLifecycle.handle({ groupId: 'membership-fixture', joined: true, at: now + 101 });
  assert.equal((await controller.groupAccess.read(memberId)).allowed, false);
  resets = 0; // Isolate subsequent model-thread checks from departure cleanup.
  // Even a direct handler caller cannot restore the old group foreground path.
  const groupMessage = { kind: 'group', groupOpenid: 'fixture', senderId: 'member', messageId: 'direct-group', content: 'hello' };
  let commandReplies = 0;
  await controller.messages.handle(groupMessage, async () => { commandReplies++; });
  assert.equal(calls, 0); assert.equal(commandReplies, 0);
  await controller.messages.handle({ ...groupMessage, messageId: 'direct-command', content: '/help' }, async () => { commandReplies++; });
  assert.equal(calls, 0); assert.equal(commandReplies, 0);
  await assert.rejects(controller.requests.enqueue({ who: { scope, private: false } }), /FOREGROUND_PRIVATE_REQUIRED/);
  const checkpoint = { threadId: 'old-thread', model: 'fixture-model', seen: ['seen'], reasoningEffort: 'low' };
  await controller.run(scope, 'fixture request', checkpoint);
  assert.equal(resets, 1);
  assert.equal(checkpoint.model, 'fixture-model'); assert.deepEqual(checkpoint.seen, ['seen']);
  await controller.run(scope, 'fixture request', checkpoint);
  assert.equal(resets, 1);
  checkpoint.groupContextExpiresAt = Date.now() - 1;
  await controller.run(scope, 'fixture request', checkpoint);
  assert.equal(resets, 2);
  const privateCheckpoint = { threadId: 'private-thread', seen: [] };
  await controller.run('c2c:admin', 'fixture request', privateCheckpoint);
  assert.equal(resets, 2);
  assert.equal(calls, 4);
  // Long ordinary private input uses the same record projection as short input.
  process.env.WATCH_ADMIN_IDS = 'admin';
  controller.reportTaskFailure = async (_scope, error) => { throw error; };
  await controller.messages.handle({ kind: 'c2c', senderId: 'admin', messageId: 'long-private',
    content: 'x'.repeat(20000), timestamp: new Date().toISOString() }, async () => {});
  assert.equal(calls, 5);
  await controller.groupAccess.update(id, item => { item.schedule = { ...item.schedule, contextMinutes: 0 }; });
  await controller.run(scope, 'unlimited window', checkpoint);
  const resetsAfterChange = resets;
  assert.equal(checkpoint.groupContextExpiresAt, null);
  checkpoint.groupContextExpiresAt = Date.now() - 1;
  await controller.run(scope, 'unlimited window continues', checkpoint);
  assert.equal(resets, resetsAfterChange);

  assert.equal((await controller.messageRecords.find('c2c:admin', 'long-private')).components[0].text.length, 20000);
  // A missing canonical record remains body-free; the group index never reconstructs it.
  const formatScope = 'group:format-fixture';
  await appendGroup({ groupOpenid: 'format-fixture', senderId: 'fixture', messageId: 'retained-original',
    content: 'retained original text', timestamp: new Date().toISOString() });
  await records.clear(formatScope);
  const missingOriginal = (await context.recall(formatScope, {})).messages[0].message;
  assert.equal(missingOriginal.type, 'record_ref'); assert.equal(missingOriginal.messageId, 'retained-original');
  assert.equal(missingOriginal.status, 'MESSAGE_NOT_RETAINED'); assert(!('components' in missingOriginal));
  assert(!JSON.stringify(await context.snapshot(formatScope, { batch: true })).includes('retained original text'));
  await assert.rejects(context.recall(formatScope, { for_compaction: true }), /MESSAGE_NOT_RETAINED/);
  const scopeDb = await context.database(formatScope);
  scopeDb.exec('CREATE TABLE retained_archive(body TEXT);');
  scopeDb.prepare('INSERT INTO retained_archive(body) VALUES(?)').run('private scoped content');
  await context.clear(formatScope);
  assert.equal(scopeDb.prepare('SELECT COUNT(*) AS count FROM retained_archive').get().count, 0);
  assert.equal((await context.batchStatus(formatScope)).pendingCount, 0);


  console.log('Offline group checks passed: trigger alternatives, time filtering/cursors, settings, notification delivery and thread expiry.');
} finally {
  if (originalAdminIds === undefined) delete process.env.WATCH_ADMIN_IDS;
  else process.env.WATCH_ADMIN_IDS = originalAdminIds;
  await closeTools?.();
  await controller?.groupContext.close();
  await context.close();
  await records.close(); await images.close();
  await rm(root, { recursive: true, force: true });
}
