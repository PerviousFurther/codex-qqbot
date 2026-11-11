// Offline only: local synthetic origins and fake browser objects; no Chromium or external network.
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { openWebProxy } from '../lib/web-proxy.mjs';
import { isPublicAddress } from '../lib/public-resource.mjs';
import { resolvePublicAddress } from '../lib/public-resource.mjs';
import dns from 'node:dns/promises';
import { mock } from 'node:test';
import { syncBuiltinESMExports } from 'node:module';

for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888', '2606:4700:4700::1111']) assert(isPublicAddress(ip), ip);
for (const ip of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '::1', '::ffff:8.8.8.8', 'fc00::1', 'fe80::1', '2001:db8::1', '2002:7f00:1::', '3fff::1']) assert(!isPublicAddress(ip), ip);
{
  let records = [{ address: '2606:4700:4700::1111', family: 6 }, { address: '1.1.1.1', family: 4 }];
  mock.method(dns, 'lookup', async (_host, options) => { assert.equal(options.family, 0); return records; });
  syncBuiltinESMExports();
  try {
    const signal = new AbortController().signal;
    assert.deepEqual((await resolvePublicAddress(new URL('https://github.com/'), signal, { family: 0 })).addresses, records);
    records = [...records, { address: '127.0.0.1', family: 4 }];
    await assert.rejects(resolvePublicAddress(new URL('https://github.com/'), signal, { family: 0 }), /WEB_ADDRESS_NOT_ALLOWED/);
  } finally { mock.restoreAll(); syncBuiltinESMExports(); }
}
const received = [];
let finishStream;
const origin = http.createServer(async (request, response) => {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  received.push({ method: request.method, path: request.url, headers: request.headers, body: Buffer.concat(chunks) });
  if (request.url === '/stream') {
    response.writeHead(200, { 'content-type': 'application/x-fixture', 'x-native-header': 'preserved' });
    response.write('first'); finishStream = () => response.end('last');
  } else if (request.url === '/redirect') { response.writeHead(307, { location: '/final', 'set-cookie': ['a=one', 'b=two'] }); response.end(); }
  else response.end(Buffer.alloc(5 * 1024 * 1024, 65));
});
origin.on('upgrade', (request, socket, head) => {
  socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: fixture\r\n\r\n');
  if (head.length) socket.write(head);
  socket.pipe(socket);
});
origin.listen(0, '127.0.0.1'); await once(origin, 'listening');
const echo = net.createServer(socket => socket.pipe(socket)); echo.listen(0, '127.0.0.1'); await once(echo, 'listening');
let resolutions = 0, connects = 0, releaseReview;
const abort = new AbortController();
const gateway = await openWebProxy({ signal: abort.signal,
  requestDomain: async (host, signal) => {
    if (!['native-review.example.org', 'native-followup.example.org', 'native-chain.example.org', 'native-cancel.example.org'].includes(host)) return 'denied';
    return new Promise((accept, fail) => {
      const cancel = () => fail(new Error('WEB_APPROVAL_CANCELLED'));
      signal.addEventListener('abort', cancel, { once: true });
      releaseReview = status => { signal.removeEventListener('abort', cancel); accept(status); };
    });
  },
  resolve: async (_url, signal) => { signal.throwIfAborted(); resolutions++; return { address: '127.0.0.1', family: 4 }; },
  connect: options => { connects++; return net.connect(options); },
});
const proxyURL = new URL(gateway.options.server);
const auth = `Basic ${Buffer.from(`${gateway.options.username}:${gateway.options.password}`).toString('base64')}`;
const request = (path, { headers = {}, ...options } = {}) => http.request({ hostname: proxyURL.hostname, port: proxyURL.port,
  path: `http://github.com:${origin.address().port}${path}`, headers: { 'proxy-authorization': auth, ...headers }, ...options });
