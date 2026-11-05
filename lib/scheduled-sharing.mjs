import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SerialQueue } from './serial-queue.mjs';
import { scopeId } from './policy.mjs';
import { groupTaskAccess } from './group-policy.mjs';
import { assertReplyAccess } from './reply-access.mjs';
import { deliveryFailure } from './delivery-errors.mjs';
import { action, controls, interaction } from './interaction.mjs';

const defaults = () => ({ enabled: false, minutes: 60, revision: 0, nextAt: null });

// One explicit schedule per known conversation. Claim before inference, never replay missed work.
export class ScheduledSharing {
  constructor(controller, now = Date.now) {
    this.controller = controller; this.now = now; this.queue = new SerialQueue();
    this.path = join(controller.store.root, 'scheduled-sharing.json');
  }
  async records() { await this.queue.idle; return this.controller.store.read(this.path, {}); }
  update(scope, change) {
    return this.queue.run(async () => {
      const rows = await this.controller.store.read(this.path, {});
      const row = rows[scopeId(scope)] ?? { ...defaults(), scope };
      await change(row); rows[scopeId(scope)] = row;
      await this.controller.store.write(this.path, rows);
      return { ...row };
    });
  }
  async stop(scope) {
    await this.update(scope, row => { row.enabled = false; row.nextAt = null; row.revision++; });
  }
  async check(scope, revision, active = () => true, owner) {
    const c = this.controller;
    await assertReplyAccess(scope, c, active);
    const row = (await this.records())[scopeId(scope)];
    if (!row?.enabled || row.scope !== scope || row.revision !== revision) throw new Error('REPLY_TURN_EXPIRED');
    if (c.draining || c.transportReady === false || c.lane(scope).maintenance) throw new Error('REPLY_TURN_EXPIRED');
    if (scope.startsWith('group:')) {
      const access = groupTaskAccess(await c.groupAccess.read(scopeId(scope)), 'scheduled', { owner });
      if (!access.canReply) throw new Error(access.reason);
    } else {
      const contact = await c.replyContacts.get(scope);
      if (contact?.blocked || !c.admins.includes(scope.slice(4)) && !contact) throw new Error('REPLY_TARGET_NOT_ALLOWED');
    }
  }
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, 30000);
    this.timer.unref();
  }
  close() { clearInterval(this.timer); this.timer = null; }
  async tick() {
    if (this.running) return;
    this.running = true;
    const c = this.controller;
    try {
      if (c.closed || c.draining || c.transportReady === false || c.foregroundPending()) return;
      for (const row of Object.values(await this.records())) {
        if (c.closed || c.draining || c.transportReady === false || c.foregroundPending()) break;
        if (!row.enabled || !Number.isSafeInteger(row.nextAt) || row.nextAt > this.now()) continue;
        const lane = c.lane(row.scope);
        if (lane.pending || lane.active || lane.maintenance) continue;
        try { await this.check(row.scope, row.revision); }
        catch (error) {
          if (deliveryFailure(error, { path: 'scheduled_reply' }).kind !== 'canceled') await c.reportTaskFailure(row.scope, error);
          continue;
        }
        await this.execute(row);
      }
    } catch (error) { await c.reportTaskFailure('system', error).catch(() => {}); }
    finally { this.running = false; }
  }
  async execute(row) {
    const c = this.controller; const scope = row.scope; const lane = c.lane(scope);
    const epoch = lane.epoch; const requestId = randomUUID();
    const active = () => !c.closed && lane.epoch === epoch && !lane.active?.controller.signal.aborted;
    return c.requests.queue(scope, async () => {
      if (!active() || lane.pending || c.foregroundPending() || lane.active) return;
      await this.check(scope, row.revision, active);
      let claimed = false;
      await this.update(scope, current => {
        if (!current.enabled || current.revision !== row.revision || current.nextAt > this.now()) return;
        current.nextAt = this.now() + current.minutes * 60000; claimed = true;
      });
      if (!claimed) return;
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
    const match = /^\/sharing(?: (current|[a-f0-9]{32}|page)(?: (on|off|interval|\d+)(?: ([\s\S]+))?)?)?$/.exec(text);
    if (!match) return interaction('请从定时搜寻分享页面选择聊天并编辑设置。', [[action('定时搜寻分享', '/sharing')]]);
    const targets = await c.taskControls.targets(adminScope);
    if (!match[1] || match[1] === 'page') {
      const pages = Math.max(1, Math.ceil(targets.length / 4));
      const page = Math.min(pages, Math.max(1, Number(match[2]) || 1));
      const rows = await this.records();
      const buttons = targets.slice((page - 1) * 4, page * 4).map(target => [action(
        `${target.name}：${rows[target.id]?.enabled ? '开' : '关'}`, `/sharing ${target.id}`)]);
      const nav = [];
      if (page > 1) nav.push(action('上一页', `/sharing page ${page - 1}`));
      if (page < pages) nav.push(action('下一页', `/sharing page ${page + 1}`));
      nav.push(controls.settings); buttons.push(nav);
      return interaction(`## 定时搜寻分享（${page}/${pages}）\n每个聊天只需设置开关和间隔，默认关闭。角色会结合当前聊天或群聊决定浏览什么，可随手记笔记、在之后聊天时使用；鼓励自然分享或聊几句，也可以保持安静。只向所选聊天发送。群聊需已授权并开启群聊记录，自动接话与跨会话接收开关不影响本功能。停止的任务需手动恢复。`, buttons);
    }
    const target = targets.find(item => item.scope === (match[1] === 'current' ? adminScope : null) || item.id === match[1]);
    if (!target) throw new Error('CONVERSATION_NOT_ALLOWED');
    const [, , operation, raw] = match;
    let notice = '';
    if (operation) {
      const minutes = Number(raw);
      if (operation === 'interval' && (!/^\d+$/.test(raw ?? '') || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525600)) notice = '请输入 1～525600 的整数分钟，原值未改动。';
      else if (!['on', 'off', 'interval'].includes(operation) || ['on', 'off'].includes(operation) && raw) notice = '设置指令格式错误，原值未改动。';
      else {
        await this.update(target.scope, row => {
          if (operation === 'on' || operation === 'off') row.enabled = operation === 'on';
          if (operation === 'interval') row.minutes = minutes;
          row.revision++; row.nextAt = row.enabled ? this.now() + row.minutes * 60000 : null;
        });
        const lane = c.lane(target.scope);
        if (lane.active?.purpose === 'scheduled') lane.active.controller.abort();
        notice = '已保存，仅影响所选聊天；不会恢复已停止的任务。';
      }
    }
    const row = (await this.records())[target.id] ?? defaults();
    const prefix = `/sharing ${target.id}`;
    return interaction(`## ${target.name} · 定时搜寻分享\n状态：${row.enabled ? '开' : '关'}\n间隔：${row.minutes} 分钟\n浏览和分享什么由角色结合聊天上下文决定，可记笔记并在之后聊天时使用；鼓励自然聊几句，也可不发送。\n到点忙碌或断线时延后，恢复后只运行一次，从实际开始时间计算下一次；关闭或停止时不累积任务。关闭会取消当前搜寻，但已提交的消息无法撤回。${notice ? `\n\n${notice}` : ''}`, [
      [action(row.enabled ? '关闭定时分享' : '开启定时分享', `${prefix} ${row.enabled ? 'off' : 'on'}`)],
      [action('设置间隔', `${prefix} interval`, { enter: false, input: { label: '分钟', example: '60' } })],
      [action('返回聊天列表', '/sharing'), controls.settings],
    ]);
  }
}
