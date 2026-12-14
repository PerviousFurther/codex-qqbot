// Offline: fake RPC sessions and a local stderr fixture; no Codex/model/QQ calls.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { EventEmitter, once } from 'node:events';
import { CodexAdapter } from '../lib/codex-adapter.mjs';
import { RpcProcess } from '../lib/codex-rpc.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ReplyBridge, callReplyBridge } from '../lib/reply-bridge.mjs';
import { FileSends } from '../lib/file-sends.mjs';
import { agentStderrFailure } from '../lib/agent-diagnostics.mjs';
import { DEFAULT_SYSTEM_PROMPT } from '../lib/system-prompt.mjs';
import { personaInstructions } from '../lib/persona.mjs';

function fixture(options = {}) {
  const adapter = new CodexAdapter(options); const rpc = new EventEmitter();
  rpc.close = () => { rpc.closed = true; };
  let submitted;
  const started = new Promise(resolve => { submitted = resolve; });
  rpc.request = async method => { if (method === 'turn/start') submitted(); return { turn: { id: 'turn' } }; };
  const session = { rpc, threadId: 'thread', turns: 0,
    bridge: { bind: () => ({ turn: {}, close: async () => {} }) } };
  adapter.prepare = async () => session; adapter.modelsFor = async () => [];
  const notify = (method, params) => {
    rpc.emit('notification', { method, params: { threadId: session.threadId, ...params } });
    return new Promise(resolve => setImmediate(resolve));
  };
  const complete = () => {
    rpc.emit('notification', { method: 'item/completed', params: { threadId: session.threadId, item: { type: 'agentMessage', text: JSON.stringify({ sharedState: null }) } } });
    rpc.emit('notification', { method: 'turn/completed', params: { threadId: session.threadId, turn: { status: 'completed' } } });
  };
  return { adapter, rpc, session, started, notify, complete };
}

// The MCP launcher has an explicit environment: host library mounts must reach
// the process that actually launches Chromium and ffmpeg, without QQ secrets.
const originalLibraryPath = process.env.LD_LIBRARY_PATH;
const originalQqToken = process.env.SNOWLUMA_TOKEN;
try {
  process.env.SNOWLUMA_TOKEN = 'fixture-secret';
  for (const libraryPath of ['/opt/host-libs:/opt/host-libs/blas', undefined]) {
    if (libraryPath === undefined) delete process.env.LD_LIBRARY_PATH;
    else process.env.LD_LIBRARY_PATH = libraryPath;
    for (const resume of [false, true]) {
      const adapter = new CodexAdapter();
      let submitted;
      const session = { rpc: { request: async (method, params) => {
        submitted = { method, params };
        return { thread: { id: 'fixture-thread' }, sandbox: { type: 'readOnly' }, approvalPolicy: 'never' };
      } }, bridge: { path: '/tmp/fixture-event.sock' } };
      adapter.session = async () => session;
      await adapter.prepare({ scope: 'c2c:fixture', checkpoint: resume ? { threadId: 'fixture-thread' } : {} });
      assert.equal(submitted.method, resume ? 'thread/resume' : 'thread/start');
      const env = submitted.params.config.mcp_servers.video.env;
      assert.equal(env.LD_LIBRARY_PATH, libraryPath);
      assert.equal(env.WATCH_SCOPE, 'c2c:fixture');
      assert.equal(env.SNOWLUMA_TOKEN, undefined);
      assert.equal(Object.hasOwn(env, 'LD_LIBRARY_PATH'), libraryPath !== undefined);
    }
  }
} finally {
  if (originalLibraryPath === undefined) delete process.env.LD_LIBRARY_PATH;
  else process.env.LD_LIBRARY_PATH = originalLibraryPath;
  if (originalQqToken === undefined) delete process.env.SNOWLUMA_TOKEN;
  else process.env.SNOWLUMA_TOKEN = originalQqToken;
}

