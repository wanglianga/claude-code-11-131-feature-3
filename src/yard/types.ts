// 独立编组台（Marshalling Desk）领域类型
// ------------------------------------------------------------------
// 这里实现题目要求的「明确简化的抽象侧线规则」：侧线是栈，不是父任务里的
// 几何轨道。本模块不调用 src/engine 下的轨道 / 道岔 / 车列求解器，只复用
// ColorId 颜色枚举做车辆着色与颜色许可。
//
// 规则（与 solver.ts / validator.ts 严格一致）：
//  1. 来车按 cars（= 到达序列）身份逐节到达；下一节必须推入某条「未满且
//     颜色许可」的编号侧线顶端（栈顶）。
//  2. 任意时刻可从一条侧线顶端弹出一节到出场序列；只有该车身份正好等于
//     target[targetPos]（目标序列下一节）时该弹出才合法。
//  3. 不能跳取栈底，不能在侧线之间直接搬车。
//  4. 每条侧线容量为正整数；cars 与 target 必须是同一组唯一身份的排列。
//  5. 作者可把某条侧线锁定为「允许的车辆颜色集合」（allowedColors=null
//     表示不限）；身份永不合并，同色不同车仍按唯一 id 区分、不能错出。

import type { ColorId } from '../engine/types';

/** 一辆来车：id 是全局唯一身份（同色不同车 id 不同），color 用于颜色许可 */
export interface YardCar {
  id: string;
  color: ColorId;
}

/** 一条编号侧线的作者配置 */
export interface YardSiding {
  /** 稳定 id（持久化 / React key 用），如 's1' */
  id: string;
  /** 显示编号，如 '1' / '2' */
  name: string;
  /** 正整数容量（栈深上限） */
  capacity: number;
  /** 允许推入的颜色集合；null = 不限制颜色 */
  allowedColors: ColorId[] | null;
}

/** 编组题输入：到达序列（cars 顺序）+ 目标出场序列 + 侧线配置 */
export interface YardInput {
  name: string;
  /** 来车序列，顺序即逐节到达顺序；id 唯一 */
  cars: YardCar[];
  /** 目标出场身份序列；必须是 cars.id 的一个排列 */
  target: string[];
  /** 编号侧线（至少 1 条） */
  sidings: YardSiding[];
}

/**
 * 完整搜索状态。
 * - arrived：已到达并已推入的车数（下一来车下标 = arrived）
 * - targetPos：已出场车数（下一目标下标 = targetPos），出场前缀即 target.slice(0, targetPos)
 * - sidings：每条编号侧线自底到顶的身份序列，末尾为栈顶；顺序按侧线编号固定，
 *   绝不按容量或内容互换侧线来归并状态。
 */
export interface YardState {
  arrived: number;
  targetPos: number;
  sidings: string[][];
}

export type YardActionKind = 'push' | 'pop';

/** 一个原子动作；siding 为 sidings 数组下标（0 基，对应编号 1..k） */
export interface YardAction {
  kind: YardActionKind;
  siding: number;
  /** push 时为 arrival[arrived]；pop 时为被弹出的栈顶身份 */
  carId: string;
}

/** 某一步执行前后的完整可快照状态（供候选计划逐步骤留痕与独立验证） */
export interface YardSnapshot {
  arrivedPos: number;
  targetPos: number;
  /** 已出场前缀（身份序列） */
  exitPrefix: string[];
  /** 各侧线自底到顶有序内容的深拷贝 */
  sidings: string[][];
}

/** 计划中的一步：动作 + 前后快照 + 人类可读说明 */
export interface YardStep {
  index: number;
  action: YardAction;
  before: YardSnapshot;
  after: YardSnapshot;
  note: string;
}

export type SolveAlgorithm = 'dfs' | 'layered';

/**
 * 求解结论三态：
 * - solved：找到完整计划且通过独立验证器（steps 非空、verified=true）
 * - unsolvable：搜索穷尽全部可达状态仍无完整计划（这才是无解证明）
 * - incomplete：展开预算先耗尽且未得完整计划；不是无解证明，也不含完整方案
 */
export type SolveStatus = 'solved' | 'unsolvable' | 'incomplete';

export interface SearchStats {
  algorithm: SolveAlgorithm;
  /**
   * 状态展开次数（为某状态枚举动作的次数）。
   * DFS 不跨分支记已见，同一余局在不同路径上重复展开会被重复计数；
   * layered 合并后每个不同状态只展开一次。
   */
  expansions: number;
  /**
   * 峰值保留状态数：
   * DFS = 当前路径栈的最大帧数（只保留当前路径与各层未试动作）；
   * layered = seen 已见状态表的峰值大小（全部已见状态 + 首次前驱都保留）。
   */
  peakRetainedStates: number;
  /** layered：当前前沿的峰值大小 */
  peakFrontier: number;
  /** layered：合并去重后的已见状态总数（= peakRetainedStates 的终值） */
  distinctStates: number;
  /** 找到解 / 穷尽时的最大动作深度（步数） */
  maxDepth: number;
  /** 实际使用的展开预算上限；null 表示不限（穷尽） */
  budget: number | null;
  /** 搜索耗时毫秒 */
  elapsedMs: number;
  /** DFS 专用：每个状态 key 被展开的次数（用于核对余局重走） */
  keyExpansionCounts?: Record<string, number>;
  /** DFS 专用：到达的死端帧数（含重复余局） */
  deadEndFrames?: number;
}

/** 代表性阻断点（穷尽无解时给作者看的具体栈序阻断，而非面积/容量总和） */
export interface BlockageReport {
  /** 从初始状态到该阻断态实际走过的动作序列 */
  path: YardAction[];
  state: YardSnapshot;
  title: string;
  lines: string[];
}

export interface PlanValidationIssue {
  step: number;
  errors: string[];
}

/** 独立验证器结论 */
export interface PlanValidation {
  ok: boolean;
  /** 输入本身是否合法（排列 / 容量 / 颜色等） */
  inputValid: boolean;
  inputErrors: string[];
  stepIssues: PlanValidationIssue[];
  errors: string[];
  /** 逐步核对通过的步数 */
  checkedSteps: number;
  finalOk: boolean;
}

/** 一次求解的完整产物（可序列化保存为计划档案） */
export interface YardOutcome {
  /** 输入指纹；输入任何关键字段变化都会使旧计划失效 */
  fingerprint: string;
  algorithm: SolveAlgorithm;
  status: SolveStatus;
  /** 仅 solved 时有完整步骤（每步含前后快照） */
  steps: YardStep[];
  stats: SearchStats;
  validation: PlanValidation | null;
  /** 仅 unsolvable 时的代表性具体阻断 */
  blockage: BlockageReport | null;
  /** incomplete 时已展开数等预算信息已在 stats 中 */
  createdAt: number;
}

/** IndexedDB 编组档案记录（输入与计划可分别另存） */
export interface YardDocRecord {
  id: string;
  kind: 'input' | 'plan';
  name: string;
  updatedAt: number;
  input: YardInput;
  /** kind='plan' 时保存的求解产物 */
  outcome?: YardOutcome;
}
