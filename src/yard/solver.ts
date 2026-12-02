// 编组台求解器：明确简化的抽象栈规则 + 两种受控搜索路线。
//
// 路线 A —— 单路径深度优先（solveDfs）：
//   显式帧栈，每帧保存当前状态与该层「按固定顺序生成、尚未试完」的动作；
//   死端退到最近仍有未试动作的祖先；状态靠不可变拷贝 + 弹帧天然撤回入栈/出栈；
//   不做跨分支已见状态记忆。代价：不同入出交错形成的同一余局会被重复重算。
//
// 路线 B —— 按动作数分层合并（solveLayered）：
//   BFS 层推进；seen 保存全部已见状态与首次到达前驱（BFS 首次即最短深度），
//   同一完整状态合并后只展开一次；保留前沿与全部已见状态，浏览器内存占用更大。
//
// 两条路线都：找到第一份完整计划即返回（不承诺最优 / 不承诺前缀）；预算先耗尽
// 且未得完整计划 → status='incomplete'（保持未完成，绝非无解证明）；只有把可达
// 状态穷尽仍无目标 → status='unsolvable'。贪心 / 单次走不通不能作为无解证明。
//
// 本文件是独立实现，不调用 src/engine 的轨道兄弟求解器，只共享 ColorId 颜色枚举。

import type { ColorId } from '../engine/types';
import {
  BlockageReport,
  YardAction,
  YardInput,
  YardOutcome,
  YardSnapshot,
  YardState,
  YardStep,
  SolveAlgorithm,
  SolveStatus,
  SearchStats,
} from './types';
import { validateInput, validatePlan } from './validator';

// ---------------- 输入指纹与状态工具 ----------------

/** 输入指纹：所有影响规则的字段参与；名称不参与 */
export function fingerprintInput(input: YardInput): string {
  const norm = {
    cars: input.cars.map((c) => [c.id, c.color]),
    target: [...input.target],
    sidings: input.sidings.map((s) => [
      s.id,
      s.name,
      s.capacity,
      s.allowedColors === null ? null : [...s.allowedColors],
    ]),
  };
  return JSON.stringify(norm);
}

export function initialState(input: YardInput): YardState {
  return { arrived: 0, targetPos: 0, sidings: input.sidings.map(() => [] as string[]) };
}

/**
 * 完整状态键：下一来车位置 + 下一目标位置 + 每条编号侧线自底到顶的有序身份。
 * 不使用「剩余容量」之类的摘要，也不把侧线互换归并（编号是规则的一部分）。
 */
export function stateKey(s: YardState): string {
  return `${s.arrived}|${s.targetPos}|${s.sidings.map((stk) => stk.join('>')).join('/')}`;
}

export function snapshotOf(s: YardState, input: YardInput): YardSnapshot {
  return {
    arrivedPos: s.arrived,
    targetPos: s.targetPos,
    exitPrefix: input.target.slice(0, s.targetPos),
    sidings: s.sidings.map((stk) => [...stk]),
  };
}

export function isGoal(s: YardState, input: YardInput): boolean {
  return s.targetPos === input.target.length && s.arrived === input.cars.length;
}

/** 侧线颜色许可 */
export function colorAllowed(siding: YardInput['sidings'][number], color: ColorId): boolean {
  return siding.allowedColors === null || siding.allowedColors.includes(color);
}

/**
 * 按题目指定顺序生成合法动作：
 *  1) 先依侧线编号 0..k-1 尝试「推入下一来车」（未满 + 颜色许可）；
 *  2) 再依侧线编号尝试「合法弹出」（栈顶身份正是目标序列下一节）。
 * 身份唯一，因此合法弹出至多一个；动作顺序对两条搜索路线完全一致，
 * 以便核对 DFS 重走余局、分层合并只展开一次。
 */
