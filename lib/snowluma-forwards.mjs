import { snowForwardMessage, snowMessage } from './snowluma-messages.mjs';
import { qqId, snowRecipient } from './snowluma-identity.mjs';

// Only an explicit, turn-authorized detail read may acquire this opaque leaf.
// Event capture, previews and direct-child paging never call the gateway.
export class SnowLumaForwards {
  constructor(channel) { this.channel = channel; }
  async readMessage(scope, id, checkAccess, signal) {
    if (!/^slmsg~-?\d{1,20}$/.test(id) || !Number.isSafeInteger(Number(id.slice(6)))) throw new Error('QUOTE_REFERENCE_UNAVAILABLE');
    const channel = this.channel, records = channel.controller.messageRecords;
    const recipient = snowRecipient(channel.account, scope.slice(scope.indexOf(':') + 1));
    const generation = channel.generation;
    const connection = () => {
      if (signal?.aborted) throw new Error('CONTEXT_SOURCE_UNAVAILABLE');
      if (!channel.ready || !channel.accepting || channel.stopped || generation !== channel.generation)
        throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
    };
    const check = async () => { connection(); await checkAccess(); connection(); };
    await check();
    const reference = await records.quoteReference(scope, id);
    if (!reference) throw new Error('QUOTE_REFERENCE_UNAVAILABLE');
    const retained = async () => {
      await check();
      const current = await records.quoteReference(scope, id, reference.message_id);
      if (!current || current.message_id !== reference.message_id || current.received !== reference.received)
        throw new Error('MESSAGE_NOT_RETAINED');
    };
    await retained();
    if (await records.find(scope, id)) return { acquired: false };
    let result;
    try { result = await channel.client.getMessage(Number(id.slice(6)), { signal, timeoutMs: 15000 }); }
    catch { await retained(); throw new Error('QUOTE_ACQUISITION_FAILED'); }
    await retained();
    const group = scope.startsWith('group:');
    const time = typeof result?.time === 'number' ? result.time * 1000 : NaN;
    let sender;
    try { sender = qqId(result?.sender?.user_id); }
    catch { throw new Error('QUOTE_RESPONSE_INVALID'); }
    if (String(result?.message_id) !== id.slice(6) || result?.message_type !== (group ? 'group' : 'private')
      || result.self_id != null && String(result.self_id) !== channel.account
      || !Number.isFinite(time) || time < Date.now() - 7 * 86400000 || time > Date.now()
      || !Array.isArray(result.message) && typeof result.message !== 'string'
      || group && String(result.group_id) !== String(recipient)
      || !group && (result.group_id != null || String(sender) !== String(recipient)
        && !(String(sender) === channel.account && String(result.user_id) === String(recipient))))
      throw new Error('QUOTE_RESPONSE_INVALID');
    const message = await snowMessage({ ...result, post_type: 'message', self_id: channel.account, user_id: sender }, channel.account, { includeSelf: true });
    message.quoteDetail = true;
    await retained();
    await records.capture(scope, message, null, !!reference.historical,
      { received: time, assertAccess: retained, quoteReference: reference });
    await retained();
    return { acquired: true };
  }
  async read(scope, id, checkAccess, signal) {
    if (!/^forward:[a-f0-9]{32}$/.test(id)) throw new Error('FORWARD_REFERENCE_INVALID');
    const channel = this.channel, records = channel.controller.messageRecords;
    snowRecipient(channel.account, scope.slice(scope.indexOf(':') + 1));
    const generation = channel.generation;
    const connection = () => {
      if (signal?.aborted) throw new Error('CONTEXT_SOURCE_UNAVAILABLE');
      if (!channel.ready || !channel.accepting || channel.stopped || generation !== channel.generation)
        throw new Error('SNOWLUMA_CONNECTION_UNAVAILABLE');
    };
    const check = async () => {
      connection();
      await checkAccess();
      connection();
    };
    await check();
    const reference = await records.forwardReference(scope, id);
    if (!reference) throw new Error('FORWARD_REFERENCE_UNAVAILABLE');
    const retained = async () => {
      await check();
      const current = await records.forwardReference(scope, id);
      if (!current || current.message_id !== reference.message_id || current.received !== reference.received
        || current.resource_id !== reference.resource_id) throw new Error('MESSAGE_NOT_RETAINED');
    };
    await retained();
    if (await records.find(scope, id)) { await retained(); return { acquired: false }; }
    let result;
    try {
      result = await channel.client.getForwardMessage({ id: reference.resource_id }, { signal, timeoutMs: 15000 });
    } catch {
      await retained();
      throw new Error('FORWARD_ACQUISITION_FAILED');
    }
    await retained();
    const message = await snowForwardMessage(result, channel.account, scope.startsWith('group:') ? 'group' : 'c2c', id);
    await retained();
    await records.capture(scope, message, null, !!reference.historical,
      { received: reference.received, assertAccess: retained, forwardReference: reference });
    await retained();
    return { acquired: true };
  }
}
