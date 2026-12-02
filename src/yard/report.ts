// 编组关卡说明导出：只有通过独立验证器的完整计划才能生成。
// 输出 Markdown 文本（可另存为 .md），包含规则声明、输入配置、逐步前后快照
// 与搜索统计；明确标注抽象栈规则边界，不冒称可在父任务轨道直接驾驶。

import type { ColorId } from '../engine/types';
import { COLORS } from '../engine/types';
import type { YardOutcome, YardInput, YardSnapshot } from './types';
import { actionLabel } from './solver';

function colorText(c: ColorId): string {
  return COLORS[c]?.name ?? c;
}

function snapshotLine(snap: YardSnapshot, input: YardInput): string {
  const lines = input.sidings.map((spec, i) => {
    const stack = snap.sidings[i] ?? [];
    return `${spec.name}号侧线[底→顶: ${stack.length ? stack.join(' > ') : '空'}]`;
  });
  return `到达位 ${snap.arrivedPos}/${input.cars.length}；出场前缀 [${snap.exitPrefix.join(', ') || '空'}]；${lines.join('；')}`;
}

export function buildLevelSpecMarkdown(input: YardInput, outcome: YardOutcome): string {
  const L: string[] = [];
  L.push(`# 编组练习关卡说明 · ${input.name}`);
  L.push('');
  L.push('> 本说明由「调车轨道工坊 · 独立编组台」生成。它采用**明确简化的抽象侧线栈规则**：');
  L.push('> 侧线是栈，来车按给定身份序列逐节到达，下一节必须推入某条未满且颜色许可的侧线顶端；');
  L.push('> 任何时刻只能从侧线顶端弹出一节，且该车必须正是目标序列下一节；不能跳取栈底、不能在侧线间直接搬车。');
  L.push('> 本计划是抽象编组顺序，**不代表可在主棋盘任意父任务轨道上直接驾驶**的几何布局。');
  L.push('');
  L.push('## 1. 输入');
  L.push('');
  L.push(`- 来车到达序列（共 ${input.cars.length} 节，身份唯一）：${input.cars.map((c) => `${c.id}(${colorText(c.color)})`).join(' → ')}`);
  L.push(`- 目标出场序列：${input.target.join(' → ')}`);
  L.push('- 侧线配置：');
  for (const s of input.sidings) {
    L.push(
      `  - ${s.name} 号侧线（id=${s.id}）：容量 ${s.capacity}；颜色许可 ${s.allowedColors === null ? '不限' : `仅 ${s.allowedColors.map(colorText).join('/')}`}`,
    );
  }
  L.push('');
  L.push('## 2. 求解与验证');
  L.push('');
  L.push(`- 搜索路线：${outcome.algorithm === 'layered' ? '按动作数分层合并 BFS（已见状态与首次前驱保留，同余局只展开一次）' : '单路径深度优先 DFS（仅保留当前路径与各层未试动作，不跨分支记已见）'}`);
  L.push(`- 结论：${outcome.status === 'solved' ? '找到完整可行计划' : outcome.status === 'unsolvable' ? '穷尽可达状态判定无解' : '预算耗尽未完成'}`);
  L.push(`- 展开次数：${outcome.stats.expansions}；峰值保留状态数：${outcome.stats.peakRetainedStates}；预算上限：${outcome.stats.budget === null ? '不限（穷尽）' : outcome.stats.budget}`);
  L.push(`- 独立验证器：${outcome.validation?.ok ? `通过（逐步核对 ${outcome.validation.checkedSteps} 步前后快照与全部规则）` : '未通过'}`);
  L.push('');
  if (outcome.status === 'solved' && outcome.steps.length > 0) {
    L.push('## 3. 完整操作次序（逐步留痕）');
    L.push('');
    L.push('| 步 | 动作 | 执行前状态 | 执行后状态 |');
    L.push('| --- | --- | --- | --- |');
    outcome.steps.forEach((step) => {
      const act = actionLabel(step.action, input);
      L.push(`| ${step.index + 1} | ${act} | ${snapshotLine(step.before, input)} | ${snapshotLine(step.after, input)} |`);
    });
    L.push('');
    L.push('### 纯次序清单');
    L.push('');
    outcome.steps.forEach((step) => L.push(`${step.index + 1}. ${step.note}`));
    L.push('');
    L.push('## 4. 验证结论');
    L.push('');
    L.push('以上每一步均由独立验证器按抽象栈规则逐步重放，并比对每步前后各侧线有序内容、');
    L.push('已到达位置与出场前缀；最终出场序列与目标完全一致、所有侧线清空。');
  } else if (outcome.status === 'unsolvable' && outcome.blockage) {
    L.push('## 3. 无解的具体阻断');
    L.push('');
    L.push(`**${outcome.blockage.title}**`);
    L.push('');
    outcome.blockage.lines.forEach((line) => L.push('- ' + line));
    L.push('');
    L.push('该结论由搜索穷尽全部可达状态得到；代表性阻断路径动作：' + outcome.blockage.path.map((a) => actionLabel(a, input)).join(' → '));
  } else {
    L.push('## 3. 未完成');
    L.push('');
    L.push('搜索预算先耗尽且未得到完整计划；这不是无解证明，也不得把搜索中间前缀当作完整方案。');
  }
  L.push('');
  L.push(`---\n生成时间：${new Date(outcome.createdAt).toLocaleString('zh-CN')} · 调车轨道工坊编组台`);
  return L.join('\n');
}

/** 触发浏览器下载文本文件 */
export function downloadTextFile(filename: string, text: string, mime = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