export function legalActions(s: YardState, input: YardInput): YardAction[] {
  const actions: YardAction[] = [];
  const n = input.cars.length;

  // 1) 入栈：下一节来车只能推入某条未满且颜色许可的侧线顶端
  if (s.arrived < n) {
    const car = input.cars[s.arrived];
    for (let i = 0; i < input.sidings.length; i++) {
      const spec = input.sidings[i];
      if (s.sidings[i].length >= spec.capacity) continue;
      if (!colorAllowed(spec, car.color)) continue;
      actions.push({ kind: 'push', siding: i, carId: car.id });
    }
  }

  // 2) 出栈：仅当某侧线栈顶正是目标序列下一节才可出场
  if (s.targetPos < input.target.length) {
    const wanted = input.target[s.targetPos];
    for (let i = 0; i < input.sidings.length; i++) {
      const stk = s.sidings[i];
      if (stk.length === 0) continue;
      const top = stk[stk.length - 1];
      if (top === wanted) actions.push({ kind: 'pop', siding: i, carId: top });
    }
  }
  return actions;
}

/** 纯函数式应用动作，返回新状态（侧线数组不可变更新） */
export function applyAction(s: YardState, a: YardAction): YardState {
  const sidings = s.sidings.map((stk) => [...stk]);
  if (a.kind === 'push') {
    sidings[a.siding].push(a.carId);
    return { arrived: s.arrived + 1, targetPos: s.targetPos, sidings };
  }
  const stk = sidings[a.siding];
  const top = stk.pop();
  if (top !== a.carId) throw new Error(`applyAction: 弹出身份不一致 ${top} !== ${a.carId}`);
  return { arrived: s.arrived, targetPos: s.targetPos + 1, sidings };
}

export function actionLabel(a: YardAction, input: YardInput): string {
  const name = input.sidings[a.siding]?.name ?? String(a.siding + 1);
  if (a.kind === 'push') return `${a.carId} 入 ${name} 号侧线`;
  return `${a.carId} 出 ${name} 号侧线`;
}

// ---------------- 计划步骤构建 ----------------

interface Edge {
  action: YardAction;
  before: YardSnapshot;
  after: YardSnapshot;
}

function buildSteps(edges: Edge[], input: YardInput): YardStep[] {
  return edges.map((e, i) => {
    let note: string;
    if (e.action.kind === 'push') {
      const car = input.cars.find((c) => c.id === e.action.carId);
      const colorText = car ? `（${car.color} 色）` : '';
      note = `第 ${i + 1} 步：来车 ${e.action.carId}${colorText} 按到达序列推入 ${input.sidings[e.action.siding].name} 号侧线顶端`;
    } else {
      const ordinal = e.before.targetPos + 1;
      note = `第 ${i + 1} 步：${input.sidings[e.action.siding].name} 号侧线顶端 ${e.action.carId} 弹出，成为出场序列第 ${ordinal} 节（目标要求 ${input.target[ordinal - 1]}）`;
    }
    return { index: i, action: e.action, before: e.before, after: e.after, note };
  });
}

// ---------------- 阻断诊断（具体栈序原因） ----------------

function locateCar(s: YardState, carId: string): { siding: number; index: number } | null {
  for (let i = 0; i < s.sidings.length; i++) {
    const j = s.sidings[i].indexOf(carId);
    if (j >= 0) return { siding: i, index: j };
  }
  return null;
}

/**
 * 对一个无合法动作的状态给出作者可读的具体阻断。
 * 重点描述「哪节车被压在栈里 / 目标下一节是谁 / 哪条线满或颜色不许可」，
 * 而不是只报总容量面积不足。
 */
