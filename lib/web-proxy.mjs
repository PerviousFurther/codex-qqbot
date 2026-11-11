import http from 'node:http';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { authorizePublicURL, validatePublicURL, resolvePublicAddress } from './public-resource.mjs';
import { errorCode } from './error-code.mjs';

// Transport-only gateway: Chromium owns HTTP semantics, bodies, cookies and TLS.
// Every new origin connection still requires a grant and a pinned public address.
export async function openWebProxy({ signal, requestDomain, resolve = resolvePublicAddress, connect = net.connect } = {}) {
  const abort = new AbortController();
  const sockets = new Map(), pending = new Set(), failures = new Map(), origins = new Set();
  const approvals = new Set();
  const waitApprovals = async () => {
    let waited = false;
    // Only authorization gates are awaited. Streaming, sockets and page loading
    // are not a network-idle condition. New gates join the same barrier.
    while (approvals.size) { waited = true; await Promise.all([...approvals]); }
    abort.signal.throwIfAborted();
    return waited;
  };
  const username = randomUUID(), password = randomUUID();
  const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  let closing;
  const track = (socket, url) => {
    sockets.set(socket, url);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    return socket;
  };
  const target = async value => {
    abort.signal.throwIfAborted();
    const authorization = Promise.resolve().then(() => authorizePublicURL(value, { browser: true, signal: abort.signal,
      requestDomain: requestDomain && ((host, signal) => {
        approvals.add(authorization);
        return requestDomain(host, signal);
      }) }));
    let url;
    try { url = await authorization; }
    finally { approvals.delete(authorization); }
    const address = await resolve(url, abort.signal, { family: 0 });
    abort.signal.throwIfAborted();
    validatePublicURL(url, { browser: true });
    origins.add(url.origin);
    return { url, address };
  };
  const authorized = request => request.headers['proxy-authorization'] === authorization;
  const reject = (response, status = 403) => {
    if (response instanceof http.ServerResponse) { response.writeHead(status, { 'content-length': '0' }); response.end(); }
    else response.end(`HTTP/1.1 ${status} Rejected\r\nContent-Length: 0\r\nConnection: close\r\n${status === 407 ? 'Proxy-Authenticate: Basic realm="browser"\r\n' : ''}\r\n`);
  };
  const run = (request, response, operation) => {
    if (!authorized(request)) {
      if (response instanceof http.ServerResponse) response.setHeader('proxy-authenticate', 'Basic realm="browser"');
      reject(response, 407); return;
    }
    const task = operation().catch(error => {
      try {
        const url = new URL(request.method === 'CONNECT' ? `https://${request.url}` : request.url);
        failures.set(url.hostname, errorCode(error, 'WEB_CONNECT_FAILED'));
      } catch {}
      if (!abort.signal.aborted) reject(response);
    });
    pending.add(task); void task.finally(() => pending.delete(task));
  };
  const forward = (request, response, head) => run(request, response, async () => {
    const { url, address } = await target(request.url);
    if (request.aborted || response.destroyed) return;
    if (url.protocol !== 'http:') throw new Error('WEB_URL_NOT_ALLOWED');
    const headers = { ...request.headers, host: url.host };
    delete headers['proxy-authorization']; delete headers['proxy-connection'];
    const outgoing = http.request(url, { method: request.method, headers, agent: false, signal: abort.signal,
      lookup: (_host, options, callback) => options.all ? callback(null, address.addresses ?? [address]) : callback(null, address.address, address.family) });
    outgoing.on('socket', socket => track(socket, url));
    outgoing.on('response', incoming => {
      failures.delete(url.hostname);
      incoming.on('error', () => response.destroy());
      if (response instanceof http.ServerResponse) {
        response.writeHead(incoming.statusCode, incoming.rawHeaders); incoming.pipe(response);
        response.once('close', () => incoming.destroy());
      } else { incoming.destroy(); response.destroy(); }
    });
    outgoing.on('upgrade', (incoming, upstream, extra) => {
      track(upstream, url);
      response.write(`HTTP/1.1 ${incoming.statusCode} ${incoming.statusMessage}\r\n${incoming.rawHeaders.reduce((text, value, index) => text + value + (index % 2 ? '\r\n' : ': '), '')}\r\n`);
      if (extra.length) response.write(extra);
      if (head?.length) upstream.write(head);
      response.pipe(upstream).pipe(response);
      response.once('close', () => upstream.destroy()); upstream.once('close', () => response.destroy());
    });
    outgoing.on('error', error => { failures.set(url.hostname, errorCode(error, 'WEB_CONNECT_FAILED')); response.destroy(); });
    request.once('aborted', () => outgoing.destroy());
    response.once('close', () => outgoing.destroy());
    request.pipe(outgoing);
  });
  const server = http.createServer((request, response) => forward(request, response));
  server.requestTimeout = 0;
  server.on('connection', socket => track(socket, null));
  server.on('upgrade', (request, socket, head) => forward(request, socket, head));
  server.on('connect', (request, client, head) => run(request, client, async () => {
    const { url, address } = await target(`https://${request.url}`);
    if (client.destroyed) return;
    const upstream = track(connect({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 443), autoSelectFamily: true,
      lookup: (_host, options, callback) => options.all ? callback(null, address.addresses ?? [address]) : callback(null, address.address, address.family),
      signal: abort.signal }), url);
    await new Promise((accept, fail) => {
      const timeout = setTimeout(() => upstream.destroy(new Error('WEB_CONNECT_TIMEOUT')), 20000);
      upstream.once('connect', () => { clearTimeout(timeout); accept(); });
      upstream.once('error', error => { clearTimeout(timeout); fail(error); });
      upstream.once('close', () => { clearTimeout(timeout); fail(new Error('WEB_CONNECTION_CLOSED')); });
    });
    abort.signal.throwIfAborted();
    failures.delete(url.hostname);
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) upstream.write(head);
    client.pipe(upstream).pipe(client);
    client.once('close', () => upstream.destroy()); upstream.once('close', () => client.destroy());
  }));
  const listening = new Promise((accept, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', accept); });
  const close = () => closing ??= (async () => {
    abort.abort();
    for (const socket of sockets.keys()) socket.destroy();
    await listening.catch(() => {});
    await new Promise((accept, fail) => server.close(error => error && error.code !== 'ERR_SERVER_NOT_RUNNING' ? fail(error) : accept()));
    await Promise.allSettled([...pending]);
  })();
  const onAbort = () => { void close().catch(() => {}); };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    signal?.throwIfAborted();
    await listening;
    signal?.throwIfAborted();
    return {
      options: { server: `http://127.0.0.1:${server.address().port}`, username, password, bypass: '<-loopback>' },
      failures, waitApprovals,
      check() {
        abort.signal.throwIfAborted();
        // Include closed connections: native cache/service-worker evidence must
        // not outlive an origin grant just because its socket was released.
        for (const origin of origins) {
          try { validatePublicURL(origin, { browser: true }); }
          catch (error) {
            for (const [socket, url] of sockets) if (url?.origin === origin) socket.destroy();
            throw error;
          }
        }
      },
      close: async () => { signal?.removeEventListener('abort', onAbort); await close(); },
    };
  } catch (error) { signal?.removeEventListener('abort', onAbort); await close(); throw error; }
}
