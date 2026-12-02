// 求解控制 + 结果 / 统计 / 验证 / 阻断 / 档案与导出操作。
// 当一次预算截断搜索发生在「同一输入已有验证完整计划」之后时，主卡片保留原计划，
// 另出一张「最近尝试」卡片展示截断结果——预算用尽保已有完整可行计划或未完成。

import type { YardDeskApi, BudgetKey } from '../../yard/useYardDesk';
import type { YardOutcome } from '../../yard/types';

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="yard-stat">
      <span className="yard-stat-value">{value}</span>
      <span className="yard-stat-label">{label}</span>
      {hint && <span className="yard-stat-hint">{hint}</span>}
    </div>
  );
}

const STATUS_META = {
  solved: { text: '已找到完整可行计划', cls: 'ok' },
  unsolvable: { text: '穷尽搜索 · 判定无解', cls: 'fail' },
  incomplete: { text: '预算耗尽 · 未完成（非无解证明）', cls: 'warn' },
} as const;

function ResultStats({ o }: { o: YardOutcome }) {
  return (
    <div className="yard-stats-grid">
      <Stat label="展开次数" value={o.stats.expansions} hint={o.algorithm === 'dfs' ? '含余局重复展开' : '不同状态各一次'} />
      <Stat
        label="峰值保留状态"
        value={o.stats.peakRetainedStates}
        hint={o.algorithm === 'dfs' ? '当前路径最大帧深' : '已见状态表峰值'}
      />
      {o.algorithm === 'layered' ? (
        <>
          <Stat label="峰值前沿" value={o.stats.peakFrontier} />
          <Stat label="已见状态总数" value={o.stats.distinctStates} />
        </>
      ) : (
        <>
          <Stat label="死端帧" value={o.stats.deadEndFrames ?? 0} />
          <Stat label="最大路径深度" value={o.stats.maxDepth} />
        </>
      )}
      <Stat label="计划步数" value={o.steps.length} />
    </div>
  );
}

function ResultCard({ y, o }: { y: YardDeskApi; o: YardOutcome }) {
  const meta = STATUS_META[o.status];
  const sidingLabel = (siding: number) => y.input.sidings[siding]?.name ?? String(siding + 1);
  return (
    <div className={`yard-result yard-result-${meta.cls}`}>
      <div className="yard-result-head">
        <span className={`yard-status-pill ${meta.cls}`}>{meta.text}</span>
        <span className="muted small">{o.algorithm === 'layered' ? '分层合并 BFS' : '单路径 DFS'} · 耗时 {o.stats.elapsedMs}ms</span>
      </div>

      <ResultStats o={o} />

      {o.status === 'solved' && o.validation && (
        <div className={`yard-validation ${o.validation.ok ? 'ok' : 'fail'}`}>
          {o.validation.ok ? (
            <>✅ 独立验证器逐步通过：{o.validation.checkedSteps} 步的动作合法性、每步前后各侧线有序内容 / 到达位 / 出场前缀全部一致，终态为完整目标。</>
          ) : (
            <>⛔ 独立验证未通过：{o.validation.errors.slice(0, 3).join('；')}</>
          )}
        </div>
      )}

      {o.status === 'unsolvable' && o.blockage && (
        <details className="yard-blockage" open>
          <summary>🧱 具体阻断点（{o.blockage.title}）</summary>
          <div className="yard-blockage-body">
            {o.blockage.lines.map((line, i) => <p key={i}>{line}</p>)}
            <p className="muted small">
              到达该阻断的动作路径：
              {o.blockage.path.length
                ? o.blockage.path.map((a) => `${a.kind === 'push' ? '入' : '出'}${a.carId}@${sidingLabel(a.siding)}`).join(' → ')
                : '（初始状态）'}
            </p>
          </div>
        </details>
      )}

      {o.status === 'incomplete' && o.validation && !o.validation.inputValid && (
        <div className="yard-validation fail">
          ⛔ 输入不合法：{o.validation.inputErrors.join('；')}
        </div>
      )}
    </div>
  );
}

