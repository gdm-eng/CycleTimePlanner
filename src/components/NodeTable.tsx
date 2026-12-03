import { nodeDuration } from '../engine/duration';
import { nodeUnitId } from '../engine/units';
import type { ElecMode, FlowNode } from '../model/types';
import { KIND_LABEL, TIMED_KINDS } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { NumField, TextField, TimeField } from './fields';

export function NodeTable() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const { select, updateNode, updateTiming } = useStore.getState();
  const calc = useCalc();
  const unit = project.settings.displayUnit;

  const first = new Map<string, number>();
  for (const i of calc.items) if (!first.has(i.origId)) first.set(i.origId, i.start);
  const rows = project.nodes
    .filter((n) => TIMED_KINDS.includes(n.kind))
    .sort((a, b) => (first.get(a.id) ?? Infinity) - (first.get(b.id) ?? Infinity));

  const unitName = (id?: string) => project.units.find((u) => u.id === id)?.name;
  const stat = (n: FlowNode) => {
    const occ = calc.items.filter((i) => i.origId === n.id);
    if (!occ.length) return null;
    return { start: occ[0].start, float: Math.min(...occ.map((o) => o.float)), crit: occ.some((o) => o.critical), count: occ.length };
  };

  return (
    <div className="table-wrap">
      <table className="node-table">
        <thead>
          <tr>
            <th>名前</th>
            <th>種類</th>
            <th>ユニット</th>
            <th>アクチュエーター</th>
            <th>入れ方</th>
            <th>時間 / ストローク・速度・加速度・減速度</th>
            <th>エレキ</th>
            <th>動作後の待ち</th>
            <th>合計</th>
            <th>回数</th>
            <th>開始</th>
            <th>余裕</th>
            <th>CP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const d = nodeDuration(n, project.settings);
            const s = stat(n);
            const calcMode = n.kind === 'action' && n.timing.mode === 'calc';
            const c = n.timing.calc;
            return (
              <tr key={n.id} className={`${n.id === selectedId ? 'sel' : ''} ${s ? '' : 'off'}`} onClick={() => select(n.id)}>
                <td><TextField value={n.label} onChange={(v) => updateNode(n.id, { label: v })} /></td>
                <td className="muted">{KIND_LABEL[n.kind]}</td>
                <td>
                  {n.kind === 'action' ? (
                    <span className="muted" title="アクチュエーターのユニット">{unitName(nodeUnitId(n, project)) ?? '—'}</span>
                  ) : (
                    <select value={n.unitId ?? ''} onChange={(e) => updateNode(n.id, { unitId: e.target.value || undefined })}>
                      <option value="">—</option>
                      {project.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  )}
                </td>
                <td>
                  {n.kind === 'action' && (
                    <select value={n.actuatorId ?? ''} onChange={(e) => updateNode(n.id, { actuatorId: e.target.value || undefined })}>
                      <option value="">—</option>
                      {project.actuators.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  )}
                </td>
                <td>
                  {n.kind === 'action' ? (
                    <select value={n.timing.mode} onChange={(e) => updateTiming(n.id, { mode: e.target.value as 'fixed' | 'calc' })}>
                      <option value="fixed">固定値</option>
                      <option value="calc">計算</option>
                    </select>
                  ) : <span className="muted">固定値</span>}
                </td>
                <td className="nowrap">
                  {calcMode ? (
                    <>
                      <NumField width={56} value={c.stroke} unit="mm" onChange={(v) => updateTiming(n.id, { calc: { ...c, stroke: v } })} />
                      <NumField width={56} value={c.vmax} unit="mm/s" onChange={(v) => updateTiming(n.id, { calc: { ...c, vmax: v } })} />
                      <NumField width={64} value={c.accel} unit="a" onChange={(v) => updateTiming(n.id, { calc: { ...c, accel: v } })} />
                      <NumField width={64} value={c.decel} unit="d" onChange={(v) => updateTiming(n.id, { calc: { ...c, decel: v } })} />
                    </>
                  ) : (
                    <TimeField width={70} value={n.timing.fixed} onChange={(v) => updateTiming(n.id, { fixed: v })} />
                  )}
                </td>
                <td>
                  {n.kind === 'timer' ? <span className="muted">—</span> : <>
                  <select value={n.timing.elecMode} onChange={(e) => {
                    const m = e.target.value as ElecMode;
                    updateTiming(n.id, { elecMode: m, ...(m === 'custom' && n.timing.elecMode === 'default' ? { elec: { ...project.settings.elecDefaults } } : {}) });
                  }}>
                    <option value="default">共通</option>
                    <option value="custom">個別</option>
                    <option value="none">なし</option>
                  </select>
                  <span className="muted small"> {fmtTime(d.pre + d.post, unit)}</span>
                  </>}
                </td>
                <td className="nowrap">
                  {n.kind === 'action' ? (
                    <TimeField width={60} value={n.dwell ?? 0} onChange={(v) => updateNode(n.id, { dwell: Math.max(0, v) })} />
                  ) : n.kind === 'timer' ? (
                    <span className="dwell-text small">（全体が待ち）</span>
                  ) : null}
                </td>
                <td className="num"><b>{fmtTime(d.total, unit)}</b></td>
                <td className="num">{s ? `×${s.count}` : '—'}</td>
                <td className="num">{s ? fmtTime(s.start, unit) : '計算外'}</td>
                <td className="num">{s ? fmtTime(s.float, unit) : ''}</td>
                <td className="crit">{s?.crit ? '●' : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && <div className="empty">動作ノードを追加すると一覧が表示されます。</div>}
    </div>
  );
}
