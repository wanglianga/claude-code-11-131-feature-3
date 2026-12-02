// 编组计划独立验证器。
// 与 solver.ts 刻意分开实现：这里用自己的一套逐步重放与快照比对逻辑，
// 不调用 solver 的 legalActions / applyAction / stateKey，避免「求解器自检」
// 同源错误。每份候选计划必须逐步通过本验证器；没有完整验证不得导出关卡说明。

import { COLOR_IDS, ColorId } from '../engine/types';
import {
  PlanValidation,
  PlanValidationIssue,
  YardInput,
  YardSnapshot,
  YardState,
  YardStep,
} from './types';

const COLOR_SET = new Set<string>(COLOR_IDS);

/** 校验作者输入：身份唯一、排列一致、容量正整数、颜色合法、侧线编号非空 */
export function validateInput(input: YardInput): PlanValidation {
  const errors: string[] = [];
  const stepIssues: PlanValidationIssue[] = [];

  if (!input || typeof input !== 'object') {
    return { ok: false, inputValid: false, inputErrors: ['输入为空'], stepIssues, errors: ['输入为空'], checkedSteps: 0, finalOk: false };
  }
  if (!Array.isArray(input.cars) || input.cars.length === 0) {
    errors.push('来车序列至少需要 1 节车。');
  }
  const ids = (input.cars ?? []).map((c) => c?.id);
  if (ids.some((id) => typeof id !== 'string' || id.trim() === '')) {
    errors.push('存在没有有效身份 id 的来车。');
  }
  const idSet = new Set<string>();
  for (const id of ids) {
    if (typeof id === 'string') {
      if (idSet.has(id)) errors.push(`来车身份重复：${id}（身份必须唯一，同色不同车也要用不同 id）。`);
      idSet.add(id);
    }
  }
  for (const c of input.cars ?? []) {
    if (c && !COLOR_SET.has(c.color as ColorId)) errors.push(`车辆 ${c.id} 的颜色非法：${String(c.color)}`);
  }

  if (!Array.isArray(input.target) || input.target.length === 0) {
    errors.push('目标出场序列至少需要 1 节车。');
  } else {
    if (input.target.length !== ids.length) {
      errors.push(`目标序列长度 ${input.target.length} 与来车数量 ${ids.length} 不一致。`);
    }
    const targetSet = new Set<string>();
    for (const t of input.target) {
      if (typeof t !== 'string' || t.trim() === '') errors.push('目标序列存在空身份。');
      if (targetSet.has(t)) errors.push(`目标序列身份重复：${t}`);
      targetSet.add(t);
      if (!idSet.has(t)) errors.push(`目标序列包含来车中不存在的身份：${t}`);
    }
    // 排列一致性：两边唯一集合相同
    if (idSet.size === ids.length && targetSet.size === input.target.length) {
      for (const id of idSet) if (!targetSet.has(id)) errors.push(`目标序列缺少来车身份：${id}`);
      for (const t of targetSet) if (!idSet.has(t)) errors.push(`目标序列多出非来车身份：${t}`);
    }
  }

  if (!Array.isArray(input.sidings) || input.sidings.length === 0) {
    errors.push('至少需要 1 条编号侧线。');
  }
  const sidingNames = new Set<string>();
  const sidingIds = new Set<string>();
  (input.sidings ?? []).forEach((s, i) => {
    if (!s || typeof s !== 'object') {
      errors.push(`第 ${i + 1} 条侧线配置缺失。`);
      return;
    }
    if (typeof s.name !== 'string' || s.name.trim() === '') errors.push(`第 ${i + 1} 条侧线缺少显示编号。`);
    else if (sidingNames.has(s.name)) errors.push(`侧线编号重复：${s.name}`);
    sidingNames.add(s.name);
    if (typeof s.id !== 'string' || s.id.trim() === '') errors.push(`第 ${i + 1} 条侧线缺少稳定 id。`);
    else if (sidingIds.has(s.id)) errors.push(`侧线 id 重复：${s.id}`);
    sidingIds.add(s.id);
    if (!Number.isInteger(s.capacity) || s.capacity <= 0) {
      errors.push(`侧线 ${s.name ?? i + 1} 的容量必须是正整数（当前：${String(s.capacity)}）。`);
    }
    if (s.allowedColors !== null && s.allowedColors !== undefined) {
      if (!Array.isArray(s.allowedColors)) {
        errors.push(`侧线 ${s.name ?? i + 1} 的颜色许可必须是颜色数组或 null。`);
      } else {
        for (const col of s.allowedColors) {
          if (!COLOR_SET.has(col as ColorId)) errors.push(`侧线 ${s.name ?? i + 1} 的颜色许可含非法颜色：${String(col)}`);
        }
        if (new Set(s.allowedColors).size !== s.allowedColors.length) errors.push(`侧线 ${s.name ?? i + 1} 的颜色许可有重复颜色。`);
      }
    }
  });

  const inputValid = errors.length === 0;
  return {
    ok: inputValid,
    inputValid,
    inputErrors: errors,
    stepIssues,
    errors,
    checkedSteps: 0,
    finalOk: false,
  };
}

