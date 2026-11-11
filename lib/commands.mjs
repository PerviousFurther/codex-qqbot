import { groupLabel } from './group-label.mjs';
import { diagnosticReport } from './diagnostic-report.mjs';
import { action, controls, interaction, overview } from './interaction.mjs';
import { contentShare } from './history.mjs';
import { publicReply, scopeId } from './policy.mjs';
import { isCommandText } from './message-input.mjs';
import { settingNumber } from './numeric-setting.mjs';

const help = '## 使用帮助\n直接聊天、发送内容链接，或说说你想看什么。\n\n浏览内容记录：/history\n查看当前状态：/status\n私聊上下文共享：在私聊发送 /context-sharing（默认关闭）\n\n菜单使用文字指令：复制所需指令并发送。编辑设置时先补充或修改指令内容；翻页和返回也请发送对应指令。群设置直接使用群号，例如 /group view 群号。文件、附件和记录请复制菜单给出的完整指令；删除确认十分钟内有效。停止任务使用 /stop current、/stop qq:QQ号 或 /stop group:群号。';

// Read-only pages and settings bypass inference; model/session changes use the task queue.
export class BotCommands {
  constructor(controller) {
    this.bot = controller;
    const page = (pattern, render) => ({ pattern, run: async context => context.reply(await render(context)) });
    // New commands register here; permission checks and matching stay in one place.
    this.routes = [
      page(/^\/stop(?:\s|$)/, ({ who, text }) => controller.taskControls.handle(who.scope, text)),
      page(/^\/manage$/, ({ who }) => controller.adminSettings.handle(who.scope, '/settings')),
      page(/^\/debug$/, ({ who }) => diagnosticReport(controller, who.scope)),
      page(/^\/web-access(?:\s|$)/, ({ who, text }) => controller.webAccessRequests.handle(who.scope, text)),
      page(/^\/sharing(?:\s|$)/, ({ who, text }) => controller.scheduledSharing.handle(who.scope, text)),
      page(/^\/media(?:\s|$)/, ({ who, text }) => controller.mediaManagement.handle(who.scope, text)),
      page(/^\/files(?:\s|$)/, ({ who, text }) => controller.fileManagement.handle(who.scope, text)),
      page(/^\/contents(?:\s|$)/, ({ who, text }) => controller.contentCleanup.handle(who.scope, text)),
      page(/^\/(?:memory|group-memory)(?:\s|$)/, ({ who, text }) => controller.conversationMaintenance.handle(who.scope, text)),
      page(/^\/(?:reset|compact)$/, ({ who, text }) => controller.conversationMaintenance.handle(who.scope, text === '/reset' ? '/memory refresh' : '/memory compact')),
      page(/^\/chat-access(?:\s|$)/, ({ text }) => controller.chatAccess.handle(text)),
      page(/^\/context-sharing(?:\s|$)/, ({ who, text }) => controller.chatContext.sharing(who, text)),
      { pattern: /^\/(?:thinking|group-thinking)(?:\s|$)/, run: context => this.thinking(context) },
      { pattern: /^\/group-models?(?:\s|$)/, run: context => this.groupModel(context) },
      page(/^\/persona(?:\s|$)/, ({ text }) => controller.personaSettings.handle(text)),
      page(/^\/system-prompt(?:\s|$)/, ({ who, text }) => controller.systemPromptSettings.handle(who.scope, text)),
      { pattern: /^\/(?:settings|preferences)(?:\s|$)/, run: context => this.settings(context) },
      page(/^\/groups(?:\s+\d+)?$|^\/group\s/, ({ who, text }) => controller.groupSettings.handle(text, who.scope)),
      page(/^\/history(?:\s+\d+)?$/, ({ text }) => controller.history.menu(text.split(/\s+/)[1])),
      { pattern: /^\/content ([a-f0-9]{32})$/, run: (context, match) => this.content(context, match[1]) },
      page(/^\/help$/, () => overview(help + '\n\n群聊、模型和其他管理功能，请发送 /settings 进入机管设置')),
      { pattern: /^\/model\s+(\S+)$/, run: ({ who, reply }, match) =>
        controller.changeConversation(who.scope, async () => reply(await controller.conversationModels.select(who.scope, match[1]))) },
      page(/^\/models(?:\s+\d+)?$|^\/model$/, ({ who, text }) => controller.conversationModels.menu(who.scope, text.split(/\s+/)[1])),
      { pattern: /^\/status$/, run: context => this.status(context) },
      { pattern: /^\/pause$/, run: context => this.pause(context) },
    ];
  }
  async dispatch(context) {
    if (!isCommandText(context.text, context.who)) return false;
    const resolved = await this.bot.groupCommands.resolve(context.text);
    if (resolved.error) { await context.reply(resolved.error); return true; }
    context = { ...context, text: resolved.text };
    for (const route of this.routes) {
      const match = route.pattern.exec(context.text);
      if (!match) continue;
      await route.run(context, match);
      return true;
    }
    // Unknown/malformed commands are local UI results, never model tasks.
    await context.reply(overview('未识别该命令。可发送 /help 查看帮助。'));
    return true;
  }
  async settings({ who, text, reply }) {
    if (/^\/settings sessions(?:\s|$)/.test(text)) {
      const raw = /^\/settings sessions(?: (\S+))?$/.exec(text)?.[1];
      const valid = settingNumber(raw, { min: 1 }) !== null;
      const render = () => this.bot.adminSettings.sessions(text === '/settings sessions' ? undefined : raw ?? '',
        valid ? value => this.bot.adapter.setMaxSessions(value) : undefined);
      if (valid) return this.bot.changeConversation(who.scope, async () => reply(await render()));
      return reply(await render());
    }
    const response = await this.bot.adminSettings.handle(who.scope, text);
    return reply(response);
  }
  async content({ who, reply }, id) {
    const bot = this.bot;
    const video = (await bot.history.records()).find(item => item.id === id);
    if (video) await bot.store.saveActivity(who.scope, { id: video.id, url: video.url, title: video.title });
    return reply(interaction(video ? `${contentShare(video)}\n\n可以直接发这条内容的链接和问题继续聊。` : '没有找到这条浏览记录。', [[controls.history, controls.watch]]));
  }
  async groupModel({ text, reply }) {
    const bot = this.bot;
    const match = /^\/(group-models|group-model) ([a-f0-9]{32})(?: (\S+))?$/.exec(text);
    if (!match) return reply(interaction('请从对应群的设置页选择模型。', [[controls.groups]]));
    const [, operation, id, value] = match;
    const group = await bot.groupAccess.read(id);
    if (!group) throw new Error('GROUP_NOT_OBSERVED');
    const scope = `group:${group.openid}`;
    const target = { list: `/group-models ${id}`, select: `/group-model ${id}`,
      thinking: `/group-thinking ${id}`,
      environment: groupLabel(group),
      back: action('返回群设置', `/group view ${id}`) };
    if (operation === 'group-models') return reply(await bot.conversationModels.menu(scope, value, target));
    return reply(await bot.changeConversation(scope, () => bot.conversationModels.select(scope, value, target)));
  }
  async thinking({ who, text, reply }) {
    const bot = this.bot;
    const match = /^\/(thinking|group-thinking)(?: (.*))?$/.exec(text);
    let scope = who.scope; let value = match?.[2] ?? '';
    let target = { thinking: '/thinking', environment: '当前私聊', back: controls.chat };
    if (match?.[1] === 'group-thinking') {
      const groupArgs = /^([a-f0-9]{32})(?: (.*))?$/.exec(value);
      if (!groupArgs) return reply(interaction('请从群设置选择思考深度。', [[controls.groups]]));
      const group = await bot.groupAccess.read(groupArgs[1]);
      if (!group) throw new Error('GROUP_NOT_OBSERVED');
      scope = `group:${group.openid}`; value = groupArgs[2] ?? '';
      target = { thinking: `/group-thinking ${group.id}`, environment: groupLabel(group), back: action('返回群设置', `/group view ${group.id}`) };
    }
    if (!value || /^page \d+$/.test(value)) return reply(await bot.conversationModels.thinkingMenu(scope, value.split(' ')[1], target));
    return reply(await bot.changeConversation(scope, () => bot.conversationModels.selectThinking(scope, value, target)));
  }
  async status({ who, reply }) {
    const lane = this.bot.lane(who.scope);
    const activity = await this.bot.store.activity(who.scope);
    const sharing = (await this.bot.scheduledSharing.records())[scopeId(who.scope)]?.enabled === true;
    const states = { idle: '空闲', responding: '正在回复', browsing: '正在浏览', paused: '已暂停', error: '出错' };
    return reply(overview(publicReply(`当前状态：${states[lane.state] ?? '处理中'}。\n定时搜寻分享：${sharing ? '已开启' : '已关闭'}。\n${activity?.title ? `最近浏览：${activity.title}` : '还没有浏览记录。'}${lane.lastFailure ? '\n最近有任务未能完成，可稍后重试。' : ''}`)));
  }
  async pause({ who, reply }) {
    await this.bot.stopConversation(who.scope);
    return reply(interaction('已停止当前任务并关闭本聊天的定时搜寻分享。发新消息仍可继续聊天。', [[controls.chat, controls.settings]]));
  }

}