// Only the selected system prompt and persona are thread instructions. Editing
// the prompt refreshes this conversation lazily and resumes its saved thread.
{
  const adapter = new CodexAdapter(); const requests = []; let session, resets = 0;
  adapter.session = async () => session ??= { rpc: { request: async (method, params) => {
    requests.push({ method, params });
    return { thread: { id: 'retained-system-thread' }, sandbox: { type: 'readOnly' }, approvalPolicy: 'never' };
  } }, bridge: { path: '/tmp/system-prompt-fixture.sock' } };
  adapter.reset = async () => { resets++; session = null; };
  const persona = { description: 'A concise character.', name: 'custom' };
  const options = { scope: 'group:prompt-fixture', persona, allowReplies: true, checkpoint: { threadId: 'retained-system-thread' } };
  await adapter.prepare(options);
  assert.equal(requests[0].params.baseInstructions, DEFAULT_SYSTEM_PROMPT);
  assert.equal(requests[0].params.developerInstructions, personaInstructions(persona));
  await adapter.prepare(options); assert.equal(requests.length, 1);
  await adapter.prepare({ ...options, systemPrompt: 'Exactly this administrator prompt.\nNo appended behavior.' });
  assert.equal(resets, 1); assert.equal(requests.length, 2);
  assert.equal(requests[1].method, 'thread/resume');
  assert.equal(requests[1].params.threadId, 'retained-system-thread');
  assert.equal(requests[1].params.baseInstructions, 'Exactly this administrator prompt.\nNo appended behavior.');
  assert.equal(requests[1].params.developerInstructions, personaInstructions(persona));
}

const f = fixture();
const updates = []; const toolUpdates = [];
const running = f.adapter.run({ scope: 'c2c:fixture', text: 'fixture', onUpdate: event => toolUpdates.push(event),
  onDiagnostic: (stage, details) => updates.push({ stage, ...details }) });
await assert.rejects(f.adapter.run({ scope: 'c2c:fixture', text: 'second' }), /CONVERSATION_BUSY/);
await f.started;
const opened = { type: 'webSearch', id: 'web', action: { type: 'openPage', url: 'https://github.com/v2fly?SECRET=1#PRIVATE' } };
await f.notify('item/started', { item: opened });
await f.notify('item/completed', { item: opened });
assert.equal(toolUpdates.at(-1).name, 'web_open_page');
assert.deepEqual(toolUpdates.at(-1).urls, ['https://github.com/v2fly']);
await f.notify('item/started', { item: { type: 'webSearch', id: 'search', action: { type: 'search', query: 'SECRET_QUERY' } } });
await f.notify('item/completed', { item: { type: 'webSearch', id: 'search', results: [{ url: 'https://www.reddit.com/r/test?q=SECRET' }] } });
assert.deepEqual(toolUpdates.at(-1).urls, ['https://www.reddit.com/r/test']);
const mcp = { type: 'mcpToolCall', server: 'video', id: 'read', tool: 'read_webpage',
  arguments: { url: 'https://github.com/v2fly?q=SECRET', ignored: 'SECRET_BODY' } };
await f.notify('item/started', { item: mcp });
await f.notify('item/completed', { item: { ...mcp, result: { content: [] } } });
assert.deepEqual(toolUpdates.at(-1).urls, ['https://github.com/v2fly']);
const openedMcp = { ...mcp, id: 'public-open', tool: 'open_webpage' };
await f.notify('item/started', { item: openedMcp });
await f.notify('item/completed', { item: { ...openedMcp, result: { content: [] } } });
assert.equal(toolUpdates.at(-1).name, 'open_webpage');
assert.deepEqual(toolUpdates.at(-1).urls, ['https://github.com/v2fly']);
assert(!JSON.stringify(toolUpdates).includes('SECRET'));
const contextMcp = { type: 'mcpToolCall', server: 'video', id: 'context-read', tool: 'read_chat_context',
  arguments: { query: 'SECRET_QUERY', target: 'SECRET_ALIAS' } };
