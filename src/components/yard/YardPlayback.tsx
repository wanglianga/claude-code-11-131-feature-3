// 播放控制条 + 步骤列表（点击跳转）+ 当前步前后快照留痕。

import { COLORS } from '../../engine/types';
import type { YardDeskApi } from '../../yard/useYardDesk';
import type { YardSnapshot, YardStep } from '../../yard/types';

function SnapshotView({ snap, y, title }: { snap: YardSnapshot; y: YardDeskApi; title: string }) {
  return (
    <div className="yard-snap">
      <div className="yard-snap-title">{title}</div>
      <div className="yard-snap-line">
        <span className="yard-snap-k">到达位</span>{snap.arrivedPos}/{y.input.cars.length}
        <span className="yard-snap-k">出场位</span>{snap.targetPos}/{y.input.target.length}
      </div>
      <div className="yard-snap-exit">
        <span className="yard-snap-k">出场前缀</span>
        {snap.exitPrefix.length === 0 ? <span className="muted">空</span> : snap.exitPrefix.map((id, i) => (
          <span key={i} className="yard-snap-chip" style={{ borderColor: COLORS[y.input.cars.find((c) => c.id === id)?.color ?? 'gray'].dark }}>
            {id}
          </span>
        ))}
      </div>
      <div className="yard-snap-stacks">
        {y.input.sidings.map((spec, i) => {
          const stk = snap.sidings[i] ?? [];
          return (
            <div key={spec.id} className="yard-snap-stack">
              <span className="yard-snap-k">{spec.name}号线[底→顶]</span>
              {stk.length === 0 ? <span className="muted">空</span> : stk.map((id, j) => (
                <span key={`${id}-${j}`} className={`yard-snap-chip ${j === stk.length - 1 ? 'top' : ''}`}
                  style={{ background: COLORS[y.input.cars.find((c) => c.id === id)?.color ?? 'gray'].body }}>
                  {id}{j === stk.length - 1 ? '▲' : ''}
                </span>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function YardTransport({ y }: { y: YardDeskApi }) {
  const total = y.steps.length;
  const disabled = total === 0 || y.stale;
  return (
    <div className="yard-transport">
      <div className="yard-transport-btns">
        <button type="button" className="btn btn-small" onClick={y.resetPlayback} disabled={disabled} title="回到初始态">⏮ 重置</button>
        <button type="button" className="btn btn-small" onClick={y.stepBack} disabled={disabled || y.cursor === 0} title="上一步">◀ 单步</button>
        <button type="button" className="btn btn-primary yard-play-btn" onClick={y.togglePlay} disabled={disabled}>
          {y.playing ? '⏸ 暂停' : y.cursor >= total && total > 0 ? '↻ 重播' : '▶ 播放'}
        </button>
        <button type="button" className="btn btn-small" onClick={y.stepForward} disabled={disabled || y.cursor >= total} title="下一步">单步 ▶</button>
      </div>
      <input
        className="yard-scrub"
        type="range"
        min={0}
        max={Math.max(1, total)}
        value={y.cursor}
        disabled={disabled}
        aria-label="步骤进度"
        onChange={(e) => y.stepTo(Number(e.target.value))}
      />
      <span className="yard-step-counter">{y.cursor}/{total} 步</span>
      <label className="yard-speed">
        速度
        <select value={y.speedMs} onChange={(e) => y.setSpeedMs(Number(e.target.value))}>
          <option value={1400}>慢（1.4s）</option>
          <option value={850}>标准（0.85s）</option>
          <option value={420}>快（0.42s）</option>
        </select>
      </label>
    </div>
  );
}

function StepRow({ step, active, onSelect }: { step: YardStep; active: boolean; onSelect: () => void }) {
  const isPush = step.action.kind === 'push';
  return (
    <button type="button" className={`yard-step-row ${active ? 'active' : ''} ${isPush ? 'push' : 'pop'}`} onClick={onSelect}>
      <span className="yard-step-idx">{step.index + 1}</span>
      <span className={`yard-step-badge ${isPush ? 'push' : 'pop'}`}>{isPush ? '入栈' : '出栈'}</span>
      <span className="yard-step-text">{step.note}</span>
    </button>
  );
}

export function YardStepList({ y }: { y: YardDeskApi }) {
  if (y.steps.length === 0) {
    return (
      <div className="card yard-step-empty">
        <h3>③ 计划步骤与逐步留痕</h3>
        <p className="muted small">
          求解成功后，这里列出全部动作；每份候选都保存每步<b>前后各侧线有序内容、已到达位置与出场前缀</b>，
          并由独立验证器逐步检查。点击任意步骤可将画布跳到该步之后。
        </p>
      </div>
    );
  }
  const traceStep = y.cursor === 0 ? y.steps[0] : y.steps[Math.min(y.cursor, y.steps.length) - 1];
  return (
    <div className="card yard-step-card">
      <h3>③ 计划步骤（点击跳转 · 独立验证已通过）</h3>
      <div className="yard-step-list">
        {y.steps.map((s, i) => (
          <StepRow key={s.index} step={s} active={y.cursor - 1 === i} onSelect={() => y.stepTo(i + 1)} />
        ))}
      </div>
      {traceStep && (
        <div className="yard-trace">
          <div className="yard-trace-head">
            {y.cursor === 0 ? `第 1 步执行前（初始态）` : `第 ${traceStep.index + 1} 步前后留痕`} · {traceStep.note}
          </div>
          <div className="yard-snap-grid">
            {y.cursor === 0 ? (
              <SnapshotView snap={traceStep.before} y={y} title="执行前 before" />
            ) : (
              <>
                <SnapshotView snap={traceStep.before} y={y} title={`第 ${traceStep.index + 1} 步 · 执行前 before`} />
                <span className="yard-trace-arrow">→</span>
                <SnapshotView snap={traceStep.after} y={y} title={`第 ${traceStep.index + 1} 步 · 执行后 after`} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
