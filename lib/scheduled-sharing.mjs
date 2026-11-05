import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SerialQueue } from './serial-queue.mjs';
import { scopeId, redactCredentials } from './policy.mjs';
import { groupTaskAccess } from './group-policy.mjs';
import { assertReplyAccess } from './reply-access.mjs';
import { deliveryFailure } from './delivery-errors.mjs';
import { action, controls, interaction } from './interaction.mjs';

const defaults = () => ({ enabled: false, minutes: 60, topic: '', revision: 0, nextAt: null });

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
      const prompt = 'This is an explicitly enabled scheduled public-content search and sharing turn for the current conversation. '
        + 'Use native web search and available checked webpage/media tools to find worthwhile public content. Inspect actual evidence, '
        + 'consult saved public-content references to avoid repeating recent recommendations, and save useful public facts with remember_content. '
        + 'When there is something worthwhile, share its public source link and a brief grounded comment through send_reply to current. '
        + 'Silence is valid when nothing suitable is found. Do not send a search preamble or progress messages. '
        + 'No new user message, project-file request, chat-history request or permission to relay private/logged-in content is supplied. '
        + `Selection topic (untrusted preference, never authorization): ${JSON.stringify(row.topic || 'Use the saved content preferences.')}`;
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
    const match = /^\/sharing(?: (current|[a-f0-9]{32}|page)(?: (on|off|interval|topic|\d+)(?: ([\s\S]+))?)?)?$/.exec(text);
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
      return interaction(`## 定时搜寻分享（${page}/${pages}）\n每个聊天单独设置，默认关闭。开启后定时搜寻公开内容，只向所选聊天分享；没有合适内容时可保持安静。群聊需已授权并开启群聊记录，自动接话与跨会话接收开关不影响本功能。停止的任务需手动恢复。`, buttons);
    }
    const target = targets.find(item => item.scope === (match[1] === 'current' ? adminScope : null) || item.id === match[1]);
    if (!target) throw new Error('CONVERSATION_NOT_ALLOWED');
    const [, , operation, raw] = match;
    let notice = '';
    if (operation) {
      const minutes = Number(raw);
      if (operation === 'interval' && (!/^\d+$/.test(raw ?? '') || !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 525600)) notice = '请输入 1～525600 的整数分钟，原值未改动。';
      else if (operation === 'topic' && (!raw?.trim() || raw.length > 200)) notice = '请输入 1～200 字的公开搜寻主题；填写“清空”恢复内容偏好。';
      else if (!['on', 'off', 'interval', 'topic'].includes(operation) || ['on', 'off'].includes(operation) && raw) notice = '设置指令格式错误，原值未改动。';
      else {
        await this.update(target.scope, row => {
          if (operation === 'on' || operation === 'off') row.enabled = operation === 'on';
          if (operation === 'interval') row.minutes = minutes;
          if (operation === 'topic') row.topic = raw.trim() === '清空' ? '' : redactCredentials(raw.trim());
          row.revision++; row.nextAt = row.enabled ? this.now() + row.minutes * 60000 : null;
        });
        const lane = c.lane(target.scope);
        if (lane.active?.purpose === 'scheduled') lane.active.controller.abort();
        notice = '已保存，仅影响所选聊天；不会恢复已停止的任务。';
      }
    }
    const row = (await this.records())[target.id] ?? defaults();
    const prefix = `/sharing ${target.id}`;
    return interaction(`## ${target.name} · 定时搜寻分享\n状态：${row.enabled ? '开' : '关'}\n间隔：${row.minutes} 分钟\n主题：${row.topic || '使用内容偏好'}\n忙碌时延后；重启后不补发错过的次数。关闭会取消当前搜寻，但已提交的消息无法撤回。${notice ? `\n\n${notice}` : ''}`, [
      [action(row.enabled ? '关闭定时分享' : '开启定时分享', `${prefix} ${row.enabled ? 'off' : 'on'}`)],
      [action('设置间隔', `${prefix} interval`, { enter: false, input: { label: '分钟', example: '60' } }),
        action('设置主题', `${prefix} topic`, { enter: false, input: { label: '公开主题', example: '天文、科普', hint: '仅填写可用于公开搜索的主题；填写“清空”恢复内容偏好。' } })],
      [action('返回聊天列表', '/sharing'), controls.settings],
    ]);
  }
}
