import { errorCode } from '../error-code.mjs';
import { deliveryRateLimitDetails } from '../delivery-errors.mjs';
import '../mcp-codecs.mjs';
import { imageAcquisitionDetails, imageLimitDetails } from '../image-policy.mjs';
import { contentCodecs } from '../content-codecs.mjs';
import { callReplyBridge } from '../reply-bridge.mjs';

export function toolFailure(error, recovery = '说明工具错误码，不编造原因或绕过权限。') {
  const code = errorCode(error);
  return { isError: true, content: [contentCodecs.value('json', { ok: false, code, recovery, ...imageLimitDetails(error), ...imageAcquisitionDetails(error), ...deliveryRateLimitDetails(error) })] };
}

// Active turn of this conversation's bridge, for toolRegistrar.
export function bridgeTurn(socketPath) {
  return async signal => {
    const result = await callReplyBridge(socketPath, { action: 'current_turn' }, { signal, timeoutMs: 5000 });
    if (!result.ok || typeof result.turn_id !== 'string') throw new Error(result.code ?? 'REPLY_TURN_EXPIRED');
    return result.turn_id;
  };
}

// Only this endpoint turns typed flows into MCP blocks; handlers remain reusable.
async function encodeResult(result) {
  const content = [];
  for (const stream of result.content) {
    for await (const blocks of stream.to('mcp.content')) content.push(...blocks);
  }
  return { ...result, content };
}

// Tool modules own error recovery; the shared boundary enforces the explicit allowlist.
// turn_id is never model input: handlers that declare it receive the active turn,
// resolved once per call through currentTurn(). Optional declarations stay undefined
// when no turn is bound; required ones fail with the resolver's code.
export function toolRegistrar(server, policy, { currentTurn = async () => { throw new Error('REPLY_TURN_EXPIRED'); } } = {}) {
  return function register(name, description, inputSchema, action, failure = toolFailure) {
    if (!Object.hasOwn(policy, name)) throw new Error('TOOL_POLICY_REQUIRED');
    const { turn_id: turnField, ...published } = inputSchema;
    const turnRequired = !!turnField && !turnField.isOptional();
    server.registerTool(name, { description, inputSchema: published, annotations: policy[name] }, async (args, extra = {}) => {
      try {
        if (turnField) {
          const { turn_id: ignored, ...rest } = args;
          let turnId;
          try { turnId = await currentTurn(extra.signal); } catch (error) { if (turnRequired) throw error; }
          args = turnId ? { ...rest, turn_id: turnId } : rest;
        }
        return await encodeResult({ content: await action(args, extra) });
      }
      catch (error) { return encodeResult(await failure(error)); }
    });
  };
}
