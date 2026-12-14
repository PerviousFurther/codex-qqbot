import { snowMessage } from '../lib/snowluma-messages.mjs';
// Offline only: isolated temporary records, fake model RPC and fake QQ replies.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Socket } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ConversationEvents } from '../lib/conversation-events.mjs';
import { ReplyBridge, callReplyBridge } from '../lib/reply-bridge.mjs';
import { CodexAdapter } from '../lib/codex-adapter.mjs';
import { Store } from '../lib/store.mjs';
import { VideoController } from '../lib/controller.mjs';
import { scopeId } from '../lib/policy.mjs';
import { registerEventTools } from '../lib/tools/events.mjs';
import '../lib/mcp-codecs.mjs';
import { toolPolicy, toolApprovals } from '../lib/tool-policy.mjs';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) {
  const deadline = Date.now() + 1500;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('FIXTURE_TIMEOUT'); await delay(5); }
}
const root = await mkdtemp(join(tmpdir(), 'watch-event-check-'));
let bridge; let controller;
const inboxes = [];
try {
  let wakes = 0, commits = 0;
  const inbox = new ConversationEvents(); inboxes.push(inbox);
  const options = { wake: () => wakes++, canReadMessages: true };
  let turn = inbox.begin(options);
  // Pending messages notify without scheduling any unread-message timer.
  const originalTimeout = globalThis.setTimeout;
  let scheduled = 0;
  globalThis.setTimeout = (...args) => { scheduled++; return originalTimeout(...args); };
  let entry;
  try {
    entry = inbox.add('one', 'message', async () => ({ text: 'fixture' }), async () => { commits++; });
    await Promise.resolve(); inbox.arm();
    inbox.add('two', 'message', async () => ({ text: 'second' }));
    await Promise.resolve();
    assert.equal(scheduled, 0); assert.equal(wakes, 2);
  } finally { globalThis.setTimeout = originalTimeout; }
  const read = await inbox.read(turn);
  assert.equal(read.events[0].data.text, 'fixture'); assert.equal(commits, 1);
  await inbox.finish(turn); assert.equal(entry.supplied, true);
  turn = inbox.begin(options);
  assert.equal((await inbox.read(turn)).events[0].data.text, 'second');
  assert.equal(commits, 1);
  await inbox.notify(turn, { kind: 'media_ready', media_id: 'a'.repeat(32), request_id: 'b'.repeat(32), frameCount: 4 });
  assert((await inbox.read(turn)).notices.some(notice => notice.kind === 'media_ready'));
  await inbox.finish(turn);
  assert.throws(() => inbox.assert(turn), /EVENT_TURN_EXPIRED/);
  inbox.close();

  // Failed loads retain unsupplied messages; concurrent reads serialize.
  turn = inbox.begin(options); const loading = deferred();
  inbox.add('loading', 'message', () => loading.promise);
  const firstRead = inbox.read(turn); const secondRead = inbox.read(turn);
  loading.resolve({}); assert.equal((await firstRead).events.length, 1); assert.equal((await secondRead).events.length, 0);
  inbox.close();
  turn = inbox.begin(options);
  inbox.add('failure', 'message', async () => { throw new Error('FIXTURE_LOAD_FAILED'); });
  await assert.rejects(inbox.read(turn), /FIXTURE_LOAD_FAILED/); assert.equal(inbox.status().pendingCount, 1);
  inbox.close();

  // Initial input stays in the inbox while claimed, and a failed turn releases it unread.
  turn = inbox.begin(options);
  const claimed = inbox.add('claimed', 'message', async () => ({text:'synthetic'}));
  inbox.claim(claimed); assert.equal(inbox.status().pendingCount, 0); assert(inbox.pending.has('claimed'));
  await inbox.finish(turn); inbox.release(claimed);
  turn = inbox.begin(options); assert.equal(inbox.status().pendingCount, 1);
  await inbox.read(turn); await inbox.finish(turn);
  assert(claimed.supplied); assert(!inbox.pending.size);

  // Waiting is event-driven, does not consume bodies, and ignores media notices.
  turn = inbox.begin(options);
  const waiting = inbox.wait(turn, 1000);
  assert.throws(() => inbox.wait(turn, 1000), /EVENT_WAIT_ALREADY_PENDING/);
  await inbox.notify(turn, { kind: 'media_ready' });
  assert(turn.waiter);
  inbox.add('wait-message', 'message', async () => ({ text: 'arrived' }));
  assert.equal(await waiting, true);
  assert.equal(inbox.status().pendingCount, 1);
  assert.equal(await inbox.wait(turn, 1000), true);
  assert.equal((await inbox.read(turn)).events[0].data.text, 'arrived');
  assert.equal(await inbox.wait(turn, 5), false); assert.equal(turn.waiter, null);
  const waitAbort = new AbortController();
  const cancelledWait = inbox.wait(turn, 1000, waitAbort.signal);
  const cancelledCheck = assert.rejects(cancelledWait, /EVENT_TURN_EXPIRED/);
  waitAbort.abort(); await cancelledCheck; assert.equal(turn.waiter, null);
  const closingWait = inbox.wait(turn, 1000);
  const closingCheck = assert.rejects(closingWait, /EVENT_TURN_EXPIRED/);
  await inbox.finish(turn); await closingCheck;
  turn = inbox.begin({ ...options, canReadMessages: false });
  assert.throws(() => inbox.wait(turn, 1000), /EVENT_MESSAGES_NOT_ALLOWED/);
  inbox.close();

  // Token-bound event IPC shares the existing bridge; it never grants send access.
  bridge = await ReplyBridge.open(); turn = inbox.begin(options);
  const binding = bridge.bind({ id: '11111111-1111-4111-8111-111111111111',
    events: async (seconds = 0, signal) => {
      const ready = seconds ? await inbox.wait(turn, seconds * 1000, signal) : true;
      return { ...await inbox.read(turn), timedOut: !ready };
    } });
  const registered = new Map(), eventSchemas = new Map();
  registerEventTools((name, description, schema, action) => { registered.set(name, action); eventSchemas.set(name, schema); }, bridge.path);
  assert.equal(eventSchemas.get('wait_reply').timeout_seconds.parse(undefined), 30);
  assert.equal(eventSchemas.get('wait_reply').timeout_seconds.parse(300), 300);
  assert.equal(eventSchemas.get('wait_reply').timeout_seconds.safeParse(301).success, false);
  for (const name of registered.keys()) {
    assert(Object.hasOwn(toolPolicy(), name)); assert(toolApprovals().enabled_tools.includes(name));
  }
  const token = binding.turn.id;
  assert.equal((await callReplyBridge(bridge.path, { turn_id: token, kind: 'message', text: 'blocked' })).code, 'TURN_ACTION_NOT_ALLOWED');
  inbox.add('large', 'message', async () => ({ text: 'x'.repeat(24000) }));
  const blocks = await registered.get('check_pending_events')({ turn_id: token });
  assert.equal(blocks[0].single().events[0].data.text.length, 24000);
  // Initial and mid-turn messages share one readable representation; receipts
  // and metadata remain in the event owner, without a second JSON body copy.
  const messageContent = { type: 'record', messageId: 'readable-event', components: [
    { type: 'text', text: '  event body\nsecond line  ' },
    { type: 'image', id: 'attachment-event', imageId: 'image-event' },
    { type: 'record_ref', messageId: 'quoted-event', relation: 'quote' },
  ] };
  for (const kind of ['message', 'group_batch']) {
    inbox.add(`readable-${kind}`, kind, async () => kind === 'message'
      ? { messageId: messageContent.messageId, messageContent }
      : { revision: 7, messages: [{ message: messageContent }] });
    const output = await registered.get(kind === 'message' ? 'check_pending_events' : 'wait_reply')({ turn_id: token });
    assert.equal(output.length, 2);
    assert(!JSON.stringify(output[0].single()).includes('event body'));
    const text = output[1].to('mcp.content').single()[0].text;
    assert(text.includes('  event body\nsecond line  '));
    assert(text.includes('attachment://attachment-event | image_id=image-event'));
    assert(text.includes('record_ref | quoted-event | quote'));
    assert(!text.includes('"components"'));
    assert(!inbox.pending.size);
  }
  assert.equal((await callReplyBridge(bridge.path, { action: 'wait_reply', turn_id: token, timeout_seconds: 301 })).code, 'EVENT_WAIT_TIMEOUT_INVALID');
  const socketTimeout = Socket.prototype.setTimeout; const socketBudgets = [];
  Socket.prototype.setTimeout = function(ms, ...args) { socketBudgets.push(ms); return socketTimeout.call(this, ms, ...args); };
  let ipcWait;
  try {
    ipcWait = registered.get('wait_reply')({ turn_id: token, timeout_seconds: 300 });
    await until(() => turn.waiter);
    assert(socketBudgets.includes(315000));
  } finally { Socket.prototype.setTimeout = socketTimeout; }
  inbox.add('ipc-wait', 'message', async () => ({ text: 'via IPC' }));
  const waitBlocks = await ipcWait;
  assert.equal(waitBlocks[0].single().events[0].data.text, 'via IPC');
  assert.equal(waitBlocks[0].single().timedOut, false);
  const longAbort = new AbortController();
  const longWait = registered.get('wait_reply')({ turn_id: token, timeout_seconds: 300 }, { signal: longAbort.signal });
  const longRejected = assert.rejects(longWait, /REPLY_TURN_EXPIRED/);
  await until(() => turn.waiter); longAbort.abort(); await longRejected;
  await until(() => !turn.waiter);
  const timedOut = await registered.get('wait_reply')({ turn_id: token, timeout_seconds: 1 });
  assert.equal(timedOut[0].single().timedOut, true);
  assert.deepEqual(timedOut[0].single().events, []);
  await until(() => !turn.waiter);
  await assert.rejects(callReplyBridge(bridge.path, { action: 'wait_reply', turn_id: token, timeout_seconds: 1 }, { timeoutMs: 15 }), /REPLY_DELIVERY_UNKNOWN/);
  await until(() => !turn.waiter);
  inbox.add('after-disconnect', 'message', async () => ({ text: 'retained' }));
  assert.equal((await inbox.read(turn)).events[0].data.text, 'retained');
  binding.close();
  assert.equal((await callReplyBridge(bridge.path, { action: 'check_pending_events', turn_id: token })).code, 'REPLY_TURN_EXPIRED');
  inbox.close();

  // Native steering is bound to the captured active turn, never its successor.
  const rpc = new EventEmitter(); const calls = [];
  rpc.request = async (method, params) => { calls.push({ method, params }); return {}; };
  const adapter = new CodexAdapter();
  const nativeTurn = { id: 'native-turn', ready: Promise.resolve(), settled: false };
  adapter.sessions.set('c2c:fixture', { rpc, threadId: 'thread', turn: nativeTurn });
  assert.equal(await adapter.steer('c2c:fixture', { pendingCount: 1 }), true);
  assert.equal(calls[0].method, 'turn/steer'); assert.equal(calls[0].params.expectedTurnId, 'native-turn');
  nativeTurn.settled = true; assert.equal(await adapter.steer('c2c:fixture', {}), false);

  // Startup and resumed threads must both allow a five-minute wait plus IPC overhead.
  for (const checkpoint of [{}, { threadId: 'saved-thread' }]) {
    const preparedCalls = [], prepared = { bridge, cwd: root, rpc: {
      request: async (method, params) => { preparedCalls.push({ method, params });
        return { thread: { id: 'prepared' }, sandbox: { type: 'readOnly' }, approvalPolicy: 'never' }; },
    } };
    const preparing = new CodexAdapter({ dataDir: root }); preparing.session = async () => prepared;
    await preparing.prepare({ scope: 'c2c:fixture', checkpoint });
    assert.equal(preparedCalls[0].method, checkpoint.threadId ? 'thread/resume' : 'thread/start');
    assert.equal(preparedCalls[0].params.config.mcp_servers.video.tool_timeout_sec, 330);
  }

  // Exercise the real adapter turn lifecycle with an in-memory RPC transport.
  const turnRpc = new EventEmitter(); const turnCalls = [];
  turnRpc.request = async (method, params) => {
    turnCalls.push({ method, params }); return method === 'turn/start' ? { turn: { id: 'rpc-turn' } } : {};
  };
  turnRpc.close = () => { turnRpc.emit('closed'); };
  const session = { rpc: turnRpc, bridge, threadId: 'rpc-thread', model: 'fixture', turns: 0 };
  adapter.prepare = async () => session; adapter.modelsFor = async () => [{ id: 'fixture', defaultEffort: 'low' }];
  adapter.sessions.set('c2c:rpc', session);
  const abort = new AbortController(); const toolUpdates = []; const toolDiagnostics = [];
  let ended = false;
  const adapterTurn = adapter.runTurn({ scope: 'c2c:rpc', text: 'unused raw fallback', messageContent, signal: abort.signal,
    onUpdate: event => toolUpdates.push(event), onDiagnostic: (stage, details) => toolDiagnostics.push({ stage, ...details }),
    onTurnEnd: () => { ended = true; },
    onEvents: async () => ({ ok: true, events: [{ kind: 'fixture' }] }) });
  await until(() => session.turn?.id);
  assert.equal((await callReplyBridge(bridge.path, { action: 'check_pending_events', turn_id: bridge.active.id })).events[0].kind, 'fixture');
  assert(!turnCalls[0].params.input[0].text.includes(bridge.active.id)); // The turn token is not model input.
  assert(turnCalls[0].params.input[0].text.startsWith('[Message | readable-event]\n  event body\nsecond line  '));
  assert(!turnCalls[0].params.input[0].text.includes('unused raw fallback'));
  assert(!turnCalls[0].params.input[0].text.includes('"components"'));
  assert.deepEqual(turnCalls[0].params.outputSchema.required, ['sharedState']);
  assert.deepEqual(Object.keys(turnCalls[0].params.outputSchema.properties), ['sharedState']);
  const toolEvent = (method, item, threadId = 'rpc-thread') => {
    turnRpc.emit('notification', { method, params: { threadId, item } });
    return new Promise(resolve => setImmediate(resolve));
  };
  const firstTool = { type: 'mcpToolCall', server: 'video', tool: 'read_webpage_media', id: 'frame-one', arguments: { text: 'PARAMETER_SENTINEL' } };
  const secondTool = { ...firstTool, id: 'frame-two' };
  await toolEvent('item/started', firstTool, 'unrelated-thread'); assert.equal(toolUpdates.length, 0);
  await toolEvent('item/started', firstTool); await toolEvent('item/started', secondTool);
  await toolEvent('item/completed', { ...firstTool, result: { content: [{ type: 'text', text: 'BODY_SENTINEL' }] } });
  await toolEvent('item/completed', { ...secondTool, result: { isError: true, content: [{ type: 'text', text: '{"ok":false,"code":"FRAME_TIMEOUT"}' }] } });
  // Inline image-preview failures keep the tool successful but record fixed code and bounded status.
  const detailTool = { type: 'mcpToolCall', server: 'video', tool: 'get_message_detail', id: 'detail-one' };
  await toolEvent('item/started', detailTool);
  await toolEvent('item/completed', { ...detailTool, result: { content: [{ type: 'text', text: JSON.stringify({ imageId: 'a'.repeat(32), error: 'IMAGE_REDIRECT_REJECTED', http_status: 302 }) },
    { type: 'text', text: JSON.stringify({ imageId: 'b'.repeat(32), error: 'IMAGE_UNAVAILABLE_OR_EXPIRED', http_status: 9999 }) }] } });
  assert.deepEqual(toolDiagnostics.filter(event => event.stage === 'mcp_image_failed').map(event => [event.tool, event.reason, event.httpStatus]),
    [['get_message_detail', 'IMAGE_REDIRECT_REJECTED', 302], ['get_message_detail', 'IMAGE_UNAVAILABLE_OR_EXPIRED', undefined]]);
  assert(toolDiagnostics.some(event => event.stage === 'mcp_completed' && event.tool === 'get_message_detail'));
  const searchTool = { type: 'webSearch', id: 'search-one', action: { type: 'search', query: 'QUERY_SENTINEL' } };
  await toolEvent('item/started', searchTool); await toolEvent('item/completed', { ...searchTool, status: 'completed' });
  await toolEvent('item/started', { ...firstTool, id: 'pending-frame' });
  assert.deepEqual(toolUpdates.filter(event => event.kind === 'tool-result').map(event => event.status), ['completed', 'failed', 'completed', 'completed']);
  assert(toolUpdates.filter(event => event.kind === 'tool-result').every(event => event.elapsedMs >= 0));
  assert(toolDiagnostics.some(event => event.stage === 'mcp_failed' && event.reason === 'FRAME_TIMEOUT' && event.elapsedMs >= 0));
  toolEvent('item/completed', { type: 'agentMessage', phase: 'commentary', text: 'COMMENTARY_SENTINEL' });
  assert(!toolUpdates.some(event => event.kind === 'explanation'));
  assert(!JSON.stringify(toolUpdates).includes('SENTINEL'));
  abort.abort(); await assert.rejects(adapterTurn, /TURN_CANCELLED/);
  assert.equal(toolUpdates.at(-1).status, 'interrupted');
  assert.equal(bridge.active, null); assert.equal(session.turn, null); assert.equal(ended, true);
  assert(turnCalls.some(call => call.method === 'turn/interrupt'));

  // A fast model completion cannot race ahead of persisting its input receipt;
  // a rejected submission must never create such a receipt.
  const receiptGate = deferred(); let receiptCommitted = false; let settled = false;
  const completedEarly = adapter.runTurn({ scope: 'c2c:rpc', text: 'new body',
    onInputAccepted: async () => { await receiptGate.promise; receiptCommitted = true; } });
  completedEarly.finally(() => { settled = true; });
  await until(() => session.turn?.id);
  turnRpc.emit('notification', { method: 'item/completed', params: { threadId: 'rpc-thread',
    item: { type: 'agentMessage', text: JSON.stringify({ sharedState: null }) } } });
  turnRpc.emit('notification', { method: 'turn/completed', params: { threadId: 'rpc-thread', turn: { status: 'completed' } } });
  await delay(5); assert.equal(settled, false); receiptGate.resolve(); await completedEarly;
  assert.equal(receiptCommitted, true);
  turnRpc.request = async () => { throw new Error('FIXTURE_SUBMISSION_REJECTED'); };
  let rejectedReceipt = false;
  await assert.rejects(adapter.runTurn({ scope: 'c2c:rpc', text: 'rejected body',
    onInputAccepted: async () => { rejectedReceipt = true; } }), /FIXTURE_SUBMISSION_REJECTED/);
  assert.equal(rejectedReceipt, false);

  const store = new Store(root); const runs = []; const controls = [];
  const fake = {
    reset: async () => {}, compact: async () => false, close: async () => {}, steer: async () => true,
    run: async options => {
      runs.push(options); await options.onInputAccepted(); const done = deferred(); controls.push(done);
      const abort = () => done.resolve('aborted'); options.signal.addEventListener('abort', abort, { once: true });
      if (options.signal.aborted) abort();
      const state = await done.promise; options.signal.removeEventListener('abort', abort);
      if (state === 'aborted') throw new Error('TURN_CANCELLED');
      return { sharedState: null, replyAnswerSent: 0, replyDeliveryFailed: false };
    },
  };
  controller = new VideoController({ adapter: fake, store, admins: ['fixture'], compactEvery: 100 });
  // All entry policies share one queue: equal IDs in different scope types
  // remain independent, and task/cleanup failures cannot poison later work.
  const queueEvents = []; const queueGate = deferred();
  const failedRequest = controller.requests.queue('c2c:queue-fixture', async () => {
    queueEvents.push('private-start'); await queueGate.promise; throw new Error('FIXTURE_TASK_FAILED');
  }, async () => { queueEvents.push('private-failed'); }, async () => {
    queueEvents.push('private-closed'); throw new Error('FIXTURE_CLEANUP_FAILED');
  });
  const failedCheck = assert.rejects(failedRequest, /FIXTURE_CLEANUP_FAILED/);
  const nextRequest = controller.requests.queue('c2c:queue-fixture', async () => queueEvents.push('private-next'));
  await controller.requests.queue('group:queue-fixture', async () => queueEvents.push('group-independent'));
  assert(!queueEvents.includes('private-next'));
  queueGate.resolve(); await failedCheck; await nextRequest;
  assert.deepEqual(queueEvents, ['private-start', 'group-independent', 'private-failed', 'private-closed', 'private-next']);

  const scope = 'c2c:fixture'; const lane = controller.lane(scope);
  const replies = [];
  const enqueue = id => controller.requests.enqueue({ who: { scope, admin: true, private: true },
    message: { messageId: id, senderId: 'fixture', senderName: 'fixture', kind: 'c2c', content: id, requestId: id, images: [] },
    text: id, reply: async value => { if (!value.isActive || value.isActive()) replies.push(value); }, ignored: () => {} });
  const first = enqueue('first'); await until(() => controls.length === 1);
  const privateWait = runs[0].onEvents(1);
  await until(() => lane.events.active.waiter);
  const second = enqueue('second');
  const events = await privateWait; assert.equal(events.events[0].data.text, undefined);
  assert.equal(events.events[0].data.messageContent.components.find(item => item.type === 'text').text, 'second');
  assert.equal(events.timedOut, false);
  await delay(50); assert.equal(runs[0].signal.aborted, false);
  assert((await store.conversation(scope)).seen.includes('second'));
  await runs[0].onReply('answered both', 'current');
  controls[0].resolve(); await Promise.all([first, second]);
  assert.equal(runs.length, 1); assert((await store.conversation(scope)).seen.includes('second'));

  // Unread input stays queued without cancelling the active turn; an explicit
  // read can still consume it, while unread requests run after completion.
  const third = enqueue('third'); await until(() => controls.length === 2);
  await runs[1].onReply('accepted while active', 'current');
  const fourth = enqueue('fourth');
  await delay(60);
  assert.equal(runs[1].signal.aborted, false); assert.equal(controls.length, 2);
  assert.equal(lane.events.status().pendingCount, 1);
  controls[1].resolve();
  await until(() => controls.length === 3);
  await assert.rejects(runs[1].onReply('stale', 'current', undefined, () => false), /REPLY_TURN_EXPIRED/);
  controls[2].resolve(); await Promise.all([third, fourth]);

  // Unrelated chats do not cancel each other; administrator stop still cancels.
  const fifth = enqueue('fifth'); await until(() => controls.length === 4);
  const stopWait = runs[3].onEvents(1);
  const stopCheck = assert.rejects(stopWait, /EVENT_TURN_EXPIRED/);
  await until(() => lane.events.active.waiter);
  const other = 'c2c:other';
  const otherRun = controller.run(other, 'other', await store.conversation(other));
  await until(() => controls.length === 5); assert.equal(runs[3].signal.aborted, false);
  await controller.stopConversation(scope); await fifth;
  await stopCheck;
  assert.equal(runs[3].signal.aborted, true); assert.equal(runs[4].signal.aborted, false);
  controls[4].resolve(); await otherRun;

  // Failure before initial input acceptance retains the request. A later model read
  // removes it permanently, even if that later turn subsequently fails.
  {
    const c = new VideoController({store:new Store(join(root,'unread-private')),admins:['reader'],
      adapter:{reset:async()=>{},close:async()=>{},run:async()=>{throw new Error('FIXTURE_BEFORE_ACCEPTANCE');}}});
    c.reportTaskFailure = async () => {};
    const scope = 'c2c:reader'; const inbox = c.lane(scope).events;
    const enqueue = id => c.requests.enqueue({who:{scope,private:true,admin:true},
      message:{kind:'c2c',senderId:'reader',messageId:id,content:id,images:[],requestId:id},
      text:id,reply:async()=>{},ignored:()=>{}});
    try {
      await enqueue('unread'); assert.equal(inbox.status().pendingCount,1);
      assert(!(await c.store.conversation(scope)).seen.includes('unread'));
      c.adapter.run = async options => {
        await options.onInputAccepted();
        const result = await options.onEvents();
        assert.equal(result.events[0].data.messageId,'unread');
        throw new Error('FIXTURE_AFTER_READ');
      };
      await enqueue('next'); assert.equal(inbox.status().pendingCount,0);
      assert((await c.store.conversation(scope)).seen.includes('unread'));
    } finally { await c.close(); }
  }

  // Group event readiness counts only new messages, with the configured OR
  // conditions and recent-context bounds. Receipt is independent of completion.
  const gs = 'group:fixture'; const gid = scopeId(gs); const gl = controller.lane(gs);
  const group = { id: gid, openid: 'fixture', allowed: true, listen: true, engage: true,
    schedule: { maxMessages: 5, maxChars: 200, maxWaitSeconds: 30 } };
  await store.write(controller.groupAccess.path(gid), group);
  const append = async (id, text = id, botMentioned = false) => {
    const message = { kind: 'group', groupOpenid: 'fixture', senderId: 'member',
      messageId: id, senderName: 'fixture', content: text, botMentioned, timestamp: new Date().toISOString() };
    message.structure = await controller.messageRecords.capture(gs, message, null, true);
    return controller.groupContext.append(message);
  };
  for (let i = 0; i < 5; i++) await append(`initial-${i}`);
  const initial = await controller.groupContext.snapshot(gs, { batch: true });
  await controller.recordModelInput(gs, initial.messages.map(row => row.messageId), initial.epoch);
  gl.active = { controller: new AbortController() };
  const gt = gl.events.begin(options); gt.inputAccepted = true;
  await controller.groupRuntime.notifyEvents(gs); assert.equal(gl.events.status().pendingCount, 0);
  await append('fresh-one'); await controller.groupRuntime.notifyEvents(gs);
  assert.equal(gl.events.status().pendingCount, 1); assert(!gl.messageTimer);
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 1); // Notification alone consumes nothing.
  await Promise.resolve(); const wakesBeforeMoreInput = wakes;
  for (let i = 2; i <= 5; i++) await append(`fresh-${i}`);
  await controller.groupRuntime.notifyEvents(gs); await Promise.resolve();
  assert(wakes > wakesBeforeMoreInput); // New input refreshes the notice even before the prior batch is read.
  assert.equal(gl.events.status().pendingCount, 1);
  const batch = await gl.events.read(gt);
  assert.equal(batch.events[0].data.messages.length, 5);
  assert(batch.events[0].data.messages.every(row => !('text' in row) && row.message.components.some(c => c.type === 'text' && c.text.startsWith('fresh'))));
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  await gl.events.finish(gt); assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  const gt2 = gl.events.begin(options); gt2.inputAccepted = true;
  await append('before-mention');
  await append('immediate-mention', 'question', true);
  await controller.groupRuntime.notifyEvents(gs);
  assert.equal(gl.events.status().pendingCount, 1);
  const mentionBatch = await gl.events.read(gt2);
  assert.deepEqual(mentionBatch.events[0].data.messages.map(row => row.messageId), ['before-mention', 'immediate-mention']);
  assert.equal(mentionBatch.events[0].data.messages[1].message.botMentioned, true);
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingMentions, 0);
  await controller.groupRuntime.notifyEvents(gs); assert.equal(gl.events.status().pendingCount, 0);
  await gl.events.finish(gt2);
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  gl.active = null;

  // Collection-only groups never feed ordinary messages into a reply-capable turn.
  await store.write(controller.groupAccess.path(gid), { ...group, engage: false });
  gl.active = { controller: new AbortController() };
  gl.events.begin(options); await append('chars', 'a'.repeat(210));
  await controller.groupRuntime.notifyEvents(gs); assert.equal(gl.events.status().pendingCount, 0);
  gl.events.close(); gl.active = null; clearTimeout(gl.messageTimer);

  // Input receipts are committed before explicit replies; completion adds no fallback.
  await store.write(controller.groupAccess.path(gid), group);
  let deliveredPhase = false;
  const groupSender = { sent: 0, close() {}, sendPart: async () => {
    deliveredPhase = true; groupSender.sent++;
    assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  } };
  controller.createGroupReplies = () => groupSender;
  const runIndex = runs.length;
  const groupTask = controller.requests.process(group, { kind: 'batch', reason: 'chars', status: await controller.groupContext.batchStatus(gs) });
  await until(() => controls.length > runIndex);
  const groupRun = runs[runIndex];
  for (let i = 0; i < 5; i++) await append(`inline-${i}`);
  await controller.groupRuntime.notifyEvents(gs);
  assert.equal((await groupRun.onEvents()).events[0].data.messages.length, 5);
  assert((await controller.groupContext.batchStatus(gs)).pendingCount === 0);
  // Explicit waiting accepts one ordinary message below all batch thresholds.
  const groupWait = groupRun.onEvents(1);
  await until(() => gl.events.active.waiter);
  await append('single-while-waiting'); await controller.groupRuntime.notifyEvents(gs);
  const single = await groupWait;
  assert.equal(single.timedOut, false);
  assert.deepEqual(single.events[0].data.messages.map(row => row.messageId), ['single-while-waiting']);
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  const reactionWait = groupRun.onEvents(1);
  await until(() => gl.events.active.waiter);
  const reactionNotice = await snowMessage({ post_type: 'notice', notice_type: 'group_msg_emoji_like', sub_type: 'remove',
    self_id: 123456, user_id: 654321, group_id: 777777, message_id: -42,
    likes: [{ emoji_id: '76', count: 0 }], time: Date.now()/1000 }, '123456');
  // This fixture's group owner uses a local synthetic scope.
  reactionNotice.groupOpenid = 'fixture';
  await controller.groupRuntime.observe(reactionNotice);
  const reactionInput = await reactionWait;
  assert.equal(reactionInput.events[0].data.messages[0].message.source, 'qq_interaction_notice');
  assert(JSON.stringify(reactionInput).includes('removed'));
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  // Already collected input is also immediately available when waiting begins.
  await append('already-pending'); await controller.groupRuntime.notifyEvents(gs);
  assert.equal(gl.events.status().pendingCount, 1);
  assert.equal((await groupRun.onEvents(1)).events[0].data.messages[0].messageId, 'already-pending');
  await groupRun.onReply('explicit group answer', 'current');
  // Collection-only settings revoke waiting even for a turn admitted earlier.
  const revokedWait = groupRun.onEvents(1);
  const revokedCheck = assert.rejects(revokedWait, /EVENT_TURN_EXPIRED/);
  await until(() => gl.events.active.waiter);
  await store.write(controller.groupAccess.path(gid), { ...group, engage: false });
  controller.groupRuntime.bind({ ...group, engage: false });
  await revokedCheck;
  await assert.rejects(groupRun.onEvents(1), /EVENT_MESSAGES_NOT_ALLOWED/);
  await store.write(controller.groupAccess.path(gid), group);
  controller.groupRuntime.bind(group);
  controls[runIndex].resolve(); await groupTask;
  assert.equal(deliveredPhase, true); assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);

  // Out-of-order mentions cannot consume earlier ordinary input. Once supplied,
  // neither a fresh snapshot, cancellation nor opening a new DB handle replays it.
  for (let i = 0; i < 45; i++) await append(`unseen-${i}`);
  await append('mentioned-last');
  await controller.recordModelInput(gs, ['mentioned-last']);
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 45);
  const firstNew = await controller.groupContext.snapshot(gs, { batch: true });
  assert(firstNew.messages.length > 0 && firstNew.messages.length <= 40);
  assert(!firstNew.messages.some(row => row.messageId === 'mentioned-last'));
  await controller.recordModelInput(gs, firstNew.messages.map(row => row.messageId), firstNew.epoch);
  const remainingIds = [];
  while ((await controller.groupContext.batchStatus(gs)).pendingCount) {
    const nextNew = await controller.groupContext.snapshot(gs, { batch: true });
    assert(nextNew.messages.length > 0);
    remainingIds.push(...nextNew.messages.map(row => row.messageId));
    await controller.recordModelInput(gs, nextNew.messages.map(row => row.messageId), nextNew.epoch);
  }
  assert.deepEqual(remainingIds, Array.from({ length: 45 - firstNew.messages.length }, (_, index) => `unseen-${firstNew.messages.length + index}`));
  assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  assert.deepEqual((await controller.groupContext.snapshot(gs)).messages, []);
  await controller.groupContext.close();
  assert.deepEqual((await controller.groupContext.snapshot(gs, { batch: true })).messages, []);
  const recalled = await controller.groupContext.recall(gs, { limit: 40 });
  assert(recalled.messages.length > 0); assert.equal((await controller.groupContext.batchStatus(gs)).pendingCount, 0);
  // A new model thread receives no historical group snapshot.
  const freshIndex = controls.length;
  const freshThread = controller.run(gs, 'fresh request', { seen: [], threadId: null }, { inputMessageIds: ['fresh-request'] });
  await until(() => controls.length > freshIndex);
  assert.equal(runs[freshIndex].groupContext, null); controls[freshIndex].resolve(); await freshThread;

  for (let i = 0; i < 45; i++) await append(`event-new-${i}`);
  gl.active = { controller: new AbortController() };
  const chunksTurn = gl.events.begin(options); chunksTurn.inputAccepted = true;
  const chunkIds = []; const chunkEvents = [];
  while ((await controller.groupContext.batchStatus(gs)).pendingCount) {
    await controller.groupRuntime.notifyEvents(gs);
    const chunk = (await gl.events.read(chunksTurn)).events[0];
    assert(chunk.data.messages.length > 0);
    chunkEvents.push(chunk.id); chunkIds.push(...chunk.data.messages.map(row => row.messageId));
  }
  assert.equal(new Set(chunkEvents).size, chunkEvents.length);
  assert.equal(chunkIds.length, 45); assert.equal(new Set(chunkIds).size, 45);
  await gl.events.finish(chunksTurn); gl.active = null; clearTimeout(gl.messageTimer);

  assert(!replies.some(value => value.text === 'stale'));
  console.log('Offline conversation-event checks passed: notification-only incremental intake, cancellable waits/timeouts, token IPC/disconnect, native steering, foreground queue/isolation, stop/revocation, group batching and cursors.');
} finally {
  for (const inbox of inboxes) inbox.close();
  await bridge?.close(); await controller?.close();
  await rm(root, { recursive: true, force: true });
}
