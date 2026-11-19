import { SnowLumaTimeoutError } from '@snowluma/sdk';
import { snowMessage } from '../lib/snowluma-messages.mjs';
import { SnowLumaTransport } from '../lib/snowluma-transport.mjs';
import { snowIdentity, snowRecipient } from '../lib/snowluma-identity.mjs';
import { z } from 'zod';
// Offline only: disposable state, real reply IPC and fake QQ responses; no network/model calls.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../lib/store.mjs';
import { scopeId } from '../lib/policy.mjs';
import { VideoController } from '../lib/controller.mjs';
import { ChatDelivery } from '../lib/chat-delivery.mjs';
import { DeliveryDiagnostics, deliveryFailure } from '../lib/delivery-errors.mjs';
import { ChatResponse } from '../lib/chat-response.mjs';
import { ConversationRequests } from '../lib/conversation-requests.mjs';
import { GroupReplies } from '../lib/group-replies.mjs';
import { AdminNotifications } from '../lib/admin-notifications.mjs';
import { ReplyBridge, callReplyBridge } from '../lib/reply-bridge.mjs';
import { SerialQueue } from '../lib/serial-queue.mjs';
import { registerReplyTools } from '../lib/tools/replies.mjs';
import { resolveReplyInteraction } from '../lib/reply-interaction.mjs';
import { FileSends } from '../lib/file-sends.mjs';

// Conversation-owned file jobs exposed to one bound turn, as the controller does.
const fileTasks = (jobs, send) => ({ list: () => jobs.list(), request: (args, hooks) => jobs.request(args, { ...hooks, send }) });

// Boundary decisions must agree across waiting replies and background file jobs.
// Lifecycle-specific cancellation/stop differences are intentional and explicit.
for (const path of ['reply', 'file', 'foreground', 'group_reply', 'routed_reply', 'routed_file']) {
  for (const [error, kind, endTurn] of [
    [new Error('QQ_RATE_LIMITED'), 'rate_limited', false],
    [Object.assign(new Error('SDK_REJECTED'), { httpStatus: 429 }), 'rate_limited', false],
    [Object.assign(new Error('SDK_TIMEOUT'), { delivery: 'uncertain', transportStage: 'submit' }), 'unconfirmed', true],
  ]) {
    const decision = deliveryFailure(error, { path, reserved: true });
    assert.equal(decision.kind, kind); assert.equal(decision.endTurn, endTurn); assert.equal(decision.stopTasks, false);
  }
}
for (const path of ['group_reply', 'routed_file']) {
  assert.equal(deliveryFailure(new Error('REPLY_TURN_EXPIRED'), { path, reserved: true }).stopTasks, false);
  assert.equal(deliveryFailure(new Error('SDK_FAILED'), { path, reserved: true }).stopTasks, true);
}
assert.equal(deliveryFailure(new Error('SDK_FAILED'), { path: 'routed_reply' }).stopTasks, false);
assert.equal(deliveryFailure(new Error('SDK_FAILED'), { path: 'routed_reply', reserved: true }).stopTasks, true);
assert.equal(deliveryFailure(new Error('STATE_FAILED'), { path: 'group_reply', phase: 'state' }).reason, 'GROUP_REPLY_STATE_WRITE_FAILED');
assert.equal(deliveryFailure(new Error('PRIVATE body https://example.invalid/token')).reason, 'QQ_REPLY_FAILED');
assert.throws(() => deliveryFailure(new Error('FAILED'), { path: 'unknown' }), /DELIVERY_PATH_INVALID/);

// A slow media ACK has no local deadline, but live access loss aborts it.
for (const cancel of [false, true]) {
  const originalInterval = globalThis.setInterval;
  const originalClear = globalThis.clearInterval;
  let poll, cleared = false, admitted, release, active = true, submissions = 0;
  const ready = new Promise(resolve => { admitted = resolve; });
  const response = new Promise(resolve => { release = resolve; });
  globalThis.setInterval = callback => { poll = callback; return { unref() {} }; };
  globalThis.clearInterval = () => { cleared = true; };
  try {
    const transport = new SnowLumaTransport({account:'123456',url:'http://snowluma:3000/',token:'fixture',
      fetch: async (_url, init) => {
        const {action} = JSON.parse(init.body);
        assert.equal(action, 'send_group_msg'); submissions++;
        const cancelled = new Promise((_, reject) => init.signal.addEventListener('abort',
          () => reject(new DOMException('Aborted', 'AbortError')), {once:true}));
        admitted();
        return Promise.race([response, cancelled]);
      }});
    // Keep the real SDK send/HTTP path; the upload is already acknowledged.
    transport.client.uploadFileStream = async () => ({file_path:'/synthetic/image'});
    const sending = transport.send({scope:'group',targetId:'sl~123456~654321'},
      {media:{type:'image',bytes:Buffer.from('GIF89a')}}, {
        beforeCommit:async()=>{ if (!active) throw new Error('REPLY_TURN_EXPIRED'); },
        onDispatch:()=>{},onStage:()=>{},
      });
    const outcome = sending.then(value => ({value}), error => ({error}));
    await ready;
    if (cancel) active = false;
    poll(); await new Promise(resolve => setImmediate(resolve));
    if (!cancel) release(new Response(JSON.stringify({status:'ok',retcode:0,data:{message_id:42}})));
    const result = await outcome;
    if (cancel) assert.equal(result.error.message, 'REPLY_TURN_EXPIRED');
    else assert.equal(result.value.id, '42');
    assert.equal(submissions, 1); assert(cleared);
  } finally { globalThis.setInterval = originalInterval; globalThis.clearInterval = originalClear; }
}

{
  // File publication uses the stream-upload ACK path and publishes it as a chat
  // file (upload_file=true), like the pinned SDK sendGroupFile/sendPrivateFile.
  const calls = [];
  const transport = new SnowLumaTransport({account:'123456',url:'http://snowluma:3000/',token:'fixture',
    fetch: async (_url, init) => {
      const {action, params} = JSON.parse(init.body); calls.push({action, params});
      return new Response(JSON.stringify({status:'ok',retcode:0,data:{file_id:'synthetic-file'}}));
    }});
  transport.client.uploadFileStream = async (_bytes, {filename}) => ({file_path:`/synthetic/${filename}`});
  const guards = {beforeCommit:async()=>{},onDispatch:()=>{},onStage:()=>{}};
  await transport.send({scope:'group',targetId:'sl~123456~654321'}, {file:{name:'notes.md',bytes:Buffer.from('# notes')}}, guards);
  await transport.send({scope:'c2c',targetId:'sl~123456~777777'}, {file:{name:'report.txt',text:'diagnostic'}}, {...guards});
  assert.deepEqual(calls.map(({action}) => action), ['upload_group_file', 'upload_private_file']);
  assert.deepEqual(calls.map(({params}) => [params.file, params.name, params.upload_file]),
    [['/synthetic/notes.md', 'notes.md', true], ['/synthetic/report.txt', 'report.txt', true]]);
}