await f.notify('item/started', { item: contextMcp });
await f.notify('item/completed', { item: { ...contextMcp, result: { content: [] } } });
assert.equal(toolUpdates.at(-1).name, 'read_chat_context');
for (const tool of ['list_files', 'read_file', 'save_file', 'delete_file']) {
  const note = { type: 'mcpToolCall', server: 'video', id: `note-${tool}`, tool,
    arguments: { area: 'memory', name: 'SECRET_NAME.md', text: 'SECRET_BODY' } };
  await f.notify('item/started', { item: note });
  assert.equal(toolUpdates.at(-1).memoryNote, true);
  // Completion may omit arguments; retain only the fixed classification.
  await f.notify('item/completed', { item: { ...note, arguments: undefined, result: { content: [] } } });
  assert.equal(toolUpdates.at(-1).memoryNote, true);
  await f.notify('item/started', { item: { ...note, id: `file-${tool}`, arguments: { area: 'workspace' } } });
  assert.equal(toolUpdates.at(-1).memoryNote, undefined);
  await f.notify('item/completed', { item: { ...note, id: `file-${tool}`, arguments: undefined } });
  assert.equal(toolUpdates.at(-1).memoryNote, undefined);
}
assert(!JSON.stringify(toolUpdates).includes('SECRET'));
assert(!JSON.stringify(updates).includes('https://'));
await f.notify('error', { willRetry: true, error: { codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 503 } }, message: 'SECRET_BODY' } });
assert.equal(updates.at(-1).stage, 'model_error'); assert.equal(updates.at(-1).agentCode, 'httpConnectionFailed');
assert.equal(updates.at(-1).httpStatus, 503); assert.equal(updates.at(-1).kind, 'retrying');
assert(!JSON.stringify(updates).includes('SECRET_BODY'));
for (const [name, kind, extension] of [['SECRET_NAME.PNG', 'image'], ['SECRET_NAME.gif', 'gif'],
  ['SECRET_NAME.mp4', 'video'], ['SECRET_NAME.mp3', 'audio'], ['SECRET_NAME.txt', 'text'],
  ['SECRET_NAME.xyz', 'binary', 'xyz'], ['SECRET_NAME', 'no_extension']]) {
  const item = { type: 'mcpToolCall', server: 'video', id: `suffix-${kind}`, tool: 'save_file', arguments: { name, text: 'SECRET_BODY' } };
  await f.notify('item/started', { item });
  assert.equal(toolUpdates.at(-1).fileKind, kind);
  await f.notify('item/completed', { item: { ...item, arguments: undefined } });
  assert.equal(toolUpdates.at(-1).fileKind, kind);
  assert.equal(toolUpdates.at(-1).fileExtension, extension);
}
assert(!JSON.stringify(toolUpdates).includes('SECRET'));
assert(!JSON.stringify(updates).includes('fileExtension'));
const localMarkdown = { type: 'mcpToolCall', server: 'video', id: 'local-markdown', tool: 'save_file',
  arguments: { area: 'workspace', name: 'LOCAL.md' } };
await f.notify('item/started', { item: localMarkdown });
assert.equal(toolUpdates.at(-1).memoryNote, undefined); assert.equal(toolUpdates.at(-1).fileKind, 'text');
await f.notify('item/completed', { item: { ...localMarkdown, result: { content: [] } } });
const beforeFinal = toolUpdates.length;
await f.notify('item/started', { item: { type: 'agentMessage', phase: 'final_answer' } });
f.complete(); await running;
assert.equal(toolUpdates.length, beforeFinal); // Structured final output is not a recipient reply.
assert.equal(f.rpc.listenerCount('diagnostic'), 0); assert.equal(f.adapter.runningScopes.size, 0);
const again = f.adapter.run({ scope: 'c2c:fixture', text: 'next' });
await new Promise(resolve => setImmediate(resolve)); f.complete(); await again;

// Background file jobs belong to the conversation: turn cleanup and turn
// cancellation never wait for or cancel them; the job settles afterwards.
for (const cancel of [false, true]) {
  const bridge = await ReplyBridge.open();
  let release, uploaded, ended = 0, accepted = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { uploaded = resolve; });
  const jobs = new FileSends();
  const abort = new AbortController(); const n = fixture(); n.session.bridge = bridge;
  const work = n.adapter.run({ scope: 'c2c:drain-fixture', text: 'fixture', signal: abort.signal,
    onTurnEnd: async () => { ended++; },
    onFileTasks: { list: () => jobs.list(), request: (args, hooks) => jobs.request(args, { ...hooks, send: async (_name, _target, active) => {
      uploaded(); await gate;
      if (!active()) throw new Error('REPLY_TURN_EXPIRED');
      accepted++;
    } }) } });
  work.catch(() => {});
  try {
    await n.started;
    const request_id = randomUUID();
    await callReplyBridge(bridge.path, { turn_id: bridge.active.id, action: 'send_file', operation: 'start',
      request_id, file_name: 'fixture.txt' });
    await started; n.complete();
    if (cancel) abort.abort();
    if (cancel) await assert.rejects(work, /TURN_CANCELLED/);
    else assert.equal((await work).replyAnswerSent, 0); // Accepted after this turn ended.
    assert.equal(ended, 1); assert.equal(bridge.active, null); assert.equal(accepted, 0);
    assert.equal(jobs.list().tasks[0].status, 'sending');
    release(); await jobs.queue.idle;
    assert.equal(accepted, 1); assert.equal(jobs.list().tasks[0].status, 'sent');
  } finally { release(); await bridge.close(); }
}

