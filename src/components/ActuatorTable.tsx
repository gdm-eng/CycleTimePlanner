import { useState } from 'react';
import { nodeDuration } from '../engine/duration';
import type { Actuator, ActuatorKind, ElecMode, FlowNode, Timing } from '../model/types';
import { ACTUATOR_KIND_LABEL, DEFAULT_ACTUATOR_COLOR, defaultTiming } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime } from '../store/useCalc';
import { ColorPicker } from './ColorPicker';
import { ELEC_STEP_S, NumField, TextField, TimeField } from './fields';

type SortKey = 'unit' | 'name' | 'kind' | 'total' | 'uses';

/** ユニット構成の「表」表示：軸（アクチュエーター）を1行ずつ並べ、標準値をまとめて編集する */
export function ActuatorTable() {
  const project = useStore((s) => s.project);
  const { updateActuator, removeActuator, addActuator } = useStore.getState();
  const unit = project.settings.displayUnit;
  const [q, setQ] = useState('');
  const [unitFilter, setUnitFilter] = useState<string>('*');
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'unit', asc: true });

  const units = project.units;
  const unitIdx = (a: Actuator) => {
    const i = units.findIndex((u) => u.id === a.unitId);
    return i < 0 ? units.length : i;
  };
  const unitName = (a: Actuator) => units.find((u) => u.id === a.unitId)?.name ?? '未設定';
  const timingOf = (a: Actuator): Timing => a.timing ?? defaultTiming('action');
  const totalOf = (a: Actuator) =>
    nodeDuration({ id: '', kind: 'action', label: '', position: { x: 0, y: 0 }, timing: timingOf(a), useAxis: true } as FlowNode, project.settings, {
      ...a,
      timing: timingOf(a),
    });
  const usesOf = (a: Actuator) => {
    const all = project.nodes.filter((n) => n.kind === 'action' && n.actuatorId === a.id);
    return { all: all.length, axis: all.filter((n) => n.useAxis).length };
  };

  const ql = q.trim().toLowerCase();
  const rows = project.actuators
    .filter((a) => unitFilter === '*' || (a.unitId && units.some((u) => u.id === a.unitId) ? a.unitId : '') === unitFilter)
    .filter((a) => !ql || a.name.toLowerCase().includes(ql) || unitName(a).toLowerCase().includes(ql))
    .map((a, i) => ({ a, i, total: totalOf(a).total, uses: usesOf(a) }))
    .sort((x, y) => {
      const s = sort.asc ? 1 : -1;
      const by = (() => {
        switch (sort.key) {
          case 'unit':
            return unitIdx(x.a) - unitIdx(y.a) || x.i - y.i;
          case 'name':
            return x.a.name.localeCompare(y.a.name, 'ja');
          case 'kind':
            return ACTUATOR_KIND_LABEL[x.a.kind].localeCompare(ACTUATOR_KIND_LABEL[y.a.kind], 'ja');
          case 'total':
            return x.total - y.total;
          case 'uses':
            return x.uses.all - y.uses.all;
        }
      })();
      return by * s;
    });

  const Th = ({ k, children }: { k?: SortKey; children: React.ReactNode }) =>
    k ? (
      <th className="sortable" onClick={() => setSort((s) => ({ key: k, asc: s.key === k ? !s.asc : true }))}>
        {children}
        {sort.key === k ? (sort.asc ? ' ▲' : ' ▼') : ''}
      </th>
    ) : (
      <th>{children}</th>
    );

  const setT = (a: Actuator, patch: Partial<Timing>) => updateActuator(a.id, { timing: { ...timingOf(a), ...patch } });

  return (
    <div className="actuator-table">
      <div className="chart-tools">
        <input type="search" placeholder="名前・ユニットで絞り込み" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 180 }} />
        <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
          <option value="*">すべてのユニット</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
          <option value="">未設定</option>
        </select>
        <span className="muted small">{rows.length} / {project.actuators.length} 軸</span>
        <button className="mini" onClick={() => addActuator({ unitId: unitFilter !== '*' && unitFilter ? unitFilter : undefined })}>＋ アクチュエーター</button>
        <span className="hint">ここの値が「軸の標準値」です。動作ノードで「軸の標準値」を選ぶと、この値で計算します。</span>
      </div>
      <div className="table-wrap">
        <table className="node-table">
          <thead>
            <tr>
              <th>色</th>
              <Th k="name">名前</Th>
              <Th k="kind">種類</Th>
              <Th k="unit">ユニット</Th>
              <th>入れ方</th>
              <th>時間 / ストローク・速度・加減速度・整定</th>
              <th>エレキ</th>
              <Th k="total">合計</Th>
              <Th k="uses">使っている動作</Th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ a, total, uses }) => {
              const t = timingOf(a);
              const c = t.calc;
              return (
                <tr key={a.id}>
                  <td><ColorPicker value={a.color ?? DEFAULT_ACTUATOR_COLOR} onChange={(c) => updateActuator(a.id, { color: c })} /></td>
                  <td><TextField value={a.name} onChange={(v) => updateActuator(a.id, { name: v })} /></td>
                  <td>
                    <select value={a.kind} onChange={(e) => updateActuator(a.id, { kind: e.target.value as ActuatorKind })}>
                      {Object.entries(ACTUATOR_KIND_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={a.unitId && units.some((u) => u.id === a.unitId) ? a.unitId : ''} onChange={(e) => updateActuator(a.id, { unitId: e.target.value || undefined })}>
                      <option value="">未設定</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={t.mode} onChange={(e) => setT(a, { mode: e.target.value as 'fixed' | 'calc' })}>
                      <option value="fixed">固定値</option>
                      <option value="calc">計算</option>
                    </select>
                  </td>
                  <td className="nowrap">
                    {t.mode === 'calc' ? (
                      <>
                        <NumField width={56} value={c.stroke} unit="mm" onChange={(v) => setT(a, { calc: { ...c, stroke: v } })} />
                        <NumField width={56} value={c.vmax} unit="mm/s" onChange={(v) => setT(a, { calc: { ...c, vmax: v } })} />
                        <NumField width={50} value={c.accel} unit="G" step={0.1} onChange={(v) => setT(a, { calc: { ...c, accel: v } })} />
                        <TimeField width={50} value={c.settle} title="整定時間" onChange={(v) => setT(a, { calc: { ...c, settle: v } })} />
                      </>
                    ) : (
                      <TimeField width={70} value={t.fixed} onChange={(v) => setT(a, { fixed: v })} />
                    )}
                  </td>
                  <td className="nowrap">
                    <select
                      value={t.elecMode}
                      onChange={(e) => {
                        const m = e.target.value as ElecMode;
                        setT(a, { elecMode: m, ...(m === 'custom' && t.elecMode === 'default' ? { elec: { ...project.settings.elecDefaults } } : {}) });
                      }}
                    >
                      <option value="default">共通</option>
                      <option value="custom">個別</option>
                      <option value="none">なし</option>
                    </select>
                    {t.elecMode === 'custom' && (
                      <>
                        <TimeField width={50} stepS={ELEC_STEP_S} value={t.elec.pre} title="動作前" onChange={(v) => setT(a, { elec: { ...t.elec, pre: v } })} />
                        <TimeField width={50} stepS={ELEC_STEP_S} value={t.elec.post} title="動作後" onChange={(v) => setT(a, { elec: { ...t.elec, post: v } })} />
                      </>
                    )}
                  </td>
                  <td className="num"><b>{fmtTime(total, unit)}</b></td>
                  <td className="num" title="軸の標準値を使っている動作 / この軸の動作すべて">
                    {uses.axis} / {uses.all}
                  </td>
                  <td>
                    <button
                      className="mini danger"
                      title="削除"
                      onClick={() => confirm(`「${a.name}」を削除しますか？（このアクチュエーターの動作ノードは未割当になります）`) && removeActuator(a.id)}
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <div className="empty">該当するアクチュエーターがありません。</div>}
      </div>
    </div>
  );
}
