import { SnowLumaDrain } from './snowluma-drain.mjs';
import { randomUUID } from 'node:crypto';
import { SnowLumaWebSocketClient } from '@snowluma/sdk';
import { snowMessage } from './snowluma-messages.mjs';
import { SnowLumaFaces } from './snowluma-faces.mjs';
import { SnowLumaHistory } from './snowluma-history.mjs';
import { SnowLumaForwards } from './snowluma-forwards.mjs';
import { SnowLumaFiles } from './snowluma-files.mjs';
import { SnowLumaMutes } from './snowluma-mutes.mjs';
import { groupMuted } from './group-mute.mjs';
import { qqId, snowIdentity, snowRecipient } from './snowluma-identity.mjs';
import { SnowLumaTransport, snowEndpoint } from './snowluma-transport.mjs';
import { ChatDelivery } from './chat-delivery.mjs';
import { ChatResponse } from './chat-response.mjs';
import { DeliveryDiagnostics } from './delivery-errors.mjs';
import { AdminNotifications } from './admin-notifications.mjs';
import { GroupReplies } from './group-replies.mjs';
import { assertDeliveryAccess } from './reply-access.mjs';
import { scopeId } from './policy.mjs';
import { groupLabel } from './group-label.mjs';

export class SnowLumaChannel {
  constructor({ account, wsUrl, wsToken, httpUrl, httpToken, controller, onState = () => {}, client, transport }) {
    this.account = qqId(account); this.controller = controller; this.onState = onState;
    if (!wsToken?.trim()) throw new Error('SNOWLUMA_TOKEN_REQUIRED');
    this.client = client ?? new SnowLumaWebSocketClient({ url: snowEndpoint(wsUrl, 'ws:'), accessToken: wsToken,
      requestTimeoutMs: 15000, reconnect: { minDelayMs: 1000, maxDelayMs: 30000 } });
    const sender = transport ?? new SnowLumaTransport({ account, url: httpUrl, token: httpToken });
    this.pending = new Set(); this.seen = new Map(); this.ready = false; this.accepting = false; this.stopped = false;
    const faces = new SnowLumaFaces(this);
    controller.searchFaces = (...args) => faces.search(...args);
    const history = new SnowLumaHistory(this);
    controller.searchHistory = (...args) => history.read(...args);
    const forwards = new SnowLumaForwards(this);
    controller.readQuotedMessage = (...args) => forwards.readMessage(...args);
    controller.readForward = (...args) => forwards.read(...args);
    const files = new SnowLumaFiles(this);
    this.mutes = new SnowLumaMutes(this);
    controller.readFileUrl = (...args) => files.url(...args);
    controller.transportReady = false;
    controller.acceptsChannelScope = scope => {
      try { const [kind, id, extra] = scope.split(':');
        if (extra || !['c2c', 'group'].includes(kind)) return false;
        snowRecipient(this.account, id); return true;
      } catch { return false; }
    };
    controller.groupSettings.accepts = group => controller.acceptsChannelScope(`group:${group.openid}`);
    controller.groupSettings.label = group => controller.groupSettings.accepts(group)
      ? `${groupLabel(group)}（群号：${snowRecipient(this.account, group.openid)}）` : `${groupLabel(group)}（旧通道记录）`;
    controller.groupSettings.refresh = () => this.refreshGroups();
    controller.groupCommands.groupNumber = async id => {
      const group = await controller.groupAccess.read(id);
      return group && controller.groupSettings.accepts(group) ? snowRecipient(this.account, group.openid) : null;
    };
    controller.groupCommands.groupId = async number => {
      let id; try { id = scopeId(`group:${snowIdentity(this.account, number)}`); } catch { return null; }
      return await controller.groupAccess.read(id) ? id : null;
    };
    this.generation = 0; this.resetting = Promise.resolve(); this.sends = 0;
    this.drain = new SnowLumaDrain({
      busy: () => !this.ready || this.pending.size > 0 || this.sends > 0
        || [...controller.lanes.values()].some(lane => lane.active || lane.pending)
        || [...controller.groupScheduler.entries.values()].some(entry => entry.running),
      pause: () => { controller.draining = true; },
      seal: async () => { this.ready = false; controller.transportReady = false; await this.closeConnection(); await this.resetting; },
      resume: async () => {
        controller.draining = false;
        if (this.stopped) return;
        if (!this.ready) await this.start();
        await controller.groupScheduler.resume();
        await controller.scheduledSharing.resume();
      }
    });
    this.diagnostics = new DeliveryDiagnostics();
    this.delivery = new ChatDelivery({ transport: async (...args) => {
      this.sends++;
      try {
        const [target, content, guards] = args;
        if (content.buttons) {
          await guards.beforeCommit();
          content.buttons = await controller.groupCommands.prepare(content.buttons);
        }
        return await sender.send(target, content, guards);
      } finally { this.sends--; }
    }, diagnostics: this.diagnostics, onState,
      assertCanContinue: target => assertDeliveryAccess(`${target.scope}:${target.targetId}`, controller,
        () => this.ready && this.accepting && !this.stopped),
      historyEpoch: scope => controller.lane(scope).epoch,
      rememberReply: async (scope, content, result, epoch) => {
        const check = async () => {
          const lane = controller.lane(scope);
          if (lane.maintenance || lane.epoch !== epoch) throw new Error('REPLY_HISTORY_SCOPE_CLOSED');
          if (scope.startsWith('group:')) {
            const group = await controller.groupAccess.read(scopeId(scope));
            if (!group?.allowed || !group.listen) throw new Error('REPLY_HISTORY_SCOPE_CLOSED');
          }
        };
        await check(); await controller.messageRecords.captureReply(scope, content, result, check);
      }, notifyAdmins: report => controller.notifyAdmins(report) });
    const notifications = new AdminNotifications(controller, this.delivery);
    controller.notifyAdmins = report => notifications.send(report);
    controller.sendRoutedReply = (scope, text, isActive, beforeSend, media, beforeCommit, file) =>
      this.delivery.send(scope, { text, media, file }, { isActive, beforeSend, beforeCommit, history: true });
    controller.createGroupReplies = options => new GroupReplies({ ...options, groups: controller.groupAccess, send:
      (id, text, { media, interaction, file, ...options } = {}) => this.delivery.send(`group:${id}`, { text, media, interaction, file }, { ...options, history: !interaction }),
      diagnose: error => this.diagnostics.format('群消息发送失败', error), onState: (state, { scope, ...details }) => {
        controller.debug.record(scope, state, { requestId: details.requestId, kind: details.kind, reason: details.reason,
          count: details.count, attemptedCount: details.attemptedCount,
          ...this.diagnostics.errorDetails(details) });
        if (state === 'group_push_failed') this.track((async () => {
          // A rejection that races with a known mute is platform state, not a stop.
          if (groupMuted(await controller.groupAccess.read(scopeId(scope)))) {
            controller.debug.record(scope, 'group_reply_skipped', { requestId: details.requestId, reason: 'GROUP_MUTED' }); return;
          }
          await controller.stopConversation(scope, 'SEND_FAILED');
          await controller.notifyAdmins({ scope, requestId: details.requestId, reason: 'QQ_PUSH_FAILED' });
        })());
        if (state === 'group_reply_unconfirmed') this.track(controller.notifyAdmins({ scope, requestId: details.requestId, reason: 'QQ_SEND_UNCONFIRMED' }));
      }, errorDetails: error => this.diagnostics.errorDetails(error) });
    this.client.on('open', () => {
      this.verification = this.verify(this.generation);
      this.track(this.verification);
    });
    this.client.on('close', () => this.disconnected());
    this.client.on('error', () => this.report('SNOWLUMA_CONNECTION_ERROR'));
    this.client.onEvent(event => this.track(this.receive(event)));
  }
  report(reason) {
    this.onState('channel_error', { reason });
    this.controller.debug.record('system', 'connection_error', { reason });
  }
  track(task) {
    this.pending.add(task);
    void task.catch(() => this.report('SNOWLUMA_EVENT_FAILED')).finally(() => this.pending.delete(task));
    return task;
  }
  async verify(generation) {
    try {
      await this.resetting;
      const info = await this.client.getLoginInfo();
      if (generation !== this.generation || this.stopped) return;
      if (this.stopped || qqId(info.user_id) !== this.account) throw new Error('SNOWLUMA_ACCOUNT_MISMATCH');
      this.ready = true;
      if (this.accepting) {
        this.controller.transportReady = true;
        await this.controller.groupRuntime.configure();
        this.track(this.mutes.reconcile(generation));
      }
      this.onState('connected'); this.controller.debug.record('system', 'connected');
    } catch (error) {
      if (generation !== this.generation || this.stopped) return;
      this.ready = false; this.controller.transportReady = false;
      if (this.accepting && error.message !== 'SNOWLUMA_ACCOUNT_MISMATCH' && this.client.isConnected) {
        clearTimeout(this.verifyTimer);
        this.verifyTimer = setTimeout(() => this.track(this.verify(this.generation)), 15000);
        this.verifyTimer.unref();
      } else this.client.close();
      throw new Error('SNOWLUMA_ACCOUNT_VERIFICATION_FAILED');
    }
  }
  disconnected() {
    clearTimeout(this.verifyTimer);
    this.generation++; const resets = [];
    this.ready = false; this.controller.transportReady = false;
    this.controller.scheduledSharing.suspend();
    // Record the cause on unfinished background file jobs before invalidating them.
    this.controller.interruptFileSends?.(null, 'SNOWLUMA_DISCONNECTED');
    for (const [scope, lane] of this.controller.lanes ?? []) {
      lane.epoch++; lane.events.close();
      clearTimeout(lane.messageTimer); lane.messageTimer = null;
      lane.active?.controller.abort();
      // Invalidate old output without changing saved feature/stop preferences.
      resets.push(this.controller.adapter.reset(scope));
    }
    this.resetting = Promise.allSettled(resets); this.track(this.resetting);
    this.onState('disconnected'); this.controller.debug.record('system', 'disconnected');
  }
  async refreshGroups() {
    const generation = this.generation;
    const check = () => {
      if (!this.ready || !this.accepting || this.stopped || generation !== this.generation)
        throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
    };
    try {
      check();
      const records = await this.client.getGroupList({ noCache: true });
      check();
      if (!Array.isArray(records)) throw new Error('SNOWLUMA_GROUP_LIST_INVALID');
      // Directory metadata is not membership lifecycle evidence or permission.
      // Missing groups are not removed; tombstones and existing settings survive.
      const groups = records.map(item => ({ openid: snowIdentity(this.account, item?.group_id),
        name: typeof item?.group_name === 'string' ? item.group_name : undefined }));
      for (const group of groups) await this.controller.groupAccess.observe(group.openid, { name: group.name }, check);
      check();
    } catch {
      this.report('SNOWLUMA_GROUP_LIST_FAILED');
      throw new Error('SNOWLUMA_GROUP_LIST_FAILED');
    }
  }
  async receive(event) {
    const generation = this.generation;
    const admitted = () => !this.stopped && this.accepting && this.ready && generation === this.generation;
    if (!admitted() || String(event?.self_id) !== this.account) return;
    if (event.post_type === 'message' || event.post_type === 'notice') await this.drain.arrival();
    if (!admitted()) return;
    if (event.post_type === 'notice' && ['group_increase', 'group_decrease'].includes(event.notice_type)
      && String(event.user_id) === this.account && typeof event.time === 'number' && event.time > 0) {
      return this.controller.groupLifecycle.handle({ groupId: snowIdentity(this.account, event.group_id),
        joined: event.notice_type === 'group_increase', at: event.time * 1000 });
    }
    if (event.post_type === 'notice' && await this.mutes.notice(event)) return;
    const message = await snowMessage(event, this.account);
    if (!message && event.post_type === 'notice' && admitted()) this.mutes.unhandled(event);
    if (!message || !admitted()) return;
    const scope = message.kind === 'group' ? `group:${message.groupOpenid}` : `c2c:${message.senderId}`;
    const key = `${scope}:${message.messageId}`; const now = Date.now();
    for (const [id, at] of this.seen) if (now - at > 60000) this.seen.delete(id); else break;
    if (this.seen.has(key)) return;
    this.seen.set(key, now);
    if (this.seen.size > 10000) this.seen.delete(this.seen.keys().next().value);
    message.requestId = randomUUID();
    this.controller.debug.record(scope, 'received', { requestId: message.requestId, inputChars: message.content.length, eventType: message.rawEventType });
    // All group input is discussion, including slash-prefixed text. Only private
    // input reaches command dispatch before the foreground model queue.
    await this.controller.groupRuntime.observe(message);
    if (!admitted()) return;
    if (message.kind === 'group') return;
    const response = new ChatResponse({ message, delivery: this.delivery, debug: this.controller.debug, onState: this.onState });
    try { await this.controller.messages.handle(message, value => response.send(value)); }
    catch (error) { await response.handlerFailed(error); }
    finally {
      await response.finish();
    }
  }
  async closeConnection() {
    if (!this.client.isConnected) { this.client.close(); return; }
    await new Promise((resolve, reject) => {
      const off = this.client.once('close', () => { clearTimeout(timer); resolve(); });
      const timer = setTimeout(() => { off(); reject(new Error('SNOWLUMA_CLOSE_TIMEOUT')); }, 10000);
      this.client.close();
    });
  }
  async start() {
    await this.client.connect(); await this.verification;
    if (!this.ready || this.stopped) throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
  }
  async activate() {
    if (!this.ready || this.stopped) throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
    this.accepting = true; this.controller.transportReady = true;
    await this.controller.groupRuntime.configure();
    this.track(this.mutes.reconcile(this.generation));
  }
  async stop() {
    clearTimeout(this.verifyTimer);
    this.stopped = true; this.ready = false; this.accepting = false;
    this.controller.transportReady = false; this.client.close();
    await Promise.allSettled([...this.pending]);
  }
}
