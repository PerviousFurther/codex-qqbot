// Only fixed classifications and numeric protocol results may leave the adapter.
const platformReasons = {
  SEND_REJECTED: 'QQ 发送返回拒绝结果',
  NO_RESPONSE: 'SnowLuma 未获得底层发送响应',
  UNKNOWN: 'SnowLuma 返回接口错误，原因未识别（未保留原文）',
};
const transportActions = new Set(['send_private_msg', 'send_group_msg', 'upload_private_file', 'upload_group_file',
  'upload_file_stream', 'friend_poke', 'group_poke', 'set_msg_emoji_like']);

// Stable delivery rejection contract; channel adapters normalize protocol-specific errors.
function deliveryRateLimited(error) {
  return error?.message === 'QQ_RATE_LIMITED' || error?.httpStatus === 429;
}
// Backend-tagged post-submission uncertainty ends this attempt, not future turns.
function deliveryUnconfirmed(error) {
  return error?.delivery === 'uncertain' && error.transportStage === 'submit';
}
export function deliveryRateLimitDetails(error) {
  if (!deliveryRateLimited(error)) return {};
  return { delivery: 'rejected', rate_limited: true, platform: deliveryMetadata(error) };
}
export function deliveryMetadata(error) {
  return {
    ...(Number.isInteger(error?.httpStatus) ? { httpStatus: error.httpStatus } : {}),
    ...(Number.isInteger(error?.bizCode) ? { bizCode: error.bizCode } : {}),
    ...(typeof error?.traceId === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(error.traceId) ? { traceId: error.traceId } : {}),
    ...(['uncertain', 'not_submitted'].includes(error?.delivery) ? { delivery: error.delivery } : {}),
    ...(['upload', 'submit'].includes(error?.transportStage) ? { transportStage: error.transportStage } : {}),
    ...(['TIMEOUT', 'TRANSPORT_ERROR', 'API_ERROR'].includes(error?.transportCode) ? { transportCode: error.transportCode } : {}),
    ...(transportActions.has(error?.transportAction) ? { transportAction: error.transportAction } : {}),
    ...(Object.hasOwn(platformReasons, error?.platformReason) ? { platformReason: error.platformReason } : {}),
    ...(Number.isSafeInteger(error?.platformCode) && error.platformCode >= -2147483648 && error.platformCode <= 2147483647 ? { platformCode: error.platformCode } : {}),
  };
}
export class DeliveryDiagnostics {
  errorDetails(error) { return deliveryMetadata(error); }
  format(title, error) {
    const details = this.errorDetails(error);
    return [details.delivery === 'uncertain' ? '消息发送结果未确认：可能已经送达，请勿重发。' : title,
      ...(details.transportStage ? [`阶段：${details.transportStage === 'upload' ? '上传' : '最终提交'}`] : []),
      ...(details.transportCode === 'TIMEOUT' ? ['本地请求等待回执超时。'] : []),
      ...(details.transportAction ? [`请求动作：${details.transportAction}`] : []),
      ...(details.platformReason ? [`平台原因：${platformReasons[details.platformReason]}`] : []),
      ...(details.platformCode !== undefined ? [`底层结果码：${details.platformCode}`] : []),
      `HTTP：${details.httpStatus ?? '未返回'}`, `错误码：${details.bizCode ?? '未返回'}`].join('\n');
  }
}

const cancellations = {
  foreground: new Set(['REPLY_TURN_EXPIRED']),
  group_reply: new Set(['REPLY_TURN_EXPIRED', 'FOREGROUND_PRIORITY', 'GROUP_NOT_AUTHORIZED',
    'GROUP_SENDING_PAUSED', 'GROUP_SENDING_BUSY', 'COLLECTION_DISABLED', 'NEW_GROUP_MESSAGE', 'ENGAGE_DISABLED', 'GROUP_MUTED']),
  routed_file: new Set(['REPLY_TURN_EXPIRED', 'GROUP_NOT_AUTHORIZED', 'GROUP_SENDING_PAUSED',
    'COLLECTION_DISABLED', 'ENGAGE_DISABLED', 'CONVERSATION_MAINTENANCE', 'GROUP_MUTED']),
  scheduled_reply: new Set(['REPLY_TURN_EXPIRED', 'GROUP_NOT_AUTHORIZED', 'GROUP_SENDING_PAUSED',
    'GROUP_SENDING_BUSY', 'COLLECTION_DISABLED', 'PRIVATE_CHAT_DISABLED', 'CONVERSATION_MAINTENANCE',
    'CONVERSATION_NOT_ALLOWED', 'REPLY_TARGET_NOT_ALLOWED', 'GROUP_MUTED']),
};

// Pure decisions only. Callers retain ownership of reservations, cancellation,
// persistence and notifications. A failed/uncertain attempt is never replayed.
// Paths describe the caller's lifecycle, not a second transport implementation.
// Preserve existing cancellation contracts: routed text stops only after owning
// a destination reservation; routed files also cover failures during preparation.
export function deliveryFailure(error, { path = 'reply', sent = 0, phase = 'send', reserved = false, reason = error?.message } = {}) {
  if (!['reply', 'file', 'foreground', 'group_reply', 'routed_reply', 'routed_file', 'scheduled_reply'].includes(path))
    throw new Error('DELIVERY_PATH_INVALID');
  const rateLimited = deliveryRateLimited(error);
  const unconfirmed = deliveryUnconfirmed(error);
  const explainImage = path === 'reply' && sent === 0 && error?.replyNotSubmitted === true && error.message === 'IMAGE_TOO_LARGE';
  const kind = rateLimited ? 'rate_limited' : unconfirmed ? 'unconfirmed' : explainImage ? 'image_too_large'
    : cancellations[path]?.has(reason) ? 'canceled' : 'failed';
  let code = /^[A-Z][A-Z0-9_]{2,79}$/.test(reason ?? '') ? reason : 'QQ_REPLY_FAILED';
  if (kind === 'rate_limited') code = 'QQ_RATE_LIMITED';
  else if (kind === 'unconfirmed') code = 'QQ_SEND_UNCONFIRMED';
  else if (kind !== 'canceled' && path === 'group_reply') code = phase === 'send' ? 'QQ_PUSH_FAILED' : 'GROUP_REPLY_STATE_WRITE_FAILED';
  return {
    kind, reason: code,
    endTurn: kind !== 'rate_limited' && kind !== 'image_too_large',
    stopTasks: kind === 'failed' && (path === 'group_reply'
      || path === 'routed_file' || ['routed_reply', 'scheduled_reply'].includes(path) && reserved),
  };
}
