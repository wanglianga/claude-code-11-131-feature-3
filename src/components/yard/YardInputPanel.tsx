// 编组台左侧（右栏）输入编辑：样例载入、来车身份/颜色、目标序列、
// 侧线容量与颜色许可。所有修改经 useYardDesk 进入不可变更新并使旧计划失效。

import { useMemo } from 'react';
import { COLOR_IDS, COLORS } from '../../engine/types';
import type { ColorId } from '../../engine/types';
import { YARD_PRESETS } from '../../yard/presets';
import { validateInput } from '../../yard/validator';
import type { YardDeskApi } from '../../yard/useYardDesk';

function ColorDot({ color, size = 12 }: { color: ColorId; size?: number }) {
  const spec = COLORS[color];
  return (
    <span
      className="inline-swatch"
      style={{ width: size, height: size, background: spec.body, borderColor: spec.dark }}
      title={spec.name}
    />
  );
}

export function YardInputPanel({ y }: { y: YardDeskApi }) {
  const validation = useMemo(() => validateInput(y.input), [y.input]);

  return (
    <div className="card yard-input-card">
      <h3>① 题目输入（作者给定到达 / 出场顺序）</h3>

      <label className="yard-field">
        <span>关卡名称</span>
        <input value={y.input.name} onChange={(e) => y.setName(e.target.value)} placeholder="我的编组题" />
      </label>

      <div className="yard-preset-grid">
        {YARD_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="btn btn-small yard-preset-btn"
            title={p.hint}
            onClick={() => y.loadPreset(p)}
          >
            {p.label}
          </button>
        ))}
        <button type="button" className="btn btn-small yard-preset-btn" onClick={y.loadBlank}>＋ 空白题</button>
      </div>

      {/* 来车序列 */}
      <div className="yard-edit-section">
        <div className="yard-edit-head">
          <b>来车到达序列（{y.input.cars.length} 节，身份唯一）</b>
          <button type="button" className="btn btn-small" onClick={y.addCar}>＋ 加一节</button>
        </div>
        <div className="yard-car-edit-list">
          {y.input.cars.map((c, i) => (
            <div key={`car-${i}`} className="yard-car-edit-row">
              <span className="yard-ord">{i + 1}</span>
              <input
                className="yard-id-input"
                value={c.id}
                aria-label={`第 ${i + 1} 节来车身份`}
                onChange={(e) => y.setCarId(i, e.target.value)}
              />
              <select
                className="yard-color-select"
                value={c.color}
                aria-label={`${c.id} 颜色`}
                onChange={(e) => y.setCarColor(i, e.target.value as ColorId)}
              >
                {COLOR_IDS.map((col) => (
                  <option key={col} value={col}>{COLORS[col].name}</option>
                ))}
              </select>
              <ColorDot color={c.color} />
              <span className="yard-row-ops">
                <button type="button" className="btn btn-small" disabled={i === 0} onClick={() => y.moveCar(i, -1)} title="提前到达">↑</button>
                <button type="button" className="btn btn-small" disabled={i === y.input.cars.length - 1} onClick={() => y.moveCar(i, 1)} title="延后到达">↓</button>
                <button type="button" className="btn btn-small btn-danger" disabled={y.input.cars.length <= 1} onClick={() => y.removeCar(i)} title="删除该车">✕</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 目标序列 */}
      <div className="yard-edit-section">
        <div className="yard-edit-head">
          <b>目标出场序列（必须是来车身份的排列）</b>
          <span className="yard-target-quick">
            <button type="button" className="btn btn-small" onClick={() => y.fillTarget('arrival')}>= 来车顺序</button>
            <button type="button" className="btn btn-small" onClick={() => y.fillTarget('reverse')}>逆序</button>
            <button type="button" className="btn btn-small" onClick={y.addTarget}>＋ 位</button>
          </span>
        </div>
        <div className="yard-car-edit-list">
          {y.input.target.map((tid, i) => (
            <div key={`tgt-${i}`} className="yard-car-edit-row yard-target-edit-row">
              <span className="yard-ord target">{i + 1}</span>
              <select
                className="yard-id-select"
                value={tid}
                aria-label={`目标第 ${i + 1} 节身份`}
                onChange={(e) => y.setTargetAt(i, e.target.value)}
              >
                {y.input.cars.map((c) => (
                  <option key={c.id} value={c.id}>{c.id}（{COLORS[c.color].name}）</option>
                ))}
                {!y.input.cars.some((c) => c.id === tid) && <option value={tid}>{tid}（缺失）</option>}
              </select>
              <ColorDot color={y.input.cars.find((c) => c.id === tid)?.color ?? 'gray'} />
              <span className="yard-row-ops">
                <button type="button" className="btn btn-small" disabled={i === 0} onClick={() => y.moveTarget(i, -1)}>↑</button>
                <button type="button" className="btn btn-small" disabled={i === y.input.target.length - 1} onClick={() => y.moveTarget(i, 1)}>↓</button>
                <button type="button" className="btn btn-small btn-danger" disabled={y.input.target.length <= 1} onClick={() => y.removeTarget(i)}>✕</button>
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 侧线配置 */}
      <div className="yard-edit-section">
        <div className="yard-edit-head">
          <b>编号侧线（正整数容量 + 颜色用途锁定）</b>
          <button type="button" className="btn btn-small" onClick={y.addSiding}>＋ 加侧线</button>
        </div>
        <div className="yard-siding-edit-list">
          {y.input.sidings.map((s, i) => (
            <div key={s.id} className="yard-siding-edit-card">
              <div className="yard-siding-edit-row">
                <label className="yard-siding-name-input">
                  <span>编号</span>
                  <input value={s.name} aria-label={`侧线 ${i + 1} 编号`} onChange={(e) => y.setSidingName(i, e.target.value)} />
                </label>
                <label className="yard-cap-input">
                  <span>容量（栈深）</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={s.capacity}
                    aria-label={`侧线 ${s.name} 容量`}
                    onChange={(e) => y.setSidingCapacity(i, Number(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className={`btn btn-small ${s.allowedColors === null ? 'btn-primary' : ''}`}
                  onClick={() => y.setSidingUnrestricted(i, s.allowedColors !== null)}
                  title="切换为不限制颜色"
                >
                  {s.allowedColors === null ? '颜色不限 ✓' : '设为不限'}
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  disabled={y.input.sidings.length <= 1}
                  onClick={() => y.removeSiding(i)}
                >
                  删除线
                </button>
              </div>
              <div className="yard-color-allow-row">
                <span className="yard-color-allow-label">允许颜色：</span>
                {COLOR_IDS.map((col) => {
                  const active = s.allowedColors !== null && s.allowedColors.includes(col);
                  return (
                    <button
                      key={col}
                      type="button"
                      className={`color-swatch sm ${active ? 'active' : ''} ${s.allowedColors === null ? 'dimmed' : ''}`}
                      style={{ background: COLORS[col].body }}
                      title={`${s.name} 号侧线允许${COLORS[col].name}色${active ? '（点击移除）' : '（点击加入）'}`}
                      aria-pressed={active}
                      onClick={() => y.toggleSidingColor(i, col)}
                    />
                  );
                })}
                {s.allowedColors !== null && s.allowedColors.length === 0 && (
                  <span className="yard-color-warn">未选颜色＝该线暂不允许任何车推入（点颜色或「设为不限」）</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {!validation.inputValid && (
        <div className="hint-line error yard-validation-errors">
          <b>输入校验未通过（求解与导出将被阻止）：</b>
          <ul>
            {validation.inputErrors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </div>
      )}
      {y.stale && (
        <div className="hint-line warn">输入已相对当前计划发生变化：旧计划标记为失效，播放 / 导出已停用，请重新求解。</div>
      )}
    </div>
  );
}
