// 编组台可执行自检目录：与 test/yard.solver.test.ts 共用同一套引擎与样例，
// 也被编组台内「🧪 编组规则自检」弹窗真实运行。每条断言都来自题目强制例子，
// 数字（展开次数 / 峰值保留状态数 / 余局重走次数）由确定性搜索产生并锁定。

import type { Assertion, CheckResult } from '../engine/scenarios';
import {
  auditConvergence,
  solveDfs,
  solveLayered,
  type ConvergenceAudit,
} from './solver';
import { validatePlan } from './validator';
import {
  YARD_COLOR_LOCK_BLOCKED,
  YARD_COLOR_LOCK_OK,
  YARD_EX1_ONE_CAP1,
  YARD_EX1_ONE_CAP2,
  YARD_EX1_TWO_CAP1,
  YARD_EX1_TWO_CAP2,
  YARD_EX2_ABCDE,
} from './presets';
import type { YardAction, YardInput, YardOutcome } from './types';
import * as idb from '../db/idb';

type Tuple = [kind: YardAction['kind'], siding: number, carId: string];

function actionTuples(o: YardOutcome): Tuple[] {
  return o.steps.map((s) => [s.action.kind, s.action.siding, s.action.carId] as Tuple);
}

function seqText(o: YardOutcome): string {
  return o.steps
    .map((s) => `${s.action.kind === 'push' ? '入' : '出'}${s.action.carId}@${s.action.siding + 1}号线`)
    .join(' → ');
}

function add(list: Assertion[], name: string, pass: boolean, detail: string): void {
  list.push({ name, pass: !!pass, detail });
}

function result(id: string, title: string, assertions: Assertion[], t0: number): CheckResult {
  const ok = assertions.every((a) => a.pass);
  return {
    id,
    title,
    ok,
    summary: ok ? `全部 ${assertions.length} 项断言通过` : `${assertions.filter((a) => !a.pass).length}/${assertions.length} 项失败`,
    assertions,
    ms: Date.now() - t0,
  };
}

// ---------------- Y1. 例 1 主例：ABC→BAC 两线容量 2 ----------------

function checkEx1TwoCap2(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];
  const input = YARD_EX1_TWO_CAP2;
  const dfs = solveDfs(input, { algorithm: 'dfs' });
  const layered = solveLayered(input, { algorithm: 'layered' });

  const expectedDfs: Tuple[] = [
    ['push', 0, 'A'],
    ['push', 0, 'B'],
    ['push', 1, 'C'],
    ['pop', 0, 'B'],
    ['pop', 0, 'A'],
    ['pop', 1, 'C'],
  ];
  add(a, 'DFS 找到完整计划（6 步）', dfs.status === 'solved' && dfs.steps.length === 6, `status=${dfs.status} 步数=${dfs.steps.length}`);
  add(
    a,
    'DFS 按「先按编号入栈、再按编号出栈」产出的实际次序',
    JSON.stringify(actionTuples(dfs)) === JSON.stringify(expectedDfs),
    `实际：${seqText(dfs)}`,
  );
  add(a, 'DFS 计划通过独立验证器逐步校验', dfs.validation?.ok === true, dfs.validation?.ok ? '6/6 步前后快照与动作全部一致' : (dfs.validation?.errors.join('；') ?? '无验证结论'));
  add(a, '分层合并路线同样找到 6 步且验证通过', layered.status === 'solved' && layered.steps.length === 6 && layered.validation?.ok === true, `分层次序：${seqText(layered)}`);
  add(a, '分层计划出场前缀恰为目标 B,A,C', JSON.stringify(layered.steps[layered.steps.length - 1]?.after.exitPrefix) === JSON.stringify(['B', 'A', 'C']), JSON.stringify(layered.steps.at(-1)?.after.exitPrefix));
  add(
    a,
    '所选分层路线统计：展开 23 个状态、峰值保留 23 个已见状态、前沿峰值 8',
    layered.stats.expansions === 23 && layered.stats.peakRetainedStates === 23 && layered.stats.peakFrontier === 8,
    `expansions=${layered.stats.expansions} peakRetained=${layered.stats.peakRetainedStates} peakFrontier=${layered.stats.peakFrontier}（DFS 对照 expansions=${dfs.stats.expansions} peakPath=${dfs.stats.peakRetainedStates}）`,
  );
  return result('yard-ex1-two-cap2', '例1主例：ABC→BAC · 两线容量2', a, t0);
}

