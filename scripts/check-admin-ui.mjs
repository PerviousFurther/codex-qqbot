import { GroupCommands } from '../lib/group-commands.mjs';
import { TaskControls } from '../lib/task-controls.mjs';
// Offline operator-interface checks: temporary settings, fake model catalogue,
// fake QQ API and no model inference, browser, login or real message submission.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../lib/store.mjs';
import { VideoController } from '../lib/controller.mjs';
import { AdminSettings } from '../lib/admin-settings.mjs';
import { scopeId } from '../lib/policy.mjs';
import { modelMenu } from '../lib/model-menu.mjs';
import { diagnosticReport } from '../lib/diagnostic-report.mjs';
import { validateControls, commandInstructions } from '../lib/interaction.mjs';
import { ChatDelivery } from '../lib/chat-delivery.mjs';
import { DeliveryDiagnostics } from '../lib/delivery-errors.mjs';
import { ChatResponse } from '../lib/chat-response.mjs';
import { RequestUpdates } from '../lib/request-updates.mjs';
import { AdminNotifications } from '../lib/admin-notifications.mjs';
import { personaTokenLimit, personaTokens } from '../lib/persona-tokens.mjs';
import { personaInstructions } from '../lib/persona.mjs';
import { DEFAULT_SYSTEM_PROMPT, SystemPromptSettings } from '../lib/system-prompt.mjs';

