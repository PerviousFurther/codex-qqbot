import { GroupReplies } from './group-replies.mjs';

// Shared group transport and durable reservations; chat parts have a turn-owned sender.
export class GroupPush {
  constructor(groups, send, diagnose, onState, errorDetails = () => ({})) {
    Object.assign(this, { groups, send, diagnose, onState, errorDetails });
  }
  replies(id, kind, metadata) {
    return new GroupReplies({ id, kind, ...metadata, groups: this.groups, send: this.send, diagnose: this.diagnose, onState: this.onState, errorDetails: this.errorDetails });
  }
}
