import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SerialQueue } from './serial-queue.mjs';
import { scopeId } from './policy.mjs';
import { groupTaskAccess } from './group-policy.mjs';
import { assertReplyAccess } from './reply-access.mjs';
import { deliveryFailure } from './delivery-errors.mjs';
import { action, controls, interaction } from './interaction.mjs';
import { snowScopeNumber } from './snowluma-identity.mjs';

// Resolve public selectors only against known targets; retained OpenIDs are not
// QQ numbers. Keep the conversation kind so equal numbers cannot collide.
function sharingSelector(target, adminScope) {
  const number = snowScopeNumber(target.scope);
  return number ? `${target.scope.startsWith('group:') ? 'group' : 'qq'}:${number}`
    : target.scope === adminScope ? 'current' : null;
}

const defaults = () => ({ enabled: false, minutes: 60, window: '08:00-23:00', revision: 0 });
const DAY = 86400000, BEIJING = 8 * 3600000;
const clockMinute = text => Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
export function validSharingWindow(value) {
  return value === 'all' || /^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(value ?? '')
    && value.slice(0, 5) !== value.slice(6);
}
// Fixed UTC+8 daily window; the end is exclusive, including across midnight.
export function sharingWindow(at, value = defaults().window) {
  if (!validSharingWindow(value)) throw new Error('SHARING_WINDOW_INVALID');
  if (value === 'all') return { nextAt: at, endAt: Infinity };
  const start = clockMinute(value), end = clockMinute(value.slice(6));
  const day = Math.floor((at + BEIJING) / DAY) * DAY - BEIJING;
  const minute = (at - day) / 60000;
  if (start < end) return minute < start ? { nextAt: day + start * 60000 }
    : minute >= end ? { nextAt: day + DAY + start * 60000 } : { nextAt: at, endAt: day + end * 60000 };
  return minute >= start ? { nextAt: at, endAt: day + DAY + end * 60000 }
    : minute < end ? { nextAt: at, endAt: day + end * 60000 } : { nextAt: day + start * 60000 };
}