// ---------------- Y2. 容量变体：单线 cap2 / 单线 cap1 阻断 / 两线 cap1 补救 ----------------

function checkEx1CapacityVariants(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];

  // 单线容量 2：仍可行；DFS 净路径为 A入1 B入1 B出 A出 C入 C出
  const one2 = solveDfs(YARD_EX1_ONE_CAP2, { algorithm: 'dfs' });
  const expectedOne2: Tuple[] = [
    ['push', 0, 'A'],
    ['push', 0, 'B'],
    ['pop', 0, 'B'],
    ['pop', 0, 'A'],
    ['push', 0, 'C'],
    ['pop', 0, 'C'],
  ];
  add(a, '仅一条容量2侧线：例1仍可行', one2.status === 'solved' && one2.validation?.ok === true, `status=${one2.status}；实际次序：${seqText(one2)}`);
  add(a, '单线cap2 DFS 净计划次序正确（中途 C 压顶死支已回溯，不计入交付路径）', JSON.stringify(actionTuples(one2)) === JSON.stringify(expectedOne2), `实际：${seqText(one2)}；搜索中死端帧=${one2.stats.deadEndFrames}`);
  add(a, '单线cap2 DFS 展开 8 次、峰值路径 7 帧、1 个死端回溯', one2.stats.expansions === 8 && one2.stats.peakRetainedStates === 7 && one2.stats.deadEndFrames === 1, `exp=${one2.stats.expansions} peak=${one2.stats.peakRetainedStates} dead=${one2.stats.deadEndFrames}`);
  const one2L = solveLayered(YARD_EX1_ONE_CAP2, { algorithm: 'layered' });
  add(a, '单线cap2 分层路线也得同一干净次序', one2L.status === 'solved' && JSON.stringify(actionTuples(one2L)) === JSON.stringify(expectedOne2), seqText(one2L));

  // 单线容量 1：穷尽无解 + 具体阻断
  const one1 = solveDfs(YARD_EX1_ONE_CAP1, { algorithm: 'dfs' });
  const one1L = solveLayered(YARD_EX1_ONE_CAP1, { algorithm: 'layered' });
  add(a, '仅一条容量1侧线：穷尽搜索判无解（DFS 与分层一致）', one1.status === 'unsolvable' && one1L.status === 'unsolvable', `dfs=${one1.status} exp=${one1.stats.expansions}；layered=${one1L.status} exp=${one1L.stats.expansions}`);
  const blockText = (one1.blockage?.lines ?? []).join('\n');
  add(
    a,
    '阻断是具体栈序而非面积不足：指出目标首节 B 不是栈顶、A 占满唯一容量1线、B 无处可推',
    !!one1.blockage &&
      one1.blockage.lines.some((l) => l.includes('要求 B') && l.includes('顶端=A')) &&
      one1.blockage.lines.some((l) => l.includes('容量 1 已占满') && l.includes('[A]')) &&
      one1.blockage.lines.some((l) => l.includes('下一来车 B')),
    blockText || '缺少阻断报告',
  );
  add(a, '容量1例搜索只展开根态与 A 入线态共 2 个状态即封闭', one1.stats.expansions === 2, `expansions=${one1.stats.expansions}`);

  // 两条容量 1：补救可行
  const two1 = solveDfs(YARD_EX1_TWO_CAP1, { algorithm: 'dfs' });
  const expectedTwo1: Tuple[] = [
    ['push', 0, 'A'],
    ['push', 1, 'B'],
    ['pop', 1, 'B'],
    ['push', 1, 'C'],
    ['pop', 0, 'A'],
    ['pop', 1, 'C'],
  ];
  add(a, '改为两条容量1侧线：题例重新可行（需另一侧线的具体验证）', two1.status === 'solved' && two1.validation?.ok === true, `实际次序：${seqText(two1)}`);
  add(a, '两线cap1 DFS 实际次序与固定顺序一致（C 先入2号线再出 A）', JSON.stringify(actionTuples(two1)) === JSON.stringify(expectedTwo1), seqText(two1));
  add(a, '两线cap1 计划逐侧线快照验证通过', validatePlan(YARD_EX1_TWO_CAP1, two1.steps).ok === true, '独立验证器 ok');
  return result('yard-ex1-capacity', '例1容量核对：单线2可行 / 单线1具体阻断 / 两线1补救', a, t0);
}

