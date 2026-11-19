import { AsyncLocalStorage } from 'node:async_hooks';
import { SnowLumaHttpClient, SnowLumaApiError, SnowLumaError, SnowLumaTimeoutError, message } from '@snowluma/sdk';
import { snowRecipient, qqId } from './snowluma-identity.mjs';
import { redactCredentials } from './policy.mjs';
import { commandInstructions } from './interaction.mjs';
import { imageType, MAX_IMAGE_BYTES } from './image-policy.mjs';
import { audioType } from './audio-policy.mjs';

export function snowEndpoint(value, protocol) {
  let url; try { url = new URL(value); } catch { throw new Error('SNOWLUMA_ENDPOINT_INVALID'); }
  if (url.protocol !== protocol || !['127.0.0.1', 'localhost', 'snowluma'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('SNOWLUMA_ENDPOINT_INVALID');
  return url.href;
}
// Wait for media acknowledgement until acceptance, transport failure or revocation.
// Poll existing guards because they also cover destination permission changes.
async function submitMedia(context, request) {
  const abort = new AbortController();
  let checking = Promise.resolve(); let pending = false;
  const timer = setInterval(() => {
    if (pending || abort.signal.aborted) return;
    pending = true;
    checking = Promise.resolve().then(() => context.beforeCommit()).catch(error => {
      context.failure = error; abort.abort();
    }).finally(() => { pending = false; });
  }, 1000);
  timer.unref();
  try { return await request({ timeoutMs: 0, signal: abort.signal }); }
  finally { clearInterval(timer); await checking; }
}
const submissions = new Set(['send_private_msg', 'send_group_msg', 'upload_private_file', 'upload_group_file', 'friend_poke', 'group_poke', 'set_msg_emoji_like']);

// Match protocol-owned templates only. Never retain SDK exception text, arbitrary
// wording/message fields, response bodies, paths, recipient IDs or credentials.
function apiFailureDetails(error) {
  const wording = typeof error.wording === 'string' ? error.wording : '';
  const rejected = /^send (?:group|private|temp|device|c2c file) message rejected: result=(-?\d{1,10})(?:\s|$)/.exec(wording);
  const code = rejected ? Number(rejected[1]) : undefined;
  return {
    platformReason: rejected ? 'SEND_REJECTED'
      : /^send (?:group|private|temp|device|c2c file) message failed: no response$/.test(wording) ? 'NO_RESPONSE' : 'UNKNOWN',
    ...(Number.isSafeInteger(code) && code >= -2147483648 && code <= 2147483647 ? { platformCode: code } : {}),
  };
}

// SDK owns framing/streamed upload. The guarded fetch runs after SDK preparation,
// immediately before each HTTP request, with no redirect or automatic send retry.
export class SnowLumaTransport {
  constructor({ account, url, token, fetch: fetchImpl = globalThis.fetch }) {
    this.account = qqId(account);
    if (typeof token !== 'string' || !token.trim()) throw new Error('SNOWLUMA_TOKEN_REQUIRED');
    this.current = new AsyncLocalStorage();
    this.client = new SnowLumaHttpClient({ baseUrl: snowEndpoint(url, 'http:'), accessToken: token, requestTimeoutMs: 30000,
      fetch: async (endpoint, init) => {
        const guards = this.current.getStore();
        if (!guards) throw new Error('SNOWLUMA_SEND_GUARD_REQUIRED');
        const action = JSON.parse(init.body).action;
        if (action !== 'upload_file_stream' && !submissions.has(action)) throw new Error('SNOWLUMA_ACTION_UNSUPPORTED');
        guards.transportStage = action === 'upload_file_stream' ? 'upload' : 'submit';
        guards.transportAction = action;
        guards.httpStatus = undefined;
        try { await (submissions.has(action) && guards.beforeSubmit ? guards.beforeSubmit() : guards.beforeCommit()); } catch (error) { guards.failure = error; throw error; }
        if (submissions.has(action)) { guards.onDispatch(); guards.submitted = true; }
        const response = await fetchImpl(endpoint, { ...init, redirect: 'error' });
        guards.httpStatus = response.status;
        if (!response.ok) {
          await response.body?.cancel();
          guards.failure = Object.assign(new Error(response.status === 429 ? 'QQ_RATE_LIMITED' : 'SNOWLUMA_HTTP_REJECTED'),
            { httpStatus: response.status, transportStage: guards.transportStage, transportAction: action });
          throw guards.failure;
        }
        return response;
      } });
  }
  async send(target, { text = '', media, file, buttons, interaction }, guards) {
    const recipient = snowRecipient(this.account, target.targetId);
    const group = target.scope === 'group';
    if (!['group', 'c2c'].includes(target.scope)) throw new Error('CONVERSATION_NOT_ALLOWED');
    const context = { ...guards, failure: null, submitted: false, transportStage: undefined };
    return this.current.run(context, async () => {
      try {
        if (interaction) {
          if (text || media || file || buttons) throw new Error('REPLY_CONTENT_INVALID');
          await guards.beforeCommit();
          if (interaction.type === 'poke') {
            if (group) await this.client.groupPoke(recipient, interaction.sender);
            else await this.client.friendPoke(recipient);
          } else if (interaction.type === 'reaction') {
            await this.client.setMsgEmojiLike(interaction.messageId, interaction.emojiId, interaction.set);
          } else throw new Error('REPLY_INTERACTION_INVALID');
          return { accepted: true };
        }
        const body = [];
        if (buttons) {
          text = [text, commandInstructions(buttons)].filter(Boolean).join('\n\n');
        }
        if (text) body.push(message.text(redactCredentials(text)));
        if (media || file) {
          let bytes, filename;
          if (file) {
            if (Buffer.isBuffer(file.bytes)) {
              if (typeof file.name !== 'string' || !file.name || file.name.length > 180 || file.name.startsWith('.')
                || /[/\\\x00-\x1f\x7f]/.test(file.name) || file.bytes.length > 64 * 1024 * 1024)
                throw new Error('REPLY_FILE_INVALID');
              bytes = file.bytes; filename = file.name;
            } else {
              if (!/^[a-zA-Z0-9_.-]{1,120}\.txt$/.test(file.name) || typeof file.text !== 'string'
                || Buffer.byteLength(file.text) > 512 * 1024 || group) throw new Error('INVALID_DIAGNOSTIC_FILE');
              bytes = Buffer.from(file.text, 'utf8'); filename = file.name;
            }
          } else {
            if (!Buffer.isBuffer(media.bytes)) throw new Error('REPLY_MEDIA_UNAVAILABLE');
            bytes = media.bytes;
            const limit = media.type === 'image' ? MAX_IMAGE_BYTES : media.type === 'audio' ? 8 * 1024 * 1024 : 64 * 1024 * 1024;
            if (bytes.length > limit) throw new Error(media.type === 'image' ? 'IMAGE_TOO_LARGE' : 'REPLY_MEDIA_TOO_LARGE');
            if (media.type === 'image') filename = `image.${imageType(bytes).split('/')[1].replace('jpeg', 'jpg')}`;
            else if (media.type === 'audio') filename = `audio.${({ 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' })[audioType(bytes)] ?? audioType(bytes).split('/')[1]}`;
            else if (media.type === 'video') filename = 'video.mp4';
            else throw new Error('REPLY_MEDIA_UNSUPPORTED');
          }
          guards.onStage(file && !file.bytes ? 'diagnostic_file_upload' : 'MEDIA_UPLOAD');
          const upload = await this.client.uploadFileStream(bytes, { filename, fileRetention: 600000,
            onProgress: () => guards.beforeCommit() });
          if (typeof upload.file_path !== 'string' || !upload.file_path) throw new Error('SNOWLUMA_UPLOAD_INVALID');
          // An upload ACK carries a server-local path. Only this trusted ACK may
          // supply it; user/model paths are never used as server file input.
          await guards.beforeCommit();
          guards.onStage(file && !file.bytes ? 'diagnostic_file_send' : 'MEDIA_SEND');
          if (file) {
            // File publication is one substantive submission; its caption is not
            // separately sent, so a failed file never replays a prior caption.
            // upload_file=true publishes the stream-uploaded server path as a chat
            // file, matching the pinned SDK sendGroupFile/sendPrivateFile helpers.
            const result = await submitMedia(context, options => group
              ? this.client.uploadGroupFile(recipient, upload.file_path, { name: filename, uploadFile: true, ...options })
              : this.client.uploadPrivateFile(recipient, upload.file_path, { name: filename, uploadFile: true, ...options }));
            return { accepted: true, ...result };
          }
          body.push(({ image: message.image, audio: message.record, video: message.video })[media.type](upload.file_path));
        }
        await guards.beforeCommit();
        const publish = options => group ? this.client.sendGroupMessage(recipient, body, options) : this.client.sendPrivateMessage(recipient, body, options);
        const result = media ? await submitMedia(context, publish) : await publish();
        return { ...result, ...(result?.message_id != null ? { id: String(result.message_id) } : {}) };
      } catch (error) {
        if (context.failure) throw context.failure;
        if (error instanceof SnowLumaApiError) throw Object.assign(new Error(error.retcode === 429 ? 'QQ_RATE_LIMITED' : 'SNOWLUMA_API_REJECTED'), {
          bizCode: error.retcode, httpStatus: context.httpStatus,
          transportStage: context.transportStage, transportAction: context.transportAction,
          transportCode: 'API_ERROR', ...apiFailureDetails(error),
        });
        // SDK transport errors can contain endpoint/token details in their causes.
        if (error instanceof SnowLumaError) throw Object.assign(new Error(error instanceof SnowLumaTimeoutError ? 'SNOWLUMA_TIMEOUT' : 'SNOWLUMA_TRANSPORT_FAILED'), {
          delivery: context.submitted ? 'uncertain' : 'not_submitted',
          transportStage: context.transportStage,
          transportAction: context.transportAction, httpStatus: context.httpStatus,
          transportCode: error instanceof SnowLumaTimeoutError ? 'TIMEOUT' : 'TRANSPORT_ERROR',
        });
        throw error;
      }
    });
  }
}
