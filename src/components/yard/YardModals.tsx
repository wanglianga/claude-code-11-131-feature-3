// 编组台弹窗：编组档案（输入 / 计划）与编组规则自检（7 个可执行场景）。

import { useEffect, useState } from 'react';
import type { YardDeskApi } from '../../yard/useYardDesk';
import { runYardChecks } from '../../yard/yardChecks';
import type { CheckResult } from '../../engine/scenarios';
import type { YardDocRecord } from '../../yard/types';

function YardModalShell({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return String(ts);
  }
}

export function YardDocsModal({ y }: { y: YardDeskApi }) {
  return (
    <YardModalShell title="编组档案 · 输入与计划（IndexedDB yardDocs）" onClose={() => y.setModal(null)} wide>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={y.saveInputDoc}>💾 把当前输入另存</button>
        <button className="btn" onClick={y.savePlanDoc} disabled={!y.canExport}>📦 把当前验证计划另存</button>
        <button className="btn btn-ghost" onClick={y.refreshDocs}>↻ 刷新</button>
        <span className="muted small">输入与计划分开保存；载入计划会同时恢复其输入快照与逐步动画。</span>
      </div>
      {y.docs.length === 0 && (
        <div className="hint-line">还没有编组档案。在左侧编辑题目后点「另存输入」；求解验证通过后可「另存计划」。</div>
      )}
      <div className="lib-list">
        {y.docs.map((d: YardDocRecord) => (
          <div key={d.id} className="lib-card yard-doc-card">
            <div className="lib-main">
              <div className="lib-title">
                {d.name}
                <span className={`tag ${d.kind === 'plan' ? 'tag-green' : 'tag-blue'}`}>
                  {d.kind === 'plan' ? '计划档案' : '输入档案'}
                </span>
                {d.kind === 'plan' && d.outcome && (
                  <span className={`tag ${d.outcome.status === 'solved' ? 'tag-green' : 'tag-red'}`}>
                    {d.outcome.status === 'solved' ? `已验证 ${d.outcome.steps.length} 步` : d.outcome.status}
                  </span>
                )}
              </div>
              <div className="lib-desc">
                {d.input.cars.length} 节来车 · 目标 {d.input.target.join('→')} · {d.input.sidings.length} 条侧线（容量 {d.input.sidings.map((s) => s.capacity).join('/')}）
              </div>
              <div className="muted small">{formatTime(d.updatedAt)} · {d.id}</div>
            </div>
            <div className="lib-actions">
              <button className="btn btn-primary" onClick={() => y.loadDoc(d)}>载入</button>
              <button className="btn btn-danger" onClick={() => y.deleteDoc(d.id)}>删除</button>
            </div>
          </div>
        ))}
      </div>
    </YardModalShell>
  );
}

export function YardChecksModal({ y }: { y: YardDeskApi }) {
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    setResults(null);
    try {
      setResults(await runYardChecks());
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total = results?.reduce((n, r) => n + r.assertions.length, 0) ?? 0;
  const passed = results?.reduce((n, r) => n + r.assertions.filter((a) => a.pass).length, 0) ?? 0;

  return (
    <YardModalShell title="编组规则自检 · 强制例子与计数核对" onClose={() => y.setModal(null)} wide>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={run} disabled={running}>
          {running ? '正在运行…' : '↻ 重新运行编组自检'}
        </button>
        {results && (
          <span className={`check-summary yard-check-summary ${passed === total ? 'all-pass' : 'has-fail'}`}>
            {results.filter((r) => r.ok).length}/{results.length} 场景通过 · {passed}/{total} 断言通过
          </span>
        )}
      </div>
      <div className="check-list">
        {running && <div className="muted">正在核对例1实际入出次序、容量阻断、例2余局重走/合并计数、预算语义、验证器防篡改、颜色锁定与档案往返…</div>}
        {results?.map((r) => (
          <details key={r.id} className={`check-card ${r.ok ? 'pass' : 'fail'}`} open={!r.ok}>
            <summary>
              <span className={`check-icon ${r.ok ? 'ok' : 'fail'}`}>{r.ok ? '✓' : '✕'}</span>
              <b>{r.title}</b>
              <span className="muted small">{r.summary}（{r.assertions.length}）</span>
            </summary>
            <div className="assert-list">
              {r.assertions.map((a, i) => (
                <div key={i} className={`assert-row ${a.pass ? 'pass' : 'fail'}`}>
                  <span>{a.pass ? '✓' : '✕'}</span>
                  <div>
                    <div className="assert-name">{a.name}</div>
                    <div className="assert-detail">{a.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
      <div className="muted small">
        这些检查与 <code>test/yard.solver.test.ts</code> 共用 <code>src/yard/</code> 下的独立求解器与验证器；
        计数为确定性搜索结果（例2：DFS 展开 107 次、余局 R 重走 3 次；分层展开 46 个不同状态、R 仅展开 1 次、峰值保留 46 状态）。
      </div>
    </YardModalShell>
  );
}