export function diagnoseDeadState(input: YardInput, s: YardState, path: YardAction[]): BlockageReport {
  const lines: string[] = [];
  const n = input.cars.length;
  const snap = snapshotOf(s, input);
  const wanted = s.targetPos < input.target.length ? input.target[s.targetPos] : null;
  const nextArrival = s.arrived < n ? input.cars[s.arrived] : null;

  if (wanted !== null) {
    const occupiedTops = input.sidings
      .map((spec, i) => ({ spec, top: s.sidings[i][s.sidings[i].length - 1] ?? null }))
      .filter((x) => x.top !== null);
    const topDesc = occupiedTops.length
      ? occupiedTops.map((x) => `${x.spec.name} 号顶端=${x.top}`).join('；')
      : '所有侧线皆空';
    lines.push(`目标出场序列下一节要求 ${wanted}，当前各侧线顶端为：${topDesc}；没有任何侧线顶端正是 ${wanted}，不能弹出出场。`);

    const loc = locateCar(s, wanted);
    if (loc) {
      const depthFromTop = s.sidings[loc.siding].length - 1 - loc.index;
      if (depthFromTop > 0) {
        const above = s.sidings[loc.siding].slice(loc.index + 1);
        lines.push(
          `而 ${wanted} 在 ${input.sidings[loc.siding].name} 号侧线自底第 ${loc.index + 1} 节，上方压着 ${above.join('、')}；栈规则禁止跳取栈底/栈中，必须先弹出上方车辆，但它们都不是目标下一节，不能出场。`,
        );
      }
    } else if (nextArrival) {
      lines.push(`${wanted} 尚未到达：到达序列下一节是 ${nextArrival.id}，必须先让它及后续来车逐节到达，${wanted} 才可能入线。`);
    }
  }

  if (nextArrival) {
    const blocked: string[] = [];
    let anyEligibleWithRoom = false;
    for (let i = 0; i < input.sidings.length; i++) {
      const spec = input.sidings[i];
      const len = s.sidings[i].length;
      const full = len >= spec.capacity;
      const colorOk = colorAllowed(spec, nextArrival.color);
      if (!full && colorOk) anyEligibleWithRoom = true;
      const reasons: string[] = [];
      if (full) reasons.push(`容量 ${spec.capacity} 已占满（现 ${len} 节：[${s.sidings[i].join('>') || '空'}]）`);
      if (!colorOk) reasons.push(`颜色许可不含 ${nextArrival.color}（许可：${spec.allowedColors ? spec.allowedColors.join('/') : '不限'}）`);
      if (reasons.length) blocked.push(`${spec.name} 号侧线不可推入：${reasons.join('，')}`);
    }
    if (!anyEligibleWithRoom) {
      lines.push(`下一来车 ${nextArrival.id}（${nextArrival.color}色）没有任何可推入侧线：${blocked.join('；') || '无侧线'}。`);
    } else {
      lines.push(`下一来车 ${nextArrival.id} 尚有可推侧线，但当前不存在合法出栈；继续入栈只会加深栈序封闭，该余局不可完成。`);
    }
  } else {
    lines.push('所有来车均已到达，但仍有车辆滞留侧线且无法按目标顺序弹出。');
  }

  return {
    path: [...path],
    state: snap,
    title: wanted ? `栈序阻断：目标下一节 ${wanted} 无法成为任何侧线顶端` : '无合法动作且未完成出场',
    lines,
  };
}

// ---------------- 求解入口与预算 ----------------

export interface SolveOptions {
  algorithm: SolveAlgorithm;
  /** 展开次数预算上限（最多实际展开的状态数）；null/undefined = 不限（穷尽） */
  maxExpansions?: number | null;
  /** 最多保留多少个代表性阻断点（自检/UI 用） */
  maxBlockages?: number;
}

function baseStats(algorithm: SolveAlgorithm, budget: number | null, t0: number): SearchStats {
  return {
    algorithm,
    expansions: 0,
    peakRetainedStates: 1,
    peakFrontier: 0,
    distinctStates: 0,
    maxDepth: 0,
    budget,
    elapsedMs: 0,
  };
}

function finalizeOutcome(input: YardInput, outcome: YardOutcome): YardOutcome {
  if (outcome.status !== 'solved' || outcome.steps.length === 0) return outcome;
  // 求解器自带计划必须再过一遍独立验证器；验证不过不得作为完整方案交付
  const validation = validatePlan(input, outcome.steps);
  if (!validation.ok) {
    return { ...outcome, status: 'incomplete', steps: [], validation, blockage: null };
  }
  return { ...outcome, validation };
}

