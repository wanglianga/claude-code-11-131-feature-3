// 编组台状态 Hook：输入编辑、求解（两种路线 + 预算）、播放游标、档案存取与导出。
// 与主工作台 useStudio 解耦：只通过 pushToast 复用全局提示。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColorId } from '../engine/types';
import * as idb from '../db/idb';
import {
  solveYard,
  fingerprintInput,
} from './solver';
import { validateInput } from './validator';
import { buildLevelSpecMarkdown, downloadTextFile } from './report';
import {
  YARD_PRESETS,
  YardPreset,
  cloneYardInput,
  createBlankYardInput,
} from './presets';
import type {
  SolveAlgorithm,
  YardDocRecord,
  YardInput,
  YardOutcome,
  YardSnapshot,
  YardStep,
} from './types';

export type YardModalId = null | 'docs' | 'checks';
export type BudgetKey = 'full' | 'b20' | 'b100' | 'custom';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function initialSnapshotOf(input: YardInput): YardSnapshot {
  return {
    arrivedPos: 0,
    targetPos: 0,
    exitPrefix: [],
    sidings: input.sidings.map(() => [] as string[]),
  };
}

export function useYardDesk(pushToast: (kind: 'error' | 'ok' | 'info', text: string) => void) {
  const [input, setInput] = useState<YardInput>(() => cloneYardInput(YARD_PRESETS[0].input));
  const [algorithm, setAlgorithm] = useState<SolveAlgorithm>('layered'); // 默认所选路线：分层合并
  const [budgetKey, setBudgetKey] = useState<BudgetKey>('full');
  const [customBudget, setCustomBudget] = useState(200);

  const [running, setRunning] = useState(false);
  const [outcome, setOutcomeState] = useState<YardOutcome | null>(null);
  const [attempt, setAttempt] = useState<YardOutcome | null>(null);
  const outcomeRef = useRef<YardOutcome | null>(null);
  const applyOutcome = useCallback((o: YardOutcome | null) => {
    outcomeRef.current = o;
    setOutcomeState(o);
  }, []);

  // 播放游标：已应用步数（0 = 初始态）
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(850);

  const [modal, setModal] = useState<YardModalId>(null);
  const [docs, setDocs] = useState<YardDocRecord[]>([]);

  const fp = useMemo(() => fingerprintInput(input), [input]);
  /** 输入相对当前计划已变化 → 旧计划失效（指纹不一致） */
  const stale = !!outcome && outcome.fingerprint !== fp;
  const inputValid = useMemo(() => validateInput(input).inputValid, [input]);

  const solvedOutcome = outcome && outcome.status === 'solved' && outcome.validation?.ok && !stale ? outcome : null;
  const steps: YardStep[] = solvedOutcome?.steps ?? [];
  const canExport = !!solvedOutcome;

  // ---------------- 播放计时 ----------------
  useEffect(() => {
    if (!playing) return;
    if (!solvedOutcome || cursor >= steps.length) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setCursor((c) => Math.min(c + 1, steps.length)), speedMs);
    return () => clearTimeout(t);
  }, [playing, cursor, speedMs, solvedOutcome, steps.length]);

  const play = useCallback(() => {
    if (!solvedOutcome) return;
    if (cursor >= steps.length) setCursor(0);
    setPlaying(true);
  }, [solvedOutcome, cursor, steps.length]);

  const pause = useCallback(() => setPlaying(false), []);
  const togglePlay = useCallback(() => {
    if (playing) setPlaying(false);
    else play();
  }, [playing, play]);

  const stepTo = useCallback(
    (n: number) => {
      setPlaying(false);
      setCursor(Math.max(0, Math.min(n, steps.length)));
    },
    [steps.length],
  );
  const stepForward = useCallback(() => {
    setPlaying(false);
    setCursor((c) => Math.min(c + 1, steps.length));
  }, [steps.length]);
  const stepBack = useCallback(() => {
    setPlaying(false);
    setCursor((c) => Math.max(0, c - 1));
  }, []);
  const resetPlayback = useCallback(() => {
    setPlaying(false);
    setCursor(0);
  }, []);

  /** 画布当前应展示的快照：播放/步进位置对应的 after（cursor=0 用第一步 before=初始态） */
  const viewSnapshot: YardSnapshot = useMemo(() => {
    if (solvedOutcome && steps.length > 0) {
      if (cursor <= 0) return steps[0].before;
      return steps[Math.min(cursor, steps.length) - 1].after;
    }
    return initialSnapshotOf(input);
  }, [solvedOutcome, steps, cursor, input]);

  const activeStep: YardStep | null =
    solvedOutcome && cursor > 0 ? steps[Math.min(cursor, steps.length) - 1] : null;

  // ---------------- 输入编辑（任何结构性修改都使旧计划进入失效态） ----------------

  const mutateInput = useCallback((fn: (d: YardInput) => void) => {
    setInput((prev) => {
      const next = structuredClone(prev);
      fn(next);
      return next;
    });
    setCursor(0);
    setPlaying(false);
  }, []);

  const setName = useCallback((name: string) => mutateInput((d) => { d.name = name; }), [mutateInput]);

  const setCarId = useCallback(
    (i: number, id: string) => mutateInput((d) => { if (d.cars[i]) d.cars[i].id = id; }),
    [mutateInput],
  );
  const setCarColor = useCallback(
    (i: number, color: ColorId) => mutateInput((d) => { if (d.cars[i]) d.cars[i].color = color; }),
    [mutateInput],
  );
  const addCar = useCallback(() => {
    mutateInput((d) => {
      const used = new Set(d.cars.map((c) => c.id));
      let n = d.cars.length + 1;
      let id = `C${n}`;
      while (used.has(id)) { n += 1; id = `C${n}`; }
      const palette: ColorId[] = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'brown', 'gray', 'navy'];
      d.cars.push({ id, color: palette[d.cars.length % palette.length] });
      d.target.push(id);
    });
  }, [mutateInput]);
  const removeCar = useCallback(
    (i: number) => mutateInput((d) => {
      const [removed] = d.cars.splice(i, 1);
      if (removed) d.target = d.target.filter((t) => t !== removed.id);
    }),
    [mutateInput],
  );
  const moveCar = useCallback(
    (i: number, dir: -1 | 1) => mutateInput((d) => {
      const j = i + dir;
      if (j < 0 || j >= d.cars.length) return;
      [d.cars[i], d.cars[j]] = [d.cars[j], d.cars[i]];
    }),
    [mutateInput],
  );

  const setTargetAt = useCallback(
    (i: number, id: string) => mutateInput((d) => { if (d.target[i] !== undefined) d.target[i] = id; }),
    [mutateInput],
  );
  const addTarget = useCallback(() => {
    mutateInput((d) => {
      const unused = d.cars.map((c) => c.id).find((id) => !d.target.includes(id));
      d.target.push(unused ?? d.cars[0]?.id ?? '');
    });
  }, [mutateInput]);
  const removeTarget = useCallback(
    (i: number) => mutateInput((d) => { d.target.splice(i, 1); }),
    [mutateInput],
  );
  const moveTarget = useCallback(
    (i: number, dir: -1 | 1) => mutateInput((d) => {
      const j = i + dir;
      if (j < 0 || j >= d.target.length) return;
      [d.target[i], d.target[j]] = [d.target[j], d.target[i]];
    }),
    [mutateInput],
  );
  const fillTarget = useCallback(
    (mode: 'arrival' | 'reverse') => mutateInput((d) => {
      d.target = mode === 'arrival' ? d.cars.map((c) => c.id) : d.cars.map((c) => c.id).reverse();
    }),
    [mutateInput],
  );

  const setSidingName = useCallback(
    (i: number, name: string) => mutateInput((d) => { if (d.sidings[i]) d.sidings[i].name = name; }),
    [mutateInput],
  );
  const setSidingCapacity = useCallback(
    (i: number, cap: number) => mutateInput((d) => {
      if (d.sidings[i]) d.sidings[i].capacity = Number.isFinite(cap) ? Math.max(1, Math.floor(cap)) : 1;
    }),
    [mutateInput],
  );
  const toggleSidingColor = useCallback(
    (i: number, color: ColorId) => mutateInput((d) => {
      const s = d.sidings[i];
      if (!s) return;
      const cur = s.allowedColors ?? [];
      s.allowedColors = cur.includes(color) ? cur.filter((c) => c !== color) : [...cur, color];
      if (s.allowedColors.length === 0) s.allowedColors = null; // 空选择等同不限，避免误锁死
    }),
    [mutateInput],
  );
  const setSidingUnrestricted = useCallback(
    (i: number, unrestricted: boolean) => mutateInput((d) => {
      if (d.sidings[i]) d.sidings[i].allowedColors = unrestricted ? null : [];
    }),
    [mutateInput],
  );
  const addSiding = useCallback(() => {
    mutateInput((d) => {
      const n = d.sidings.length + 1;
      d.sidings.push({ id: `s-${Date.now()}-${n}`, name: String(n), capacity: 2, allowedColors: null });
    });
  }, [mutateInput]);
  const removeSiding = useCallback(
    (i: number) => mutateInput((d) => { if (d.sidings.length > 1) d.sidings.splice(i, 1); }),
    [mutateInput],
  );

  const loadPreset = useCallback((p: YardPreset) => {
    setInput(cloneYardInput(p.input));
    applyOutcome(null);
    setAttempt(null);
    setCursor(0);
    setPlaying(false);
    pushToast('info', `已载入样例：${p.label}`);
  }, [applyOutcome, pushToast]);

  const loadBlank = useCallback(() => {
    setInput(createBlankYardInput());
    applyOutcome(null);
    setAttempt(null);
    setCursor(0);
    setPlaying(false);
    pushToast('info', '已创建空白编组题：编辑来车 / 目标序列与侧线容量、颜色许可。');
  }, [applyOutcome, pushToast]);

  // ---------------- 求解 ----------------

  const runSolve = useCallback(async () => {
    if (running) return;
    const check = validateInput(input);
    if (!check.inputValid) {
      const invalid: YardOutcome = {
        fingerprint: fp,
        algorithm,
        status: 'incomplete',
        steps: [],
        stats: {
          algorithm, expansions: 0, peakRetainedStates: 1, peakFrontier: 0, distinctStates: 0,
          maxDepth: 0, budget: null, elapsedMs: 0,
        },
        validation: {
          ok: false, inputValid: false, inputErrors: check.inputErrors, stepIssues: [],
          errors: check.errors, checkedSteps: 0, finalOk: false,
        },
        blockage: null,
        createdAt: Date.now(),
      };
      applyOutcome(invalid);
      setAttempt(null);
      setCursor(0);
      setPlaying(false);
      pushToast('error', `输入不合法：${check.inputErrors[0] ?? '请检查序列与侧线配置'}`);
      return;
    }

    setRunning(true);
    await wait(24); // 让「求解中」状态先渲染
    const budget = budgetKey === 'full' ? null : budgetKey === 'b20' ? 20 : budgetKey === 'b100' ? 100 : Math.max(1, Math.floor(customBudget) || 200);
    let result: YardOutcome;
    try {
      result = solveYard(input, { algorithm, maxExpansions: budget });
    } catch (e) {
      setRunning(false);
      pushToast('error', `求解异常：${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    setRunning(false);

    if (result.status === 'solved' && result.validation?.ok) {
      applyOutcome(result);
      setAttempt(null);
      setCursor(0);
      setPlaying(true); // 生成结果后直接进入逐步动画
      pushToast('ok', `求解完成：${result.steps.length} 步完整计划并通过独立验证；展开 ${result.stats.expansions} 状态。`);
      return;
    }

    // 非成功：若同一输入此前已有验证完整计划，则保留它，只记录本次尝试（预算用尽保已有计划）
    const prev = outcomeRef.current;
    const sameVerified =
      prev && prev.status === 'solved' && prev.validation?.ok && prev.fingerprint === fp;
    if (sameVerified && prev) {
      setAttempt(result);
      if (result.status === 'incomplete') {
        pushToast('info', `本次预算搜索未完成（展开 ${result.stats.expansions}/${budget ?? '∞'}）；已保留同一输入上此前通过验证的完整计划。`);
      } else {
        pushToast('error', `本次搜索结论为无解（展开 ${result.stats.expansions}）；仍保留此前完整计划供播放与导出。`);
      }
      return;
    }

    applyOutcome(result);
    setAttempt(null);
    setCursor(0);
    setPlaying(false);
    if (result.status === 'unsolvable') {
      pushToast('error', `穷尽全部可达状态后判定无解（展开 ${result.stats.expansions} 个状态）；可查看具体阻断。`);
    } else {
      pushToast('info', `预算耗尽且未得完整计划（已展开 ${result.stats.expansions}）：状态为「未完成」，不是无解证明。`);
    }
  }, [running, input, fp, algorithm, budgetKey, customBudget, applyOutcome, pushToast]);

  // ---------------- 档案存取与导出 ----------------

  const refreshDocs = useCallback(async () => {
    try {
      setDocs(await idb.listYardDocs());
    } catch (e) {
      pushToast('error', `读取编组档案失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [pushToast]);

  const openDocs = useCallback(() => {
    setModal('docs');
    void refreshDocs();
  }, [refreshDocs]);

  const saveInputDoc = useCallback(async () => {
    const rec: YardDocRecord = {
      id: rid('yard-input'),
      kind: 'input',
      name: input.name || '未命名编组题',
      updatedAt: Date.now(),
      input: structuredClone(input),
    };
    try {
      await idb.saveYardDoc(rec);
      await refreshDocs();
      pushToast('ok', `输入「${rec.name}」已另存到 IndexedDB 编组档案（yardDocs）。`);
    } catch (e) {
      pushToast('error', `保存输入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [input, refreshDocs, pushToast]);

  const savePlanDoc = useCallback(async () => {
    if (!solvedOutcome) {
      pushToast('error', '没有通过完整验证的计划可保存；请先求解。');
      return;
    }
    const rec: YardDocRecord = {
      id: rid('yard-plan'),
      kind: 'plan',
      name: `${input.name} · ${algorithm === 'layered' ? '分层' : 'DFS'}计划`,
      updatedAt: Date.now(),
      input: structuredClone(input),
      outcome: structuredClone(solvedOutcome),
    };
    try {
      await idb.saveYardDoc(rec);
      await refreshDocs();
      pushToast('ok', `计划（${solvedOutcome.steps.length} 步，含每步前后快照）已另存到编组档案。`);
    } catch (e) {
      pushToast('error', `保存计划失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [solvedOutcome, input, algorithm, refreshDocs, pushToast]);

  const loadDoc = useCallback(
    async (doc: YardDocRecord) => {
      setInput(cloneYardInput(doc.input));
      if (doc.kind === 'plan' && doc.outcome) {
        applyOutcome(structuredClone(doc.outcome));
      } else {
        applyOutcome(null);
      }
      setAttempt(null);
      setCursor(0);
      setPlaying(false);
      setModal(null);
      pushToast('ok', `已载入${doc.kind === 'plan' ? '计划' : '输入'}档案：${doc.name}`);
    },
    [applyOutcome, pushToast],
  );

  const deleteDoc = useCallback(
    async (id: string) => {
      try {
        await idb.deleteYardDoc(id);
        await refreshDocs();
        pushToast('info', '编组档案已删除。');
      } catch (e) {
        pushToast('error', `删除失败：${e instanceof Error ? e.message : String(e)}`);
      }
    },
    [refreshDocs, pushToast],
  );

  const exportSpec = useCallback(() => {
    if (!solvedOutcome) {
      pushToast('error', '没有完整验证计划，不能导出关卡说明。');
      return;
    }
    try {
      const md = buildLevelSpecMarkdown(input, solvedOutcome);
      const safe = (input.name || '编组关卡').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
      downloadTextFile(`编组关卡说明-${safe}.md`, md);
      pushToast('ok', '已导出关卡说明 Markdown（含逐步前后快照与验证结论）。');
    } catch (e) {
      pushToast('error', `导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [solvedOutcome, input, pushToast]);

  return {
    // data
    input, fp, stale, inputValid, outcome, attempt, running, docs, modal,
    algorithm, budgetKey, customBudget, canExport,
    // playback
    cursor, playing, speedMs, steps, viewSnapshot, activeStep,
    // setters
    setAlgorithm, setBudgetKey, setCustomBudget, setSpeedMs, setModal,
    // playback actions
    play, pause, togglePlay, stepTo, stepForward, stepBack, resetPlayback,
    // input editing
    setName, setCarId, setCarColor, addCar, removeCar, moveCar,
    setTargetAt, addTarget, removeTarget, moveTarget, fillTarget,
    setSidingName, setSidingCapacity, toggleSidingColor, setSidingUnrestricted,
    addSiding, removeSiding, loadPreset, loadBlank,
    // solve / persist / export
    runSolve, saveInputDoc, savePlanDoc, exportSpec, openDocs, refreshDocs, loadDoc, deleteDoc,
  };
}

export type YardDeskApi = ReturnType<typeof useYardDesk>;
