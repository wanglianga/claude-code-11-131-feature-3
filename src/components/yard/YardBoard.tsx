// 编组练习视图：用 HTML/CSS 渲染抽象栈侧线并按计划游标逐步动画。
// 侧线车辆绝对定位、按栈内序号计算 bottom，序号变化时 CSS transition 平滑滑移；
// 新推入 / 新弹出的车带入场动画。所有内容来自当前游标对应的前后快照。

import type { CSSProperties } from 'react';
import { COLORS } from '../../engine/types';
import type { ColorId } from '../../engine/types';
import type { YardDeskApi } from '../../yard/useYardDesk';
import type { YardSnapshot } from '../../yard/types';

const CAR_H = 40;
const PITCH = 46; // 车高 40 + 间距 6
const BOTTOM_PAD = 10;

function CarBlock({
  id,
  color,
  className,
  style,
  title,
}: {
  id: string;
  color: ColorId;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  const spec = COLORS[color] ?? COLORS.gray;
  return (
    <div
      className={`yard-car ${className ?? ''}`}
      title={title ?? `${id}（${spec.name}色）`}
      style={{
        background: `linear-gradient(180deg, ${spec.light} 0%, ${spec.body} 42%, ${spec.dark} 100%)`,
        borderColor: spec.dark,
        ...style,
      }}
    >
      <span className="yard-car-id">{id}</span>
      <span className="yard-car-color-dot" style={{ background: spec.body }} />
    </div>
  );
}

function snapshotCarColor(y: YardDeskApi, id: string): ColorId {
  return y.input.cars.find((c) => c.id === id)?.color ?? 'gray';
}

export function YardBoard({ y }: { y: YardDeskApi }) {
  const snap: YardSnapshot = y.viewSnapshot;
  const active = y.activeStep;
  const n = y.input.cars.length;
  const arrivedNext = snap.arrivedPos < n ? y.input.cars[snap.arrivedPos] : null;
  const remainingArrival = y.input.cars.slice(snap.arrivedPos);

  return (
    <div className="yard-board">
      {/* 状态条 */}
      <div className="yard-board-status">
        <span className="yard-stat-chip">到达位置 {snap.arrivedPos}/{n}</span>
        <span className="yard-stat-chip">出场位置 {snap.targetPos}/{y.input.target.length}</span>
        <span className={`yard-stat-chip ${y.stale ? 'warn' : y.steps.length ? 'ok' : ''}`}>
          {y.stale ? '旧计划已失效（输入已改）' : y.outcome?.status === 'solved' ? `已验证计划 · ${y.steps.length} 步` : y.outcome?.status === 'unsolvable' ? '穷尽无解' : y.outcome?.status === 'incomplete' ? '未完成（预算）' : '待求解'}
        </span>
      </div>

      {/* 来车到达 lane */}
      <div className="yard-lane yard-arrival-lane">
        <div className="yard-lane-label">
          <b>来车到达序列</b>
          <small>按身份顺序逐节到达 · 下一节必须入栈</small>
        </div>
        <div className="yard-lane-track">
          {remainingArrival.length === 0 && <span className="yard-lane-empty">所有来车均已到达</span>}
          {remainingArrival.map((c, i) => (
            <div key={c.id} className="yard-arrival-item">
              <CarBlock
                id={c.id}
                color={c.color}
                className={`yard-mini-car ${i === 0 ? 'is-next' : ''} ${active?.action.kind === 'push' && active.action.carId === c.id && i === 0 ? 'is-action' : ''}`}
              />
              {i === 0 && <span className="yard-next-flag">下一节</span>}
            </div>
          ))}
          {arrivedNext && <span className="yard-flow-arrow">⇒ 推入侧线顶端</span>}
        </div>
      </div>

      {/* 侧线栈区 */}
      <div className="yard-sidings">
        {y.input.sidings.map((spec, i) => {
          const stack = snap.sidings[i] ?? [];
          const stackHeight = spec.capacity * PITCH + 14;
          const colors = spec.allowedColors;
          return (
            <div key={spec.id} className={`yard-siding ${active?.action.siding === i ? 'is-active-siding' : ''}`}>
              <div className="yard-siding-head">
                <div className="yard-siding-name">
                  <span className="yard-siding-no">{spec.name}</span>
                  <span className="yard-siding-title">号侧线</span>
                </div>
                <div className="yard-siding-meta">
                  <span className="tag">容量 {spec.capacity}</span>
                  <span className={`tag ${colors === null ? 'tag-green' : 'tag-blue'}`}>
                    {colors === null ? '颜色不限' : `仅 ${colors.map((c) => COLORS[c].name).join('/')}`}
                  </span>
                </div>
              </div>
              <div className="yard-stack" style={{ height: stackHeight }}>
                <div className="yard-top-edge" title="栈顶：推入 / 弹出都发生在这一端">
                  <span>栈顶 ▲ 推入/弹出端</span>
                </div>
                {/* 容量槽位 */}
                {Array.from({ length: spec.capacity }).map((_, idx) => (
                  <div
                    key={`slot-${idx}`}
                    className="yard-slot"
                    style={{ bottom: BOTTOM_PAD + idx * PITCH, height: CAR_H }}
                  />
                ))}
                {/* 栈内车辆（自底到顶数组，末尾为顶） */}
                {stack.map((id, idx) => {
                  const isTop = idx === stack.length - 1;
                  const isAction = !!active && active.action.siding === i && active.action.carId === id;
                  return (
                    <CarBlock
                      key={id}
                      id={id}
                      color={snapshotCarColor(y, id)}
                      className={`yard-stack-car ${isTop ? 'is-top' : ''} ${isAction ? `is-action action-${active!.action.kind}` : ''} ${idx === stack.length - 1 && active?.action.kind === 'pop' && isAction ? 'is-popping' : ''}`}
                      style={{ bottom: BOTTOM_PAD + idx * PITCH, height: CAR_H, zIndex: idx + 2 }}
                    />
                  );
                })}
                <div className="yard-bottom-buffer" title="车挡 / 栈底（车辆自此处向上堆叠）" />
              </div>
            </div>
          );
        })}
      </div>

      {/* 目标 / 出场 lane */}
      <div className="yard-lane yard-exit-lane">
        <div className="yard-lane-label">
          <b>目标出场序列</b>
          <small>只有栈顶正是下一节才能弹出出场</small>
        </div>
        <div className="yard-target-track">
          {y.input.target.map((id, i) => {
            const done = i < snap.targetPos;
            const current = i === snap.targetPos && snap.targetPos < y.input.target.length;
            const color = snapshotCarColor(y, id);
            return (
              <div key={`t-${i}-${id}`} className={`yard-target-item ${done ? 'done' : ''} ${current ? 'current' : ''}`}>
                <span className="yard-target-ord">{i + 1}</span>
                <CarBlock id={id} color={color} className="yard-mini-car" />
                <span className="yard-target-state">{done ? '✓ 已出' : current ? '下一节' : '等待'}</span>
              </div>
            );
          })}
        </div>
        <div className="yard-exit-prefix">
          <span className="yard-exit-prefix-label">出场口（按弹出顺序）：</span>
          {snap.exitPrefix.length === 0 && <span className="yard-lane-empty">尚无车出场</span>}
          {snap.exitPrefix.map((id, i) => (
            <CarBlock
              key={`exit-${id}-${i}`}
              id={id}
              color={snapshotCarColor(y, id)}
              className={`yard-mini-car yard-exit-car ${i === snap.exitPrefix.length - 1 && active?.action.kind === 'pop' ? 'is-action' : ''}`}
            />
          ))}
        </div>
      </div>

      {/* 当前步解说 */}
      <div className={`yard-caption ${active ? `kind-${active.action.kind}` : ''}`}>
        {active ? (
          <>
            <span className="yard-caption-step">第 {active.index + 1}/{y.steps.length} 步</span>
            <span>{active.note}</span>
          </>
        ) : y.stale ? (
          <span>输入（序列 / 容量 / 颜色许可）已修改，旧计划与动画已失效；请重新求解并通过独立验证。</span>
        ) : y.steps.length === 0 ? (
          <span>在右侧编辑来车与目标序列、配置侧线容量与颜色许可，选择搜索路线后点击「求解」；找到的完整计划会在这里逐步动画。</span>
        ) : y.cursor === 0 ? (
          <span>初始状态：全部车辆在到达序列，侧线为空。点击播放或单步开始。</span>
        ) : (
          <span>播放完成：{y.steps.length} 步全部执行完毕，出场序列与目标一致。</span>
        )}
      </div>
    </div>
  );
}