function makeOutcome(
  input: YardInput,
  algorithm: SolveAlgorithm,
  status: SolveStatus,
  steps: YardStep[],
  stats: SearchStats,
  blockage: BlockageReport | null,
): YardOutcome {
  return finalizeOutcome(input, {
    fingerprint: fingerprintInput(input),
    algorithm,
    status,
    steps,
    stats,
    validation: null,
    blockage,
    createdAt: Date.now(),
  });
}

function invalidInputOutcome(input: YardInput, algorithm: SolveAlgorithm, stats: SearchStats, t0: number, errors: string[]): YardOutcome {
  stats.elapsedMs = Date.now() - t0;
  // 输入非法不是「穷尽无解」也不是「预算未完成」；用 incomplete 载体并附输入校验错误，
  // UI 据此提示作者修正，绝不导出关卡说明。
  return {
    fingerprint: fingerprintInput(input),
    algorithm,
    status: 'incomplete',
    steps: [],
    stats,
    validation: {
      ok: false,
      inputValid: false,
      inputErrors: errors,
      stepIssues: [],
      errors,
      checkedSteps: 0,
      finalOk: false,
    },
    blockage: null,
    createdAt: Date.now(),
  };
}

// ---------------- 路线 A：单路径 DFS ----------------

interface DfsFrame {
  state: YardState;
  actions: YardAction[];
  /** 下一个未试动作下标；0 同时表示该帧尚未完成首次展开计数 */
  nextIdx: number;
  /** 到达本帧的边（根帧为 null） */
  edge: Edge | null;
  depth: number;
}

export function solveDfs(input: YardInput, opts: SolveOptions): YardOutcome {
  const t0 = Date.now();
  const budget = opts.maxExpansions == null ? null : Math.max(0, Math.floor(opts.maxExpansions));
  const maxBlockages = opts.maxBlockages ?? 3;
  const stats: SearchStats = { ...baseStats('dfs', budget, t0), keyExpansionCounts: {}, deadEndFrames: 0 };

  const inputCheck = validateInput(input);
  if (!inputCheck.ok) return invalidInputOutcome(input, 'dfs', stats, t0, inputCheck.errors);

  const root = initialState(input);
  const stack: DfsFrame[] = [
    { state: root, actions: legalActions(root, input), nextIdx: 0, edge: null, depth: 0 },
  ];
  stats.peakRetainedStates = 1;

  const blockages: BlockageReport[] = [];
  const pathEdges = (): Edge[] => stack.slice(1).map((f) => f.edge!).filter(Boolean);
  const pathActions = (): YardAction[] => pathEdges().map((e) => e.action);

  while (stack.length > 0) {
    const frame = stack[stack.length - 1];

    // 帧首次成为栈顶：计一次展开（DFS 不跨分支记已见，重复余局重复计数）
    if (frame.nextIdx === 0) {
      if (budget !== null && stats.expansions >= budget) {
        stats.elapsedMs = Date.now() - t0;
        return makeOutcome(input, 'dfs', 'incomplete', [], stats, null);
      }
      stats.expansions += 1;
      const k = stateKey(frame.state);
      stats.keyExpansionCounts![k] = (stats.keyExpansionCounts![k] ?? 0) + 1;
      stats.maxDepth = Math.max(stats.maxDepth, frame.depth);
      stats.peakRetainedStates = Math.max(stats.peakRetainedStates, stack.length);

      if (isGoal(frame.state, input)) {
        const steps = buildSteps(pathEdges(), input);
        stats.elapsedMs = Date.now() - t0;
        return makeOutcome(input, 'dfs', 'solved', steps, stats, null);
      }

      if (frame.actions.length === 0) {
        stats.deadEndFrames = (stats.deadEndFrames ?? 0) + 1;
        if (blockages.length < maxBlockages) {
          blockages.push(diagnoseDeadState(input, frame.state, pathActions()));
        }
      }
    }

    if (frame.nextIdx < frame.actions.length) {
      const action = frame.actions[frame.nextIdx];
      frame.nextIdx += 1;
      const before = snapshotOf(frame.state, input);
      const nextState = applyAction(frame.state, action);
      const after = snapshotOf(nextState, input);
      stack.push({
        state: nextState,
        actions: legalActions(nextState, input),
        nextIdx: 0,
        edge: { action, before, after },
        depth: frame.depth + 1,
      });
    } else {
      // 本层动作试完：弹帧 = 撤回进入该状态的入栈/出栈（状态由帧持有，无需显式 undo）
      stack.pop();
    }
  }

  stats.elapsedMs = Date.now() - t0;
  return makeOutcome(input, 'dfs', 'unsolvable', [], stats, blockages[0] ?? null);
}

