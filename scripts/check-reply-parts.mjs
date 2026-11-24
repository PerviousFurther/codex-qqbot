// Offline: temporary assets and fake QQ transport; no models or network access.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replyParts } from '../lib/reply-parts.mjs';
import { ReplyBridge, callReplyBridge } from '../lib/reply-bridge.mjs';
import { resolveReplyMedia } from '../lib/reply-media.mjs';
import { Store } from '../lib/store.mjs';
import { SavedImages } from '../lib/saved-images.mjs';
import { ChatDelivery } from '../lib/chat-delivery.mjs';
import { DeliveryDiagnostics } from '../lib/delivery-errors.mjs';

const id = 'a'.repeat(32);
const media = { type: 'image', asset_id: id };
const before = '  **before**\n'; const after = '\n_after_  ';
assert.deepEqual(replyParts(`${before}![sticker](asset://${id})${after}`), [{ text: before }, { text: '', media }, { text: after }]);
for (const url of ['https://not-in-download-allowlist.example/image(a).gif', '//example.com/picture.jpg']) {
  const remote = `![public](<${url}> "title")`;
  assert.deepEqual(replyParts(remote), [{ text: remote }]);
}
for (const text of [`\`![example](asset://${id})\``, `\\![escaped](asset://${id})`,
  `\`\`\`md\n![](asset://${id})\n\`\`\`\n`, `~~~\n![](asset://${id})\n~~~\n`, 'ordinary **Markdown**']) {
  assert.deepEqual(replyParts(text), [{ text }]);
}
assert.deepEqual(replyParts(`![a](/assets/${id})![b](attachment://audio/${id})`), [
  { text: '', media }, { text: '', media: { type: 'audio', attachment_id: id } },
]);
assert.deepEqual(replyParts(`![a](asset://${id} \"a (title)\")`), [{ text: '', media }]);
assert.deepEqual(replyParts('caption', media), [{ text: 'caption' }, { text: '', media }]);
// Blank lines outside fenced code split paragraphs into separate verbatim messages.
assert.deepEqual(replyParts('第一段\n第二行\n\n  第二段 **粗体**\n \t\n\n第三段\n'), [
  { text: '第一段\n第二行' }, { text: '  第二段 **粗体**' }, { text: '第三段\n' },
]);
assert.deepEqual(replyParts('\n\n只有一段\n\n\n'), [{ text: '只有一段' }]);
assert.deepEqual(replyParts('说明\n\n```js\na();\n\nb();\n```\n\n结尾'), [
  { text: '说明' }, { text: '```js\na();\n\nb();\n```' }, { text: '结尾' },
]);
assert.deepEqual(replyParts('未闭合 `代码\n\n下一段`'), [{ text: '未闭合 `代码' }, { text: '下一段`' }]);
assert.deepEqual(replyParts(`图前\n\n说明![a](asset://${id})图后\n\n结尾`, media), [
  { text: '图前' }, { text: '说明' }, { text: '', media }, { text: '图后' }, { text: '结尾' }, { text: '', media },
]);
for (const path of ['/tmp/private.png', 'file:///data/image.jpg', '../image.png', 'asset://missing']) {
  assert.throws(() => replyParts(`before ![local](${path}) after`), /REPLY_LOCAL_MEDIA_UNAVAILABLE/);
}