// ---------------- Y3. 例 2 余局汇合与重走/合并计数 ----------------

function checkEx2Convergence(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];
  const audit: ConvergenceAudit = auditConvergence(YARD_EX2_ABCDE);

  add(a, '两条指定前缀到达同一完整余局状态键', audit.prefixesConverge && audit.prefixA.key === audit.prefixB.key && audit.residualKey === '2|1|/B', `A前缀 key=${audit.prefixA.key}；B前缀 key=${audit.prefixB.key}`);
  add(a, '余局内容正是：已来2节、已出A、1号侧线空、2号侧线仅B', audit.residualLabel.includes('已来 2') && audit.residualLabel.includes('已出 [A]') && audit.residualLabel.includes('1号:[空]') && audit.residualLabel.includes('2号:[B]'), audit.residualLabel);
  add(a, '例2 穷尽搜索判无解（DFS 与分层均 unsolvable）', audit.dfs.status === 'unsolvable' && audit.layered.status === 'unsolvable', `dfs=${audit.dfs.status}；layered=${audit.layered.status}`);
  add(
    a,
    '单路径 DFS 不跨分支记已见：余局 R 被重复展开 3 次（两条指定前缀 + A入2→A出2→B入2 的同编号余局）',
    audit.dfs.residualExpansions === 3,
    `R 展开次数=${audit.dfs.residualExpansions}；DFS 总展开=${audit.dfs.expansions}，不同状态键=${audit.dfs.distinctKeysExpanded}，峰值路径帧=${audit.dfs.peakRetainedStates}，死端帧=${audit.dfs.deadEndFrames}`,
  );
  add(
    a,
    '分层合并：余局 R 只展开 1 次',
    audit.layered.residualExpansions === 1,
    `R 展开次数=${audit.layered.residualExpansions}`,
  );
  add(
    a,
    '分层路线展开数(46) 显著少于 DFS 重算展开数(107)；分层峰值保留全部 46 个已见状态、前沿峰值 10',
    audit.layered.expansions === 46 && audit.dfs.expansions === 107 && audit.layered.peakRetainedStates === 46 && audit.layered.peakFrontier === 10,
    `所选分层路线：expansions=${audit.layered.expansions}，peakRetainedStates=${audit.layered.peakRetainedStates}，peakFrontier=${audit.layered.peakFrontier}，distinct=${audit.layered.distinctStates}；DFS：expansions=${audit.dfs.expansions}，peakPath=${audit.dfs.peakRetainedStates}`,
  );
  add(a, '完整状态键区分有序栈内容（不是剩余容量摘要）', audit.residualKey.startsWith('2|1|') && audit.residualKey.includes('/B'), `key=${audit.residualKey}`);
  return result('yard-ex2-convergence', '例2：ABCDE→AEBCD 同一余局 · DFS重走 vs 分层合并', a, t0);
}

// ---------------- Y4. 预算截断：未完成 ≠ 无解 ----------------

function checkBudgetSemantics(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];

  const dfsCut = solveDfs(YARD_EX2_ABCDE, { algorithm: 'dfs', maxExpansions: 6 });
  const layCut = solveLayered(YARD_EX2_ABCDE, { algorithm: 'layered', maxExpansions: 6 });
  add(a, '例2 DFS 预算6耗尽：status=incomplete、无步骤、展开恰为6', dfsCut.status === 'incomplete' && dfsCut.steps.length === 0 && dfsCut.stats.expansions === 6, `status=${dfsCut.status} exp=${dfsCut.stats.expansions}`);
  add(a, '例2 分层预算6耗尽：status=incomplete、无步骤、展开恰为6', layCut.status === 'incomplete' && layCut.steps.length === 0 && layCut.stats.expansions === 6, `status=${layCut.status} exp=${layCut.stats.expansions}`);

  const ex1Cut = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs', maxExpansions: 3 });
  const ex1Full = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
  add(a, '可解的例1在预算3下同样返回 incomplete（不得把中间前缀当方案）', ex1Cut.status === 'incomplete' && ex1Cut.steps.length === 0, `截断 status=${ex1Cut.status}`);
  add(a, '同一例1放开预算后得到 verified 完整计划（证明截断只是未完成）', ex1Full.status === 'solved' && ex1Full.validation?.ok === true, `full status=${ex1Full.status} steps=${ex1Full.steps.length}`);

  const ex2Full = solveLayered(YARD_EX2_ABCDE, { algorithm: 'layered' });
  add(a, '例2放开预算穷尽后才判 unsolvable（与预算截断的 incomplete 严格区分）', ex2Full.status === 'unsolvable' && ex2Full.steps.length === 0, `full status=${ex2Full.status} exp=${ex2Full.stats.expansions}`);
  return result('yard-budget', '预算语义：截断=未完成，穷尽=无解证明', a, t0);
}