const root = await mkdtemp(join(tmpdir(), 'watch-send-limits-'));
const store = new Store(root);
let controller; let bridge;
try {
  // Actual IPC and multipart sends survive the old reply deadline, including inline assets.
  {
    const sendingBridge = await ReplyBridge.open(); const originalNow = Date.now;
    try {
      for (const inline of [false, true]) {
        const id = randomUUID(); let admit, release;
        const ready = new Promise(resolve => { admit = resolve; });
        const gate = new Promise(resolve => { release = resolve; });
        let delivered = 0;
        const binding = sendingBridge.bind({id,send:async (_text,_target,media,isActive)=>{
          if (media) { admit(); await gate; assert(isActive()); delivered++; }
        }});
        const args = {turn_id:id,part_id:1,...(inline
          ? {text:'![fixture](asset://'+'a'.repeat(32)+')'}
          : {media:{type:'image',asset_id:'a'.repeat(32)}})};
        const result = callReplyBridge(sendingBridge.path,args);
        await ready;
        for (const socket of sendingBridge.sockets) assert.equal(socket.timeout, 0);
        const now = originalNow(); Date.now = () => now + 600000;
        release(); assert.equal((await result).ok,true); assert.equal(delivered,1);
        await binding.close(); Date.now = originalNow;
      }
      const id = randomUUID(); let admit, release;
      const ready = new Promise(resolve => { admit = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      let delivered = 0; const jobs = new FileSends();
      const binding = sendingBridge.bind({id,files:fileTasks(jobs,async (_name,_target,isActive)=>{
        admit(); await gate; assert(isActive()); delivered++;
      })});
      const job = await callReplyBridge(sendingBridge.path,{action:'send_file',operation:'start',turn_id:id,
        request_id:randomUUID(),file_name:'fixture.png'});
      assert.equal(job.status,'pending'); await ready;
      const now = originalNow(); Date.now = () => now + 600000;
      release(); await binding.close({drain:true}); await jobs.queue.idle; assert.equal(delivered,1);
    } finally { Date.now = originalNow; await sendingBridge.close(); }
  }
  {
const calls = []; let chunk; let timeoutAction;
const transport = new SnowLumaTransport({ account: '123456', url: 'http://snowluma:3000/', token: 'fixture', fetch: async (url, init) => {
 const {action,params} = JSON.parse(init.body); calls.push({action,params});
 if(action===timeoutAction) throw new SnowLumaTimeoutError('PRIVATE_ENDPOINT_TOKEN',30000);
 let data = {message_id:42};
 if(action==='upload_file_stream') {
  if(!params.is_complete) chunk=params;
  data = params.is_complete ? {type:'response',status:'file_complete',stream_id:params.stream_id,received_chunks:1,total_chunks:1,file_size:chunk.file_size,file_path:'/fixture/upload',file_name:chunk.filename,sha256:'0'.repeat(64)}
   :{type:'stream',status:'chunk_received',stream_id:params.stream_id,total_chunks:1,received_chunks:1};
 }
 return new Response(JSON.stringify({status:'ok',retcode:0,data,...(action==='upload_file_stream'?{stream:'stream-action'}:{})})+'\n');
}});
// Exercise the real SDK request boundary with a stubbed HTTP transport.
const requests = [];
const originalRequest = transport.client.request.bind(transport.client);
transport.client.request = (action, params, options) => {
  requests.push({ action, timeoutMs: options?.timeoutMs ?? transport.client.requestTimeoutMs });
  return originalRequest(action, params, options);
};
const guards={beforeCommit:async()=>{},onDispatch:()=>{},onStage:()=>{}};
await transport.send({scope:'c2c',targetId:'sl~123456~654321'},{text:'literal [CQ:at,qq=all]'},guards);
assert.equal(calls[0].params.message[0].data.text,'literal [CQ:at,qq=all]');
await transport.send({scope:'group',targetId:'sl~123456~654321'},{media:{type:'image',bytes:Buffer.from('GIF89a')}},guards);
assert.deepEqual(calls.map(x=>x.action),['send_private_msg','upload_file_stream','upload_file_stream','send_group_msg']);
assert.equal(requests.find(x => x.action === 'send_private_msg').timeoutMs, 30000);
assert.equal(requests.find(x => x.action === 'send_group_msg').timeoutMs, 0);
for (const scope of ['group', 'c2c']) {
  await transport.send({scope,targetId:'sl~123456~654321'},
    {file:{name:'fixture.txt',bytes:Buffer.from('synthetic file')}},guards);
  assert.equal(requests.at(-1).action, scope === 'group' ? 'upload_group_file' : 'upload_private_file');
  assert.equal(requests.at(-1).timeoutMs, 0);
  await transport.send({scope,targetId:'sl~123456~654321'},
    {media:{type:'image',bytes:Buffer.from('GIF89a')}},guards);
  assert.equal(requests.at(-1).timeoutMs, 0);
}
assert.equal(transport.client.requestTimeoutMs, 30000);

// Valid HTTP responses can still contain a SnowLuma API failure. Exercise the
// real SDK decoder, application delivery and group diagnostic consumers.
for (const wording of [
  'send group message rejected: result=120 err=PRIVATE_TEXT https://private.invalid/?access_token=secret',
  'send group message failed: no response',
  'PRIVATE_TEXT /private/path access_token=secret',
]) {
  let attempts = 0;
  const rejected = new SnowLumaTransport({ account: '123456', url: 'http://snowluma:3000/', token: 'fixture',
    fetch: async () => {
      attempts++;
      return new Response(JSON.stringify({ status: 'failed', retcode: 100, wording,
        message: 'PRIVATE_MESSAGE', data: { secret: 'PRIVATE_DATA' } }));
    } });
  const diag = new DeliveryDiagnostics();
  const events = [];
  let saved = { allowed: true, listen: true, engage: true, openid: 'sl~123456~654321' };
  const delivery = new ChatDelivery({ transport: rejected.send.bind(rejected), diagnostics: diag,
    assertCanContinue: async () => {} });
  const series = new GroupReplies({ id: 'fixture', scope: 'group:fixture', kind: 'chat', requestId: 'api-failure',
    isActive: () => true, stopReason: () => '', groups: {
      read: async () => saved, update: async (_id, change) => { await change(saved); return saved; },
    }, send: (id, text, options) => delivery.send(`group:${id}`, { text }, options),
    diagnose: error => diag.format('群消息发送失败', error), errorDetails: error => diag.errorDetails(error),
    onState: (stage, details) => events.push({ stage, ...details }),
  });
  await assert.rejects(series.sendPart('fixture'), /QQ_PUSH_FAILED/);
  const failure = events.find(item => item.stage === 'group_push_failed');
  assert.equal(failure.httpStatus, 200); assert.equal(failure.bizCode, 100);
  assert.equal(failure.transportAction, 'send_group_msg');
  assert.equal(failure.transportStage, 'submit'); assert.equal(failure.transportCode, 'API_ERROR');
  assert.equal(failure.platformReason, wording.includes('rejected:') ? 'SEND_REJECTED'
    : wording.endsWith('no response') ? 'NO_RESPONSE' : 'UNKNOWN');
  assert.equal(failure.platformCode, wording.includes('rejected:') ? 120 : undefined);
  assert(saved.pushError.includes('HTTP：200')); assert(saved.pushError.includes('错误码：100'));
  assert(saved.pushError.includes('平台原因：')); assert(!saved.pushError.includes('超时'));
  assert(!/PRIVATE_|private\.invalid|access_token|\/private\//.test(JSON.stringify({ events, saved })));
  await assert.rejects(series.sendPart('do not retry'), /GROUP_REPLY_SERIES_STOPPED/);
  assert.equal(attempts, 1);
}

// The same metadata applies to private sends, interactions and streamed-upload
// rejection, where no final publication has been dispatched.
for (const content of [{ text: 'fixture' }, { interaction: { type: 'poke', sender: 654321 } },
  { media: { type: 'image', bytes: Buffer.from('GIF89a') } }]) {
  let action;
  const rejected = new SnowLumaTransport({ account: '123456', url: 'http://snowluma:3000/', token: 'fixture',
    fetch: async (_url, init) => {
      action = JSON.parse(init.body).action;
      return new Response(JSON.stringify({ status: 'failed', retcode: 100, data: null, wording: 'PRIVATE_UNKNOWN' }) + '\n');
    } });
  await assert.rejects(rejected.send({ scope: 'c2c', targetId: 'sl~123456~654321' }, content, guards), error => {
    const details = new DeliveryDiagnostics().errorDetails(error);
    assert.equal(error.message, 'SNOWLUMA_API_REJECTED');
    assert.equal(details.httpStatus, 200); assert.equal(details.bizCode, 100);
    assert.equal(details.transportAction, action);
    assert.equal(details.transportStage, content.media ? 'upload' : 'submit');
    assert.equal(details.platformReason, 'UNKNOWN');
    assert.equal(deliveryFailure(error).kind, 'failed');
    assert(!JSON.stringify(details).includes('PRIVATE_UNKNOWN'));
    return true;
  });
}

await transport.send({scope:'group',targetId:'sl~123456~777777'}, {interaction:{type:'poke',sender:654321}}, guards);
assert.deepEqual(calls.at(-1), {action:'group_poke',params:{group_id:777777,user_id:654321}});
await transport.send({scope:'c2c',targetId:'sl~123456~654321'}, {interaction:{type:'poke',sender:654321}}, guards);
assert.deepEqual(calls.at(-1), {action:'friend_poke',params:{user_id:654321}});
await transport.send({scope:'group',targetId:'sl~123456~777777'}, {interaction:{type:'reaction',messageId:-42,emojiId:'76',set:false}}, guards);
assert.deepEqual(calls.at(-1), {action:'set_msg_emoji_like',params:{message_id:-42,emoji_id:'76',set:false}});
const commandMenu = { rows: [[{ label: '编辑角色', command: '/persona custom ', enter: false }],
  [{ label: '下一页', command: '/models 2' }, { label: '返回', command: '/settings' }]] };
for (const scope of ['c2c', 'group']) {
  await transport.send({ scope, targetId: 'sl~123456~654321' }, { text: '可用指令：', buttons: commandMenu }, guards);
  const sent = calls.at(-1);
  assert.equal(sent.action, scope === 'group' ? 'send_group_msg' : 'send_private_msg');
  assert.deepEqual(sent.params.message, [{ type: 'text', data: { text: '可用指令：\n\n普通操作直接发送指令；编辑操作按格式填写参数，示例中的值请自行替换。\n\n编辑角色（编辑后发送）\n格式：/persona custom <内容>\n示例（请替换为你要设置的值）：\n/persona custom 新内容\n\n下一页\n/models 2\n\n返回\n/settings' } }]);
}


// A submission timeout is unconfirmed delivery, never proof of non-delivery.
for (const action of ['upload_file_stream', 'send_group_msg']) {
  timeoutAction = action; const begin = calls.length; let failure;
  await assert.rejects(transport.send({scope:'group',targetId:'sl~123456~654321'},
    {media:{type:'image',bytes:Buffer.from('GIF89a')}}, guards), error => {
      failure = error;
      return error.message === 'SNOWLUMA_TIMEOUT' && error.delivery === (action === 'send_group_msg' ? 'uncertain' : 'not_submitted');
    });
  const details = new DeliveryDiagnostics().errorDetails(failure);
  assert.equal(details.transportStage, action === 'send_group_msg' ? 'submit' : 'upload');
  assert.equal(details.transportCode, 'TIMEOUT');
  assert(!Object.hasOwn(details, 'httpStatus')); // A prior upload's HTTP 200 is not this request's response.
  const trace = calls.slice(begin).map(item => item.action);
  assert.equal(trace.filter(item => item === action).length, 1);
  if (action === 'upload_file_stream') assert(!trace.includes('send_group_msg'));
  else {
    const report = new DeliveryDiagnostics().format('群消息发送失败', failure);
    assert(report.includes('结果未确认')); assert(report.includes('最终提交')); assert(report.includes('请勿重发'));
    assert(!report.includes('发送失败'));
  }
  assert(!JSON.stringify(details).includes('PRIVATE_ENDPOINT_TOKEN'));
}
timeoutAction = undefined;

assert.throws(() => snowRecipient('123456', 'legacy-openid'), /TARGET_MISMATCH/);
assert.throws(() => snowRecipient('777777', snowIdentity('123456', '654321')), /TARGET_MISMATCH/);
for (const status of [429, 500]) {
 let sends = 0;
 const rejected = new SnowLumaTransport({account:'123456',url:'http://snowluma:3000/',token:'fixture',fetch:async()=>{ sends++;return new Response('private provider error',{status}); }});
 await assert.rejects(rejected.send({scope:'c2c',targetId:'sl~123456~654321'},{text:'one'},guards),error => error.message === (status === 429 ? 'QQ_RATE_LIMITED' : 'SNOWLUMA_HTTP_REJECTED') && error.httpStatus === status);
 assert.equal(sends,1);
}
const before = calls.length;
let checks = 0;
await assert.rejects(transport.send({scope:'c2c',targetId:'sl~123456~654321'}, {media:{type:'image',bytes:Buffer.from('GIF89a')}},
 {...guards,beforeCommit:async()=>{if(++checks===3)throw new Error('ACCESS_REVOKED');}}), /ACCESS_REVOKED/);
assert.deepEqual(calls.slice(before).map(x=>x.action),['upload_file_stream']);
  }
  const queue = new SerialQueue(); const ordered = [];
  let timer;
  try {
    await Promise.race([
      Promise.all([1, 2, 3].map(i => queue.run(async () => { ordered.push(i); }))),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('LOCAL_SEND_DELAY')), 1000); }),
    ]);
  } finally { clearTimeout(timer); }
  assert.deepEqual(ordered, [1, 2, 3]);
  await assert.rejects(queue.run(async () => { throw new Error('fixture'); }), /fixture/);
  await queue.run(async () => ordered.push(4)); assert.equal(ordered.at(-1), 4);

  controller = new VideoController({ store, admins: ['operator'], adapter: { close: async () => {}, reset: async () => {} } });
  const scope = 'group:fixture'; const id = scopeId(scope);
  await store.write(controller.groupAccess.path(id), { id, openid: 'fixture', name: 'Fixture', allowed: true,
    listen: true, engage: true, push: true, toolMonitor: true, observedAt: new Date().toISOString() });
  const calls = []; const events = []; let rejectNext = null; let rejectAll = false;
  const limited = (httpStatus = 429, bizCode) => Object.assign(new Error('QQ_RATE_LIMITED'), {
    httpStatus, bizCode, traceId: 'fixture-trace', bizMessage: 'fixture-secret rate limit', body: 'UNTRUSTED_BODY',
  });
  assert.throws(() => new ChatDelivery({}), /CHAT_TRANSPORT_REQUIRED/);
  const delivery = new ChatDelivery({ diagnostics: new DeliveryDiagnostics(),
    onState: (state, details) => events.push({ state, ...details }), assertCanContinue: async () => {},
    notifyAdmins: report => notices.send(report), transport: async (target, { text }, { beforeCommit }) => {
      await beforeCommit();
      calls.push({ target, text });
      if (rejectAll) throw limited();
      if (rejectNext && target.targetId !== 'operator') { const error = rejectNext; rejectNext = null; throw error; }
      return { id: 'accepted' };
    } });
  const notices = new AdminNotifications(controller, delivery);
  controller.sendRoutedReply = (scope, text, isActive, beforeSend, media, beforeCommit) =>
    delivery.send(scope, { text, media }, { isActive, beforeSend, beforeCommit });
  const target = { scope: 'group', targetId: 'fixture' };
  for (const error of [limited(), limited(400, 777)]) {
    const before = calls.length; rejectNext = error;
    await assert.rejects(delivery.send(scope, 'limited'), result => result.message === 'QQ_RATE_LIMITED'
      && result.traceId === 'fixture-trace' && result.httpStatus === error.httpStatus);
    assert.equal(calls.length, before + 2); // One rejected call plus one administrator notice.
    assert.equal(calls.at(-1).target.targetId, 'operator');
    assert(calls.at(-1).text.includes('限流')); assert(!calls.at(-1).text.includes('fixture-secret'));
  }
  // Notification failures must not recurse or fall back to the source chat.
  rejectAll = true; const beforeNoticeFailure = calls.length;
  await assert.rejects(delivery.send(scope, 'limited'), /QQ_RATE_LIMITED/);
  assert.equal(calls.length, beforeNoticeFailure + 2); rejectAll = false;

  const routing = await controller.replyRouting.session('c2c:operator', 'routing', () => true);
  rejectNext = limited();
  await assert.rejects(routing.send(`group:${id}`, 'limited routed message'), /QQ_RATE_LIMITED/);
  let group = await controller.groupAccess.read(id);
  assert(!group.taskBlocked); assert.equal(group.pushPending, false); assert.equal(group.pushOwner, undefined);
  await routing.send(`group:${id}`, 'new routed message');

  const publisher = { groups: controller.groupAccess, send:
    (openid, text, { media, ...options } = {}) => delivery.send(`group:${openid}`, { text, media }, options), diagnose: error => delivery.diagnostics.format('failed', error),
    onState: (state, details) => events.push({ state, ...details }), errorDetails: error => delivery.diagnostics.errorDetails(error) };
  const sender = new GroupReplies({ ...publisher, id, kind: 'chat', requestId: 'group', scope, isActive: () => true, stopReason: () => 'STOPPED' });
  rejectNext = limited(); await assert.rejects(sender.sendPart('limited group reply', () => true), /QQ_RATE_LIMITED/);
  assert.equal(sender.failed, false); assert.equal((await controller.groupAccess.read(id)).pushPending, false);
  await sender.sendPart('new group reply', () => true); assert.equal(sender.sent, 1);
  assert(events.some(event => event.state === 'group_reply_rejected'));
  assert(!events.some(event => event.state === 'group_push_failed'));

  const unconfirmed = () => Object.assign(new Error('SNOWLUMA_TIMEOUT'), {
    delivery: 'uncertain', transportStage: 'submit', transportCode: 'TIMEOUT',
  });
  const uncertainSender = new GroupReplies({ ...publisher, id, kind: 'chat', requestId: 'uncertain', scope, isActive: () => true, stopReason: () => 'STOPPED' });
  rejectNext = unconfirmed();
  await assert.rejects(uncertainSender.sendPart('one uncertain submission', () => true), error => error.message === 'QQ_SEND_UNCONFIRMED' && error.delivery === 'uncertain');
  const afterUncertain = calls.length;
  await assert.rejects(uncertainSender.sendPart('never compensate', () => true), /GROUP_REPLY_SERIES_STOPPED/);
  assert.equal(calls.length, afterUncertain);
  assert(events.some(event => event.state === 'group_reply_unconfirmed'));
  assert(!events.some(event => event.state === 'group_push_failed'));
  group = await controller.groupAccess.read(id);
  assert(!group.taskBlocked); assert.equal(group.pushPending, false); assert.equal(group.pushOwner, undefined);
  const nextSender = new GroupReplies({ ...publisher, id, kind: 'chat', requestId: 'next', scope, isActive: () => true, stopReason: () => 'STOPPED' });
  await nextSender.sendPart('new input, fresh turn', () => true);
  assert.equal(nextSender.sent, 1);
  rejectNext = unconfirmed();
  await assert.rejects(routing.send(`group:${id}`, 'uncertain routed submission'), /QQ_SEND_UNCONFIRMED/);
  group = await controller.groupAccess.read(id); assert(!group.taskBlocked); assert.equal(group.pushPending, false);
  await routing.send(`group:${id}`, 'fresh routing attempt');

  const response = new ChatResponse({ message: { kind: 'group', groupOpenid: 'fixture', requestId: 'current',
    replyTarget: { ...target, msgId: 'incoming' } }, delivery, debug: { record() {} }, onState() {} });
  bridge = await ReplyBridge.open(); const turnId = randomUUID();
  const binding = bridge.bind({ id: turnId, send: (text, _target, _media, isActive) => response.send({ event: 'reply-part', text, isActive }) });
  let action; let failure; let replySchema;
  registerReplyTools((name, _description, _schema, run, onFailure) => { assert.equal(name, 'send_reply'); replySchema = z.object(_schema); action = run; failure = onFailure; }, bridge.path);
  assert.equal(replySchema.shape.kind, undefined);
  const args = { turn_id: turnId, part_id: 1, target: 'current', text: 'not delivered' };
  rejectNext = limited();
  const raw = await callReplyBridge(bridge.path, args);
  assert.equal(raw.code, 'QQ_RATE_LIMITED'); assert.equal(raw.delivery, 'rejected');
  assert.equal(raw.platform.httpStatus, 429); assert.equal(raw.platform.traceId, 'fixture-trace');
  assert(!JSON.stringify(raw).includes('UNTRUSTED_BODY'));
  assert.equal(binding.turn.failed, false); assert.equal(binding.turn.currentRejected, true); assert.equal(response.failed, false);
  // Reusing the rejected part ID returns the same result without resubmission.
  const beforeRepeat = calls.length;
  await assert.rejects(action(args), error => {
    const result = failure(error).content[0].single();
    return result.code === 'QQ_RATE_LIMITED' && result.platform.httpStatus === 429 && result.recovery.includes('Do not') && result.rate_limited;
  });
  assert.equal(calls.length, beforeRepeat);
  const verbatim = '  标点，和换行。\n[资料](https://example.com) ' + '长回复'.repeat(800);
  const longArgs = replySchema.parse({ ...args, part_id: 2, text: verbatim });
  await action(longArgs); assert.equal(binding.turn.answerSent, 1);
  assert.equal(calls.at(-1).text, verbatim);
  // Uncertain delivery retains the normal terminal stop rule.
  rejectNext = Object.assign(new Error('timeout'), { httpStatus: 0 });
  await assert.rejects(action({ ...args, part_id: 3, text: 'uncertain' }), /QQ_REPLY_FAILED/);
  assert.equal(binding.turn.failed, true); assert.equal(response.failed, true);
  group = await controller.groupAccess.read(id); assert(!group.taskBlocked);
  // Current-chat rejection avoids compensation, while
  // leaving task completion and future group processing available.
  controller.adapter.run = async () => ({ replyCurrentRejected: true,
    replyAnswerSent: 0, replyDeliveryFailed: false, sharedState: null });
  const result = await controller.run('c2c:operator', 'fixture', {});
  assert.equal(result.replyCurrentRejected, true);
  let bodyFallback = 0;
  const lane = { tail: Promise.resolve(), epoch: 0, pending: 0, active: null, failures: 0 };
  await controller.groupAccess.update(id, value => { value.toolMonitor = false; });
  const tasks = new ConversationRequests({ groupAccess: controller.groupAccess, groupContext: controller.groupContext, store,
    lane: () => lane, foregroundPending: () => false, closed: false, debug: { record() {} },
    reportTaskFailure: async () => { throw new Error('RATE_LIMIT_PAUSED_TASK'); },
    run: async () => ({ ...result, startedAt: new Date().toISOString(),
      groupRevision: 0, groupEpoch: (await controller.groupContext.batchStatus(scope)).epoch }),
    createGroupReplies: () => ({ sent: 0, sendPart: async () => { bodyFallback++; }, close() {} }),
  });
  await tasks.process(await controller.groupAccess.read(id), { kind: 'batch', reason: 'mention', status: { pendingCount: 1, pendingChars: 1 } });
  assert.equal(bodyFallback, 0);
  assert.equal(lane.failures, 0); assert(!(await controller.groupAccess.read(id)).taskBlocked);
  // Silent chat completion never synthesizes a message.
  controller.adapter.run = async () => ({ sharedState: null });
  let silentSends = 0;
  await controller.run('c2c:operator', 'silent fixture', {}, { onReply: async () => { silentSends++; } });
  assert.equal(silentSends, 0);
  result.replyCurrentRejected = false;
  await tasks.process(await controller.groupAccess.read(id), { kind: 'batch', reason: 'mention', status: { pendingCount: 1, pendingChars: 1 } });
  assert.equal(bodyFallback, 0);


  // Interaction-only sends use actual retained speakers, the common controller,
  // reply IPC idempotency, group reservations and the guarded delivery boundary.
  const interactionScope = 'group:sl~123456~777777', interactionGroup = scopeId(interactionScope);
  await store.write(controller.groupAccess.path(interactionGroup), { id: interactionGroup, openid: 'sl~123456~777777',
    allowed: true, listen: true, engage: true, observedAt: new Date().toISOString() });
  await controller.messageRecords.capture(interactionScope, { kind: 'group', groupOpenid: 'sl~123456~777777',
    senderId: 'sl~123456~654321', messageId: 'slmsg~-42', content: 'synthetic interaction target' }, null, true);
  const notice = await snowMessage({ post_type: 'notice', notice_type: 'notify', sub_type: 'poke',
    self_id: 123456, user_id: 654321, target_id: 123456, group_id: 777777, time: Date.now()/1000 }, '123456');
  await controller.messageRecords.capture(interactionScope, notice, null, true);
  const noticePoke = { type: 'poke', message_id: notice.messageId };
  const resolvedNotice = await resolveReplyInteraction(interactionScope, noticePoke, controller, async () => {});
  assert.equal(resolvedNotice.sender, 654321); assert.equal(resolvedNotice.messageId, null);
  await assert.rejects(resolveReplyInteraction(interactionScope,
    { ...noticePoke, type: 'reaction', emoji_id: '76' }, controller, async () => {}), /REPLY_INTERACTION_INVALID/);
  const poke = { type:'poke', message_id:'slmsg~-42' };
  const reaction = { type:'reaction', message_id:'slmsg~-42', emoji_id:'76', set:false };
  const interactionCalls = []; let archived = 0; let rejectInteraction = null;
  const interactionDelivery = new ChatDelivery({ diagnostics: new DeliveryDiagnostics(), assertCanContinue: async () => {},
    notifyAdmins: async () => {}, rememberReply: async () => { archived++; }, transport: async (_target, content, guards) => {
      await guards.beforeCommit(); interactionCalls.push(content.interaction);
      if (rejectInteraction) throw rejectInteraction;
      return { accepted: true };
    } });
  const interactionPublisher = { groups: controller.groupAccess, send:
    (openid, text, {interaction,...options}) => interactionDelivery.send(`group:${openid}`, {text,interaction}, {...options,history:true}),
    diagnose: () => 'failure', onState: () => {}, errorDetails: () => ({}) };
  const interactionSender = new GroupReplies({ ...interactionPublisher, id: interactionGroup, kind: 'batch', requestId:'interaction', scope:interactionScope,
    isActive:()=>true, stopReason:()=> 'STOPPED' });
  const interactionBridge = await ReplyBridge.open(); let interactionBinding;
  try {
    controller.adapter.run = async options => {
      const token = randomUUID();
      interactionBinding = interactionBridge.bind({ id:token, send: options.onReply });
      const call = (part_id, interaction, extra={}) => callReplyBridge(interactionBridge.path,
        {turn_id:token,part_id,interaction,...extra});
      assert.equal((await call(1,poke,{text:'mixed'})).code,'REPLY_INTERACTION_INVALID');
      assert.equal((await call(1,poke,{target:'admin:1'})).code,'REPLY_INTERACTION_INVALID');
      const acceptedPoke = await call(1,poke);
      assert.deepEqual(acceptedPoke.interaction, poke);
      assert(acceptedPoke.ok); assert.equal(acceptedPoke.messages_sent,0); assert.equal(acceptedPoke.interactions_sent,1);
      assert((await call(1,poke)).ok); assert.equal(interactionCalls.length,1);
      assert.equal((await call(1,reaction)).code,'REPLY_PART_CONFLICT');
      const acceptedReaction = await call(2,reaction);
      assert.deepEqual(acceptedReaction.interaction, {...reaction,set:reaction.set??true});
      assert(acceptedReaction.ok); assert.equal(interactionCalls.length,2);
      rejectInteraction = limited();
      assert.equal((await call(3,poke)).code,'QQ_RATE_LIMITED');
      assert(!interactionBinding.turn.failed); assert(!interactionSender.failed);
      assert.equal((await controller.groupAccess.read(interactionGroup)).pushPending,false);
      rejectInteraction = new Error('UNCERTAIN_INTERACTION');
      assert.equal((await call(4,poke)).ok,false);
      assert(interactionBinding.turn.failed); assert(interactionSender.failed);
      const attempts = interactionCalls.length;
      assert.equal((await call(5,poke)).ok,false); assert.equal(interactionCalls.length,attempts);
      await interactionBinding.close();
      return {sharedState:null};
    };
    await controller.run(interactionScope,'fixture',{}, { background:true,purpose:'batch',
      onReply:(text,active,media,interaction)=>interactionSender.sendPart(text,active,media,interaction) });
    assert.equal(interactionCalls[0].sender,654321); assert.equal(interactionCalls[1].messageId,-42); assert.equal(archived,0);
    assert(!controller.debug.read(interactionScope).lastError?.includes('654321'));
    await assert.rejects(resolveReplyInteraction(interactionScope,{...poke,message_id:'element:foreign'},controller,async()=>{}),/REPLY_INTERACTION_INVALID/);
    await assert.rejects(resolveReplyInteraction('group:other',poke,controller,async()=>{}),/REPLY_INTERACTION_UNAVAILABLE/);
    const resolved = await resolveReplyInteraction(interactionScope,poke,controller,async()=>{});
    await controller.groupAccess.update(interactionGroup,row=>{row.listen=false;});
    const count = interactionCalls.length;
    await assert.rejects(interactionDelivery.send(interactionScope,{interaction:resolved}),/GROUP_MESSAGES_DISABLED/);
    assert.equal(interactionCalls.length,count);
    await controller.groupAccess.update(interactionGroup,row=>{row.listen=true;});
    await controller.messageRecords.clear(interactionScope);
    await assert.rejects(resolved.assertAccess(),/INTERACTION_MESSAGE_UNAVAILABLE/);
    assert(!replySchema.safeParse({turn_id:randomUUID(),part_id:1,interaction:{...poke,emoji_id:'76'}}).success);
    rejectInteraction = null;
    const privateScope = 'c2c:sl~123456~654321';
    await controller.messageRecords.capture(privateScope, { kind:'c2c',senderId:'sl~123456~654321',messageId:'slmsg~-42',content:'fixture' },false);
    const privateResponse = new ChatResponse({message:{kind:'c2c',senderId:'sl~123456~654321'},
      delivery:interactionDelivery,debug:{record(){}},onState(){} });
    controller.adapter.run = async options => {
      await options.onReply('', 'current', undefined, ()=>true, poke);
      return {sharedState:null};
    };
    await controller.run(privateScope,'fixture',{}, {onReply:(text,isActive,media,interaction)=>
      privateResponse.send({event:'reply-part',text,isActive,media,interaction})});
    assert.equal(privateResponse.replyParts,1); assert.equal(interactionCalls.at(-1).sender,654321); assert.equal(archived,0);
  } finally { await interactionBinding?.close(); await interactionBridge.close(); }

  console.log('Offline send-limit checks passed: no local delay, typed platform rejection, private notices without recursion, group reservations, live IPC/model errors, idempotency and uncertain-delivery stop.');
} finally { await bridge?.close(); await controller?.close(); await rm(root, { recursive: true, force: true }); }