const root = await mkdtemp(join(tmpdir(), 'watch-admin-ui-'));
const store = new Store(root); let controller;
try {
  let inference = 0;
  const catalogue = Array.from({ length: 11 }, (_, index) => ({ id: `fixture-${index}`, name: `测试模型 ${index}`,
    isDefault: index === 0, defaultEffort: 'low', efforts: [{ id: 'low' }, { id: 'high' }] }));
  controller = new VideoController({ store, admins: ['operator'], adapter: {
    maxSessions: 2, setMaxSessions: async value => { controller.adapter.maxSessions = value; },
    models: async () => catalogue, reset: async () => {}, compact: async () => false, close: async () => {},
    run: async () => { inference++; throw new Error('INFERENCE_NOT_ALLOWED'); },
  } });
  const scope = 'c2c:operator'; const groupScope = 'group:fixture'; const id = scopeId(groupScope);
  const group = { id, openid: 'fixture', name: '测试群', allowed: true, listen: true, engage: true,
    taskBlocked: 'SEND_FAILED', pushPending: true, pushOwner: 'fixture-owner', ownerScope: scope,
    observedAt: new Date().toISOString(), platform: { state: { error: 'PLATFORM_ERROR_SENTINEL' } } };
  await store.write(controller.groupAccess.path(id), group);
  await store.saveConversation(scope, { seen: ['old-message'], model: 'fixture-0', threadId: 'retained-thread' });
  const beforeGroup = await controller.groupAccess.read(id);
  const beforeAdmin = await controller.adminSettings.read(scope);
  const beforeCheckpoint = await store.conversation(scope);
  const menus = new Map();
  const render = async (text, who = { scope, admin: true, private: true }) => {
    const responses = [];
    const handled = await controller.commands.dispatch({ text, who, message: { senderId: 'operator' }, reply: async value => responses.push(value) });
    if (!(who.admin && who.private)) {
      assert.equal(handled, false); assert.equal(responses.length, 0); return;
    }
    assert(handled);
    assert.equal(responses.length, 1, text);
    return responses[0];
  };
  const pages = ['/settings', '/settings chat', '/settings data', '/settings display', '/settings browsing',
    '/preferences', '/preferences topics', '/preferences avoid', '/preferences duration', '/preferences style',
    '/persona', '/persona custom', '/system-prompt', '/system-prompt view 2',
    '/models', '/models 2', '/thinking', '/groups', `/group view ${id}`, `/group more ${id}`,
    `/group schedule ${id}`, ...['chars', 'count', 'wait', 'context', 'messages'].map(field => `/group schedule ${id} ${field}`),
    `/group-models ${id}`, `/group-thinking ${id}`, `/group-memory ${id}`,
    '/memory', '/contents', '/stop', '/help', '/status', '/context-sharing',
    '/sharing', '/sharing current', '/settings sessions'];
  for (const command of pages) {
    const response = await render(command); menus.set(command, response);
    assert.equal(typeof response.text, 'string', command);
    assert(!/MCP|Codex|Agent RPC|Trace ID|o200k|程序拆分|发送预留|最小模型调用间隔|PLATFORM_ERROR_SENTINEL/.test(response.text), command);
    assert(response.buttons, command); validateControls(response.buttons);
    assert(!/按钮|点击/.test(response.text), command);
    const instructions = commandInstructions(response.buttons);
    for (const item of response.buttons.rows.flat()) {
      assert(instructions.includes(`\n${item.command}`), command);
      if (item.enter === false) assert(instructions.includes(`${item.label}（编辑后发送）`), command);
    }
    for (const button of response.buttons.rows.flat()) {
      if (button.command.startsWith('/')) assert(controller.commands.routes.some(route => route.pattern.test(button.command)), `${command}: ${button.command}`);
      assert(!/^\/debug\s|^\/group (?:platform|refresh)\s|^\/settings more$/.test(button.command), command);
    }
  }
  // Menu object IDs/tokens stay literal; only group target positions change.
  const groupCommands = new GroupCommands();
  const file = 'd'.repeat(32), token = 'e'.repeat(24);
  const nativeControls = { rows: [[
    { label: '文件', command: `/files current view ${file}` },
    { label: '确认', command: `/contents confirm ${token}` },
    { label: '分享', command: '/sharing qq:777777 interval', enter: false,
      input: { label: '分钟', example: '60' } },
  ]] };
  assert.deepEqual(await groupCommands.prepare(nativeControls), nativeControls);
  const repeated = new GroupCommands();
  assert.deepEqual(await repeated.prepare(nativeControls), nativeControls);
  for (const menu of menus.values()) {
    assert.deepEqual(await groupCommands.prepare(menu.buttons), menu.buttons);
    assert(!commandInstructions(menu.buttons).includes('#编号'));
    for (const item of menu.buttons.rows.flat()) {
      assert.equal((await groupCommands.resolve(item.command)).text, item.command);
      if (item.enter === false) assert(commandInstructions({ rows: [[item]] }).includes(item.input.example));
    }
  }
  const literal = `/group remark ${id} #999999 ${file}`;
  assert.equal((await groupCommands.resolve(literal)).text, literal);
  assert.equal(await render(`/group allow ${id}`, { scope: groupScope, admin: false, private: false }), undefined);
  const malformedFileCommand = await render('/files current view invalid');
  assert(malformedFileCommand.text.includes('请从文件与笔记页面选择操作'));
  const stopped = [], adminScope = 'c2c:sl~123456~654321';
  const tasks = new TaskControls({ groups: { records: async () => [
    { id: 'group-id', openid: 'sl~123456~777777', name: 'Group' },
  ] }, contacts: { records: async () => [
    { id: 'private-id', openid: 'sl~123456~777777', name: 'Person' },
    { id: 'legacy-id', openid: 'legacy-openid', name: 'Old' },
  ] }, lane: () => ({}), stop: async target => stopped.push(target) });
  const stopMenu = await tasks.handle(adminScope, '/stop');
  const stopCommands = stopMenu.buttons.rows.flat().map(item => item.command);
  assert(stopCommands.includes('/stop qq:777777')); assert(stopCommands.includes('/stop group:777777'));
  assert(!stopCommands.some(command => command.includes('#') || command.includes('legacy-id')));
  await tasks.handle(adminScope, '/stop qq:000777777');
  await assert.rejects(tasks.handle(adminScope, '/stop qq:999999'), /CONVERSATION_NOT_ALLOWED/);
  assert.deepEqual(stopped, []);
  await tasks.handle(adminScope, '/stop qq:777777');
  await tasks.handle(adminScope, '/stop group:777777');
  await tasks.handle(adminScope, '/stop current');
  assert.deepEqual(stopped, ['c2c:sl~123456~777777', 'group:sl~123456~777777', adminScope]);
  const homeButtons = menus.get('/settings').buttons.rows.flat();
  assert.equal(homeButtons.filter(button => button.command === '/debug').length, 0);
  assert(homeButtons.some(button => button.command === '/settings display'));
  assert.equal(menus.get('/settings display').buttons.rows.flat().filter(button => button.command === '/debug').length, 1);
  assert(homeButtons.some(button => button.command === '/settings chat'));
  assert(homeButtons.some(button => button.command === '/settings data'));
  assert(menus.get('/group more ' + id).buttons.rows.flat().every(button => !button.command.startsWith('/debug')));
  assert(menus.get('/groups').buttons.rows.flat().some(button => button.command === '/settings'));
  assert(!menus.get('/help').text.includes('/group-memory'));
  assert.deepEqual(await controller.groupAccess.read(id), beforeGroup);
  assert.deepEqual(await controller.adminSettings.read(scope), beforeAdmin);
  assert.deepEqual(await store.conversation(scope), beforeCheckpoint);
  assert.equal((await controller.adminSettings.runtime()).maxSessions, 2);
  await render('/settings sessions 4');
  assert.equal(controller.adapter.maxSessions, 4);
  assert.equal((await new AdminSettings(store).runtime()).maxSessions, 4);
  for (const value of ['0', '-1', '1.5', '9007199254740992', '4 extra']) await render(`/settings sessions ${value}`);
  await render('/settings sessions 8', { scope: 'c2c:ordinary', admin: false, private: true });
  await render('/settings sessions 8', { scope: groupScope, admin: false, private: false });
  assert.equal((await controller.adminSettings.runtime()).maxSessions, 4);
  assert.equal(controller.adapter.maxSessions, 4); assert.equal(inference, 0);
  assert.deepEqual(await controller.groupAccess.read(id), beforeGroup);
  await render('/settings sessions 2');

  // Global prompt edits are private administrator commands, never inference or file writes.
  assert(homeButtons.some(button => button.command === '/system-prompt'));
  assert.equal((await controller.systemPromptSettings.read()).text, DEFAULT_SYSTEM_PROMPT);
  const customPrompt = 'Observe every supplied message.\n\nKeep punctuation,  spaces and Markdown **as written**.  ';
  await render('/system-prompt set ' + customPrompt);
  assert.deepEqual(await new SystemPromptSettings(controller).read(), { text: customPrompt, custom: true });
  for (const command of ['/system-prompt set', '/system-prompt set   ', '/system-prompt set ' + 'a'.repeat(65537), '/system-prompt reset extra']) await render(command);
  await render('/system-prompt set denied', { scope: 'c2c:other', admin: false, private: true });
  await render('/system-prompt reset', { scope: groupScope, admin: true, private: false });
  await assert.rejects(controller.systemPromptSettings.handle('c2c:other', '/system-prompt reset'), /ADMIN_ACCESS_REVOKED/);
  await assert.rejects(controller.systemPromptSettings.handle(groupScope, '/system-prompt reset'), /ADMIN_ACCESS_REVOKED/);
  assert.equal((await controller.systemPromptSettings.read()).text, customPrompt);
  const originalRun = controller.adapter.run;
  let accepted, finish, runningOptions;
  const entered = new Promise(resolve => { accepted = resolve; });
  const held = new Promise(resolve => { finish = resolve; });
  controller.adapter.run = async options => { runningOptions = options; accepted(); await held; return { sharedState: null }; };
  const running = controller.run(scope, 'synthetic prompt-update turn', beforeCheckpoint);
  await entered;
  await render('/system-prompt set Next-turn prompt.');
  assert.equal(runningOptions.systemPrompt, customPrompt);
  assert.equal(runningOptions.signal.aborted, false);
  finish(); await running;
  controller.adapter.run = async options => { assert.equal(options.systemPrompt, 'Next-turn prompt.'); return { sharedState: null }; };
  await controller.run(scope, 'synthetic next turn', beforeCheckpoint);
  controller.adapter.run = originalRun;
  assert.deepEqual(await controller.groupAccess.read(id), beforeGroup);
  assert.deepEqual(await store.conversation(scope), beforeCheckpoint);
  assert.equal(inference, 0);
  await render('/system-prompt reset');
  assert.deepEqual(await controller.systemPromptSettings.read(), { text: DEFAULT_SYSTEM_PROMPT, custom: false });

  // Long administrator persona commands reach token validation without entering inference.
  assert.equal(personaTokenLimit, 5000);
  const description = 'a '.repeat(personaTokenLimit - 1) + 'a';
  assert.equal(personaTokens(description), personaTokenLimit);
  assert(description.length > 6000);
  const personaReplies = [];
  const setPersona = content => controller.messages.handle({ kind: 'c2c', senderId: 'operator',
    messageId: 'persona-fixture', content }, async value => personaReplies.push(value));
  await setPersona('/persona custom ' + description);
  assert(personaReplies.at(-1).text.includes('5000/5000'));
  assert(personaReplies.at(-1).text.includes('前 600 字符预览'));
  const savedPersona = await controller.personaSettings.read();
  assert.equal(savedPersona.description, description);
  assert(personaInstructions(savedPersona).includes(JSON.stringify(description)));
  await setPersona('/persona custom ' + description + ' a');
  assert(personaReplies.at(-1).text.includes('5001/5000'));
  assert.deepEqual(await controller.personaSettings.read(), savedPersona);
  await render('/persona custom denied', { scope: 'c2c:other', admin: false, private: true });
  assert.deepEqual(await controller.personaSettings.read(), savedPersona);
  assert.equal(inference, 0);
  await render('/persona reset');
  assert.equal((await controller.personaSettings.read()).description, '');
  const personaPage = await controller.personaSettings.handle('/persona');
  assert(!personaPage.buttons.rows.flat().some(button => /\/persona (cat|senpai|wit|scholar|natural)$/.test(button.command)));
  const groupPage = await controller.groupSettings.detail(await controller.groupAccess.read(id));
  assert(!/冷场|内容分享/.test(groupPage.text));
  assert(groupPage.text.includes('接收跨会话消息'));


  // Monitoring is opt-in, persisted only for this administrator's private chat.
  assert.equal(beforeAdmin.toolMonitor, false);
  assert(!('progress' in beforeAdmin)); assert(!('details' in beforeAdmin));
  assert(!/进度提示|简短说明/.test(menus.get('/settings display').text));
  assert(menus.get('/group more ' + id).buttons.rows.flat().every(button => !button.command.includes('progress-')));
  assert(![...menus.values()].some(page => page.buttons.rows.flat().some(button => /reply/.test(button.command))));
  assert(menus.get('/group more ' + id).buttons.rows.flat().some(button => button.command === `/group tool-monitor-on ${id}`));
  assert(menus.get('/group more ' + id).text.includes('反馈只发给机管'));
  await render(`/group tool-monitor-on ${id}`);
  const monitoredGroup = await controller.groupAccess.read(id);
  assert.equal(monitoredGroup.toolMonitor, true);
  assert.equal(monitoredGroup.taskBlocked, beforeGroup.taskBlocked);
  assert.equal(monitoredGroup.pushOwner, beforeGroup.pushOwner);
  assert.deepEqual(await controller.adminSettings.read(scope), beforeAdmin);
  await render(`/group tool-monitor-off ${id}`);
  assert.equal((await controller.groupAccess.read(id)).toolMonitor, false);
  await controller.groupAccess.update(id, value => { delete value.toolMonitor; });
  await render('/settings toolMonitor on');
  assert.equal((await controller.adminSettings.read(scope)).toolMonitor, true);
  assert.equal((await controller.adminSettings.read('c2c:other')).toolMonitor, false);
  await render('/settings toolMonitor off');
  assert.deepEqual(await controller.adminSettings.read(scope), beforeAdmin);
  const updates = [];
  const monitor = new RequestUpdates({ toolMonitor: true }, async value => updates.push(value));
  for (let index = 0; index < 2; index++) monitor.update({ kind: 'tool', name: 'read_webpage_media', arguments: 'PARAMETER_SENTINEL' });
  monitor.update({ kind: 'tool-result', name: 'read_webpage_media', status: 'completed', elapsedMs: 1250, result: 'BODY_SENTINEL' });
  monitor.update({ kind: 'tool-result', name: 'read_webpage_media', status: 'failed', elapsedMs: 30 });
  monitor.update({ kind: 'tool-result', name: 'read_webpage', status: 'interrupted', elapsedMs: 500 });
  monitor.update({ kind: 'tool', name: 'UNTRUSTED_TOOL_SENTINEL' });
  monitor.update({ kind: 'explanation', text: 'COMMENTARY_SENTINEL' });
  await monitor.finish();
  assert.equal(updates.length, 6);
  assert(updates.every(value => value.event === 'progress'));
  assert.equal(updates.filter(value => value.text.includes('开始')).length, 2);
  assert(updates.some(value => value.text.includes('已完成（用时 1.3 秒）')));
  assert(updates.some(value => value.text.includes('未能完成')));
  assert(updates.some(value => value.text.includes('已中断')));
  assert(!JSON.stringify(updates).includes('SENTINEL'));
  let disabledSends = 0;
  const disabled = new RequestUpdates({}, async () => { disabledSends++; });
  disabled.update({ kind: 'tool', name: 'read_webpage_media' });
  disabled.update({ kind: 'tool-result', name: 'read_webpage_media', status: 'completed', elapsedMs: 10 });
  await disabled.finish(); assert.equal(disabledSends, 0);

  // Every catalogue entry remains selectable, including at pagination boundaries;
  // return/previous/next buttons all count toward QQ's five-button model limit.
  for (let count = 0; count <= 25; count++) {
    const models = Array.from({ length: count }, (_, i) => ({ id: `model-${i}`, name: `模型 ${i}` }));
    const chosen = []; let page = 1;
    do {
      const result = modelMenu(models, 'model-0', page, { back: { label: '返回本群', command: `/group view ${id}` } });
      validateControls(result.buttons);
      assert(result.buttons.rows.every(row => row.length === 1)); assert(result.buttons.rows.length <= 5);
      const buttons = result.buttons.rows.flat();
      assert(buttons.some(button => button.command === `/group view ${id}`));
      chosen.push(...buttons.filter(button => button.command.startsWith('/model ')).map(button => button.command.slice(7)));
      if (!buttons.some(button => button.command === `/models ${page + 1}`)) break;
      page++;
    } while (page <= 30);
    assert.deepEqual(chosen, models.map(model => model.id));
  }

  // Sensitive mutations stay explicit and scoped; these requests only ask for
  // confirmation and never execute clear/reset/model actions.
  for (const command of ['/memory clear', `/group-memory ${id} clear`, '/contents clear']) {
    const confirmation = await render(command);
    assert(confirmation.text.includes('无法撤销')); validateControls(confirmation.buttons);
    assert(confirmation.buttons.rows.flat().some(button => /confirm [a-f0-9]+$/.test(button.command)));
  }
  assert.deepEqual(await store.conversation(scope), beforeCheckpoint);
  for (const who of [{ scope: 'c2c:other', admin: false, private: true }, { scope: groupScope, admin: true, private: false }]) {
    for (const command of ['/settings', '/settings toolMonitor on', `/group tool-monitor-on ${id}`, '/debug', '/groups', `/group view ${id}`]) {
      assert.equal(await render(command, who), undefined);
    }
  }
  for (const command of ['/debug details', `/debug group ${id}`, `/group platform ${id}`, '/settings more', '/settings details on', '/settings progress on']) {
    const removed = await render(command); assert(!removed.file); validateControls(removed.buttons);
  }

  // The report uses cached metadata only, merges bounded scope-tagged events,
  // and never exports another private conversation or arbitrary event fields.
  for (let index = 0; index < 220; index++) controller.debug.record(scope, 'task_failed', {
    requestId: `fixture-${index}`, reason: 'FIXTURE_FAILURE', httpStatus: 503, rpcCode: -32000, agentCode: 'httpConnectionFailed',
  });
  const data = controller.debug.read(scope);
  data.events.push({ at: new Date().toISOString(), stage: 'private_metadata', count: 1, body: 'CHAT_BODY_SENTINEL', persona: 'PERSONA_SENTINEL' });
  controller.debug.record('c2c:other', 'task_failed', { reason: 'OTHER_PRIVATE_SENTINEL' });
  controller.debug.record(groupScope, 'qq_failed', { reason: 'QQ_REPLY_FAILED', traceId: 'fixture-trace' });
  controller.store.memories = async () => { throw new Error('VIDEO_BODY_READ_NOT_ALLOWED'); };
  const report = await diagnosticReport(controller, scope);
  assert(!report.file.text.includes('PLATFORM_ERROR_SENTINEL'));
  assert(report.file.text.includes('fixture-trace')); assert(report.file.text.includes('rpcCode'));
  assert(!/CHAT_BODY_SENTINEL|PERSONA_SENTINEL|OTHER_PRIVATE_SENTINEL|retained-thread|old-message/.test(report.file.text));
  const timeline = report.file.text.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
  assert(timeline.length <= 160); assert(timeline.every(event => /^[a-f0-9]{32}$/.test(event.scope)));
  assert.equal(report.buttons.rows.flat().length, 1);
  assert.equal(report.buttons.rows[0][0].command, '/settings display');

  // Tool and progress hints share the administrator notifier, independent of
  // the normal reply target.
  const hints = []; const publications = [];
  const hintDelivery = new ChatDelivery({ transport: async (_target, { text }, { beforeCommit }) => {
    await beforeCommit(); publications.push(text); return {};
  }, diagnostics: new DeliveryDiagnostics(),
  onState() {}, assertCanContinue: async () => {}, notifyAdmins: async report => hints.push(report) });
  const hintResponse = new ChatResponse({ message: { kind: 'c2c', senderId: 'operator', requestId: 'monitor',
    replyTarget: { scope: 'c2c', targetId: 'operator', msgId: 'monitor-message' } },
    delivery: hintDelivery, debug: { record() {} }, onState() {} });
  const hintUpdates = new RequestUpdates({ toolMonitor: true }, value => hintDelivery.notifyAdmins({
    scope, requestId: 'monitor', reason: 'TASK_FEEDBACK', text: value.text, feedback: true, isActive: value.isActive }));
  hintUpdates.update({ kind: 'tool', name: 'get_webpage_subtitles' });
  hintUpdates.update({ kind: 'tool-result', name: 'get_webpage_subtitles', status: 'completed', elapsedMs: 200 });
  await hintUpdates.finish(); await hintResponse.send({ text: '任务完成' });
  assert.equal(hints.length, 3); assert(hints.every(report => report.reason === 'TASK_FEEDBACK'));
  assert.deepEqual(publications, ['任务完成']);

  // Settings keep their text and command rows at the common delivery boundary.
  const sends = []; const deliveryFailures = [];
  const delivery = new ChatDelivery({ transport: async (_target, content, { beforeCommit }) => {
    await beforeCommit(); sends.push(content); return {};
  }, diagnostics: new DeliveryDiagnostics(), onState() {}, assertCanContinue: async () => {},
  notifyAdmins: async report => deliveryFailures.push(report) });
  const response = new ChatResponse({ message: { kind: 'c2c', senderId: 'operator', requestId: 'menu' },
    delivery, debug: { record() {} }, onState() {} });
  await response.send(menus.get('/settings'));
  assert.equal(sends.length, 2); assert.equal(sends[0].text, menus.get('/settings').text);
  assert(!sends[0].buttons); assert.deepEqual(sends[1].buttons, menus.get('/settings').buttons);

  // Conflicting operator content must fail at the common delivery boundary,
  // rather than silently choosing a file and dropping the media.
  const invalidResponse = new ChatResponse({ message: { kind: 'c2c', senderId: 'operator', requestId: 'mixed-content' },
    delivery, debug: { record() {} }, onState() {} });
  assert.deepEqual(await invalidResponse.send({ text: 'ambiguous export',
    media: { type: 'image', bytes: Buffer.from('GIF89a') },
    file: { name: 'report.txt', text: 'synthetic export' } }), { deliveryFailed: true });
  assert.equal(sends.length, 2); assert.equal(deliveryFailures.length, 1);
  assert.equal(deliveryFailures[0].scope, 'c2c:operator');

  const notices = [];
  const notifier = new AdminNotifications(controller, { send: async (_scope, text, options) => { await options.beforeSend(); await options.beforeCommit(); notices.push(text); } });
  await notifier.send({ scope, requestId: 'failure', reason: 'CODEX_TURN_FAILED' });
  assert.equal(notices.length, 1); assert(!/CODEX|HTTP|Trace|任务编号/.test(notices[0]));
  assert(notices[0].includes('诊断报告'));
  assert.equal(inference, 0);
  console.log('Offline admin UI checks passed: navigation, scopes/permissions, unchanged settings, model pagination, confirmation, report privacy, text and abstract command rows.');
} finally {
  await controller?.close(); await rm(root, { recursive: true, force: true });
}
