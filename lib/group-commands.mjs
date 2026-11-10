import { validateControls } from './interaction.mjs';

// Only group target positions are translated. Resource IDs, confirmation tokens
// and free-form values remain exactly as their owning modules supplied them.
function groupArgument(words) {
  if (words[0] === '/group') return 2;
  if (['/group-model', '/group-models', '/group-thinking', '/group-memory'].includes(words[0])) return 1;
  if (['/files', '/media'].includes(words[0]) && !['current', 'shared'].includes(words[1])) return 1;
  return null;
}
export class GroupCommands {
  constructor() { this.groupNumber = async () => null; this.groupId = async () => null; }
  async translate(text, incoming) {
    const matches = [...text.matchAll(/\S+/g)];
    const index = groupArgument(matches.map(item => item[0]));
    const item = index === null ? null : matches[index];
    if (!item) return { text };
    let value;
    if (incoming && /^[1-9]\d{4,15}$/.test(item[0])) {
      value = await this.groupId(item[0]);
      if (!value) return { error: '未找到这个群号，请先发送 /groups 刷新列表。' };
    } else if (!incoming && /^[a-f0-9]{32}$/.test(item[0])) value = await this.groupNumber(item[0]);
    return { text: value ? text.slice(0, item.index) + value + text.slice(item.index + item[0].length) : text };
  }
  async prepare(controls) {
    validateControls(controls);
    const rows = [];
    for (const row of controls.rows) {
      const items = [];
      for (const item of row) items.push({ ...item, command: (await this.translate(item.command, false)).text,
        ...(item.editCommand ? { editCommand: (await this.translate(item.editCommand, false)).text } : {}) });
      rows.push(items);
    }
    return { ...controls, rows };
  }
  resolve(text) { return this.translate(text, true); }
}