try {
  const first = request('/stream'); first.end(); const [response] = await once(first, 'response');
  assert.equal(response.headers['x-native-header'], 'preserved');
  const [chunk] = await once(response, 'data'); assert.equal(chunk.toString(), 'first');
  assert.equal(await gateway.waitApprovals(), false); // An open stream is not an approval gate.
  const end = once(response, 'end'); response.resume(); finishStream(); await end;
  const post = request('/large', { method: 'PATCH', headers: { 'content-type': 'application/x-custom' } }); post.end(Buffer.alloc(100000, 66));
  const [large] = await once(post, 'response'); let bytes = 0; for await (const chunk of large) bytes += chunk.length;
  assert.equal(bytes, 5 * 1024 * 1024); assert.equal(received.at(-1).body.length, 100000);
  assert.equal(received.at(-1).method, 'PATCH'); assert.equal(received.at(-1).headers['proxy-authorization'], undefined);
  const redirect = request('/redirect'); redirect.end(); const [redirected] = await once(redirect, 'response');
  assert.equal(redirected.statusCode, 307); assert.equal(redirected.headers.location, '/final'); assert.deepEqual(redirected.headers['set-cookie'], ['a=one', 'b=two']); redirected.resume();
  assert.equal(received.filter(item => item.path === '/redirect').length, 1);
  const before = resolutions;
  const denied = request('/', { path: 'http://blocked.example/secret' }); denied.end(); const [deniedResponse] = await once(denied, 'response');
  assert.equal(deniedResponse.statusCode, 403); deniedResponse.resume(); assert.equal(resolutions, before);
  const unauth = request('/', { headers: { 'proxy-authorization': '' } }); unauth.end(); const [unauthResponse] = await once(unauth, 'response');
  assert.equal(unauthResponse.statusCode, 407); unauthResponse.resume(); assert.equal(resolutions, before);
  const tunnelRequest = http.request({ hostname: proxyURL.hostname, port: proxyURL.port, method: 'CONNECT',
    path: `github.com:${echo.address().port}`, headers: { 'proxy-authorization': auth } }); tunnelRequest.end();
  const [tunnelResponse, tunnel] = await once(tunnelRequest, 'connect'); assert.equal(tunnelResponse.statusCode, 200);
  tunnel.write('native TLS or websocket bytes'); const [echoed] = await once(tunnel, 'data'); assert.equal(echoed.toString(), 'native TLS or websocket bytes');
  assert.equal(connects, 1);
  // Revocation closes an established native TLS tunnel before evidence is read.
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { configureWebAccess } = await import('../lib/web-access-policy.mjs');
  const root = await mkdtemp(join(tmpdir(), 'native-proxy-grants-'));
  try {
    configureWebAccess(root);
    const path = join(root, 'web-access.json');
    await writeFile(path, JSON.stringify({ version: 1, approved: ['native-grant.example.org'], requests: [] }));
    const grantRequest = http.request({ hostname: proxyURL.hostname, port: proxyURL.port, method: 'CONNECT',
      path: `native-grant.example.org:${echo.address().port}`, headers: { 'proxy-authorization': auth } }); grantRequest.end();
    const [accepted, granted] = await once(grantRequest, 'connect'); assert.equal(accepted.statusCode, 200);
    const beforeReview = resolutions, beforeSubmit = received.length;
    const reviewing = request('/approved', { method: 'POST', path: `http://native-review.example.org:${origin.address().port}/approved` });
    reviewing.end('one submission');
    for (let attempt = 0; !releaseReview && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
    assert(releaseReview); assert.equal(resolutions, beforeReview); assert.equal(received.length, beforeSubmit);
    let approvalFinished = false;
    const approvalWait = gateway.waitApprovals().then(() => { approvalFinished = true; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(approvalFinished, false);
    await writeFile(path, JSON.stringify({ version: 1, approved: ['native-grant.example.org', 'native-review.example.org'], requests: [] }));
    releaseReview('approved'); releaseReview = undefined;
    const [reviewed] = await once(reviewing, 'response'); for await (const _chunk of reviewed) { /* drain synthetic response */ }
    assert.equal(received.length, beforeSubmit + 1); assert.equal(received.at(-1).body.toString(), 'one submission');
    await approvalWait; assert.equal(approvalFinished, true);
    // Approval must not open the rest of this browser context to new hosts.
    // Exercise both HTTP requests and HTTPS/WSS CONNECT at the transport boundary.
    for (const host of ['child.native-review.example.org', 'native-other.example.org']) {
      const beforeDNS = resolutions, beforeOrigin = received.length;
      const next = request('/followup', { path: `http://${host}:${origin.address().port}/followup` });
      next.end(); const [blocked] = await once(next, 'response');
      assert.equal(blocked.statusCode, 403); blocked.resume();
      assert.equal(resolutions, beforeDNS); assert.equal(received.length, beforeOrigin);
    }
    for (const outcome of ['denied', 'approved']) {
      const beforeDNS = resolutions, beforeConnect = connects;
      const next = http.request({ hostname: proxyURL.hostname, port: proxyURL.port, method: 'CONNECT',
        path: `native-followup.example.org:${echo.address().port}`, headers: { 'proxy-authorization': auth } });
      const result = once(next, 'connect'); next.end();
      for (let attempt = 0; !releaseReview && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
      assert(releaseReview); assert.equal(resolutions, beforeDNS); assert.equal(connects, beforeConnect);
      const held = assert.rejects(gateway.waitApprovals(), outcome === 'denied' ? /WEB_APPROVAL_DENIED/ : /WEB_DOMAIN_NOT_ALLOWED/);
      // Even an "approved" callback cannot substitute for a persisted host grant.
      releaseReview(outcome); releaseReview = undefined;
      const [blocked, socket] = await result;
      assert.equal(blocked.statusCode, 403); socket.destroy();
      await held;
      assert.equal(resolutions, beforeDNS); assert.equal(connects, beforeConnect);
    }
    // A later gate joins the same in-flight wait; approval of A cannot release B.
    const connectReview = host => {
      const next = http.request({ hostname: proxyURL.hostname, port: proxyURL.port, method: 'CONNECT',
        path: `${host}:${echo.address().port}`, headers: { 'proxy-authorization': auth } });
      const connected = once(next, 'connect'); next.end(); return connected;
    };
    const firstGate = connectReview('native-followup.example.org');
    for (let attempt = 0; !releaseReview && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
    assert(releaseReview); const allowFirst = releaseReview; releaseReview = undefined;
    let chainFinished = false;
    const chain = gateway.waitApprovals().then(() => { chainFinished = true; });
    const secondGate = connectReview('native-chain.example.org');
    for (let attempt = 0; !releaseReview && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
    assert(releaseReview); const allowSecond = releaseReview; releaseReview = undefined;
    await writeFile(path, JSON.stringify({ version: 1, approved: ['native-grant.example.org', 'native-review.example.org',
      'native-followup.example.org', 'native-chain.example.org'], requests: [] }));
    allowFirst('approved');
    const [firstResponse, firstSocket] = await firstGate; assert.equal(firstResponse.statusCode, 200); firstSocket.destroy();
    assert.equal(chainFinished, false);
    allowSecond('approved');
    const [secondResponse, secondSocket] = await secondGate; assert.equal(secondResponse.statusCode, 200); secondSocket.destroy();
    await chain; assert.equal(chainFinished, true);
    const revoked = once(granted, 'close'); granted.resume();
    await writeFile(path, JSON.stringify({ version: 1, approved: [], requests: [] }));
    assert.throws(() => gateway.check(), /WEB_DOMAIN_NOT_ALLOWED/); await revoked;
  } finally { await rm(root, { recursive: true, force: true }); }
  const upgrade = request('/socket', { headers: { connection: 'Upgrade', upgrade: 'fixture' } }); upgrade.end();
  const [upgraded, socket] = await once(upgrade, 'upgrade'); assert.equal(upgraded.statusCode, 101);
  socket.write('websocket data'); const [data] = await once(socket, 'data'); assert.equal(data.toString(), 'websocket data');
  const beforeCancel = resolutions;
  const pendingApproval = request('/pending', { path: 'http://native-cancel.example.org/pending' });
  pendingApproval.on('error', () => {}); const requestClosed = once(pendingApproval, 'close').catch(() => {}); pendingApproval.end();
  for (let attempt = 0; !releaseReview && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
  assert(releaseReview); assert.equal(resolutions, beforeCancel);
  const cancelledWait = assert.rejects(gateway.waitApprovals(), /WEB_APPROVAL_CANCELLED/);
  const closed = once(tunnel, 'close'); const upgradedClosed = once(socket, 'close'); abort.abort();
  tunnel.resume(); socket.resume(); await gateway.close(); await closed; await upgradedClosed; await requestClosed; await cancelledWait;
} finally {
  await gateway.close(); origin.closeAllConnections(); origin.close(); echo.close();
}
console.log('Native browser proxy: streaming, arbitrary MIME/method/body, headers/cookies/redirects, HTTP upgrades, pinned CONNECT, authorization and cancellation passed.');

// Exercise the renderer itself without launching Chromium. Any old routing or
// capability-disabling call fails because those methods are deliberately absent.
{
  const { EventEmitter } = await import('node:events');
  const { openPublicWebpage } = await import('../lib/web-renderer.mjs');
  let contextOptions, contextCloses = 0, proxyCloses = 0, checks = 0, navigations = 0, screenshots = 0, pixelVersion = 0;
  let duringScreenshot;
  const context = new EventEmitter();
  const pages = [];
  const makePage = () => {
    let url = 'about:blank', closed = false;
    const page = Object.assign(new EventEmitter(), {
      setDefaultTimeout() {}, setDefaultNavigationTimeout() {}, waitForTimeout: async () => {},
      url: () => url, isClosed: () => closed,
      goto: async next => { navigations++; url = next; return {}; },
      screenshot: async () => {
        screenshots++;
        const pixels = Buffer.from(`actual synthetic pixels:${pixelVersion}`);
        duringScreenshot?.(); duringScreenshot = undefined;
        return pixels;
      },
      evaluate: async (_fn, args) => args?.offset !== undefined
        ? { title: 'Rendered fixture', text: 'dynamic text'.slice(args.offset, args.offset + args.limit), offset: args.offset, nextOffset: null,
          links: [{ title: 'unsafe', url: 'https://user:secret@github.com/' }], images: [] }
        : { title: 'Rendered fixture', text: 'dynamic text', scroll_y: 0 },
      evaluateHandle: async () => ({ getProperties: async () => new Map(), evaluate: async () => [], dispose: async () => {} }),
      close: async () => { closed = true; page.emit('close'); },
    });
    pages.push(page); return page;
  };
  Object.assign(context, { newPage: async () => makePage(), close: async () => { contextCloses++; for (const page of pages) await page.close(); } });
  const approvalGates = new Set();
  const holdApproval = () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; }); approvalGates.add(gate);
    return () => { approvalGates.delete(gate); release(); };
  };
  const proxy = { options: { server: 'http://fixture.invalid' }, failures: new Map([['blocked.example', 'WEB_DOMAIN_NOT_ALLOWED']]),
    waitApprovals: async () => {
      let waited = false;
      while (approvalGates.size) { waited = true; await Promise.all([...approvalGates]); }
      return waited;
    },
    check: () => { checks++; }, close: async () => { proxyCloses++; } };
  const renderer = await openPublicWebpage({ newContext: async options => { contextOptions = options; return context; } }, 'https://github.com/start#page',
    { proxyFactory: async () => proxy, wait_ms: 0 });
  try {
    assert.equal(contextOptions.proxy.server, 'http://fixture.invalid');
    for (const key of ['serviceWorkers', 'javaScriptEnabled', 'reducedMotion']) assert(!(key in contextOptions));
    assert.equal(renderer.page.url(), 'https://github.com/start#page');
    // Main-host approval does not let an observation escape a subsequent gate.
    const allowFirst = holdApproval(); let observed = false;
    const observing = renderer.snapshot().then(result => { observed = true; return result; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(observed, false); assert.equal(screenshots, 0);
    const allowSecond = holdApproval(); allowFirst();
    await new Promise(resolve => setImmediate(resolve)); assert.equal(observed, false); assert.equal(screenshots, 0);
    allowSecond();
    const snapshot = await observing; assert.equal(snapshot.image.toString(), 'actual synthetic pixels:0');
    assert.deepEqual(snapshot.blocked_hosts, [{ host: 'blocked.example', code: 'WEB_DOMAIN_NOT_ALLOWED' }]);
    const text = await renderer.readText(0, 1000); assert.equal(text.text, 'dynamic text'); assert.deepEqual(text.links, []);
    assert.deepEqual(text.blocked_hosts, snapshot.blocked_hosts);
    const allowText = holdApproval(); let read = false;
    const reading = renderer.readText(0, 1000).then(result => { read = true; return result; });
    await new Promise(resolve => setImmediate(resolve)); assert.equal(read, false);
    allowText(); await reading;
    let allowDuring;
    duringScreenshot = () => { allowDuring = holdApproval(); };
    const beforeRefresh = screenshots;
    const refreshing = renderer.snapshot();
    for (let attempt = 0; !allowDuring && attempt < 100; attempt++) await new Promise(resolve => setImmediate(resolve));
    assert(allowDuring); pixelVersion = 1; allowDuring();
    assert.equal((await refreshing).image.toString(), 'actual synthetic pixels:1');
    assert.equal(screenshots, beforeRefresh + 2);
    await renderer.navigate('https://github.com/next', 0); assert.equal(contextCloses, 0); assert.equal(navigations, 2);
    const main = renderer.page, popup = makePage(); context.emit('page', popup);
    assert.equal(renderer.page, popup); assert.equal(main.isClosed(), false);
    await popup.close(); assert.equal(renderer.page, main);
    assert(checks > 3);
  } finally { await renderer.close(); }
  assert.equal(contextCloses, 1); assert.equal(proxyCloses, 1);
  // Cancellation during context creation must close that late-created context.
  let releaseContext, created, lateClosed = 0;
  const started = new Promise(resolve => { created = resolve; });
  const lateContext = new Promise(resolve => { releaseContext = resolve; });
  const cancellation = new AbortController();
  const opening = openPublicWebpage({ newContext: () => { created(); return lateContext; } }, null,
    { signal: cancellation.signal, proxyFactory: async () => ({ ...proxy, close: async () => {} }) });
  const rejected = assert.rejects(opening, /WEB_RENDER_TIMEOUT/);
  await started; cancellation.abort(); releaseContext({ close: async () => { lateClosed++; } });
  await rejected; assert.equal(lateClosed, 1);
}
console.log('Native renderer: browser capabilities, same-context navigation, rendered text, popup selection, snapshots, policy feedback and late-creation cleanup passed.');