// Asynchronous workspace files use their own IDs and do not block group replies.
{
  const { StoredFiles } = await import('../lib/stored-files.mjs');
  const { resolveReplyFile } = await import('../lib/file-sends.mjs');
  const { ReplyRouting } = await import('../lib/reply-routing.mjs');
  const { groupTaskAccess } = await import('../lib/group-policy.mjs');
  const { registerSendFileTool } = await import('../lib/tools/send-files.mjs');
  const { toolRegistrar } = await import('../lib/tools/register.mjs');
  const { toolPolicy } = await import('../lib/tool-policy.mjs');
  const { MessageRecords } = await import('../lib/message-records.mjs');
  const { ConversationEvents } = await import('../lib/conversation-events.mjs');
  const temporary = await mkdtemp(join(tmpdir(), 'async-file-send-'));
  const fileStore = new Store(temporary), scope = 'group:sl~123456~777777';
  const files = new StoredFiles(fileStore, scope), records = new MessageRecords(fileStore);
  const inbox = new ConversationEvents(); let notices = [];
  const eventTurn = inbox.begin({ canReadMessages: true, interrupt() {}, wake: async status => notices.push(status.notice) });
  const group = { id: scopeId(scope), openid: 'sl~123456~777777', allowed: true, listen: true, engage: true, push: false };
  await fileStore.write(join(temporary, 'groups', `${scopeId(scope)}.json`), group);
  await files.save('report.txt', ['fixture file body']);
  await files.save('received.txt', ['received private content'], { provenance: { kind: 'qq_attachment' } });
  await assert.rejects(resolveReplyFile(scope, 'received.txt', fileStore, () => true, true), /CROSS_CONVERSATION_ASSET_DISABLED/);
  await assert.rejects(resolveReplyFile(scope, '../escape.txt', fileStore, () => true), /WORKSPACE_/);
  const calls = []; let chunk, uploadGate, signalUpload, uploadSeen, submitGate, signalSubmit, releaseSubmit;
  const hold = () => { uploadGate = new Promise(resolve => { release = resolve; }); uploadSeen = new Promise(resolve => { signalUpload = resolve; }); };
  let release; hold(); let unconfirmedFile = false;
  const transport = new SnowLumaTransport({ account: '123456', url: 'http://snowluma:3000/', token: 'synthetic',
    fetch: async (_url, init) => {
      const { action, params } = JSON.parse(init.body); calls.push({ action, params });
      let data = { message_id: 42 };
      if (action === 'upload_group_file' && unconfirmedFile) throw new SnowLumaTimeoutError('PRIVATE_TIMEOUT', 30000);
      if (action === 'upload_group_file' && submitGate) { signalSubmit(); await submitGate; }
      if (action === 'upload_file_stream') {
        if (!params.is_complete) { chunk = params; signalUpload(); await uploadGate; }
        data = params.is_complete
          ? { type: 'response', status: 'file_complete', stream_id: params.stream_id, received_chunks: 1, total_chunks: 1,
            file_size: chunk.file_size, file_path: '/synthetic/file', file_name: chunk.filename, sha256: '0'.repeat(64) }
          : { type: 'stream', status: 'chunk_received', stream_id: params.stream_id, total_chunks: 1, received_chunks: 1 };
      }
      return new Response(JSON.stringify({ status: 'ok', retcode: 0, data, ...(action === 'upload_file_stream' ? { stream: 'stream-action' } : {}) }) + '\n');
    } });
  let failRelease = false;
  const groupQueue = new SerialQueue();
  const groups = { read: async () => ({ ...group }), records: async () => [{ ...group }],
    update: (_id, change) => groupQueue.run(async () => { const wasPending = group.pushPending; await change(group);
      if (failRelease && wasPending && !group.pushPending) { failRelease = false; throw new Error('FIXTURE_STATE_WRITE_FAILED'); }
      return { ...group }; }) };
  const delivery = new ChatDelivery({ transport: transport.send.bind(transport), diagnostics: new DeliveryDiagnostics(),
    assertCanContinue: async () => { if (!group.allowed || group.taskBlocked) throw new Error('GROUP_SENDING_PAUSED'); },
    notifyAdmins: async () => {}, rememberReply: (scope, content, result) => records.captureReply(scope, content, result) });
  const c = { admins: ['sl~123456~654321'], groupAccess: groups, replyContacts: { records: async () => [], get: async () => null },
    lane: () => ({ epoch: 0 }), chatAccess: { accepts: async () => true }, debug: { record() {} },
    stopConversation: async () => { group.taskBlocked = 'SEND_FAILED'; },
    sendRoutedReply: (scope, text, isActive, beforeSend, media, beforeCommit, file) => delivery.send(scope, { text, media, file },
      { isActive, beforeSend, beforeCommit, history: true }) };
  const routing = await new ReplyRouting(c).session(scope, 'files', () => true, async owner => {
    const access = groupTaskAccess(group, 'batch', { owner }); if (!access.canReply) throw new Error(access.reason);
  });
  const replies = new GroupReplies({ groups, send: (id, text, options) => delivery.send(`group:${id}`, { text }, options),
    diagnose: () => 'fixture', onState: () => {}, id: scopeId(scope), kind: 'chat',
    requestId: 'files', scope, isActive: () => true, stopReason: () => 'REPLY_TURN_EXPIRED' });
  const fileBridge = await ReplyBridge.open(); const turn_id = randomUUID();
  // One conversation-owned job list shared by every turn of this chat.
  const jobs = new FileSends({ notify: notice => inbox.notify(eventTurn, notice) });
  const routedFile = async (name, target, active) => routing.send(target, '', undefined, active,
    await resolveReplyFile(scope, name, fileStore, active, target !== 'current'));
  const binding = fileBridge.bind({ id: turn_id, send: (text, _target, _media, active) => replies.sendPart(text, active),
    files: fileTasks(jobs, routedFile) });
  const endpoints = new Map();
  const register = toolRegistrar({ registerTool(name, options, action) { endpoints.set(name, { schema: z.object(options.inputSchema), action }); } }, toolPolicy(false, true));
  registerSendFileTool(register, fileBridge.path); registerReplyTools(register, fileBridge.path);
  const invoke = (name, args) => { const tool = endpoints.get(name); return tool.action(tool.schema.parse({ turn_id, ...args })); };
  const value = result => JSON.parse(result.content[0].text);
  try {
    const request_id = randomUUID();
    const args = { request_id, file_name: 'report.txt' };
    assert.equal(value(await invoke('send_file', args)).status, 'pending');
    await uploadSeen;
    assert.equal(group.pushPending, undefined); // Upload does not own the final-send reservation.
    assert.equal(value(await invoke('send_file', args)).status, 'sending');
    assert.equal(value(await invoke('send_file', { ...args, file_name: 'different.txt' })).code, 'FILE_SEND_CONFLICT');
    const chat = await invoke('send_reply', { part_id: 1, text: 'chat while the file uploads' });
    assert.equal(value(chat).sent, true);
    assert(calls.some(call => call.action === 'send_group_msg'));
    assert(!calls.some(call => call.action === 'upload_group_file'));
    const submitSeen = new Promise(resolve => { signalSubmit = resolve; });
    submitGate = new Promise(resolve => { releaseSubmit = resolve; });
    release(); await submitSeen;
    assert(group.pushOwner.startsWith('file:'));
    let chatSettled = false;
    const secondChat = invoke('send_reply', { part_id: 2, text: 'chat waits only for final submission' }).then(result => { chatSettled = true; return result; });
    await new Promise(resolve => setTimeout(resolve, 40)); assert.equal(chatSettled, false);
    releaseSubmit(); await jobs.queue.idle;
    assert.equal(value(await secondChat).sent, true); submitGate = null;
    assert.equal(value(await invoke('send_file', { operation: 'status', request_id })).status, 'sent');
    assert.equal(calls.filter(call => call.action === 'upload_group_file').length, 1);
    assert.equal(calls.find(call => call.action === 'upload_group_file').params.name, 'report.txt');
    assert.equal(notices.filter(notice => notice?.type === 'file_send' && notice.status === 'sent').length, 1);
    // The job list reports this conversation's work without a remembered ID.
    assert.deepEqual(value(await invoke('list_background_tasks', {})).tasks.map(task => [task.request_id, task.status, task.file_name]),
      [[request_id, 'sent', 'report.txt']]);
    assert.equal(binding.turn.answerSent, 3); // Two chat replies plus one accepted file.
    assert.equal(binding.turn.attempts.size, 2); // File job did not occupy a reply part ID.
    const history = await records.find(scope, 'reply:' + (await records.database(scope)).prepare("SELECT substr(id,7) AS id FROM records LIMIT 1").get().id);
    assert(history.components.some(item => item.type === 'file' && item.filename === 'report.txt'));
    assert(!JSON.stringify(history).includes('fixture file body'));
    await invoke('send_file', args);
    assert.equal(calls.filter(call => call.action === 'upload_group_file').length, 1);
    // The same chain supports an offered administrator private recipient.
    const privateId = randomUUID();
    await invoke('send_file', { request_id: privateId, file_name: 'report.txt', target: 'admin:1' });
    await jobs.queue.idle;
    assert.equal(calls.filter(call => call.action === 'upload_private_file').length, 1);
    assert.equal(value(await invoke('send_file', { operation: 'status', request_id: privateId })).status, 'sent');
    // Post-acceptance state failure must not turn an accepted file into a retryable failure.
    failRelease = true;
    const acceptedId = randomUUID();
    await invoke('send_file', { request_id: acceptedId, file_name: 'report.txt' }); await jobs.queue.idle;
    assert.equal(value(await invoke('send_file', { operation: 'status', request_id: acceptedId })).status, 'sent');
    assert.equal(group.taskBlocked, 'SEND_FAILED'); delete group.taskBlocked; // Synthetic operator resume.
    // File replacement during upload must fail before the final QQ submission.
    hold();
    const changedId = randomUUID();
    await invoke('send_file', { request_id: changedId, file_name: 'report.txt' }); await uploadSeen;
    await files.save('report.txt', ['replacement'], { overwrite: true }); release(); await jobs.queue.idle;
    assert.equal(value(await invoke('send_file', { operation: 'status', request_id: changedId })).status, 'failed');
    assert.equal(calls.filter(call => call.action === 'upload_group_file').length, 2);
    assert.equal(binding.turn.failed, true); assert.equal(group.taskBlocked, 'SEND_FAILED');
    assert.equal(value(await invoke('send_file', { request_id: changedId, file_name: 'report.txt' })).status, 'failed');
    assert.equal(value(await invoke('send_reply', { part_id: 3, text: 'must not send after failure' })).code, 'REPLY_TURN_EXPIRED');
    await binding.close(); delete group.taskBlocked; // Synthetic operator restoration for the next isolated turn.
    const uncertainTurn = fileBridge.bind({ id: randomUUID(), files: fileTasks(jobs, routedFile) });
    try {
      unconfirmedFile = true; const unknownId = randomUUID();
      await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'start', turn_id: uncertainTurn.turn.id,
        request_id: unknownId, file_name: 'report.txt' });
      await jobs.queue.idle;
      const unknown = await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'status', turn_id: uncertainTurn.turn.id, request_id: unknownId });
      assert.equal(unknown.code, 'QQ_SEND_UNCONFIRMED'); assert.equal(unknown.status, 'uncertain');
      assert(!group.taskBlocked); assert.equal(group.pushPending, false); assert.equal(group.pushOwner, undefined);
      const once = calls.filter(call => call.action === 'upload_group_file').length;
      await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'start', turn_id: uncertainTurn.turn.id,
        request_id: unknownId, file_name: 'report.txt' });
      assert.equal(calls.filter(call => call.action === 'upload_group_file').length, once);
    } finally { unconfirmedFile = false; await uncertainTurn.close(); }
    const freshTurn = fileBridge.bind({ id: randomUUID(), files: fileTasks(jobs, routedFile) });
    try {
      const nextId = randomUUID();
      await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'start', turn_id: freshTurn.turn.id,
        request_id: nextId, file_name: 'report.txt' });
      await jobs.queue.idle;
      assert.equal((await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'status', turn_id: freshTurn.turn.id, request_id: nextId })).status, 'sent');
      // Earlier turns' jobs stay queryable from a later turn.
      assert.equal((await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'status', turn_id: freshTurn.turn.id, request_id })).status, 'sent');
      const listed = await callReplyBridge(fileBridge.path, { action: 'list_background_tasks', turn_id: freshTurn.turn.id });
      assert.equal(listed.tasks[0].request_id, nextId); assert(listed.tasks.some(task => task.status === 'uncertain'));
    } finally { await freshTurn.close(); }

  } finally { release(); releaseSubmit?.(); await binding.close(); await fileBridge.close(); inbox.close(); await records.close(); await rm(temporary, { recursive: true, force: true }); }
}
console.log('Async file sends: MCP/IPC jobs, concurrent group chat, private/group upload, acceptance archive, idempotency, cross-turn status/list and stale-file failure passed.');

