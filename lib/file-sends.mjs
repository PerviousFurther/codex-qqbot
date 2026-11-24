import { SerialQueue } from './serial-queue.mjs';
import { errorCode } from './error-code.mjs';
import { contextTime } from './context-time.mjs';
import { deliveryFailure } from './delivery-errors.mjs';
import { StoredFiles } from './stored-files.mjs';

export async function resolveReplyFile(scope, name, store, isActive, crossConversation = false) {
  const file = await new StoredFiles(store, scope).load(name);
  const assertAccess = async () => {
    if (!isActive()) throw new Error('REPLY_TURN_EXPIRED');
    await file.assertAccess();
    if (crossConversation && !['model_text', 'public_file', 'public_image', 'webpage_screenshot'].includes(file.source.kind))
      throw new Error('CROSS_CONVERSATION_ASSET_DISABLED');
  };
  await assertAccess();
  return { name: file.name, bytes: file.bytes, mimeType: file.mimeType, assertAccess };
}

// Conversation-owned file jobs outlive the starting turn. They keep their own IDs
// and sequential queue, are independent of send_reply and are in memory only:
// a restart or rebuild discards the list without replaying any submission.
const unfinished = new Set(['pending', 'sending']);
export class FileSends {
  constructor({ notify = async () => {}, record = () => {}, maxActive = 16, retain = 50 } = {}) {
    Object.assign(this, { notify, record, maxActive, retain });
    this.jobs = new Map(); this.queue = new SerialQueue();
  }
  request({ operation = 'start', request_id, target = 'current', file_name }, { send, onAttempt = () => {}, onAccepted = () => {}, onFailure = () => {} } = {}) {
    if (operation === 'status') {
      const job = this.jobs.get(request_id);
      if (!job) throw new Error('FILE_SEND_NOT_FOUND');
      return this.result(job);
    }
    if (operation !== 'start') throw new Error('FILE_SEND_INVALID');
    const previous = this.jobs.get(request_id);
    if (previous) {
      if (previous.target !== target || previous.file_name !== file_name) throw new Error('FILE_SEND_CONFLICT');
      return this.result(previous);
    }
    if (this.closed || typeof send !== 'function') throw new Error('REPLY_TURN_EXPIRED');
    if ([...this.jobs.values()].filter(job => unfinished.has(job.status)).length >= this.maxActive) throw new Error('FILE_SEND_CAPACITY');
    const job = { request_id, target, file_name, status: 'pending', createdAt: Date.now() };
    this.jobs.set(request_id, job); this.prune(); onAttempt();
    job.task = this.queue.run(async () => {
      const active = () => !this.closed && !job.interruptReason;
      try {
        if (!active()) throw new Error('REPLY_TURN_EXPIRED');
        job.status = 'sending';
        await send(file_name, target, active);
        job.status = 'sent'; onAccepted(target);
      } catch (error) {
        const failure = deliveryFailure(error, { path: 'routed_file' });
        // Interruption records why unfinished work stopped; it never hides acceptance or uncertainty.
        if (failure.kind === 'unconfirmed') { job.status = 'uncertain'; job.code = 'QQ_SEND_UNCONFIRMED'; }
        else if (job.interruptReason || failure.kind === 'canceled') { job.status = 'interrupted'; job.code = job.interruptReason ?? 'FILE_SEND_CANCELLED'; }
        else { job.status = 'failed'; job.code = errorCode(error, 'FILE_SEND_FAILED'); }
        // A terminal or uncertain result stops later queued jobs; nothing is replayed.
        if (failure.endTurn) this.interrupt(job.code);
        onFailure(error, target);
      }
      job.finishedAt = Date.now(); this.prune();
      this.record(job.status === 'sent' ? 'file_send_completed' : `file_send_${job.status}`, job.code ? { reason: job.code } : {});
      // Notification failure cannot turn an accepted upload into a failed send.
      await Promise.resolve().then(() => this.notify(this.summary(job))).catch(() => {});
    });
    return this.result(job);
  }
  // Record the cause before the owner invalidates the conversation epoch.
  interrupt(reason) {
    for (const job of this.jobs.values()) if (unfinished.has(job.status)) job.interruptReason ??= reason;
  }
  prune() {
    const finished = [...this.jobs.values()].filter(job => !unfinished.has(job.status));
    for (const job of finished.slice(0, Math.max(0, this.jobs.size - this.retain))) this.jobs.delete(job.request_id);
  }
  summary(job) {
    return { type: 'file_send', request_id: job.request_id, status: job.status, target: job.target, file_name: job.file_name,
      ...(job.code ? { code: job.code } : {}), created_at: contextTime(job.createdAt),
      ...(job.finishedAt ? { finished_at: contextTime(job.finishedAt) } : {}) };
  }
  result(job) {
    return { ...this.summary(job),
      guidance: unfinished.has(job.status)
        ? 'File sending continues in the background across turns. Keep chatting or finish this turn; the completion, failure or interruption arrives later as a background_task event in this conversation, and list_background_tasks or status with this request_id shows progress. Do not resubmit under a new ID or claim delivery yet. Stops, revocation, maintenance and disconnects interrupt unfinished jobs.'
        : job.status === 'sent' ? 'sent means QQ accepted the file. Do not send it again.'
          : job.status === 'uncertain' ? 'QQ may already have received this file; it is never retried automatically. Do not resend unless the user confirms it is missing.'
            : 'This job ended without QQ acceptance and is never retried automatically. Start a new request_id only if sending is still appropriate.' };
  }
  list() {
    const tasks = [...this.jobs.values()].reverse().map(job => this.summary(job));
    return { tasks, guidance: 'Background tasks of this conversation, newest first. The list is kept in memory and is cleared by a service restart or rebuild. Statuses: pending/sending (in progress), sent (QQ accepted), uncertain (may have been delivered), failed, interrupted (stopped before acceptance; code names the cause).' };
  }
  async close(reason = 'SERVICE_STOPPING') { this.interrupt(reason); this.closed = true; await this.queue.idle; }
}
