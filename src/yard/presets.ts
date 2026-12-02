// 编组台内置样例：题目强制核对的四组例子 + 颜色许可样例。
// 这些数据同时被 Vitest、应用内「编组规则自检」和界面「载入样例」使用，
// 保证 README / 自检 / 测试引用的是同一份输入。

import type { ColorId } from '../engine/types';
import { YardInput } from './types';

let presetSeq = 0;
/** 生成一个稳定的样例 id（仅用于 React key / 存档名，不参与指纹） */
export function presetId(prefix: string): string {
  presetSeq += 1;
  return `${prefix}-${presetSeq}`;
}

function car(id: string, color: ColorId) {
  return { id, color };
}

function siding(name: string, capacity: number, allowedColors: ColorId[] | null = null) {
  return { id: `s-${name}`, name, capacity, allowedColors };
}

/**
 * 例 1 主例：来车 A、B、C；目标 B、A、C；两条容量 2、无颜色限制侧线。
 * 题目要求给出实际入栈出栈次序（求解器按固定动作顺序产出，见测试/自检）。
 */
export const YARD_EX1_TWO_CAP2: YardInput = {
  name: '例1 · A B C → B A C（两条容量2）',
  cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green')],
  target: ['B', 'A', 'C'],
  sidings: [siding('1', 2), siding('2', 2)],
};

/** 例 1 变体：只有一条容量 2 侧线 —— 仍可行（栈序可安排 B 先出） */
export const YARD_EX1_ONE_CAP2: YardInput = {
  name: '例1变体 · 仅一条容量2侧线（仍可行）',
  cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green')],
  target: ['B', 'A', 'C'],
  sidings: [siding('1', 2)],
};

/** 例 1 阻断变体：只有一条容量 1 侧线 —— 具体栈序阻断，需另一条侧线 */
export const YARD_EX1_ONE_CAP1: YardInput = {
  name: '例1阻断 · 仅一条容量1侧线（需另一侧线）',
  cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green')],
  target: ['B', 'A', 'C'],
  sidings: [siding('1', 1)],
};

/** 例 1 补救：两条容量 1 侧线 —— A、B 分占两线，B 先出，可行 */
export const YARD_EX1_TWO_CAP1: YardInput = {
  name: '例1补救 · 两条容量1侧线（分线后可行）',
  cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green')],
  target: ['B', 'A', 'C'],
  sidings: [siding('1', 1), siding('2', 1)],
};

/**
 * 例 2：来车 A B C D E；目标 A E B C D；两条容量 2、无颜色限制。
 * 两条前缀 A入1→A出→B入2 与 A入1→B入2→A出 到达同一余局 R：
 * 已来 2 节、已出 A、1 号线空、2 号线仅 B；R 之后穷尽无解。
 */
export const YARD_EX2_ABCDE: YardInput = {
  name: '例2 · ABCDE → AEBCD（两条容量2，余局合并）',
  cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green'), car('D', 'yellow'), car('E', 'purple')],
  target: ['A', 'E', 'B', 'C', 'D'],
  sidings: [siding('1', 2), siding('2', 2)],
};

/**
 * 颜色许可样例：R1/R2 同为红色但身份不同；1 号侧线只许红色（容量2），
 * 2 号侧线只许蓝色（容量2）。目标要求 R2 先于 R1 出场，正好考验
 * 「颜色锁定但身份不合并、同色不同车不能错出」。
 */
export const YARD_COLOR_LOCK_OK: YardInput = {
  name: '颜色锁定 · 同色 R1/R2 身份独立（红+蓝分线）',
  cars: [car('R1', 'red'), car('R2', 'red'), car('B1', 'blue')],
  target: ['R2', 'R1', 'B1'],
  sidings: [siding('1', 2, ['red']), siding('2', 2, ['blue'])],
};

/** 颜色许可阻断样例：唯一侧线只许蓝色，首车却是红色 → 根状态即无合法动作 */
export const YARD_COLOR_LOCK_BLOCKED: YardInput = {
  name: '颜色锁定阻断 · 侧线只许蓝色而首车为红色',
  cars: [car('R1', 'red'), car('B1', 'blue')],
  target: ['B1', 'R1'],
  sidings: [siding('1', 2, ['blue'])],
};

export interface YardPreset {
  id: string;
  label: string;
  hint: string;
  input: YardInput;
}

export const YARD_PRESETS: YardPreset[] = [
  {
    id: 'ex1-two-cap2',
    label: '例1：ABC→BAC · 两线容量2',
    hint: '题目主例：两种搜索都应找到 6 步计划；DFS 按固定动作顺序给出实际入出次序。',
    input: YARD_EX1_TWO_CAP2,
  },
  {
    id: 'ex1-one-cap2',
    label: '例1变体：单线容量2仍可行',
    hint: '唯一容量 2 栈可让 A、B 同栈并按 B→A 顺序弹出；DFS 会先试错一个 C 压顶分支再回溯。',
    input: YARD_EX1_ONE_CAP2,
  },
  {
    id: 'ex1-one-cap1',
    label: '例1阻断：单线容量1',
    hint: 'A 被迫占满唯一容量 1 线，目标首节 B 无法先出、B 也无处可推：显示具体栈序阻断。',
    input: YARD_EX1_ONE_CAP1,
  },
  {
    id: 'ex1-two-cap1',
    label: '例1补救：两线容量1',
    hint: '增加第二条容量 1 侧线后 A/B 分占，B 先出即解锁。',
    input: YARD_EX1_TWO_CAP1,
  },
  {
    id: 'ex2-abcde',
    label: '例2：ABCDE→AEBCD 余局',
    hint: '两条入出交错前缀汇合于同一余局 R；DFS 重复展开 R，分层合并只展开一次；穷尽无解。',
    input: YARD_EX2_ABCDE,
  },
  {
    id: 'color-lock-ok',
    label: '颜色锁定：同色异身份',
    hint: '侧线按颜色许可，但 R1/R2 仍是两辆车；计划必须按身份 R2→R1 出场。',
    input: YARD_COLOR_LOCK_OK,
  },
  {
    id: 'color-lock-blocked',
    label: '颜色锁定阻断',
    hint: '侧线颜色白名单与来车颜色冲突，根状态即被具体颜色原因阻断。',
    input: YARD_COLOR_LOCK_BLOCKED,
  },
];

/** 深拷贝一份样例，避免编辑污染常量 */
export function cloneYardInput(input: YardInput): YardInput {
  return structuredClone(input);
}

/** 空白自定义输入（作者从这里开始） */
export function createBlankYardInput(): YardInput {
  return {
    name: '我的编组题',
    cars: [car('A', 'red'), car('B', 'blue'), car('C', 'green')],
    target: ['B', 'A', 'C'],
    sidings: [siding('1', 2), siding('2', 2)],
  };
}