// Both interfaces apply the same turn decision, preserve idempotency, and allow
// a fresh turn after failure. Only a tagged first-part image error is explainable.
for (const [error, replyContinues, fileContinues] of [
  [new Error('QQ_RATE_LIMITED'), true, true],
  [Object.assign(new Error('SDK_TIMEOUT'), { delivery: 'uncertain', transportStage: 'submit' }), false, false],
  [Object.assign(new Error('SDK_TIMEOUT'), { delivery: 'not_submitted', transportStage: 'upload' }), false, false],
  [new Error('UNKNOWN_DELIVERY'), false, false],
  [new Error('IMAGE_TOO_LARGE'), false, false],
  [Object.assign(new Error('IMAGE_TOO_LARGE'), { replyNotSubmitted: true }), true, false],
]) {
  for (const file of [false, true]) {
    const fixture = new ReplyBridge(); let attempts = 0; const notices = [];
    const send = async () => { if (++attempts === 1) throw error; };
    const jobs = new FileSends({ notify: event => notices.push(event) });
    const binding = fixture.bind({ id: randomUUID(), send, files: fileTasks(jobs, send) });
    const args = file
      ? { turn_id: binding.turn.id, action: 'send_file', operation: 'start', request_id: randomUUID(), file_name: 'fixture.txt' }
      : { turn_id: binding.turn.id, part_id: 1, text: 'one attempt' };
    try {
      if (file) {
        assert.equal(fixture.dispatch(args).status, 'pending');
        await jobs.queue.idle;
        const expected = error.delivery === 'uncertain' ? 'uncertain' : 'failed';
        assert.equal(fixture.dispatch(args).status, expected);
        assert.equal(notices.length, 1); assert.equal(notices[0].status, expected);
      } else {
        await assert.rejects(fixture.dispatch(args), result => result === error);
        await assert.rejects(fixture.dispatch(args), result => result === error);
      }
      assert.equal(attempts, 1); assert.equal(binding.turn.answerSent, 0);
      const continues = file ? fileContinues : replyContinues;
      assert.equal(binding.turn.failed, !continues);
      const next = () => fixture.dispatch({ turn_id: binding.turn.id, part_id: file ? 1 : 2, text: 'next part' });
      if (continues) await next();
      else await assert.rejects(next(), /REPLY_TURN_EXPIRED/);
      assert.equal(attempts, continues ? 2 : 1);
    } finally { await binding.close(); }
    const fresh = fixture.bind({ id: randomUUID(), send });
    try { await fixture.dispatch({ turn_id: fresh.turn.id, part_id: 1, text: 'new turn' }); }
    finally { await fresh.close(); }
  }
}
console.log('Shared delivery decisions: reply/file parity, upload versus submission, first-part image exception, no replay and fresh-turn recovery passed.');

