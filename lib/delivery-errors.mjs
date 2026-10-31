// Stable delivery rejection contract; channel adapters normalize protocol-specific errors.
export function deliveryRateLimited(error) {
  return error?.message === 'QQ_RATE_LIMITED' || error?.httpStatus === 429;
}
// Backend-tagged post-submission uncertainty ends this attempt, not future turns.
export function deliveryUnconfirmed(error) {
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
    ...(['TIMEOUT', 'TRANSPORT_ERROR'].includes(error?.transportCode) ? { transportCode: error.transportCode } : {}),
  };
}
export class DeliveryDiagnostics {
  isRateLimited(error) { return deliveryRateLimited(error); }
  errorDetails(error) { return deliveryMetadata(error); }
  format(title, error) {
    const details = this.errorDetails(error);
    return [details.delivery === 'uncertain' ? '消息发送结果未确认：可能已经送达，请勿重发。' : title,
      ...(details.transportStage ? [`阶段：${details.transportStage === 'upload' ? '上传' : '最终提交'}`] : []),
      ...(details.transportCode === 'TIMEOUT' ? ['本地请求等待回执超时。'] : []),
      `HTTP：${details.httpStatus ?? '未返回'}`, `错误码：${details.bizCode ?? '未返回'}`].join('\n');
  }
}
