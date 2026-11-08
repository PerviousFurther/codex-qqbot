// Synthetic diagnostic metadata only: no chat state, model, QQ or file probes.
import assert from 'node:assert/strict';
import { diagnosticSummary } from '../lib/diagnostic-summary.mjs';
import { diagnosticFile } from '../lib/diagnostic-file.mjs';

const scope = 'a'.repeat(32), groupScope = 'b'.repeat(32), system = 'c'.repeat(32);
const event = (at, stage, extra = {}) => ({ at: `2026-10-26T03:${at}Z`, stage, scope, ...extra });
const events = [
  event('34:20', 'model_accepted', { requestId: 'audio-request' }),
  event('34:23', 'mcp_failed', { requestId: 'audio-request', tool: 'get_audio_detail',
    reason: 'AUDIO_LOCAL_NOT_CONFIGURED', elapsedMs: 9, body: 'CHAT_BODY_SENTINEL', arbitrary: 'SECRET_SENTINEL' }),
  event('34:25', 'model_final', { requestId: 'audio-request' }),
  event('34:26', 'qq_accepted', { requestId: 'audio-request', count: 1 }),
  // Same requestId in another scope must not turn this into a successful read.
  event('34:27', 'mcp_completed', { scope: groupScope, requestId: 'audio-request', tool: 'get_audio_detail' }),
  event('35:00', 'disconnected', { scope: system }),
  event('35:03', 'connected', { scope: system }),
  event('36:00', 'connected', { scope: system }),
];
const options = { events: [...events, events[1]], currentScope: scope,
  groups: [{ scope: groupScope, name: 'Fixture group', blocked: 'ADMIN_STOPPED',
    allowed: true, listen: true, engage: true, push: false, oldSendError: true }], audio: {} };
const summary = diagnosticSummary(options);
assert(summary.includes('AUDIO_LOCAL_NOT_CONFIGURED（9 ms）'));
assert(summary.includes('尚未进入下载/推理'));
assert(summary.includes('WATCH_AUDIO_MODEL_DIR：未填写'));
assert(summary.includes('管理员已停止'));
assert(summary.includes('QQ已接受（不代表工具操作成功）'));
assert(summary.includes('3 秒后记录到重新连接'));
assert(!summary.includes('此后该工具有成功调用'));
assert(!summary.includes('CHAT_BODY_SENTINEL'));
assert(!summary.includes('SECRET_SENTINEL'));
const recovered = diagnosticSummary({ ...options, audio: { model: true, vad: true }, events: [
  ...events, event('36:30', 'mcp_completed', { requestId: 'next-audio-request', tool: 'get_audio_detail' }),
] });
assert(recovered.includes('两个模型路径均已填写'));
assert(recovered.includes('此后该工具有成功调用'));
assert(recovered.includes('不证明同一操作已修复'));
assert(recovered.includes('本报告未检测'));
const report = diagnosticFile({ title: 'Fixture report', detail: 'service: running', summary,
  data: { events: [...events, events[1]], counters: { mcp_failed: 1 } } });
assert(report.text.indexOf('诊断摘要') < report.text.indexOf('完整状态快照'));
assert(report.text.includes('跨重启保留'));
assert(!/CHAT_BODY_SENTINEL|SECRET_SENTINEL/.test(report.text));
const raw = report.text.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line));
assert.equal(raw.length, events.length);
assert(!diagnosticSummary({ events: [], currentScope: scope }).includes('undefined'));
const uncertainEvents = [
  event('38:00', 'model_accepted', { scope: groupScope, requestId: 'send-timeout' }),
  event('38:30', 'group_push_failed', { scope: groupScope, requestId: 'send-timeout', reason: 'QQ_PUSH_FAILED',
    delivery: 'uncertain', transportStage: 'submit', transportCode: 'TIMEOUT', body: 'PRIVATE_SEND_BODY' }),
];
const unconfirmed = diagnosticSummary({ ...options, events: uncertainEvents });
assert(unconfirmed.includes('结果未确认，可能已经送达；未自动重发'));
const timeoutReport = diagnosticFile({ title: 'Fixture', detail: '', data: { events: uncertainEvents } }).text;
assert(timeoutReport.includes('"delivery":"uncertain"'));
assert(timeoutReport.includes('"transportStage":"submit"'));
assert(timeoutReport.includes('"transportCode":"TIMEOUT"'));
assert(!timeoutReport.includes('PRIVATE_SEND_BODY'));
console.log('Diagnostic summary: synthetic correlation, recovery uncertainty, configuration, privacy and appendix checks passed.');