// File jobs outlive their turn: closing it neither waits for nor cancels them.
// 429 rejects only that job; notification failure never changes acceptance.
{
  const ids = [randomUUID(), randomUUID()]; let finish, sent = 0, notified = 0;
  const fileBridge = new ReplyBridge();
  const jobs = new FileSends({ notify: async () => { notified++; throw new Error('FIXTURE_NOTIFICATION_FAILED'); } });
  const binding = fileBridge.bind({ id: 'files-lifecycle', send: async () => {},
    files: fileTasks(jobs, async (_name, _target, active) => { await new Promise(resolve => { finish = resolve; }); if (!active()) throw new Error('REPLY_TURN_EXPIRED'); sent++; }) });
  const start = request_id => fileBridge.dispatch({ turn_id: 'files-lifecycle', action: 'send_file', operation: 'start', request_id, file_name: 'x.txt' });
  start(ids[0]); await Promise.resolve();
  await binding.close(); assert.equal(fileBridge.active, null); assert.equal(sent, 0);
  finish(); await jobs.queue.idle;
  assert.equal(sent, 1); assert.equal(notified, 1);
  assert.equal(jobs.request({ operation: 'status', request_id: ids[0] }).status, 'sent');
  const rateBridge = new ReplyBridge(); let attempts = 0;
  const rateJobs = new FileSends();
  const rateBinding = rateBridge.bind({ id: 'file-rate', send: async () => {},
    files: fileTasks(rateJobs, async () => { attempts++; throw new Error('QQ_RATE_LIMITED'); }) });
  rateBridge.dispatch({ turn_id: 'file-rate', action: 'send_file', operation: 'start', request_id: ids[1], file_name: 'x.txt' });
  await rateJobs.queue.idle;
  assert.equal(rateBinding.turn.failed, false); assert.equal(rateBinding.turn.currentRejected, true);
  const rateStatus = rateBridge.dispatch({ turn_id: 'file-rate', action: 'send_file', operation: 'status', request_id: ids[1] });
  assert.equal(rateStatus.code, 'QQ_RATE_LIMITED'); assert.equal(rateStatus.status, 'failed'); assert.equal(attempts, 1);
  await rateBridge.dispatch({ turn_id: 'file-rate', part_id: 1, text: 'other authorized work can continue' });
  await rateBinding.close();
}

