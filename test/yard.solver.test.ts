// 独立编组台测试：抽象栈规则、两种搜索路线的确定性次序/计数、预算语义、
// 颜色许可、独立验证器防篡改、余局合并审计与编组档案持久化。
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  auditConvergence,
  fingerprintInput,
  legalActions,
  solveDfs,
  solveLayered,
  stateKey,
} from '../src/yard/solver';
import { validateInput, validatePlan } from '../src/yard/validator';
import { runYardChecks } from '../src/yard/yardChecks';
import {
  YARD_COLOR_LOCK_BLOCKED,
  YARD_COLOR_LOCK_OK,
  YARD_EX1_ONE_CAP1,
  YARD_EX1_ONE_CAP2,
  YARD_EX1_TWO_CAP1,
  YARD_EX1_TWO_CAP2,
  YARD_EX2_ABCDE,
  createBlankYardInput,
} from '../src/yard/presets';
import type { YardInput } from '../src/yard/types';

type Tuple = [kind: 'push' | 'pop', siding: number, carId: string];
const tuples = (input: YardInput, algo: 'dfs' | 'layered'): Tuple[] => {
  const o = algo === 'dfs' ? solveDfs(input, { algorithm: 'dfs' }) : solveLayered(input, { algorithm: 'layered' });
  return o.steps.map((s) => [s.action.kind, s.action.siding, s.action.carId] as Tuple);
};

describe('编组输入校验', () => {
  it('内置样例输入全部合法', () => {
    for (const input of [
      YARD_EX1_TWO_CAP2,
      YARD_EX1_ONE_CAP2,
      YARD_EX1_ONE_CAP1,
      YARD_EX1_TWO_CAP1,
      YARD_EX2_ABCDE,
      YARD_COLOR_LOCK_OK,
      YARD_COLOR_LOCK_BLOCKED,
    ]) {
      const v = validateInput(input);
      expect(v.inputValid, `${input.name}: ${v.inputErrors.join('；')}`).toBe(true);
    }
  });

  it('来车与目标不是同一组唯一身份时拒绝', () => {
    const bad: YardInput = structuredClone(YARD_EX1_TWO_CAP2);
    bad.target = ['B', 'D', 'C']; // D 不存在，缺 A
    const v = validateInput(bad);
    expect(v.inputValid).toBe(false);
    expect(v.inputErrors.some((e) => e.includes('不存在的身份：D'))).toBe(true);
    expect(v.inputErrors.some((e) => e.includes('缺少来车身份：A'))).toBe(true);
  });

  it('容量必须为正整数、身份不可重复、颜色许可必须合法', () => {
    const badCap: YardInput = structuredClone(YARD_EX1_TWO_CAP2);
    badCap.sidings[0].capacity = 0;
    expect(validateInput(badCap).inputErrors.some((e) => e.includes('正整数'))).toBe(true);

    const dup: YardInput = structuredClone(YARD_EX1_TWO_CAP2);
    dup.cars[1] = { ...dup.cars[1], id: 'A' };
    expect(validateInput(dup).inputErrors.some((e) => e.includes('身份重复：A'))).toBe(true);

    const badColor: YardInput = structuredClone(YARD_COLOR_LOCK_OK);
    badColor.sidings[0].allowedColors = ['not-a-color' as never];
    expect(validateInput(badColor).inputErrors.some((e) => e.includes('非法颜色'))).toBe(true);
  });

  it('输入指纹随容量/颜色/目标变化而变化，名称不参与', () => {
    const a = createBlankYardInput();
    const b = structuredClone(a);
    b.name = '改个名字';
    expect(fingerprintInput(b)).toBe(fingerprintInput(a));
    const c = structuredClone(a);
    c.sidings[0].capacity = 3;
    expect(fingerprintInput(c)).not.toBe(fingerprintInput(a));
    const d = structuredClone(a);
    d.target = ['C', 'B', 'A'];
    expect(fingerprintInput(d)).not.toBe(fingerprintInput(a));
    const e = structuredClone(YARD_COLOR_LOCK_OK);
    e.sidings[0].allowedColors = ['red', 'blue'];
    expect(fingerprintInput(e)).not.toBe(fingerprintInput(YARD_COLOR_LOCK_OK));
  });
});