// ---------------- 路线 B：分层合并 BFS ----------------

interface SeenNode {
  state: YardState;
  depth: number;
  parentKey: string | null;
  edge: Edge | null;
}

export function solveLayered(input: YardInput, opts: SolveOptions): YardOutcome {
  const t0 = Date.now();
  const budget = opts.maxExpansions == null ? null : Math.max(0, Math.floor(opts.maxExpansions));
  const maxBlockages = opts.maxBlockages ?? 3;
  const stats: SearchStats = { ...baseStats('layered', budget, t0), keyExpansionCounts: {} };

  const inputCheck = validateInput(input);
  if (!inputCheck.ok) return invalidInputOutcome(input, 'layered', stats, t0, inputCheck.errors);

  const root = initialState(input);
  const rootKey = stateKey(root);
  const seen = new Map<string, SeenNode>();
  seen.set(rootKey, { state: root, depth: 0, parentKey: null, edge: null });
  let frontier: YardState[] = [root];
  let depth = 0;
  stats.peakRetainedStates = 1;
  stats.peakFrontier = 1;

  const blockages: BlockageReport[] = [];

  const reconstruct = (goalKey: string): Edge[] => {
    const edges: Edge[] = [];
    let k: string | null = goalKey;
    while (k) {
      const node: SeenNode = seen.get(k)!;
      if (node.edge) edges.push(node.edge);
      k = node.parentKey;
    }
    edges.reverse();
    return edges;
  };

  while (frontier.length > 0) {
    const nextFrontier: YardState[] = [];

    for (const st of frontier) {
      if (budget !== null && stats.expansions >= budget) {
        stats.elapsedMs = Date.now() - t0;
        return makeOutcome(input, 'layered', 'incomplete', [], stats, null);
      }
      stats.expansions += 1;
      const k = stateKey(st);
      stats.keyExpansionCounts![k] = (stats.keyExpansionCounts![k] ?? 0) + 1; // 合并后每 key 恰 1
      const node: SeenNode = seen.get(k)!;
      stats.maxDepth = Math.max(stats.maxDepth, node.depth);

      if (isGoal(st, input)) {
        const steps = buildSteps(reconstruct(k), input);
        stats.distinctStates = seen.size;
        stats.peakRetainedStates = seen.size;
        stats.elapsedMs = Date.now() - t0;
        return makeOutcome(input, 'layered', 'solved', steps, stats, null);
      }

      const actions = legalActions(st, input);
      if (actions.length === 0 && blockages.length < maxBlockages) {
        blockages.push(diagnoseDeadState(input, st, reconstruct(k).map((e) => e.action)));
      }

      for (const action of actions) {
        const nextState = applyAction(st, action);
        const nk = stateKey(nextState);
        if (seen.has(nk)) continue; // 合并：保留首次到达（BFS 层序保证最短），只展开一次
        const edge: Edge = { action, before: snapshotOf(st, input), after: snapshotOf(nextState, input) };
        seen.set(nk, { state: nextState, depth: depth + 1, parentKey: k, edge });
        nextFrontier.push(nextState);
      }
    }

    depth += 1;
    frontier = nextFrontier;
    stats.peakFrontier = Math.max(stats.peakFrontier, frontier.length);
    stats.distinctStates = seen.size;
    stats.peakRetainedStates = seen.size; // 全部已见状态 + 首次前驱持续保留
  }

  stats.distinctStates = seen.size;
  stats.peakRetainedStates = seen.size;
  stats.elapsedMs = Date.now() - t0;
  return makeOutcome(input, 'layered', 'unsolvable', [], stats, blockages[0] ?? null);
}

