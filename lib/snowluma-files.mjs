import { snowRecipient } from './snowluma-identity.mjs';
import { isQQFileUrl, isQQMediaUrl } from './qq-images.mjs';

// Resolve only a retained delivered file's private acquisition key. URLs remain
// inside backend IPC; explicit save/read owns the bounded download and copying.
export class SnowLumaFiles {
  constructor(channel) { this.channel = channel; }
  async url(scope, id, checkAccess, signal) {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('CONTEXT_QUERY_INVALID');
    const c = this.channel, records = c.controller.messageRecords, generation = c.generation;
    const recipient = snowRecipient(c.account, scope.slice(scope.indexOf(':') + 1));
    const initial = await records.fileReference(scope, id);
    if (!initial) throw new Error('ATTACHMENT_NOT_RETAINED');
    const check = async () => {
      signal?.throwIfAborted(); await checkAccess();
      if (!c.ready || !c.accepting || c.stopped || generation !== c.generation) throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
      const row = await records.fileReference(scope, id);
      if (!row || row.received !== initial.received || row.message_id !== initial.message_id
        || JSON.stringify(row.nativeFile) !== JSON.stringify(initial.nativeFile)) throw new Error('ATTACHMENT_NOT_RETAINED');
    };
    await check();
    const key = initial.nativeFile;
    if (typeof key.id !== 'string' || !key.id || key.id.length > 2048) throw new Error('FILE_REFERENCE_INVALID');
    let result;
    try {
      result = scope.startsWith('group:')
        ? await c.client.getGroupFileUrl(recipient, key.id, { signal, timeoutMs: 15000, ...(key.busid === undefined ? {} : { busid: key.busid }) })
        : await c.client.getPrivateFileUrl(recipient, key.id, key.hash ?? '', { signal, timeoutMs: 15000 });
    } catch { await check(); throw new Error('FILE_ACQUISITION_FAILED'); }
    await check();
    // Reject non-HTTP(S), credentials, loopback/private IPs and server-local paths;
    // allow QQ file CDNs without hardcoding hostnames, ports or HTTPS-only.
    if (!isQQFileUrl(result?.url) && !isQQMediaUrl(result?.url)) throw new Error('FILE_URL_UNSUPPORTED');
    return { url: result.url };
  }
}
