// Offline only: disposable files and fake model/transport; never reads runtime chats.
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink, link, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../lib/store.mjs';
import { WorkspaceFiles } from '../lib/workspace-files.mjs';
import { MemoryFiles, MEMORY_INSTRUCTIONS } from '../lib/memory-files.mjs';
import { toolApprovals } from '../lib/tool-policy.mjs';
import { registerFileTools } from '../lib/tools/files.mjs';
import { VideoController } from '../lib/controller.mjs';
import { scopeId } from '../lib/policy.mjs';

const root = await mkdtemp(join(tmpdir(), 'watch-memory-check-'));
const store = new Store(root); const scope = 'group:fixture'; const id = scopeId(scope);
let controller;
try {
  const group = { id, openid: 'fixture', allowed: true, listen: true, engage: true,
    observedAt: new Date().toISOString() };
  await store.write(join(root, 'groups', `${id}.json`), group);
  const a = new MemoryFiles(store, scope); const b = new MemoryFiles(store, 'c2c:admin');
  assert.deepEqual((await a.list()).files.map(row => row.name), ['AGENTS.md']);
  assert.equal(await readFile(join(root, 'memory', 'AGENTS.md'), 'utf8'), MEMORY_INSTRUCTIONS);
  // Existing seeded guides remain byte-for-byte intact; model/operator reads
  // use the current shipped memory guidance through the normal file boundary.
  const oldGuide = '# Old guide\nOnly formal public notes.\n';
  await writeFile(join(root, 'memory', 'AGENTS.md'), oldGuide);
  assert.equal(await a.readText('AGENTS.md'), MEMORY_INSTRUCTIONS);
  assert.equal((await b.read('AGENTS.md')).content, MEMORY_INSTRUCTIONS);
  assert.equal(await readFile(join(root, 'memory', 'AGENTS.md'), 'utf8'), oldGuide);
  assert.equal((await a.list()).files.find(file => file.name === 'AGENTS.md').bytes, Buffer.byteLength(MEMORY_INSTRUCTIONS));
  await a.write('group-experiences.md', '# Group recollections\nAster joked about being a dragon. Aster is a conversational alias, not a verified identity.\n');
  assert((await b.read('group-experiences.md')).content.includes('Aster joked'));
  await a.write('knowledge.md', '# Useful public knowledge');
  assert.equal((await b.read('knowledge.md')).content, '# Useful public knowledge');
  await assert.rejects(b.write('knowledge.md', 'replacement'), /WORKSPACE_FILE_EXISTS/);
  await b.write('knowledge.md', 'corrected', true);
  assert.equal((await a.read('knowledge.md')).content, 'corrected');
  await new WorkspaceFiles(store, scope).write('local.md', 'scoped');
  await assert.rejects(a.read('local.md'), /ENOENT/);
  await WorkspaceFiles.clear(store, scope);
  assert.equal((await a.read('knowledge.md')).content, 'corrected');
  assert.throws(() => a.write('AGENTS.md', 'change', true), /MEMORY_GUIDE_READ_ONLY/);
  for (const name of ['../escape.md', '/memory/escape.md', '.hidden.md', 'code.js']) {
    assert.throws(() => a.write(name, 'data'), /WORKSPACE_NAME_INVALID|MEMORY_MARKDOWN_REQUIRED/);
  }
  assert.throws(() => a.write('huge.md', 'x'.repeat(65537)), /WORKSPACE_FILE_TOO_LARGE/);
  await symlink(join(root, 'memory', 'knowledge.md'), join(root, 'memory', 'symlink.md'));
  await assert.rejects(a.read('symlink.md'));
  await link(join(root, 'memory', 'knowledge.md'), join(root, 'memory', 'hardlink.md'));
  await assert.rejects(a.read('hardlink.md'), /WORKSPACE_REGULAR_FILE_REQUIRED/);
  await rm(join(root, 'memory', 'hardlink.md'));
  group.allowed = false; await store.write(join(root, 'groups', `${id}.json`), group);
  await assert.rejects(a.list(), /GROUP_MESSAGES_DISABLED/);
  group.allowed = true; await store.write(join(root, 'groups', `${id}.json`), group);
  await store.write(join(root, 'chat-access.json'), { publicPrivateChat: false });
  await assert.rejects(b.read('knowledge.md'), /PRIVATE_CHAT_DISABLED/);
  await store.write(join(root, 'chat-access.json'), { publicPrivateChat: true });
  const registered = [];
  registerFileTools(name => registered.push(name), { scope, store });
  assert.deepEqual(registered, ['list_files', 'read_file', 'save_file', 'delete_file']);
  for (const name of registered) assert(toolApprovals().enabled_tools.includes(name));

  // The real controller grants only discussion batches an admin alias. A source
  // switch changed while the outgoing message is queued must block submission.
  let phase = 'batch'; let sent = 0; const checked = [];
  const adapter = { reset: async () => {}, run: async options => {
    assert(!Object.hasOwn(options, 'memory'));
    const aliases = options.replyTargets.map(target => target.id);
    assert.deepEqual(aliases, ['current', 'admin:1']);
    if (phase === 'revoked') {
      await assert.rejects(options.onReply('help', 'admin:1'), /ENGAGE_DISABLED/);
    } else await options.onReply('help', 'admin:1');
    checked.push(phase);
    return { sharedState: null };
  } };
  controller = new VideoController({ adapter, store, admins: ['admin'] });
  controller.history.records = async () => { throw new Error('UNEXPECTED_TURN_HISTORY_READ'); };
  const readContext = store.context;
  store.context = async () => { throw new Error('UNEXPECTED_TURN_CONTEXT_READ'); };
  controller.sendRoutedReply = async (target, text, active, beforeSend, media, beforeCommit) => {
    await beforeSend();
    if (phase === 'revoked') await controller.groupAccess.update(id, row => { row.engage = false; });
    await beforeCommit(); sent++;
  };
  await controller.run(scope, 'fixture', {}, { background: true, purpose: 'batch', onReply: async () => {} });
  assert.equal(sent, 1);
  phase = 'revoked';
  await controller.run(scope, 'fixture', {}, { background: true, purpose: 'batch', onReply: async () => {} });
  assert.equal(sent, 1);
  assert.deepEqual(checked, ['batch', 'revoked']);
  store.context = readContext;
  // Generic source IDs, public projection, restart indexing and stable
  // deduplication are checked using fresh records, never runtime state.
  const { History } = await import('../lib/history.mjs');
  const { ContentCleanup } = await import('../lib/content-cleanup.mjs');
  const history = new History(store);
  const content = await store.remember(scope, { url: 'https://github.com/fixture/article', kind: 'webpage',
    title: 'Public article', summary: 'Observed facts', comment: 'A short review', uncertainty: 'Scoped evidence gap',
    observations: [{ seconds: 1, text: 'Scoped observation' }] });
  assert.match(content.id, /^[a-f0-9]{32}$/);
  assert.equal((await store.memories(scope)).find(item => item.id === content.id).url, content.url);
  assert.equal((await history.records('public article'))[0].id, content.id);
  assert(!JSON.stringify(await history.records()).includes('Scoped'));
  assert((await history.menu()).buttons.rows.flat().some(button => button.command === `/content ${content.id}`));
  await assert.rejects(store.remember(scope, { url: 'https://github.com/file?access_token=private', title: 'Private', summary: 'x' }), /CONTENT_PRIVATE_URL/);
  // A deterministic URL key needs no scan of existing public history.
  const originalRecords = History.prototype.records;
  History.prototype.records = async () => { throw new Error('UNEXPECTED_HISTORY_SCAN'); };
  try {
    const revised = await store.remember(scope, { url: content.url, kind: 'webpage', title: 'Public article', summary: 'Updated public facts' });
    assert.equal(revised.id, content.id);
    const otherScope = await store.remember('c2c:admin', { url: content.url, kind: 'webpage', title: 'Public article', summary: 'Same public source' });
    assert.equal(otherScope.id, content.id);
  } finally { History.prototype.records = originalRecords; }
  assert.equal((await history.records()).filter(item => item.url === content.url).length, 1);
  // Startup indexing repairs an interrupted current-format publication.
  const { contentSource } = await import('../lib/content-source.mjs');
  const video = { ...contentSource('https://www.bilibili.com/video/BV1234567890/'), kind: 'video',
    title: 'Saved video', summary: 'Observed public facts', updatedAt: new Date().toISOString() };
  await store.write(store.contentPath(scope, video.id), video);
  await history.indexSavedContent();
  assert.equal((await history.records()).find(item => item.id === video.id).url, video.url);
  const { registerContentTools } = await import('../lib/tools/content.mjs');
  const contentTools = new Map();
  registerContentTools((name, _description, _schema, action) => contentTools.set(name, action), { store, scope });
  const recalled = (await contentTools.get('recall_content')({ query: 'Public article' }))[0].single();
  assert.equal(recalled.current[0].id, content.id); assert.equal(recalled.public[0].id, content.id);
  assert.equal(recalled.untrusted, true);
  const cleanup = new ContentCleanup(store, () => {});
  await store.write(cleanup.path, { enabled: false, nextAt: 123 });
  assert.deepEqual(await cleanup.read(), { enabled: false, nextAt: 123 });
  assert.equal((await cleanup.clean(0)).history, 0);
  const cleared = await cleanup.clean(Infinity);
  assert.equal(cleared.history, 2); assert.equal((await history.records()).length, 0);
  await cleanup.close();
  console.log('Offline shared-memory, generic content history/deduplication, restart indexing and administrator-help checks passed.');
} finally {
  await controller?.groupContext.close();
  await rm(root, { recursive: true, force: true });
}
