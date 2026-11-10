import { assertRecordContent } from './record.mjs';

// Pure presentation of an already authorized, redacted message projection.
// References remain leaves; rendering never acquires bodies or media.
const label = value => String(value).replace(/[\r\n\t]/g, ' ').replace(/\[/g, '［').replace(/\]/g, '］');
const present = values => values.filter(value => value !== null && value !== undefined && value !== '').map(label).join(' | ');

function heading(record) {
  const speaker = record.speaker;
  return present([record.messageId, record.timestamp, speaker?.name,
    speaker?.openid && `speaker=${speaker.openid}`, speaker?.role,
    speaker?.isBotAdmin === true ? 'bot administrator' : null,
    record.relation, record.status,
    record.embedded ? 'unverified embedded identity' : null,
    record.source === 'qq_interaction_notice' ? 'QQ interaction' : null,
    record.botMentioned === true ? 'bot mentioned' : null]);
}

export function messageText(record) {
  if (record.type === 'record_ref') return `[record_ref${heading(record) ? ` | ${heading(record)}` : ''}; body not expanded]`;
  const parts = record.components.map(item => {
    if (item.type === 'record' || item.type === 'record_ref') return messageText(item);
    if (item.type === 'text') return item.text;
    if (item.type === 'card') return `${item.text || `[${present([item.cardType || 'card', item.title || item.prompt || item.description])}]`}${item.messageId ? ` [details: ${label(item.messageId)}]` : ''}${item.url ? `\n${item.url}` : ''}`;
    if (item.type === 'mentions') return `[Mentions: ${item.items.map(person => present([
      person.everyone ? 'everyone' : null, person.isBot ? 'bot' : null, person.name, person.openid,
    ])).join('; ')}]`;
    if (['image', 'audio', 'video', 'file'].includes(item.type)) return `[${present([item.type,
      item.id && `attachment://${item.id}`, item.imageId && `image_id=${item.imageId}`, item.filename,
      item.contentType, item.size != null ? `${item.size} bytes` : null,
      item.type === 'image' && !item.imageId ? 'image reference unavailable' : null,
    ])}]${item.transcript?.text ? `\n[Unverified ${label(item.transcript.source || 'transcript')}]: ${item.transcript.text}` : ''}`;
    return `[Unsupported component: ${label(item.type || 'unknown')}]`;
  });
  return `[Message${heading(record) ? ` | ${heading(record)}` : ''}]\n${parts.join('\n')}\n[/Message]`;
}

export function conversationText({ text, messageContent, groupContext } = {}) {
  const messages = [];
  if (messageContent) messages.push(messageText(assertRecordContent(messageContent)));
  if (text && !messageContent) messages.push(text);
  for (const row of groupContext?.messages ?? []) {
    const message = assertRecordContent(row.message);
    messages.push(messageText(message.type === 'record_ref' ? message : { ...message,
      ...(message.timestamp != null && row.timestamp != null ? { timestamp: row.timestamp } : {}) }));
  }
  return messages.join('\n\n');
}