// Normal model completion drains admitted reply media before cleanup, but not
// background file jobs. Cancelling the turn does not cancel the file job; only
// conversation interruption (stop, revocation, maintenance, disconnect) does.
for (const cancel of [false, true]) {
  let releaseFile, releaseImage, fileStarted, imageStarted, files = 0, images = 0, cleaned = 0;
  const fileGate = new Promise(resolve => { releaseFile = resolve; });
  const imageGate = new Promise(resolve => { releaseImage = resolve; });
  const sawFile = new Promise(resolve => { fileStarted = resolve; });
  const sawImage = new Promise(resolve => { imageStarted = resolve; });
  const fixture = new ReplyBridge(), abort = new AbortController(); const jobs = new FileSends();
  const binding = fixture.bind({ id: `drain-${cancel}`,
    send: async (_text, _target, media, active) => {
      assert.equal(media.type, 'image'); imageStarted(); await imageGate;
      if (!active()) throw new Error('REPLY_TURN_EXPIRED');
      assert.equal(binding.turn.contextAbort.signal.aborted, false); images++;
    },
    files: fileTasks(jobs, async (_name, _target, active) => {
      fileStarted(); await fileGate;
      if (!active()) throw new Error('REPLY_TURN_EXPIRED');
      files++;
    }) });
  binding.turn.watchers.add({ close: async () => { cleaned++; } });
  const args = { turn_id: binding.turn.id, part_id: 1, media: { type: 'image', asset_id: 'a'.repeat(32) } };
  const reply = fixture.dispatch(args); reply.catch(() => {});
  const request_id = randomUUID();
  fixture.dispatch({ turn_id: binding.turn.id, action: 'send_file', operation: 'start', request_id, file_name: 'fixture.txt' });
  await Promise.all([sawFile, sawImage]);
  let finished = false;
  const settling = binding.close({ drain: true, signal: abort.signal }).then(() => { finished = true; });
  await Promise.resolve(); assert.equal(finished, false); assert.equal(cleaned, 0);
  assert.equal(fixture.active, binding.turn);
  assert.throws(() => fixture.dispatch({ ...args, part_id: 2 }), /REPLY_TURN_EXPIRED/);
  assert.throws(() => fixture.dispatch({ turn_id: binding.turn.id, action: 'send_file', operation: 'start',
    request_id: randomUUID(), file_name: 'fixture.txt' }), /REPLY_TURN_EXPIRED/);
  assert.deepEqual(fixture.dispatch({ turn_id: binding.turn.id, action: 'media_check' }), { ok: true });
  if (cancel) abort.abort();
  releaseImage();
  if (cancel) await assert.rejects(reply, /REPLY_TURN_EXPIRED/); else await reply;
  await settling; // Turn cleanup completes while the file job is still uploading.
  assert.equal(cleaned, 1); assert.equal(fixture.active, null); assert.equal(files, 0);
  assert.equal(images, cancel ? 0 : 1); assert.equal(binding.turn.answerSent, cancel ? 0 : 1);
  releaseFile(); await jobs.queue.idle;
  assert.equal(files, 1); assert.equal(jobs.request({ operation: 'status', request_id }).status, 'sent');
}