// ---------------- Y5. 独立验证器防篡改 ----------------

function checkValidatorTamper(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];
  const good = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
  add(a, '原始计划验证通过', validatePlan(YARD_EX1_TWO_CAP2, good.steps).ok === true, `${good.steps.length} 步`);

  // 篡改第 2 步（B 的推入侧线 1→2），但保留原 after 快照
  const tampered = structuredClone(good.steps);
  tampered[1].action = { ...tampered[1].action, siding: 1 };
  const v1 = validatePlan(YARD_EX1_TWO_CAP2, tampered);
  add(a, '篡改动作目标侧线后验证器拒绝并定位步骤', !v1.ok && v1.stepIssues.some((i) => i.step === 1), `ok=${v1.ok}；${v1.errors.slice(0, 2).join(' / ')}`);

  // 篡改某步 after 快照
  const tampered2 = structuredClone(good.steps);
  tampered2[2].after.sidings[0] = ['X'];
  const v2 = validatePlan(YARD_EX1_TWO_CAP2, tampered2);
  add(a, '篡改步骤后快照后验证器拒绝（前后状态留痕不可伪造）', !v2.ok && v2.stepIssues.some((i) => i.step === 2 && i.errors.some((e) => e.includes('after 快照'))), v2.errors.slice(0, 2).join(' / '));

  // 颜色样例中把 R2 的弹出错换成 R1（同色不同身份）
  const colorPlan = solveDfs(YARD_COLOR_LOCK_OK, { algorithm: 'dfs' });
  const wrongIdentity = structuredClone(colorPlan.steps);
  const popIdx = wrongIdentity.findIndex((s) => s.action.kind === 'pop' && s.action.carId === 'R2');
  wrongIdentity[popIdx].action = { ...wrongIdentity[popIdx].action, carId: 'R1' };
  const v3 = validatePlan(YARD_COLOR_LOCK_OK, wrongIdentity);
  add(a, '同色 R1/R2 身份不可合并：把 R2 错出为 R1 被验证器拦截', !v3.ok && v3.errors.some((e) => e.includes('R1') && e.includes('栈顶')), `popIdx=${popIdx}；${v3.errors.slice(0, 2).join(' / ')}`);
  return result('yard-validator', '独立验证器：逐步快照核对与防篡改', a, t0);
}

// ---------------- Y6. 颜色许可锁定 ----------------

function checkColorLocks(): CheckResult {
  const t0 = Date.now();
  const a: Assertion[] = [];
  const ok = solveLayered(YARD_COLOR_LOCK_OK, { algorithm: 'layered' });
  add(a, '颜色锁定可行样例求解成功且验证通过', ok.status === 'solved' && ok.validation?.ok === true, seqText(ok));
  const exitOrder = ok.steps.filter((s) => s.action.kind === 'pop').map((s) => s.action.carId);
  add(a, '出场身份顺序严格为 R2 → R1 → B1（同色红车按唯一身份区分）', JSON.stringify(exitOrder) === JSON.stringify(['R2', 'R1', 'B1']), exitOrder.join(' → '));
  const pushColorOk = ok.steps.every((s) => {
    if (s.action.kind !== 'push') return true;
    const car = YARD_COLOR_LOCK_OK.cars.find((c) => c.id === s.action.carId)!;
    const allowed = YARD_COLOR_LOCK_OK.sidings[s.action.siding].allowedColors;
    return allowed === null || allowed.includes(car.color);
  });
  add(a, '计划中每次入栈都满足该侧线颜色许可', pushColorOk, '全部 push 动作颜色合规');

  const blocked = solveDfs(YARD_COLOR_LOCK_BLOCKED, { algorithm: 'dfs' });
  add(a, '颜色许可冲突样例穷尽无解（根态即无合法动作，展开1次）', blocked.status === 'unsolvable' && blocked.stats.expansions === 1, `status=${blocked.status} exp=${blocked.stats.expansions}`);
  add(a, '颜色阻断给出具体许可原因', (blocked.blockage?.lines ?? []).some((l) => l.includes('颜色许可不含 red') && l.includes('许可：blue')), blocked.blockage?.lines.join('\n') ?? '');
  return result('yard-color', '作者锁定侧线颜色用途：身份不合并', a, t0);
}

