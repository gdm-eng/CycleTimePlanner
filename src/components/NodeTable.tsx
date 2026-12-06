import { useState } from 'react';
import { durationIn, effectiveTiming } from '../engine/duration';
import { nodeUnitId } from '../engine/units';
import type { ElecMode, FlowNode, NodeKind } from '../model/types';
import { KIND_LABEL, TIMED_KINDS } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { NumField, TextField, TimeField } from './fields';
import { timingSummary } from './PropertyPanel';
import { ActuatorOptions } from './ActuatorPicker';

type SortKey = 'name' | 'kind' | 'unit' | 'actuator' | 'total' | 'start' | 'float';

export function NodeTable() {
  const project = useStore((s) => s.project);
  const selectedIds = useStore((s) => s.selectedIds);
  const { select, toggleSelect, setSelection, updateNode, updateTiming } = useStore.getState();
  const calc = useCalc();
  const unit = project.settings.displayUnit;

  const [q, setQ] = useState('');
  const [unitF, setUnitF] = useState('*');
  const [kindF, setKindF] = useState<'*' | NodeKind>('*');
  const [critOnly, setCritOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'start', asc: true });

  const unitName = (id?: string) => project.units.find((u) => u.id === id)?.name;
  const actName = (n: FlowNode) => (n.actuatorId ? project.actuators.find((a) => a.id === n.actuatorId)?.name ?? '' : '');
  const stat = (n: FlowNode) => {
    const occ = calc.items.filter((i) => i.origId === n.id);
    if (!occ.length) return null;
    return { start: occ[0].start, float: Math.min(...occ.map((o) => o.float)), crit: occ.some((o) => o.critical), count: occ.length };
  };

  const all = project.nodes.filter((n) => TIMED_KINDS.includes(n.kind));
  const ql = q.trim().toLowerCase();
  const unitIdx = (n: FlowNode) => {
    const i = project.units.findIndex((u) => u.id === nodeUnitId(n, project));
    return i < 0 ? project.units.length : i;
  };
  const keyed = all
    .filter((n) => unitF === '*' || (nodeUnitId(n, project) ?? '') === unitF)
    .filter((n) => kindF === '*' || n.kind === kindF)
    .filter((n) => !ql || n.label.toLowerCase().includes(ql) || actName(n).toLowerCase().includes(ql))
    .map((n) => ({ n, s: stat(n), total: durationIn(n, project).total }))
    .filter((r) => !critOnly || r.s?.crit);
  const inf = (x?: number) => x ?? Infinity;
  const cmp: Record<SortKey, (a: (typeof keyed)[number], b: (typeof keyed)[number]) => number> = {
    name: (a, b) => a.n.label.localeCompare(b.n.label, 'ja'),
    kind: (a, b) => KIND_LABEL[a.n.kind].localeCompare(KIND_LABEL[b.n.kind], 'ja'),
    unit: (a, b) => unitIdx(a.n) - unitIdx(b.n) || inf(a.s?.start) - inf(b.s?.start),
    actuator: (a, b) => actName(a.n).localeCompare(actName(b.n), 'ja'),
    total: (a, b) => a.total - b.total,
    start: (a, b) => inf(a.s?.start) - inf(b.s?.start),
    float: (a, b) => inf(a.s?.float) - inf(b.s?.float),
  };
  const rows = keyed.sort((a, b) => cmp[sort.key](a, b) * (sort.asc ? 1 : -1)).map((r) => r.n);
  const kindsPresent = [...new Set(all.map((n) => n.kind))];
  const Th = ({ k, children }: { k: SortKey; children: React.ReactNode }) => (
    <th className="sortable" onClick={() => setSort((s) => ({ key: k, asc: s.key === k ? !s.asc : true }))}>
      {children}
      {sort.key === k ? (sort.asc ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <div className="table-view">
    <div className="chart-tools">
      <input type="search" placeholder="名前・アクチュエーターで絞り込み" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
      <select value={unitF} onChange={(e) => setUnitF(e.target.value)}>
        <option value="*">すべてのユニット</option>
        {project.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        <option value="">ユニット未設定</option>
      </select>
      <select value={kindF} onChange={(e) => setKindF(e.target.value as '*' | NodeKind)}>
        <option value="*">すべての種類</option>
        {kindsPresent.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
      </select>
      <label className="muted small"><input type="checkbox" checked={critOnly} onChange={(e) => setCritOnly(e.target.checked)} /> クリティカルパスだけ</label>
      <span className="muted small">{rows.length} / {all.length} 行</span>
      <button className="mini" disabled={!rows.length} title="表示中の行をすべて選ぶ（右パネルでまとめて編集できる）" onClick={() => setSelection(rows.map((n) => n.id))}>表示中を全部選択</button>
      <span className="hint">見出しクリックで並べ替え。Ctrl+クリックで行を追加選択</span>
    </div>
    <div className="table-wrap">
      <table className="node-table">
        <thead>
          <tr>
            <Th k="name">名前</Th>
            <Th k="kind">種類</Th>
            <Th k="unit">ユニット</Th>
            <Th k="actuator">アクチュエーター</Th>
            <th>入れ方</th>
            <th>時間 / ストローク・速度・加減速度</th>
            <th>エレキ</th>
            <th>動作後の待ち</th>
            <Th k="total">合計</Th>
            <th>回数</th>
            <Th k="start">開始</Th>
            <Th k="float">余裕</Th>
            <th>CP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const d = durationIn(n, project);
            const s = stat(n);
            const act = n.actuatorId ? project.actuators.find((a) => a.id === n.actuatorId) : undefined;
            const et = effectiveTiming(n, act);
            const axis = et !== n.timing;
            const calcMode = n.kind === 'action' && et.mode === 'calc';
            const c = et.calc;
            const setMode = (m: string) => {
              if (m === 'axis') return updateNode(n.id, { useAxis: true });
              const mode = m as 'fixed' | 'calc';
              if (axis) updateNode(n.id, { useAxis: false, timing: { ...et, mode } });
              else if (n.useAxis) updateNode(n.id, { useAxis: false, timing: { ...n.timing, mode } });
              else updateTiming(n.id, { mode });
            };
            return (
              <tr key={n.id} className={`${selectedIds.includes(n.id) ? 'sel' : ''} ${s ? '' : 'off'}`} onClick={(e) => (e.ctrlKey || e.metaKey ? toggleSelect(n.id) : (e.target as HTMLElement).closest('input,select') ? selectedIds.includes(n.id) || select(n.id) : select(n.id))}>
                <td><TextField value={n.label} onChange={(v) => updateNode(n.id, { label: v })} /></td>
                <td className="muted">{KIND_LABEL[n.kind]}</td>
                <td>
                  {n.kind === 'action' ? (
                    <span className="muted" title="アクチュエーターのユニット">{unitName(nodeUnitId(n, project)) ?? '—'}</span>
                  ) : n.kind === 'manual' ? (
                    <span className="muted" title="手作業はユニットに属さない">—</span>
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
                      <ActuatorOptions project={project} />
                    </select>
                  )}
                </td>
                <td>
                  {n.kind === 'action' ? (
                    <select value={axis ? 'axis' : n.timing.mode} onChange={(e) => setMode(e.target.value)}>
                      <option value="axis" disabled={!act?.timing}>軸の標準</option>
                      <option value="fixed">固定値</option>
                      <option value="calc">計算</option>
                    </select>
                  ) : <span className="muted">固定値</span>}
                </td>
                <td className="nowrap">
                  {axis ? (
                    <span className="muted small" title="ユニット構成の「表」で変えられます">軸：{timingSummary(et, unit)}</span>
                  ) : calcMode ? (
                    <>
                      <NumField width={56} value={c.stroke} unit="mm" onChange={(v) => updateTiming(n.id, { calc: { ...c, stroke: v } })} />
                      <NumField width={56} value={c.vmax} unit="mm/s" onChange={(v) => updateTiming(n.id, { calc: { ...c, vmax: v } })} />
                      <NumField width={56} value={c.accel} unit="G" step={0.1} onChange={(v) => updateTiming(n.id, { calc: { ...c, accel: v } })} />
                    </>
                  ) : (
                    <TimeField width={70} value={n.timing.fixed} onChange={(v) => updateTiming(n.id, { fixed: v })} />
                  )}
                </td>
                <td>
                  {n.kind === 'timer' || n.kind === 'manual' ? <span className="muted">—</span> : axis ? <span className="muted small">軸 {fmtTime(d.pre + d.post, unit)}</span> : <>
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
      {rows.length === 0 && <div className="empty">{all.length ? '条件に合う行がありません。' : '動作ノードを追加すると一覧が表示されます。'}</div>}
    </div>
    </div>
  );
}