function snapshotFromState(s: YardState, target: string[]): YardSnapshot {
  return {
    arrivedPos: s.arrived,
    targetPos: s.targetPos,
    exitPrefix: target.slice(0, s.targetPos),
    sidings: s.sidings.map((stk) => [...stk]),
  };
}

function sameSnapshot(a: YardSnapshot, b: YardSnapshot): boolean {
  if (a.arrivedPos !== b.arrivedPos || a.targetPos !== b.targetPos) return false;
  if (a.exitPrefix.length !== b.exitPrefix.length) return false;
  if (a.exitPrefix.some((x, i) => x !== b.exitPrefix[i])) return false;
  if (a.sidings.length !== b.sidings.length) return false;
  return a.sidings.every((stk, i) => {
    const o = b.sidings[i];
    return !!o && stk.length === o.length && stk.every((x, j) => x === o[j]);
  });
}

/**
 * 逐步独立验证一份候选计划。
 * 检查项：步骤序号连续；before 快照等于重放当前态；动作本身符合抽象栈规则；
 * after 快照等于独立应用结果；全部结束后到达完整目标。
 */
export function validatePlan(input: YardInput, steps: YardStep[]): PlanValidation {
  const inputCheck = validateInput(input);
  if (!inputCheck.inputValid) {
    return { ...inputCheck, ok: false, checkedSteps: 0, finalOk: false };
  }

  const stepIssues: PlanValidationIssue[] = [];
  const errors: string[] = [...inputCheck.errors];
  let state: YardState = {
    arrived: 0,
    targetPos: 0,
    sidings: input.sidings.map(() => [] as string[]),
  };
  let checked = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepErrors: string[] = [];
    const tag = `第 ${i + 1} 步`;

    if (!step || typeof step !== 'object') {
      stepIssues.push({ step: i, errors: [`${tag}：步骤对象缺失`] });
      errors.push(`${tag}：步骤对象缺失`);
      continue;
    }
    if (step.index !== i) stepErrors.push(`${tag}：序号为 ${step.index}，应为 ${i}`);

    // 1) before 快照必须与独立重放状态一致
    const expectedBefore = snapshotFromState(state, input.target);
    if (!step.before || !sameSnapshot(step.before, expectedBefore)) {
      stepErrors.push(`${tag}：before 快照与重放状态不一致（到达位 ${expectedBefore.arrivedPos}，目标位 ${expectedBefore.targetPos}，侧线 ${JSON.stringify(expectedBefore.sidings)}）`);
    }

    const a = step.action;
    if (!a || (a.kind !== 'push' && a.kind !== 'pop')) {
      stepErrors.push(`${tag}：动作类型非法`);
    } else {
      const siding = input.sidings[a.siding];
      if (!siding) {
        stepErrors.push(`${tag}：引用了不存在的侧线下标 ${a.siding}`);
      } else {
        const stack = state.sidings[a.siding];

        if (a.kind === 'push') {
          // 必须是当前下一来车
          if (state.arrived >= input.cars.length) {
            stepErrors.push(`${tag}：所有来车均已到达，不能再推入`);
          } else {
            const nextCar = input.cars[state.arrived];
            if (a.carId !== nextCar.id) {
              stepErrors.push(`${tag}：推入身份 ${a.carId} 不是到达序列下一节 ${nextCar.id}`);
            }
            if (stack.length >= siding.capacity) {
              stepErrors.push(`${tag}：${siding.name} 号侧线容量 ${siding.capacity} 已满（现 ${stack.length} 节），不能再推入`);
            }
            if (siding.allowedColors !== null && !siding.allowedColors.includes(nextCar.color)) {
              stepErrors.push(`${tag}：${siding.name} 号侧线锁定颜色许可 ${siding.allowedColors.join('/')}，不含 ${nextCar.id} 的 ${nextCar.color} 色`);
            }
          }
        } else {
          // pop：必须非空、栈顶身份匹配、且正是目标序列下一节
          if (stack.length === 0) {
            stepErrors.push(`${tag}：${siding.name} 号侧线为空，不能弹出`);
          } else {
            const top = stack[stack.length - 1];
            if (a.carId !== top) {
              stepErrors.push(`${tag}：弹出身份 ${a.carId} 不是 ${siding.name} 号侧线栈顶 ${top}（不能跳取栈底）`);
            }
            if (state.targetPos >= input.target.length) {
              stepErrors.push(`${tag}：目标序列已全部出场，不能再弹出`);
            } else {
              const wanted = input.target[state.targetPos];
              if (top !== wanted) {
                stepErrors.push(`${tag}：栈顶 ${top} 不是目标序列下一节 ${wanted}，不允许出场`);
              }
            }
          }
        }
      }
    }

    // 2) 独立应用（仅当动作结构基本可用；否则保持状态以便后续继续定位）
    let nextState = state;
    if (a && (a.kind === 'push' || a.kind === 'pop') && input.sidings[a.siding]) {
      const siding = input.sidings[a.siding];
      const stack = state.sidings[a.siding];
      const structurallyLegal =
        a.kind === 'push'
          ? state.arrived < input.cars.length &&
            a.carId === input.cars[state.arrived]?.id &&
            stack.length < siding.capacity &&
            (siding.allowedColors === null || siding.allowedColors.includes(input.cars[state.arrived]?.color as ColorId))
          : stack.length > 0 &&
            stack[stack.length - 1] === a.carId &&
            state.targetPos < input.target.length &&
            stack[stack.length - 1] === input.target[state.targetPos];
      if (structurallyLegal) {
        const sidings = state.sidings.map((stk) => [...stk]);
        if (a.kind === 'push') {
          sidings[a.siding].push(a.carId);
          nextState = { arrived: state.arrived + 1, targetPos: state.targetPos, sidings };
        } else {
          sidings[a.siding].pop();
          nextState = { arrived: state.arrived, targetPos: state.targetPos + 1, sidings };
        }
      }
    }

    // 3) after 快照必须等于独立应用结果
    const expectedAfter = snapshotFromState(nextState, input.target);
    if (!step.after || !sameSnapshot(step.after, expectedAfter)) {
      stepErrors.push(`${tag}：after 快照与独立重放结果不一致（到达位 ${expectedAfter.arrivedPos}，目标位 ${expectedAfter.targetPos}，侧线 ${JSON.stringify(expectedAfter.sidings)}）`);
    }

    checked += 1;
    if (stepErrors.length) {
      stepIssues.push({ step: i, errors: stepErrors });
      errors.push(...stepErrors.map((e) => `步骤 ${i + 1}：${e}`));
    }
    state = nextState;
  }

  // 4) 终态：全部来车到达、全部目标按序出场、侧线全空
  const finalOk =
    state.arrived === input.cars.length &&
    state.targetPos === input.target.length &&
    state.sidings.every((stk) => stk.length === 0) &&
    input.target.every((id, i) => id === input.target[i]); // 占位：目标序列本身即作者给定

  if (!finalOk) {
    const msg = `计划未到达完整目标：到达位 ${state.arrived}/${input.cars.length}，出场位 ${state.targetPos}/${input.target.length}，滞留侧线 ${JSON.stringify(state.sidings)}`;
    errors.push(msg);
    stepIssues.push({ step: steps.length, errors: [msg] });
  }

  return {
    ok: errors.length === 0 && finalOk,
    inputValid: true,
    inputErrors: [],
    stepIssues,
    errors,
    checkedSteps: checked,
    finalOk,
  };
}

/** 供 UI / 自检快速判定 */
export function isPlanVerified(input: YardInput, steps: YardStep[]): boolean {
  return validatePlan(input, steps).ok;
}
