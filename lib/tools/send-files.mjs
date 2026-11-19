import { z } from 'zod';
import { callReplyBridge } from '../reply-bridge.mjs';
import { contentCodecs } from '../content-codecs.mjs';

export function registerSendFileTool(register, socketPath) {
  register('send_file', 'Send one current-workspace file as a background task to the current chat or an offered replySession target. Use save_file first for generated text, received attachments or checked public downloads; file_name is a flat workspace name, never a host path or URL. File signatures/extensions and existing per-format limits apply (text 64 KiB, images 16 MiB, audio 8 MiB, other files up to 64 MiB). Files are sent as QQ file attachments, not image/audio/video messages. Use a fresh UUID request_id for each intended submission. Repeating a start with the same ID/target/name returns its original job without sending again; conflicting repeats fail. operation=status queries that ID without requiring file_name. Jobs belong to this conversation and continue after the current turn ends: you do not need to wait, and may keep chatting with send_reply or finish your response. pending/sending is not acceptance; never claim delivery before success. The final result (sent, uncertain, failed or interrupted, with a code) arrives later as a background_task event in this conversation, and list_background_tasks shows all recent jobs. Jobs run sequentially in a separate file queue (up to 16 unfinished per conversation, without a local elapsed-time deadline); they never occupy send_reply part_id values. Public/generated files may go to authorized targets; received/shared-chat copies remain source-scoped. Stops, revocation, maintenance and disconnects interrupt unfinished jobs; permissions, target eligibility and file existence are rechecked when the job runs, during upload and before submission. No retries or compensation after failed/uncertain delivery. Explicit QQ_RATE_LIMITED rejects only that job. Job records are kept in memory and are cleared by a service restart or rebuild.', {
    turn_id: z.string().uuid(), request_id: z.string().uuid(),
    operation: z.enum(['start', 'status']).default('start'),
    target: z.string().max(80).default('current').describe('current, an offered replySession.targets id, or qq:NUMBER matching an offered private recipient.'),
    file_name: z.string().min(1).max(180).optional().describe('Required for start: an existing flat file name in this conversation workspace.'),
  }, async args => {
    const result = await callReplyBridge(socketPath, { ...args, action: 'send_file' }, { timeoutMs: 10000 });
    if (!result.ok) throw new Error(result.code);
    return [contentCodecs.value('json', result)];
  });
  register('list_background_tasks', 'List this conversation\'s recent background tasks (currently file sends started with send_file), newest first, with request_id, target, file_name, status (pending, sending, sent, uncertain, failed, interrupted), optional machine code and Beijing times. Use it to check work started in earlier turns or forgotten request IDs. Read-only; it never starts, retries or cancels jobs. Records are kept in memory (up to 50 per conversation) and cleared by a service restart or rebuild.', {
    turn_id: z.string().uuid(),
  }, async args => {
    const result = await callReplyBridge(socketPath, { ...args, action: 'list_background_tasks' }, { timeoutMs: 10000 });
    if (!result.ok) throw new Error(result.code);
    return [contentCodecs.value('json', result)];
  });
}