describe('例1：A B C → B A C', () => {
  it('两条容量2侧线：DFS 按固定顺序给出实际入栈出栈次序并通过独立验证', () => {
    const o = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
    expect(o.status).toBe('solved');
    expect(o.steps).toHaveLength(6);
    expect(tuples(YARD_EX1_TWO_CAP2, 'dfs')).toEqual([
      ['push', 0, 'A'], // A 入 1 号侧线
      ['push', 0, 'B'], // B 入 1 号侧线（A 之上）
      ['push', 1, 'C'], // C 入 2 号侧线（动作顺序：所有入栈先于出栈）
      ['pop', 0, 'B'], // B 从 1 号顶端弹出 → 出场第 1 节
      ['pop', 0, 'A'], // A 从 1 号顶端弹出 → 出场第 2 节
      ['pop', 1, 'C'], // C 从 2 号顶端弹出 → 出场第 3 节
    ]);
    expect(o.validation?.ok).toBe(true);
    expect(o.validation?.checkedSteps).toBe(6);
    // 每步都带前后完整快照
    for (const s of o.steps) {
      expect(s.before.sidings).toBeDefined();
      expect(s.after.sidings).toBeDefined();
      expect(s.before.arrivedPos).toBe(s.index === 0 ? 0 : o.steps[s.index - 1].after.arrivedPos);
    }
    expect(o.steps.at(-1)!.after.exitPrefix).toEqual(['B', 'A', 'C']);
    expect(o.steps.at(-1)!.after.sidings).toEqual([[], []]);
    // 统计：DFS 找到首解共展开 7 个状态，路径栈峰值 7 帧
    expect(o.stats.expansions).toBe(7);
    expect(o.stats.peakRetainedStates).toBe(7);
  });

  it('分层合并路线同样求解且计划独立验证通过（默认推荐路线）', () => {
    const o = solveLayered(YARD_EX1_TWO_CAP2, { algorithm: 'layered' });
    expect(o.status).toBe('solved');
    expect(o.validation?.ok).toBe(true);
    expect(tuples(YARD_EX1_TWO_CAP2, 'layered')).toEqual([
      ['push', 0, 'A'],
      ['push', 0, 'B'],
      ['push', 1, 'C'],
      ['pop', 0, 'B'],
      ['pop', 0, 'A'],
      ['pop', 1, 'C'],
    ]);
    expect(o.stats.expansions).toBe(23);
    expect(o.stats.peakRetainedStates).toBe(23); // 全部已见状态保留
    expect(o.stats.peakFrontier).toBe(8);
    expect(o.stats.distinctStates).toBe(23);
  });

  it('只有一条容量2侧线时该例仍可行，DFS 回溯掉 C 压顶死支后给出干净次序', () => {
    const o = solveDfs(YARD_EX1_ONE_CAP2, { algorithm: 'dfs' });
    expect(o.status).toBe('solved');
    expect(o.validation?.ok).toBe(true);
    expect(tuples(YARD_EX1_ONE_CAP2, 'dfs')).toEqual([
      ['push', 0, 'A'],
      ['push', 0, 'B'],
      ['pop', 0, 'B'],
      ['pop', 0, 'A'],
      ['push', 0, 'C'],
      ['pop', 0, 'C'],
    ]);
    expect(o.stats.deadEndFrames).toBe(1); // 先试了 C 压在 A 上的死路并退回
    expect(o.stats.expansions).toBe(8);
  });

  it('只有一条容量1侧线时穷尽无解，并给出具体栈序阻断（非面积不足）', () => {
    const dfs = solveDfs(YARD_EX1_ONE_CAP1, { algorithm: 'dfs' });
    const lay = solveLayered(YARD_EX1_ONE_CAP1, { algorithm: 'layered' });
    expect(dfs.status).toBe('unsolvable');
    expect(lay.status).toBe('unsolvable');
    expect(dfs.steps).toEqual([]);
    // 搜索空间极小：根态 + A 入线态
    expect(dfs.stats.expansions).toBe(2);
    const text = dfs.blockage?.lines.join('\n') ?? '';
    expect(text).toContain('要求 B');
    expect(text).toContain('1 号顶端=A');
    expect(text).toContain('容量 1 已占满（现 1 节：[A]）');
    expect(text).toContain('下一来车 B');
    // 阻断路径正是 [A 入 1 号线]
    expect(dfs.blockage?.path).toEqual([{ kind: 'push', siding: 0, carId: 'A' }]);
  });

  it('改为两条容量1侧线后可行：A、B 分占两线，B 先出解锁', () => {
    const o = solveDfs(YARD_EX1_TWO_CAP1, { algorithm: 'dfs' });
    expect(o.status).toBe('solved');
    expect(o.validation?.ok).toBe(true);
    expect(tuples(YARD_EX1_TWO_CAP1, 'dfs')).toEqual([
      ['push', 0, 'A'],
      ['push', 1, 'B'],
      ['pop', 1, 'B'],
      ['push', 1, 'C'],
      ['pop', 0, 'A'],
      ['pop', 1, 'C'],
    ]);
    // 手工逐条复核规则
    expect(validatePlan(YARD_EX1_TWO_CAP1, o.steps).ok).toBe(true);
  });
});