// Actual adapter snapshots only its current thread before inference starts.
const nativeRoot = await mkdtemp(join(tmpdir(), 'watch-native-adapter-'));
const nativeBridge = await ReplyBridge.open();
try {
  const n = fixture({ codexHome: nativeRoot }); n.session.threadId = randomUUID(); n.session.bridge = nativeBridge;
  const directory = join(nativeRoot, 'generated_images', n.session.threadId);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'previous.png'), Buffer.from([137,80,78,71,13,10,26,10]));
  let publications = 0, imageAccess = true; const nativeDiagnostics = [];
  const work = n.adapter.run({ scope: 'c2c:native', text: 'fixture', onGeneratedImageAccess: async () => { if (!imageAccess) throw new Error('CONTEXT_SOURCE_UNAVAILABLE'); }, onDiagnostic: (stage, details) => nativeDiagnostics.push({ stage, ...details }), onGeneratedImage: async (bytes, check) => {
    await check(); publications++; assert.equal(bytes.length, 8); return { asset_id: 'a'.repeat(32) };
  } });
  await n.started;
  await writeFile(join(directory, 'exec-new.png'), Buffer.from([137,80,78,71,13,10,26,10]));
  const id = nativeBridge.active.id;
  const imported = await callReplyBridge(nativeBridge.path, { action: 'import_generated_images', turn_id: id });
  assert.equal(imported.assets.length, 1); assert.equal(publications, 1);
  assert.equal((await callReplyBridge(nativeBridge.path, { action: 'import_generated_images', turn_id: id })).assets[0].asset_id, 'a'.repeat(32));
  assert.equal(publications, 1);
  imageAccess = false;
  assert.equal((await callReplyBridge(nativeBridge.path, { action: 'import_generated_images', turn_id: id })).code, 'CONTEXT_SOURCE_UNAVAILABLE');
  imageAccess = true;
  await writeFile(join(directory, 'bad.png'), 'PRIVATE_NOT_PIXELS');
  const failedImport = await callReplyBridge(nativeBridge.path, { action: 'import_generated_images', turn_id: id });
  assert.equal(failedImport.code, 'IMAGE_FORMAT_UNSUPPORTED');
  assert.equal(nativeDiagnostics.at(-1).stage, 'generated_image_failed');
  assert(!JSON.stringify(nativeDiagnostics).includes('PRIVATE_NOT_PIXELS'));
  assert(!JSON.stringify(nativeDiagnostics).includes(nativeRoot));
  n.complete(); await work;
  assert.equal((await callReplyBridge(nativeBridge.path, { action: 'import_generated_images', turn_id: id })).code, 'REPLY_TURN_EXPIRED');
} finally { await nativeBridge.close(); await rm(nativeRoot, { recursive: true, force: true }); }