// One timer/running instance per chat, reset by the common conversation queue.
export class ScheduledSharing {
  constructor(controller, now = Date.now, timers = { setTimeout, clearTimeout }) {
    this.controller = controller; this.now = now; this.timers = timers; this.queue = new SerialQueue();
    this.path = join(controller.store.root, 'scheduled-sharing.json'); this.entries = new Map();
  }
  async records() { await this.queue.idle; return this.controller.store.read(this.path, {}); }
  update(scope, change) {
    return this.queue.run(async () => {
      const rows = await this.controller.store.read(this.path, {});
      const row = { ...defaults(), ...rows[scopeId(scope)], scope };
      await change(row); rows[scopeId(scope)] = row;
      await this.controller.store.write(this.path, rows);
      return { ...row };
    });
  }
  cancel(entry) {
    this.timers.clearTimeout(entry.timer); entry.timer = null; entry.generation++;
  }
  busy(scope) {
    const entry = this.entries.get(scope);
    if (entry && !entry.running) this.cancel(entry);
  }
  idle(scope) {
    const entry = this.entries.get(scope);
    if (!entry) return;
    entry.finishedAt = this.now(); this.arm(entry);
  }
  occupied(scope) {
    const lane = this.controller.lane(scope);
    return lane.active || lane.pending || lane.queuedTasks || lane.maintenance;
  }
  async configure(scope, row) {
    row ??= (await this.records())[scopeId(scope)];
    let entry = this.entries.get(scope);
    if (!entry) {
      entry = { scope, generation: 0, timer: null, running: false };
      this.entries.set(scope, entry);
    }
    this.cancel(entry); entry.row = { ...defaults(), ...row }; entry.finishedAt = this.now();
    const lane = this.controller.lane(scope);
    if (entry.running && lane.active?.purpose === 'scheduled') lane.active.controller.abort();
    this.arm(entry);
  }
  async stop(scope) {
    const row = await this.update(scope, row => { row.enabled = false; row.revision++; });
    await this.configure(scope, row);
  }
  async check(scope, revision, active = () => true, owner) {
    const c = this.controller;
    await assertReplyAccess(scope, c, active);
    const row = (await this.records())[scopeId(scope)];
    const now = this.now();
    if (!row?.enabled || row.scope !== scope || row.revision !== revision
      || sharingWindow(now, row.window).nextAt !== now) throw new Error('REPLY_TURN_EXPIRED');
    if (c.draining || c.transportReady === false || c.lane(scope).maintenance) throw new Error('REPLY_TURN_EXPIRED');
    if (scope.startsWith('group:')) {
      const access = groupTaskAccess(await c.groupAccess.read(scopeId(scope)), 'scheduled', { owner });
      if (!access.canReply) throw new Error(access.reason);
    } else {
      const contact = await c.replyContacts.get(scope);
      if (contact?.blocked || !c.admins.includes(scope.slice(4)) && !contact) throw new Error('REPLY_TARGET_NOT_ALLOWED');
    }
  }
  async start() { if (!this.started) { this.started = true; await this.resume(); } }
  async resume() {
    if (!this.started || this.closed) return;
    for (const row of Object.values(await this.records())) {
      if (!row.enabled && !this.entries.has(row.scope)) continue;
      let entry = this.entries.get(row.scope);
      if (!entry || entry.row.revision !== row.revision) {
        await this.configure(row.scope, row); entry = this.entries.get(row.scope);
      }
      if (!entry.timer && !entry.running && !this.occupied(row.scope)) {
        entry.finishedAt = this.now(); this.arm(entry);
      }
    }
  }
  suspend() { for (const entry of this.entries.values()) this.cancel(entry); }
  close() { this.closed = true; this.suspend(); }
  arm(entry) {
    const c = this.controller;
    if (!this.started || this.closed || c.closed || c.draining || c.transportReady === false || c.acceptsChannelScope?.(entry.scope) === false
      || !entry.row.enabled || entry.timer || entry.running || this.occupied(entry.scope)) return;
    const due = sharingWindow(Math.max(this.now(), entry.finishedAt + entry.row.minutes * 60000), entry.row.window).nextAt;
    const generation = ++entry.generation;
    entry.timer = this.timers.setTimeout(() => {
      return this.fire(entry, generation).catch(() => c.debug.record(entry.scope, 'scheduled_sharing_failed', { reason: 'SCHEDULED_SHARING_FAILED' }));
    }, Math.min(Math.max(0, due - this.now()), 2147483647));
    entry.timer?.unref?.();
  }
  async fire(entry, generation) {
    if (this.closed || this.controller.closed || entry.generation !== generation || entry.running) return;
    this.cancel(entry);
    const c = this.controller, row = entry.row;
    if (this.occupied(entry.scope) || c.draining || c.transportReady === false || !row.enabled) return;
    const now = this.now();
    const window = sharingWindow(now, row.window);
    if (entry.finishedAt + row.minutes * 60000 > now || window.nextAt > now) { this.arm(entry); return; }
    entry.running = true;
    try {
      await this.check(entry.scope, row.revision);
      if (Number.isFinite(window.endAt)) {
        const ticket = entry.generation;
        entry.timer = this.timers.setTimeout(() => {
          if (entry.generation !== ticket || !entry.running) return;
          entry.timer = null;
          const active = c.lane(entry.scope).active;
          if (active?.purpose === 'scheduled') {
            active.interruptReason = 'SHARING_QUIET_HOURS'; active.controller.abort();
          }
        }, Math.max(0, window.endAt - this.now()));
        entry.timer?.unref?.();
      }
      await this.execute({ ...row, scope: entry.scope });
    } catch (error) {
      if (deliveryFailure(error, { path: 'scheduled_reply' }).kind !== 'canceled') await c.reportTaskFailure(entry.scope, error);
    } finally {
      this.cancel(entry); entry.running = false; entry.finishedAt = this.now(); this.arm(entry);
    }
  }
  async execute(row) {
    const c = this.controller; const scope = row.scope; const lane = c.lane(scope);
    if (this.occupied(scope)) return;
    const epoch = lane.epoch; const requestId = randomUUID();
    const active = () => !c.closed && lane.epoch === epoch && !lane.active?.controller.signal.aborted;
    return c.requests.queue(scope, async () => {
      if (!active() || lane.pending || lane.active) return;
      await this.check(scope, row.revision, active);
      const check = owner => this.check(scope, row.revision, active, owner);
      const routing = await c.replyRouting.session(scope, requestId, active, check, { currentOnly: true, kind: 'scheduled' });
      const prompt = 'This is an explicitly enabled scheduled browsing and participation turn for the current conversation. '
        + 'Choose what to explore and share from the current conversation or group discussion, relevant retained context, your persona and interests. '
        + 'Consult available current-conversation records and existing notes when useful; do not treat an old topic as current without evidence. '
        + 'Search and inspect public sources to follow your curiosity and ground factual claims. '
        + 'Prefer a brief natural message to keep the conversation lively when it fits: share a discovery, offer a thought or ask a relevant question. '
        + 'A link is useful when discussing a source, but a formal recommendation is not required. Completing without sending any message is also valid. '
        + 'No new user message or project-file request is supplied. Existing access and privacy rules still apply.';
      c.debug.record(scope, 'scheduled_sharing_started', { requestId });
      await c.run(scope, prompt, await c.store.conversation(scope), { background: true, purpose: 'scheduled', requestId,
        isCurrent: active, scheduledCheck: check,
        onReply: (text, stillActive, media, interaction, file) => {
          if (interaction) throw new Error('REPLY_INTERACTION_INVALID');
          return routing.send('current', text, media, stillActive, file);
        } });
      c.debug.record(scope, 'scheduled_sharing_finished', { requestId });
    }, async error => {
      if (!active()) return;
      if (['rate_limited', 'canceled'].includes(deliveryFailure(error, { path: 'scheduled_reply' }).kind)) return;
      await c.reportTaskFailure(scope, error, requestId);
    });
  }
  async handle(adminScope, text) {
    const c = this.controller;
    const match = /^\/sharing(?: (current|(?:group|qq):[1-9]\d{4,15}|page)(?: (on|off|interval|window|\d+)(?: ([\s\S]+))?)?)?$/.exec(text);
    if (!match) return interaction('请从定时搜寻分享页面选择聊天并编辑设置。', [[action('定时搜寻分享', '/sharing')]]);
    const targets = (await c.taskControls.targets(adminScope))
      .map(target => ({ ...target, selector: sharingSelector(target, adminScope) })).filter(target => target.selector)
      .map(target => ({ ...target, name: target.selector === 'current' ? target.name
        : `${target.name}（${target.selector.replace('group:', '群号 ').replace('qq:', 'QQ ')}）` }));
    if (!match[1] || match[1] === 'page') {
      const pages = Math.max(1, Math.ceil(targets.length / 4));
      const page = Math.min(pages, Math.max(1, Number(match[2]) || 1));
      const rows = await this.records();
      const buttons = targets.slice((page - 1) * 4, page * 4).map(target => [action(
        `${target.name}：${rows[target.id]?.enabled ? '开' : '关'}`, `/sharing ${target.selector}`)]);
      const nav = [];
      if (page > 1) nav.push(action('上一页', `/sharing page ${page - 1}`));
      if (page < pages) nav.push(action('下一页', `/sharing page ${page + 1}`));
      nav.push(controls.settings); buttons.push(nav);
      return interaction(`## 定时搜寻分享（${page}/${pages}）\n每个聊天分别设置开关、处理结束后的等待时间和北京时间活动时段，默认关闭。角色会结合当前聊天或群聊决定浏览什么，可随手记笔记、在之后聊天时使用；鼓励自然分享或聊几句，也可以保持安静。只向所选聊天发送。群聊需已授权并开启群聊记录，自动接话与跨会话接收开关不影响本功能。停止的任务需手动恢复。`, buttons);
    }
    const target = targets.find(item => match[1] === 'current' ? item.scope === adminScope : item.selector === match[1]);
    if (!target) throw new Error('CONVERSATION_NOT_ALLOWED');
    const [, , operation, raw] = match;
    let notice = '';
    if (operation) {
      const minutes = Number(raw);
      if (operation === 'interval' && (!/^\d+$/.test(raw ?? '') || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525600)) notice = '请输入 1～525600 的整数分钟，原值未改动。';
      else if (operation === 'window' && !validSharingWindow(raw)) notice = '请输入北京时间时段，如 08:00-23:00，或 all 表示全天；支持跨午夜，起止时间不能相同。';
      else if (!['on', 'off', 'interval', 'window'].includes(operation) || ['on', 'off'].includes(operation) && raw) notice = '设置指令格式错误，原值未改动。';
      else {
        const updated = await this.update(target.scope, row => {
          if (operation === 'on' || operation === 'off') row.enabled = operation === 'on';
          if (operation === 'interval') row.minutes = minutes;
          if (operation === 'window') row.window = raw;
          row.revision++;
        });
        await this.configure(target.scope, updated);
        notice = '已保存，仅影响所选聊天；不会恢复已停止的任务。';
      }
    }
    const row = { ...defaults(), ...(await this.records())[target.id] };
    const prefix = `/sharing ${target.selector}`;
    return interaction(`## ${target.name} · 定时搜寻分享\n状态：${row.enabled ? '开' : '关'}\n处理结束后等待：${row.minutes} 分钟\n活动时段（北京时间）：${row.window === 'all' ? '全天' : row.window}\n浏览和分享什么由角色结合聊天上下文决定，可记笔记并在之后聊天时使用；鼓励自然聊几句，也可不发送。\n本聊天有任务时不启动，每轮任务全部结束后重新计时；活动时段外免打扰。重启或重连后重新等待，不补跑。关闭会取消当前搜寻，但已提交的消息无法撤回。${notice ? `\n\n${notice}` : ''}`, [
      [action(row.enabled ? '关闭定时分享' : '开启定时分享', `${prefix} ${row.enabled ? 'off' : 'on'}`)],
      [action('设置等待时间', `${prefix} interval`, { enter: false, input: { label: '分钟', example: '60' } })],
      [action('设置活动时段', `${prefix} window`, { enter: false, input: { label: '北京时间时段', example: '08:00-23:00', hint: '时段外免打扰；支持跨午夜，如 22:00-06:00；all 表示全天。' } })],
      [action('返回聊天列表', '/sharing'), controls.settings],
    ]);
  }
}