describe('例2：ABCDE → AEBCD 余局汇合', () => {
  it('两条指定前缀到达同一完整状态 R，且 R 之后穷尽无解', () => {
    const audit = auditConvergence(YARD_EX2_ABCDE);
    expect(audit.prefixesConverge).toBe(true);
    expect(audit.residualKey).toBe('2|1|/B');
    expect(audit.residualLabel).toContain('1号:[空]');
    expect(audit.residualLabel).toContain('2号:[B]');
    expect(audit.dfs.status).toBe('unsolvable');
    expect(audit.layered.status).toBe('unsolvable');
  });

  it('固定动作顺序下 DFS 重复展开余局 R 3 次，分层合并只展开 1 次', () => {
    const audit = auditConvergence(YARD_EX2_ABCDE);
    // 三条到达 R 的路径：A入1→A出1→B入2；A入1→B入2→A出1；A入2→A出2→B入2
    expect(audit.dfs.residualExpansions).toBe(3);
    expect(audit.layered.residualExpansions).toBe(1);
    // 全量确定性计数（交付路线数字）
    expect(audit.dfs.expansions).toBe(107);
    expect(audit.dfs.peakRetainedStates).toBe(9);
    expect(audit.dfs.deadEndFrames).toBe(26);
    expect(audit.layered.expansions).toBe(46);
    expect(audit.layered.peakRetainedStates).toBe(46);
    expect(audit.layered.peakFrontier).toBe(10);
    expect(audit.layered.distinctStates).toBe(46);
    // 合并显著减少展开
    expect(audit.layered.expansions).toBeLessThan(audit.dfs.expansions);
  });

  it('状态键包含每条侧线有序内容，同容量不同顺序/位置键不同', () => {
    const k1 = stateKey({ arrived: 2, targetPos: 1, sidings: [[], ['B']] });
    const k2 = stateKey({ arrived: 2, targetPos: 1, sidings: [['B'], []] }); // 互换编号侧线
    const k3 = stateKey({ arrived: 2, targetPos: 1, sidings: [['B'], []] });
    expect(k1).not.toBe(k2); // 不做侧线互换归并
    expect(k2).toBe(k3);
    const k4 = stateKey({ arrived: 3, targetPos: 1, sidings: [['C'], ['B']] });
    expect(k4).not.toBe(k2); // 到达位置不同
    // 合法动作顺序：先全部入栈（按线号），再按线号出栈。
    // 例1 在 A入1、B入1 后的真实状态：下一来车 C 只能入 2 号线；目标首节 B 是 1 号线栈顶。
    const s = { arrived: 2, targetPos: 0, sidings: [['A', 'B'], []] };
    const acts = legalActions(s, YARD_EX1_TWO_CAP2);
    expect(acts.map((a) => `${a.kind}:${a.siding}`)).toEqual(['push:1', 'pop:0']);
  });
});

describe('预算语义：未完成 vs 穷尽无解', () => {
  it('预算耗尽且无完整计划时返回 incomplete，绝不产出步骤', () => {
    for (const algo of ['dfs', 'layered'] as const) {
      const cut = solveYardSafe(YARD_EX2_ABCDE, algo, 6);
      expect(cut.status).toBe('incomplete');
      expect(cut.steps).toEqual([]);
      expect(cut.stats.expansions).toBe(6);
      expect(cut.stats.budget).toBe(6);
    }
    const cutEx1 = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs', maxExpansions: 3 });
    expect(cutEx1.status).toBe('incomplete');
    expect(cutEx1.steps).toEqual([]);
  });

  it('小预算截断可解例为 incomplete，放开预算后得 verified 计划', () => {
    const cut = solveLayered(YARD_EX1_TWO_CAP2, { algorithm: 'layered', maxExpansions: 5 });
    expect(cut.status).toBe('incomplete');
    const full = solveLayered(YARD_EX1_TWO_CAP2, { algorithm: 'layered' });
    expect(full.status).toBe('solved');
    expect(full.validation?.ok).toBe(true);
  });

  it('同一难例放开预算穷尽后才是 unsolvable（截断不能证明无解）', () => {
    const cut = solveDfs(YARD_EX2_ABCDE, { algorithm: 'dfs', maxExpansions: 1 });
    expect(cut.status).toBe('incomplete');
    const full = solveDfs(YARD_EX2_ABCDE, { algorithm: 'dfs' });
    expect(full.status).toBe('unsolvable');
    expect(full.blockage).not.toBeNull();
  });

  it('budget=0 直接未完成而不是误判无解', () => {
    const r = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs', maxExpansions: 0 });
    expect(r.status).toBe('incomplete');
    expect(r.stats.expansions).toBe(0);
  });
});