// Retained card diagnostics remain readable after removal of the old receipt probe.
const { Diagnostics } = await import('../lib/diagnostics.mjs');
const retained = { stage: 'card_received', at: '2026-10-26T03:34:20Z',
  reason: 'CARD_LINK_AVAILABLE', cardCandidates: 1, cardLinks: 1, cardSensitive: 0,
  title: 'PRIVATE_TITLE', url: 'https://example.com/private' };
const diagnosticStore = { root: '/unused-fixture', read: async () => ({
  fixture: { counters: { card_received: 1 }, events: [retained], latest: { card_received: retained } }
}) };
const diagnostics = new Diagnostics(diagnosticStore);
await diagnostics.start();
const appendix = diagnosticFile({ title: 'Fixture', detail: '', data: diagnostics.data.fixture }).text;
assert(appendix.includes('CARD_LINK_AVAILABLE'));
assert(appendix.includes('cardCandidates'));
assert(appendix.includes('cardSensitive'));
assert(!/https?:|PRIVATE_TITLE/.test(appendix));
console.log('Retained card diagnostic metadata: readability and private-data exclusion passed.');

// Persist and export only protocol metadata from simulated SnowLuma failures.
diagnostics.record('group:api-fixture', 'group_push_failed', {
  requestId: 'api-fixture', reason: 'QQ_PUSH_FAILED', httpStatus: 200, bizCode: 100,
  transportStage: 'submit', transportCode: 'API_ERROR', transportAction: 'send_group_msg',
  platformReason: 'SEND_REJECTED', platformCode: 120,
  wording: 'PRIVATE_WORDING', message: 'PRIVATE_MESSAGE', body: 'PRIVATE_BODY',
});
const { scopeId } = await import('../lib/policy.mjs');
const apiEvent = diagnostics.read('group:api-fixture').latest.group_push_failed;
assert.equal(apiEvent.bizCode, 100); assert.equal(apiEvent.httpStatus, 200);
assert.equal(apiEvent.platformCode, 120); assert.equal(apiEvent.platformReason, 'SEND_REJECTED');
let persisted;
diagnosticStore.write = async (_path, data) => { persisted = structuredClone(data); };
await diagnostics.flush();
const restored = new Diagnostics({ root: '/unused-fixture', read: async () => persisted });
await restored.start();
assert.deepEqual(restored.read('group:api-fixture').latest.group_push_failed, apiEvent);
const apiReport = diagnosticFile({ title: 'Fixture', detail: '', data: diagnostics.data[scopeId('group:api-fixture')] }).text;
for (const field of ['"bizCode":100', '"httpStatus":200', '"transportAction":"send_group_msg"',
  '"transportCode":"API_ERROR"', '"platformReason":"SEND_REJECTED"', '"platformCode":120']) assert(apiReport.includes(field));
assert(!apiReport.includes('PRIVATE_'));
const apiSummary = diagnosticSummary({ events: [{ ...apiEvent, scope: groupScope }], currentScope: scope });
assert(apiSummary.includes('HTTP：200')); assert(apiSummary.includes('错误码：100'));
assert(apiSummary.includes('底层结果码：120')); assert(apiSummary.includes('QQ 发送返回拒绝结果'));
const hostile = diagnosticFile({ title: 'Fixture', detail: '', data: { events: [event('39:00', 'group_push_failed', {
  transportAction: 'PRIVATE_ACTION', platformReason: 'PRIVATE_REASON', platformCode: 9007199254740991,
})] } }).text;
assert(!/PRIVATE_|9007199254740991/.test(hostile));
clearTimeout(diagnostics.timer);
console.log('Simulated SnowLuma API metadata: persistence, export and unknown-field exclusion passed.');
