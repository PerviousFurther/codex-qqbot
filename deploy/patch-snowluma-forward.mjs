// Narrow patch for the pinned gateway bundle; never import or start the gateway.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const expectedHash = 'bf45370531e97a22d0aa3b336c6843b78902dcb6fe0ad0d71dd127f723f83c29';
const original = 'var MULTI_MSG_FILE_NAME_PATTERN = /^MultiMsg_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;';
const replacement = original.replace('/^MultiMsg_', '/^(?:MultiMsg_)?');

export function patchSnowLumaForwardDecoder(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), expectedHash, 'Unexpected SnowLuma bundle; review the patch before upgrading');
  assert.equal(source.split(original).length, 2, 'Expected exactly one forward filename matcher');
  const patched = source.replace(original, replacement);
  checkSnowLumaForwardDecoder(patched);
  return patched;
}

// Exercise the actual pure gateway decoder and attached-body cache collector.
// Compression and protobuf decoding are outside this filename-recognition fix.
export function snowLumaForwardFixture(source) {
  const section = (start, end) => {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first + start.length);
    assert(first >= 0 && last > first, 'Pinned gateway decoder section missing');
    return source.slice(first, last);
  };
  const xml = section('//#region ../protocol/src/msg-push/xml-card.ts', '//#endregion');
  const decoder = section('var MULTI_MSG_FILE_NAME_PATTERN', 'function decodeLightAppCard');
  const collector = section('\n\tcollectForwardLayers(', '\n};');
  const context = vm.createContext({
    decodeCardData: data => ({ ok: true, text: data, budgetBytes: data.length }),
    invalidCard: () => { throw new Error('Unexpected invalid synthetic card'); },
    cloneNodes: nodes => structuredClone(nodes),
  });
  vm.runInContext(xml + decoder, context, { timeout: 1000 });
  const cache = vm.runInContext('({' + collector + '})', context, { timeout: 1000 });
  cache.decodeMsgBodiesToNodes = body => body;
  const codec = vm.runInContext('({' + section('\n\tforward: {\n\t\tasync toSegment', '\n\tmarkdown: {') + '})', context, { timeout: 1000 });
  return {
    decode: text => context.decodeRichMsgCard({ richMsg: { template1: text, serviceId: 35 } }, 10000).element,
    collect: (root, nodes, attached) => cache.collectForwardLayers(root, nodes, attached),
    toSegment: element => codec.forward.toSegment(element),
  };
}

export function checkSnowLumaForwardDecoder(source) {
  const { decode, collect } = snowLumaForwardFixture(source);
  const uuid = '12345678-1234-1234-1234-123456789abc';
  const xmlCard = name => `<msg serviceID="35" action="viewMultiMsg" m_fileName="${name}" m_resid=""><item><title>preview</title></item></msg>`;
  for (const name of [uuid, 'MultiMsg_' + uuid]) {
    const element = decode(xmlCard(name));
    assert.equal(element.type, 'forward');
    assert.equal(element.resId, name);
    assert.equal(element.forwardUuid, name);
    const layers = collect('outer', [{ elements: [element] }], new Map([
      [uuid, [{ elements: [{ type: 'text', text: 'synthetic inner body' }] }]],
    ]));
    assert.equal(layers.get(name)[0].elements[0].text, 'synthetic inner body');
    // An absent attached body must never be reconstructed from the preview.
    assert.equal(collect('outer', [{ elements: [element] }], new Map()).size, 1);
  }
  for (const name of ['not-a-uuid', '../escape', 'https://example.com/', uuid + '-extra']) {
    assert.equal(decode(xmlCard(name)).type, 'xml');
  }
  assert.equal(decode(xmlCard(uuid).replace('viewMultiMsg', 'other')).type, 'xml');
  assert.equal(decode(xmlCard(uuid).replace('m_resid=""', 'm_resid="actual-resource"')).resId, 'actual-resource');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  assert(path, 'Usage: node patch-snowluma-forward.mjs BUNDLE');
  writeFileSync(path, patchSnowLumaForwardDecoder(readFileSync(path, 'utf8')));
  console.log('Pinned SnowLuma forward decoder patched; synthetic decoder/cache checks passed.');
}