export function YardSolvePanel({ y }: { y: YardDeskApi }) {
  const o = y.outcome;
  const attempt = y.attempt;

  return (
    <div className="card yard-solve-card">
      <h3>② 生成侧线操作计划</h3>

      <div className="yard-algo-row" role="radiogroup" aria-label="搜索路线">
        <button
          type="button"
          role="radio"
          aria-checked={y.algorithm === 'layered'}
          className={`yard-algo-option ${y.algorithm === 'layered' ? 'active' : ''}`}
          onClick={() => y.setAlgorithm('layered')}
        >
          <b>分层合并 BFS（推荐）</b>
          <small>按动作数分层 · 已见状态+首次前驱 · 同余局只展开一次；占用浏览器内存更多</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={y.algorithm === 'dfs'}
          className={`yard-algo-option ${y.algorithm === 'dfs' ? 'active' : ''}`}
          onClick={() => y.setAlgorithm('dfs')}
        >
          <b>单路径 DFS 回溯</b>
          <small>只留当前路径与各层未试动作 · 弹帧撤回 · 不跨分支记已见；会重算相同余局</small>
        </button>
      </div>

      <div className="yard-budget-row">
        <label className="yard-budget-select">
          <span>展开预算（状态展开上限）</span>
          <select value={y.budgetKey} onChange={(e) => y.setBudgetKey(e.target.value as BudgetKey)}>
            <option value="full">不限 · 穷尽（可证明无解）</option>
            <option value="b20">小预算 20（截断演示）</option>
            <option value="b100">中预算 100</option>
            <option value="custom">自定义…</option>
          </select>
        </label>
        {y.budgetKey === 'custom' && (
          <label className="yard-custom-budget">
            <span>上限</span>
            <input
              type="number"
              min={1}
              max={100000}
              value={y.customBudget}
              onChange={(e) => y.setCustomBudget(Number(e.target.value))}
            />
          </label>
        )}
        <button type="button" className="btn btn-primary yard-solve-btn" onClick={y.runSolve} disabled={y.running || !y.inputValid}>
          {y.running ? '搜索中…' : o?.status === 'solved' && !y.stale ? '↻ 重新求解' : '▶ 求解 / 穷尽检查'}
        </button>
      </div>
      <p className="yard-budget-note">
        预算先耗尽且未得完整计划时结果为「未完成」，不会把搜索中间前缀当方案，也不能作为无解证明；
        只有不限预算穷尽全部可达状态仍无目标才判「无解」。
      </p>

      {attempt && (
        <div className="yard-attempt-card">
          <div className={`yard-status-pill ${STATUS_META[attempt.status].cls}`}>
            最近一次搜索：{STATUS_META[attempt.status].text}
          </div>
          <div className="yard-attempt-stats">
            展开 <b>{attempt.stats.expansions}</b>
            {attempt.stats.budget !== null ? ` / 预算 ${attempt.stats.budget}` : ' / 不限'}
            {' · '}路线：{attempt.algorithm === 'layered' ? '分层合并' : '单路径 DFS'}
          </div>
          <div className="hint-line warn yard-attempt-note">
            同一输入上此前通过独立验证的完整计划已保留（见下方绿色卡片与左侧动画），可继续播放、另存与导出；
            本次截断 / 失败结果不会覆盖完整方案。
          </div>
        </div>
      )}

      {o && <ResultCard y={y} o={o} />}

      <div className="btn-row yard-doc-actions">
        <button type="button" className="btn" onClick={y.saveInputDoc}>💾 另存输入</button>
        <button type="button" className="btn" onClick={y.savePlanDoc} disabled={!y.canExport}>📦 另存计划</button>
        <button type="button" className="btn btn-primary" onClick={y.exportSpec} disabled={!y.canExport}>📤 导出关卡说明</button>
        <button type="button" className="btn btn-ghost" onClick={y.openDocs}>📚 编组档案</button>
        <button type="button" className="btn btn-ghost" onClick={() => y.setModal('checks')}>🧪 编组自检</button>
      </div>
      <p className="muted small yard-export-note">
        「另存输入 / 计划」分别写入浏览器 IndexedDB 的 yardDocs 仓库；导出的关卡说明为 Markdown，
        含每步前后快照。没有完整验证通过的计划时，保存计划与导出均不可用。
      </p>
    </div>
  );
}
