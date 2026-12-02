// 独立编组台视图：抽象栈规则的作者工作台 + 新建编组练习动画视图。
// 与主棋盘（play/edit）平级的第三个模式，不调用 src/engine 的轨道求解器。

import type { Studio } from '../../state/studio';
import { useYardDesk } from '../../yard/useYardDesk';
import { YardBoard } from './YardBoard';
import { YardInputPanel } from './YardInputPanel';
import { YardSolvePanel } from './YardSolvePanel';
import { YardStepList, YardTransport } from './YardPlayback';
import { YardChecksModal, YardDocsModal } from './YardModals';

export function YardDesk({ s }: { s: Studio }) {
  const y = useYardDesk(s.pushToast);

  return (
    <div className="yard-view">
      <div className="yard-rule-banner" role="note">
        <span className="yard-rule-icon">🧩</span>
        <div className="yard-rule-text">
          <b>独立编组台 · 明确简化的抽象侧线栈规则</b>
          <span>
            来车按身份序列逐节到达，下一节必须推入某条<b>未满且颜色许可</b>的编号侧线顶端；
            随时只能弹出侧线<b>顶端</b>一节，且它必须正是目标序列下一节；不能跳取栈底、不能在侧线间直接搬车。
            生成的计划在下方「编组练习视图」逐步动画——它是抽象编组顺序，<b>不冒称可在主棋盘任意父任务轨道上直接驾驶</b>。
          </span>
        </div>
        <button type="button" className="btn btn-small yard-rule-check-btn" onClick={() => y.setModal('checks')}>
          🧪 强制例子自检
        </button>
      </div>

      <div className="yard-layout">
        <section className="yard-stage-col">
          <div className="card yard-stage-card">
            <div className="yard-stage-head">
              <h3>🎬 编组练习视图（逐步动画）</h3>
              <span className="tag">抽象栈 · 非几何轨道驾驶</span>
            </div>
            <YardBoard y={y} />
            <YardTransport y={y} />
          </div>
          <YardStepList y={y} />
        </section>

        <aside className="yard-side-col">
          <YardInputPanel y={y} />
          <YardSolvePanel y={y} />
        </aside>
      </div>

      {y.modal === 'docs' && <YardDocsModal y={y} />}
      {y.modal === 'checks' && <YardChecksModal y={y} />}
    </div>
  );
}