const terminal = fixture(); const failed = terminal.adapter.run({ scope: 'c2c:terminal', text: 'fixture' });
await terminal.started;
terminal.notify('error', { willRetry: false, error: { codexErrorInfo: 'unauthorized', message: 'SECRET_TOKEN' } });
await assert.rejects(failed, error => error.agentCode === 'unauthorized' && !error.message.includes('SECRET'));
assert.equal(terminal.rpc.closed, true);
// One turn may research across multiple lookups without a whole-turn deadline.
mock.timers.enable({ apis: ['Date', 'setTimeout'] });
try {
  const research = fixture(); let settled = false;
  const work = research.adapter.run({ scope: 'c2c:research', text: 'fixture' })
    .finally(() => { settled = true; });
  await research.started;
  for (const id of ['first-source', 'follow-up-source']) {
    research.notify('item/started', { item: { type: 'webSearch', id } });
    mock.timers.tick(3600000);
    research.notify('item/completed', { item: { type: 'webSearch', id } });
    await Promise.resolve();
    assert.equal(settled, false); assert.notEqual(research.rpc.closed, true);
    assert(research.adapter.runningScopes.has('c2c:research'));
  }
  research.complete(); await work; assert(settled);
} finally { mock.timers.reset(); }
const cancelled = fixture(); const aborter = new AbortController();
const cancelledRun = cancelled.adapter.run({ scope: 'c2c:cancelled', text: 'fixture', signal: aborter.signal });
await cancelled.started; aborter.abort();
await assert.rejects(cancelledRun, /TURN_CANCELLED/);
assert.equal(cancelled.adapter.runningScopes.size, 0);
assert.equal(cancelled.rpc.listenerCount('diagnostic'), 0);

const independent = new CodexAdapter(); const scopes = [];
independent.runTurn = async ({ scope }) => { scopes.push(scope); await new Promise(resolve => setImmediate(resolve)); };
await Promise.all(['c2c:first', 'group:second'].map(scope => independent.run({ scope })));
assert.equal(scopes.length, 2); assert.equal(independent.runningScopes.size, 0);

// Live capacity changes preserve admitted work and trim only idle processes.
const limited = new CodexAdapter(); const releases = new Map();
limited.runTurn = async ({ scope }) => new Promise(resolve => releases.set(scope, resolve));
const first = limited.run({ scope: 'c2c:first' }), second = limited.run({ scope: 'group:second' });
assert.equal(limited.runningScopes.size, 2);
await limited.setMaxSessions(1);
await assert.rejects(limited.run({ scope: 'group:third' }), /SESSION_LIMIT_REACHED/);
releases.get('c2c:first')(); await first;
await assert.rejects(limited.run({ scope: 'group:third' }), /SESSION_LIMIT_REACHED/);
releases.get('group:second')(); await second;
limited.runTurn = async () => {};
await limited.run({ scope: 'group:third' });
const pool = new CodexAdapter(); const closedSessions = [];
for (const [scope, active, lastUsed] of [['busy', true, 3], ['old-idle', false, 1], ['new-idle', false, 2]]) {
  pool.sessions.set(scope, { turn: active ? {} : null, lastUsed, rpc: { close: async () => closedSessions.push(scope) } });
}
await pool.setMaxSessions(1);
assert.deepEqual(closedSessions, ['old-idle', 'new-idle']); assert(pool.sessions.has('busy'));
pool.sessions.set('pinned', { rpc: { close: async () => closedSessions.push('pinned') } });
pool.pins.set('pinned', 1); await pool.setMaxSessions(1);
assert(pool.sessions.has('pinned')); // Never evict a reserved operation.
pool.pins.delete('pinned'); await pool.lease('pinned', async () => {});
assert(!pool.sessions.has('pinned')); assert(pool.sessions.has('busy'));
assert.throws(() => pool.setMaxSessions(0), /SESSION_LIMIT_INVALID/);
await pool.setMaxSessions(4); assert.equal(pool.maxSessions, 4); assert(pool.sessions.has('busy'));

assert.equal(agentStderrFailure('ordinary model commentary'), null);
assert.equal(agentStderrFailure('workspace routing discovery failed: PRIVATE_URL').agentCode, 'httpConnectionFailed');
const rpc = new RpcProcess({ command: process.execPath, args: ['-e',
  'process.stderr.write("error sending request for url PRIVATE_SECRET\\n");setInterval(()=>{},1000)'], env: {}, cwd: '/tmp' });
try {
  const [error] = await once(rpc, 'diagnostic');
  assert.equal(error.agentCode, 'httpConnectionFailed'); assert.equal(error.message, 'CODEX_UPSTREAM_ERROR');
  assert(!JSON.stringify(error).includes('PRIVATE_SECRET'));
} finally { await rpc.close(); }
console.log('Offline Codex lifecycle checks passed: same-scope exclusion, retry/terminal error metadata, long-running research, cancellation and bounded stderr classification.');
