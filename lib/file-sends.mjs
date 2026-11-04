import { SerialQueue } from './serial-queue.mjs';
import { errorCode } from './error-code.mjs';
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

// Turn-owned file jobs have their own IDs/queue and never occupy reply part IDs.
export class FileSends {
  constructor({ send, isActive, notify, onAttempt = () => {}, onAccepted = () => {}, onFailure = () => {} }) {
    Object.assign(this, { send, isActive, notify, onAttempt, onAccepted, onFailure });
    this.jobs = new Map(); this.queue = new SerialQueue();
  }
  request({ operation = 'start', request_id, target = 'current', file_name }) {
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
    if (!this.isActive() || this.closed || this.sealed) throw new Error('REPLY_TURN_EXPIRED');
    if (this.jobs.size >= 16) throw new Error('FILE_SEND_CAPACITY');
    const job = { request_id, target, file_name, status: 'pending' };
    this.jobs.set(request_id, job); this.onAttempt();
    job.task = this.queue.run(async () => {
      const deadline = Date.now() + 180000;
      const active = () => !this.closed && this.isActive() && Date.now() < deadline;
      try {
        if (!active()) throw new Error('REPLY_TURN_EXPIRED');
        job.status = 'sending';
        await this.send(file_name, target, active);
        job.status = 'sent'; this.onAccepted(target);
      } catch (error) {
        job.status = 'failed'; job.code = errorCode(error, 'FILE_SEND_FAILED');
        this.onFailure(error, target);
      }
      // Notification failure cannot turn an accepted upload into a failed send.
      await Promise.resolve().then(() => this.notify?.({ kind: job.status === 'sent' ? 'file_send_completed' : 'file_send_failed',
        request_id, status: job.status, ...(job.code ? { code: job.code } : {}) })).catch(() => {});
    });
    return this.result(job);
  }
  result(job) {
    return { request_id: job.request_id, status: job.status, target: job.target, ...(job.code ? { code: job.code } : {}),
      guidance: job.status === 'pending' || job.status === 'sending'
        ? 'File sending continues asynchronously. You may keep chatting with group members and handle other messages using send_reply/check_pending_events. To confirm delivery in a reply, wait for the file completion/failure notice or query status with this request_id. Do not resubmit under a new ID or claim delivery yet. Normal model completion waits for already submitted jobs before closing the turn. You may finish your response without cancelling this upload; stops, revocation, failures or disconnects can still cancel it.'
        : 'sent means QQ accepted the file; failed or uncertain sends are never retried. Do not replay this job under a new ID.' };
  }
  async drain() { this.sealed = true; await this.queue.idle; }
  async close() { this.sealed = true; this.closed = true; await this.queue.idle; }
}