// Conversation interruption records its cause on unfinished jobs; a terminal or
// uncertain failure stops later queued jobs and nothing is replayed.
{
  const jobs = new FileSends(); let release; const gate = new Promise(resolve => { release = resolve; });
  const send = async (_name, _target, active) => { await gate; if (!active()) throw new Error('REPLY_TURN_EXPIRED'); };
  const ids = [randomUUID(), randomUUID()];
  for (const request_id of ids) jobs.request({ request_id, file_name: 'fixture.txt' }, { send });
  jobs.interrupt('SNOWLUMA_DISCONNECTED'); release(); await jobs.queue.idle;
  assert.deepEqual(jobs.list().tasks.map(task => [task.status, task.code]), [['interrupted', 'SNOWLUMA_DISCONNECTED'], ['interrupted', 'SNOWLUMA_DISCONNECTED']]);
  // A later start runs normally under the same conversation list.
  const later = randomUUID(); jobs.request({ request_id: later, file_name: 'fixture.txt' }, { send: async () => {} });
  await jobs.queue.idle; assert.equal(jobs.request({ operation: 'status', request_id: later }).status, 'sent');
}
{
  const fixture = new ReplyBridge(); let attempts = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const jobs = new FileSends();
  const binding = fixture.bind({ id: 'drain-failed', files: fileTasks(jobs, async () => {
    attempts++; await gate;
    throw Object.assign(new Error('SDK_TIMEOUT'), { delivery: 'uncertain', transportStage: 'submit' });
  }) });
  const ids = [randomUUID(), randomUUID()];
  for (const request_id of ids) fixture.dispatch({ turn_id: binding.turn.id, action: 'send_file', operation: 'start', request_id, file_name: 'fixture.txt' });
  release(); await jobs.queue.idle;
  assert.equal(attempts, 1); assert.equal(binding.turn.failed, true); assert.equal(binding.turn.answerSent, 0);
  assert.deepEqual(ids.map(id => [jobs.request({ operation: 'status', request_id: id }).status, jobs.request({ operation: 'status', request_id: id }).code]),
    [['uncertain', 'QQ_SEND_UNCONFIRMED'], ['interrupted', 'QQ_SEND_UNCONFIRMED']]);
  await binding.close();
}

