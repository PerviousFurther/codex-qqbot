// Prompt construction only; authorization and execution remain in group-policy/conversation-requests.
export function groupTaskInstructions(trigger, { canReply }) {
  return `Collected group-message batch: reason=${trigger.reason}, messages=${trigger.status.pendingCount}, characters=${trigger.status.pendingChars}, chatRepliesAuthorized=${canReply}.`;
}
