// Offline synthetic files, temporary state and fake encoder/download transports only.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readdir, symlink, mkdir, link } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../lib/store.mjs';
import { Files } from '../lib/files.mjs';
import { StoredFiles } from '../lib/stored-files.mjs';
import { WorkspaceFiles } from '../lib/workspace-files.mjs';
import { SavedImages } from '../lib/saved-images.mjs';
import { TurnImages } from '../lib/turn-images.mjs';
import { FileMediaEncoder } from '../lib/file-media-encoder.mjs';
import { fileType } from '../lib/file-codecs.mjs';
import { registerFileTools } from '../lib/tools/files.mjs';
import { toolFailure } from '../lib/tools/register.mjs';
import { toolPolicy } from '../lib/tool-policy.mjs';
import { RequestUpdates } from '../lib/request-updates.mjs';
import { resolveReplyMedia } from '../lib/reply-media.mjs';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { MessageMedia } from '../lib/message-media.mjs';
import { ReplyBridge, callReplyBridge } from '../lib/reply-bridge.mjs';
import { createBotMcp } from '../lib/mcp.mjs';
import { MediaTurnHub } from '../lib/media-turn.mjs';
import { FileManagement } from '../lib/file-management.mjs';
import { scopeId } from '../lib/policy.mjs';
import { GeneratedImages } from '../lib/generated-images.mjs';
import { MessageRecords } from '../lib/message-records.mjs';
import { MessageImages } from '../lib/message-images.mjs';
import { snowMessage } from '../lib/snowluma-messages.mjs';
import { SnowLumaFiles } from '../lib/snowluma-files.mjs';
import { ContextAccess } from '../lib/context-access.mjs';
import { FileSends, resolveReplyFile } from '../lib/file-sends.mjs';
import { isQQFileUrl, isQQMediaUrl, redactQQMediaUrls, downloadQQMedia } from '../lib/qq-images.mjs';