export function solveYard(input: YardInput, opts: SolveOptions): YardOutcome {
  return opts.algorithm === 'dfs' ? solveDfs(input, opts) : solveLayered(input, opts);
}

// ---------------- 收敛余局审计（题目例 2 的核对工具） ----------------

export interface ConvergenceAudit {
  residualKey: string;
  residualLabel: string;
  prefixesConverge: boolean;
  prefixA: { label: string; key: string; state: YardState };
  prefixB: { label: string; key: string; state: YardState };
  dfs: {
    status: SolveStatus;
    expansions: number;
    peakRetainedStates: number;
    residualExpansions: number;
    distinctKeysExpanded: number;
    deadEndFrames: number;
    elapsedMs: number;
  };
  layered: {
    status: SolveStatus;
    expansions: number;
    peakRetainedStates: number;
    peakFrontier: number;
    distinctStates: number;
    residualExpansions: number;
    elapsedMs: number;
  };
}

/**
 * 专门核对例 2：A入1、A出、B入2 与 A入1、B入2、A出 两条前缀到达同一余局 R
 * （已来 2 节、已出 A、1 号侧线空、2 号侧线仅 B）。
 * 然后分别跑两种搜索（穷尽），统计 R 被展开次数：DFS 应 ≥2（重走），layered 恰 1。
 */
export function auditConvergence(input: YardInput): ConvergenceAudit {
  const s0 = initialState(input);
  const idxOf = (name: string) => input.sidings.findIndex((x) => x.name === name || x.id === name);
  const i1 = idxOf('1');
  const i2 = idxOf('2');
  const aId = input.cars[0].id;
  const bId = input.cars[1].id;

  // 前缀 A：A 入 1 → A 出 1 → B 入 2
  let a = s0;
  a = applyAction(a, { kind: 'push', siding: i1, carId: aId });
  a = applyAction(a, { kind: 'pop', siding: i1, carId: aId });
  a = applyAction(a, { kind: 'push', siding: i2, carId: bId });

  // 前缀 B：A 入 1 → B 入 2 → A 出 1
  let b = s0;
  b = applyAction(b, { kind: 'push', siding: i1, carId: aId });
  b = applyAction(b, { kind: 'push', siding: i2, carId: bId });
  b = applyAction(b, { kind: 'pop', siding: i1, carId: aId });

  const keyA = stateKey(a);
  const keyB = stateKey(b);
  const dfs = solveDfs(input, { algorithm: 'dfs' });
  const layered = solveLayered(input, { algorithm: 'layered' });

  return {
    residualKey: keyA,
    residualLabel: `已来 ${a.arrived} 节 · 已出 [${input.target.slice(0, a.targetPos).join('')}] · ` +
      a.sidings.map((stk, i) => `${input.sidings[i].name}号:[${stk.join('>') || '空'}]`).join(' / '),
    prefixesConverge: keyA === keyB,
    prefixA: { label: 'A入1 → A出 → B入2', key: keyA, state: a },
    prefixB: { label: 'A入1 → B入2 → A出', key: keyB, state: b },
    dfs: {
      status: dfs.status,
      expansions: dfs.stats.expansions,
      peakRetainedStates: dfs.stats.peakRetainedStates,
      residualExpansions: dfs.stats.keyExpansionCounts?.[keyA] ?? 0,
      distinctKeysExpanded: Object.keys(dfs.stats.keyExpansionCounts ?? {}).length,
      deadEndFrames: dfs.stats.deadEndFrames ?? 0,
      elapsedMs: dfs.stats.elapsedMs,
    },
    layered: {
      status: layered.status,
      expansions: layered.stats.expansions,
      peakRetainedStates: layered.stats.peakRetainedStates,
      peakFrontier: layered.stats.peakFrontier,
      distinctStates: layered.stats.distinctStates,
      residualExpansions: layered.stats.keyExpansionCounts?.[keyA] ?? 0,
      elapsedMs: layered.stats.elapsedMs,
    },
  };
}
