// @vitest-environment jsdom
// 编组台 React 冒烟：进入第三模式、求解默认例1、动画步骤列表、编组自检 7 场景、
// 容量1阻断样例的无解卡片、编组输入档案保存/载入（fake-indexeddb）。
import 'fake-indexeddb/auto';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { act } from 'react-dom/test-utils';
import { createRoot } from 'react-dom/client';
import App from '../src/App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!globalThis.requestAnimationFrame) {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number) as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof cancelAnimationFrame;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buttonByText(text: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(text)) as
    | HTMLButtonElement
    | undefined;
}

async function clickButton(text: string): Promise<void> {
  const btn = buttonByText(text);
  expect(btn, `找不到按钮：${text}`).toBeTruthy();
  await act(async () => {
    btn!.click();
    await sleep(40);
  });
}

async function waitForText(text: string, timeoutMs = 20000): Promise<void> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((document.body.textContent ?? '').includes(text)) return;
    await act(async () => {
      await sleep(100);
    });
  }
  throw new Error(`等待文本超时：${text}`);
}

describe('编组台 React 冒烟', () => {
  let container: HTMLElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    document.body.innerHTML = '<div id="yard-smoke-root"></div>';
    container = document.getElementById('yard-smoke-root')!;
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
      await sleep(30);
    });
  });

  it('进入编组台，默认例1求解出 6 步已验证计划并渲染动画与步骤', async () => {
    await act(async () => {
      root.render(<App />);
      await sleep(120);
    });

    await clickButton('编组台');
    await waitForText('独立编组台 · 明确简化的抽象侧线栈规则');
    expect(document.body.textContent).toContain('编组练习视图');
    // 明确的抽象规则边界声明
    expect(document.body.textContent).toContain('不冒称可在主棋盘任意父任务轨道上直接驾驶');

    // 默认输入即例1（ABC→BAC，两条容量2），默认分层合并 + 不限预算
    await clickButton('求解 / 穷尽检查');
    await waitForText('已找到完整可行计划', 15000);
    await waitForText('独立验证器逐步通过', 5000);

    // 6 个步骤行；导出 / 另存计划按钮已启用
    await waitForText('计划步骤（点击跳转', 5000);
    const rows = document.querySelectorAll('.yard-step-row');
    expect(rows).toHaveLength(6);
    const exportBtn = buttonByText('导出关卡说明');
    expect(exportBtn?.disabled).toBe(false);
    const savePlanBtn = buttonByText('另存计划');
    expect(savePlanBtn?.disabled).toBe(false);

    // 统计卡出现分层路线数字（默认路线展开 23 / 峰值保留 23）
    expect(document.querySelector('.yard-stats-grid')?.textContent).toContain('23');

    // 播放控制存在且可单步：先重置到初始态（停掉自动播放），再单步一次 → 1/6
    await clickButton('⏮ 重置');
    const stepForward = buttonByText('单步 ▶');
    expect(stepForward).toBeTruthy();
    await clickButton('单步 ▶');
    await sleep(60);
    expect(document.querySelector('.yard-step-counter')?.textContent).toContain('1/6');
  }, 40000);

  it('编组自检弹窗在 jsdom 跑出 7/7 场景与 41 项断言', async () => {
    await act(async () => {
      root.render(<App />);
      await sleep(100);
    });
    await clickButton('编组台');
    await waitForText('独立编组台 · 明确简化的抽象侧线栈规则');
    await clickButton('编组自检');
    await waitForText('7/7 场景通过', 25000);
    const summary = document.querySelector('.yard-check-summary')?.textContent ?? '';
    expect(summary).toContain('7/7 场景通过');
    expect(summary).toContain('41/41 断言通过');
    expect(document.querySelectorAll('.modal .check-card').length).toBe(7);
    expect(document.querySelectorAll('.modal .assert-row.fail').length).toBe(0);
    // 例2 计数核对文本出现
    expect(document.body.textContent).toContain('余局 R 重走 3 次');
    // 关闭弹窗
    await act(async () => {
      (document.querySelector('.modal-close') as HTMLButtonElement).click();
      await sleep(50);
    });
    expect(document.querySelector('.modal')).toBeFalsy();
  }, 60000);

  it('已验证计划后再用小预算求解被截断：保留完整计划并显示最近尝试', async () => {
    await act(async () => {
      root.render(<App />);
      await sleep(100);
    });
    await clickButton('编组台');
    await waitForText('独立编组台 · 明确简化的抽象侧线栈规则');

    // 默认分层 + 不限预算：例1 需展开 23 个状态才找到计划
    await clickButton('求解 / 穷尽检查');
    await waitForText('已找到完整可行计划', 15000);
    await waitForText('独立验证器逐步通过', 5000);
    expect(buttonByText('导出关卡说明')?.disabled).toBe(false);

    // 切到小预算 20（小于 23）再求解
    const select = document.querySelector('.yard-budget-select select') as HTMLSelectElement;
    expect(select).toBeTruthy();
    await act(async () => {
      select.value = 'b20';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await sleep(30);
    });
    await clickButton('重新求解');
    await waitForText('最近一次搜索：预算耗尽 · 未完成', 15000);

    // 原绿色完整计划卡片仍在、导出仍可用（预算用尽保已有完整可行计划）
    expect(document.body.textContent).toContain('已找到完整可行计划');
    expect(buttonByText('导出关卡说明')?.disabled).toBe(false);
    expect(document.querySelector('.yard-attempt-card')?.textContent).toContain('展开 20');
  }, 45000);

  it('容量1阻断样例显示穷尽无解与具体阻断；输入可另存并从档案载入', async () => {
    await act(async () => {
      root.render(<App />);
      await sleep(100);
    });
    await clickButton('编组台');
    await waitForText('独立编组台 · 明确简化的抽象侧线栈规则');

    // 载入单线容量1阻断样例
    await clickButton('例1阻断：单线容量1');
    await sleep(60);
    await clickButton('求解 / 穷尽检查');
    await waitForText('穷尽搜索 · 判定无解', 15000);
    await waitForText('容量 1 已占满', 5000);
    expect(document.querySelector('.yard-blockage')).toBeTruthy();
    // 无解时导出 / 另存计划仍禁用
    expect(buttonByText('导出关卡说明')?.disabled).toBe(true);
    expect(buttonByText('另存计划')?.disabled).toBe(true);

    // 另存输入并打开档案
    await clickButton('另存输入');
    await sleep(120);
    await clickButton('编组档案');
    await waitForText('输入档案', 8000);
    const cards = document.querySelectorAll('.yard-doc-card');
    expect(cards.length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).toContain('例1阻断');

    // 载入该档案：弹窗关闭，工作台仍显示该阻断题名称
    const loadBtn = [...document.querySelectorAll('.yard-doc-card button')].find((b) => (b.textContent ?? '').includes('载入')) as HTMLButtonElement;
    await act(async () => {
      loadBtn.click();
      await sleep(120);
    });
    expect(document.querySelector('.modal')).toBeFalsy();
    expect((document.querySelector('.yard-field input') as HTMLInputElement | null)?.value).toContain('例1阻断');
  }, 45000);
});