function solveYardSafe(input: YardInput, algo: 'dfs' | 'layered', budget: number) {
  return algo === 'dfs'
    ? solveDfs(input, { algorithm: 'dfs', maxExpansions: budget })
    : solveLayered(input, { algorithm: 'layered', maxExpansions: budget });
}

describe('颜色许可锁定', () => {
  it('同色 R1/R2 身份独立：计划按 R2→R1 出场且全部满足颜色许可', () => {
    const o = solveLayered(YARD_COLOR_LOCK_OK, { algorithm: 'layered' });
    expect(o.status).toBe('solved');
    expect(o.validation?.ok).toBe(true);
    expect(o.steps.filter((s) => s.action.kind === 'pop').map((s) => s.action.carId)).toEqual(['R2', 'R1', 'B1']);
    expect(tuples(YARD_COLOR_LOCK_OK, 'layered')).toEqual([
      ['push', 0, 'R1'],
      ['push', 0, 'R2'],
      ['push', 1, 'B1'],
      ['pop', 0, 'R2'],
      ['pop', 0, 'R1'],
      ['pop', 1, 'B1'],
    ]);
  });

  it('颜色白名单冲突时根态即阻断，报告具体颜色原因', () => {
    const o = solveDfs(YARD_COLOR_LOCK_BLOCKED, { algorithm: 'dfs' });
    expect(o.status).toBe('unsolvable');
    expect(o.stats.expansions).toBe(1);
    expect(o.blockage?.lines.join('\n')).toContain('颜色许可不含 red（许可：blue）');
  });

  it('验证器拦截同色错出身份', () => {
    const good = solveDfs(YARD_COLOR_LOCK_OK, { algorithm: 'dfs' });
    const bad = structuredClone(good.steps);
    const idx = bad.findIndex((s) => s.action.kind === 'pop' && s.action.carId === 'R2');
    bad[idx].action = { ...bad[idx].action, carId: 'R1' };
    const v = validatePlan(YARD_COLOR_LOCK_OK, bad);
    expect(v.ok).toBe(false);
    expect(v.errors.join('\n')).toContain('栈顶 R2');
  });
});

describe('独立验证器', () => {
  it('正常计划逐步快照全部一致', () => {
    const o = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
    const v = validatePlan(YARD_EX1_TWO_CAP2, o.steps);
    expect(v.ok).toBe(true);
    expect(v.stepIssues).toEqual([]);
    expect(v.checkedSteps).toBe(6);
    expect(v.finalOk).toBe(true);
  });

  it('空计划在非空题上判定未完成', () => {
    const v = validatePlan(YARD_EX1_TWO_CAP2, []);
    expect(v.ok).toBe(false);
    expect(v.finalOk).toBe(false);
    expect(v.errors.join('\n')).toContain('未到达完整目标');
  });

  it('跨线搬车 / 跳取栈底类非法动作被拦截', () => {
    const o = solveDfs(YARD_EX1_TWO_CAP2, { algorithm: 'dfs' });
    const fake = structuredClone(o.steps);
    // 把第 4 步（弹出 B@1）改成弹出 1 号线栈底 A（此时栈 [A,B]，栈顶 B）
    fake[3].action = { kind: 'pop', siding: 0, carId: 'A' };
    const v = validatePlan(YARD_EX1_TWO_CAP2, fake);
    expect(v.ok).toBe(false);
    expect(v.errors.some((e) => e.includes('不是 1 号侧线栈顶 B'))).toBe(true);
  });
});

describe('编组规则自检场景目录', () => {
  it('7 个编组自检场景全部通过（含 IndexedDB 档案往返）', async () => {
    const results = await runYardChecks();
    for (const r of results) {
      if (!r.ok) {
        console.error(`\n[${r.id}] ${r.title} 失败:`);
        for (const a of r.assertions.filter((x) => !x.pass)) console.error(`  ✗ ${a.name}\n    ${a.detail}`);
      }
      console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} — ${r.summary} (${r.assertions.length} 断言)`);
    }
    expect(results).toHaveLength(7);
    expect(results.every((r) => r.ok)).toBe(true);
    const total = results.reduce((n, r) => n + r.assertions.length, 0);
    console.log(`编组自检断言总数：${total}`);
  }, 30000);
});