const root = await mkdtemp(join(tmpdir(), 'watch-reply-parts-'));
let bridge;
try {
  const scope = 'c2c:fixture'; const store = new Store(root); const savedImages = new SavedImages(store);
  const asset = await savedImages.save(scope, Buffer.from([255, 216, 255, 0]), {
    label: 'fixture', source: { kind: 'public_image', url: 'https://example.com/picture.jpg' }, shareable: true,
  });
  const submissions = []; let uploads = 0;
  const delivery = new ChatDelivery({ onState() {}, assertCanContinue: async () => {}, notifyAdmins: async () => {},
    diagnostics: new DeliveryDiagnostics(),
    transport: async (_target, { text, media }, { beforeCommit, onDispatch }) => {
      if (media) { assert.equal(media.bytes.length, 4); uploads++; }
      await beforeCommit(); onDispatch();
      submissions.push(media ? { type: 'media' } : { type: 'markdown', text });
    },
  });
  bridge = await ReplyBridge.open();
  const binding = bridge.bind({ id: randomUUID(), send: async (text, _target, spec, active) => {
    const resolved = spec ? await resolveReplyMedia(scope, spec, { store, savedImages }, active) : undefined;
    await delivery.send(scope, { text, media: resolved }, { isActive: active });
  } });
  const args = { turn_id: binding.turn.id, part_id: 1, text: `${before}![local](asset://${asset.asset_id})${after}` };
  const sent = await callReplyBridge(bridge.path, args);
  assert.equal(sent.messages_sent, 3); assert.equal(uploads, 1);
  assert.deepEqual(submissions, [{ type: 'markdown', text: before }, { type: 'media' }, { type: 'markdown', text: after }]);
  assert.deepEqual(await callReplyBridge(bridge.path, args), sent); assert.equal(submissions.length, 3);
  assert.equal((await callReplyBridge(bridge.path, { ...args, text: 'conflict' })).code, 'REPLY_PART_CONFLICT');
  const remote = '![](https://not-in-download-allowlist.example/image.gif)';
  await callReplyBridge(bridge.path, { ...args, part_id: 2, text: remote });
  assert.equal(submissions.at(-1).text, remote); assert.equal(uploads, 1);
  await binding.close();

  // Paragraph submessages of one call are spaced by the fixed gap; the first is immediate.
  const times = []; const started = Date.now();
  const paced = bridge.bind({ id: randomUUID(), send: async () => { times.push(Date.now() - started); } });
  assert.equal((await callReplyBridge(bridge.path, { turn_id: paced.turn.id, part_id: 1, text: '一\n\n二\n\n三' })).messages_sent, 3);
  assert.equal(times.length, 3); assert.ok(times[0] < 400);
  for (let i = 1; i < 3; i++) assert.ok(times[i] - times[i - 1] >= 490, `gap ${times[i] - times[i - 1]}`);
  await paced.close();
  // Stopping during the pause sends nothing further.
  let stoppedCalls = 0;
  const stopped = bridge.bind({ id: randomUUID(), send: async () => { stoppedCalls++; } });
  const pending = callReplyBridge(bridge.path, { turn_id: stopped.turn.id, part_id: 1, text: 'a\n\nb' });
  await new Promise(resolve => setTimeout(resolve, 200)); stopped.turn.failed = true;
  assert.equal((await pending).code, 'REPLY_TURN_EXPIRED'); assert.equal(stoppedCalls, 1);
  await stopped.close();

  for (const failure of [new Error('REPLY_DELIVERY_UNKNOWN'), Object.assign(new Error('IMAGE_TOO_LARGE'), { replyNotSubmitted: true })]) {
    let calls = 0;
    const partial = bridge.bind({ id: randomUUID(), send: async () => { if (++calls === 2) throw failure; } });
    const args = { turn_id: partial.turn.id, part_id: 1, text: `before ![](asset://${id}) after` };
    assert.equal((await callReplyBridge(bridge.path, args)).code, failure.message);
    assert.equal(partial.turn.answerSent, 1); assert.equal(partial.turn.failed, true);
    await callReplyBridge(bridge.path, args); assert.equal(calls, 2);
    assert.equal((await callReplyBridge(bridge.path, { ...args, part_id: 2, text: 'no compensation' })).code, 'REPLY_TURN_EXPIRED');
    assert.equal(calls, 2); await partial.close();
  }
  console.log('Offline reply checks passed: ordered paragraph/Markdown/media parts with 500 ms gaps, client-side remote links, scoped assets, code literals, idempotency and partial-failure stop.');
} finally { await bridge?.close(); await rm(root, { recursive: true, force: true }); }
