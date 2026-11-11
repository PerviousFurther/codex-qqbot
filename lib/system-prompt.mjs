import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SerialQueue } from './serial-queue.mjs';
import { action, controls, interaction } from './interaction.mjs';
import { redactCredentials } from './policy.mjs';

export const DEFAULT_SYSTEM_PROMPT = await readFile(new URL('./system-prompt.md', import.meta.url), 'utf8');
const MAX_BYTES = 64 * 1024;
const valid = text => typeof text === 'string' && text.trim() && Buffer.byteLength(text) <= MAX_BYTES
  && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text);

// Only administrator-private commands edit the global prompt. No model/file tool writes this state.
export class SystemPromptSettings {
  constructor(controller) {
    this.controller = controller; this.store = controller.store;
    this.path = join(this.store.root, 'system-prompt.json'); this.queue = new SerialQueue();
  }
  checkAdmin(scope) {
    if (this.controller.closed || !scope.startsWith('c2c:') || !this.controller.admins.includes(scope.slice(4)))
      throw new Error('ADMIN_ACCESS_REVOKED');
  }
  async read() {
    const saved = await this.store.read(this.path, null);
    if (saved === null || saved.text === null) return { text: DEFAULT_SYSTEM_PROMPT, custom: false };
    if (!valid(saved.text)) throw new Error('SYSTEM_PROMPT_STATE_INVALID');
    return { text: saved.text, custom: true };
  }
  async handle(scope, command) {
    this.checkAdmin(scope);
    const edit = /^\/system-prompt set ([\s\S]+)$/.exec(command);
    const reset = command === '/system-prompt reset';
    const view = /^\/system-prompt(?: view(?: ([1-9][0-9]*))?)?$/.exec(command);
    if (!edit && !reset && !view) return interaction('请发送 /system-prompt 查看，或发送 /system-prompt set 后接完整提示词。', [[controls.systemPrompt, controls.settings]]);
    let notice = '';
    if (edit || reset) {
      const text = edit ? redactCredentials(edit[1]) : null;
      if (edit && !valid(text)) return interaction('提示词不能为空，不能包含控制字符，最多 64 KiB。原提示词未改动。', [[controls.systemPrompt, controls.settings]]);
      await this.queue.run(async () => { this.checkAdmin(scope); await this.store.write(this.path, { text }); });
      notice = '已保存，所有私聊和群聊下一轮生效；当前任务继续使用原提示词。\n';
    }
    await this.queue.idle; this.checkAdmin(scope);
    const saved = await this.read();
    const pages = Math.max(1, Math.ceil(saved.text.length / 3000));
    const page = Math.min(pages, Number(view?.[1] ?? 1));
    const navigation = [];
    if (page > 1) navigation.push(action('上一页', `/system-prompt view ${page - 1}`));
    if (page < pages) navigation.push(action('下一页', `/system-prompt view ${page + 1}`));
    navigation.push(controls.persona, controls.settings);
    return interaction(`${notice}## 系统提示词（${page}/${pages}）\n当前：${saved.custom ? '自定义' : '默认'} · ${Buffer.byteLength(saved.text)}/${MAX_BYTES} 字节\n全局生效，替换全部行为指引；人设单独设置。后端权限、工具协议和最终输出格式仍由程序执行。\n\n${saved.text.slice((page - 1) * 3000, page * 3000)}`, [
      [action('编辑完整提示词', '/system-prompt set', { enter: false, input: { label: '完整提示词', example: '填写完整的系统提示词，可包含换行', hint: '整体替换，不是追加；最多 64 KiB，下一轮生效。' } })],
      [action('恢复默认提示词', '/system-prompt reset')], navigation,
    ]);
  }
}