// The real controller sender uses conversation liveness: a job admitted by an
// ended turn still delivers, reports through the conversation inbox (even to a
// later turn without message intake), and a stop records its cause.
{
  const jobRoot = await mkdtemp(join(tmpdir(), 'watch-file-jobs-'));
  const jobStore = new Store(jobRoot);
  const jobController = new VideoController({ store: jobStore, admins: ['operator'], adapter: { close: async () => {}, reset: async () => {} } });
  try {
    const scope = 'c2c:operator';
    const { StoredFiles } = await import('../lib/stored-files.mjs');
    await new StoredFiles(jobStore, scope).save('notes.txt', ['notes']);
    let gate = Promise.resolve(), release = () => {}; const delivered = [];
    jobController.sendRoutedReply = async (target, _text, isActive, beforeSend, _media, beforeCommit, file) => {
      await gate; await beforeCommit(); await beforeSend();
      if (!isActive()) throw new Error('REPLY_TURN_EXPIRED');
      delivered.push([target, file.name]);
    };
    jobController.notifyAdmins = async () => {};
    const tasks = jobController.fileSends(scope);
    const sender = () => jobController.fileJobSender(scope, { requestId: 'ended-turn', purpose: 'conversation', onUnconfirmed() {} });
    const first = randomUUID();
    tasks.request({ request_id: first, file_name: 'notes.txt' }, { send: sender() });
    await tasks.queue.idle;
    assert.deepEqual(delivered, [[scope, 'notes.txt']]);
    const events = jobController.lane(scope).events;
    const later = events.begin({ canReadMessages: false, wake: async () => {} });
    const supplied = await events.read(later);
    assert.equal(supplied.events[0].kind, 'background_task');
    assert.deepEqual([supplied.events[0].data.request_id, supplied.events[0].data.status], [first, 'sent']);
    await events.finish(later);
    gate = new Promise(resolve => { release = resolve; });
    const second = randomUUID();
    tasks.request({ request_id: second, file_name: 'notes.txt' }, { send: sender() });
    await new Promise(resolve => setImmediate(resolve));
    await jobController.stopConversation(scope);
    release(); await tasks.queue.idle;
    const stopped = tasks.request({ operation: 'status', request_id: second });
    assert.deepEqual([stopped.status, stopped.code], ['interrupted', 'ADMIN_STOPPED']);
    assert.equal(delivered.length, 1);
    assert.equal(jobController.lane(scope).events.pending.get(`task:${second}`)?.kind, 'background_task');
  } finally { await jobController.close(); await rm(jobRoot, { recursive: true, force: true }); }
}

// Completion-notice errors cannot change actual file acceptance.
{
  const jobs = new FileSends({ notify: async () => { throw new Error('FIXTURE_NOTICE_FAILED'); } });
  const request_id = randomUUID(); jobs.request({ request_id, file_name: 'x.txt' }, { send: async () => {} });
  await jobs.queue.idle;
  assert.equal(jobs.request({ operation: 'status', request_id }).status, 'sent');
  await jobs.close();
}
