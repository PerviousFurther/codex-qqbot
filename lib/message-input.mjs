import { hasMessageParts } from './message-records.mjs';

// Only verified administrator private input has command semantics.
export const commandText = (value, who) => who?.admin && who.private && value === '切换模型' ? '/models' : value;
export const isCommandText = (value, who) => !!(who?.admin && who.private && commandText(value?.trim() ?? '', who).startsWith('/'));
export function messageText(message, who) {
  return commandText(message.content?.trim() || (hasMessageParts(message)
    ? '［本条QQ消息没有文字正文，已投递的内容见消息结构。］' : ''), who);
}
