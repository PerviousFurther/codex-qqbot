import { z } from 'zod';
import { callReplyBridge } from '../reply-bridge.mjs';
import { contentCodecs } from '../content-codecs.mjs';

export function registerSendFileTool(register, socketPath) {
  register('send_file', 'Send one current-workspace file asynchronously to the current chat or an offered replySession target. Use save_file first for generated text, received attachments or checked public downloads; file_name is a flat workspace name, never a host path or URL. File signatures/extensions and existing per-format limits apply (text 64 KiB, images 16 MiB, audio 8 MiB, other files up to 64 MiB). Files are sent as QQ file attachments, not image/audio/video messages. Use a fresh UUID request_id for each intended submission. Repeating a start with the same ID/target/name returns its original job without sending again; conflicting repeats fail. operation=status queries that ID without requiring file_name. pending/sending is not acceptance: completion/failure arrives in check_pending_events notices. Meanwhile you can keep chatting with group members using send_reply and handle other messages; do not wait silently or claim delivery before success. Normal model completion waits for already submitted files and reply media to finish before releasing the turn. You may finish your response without cancelling an admitted job; never claim delivery while pending. Stops, revocation, terminal failures and disconnects still cancel unfinished work and await cleanup. Jobs run sequentially in a separate file queue (up to 16 per turn, without a local elapsed-time deadline); they never occupy send_reply part_id values. Public/generated files may go to authorized targets; received/shared-chat copies remain source-scoped. Recheck stops, permissions and file existence during upload and before submission. No retries or compensation after failed/uncertain delivery. Explicit QQ_RATE_LIMITED rejects only that job; other authorized work may continue. IDs/statuses expire with the turn.', {
    turn_id: z.string().uuid(), request_id: z.string().uuid(),
    operation: z.enum(['start', 'status']).default('start'),
    target: z.string().max(80).default('current').describe('current, an offered replySession.targets id, or qq:NUMBER matching an offered private recipient.'),
    file_name: z.string().min(1).max(180).optional().describe('Required for start: an existing flat file name in this conversation workspace.'),
  }, async args => {
    const result = await callReplyBridge(socketPath, { ...args, action: 'send_file' }, { timeoutMs: 10000 });
    if (!result.ok) throw new Error(result.code);
    return [contentCodecs.value('json', result)];
  });
}