// ---------------- Y7. 编组档案 IndexedDB 往返 ----------------

async function checkYardDocPersistence(): Promise<CheckResult> {
  const t0 = Date.now();
  const a: Assertion[] = [];
  try {
    await idb.purgeYardCheckDocs();
    const inputRec = {
      id: 'yard-check-input',
      kind: 'input' as const,
      name: '自检-编组输入',
      updatedAt: Date.now(),
      input: YARD_EX1_TWO_CAP2,
    };
    const plan = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
    const planRec = {
      id: 'yard-check-plan',
      kind: 'plan' as const,
      name: '自检-编组计划',
      updatedAt: Date.now(),
      input: YARD_EX1_TWO_CAP2,
      outcome: plan,
    };
    await idb.saveYardDoc(inputRec);
    await idb.saveYardDoc(planRec);
    const docs = await idb.listYardDocs();
    add(a, '两份编组档案（输入 + 计划）均可列出', docs.some((d) => d.id === 'yard-check-input') && docs.some((d) => d.id === 'yard-check-plan'), `docs=${docs.length}`);
    const loadedPlan = await idb.loadYardDoc('yard-check-plan');
    add(a, '计划档案读回后步骤与统计完整', !!loadedPlan?.outcome && loadedPlan.outcome.steps.length === 6 && loadedPlan.outcome.status === 'solved', `steps=${loadedPlan?.outcome?.steps.length}`);
    const loadedInput = await idb.loadYardDoc('yard-check-input');
    add(a, '输入档案读回后序列/容量/颜色配置一致', !!loadedInput && loadedInput.input.target.join('') === 'BAC' && loadedInput.input.sidings.length === 2 && loadedInput.input.sidings[0].capacity === 2, loadedInput?.input.name ?? '缺失');
    await idb.deleteYardDoc('yard-check-input');
    await idb.deleteYardDoc('yard-check-plan');
    const after = await idb.listYardDocs();
    add(a, '删除后自检档案清理干净', !after.some((d) => d.id.startsWith('yard-check-')), `remaining=${after.filter((d) => d.id.startsWith('yard-check-')).length}`);
    await idb.purgeYardCheckDocs();
  } catch (e) {
    add(a, '编组档案 IndexedDB 往返无异常', false, e instanceof Error ? e.stack ?? e.message : String(e));
  }
  return result('yard-idb', '编组输入/计划另存（IndexedDB yardDocs）', a, t0);
}

export async function runYardChecks(): Promise<CheckResult[]> {
  const guard = async (id: string, title: string, fn: () => CheckResult | Promise<CheckResult>): Promise<CheckResult> => {
    try {
      return await fn();
    } catch (e) {
      return {
        id,
        title,
        ok: false,
        summary: '编组自检抛出异常',
        assertions: [{ name: '异常', pass: false, detail: e instanceof Error ? e.stack ?? e.message : String(e) }],
        ms: 0,
      };
    }
  };
  return [
    checkEx1TwoCap2(),
    checkEx1CapacityVariants(),
    checkEx2Convergence(),
    checkBudgetSemantics(),
    checkValidatorTamper(),
    checkColorLocks(),
    await guard('yard-idb', '编组档案持久化', checkYardDocPersistence),
  ];
}

export const YARD_CHECK_META = [
  { id: 'yard-ex1-two-cap2', title: '例1主例实际入出次序' },
  { id: 'yard-ex1-capacity', title: '容量变体与具体阻断' },
  { id: 'yard-ex2-convergence', title: '余局汇合 · 重走/合并计数' },
  { id: 'yard-budget', title: '预算截断 vs 穷尽无解' },
  { id: 'yard-validator', title: '独立验证器防篡改' },
  { id: 'yard-color', title: '颜色许可与同色身份' },
  { id: 'yard-idb', title: '输入/计划存档往返' },
] as const;

/** 供 UI 导出/说明复用的样例输入类型再导出 */
export type { YardInput };
