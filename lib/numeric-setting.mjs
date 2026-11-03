import { action, interaction } from './interaction.mjs';

export function settingNumber(raw, { min, max }) {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && (max === undefined || value <= max) ? value : null;
}

export function numericSetting({ environment, spec, current, command, back, notice = '' }) {
  const range = spec.max === undefined ? '非负整数，0 表示不限，无额外上限' : `${spec.min}～${spec.max} 的整数`;
  return interaction(`${environment}\n${spec.title}：${current}\n允许填写${range}。\n复制“编辑数值”对应的指令，在指令末尾填写新数值，再发送。${notice ? `\n\n${notice}` : ''}`, [
    [action('编辑数值', `${command} ${current}`, { enter: false, editCommand: command, input: { label: spec.title, example: String(current),
      hint: `${environment}；当前值 ${current}，允许填写${range}。` } })],
    spec.presets.map(value => action(String(value), `${command} ${value}`)), [back],
  ]);
}