const root = await mkdtemp(join(tmpdir(), 'watch-files-')); const store = new Store(root); const scope = 'c2c:fixture';
const png = Buffer.from([137,80,78,71,13,10,26,10,0]); const mp4 = Buffer.from('0000ftypisom0000'); const mp3 = Buffer.from('ID3fixture');
let encodes = 0; let qqChecks = true;
const savedImages = new SavedImages(store);
const records = { attachment: async () => qqChecks ? { url: 'https://gchat.qpic.cn/fixture', kind: 'video', historical: false } : null };
const downloadQQ = async (_url, _limit, { consume }) => consume([mp4]);
const encoder = { encode: async (_path, { format }) => { encodes++; return { duration: 2, stream: [format === 'audio' ? mp3 : format === 'gif' ? Buffer.from('GIF89afixture') : mp4] }; } };
const files = new Files({ scope, store, records, savedImages, encoder, downloadQQ }); const workspace = files.workspace;
try {
  await store.write(join(root, 'chat-access.json'), { publicPrivateChat: true });
  // Native output import: actual scoped bytes, real IPC and existing consumers.
  const home = join(root, 'isolated-codex'), thread = randomUUID();
  const nativeDir = join(home, 'generated_images', thread);
  await mkdir(nativeDir, { recursive: true });
  await writeFile(join(nativeDir, 'old.png'), png);
  const generatedNative = await GeneratedImages.begin(home, thread, async (bytes, check) => {
    await check(); return savedImages.save(scope, bytes, { source: { kind: 'generated_image' }, shareable: false });
  });
  await mkdir(join(home, 'generated_images', randomUUID()), { recursive: true });
  await writeFile(join(nativeDir, 'exec-new.png'), png);
  const nativeBridge = await ReplyBridge.open();
  const nativeTurn = nativeBridge.bind({ id: randomUUID(), generatedImages: (check, signal) => generatedNative.import(check, signal),
    send: async (_text, _target, media) => {
      assert.deepEqual((await resolveReplyMedia(scope, media, { store, savedImages }, () => true)).bytes, png);
    } });
  try {
    const tools = new Map();
    registerFileTools((name, description, schema, run) => tools.set(name, { schema: z.object(schema), run }),
      { scope, store, savedImages, eventSocket: nativeBridge.path });
    const args = { area: 'assets', turn_id: nativeTurn.turn.id, query: '' };
    const imported = (await tools.get('list_files').run(args))[0].single().files;
    assert.equal(imported.length, 1); assert.equal(imported[0].source.kind, 'generated_image');
    const assetId = imported[0].asset_id;
    assert.equal((await tools.get('list_files').run(args))[0].single().files[0].asset_id, assetId);
    assert.deepEqual((await files.read(assetId, 'assets'))[1].single().bytes, png);
    await files.save({ name: 'native-copy.png', asset_id: assetId, format: 'original' });
    assert.deepEqual((await resolveReplyFile(scope, 'native-copy.png', store, () => true)).bytes, png);
    await assert.rejects(resolveReplyMedia(scope, { type: 'image', asset_id: assetId }, { store, savedImages }, () => true,
      { crossConversation: true }), /CROSS_CONVERSATION_ASSET_DISABLED/);
    assert.equal((await callReplyBridge(nativeBridge.path, { turn_id: nativeTurn.turn.id, 
      media: { type: 'image', asset_id: assetId } })).sent, true);
    assert.equal((await callReplyBridge(nativeBridge.path, { turn_id: randomUUID(), action: 'import_generated_images' })).code, 'REPLY_TURN_EXPIRED');
    await nativeTurn.close();
    assert.equal((await callReplyBridge(nativeBridge.path, { turn_id: args.turn_id, action: 'import_generated_images' })).code, 'REPLY_TURN_EXPIRED');
    // A later turn does not reimport old native files, even after an asset clear.
    await savedImages.clear(scope);
    const later = await GeneratedImages.begin(home, thread, () => assert.fail('old native output imported'));
    assert.deepEqual(await later.import(async () => {}), { assets: [] });
    // Neither links, invalid bytes nor oversized output can become assets.
    for (const [kind, write] of [
      ['link', path => symlink(join(nativeDir, 'old.png'), path)],
      ['hardlink', path => link(join(nativeDir, 'old.png'), path)],
      ['invalid', path => writeFile(path, 'not pixels')],
      ['oversize', path => writeFile(path, Buffer.alloc(16 * 1024 * 1024 + 1))],
    ]) {
      const fixtureDir = join(home, 'generated_images', randomUUID());
      await mkdir(fixtureDir); const guard = await GeneratedImages.begin(home, fixtureDir.split('/').at(-1), () => assert.fail(kind));
      await write(join(fixtureDir, 'output.png'));
      await assert.rejects(guard.import(async () => {}));
    }
    const cancelled = new AbortController(); cancelled.abort();
    await assert.rejects(generatedNative.import(async () => {}, cancelled.signal));
  } finally { await nativeTurn.close(); await nativeBridge.close(); }

  // Received file segments preserve private native keys and HTTPS file CDNs.
  const receivedImages = new MessageImages(store), receivedRecords = new MessageRecords(store, receivedImages);
  const fileBridge = await ReplyBridge.open();
  const account = '123456', peerScope = 'group:sl~123456~777777';
  await store.write(join(root, 'groups', scopeId(peerScope) + '.json'), { allowed: true, listen: true });
  const nativeMessage = await snowMessage({ post_type: 'message', message_type: 'group', self_id: 123456,
    user_id: 654321, group_id: 777777, message_id: 45, time: Date.now() / 1000,
    message: [{ type: 'file', data: { file: 'received.mp3', file_id: 'PRIVATE_FILE_ID', file_hash: 'PRIVATE_FILE_HASH', size: mp3.length } }] }, account);
  try {
    const record = await receivedRecords.capture(peerScope, nativeMessage, null, true);
    const attachmentId = record.components[0].id;
    assert(!JSON.stringify(record).includes('PRIVATE_FILE')); assert.equal(record.components[0].saveTool, 'save_file');
    assert.equal((await receivedRecords.fileReference(peerScope, attachmentId)).nativeFile.id, 'PRIVATE_FILE_ID');
    let acquisitions = 0, revoked = false;
    const channel = { account, ready: true, accepting: true, generation: 1, controller: { messageRecords: receivedRecords },
      client: { getGroupFileUrl: async (recipient, id) => {
        acquisitions++; assert.equal(recipient, 777777); assert.equal(id, 'PRIVATE_FILE_ID');
        return { url: 'https://gzc-download.ftn.qq.com/ftn_handler/PRIVATE_TOKEN/?fname=file' };
      } } };
    const fileOwner = new SnowLumaFiles(channel);
    const receivedJobs = new FileSends();
    const fileTurn = fileBridge.bind({ id: randomUUID(), chatContext: async (args, signal) => {
      assert.equal(args.operation, 'file_url');
      return fileOwner.url(peerScope, args.message_id, async () => { if (revoked) throw new Error('GROUP_MESSAGES_DISABLED'); }, signal);
    }, files: { list: () => receivedJobs.list(), request: (args, hooks) => receivedJobs.request(args, { ...hooks, send: async name => {
      assert.deepEqual((await resolveReplyFile(peerScope, name, store, () => true)).bytes, mp3);
    } }) } });
    try {
      const incomingFiles = new Files({ scope: peerScope, store, records: receivedRecords,
        contextAccess: new ContextAccess({ scope: peerScope, store, eventSocket: fileBridge.path }),
        downloadQQ: async (url, max, { consume }) => {
          assert(isQQFileUrl(url)); assert.equal(max, 64 * 1024 * 1024); return consume([mp3]);
        } });
      await incomingFiles.save({ attachment_id: attachmentId, name: 'received.mp3', format: 'original', turn_id: fileTurn.turn.id });
      assert.equal(acquisitions, 1);
      assert.deepEqual((await incomingFiles.workspace.load('received.mp3')).bytes, mp3);
      const jobId = randomUUID();
      const start = await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'start', turn_id: fileTurn.turn.id,
        request_id: jobId, file_name: 'received.mp3' });
      assert(start.ok); await receivedJobs.queue.idle;
      assert.equal((await callReplyBridge(fileBridge.path, { action: 'send_file', operation: 'status', turn_id: fileTurn.turn.id, request_id: jobId })).status, 'sent');
      await assert.rejects(resolveReplyFile(peerScope, 'received.mp3', store, () => true, true), /CROSS_CONVERSATION_ASSET_DISABLED/);
      revoked = true;
      await assert.rejects(incomingFiles.save({ attachment_id: attachmentId, name: 'revoked.mp3', turn_id: fileTurn.turn.id }), /GROUP_MESSAGES_DISABLED/);
      assert.equal(acquisitions, 1); revoked = false;
      channel.client.getGroupFileUrl = async () => { channel.generation++; return { url: 'https://gzc-download.ftn.qq.com/file' }; };
      await assert.rejects(fileOwner.url(peerScope, attachmentId, async () => {}), /SNOWLUMA_CONNECTION_UNAVAILABLE/);
      channel.client.getGroupFileUrl = async () => ({ url: 'http://tj-download.ftn.qq.com:8080/ftn_handler/file' });
      assert.equal((await fileOwner.url(peerScope, attachmentId, async () => {})).url, 'http://tj-download.ftn.qq.com:8080/ftn_handler/file');
      channel.client.getGroupFileUrl = async () => ({ url: 'file:///etc/passwd' });
      await assert.rejects(fileOwner.url(peerScope, attachmentId, async () => {}), /FILE_URL_UNSUPPORTED/);
      channel.client.getGroupFileUrl = async () => ({ url: 'http://127.0.0.1/file' });
      await assert.rejects(fileOwner.url(peerScope, attachmentId, async () => {}), /FILE_URL_UNSUPPORTED/);
      await receivedRecords.removeAttachment(peerScope, attachmentId);
      assert.equal(await receivedRecords.fileReference(peerScope, attachmentId), null);
    } finally { await fileTurn.close(); }
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async (url, options) => {
        assert.equal(url.hostname, 'gzc-download.ftn.qq.com'); assert.equal(options.redirect, 'manual');
        return new Response(mp3, { headers: { 'content-length': String(mp3.length) } });
      };
      assert.deepEqual(await downloadQQMedia('https://gzc-download.ftn.qq.com/file', 64 * 1024 * 1024), mp3);
      // Redirects are never followed and are distinguishable from expiry; only the bounded status is kept.
      globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private' } });
      await assert.rejects(downloadQQMedia('https://gzc-download.ftn.qq.com/file'), error => error.message === 'IMAGE_REDIRECT_REJECTED' && error.httpStatus === 302);
      globalThis.fetch = async () => new Response('PRIVATE_BODY', { status: 403 });
      await assert.rejects(downloadQQMedia('https://gzc-download.ftn.qq.com/file'), error => error.message === 'IMAGE_UNAVAILABLE_OR_EXPIRED' && error.httpStatus === 403);
      const failure = toolFailure(Object.assign(new Error('IMAGE_REDIRECT_REJECTED'), { httpStatus: 302 })).content[0].single();
      assert.deepEqual([failure.code, failure.http_status], ['IMAGE_REDIRECT_REJECTED', 302]);
      assert.equal(toolFailure(Object.assign(new Error('OTHER_FAILURE'), { httpStatus: 302 })).content[0].single().http_status, undefined);
    } finally { globalThis.fetch = originalFetch; }
    assert(!isQQMediaUrl('https://gzc-download.ftn.qq.com/file'));
    for (const url of ['http://gzc-download.ftn.qq.com/file', 'https://tj-download.ftn.qq.com:444/file', 'https://119.147.15.10/ftn_handler/file']) {
      assert(isQQFileUrl(url));
    }
    for (const url of ['file:///etc/passwd', 'https://user:secret@gzc-download.ftn.qq.com/file',
      'https://localhost/file', 'https://127.0.0.1/file', 'http://192.168.1.1/file', 'http://[::1]/file']) {
      assert(!isQQFileUrl(url)); await assert.rejects(downloadQQMedia(url), /IMAGE_HOST_UNSUPPORTED/);
    }
    assert(!redactQQMediaUrls('https://gzc-download.ftn.qq.com/private?token=secret').includes('secret'));
  } finally { await fileBridge.close(); await receivedRecords.close(); await receivedImages.close(); }
  await new WorkspaceFiles(store, scope).write('old.md', 'legacy');
  assert.equal(await workspace.readText('old.md'), 'legacy');
  const unicode = Buffer.from('字😀\nsecond');
  await workspace.save('split.txt', [unicode.subarray(0, 5), unicode.subarray(5)]);
  assert.equal(await workspace.readText('split.txt'), '字😀\nsecond');
  assert.equal((await files.read('split.txt', 'workspace', 2, 1))[0].single().content, 'second');
  await assert.rejects(workspace.save('split.txt', [Buffer.from('replacement')]), /WORKSPACE_FILE_EXISTS/);
  await assert.rejects(workspace.save('split.txt', [Buffer.from([255])], { overwrite: true }), /FILE_UTF8_REQUIRED/);
  await assert.rejects(workspace.save('split.txt', [Buffer.alloc(65537)], { overwrite: true }), /FILE_TOO_LARGE/);
  assert.equal(await workspace.readText('split.txt'), '字😀\nsecond');
  await files.save({ name: 'note.md', text: 'local' });
  // A shared alias must never fall through to a current-chat attachment when
  // the standalone owner has no active cross-chat authorization channel.
  await assert.rejects(files.save({ name: 'denied.mp4', attachment_id: '1'.repeat(32),
    context_chat: `chat:${randomUUID()}`, turn_id: randomUUID() }), /CONTEXT_TARGET_UNAVAILABLE/);
  await files.save({ area: 'memory', name: 'public.md', text: 'public note' });
  await assert.rejects(files.save({ area: 'memory', name: 'private.md', attachment_id: '1'.repeat(32) }), /MEMORY_GENERATED/);
  await assert.rejects(files.save({ name: '../escape', text: 'x' }), /WORKSPACE_NAME_INVALID/);
  await assert.rejects(files.save({ name: 'fake.png', text: 'not pixels' }), /FILE_TEXT_REQUIRED/);
  await assert.rejects(workspace.save('fake.png', [Buffer.from('not pixels')]), /IMAGE_FORMAT_UNSUPPORTED/);
  assert.equal(fileType('file.constructor').kind, 'binary');
  const before = await readdir(await workspace.directory());
  const cancellation = new AbortController();
  await assert.rejects(workspace.save('cancel.bin', (async function* () { yield Buffer.from('a'); cancellation.abort(); yield Buffer.from('b'); })(), { signal: cancellation.signal }));
  assert.deepEqual(await readdir(await workspace.directory()), before);
  const results = await Promise.allSettled([new StoredFiles(store, scope).save('race.txt', [Buffer.from('a')]), new StoredFiles(store, scope).save('race.txt', [Buffer.from('b')])]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await workspace.list()).files.filter(f => f.name === 'race.txt').length, 1);
  await files.save({ name: 'qq.mp4', attachment_id: '1'.repeat(32) }); assert.equal(encodes, 0);
  assert.deepEqual((await workspace.load('qq.mp4')).bytes, mp4);
  await assert.rejects(files.save({ name: 'ambiguous.mp4', attachment_id: '1'.repeat(32), bitrate_kbps: 300 }), /FILE_ENCODING_OPTIONS_INVALID/);
  await files.save({ name: 'qq-compressed.mp4', attachment_id: '1'.repeat(32), format: 'video', bitrate_kbps: 300 }); assert.equal(encodes, 1);
  await files.save({ name: 'speech.mp3', attachment_id: '1'.repeat(32), format: 'audio' }); assert.equal(encodes, 2);
  await files.save({ name: 'qq-explicit.mp4', attachment_id: '1'.repeat(32), format: 'video' }); assert.equal(encodes, 3);
  const publicFiles = new Files({ scope, store, encoder, downloadPublic: async (_url, { consume }) => ({ value: await consume([mp4.subarray(0, 5), mp4.subarray(5)], { url: 'https://github.com/fixture.mp4' }) }) });
  const originalSave = await publicFiles.save({ name: 'public.mp4', url: 'https://github.com/fixture.mp4' });
  assert.equal(encodes, 3); assert.equal(originalSave.preserved, true); assert.equal(originalSave.format, 'original');
  assert.deepEqual((await workspace.load('public.mp4')).bytes, mp4);
  await publicFiles.save({ name: 'public-converted.mp4', url: 'https://github.com/fixture.mp4', format: 'video' });
  assert.equal(encodes, 4);
  assert.equal((await files.read('qq.mp4'))[0].single().kind, 'video');
  const asset = await savedImages.save(scope, png, { label: 'public pixels', source: { kind: 'public_image' }, shareable: true });
  await files.save({ name: 'saved.png', asset_id: asset.asset_id });
  assert.equal((await files.read('saved.png'))[1].single().bytes.length, png.length);
  assert.equal((await resolveReplyMedia(scope, { type: 'image', file_name: 'saved.png' }, { store }, () => true, { crossConversation: true })).bytes.length, png.length);
  const privateFiles = new Files({ scope, store, messageImages: { load: async () => ({ bytes: png,
    source: { kind: 'qq_private_image', historical: false }, assertAccess: async () => {} }) } });
  await privateFiles.save({ name: 'private.png', image_id: '2'.repeat(32), label: 'private fixture' });
  await assert.rejects(resolveReplyMedia(scope, { type: 'image', file_name: 'private.png' }, { store }, () => true, { crossConversation: true }), /CROSS_CONVERSATION_ASSET_DISABLED/);
  await files.save({ name: 'chat.mp4', attachment_id: '1'.repeat(32), format: 'original' });
  const snap = await workspace.load('chat.mp4');
  await workspace.removeFile('chat.mp4', snap.sha256); await assert.rejects(snap.assertAccess());
  await assert.rejects(new StoredFiles(store, 'c2c:other').load('saved.png'));
  const dir = await workspace.directory(); await symlink('/tmp', join(dir, 'link.txt'));
  await assert.rejects(workspace.save('link.txt', [Buffer.from('no')], { overwrite: true }), /WORKSPACE_REGULAR_FILE_REQUIRED/);
  let endTurn;
  const staged = new TurnImages({ savedImages, eventSocket: 'fake', watch: async (_path, _id, cleanup) => {
    endTurn = cleanup; return { check: async () => {}, assertActive() {}, close: cleanup };
  } });
  const transient = await staged.save(scope, png, { turnId: 'fixture-turn', source: { kind: 'webpage_screenshot' } });
  assert(transient.temporary); await files.save({ name: 'keep.png', asset_id: transient.asset_id });
  await endTurn(); await assert.rejects(savedImages.get(scope, transient.asset_id), /NOT_RETAINED/);
  assert.equal((await workspace.load('keep.png')).bytes.length, png.length); await staged.close();
  const bridge = await ReplyBridge.open(); const delivered = [];
  const binding = bridge.bind({ id: randomUUID(), mediaEvent() {}, send: async (text, target, media) => { delivered.push({ text, target, media }); } });
  const hub = new MediaTurnHub(); const watch = hub.watch.bind(hub);
  const realStages = new TurnImages({ savedImages, eventSocket: bridge.path, watch });
  try {
    const part = { turn_id: binding.turn.id, media: { type: 'image', file_name: 'saved.png' } };
    assert((await callReplyBridge(bridge.path, part)).ok);
    assert.equal(delivered.length, 1); assert.equal(delivered[0].media.file_name, 'saved.png');
    const image = await realStages.save(scope, png, { turnId: binding.turn.id, source: { kind: 'webpage_screenshot' } });
    const released = await watch(bridge.path, binding.turn.id, async () => {});
    await released.close(); await realStages.ensure(scope, binding.turn.id);
    let otherCleaned = false;
    const otherOwner = await watch(bridge.path, binding.turn.id, async () => { otherCleaned = true; });
    await store.write(join(root, 'chat-access.json'), { publicPrivateChat: false });
    await binding.close();
    await store.write(join(root, 'chat-access.json'), { publicPrivateChat: true });
    await assert.rejects(savedImages.get(scope, image.asset_id), /NOT_RETAINED/);
    assert(otherCleaned); await otherOwner.close();
  } finally { await realStages.close(); await bridge.close(); }
  const reader = new MessageMedia({ scope, store, eventSocket: 'fake', watch: async () => ({ check: async () => {}, assertActive() {}, notify: async () => {}, close: async () => {} }),
    decoder: { open: async () => ({ metadata: { durationSeconds: 2 }, stream: async function* () {}, close: async () => {} }) } });
  try {
    const result = await reader.read({ turn_id: 'fixture', file_name: 'qq.mp4' });
    const id = result[0].single().media_id;
    await reader.sessions.get(id).queries.values().next().value.task;
    assert.equal((await reader.read({ turn_id: 'fixture', media_id: id }))[0].single().status, 'ready');
  } finally { await reader.close(); }
  const mcp = createBotMcp({ scope, store, browser: { close: async () => {} } });
  try {
    assert(mcp.server._registeredTools.save_file); assert(mcp.server._registeredTools.read_file);
    assert(!mcp.server._registeredTools.save_image); assert(!mcp.server._registeredTools.read_workspace_file);
  } finally { await mcp.close(); }
  const tools = new Map(); registerFileTools((name, description, schema, run) => tools.set(name, { schema: z.object(schema), run }), { scope, store, savedImages });
  assert.deepEqual([...tools.keys()], ['list_files', 'read_file', 'save_file', 'delete_file']);
  assert(!tools.get('read_file').schema.safeParse({ area: 'project', name: 'x' }).success);
  const found = await tools.get('list_files').run({ area: 'workspace', query: 'PRIVATE FIXTURE' });
  assert.deepEqual(found[0].single().files.map(file => file.name), ['private.png']);
  const operator = { store, admins: ['fixture'] }; const management = new FileManagement(operator);
  const viewCommand = `/files current view ${scopeId('keep.png')}`;
  const view = await management.handle(scope, viewCommand);
  const opening = view.buttons.rows.flat().find(button => button.label === '在私聊打开').command;
  const opened = await management.handle(scope, opening);
  assert.equal(opened.media.bytes.length, png.length); await opened.media.assertAccess();
  operator.admins = []; await assert.rejects(opened.media.assertAccess(), /ADMIN_ACCESS_REVOKED/); operator.admins = ['fixture'];
  const deletion = await management.handle(scope, view.buttons.rows.flat().find(button => button.label === '删除文件').command);
  assert((await management.handle(scope, deletion.buttons.rows.flat().find(button => button.label === '确认删除').command)).text.includes('已删除'));
  await assert.rejects(workspace.load('keep.png'));
  const hints = []; const updates = new RequestUpdates({ toolMonitor: true }, async value => hints.push(value));
  for (const name of tools.keys()) { assert(Object.hasOwn(toolPolicy(), name)); updates.update({ kind: 'tool', name }); updates.update({ kind: 'tool-result', name, status: 'completed', elapsedMs: 1 }); }
  await updates.close(); assert.equal(hints.length, 8);
  assert.equal(tools.get('save_file').schema.parse({ name: 'default.mp4', url: 'https://github.com/fixture' }).format, 'original');
  const input = join(root, 'synthetic-input'); await writeFile(input, mp4);
  let duration = 2; let starts = 0; let stopped = 0; let args;
  const native = new FileMediaEncoder({ run: async () => Buffer.from(JSON.stringify({ format: { duration }, streams: [{ codec_type: 'video', width: 16, height: 16, bit_rate: 400000 }, { codec_type: 'audio' }] })),
    stream: (_command, argv) => { starts++; args = argv; return { output: [mp4], check: async () => {}, close: async () => { stopped++; } }; } });
  const encoded = await native.encode(input, { format: 'video' }); assert.equal(starts, 0);
  for await (const _ of encoded.stream) {} assert.equal(starts, 1); assert.equal(stopped, 1); assert(args.includes('400k'));
  duration = 16; await assert.rejects(native.encode(input, { format: 'gif' }), /FILE_GIF_DURATION_LIMIT/); assert.equal(starts, 1);
  console.log('Offline file checks passed: streamed validation, atomic overwrite/cancellation/concurrent creation, scope guards, QQ preservation/conversion, temporary browser assets, saved media sends, schema/policy/feedback and synthetic encoder limits.');
} finally { await rm(root, { recursive: true, force: true }); }
