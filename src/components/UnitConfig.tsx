import { unitStats } from '../engine/units';
import type { ActuatorKind } from '../model/types';
import { ACTUATOR_KIND_LABEL, DEFAULT_ACTUATOR_COLOR, KIND_LABEL, UNIT_KINDS } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { usePrefs } from '../store/uiPrefs';
import { ActuatorTable } from './ActuatorTable';
import { ColorPicker } from './ColorPicker';
import { TextField } from './fields';

/** 下パネル「ユニット構成」：ユニットごとのカードに、所属するアクチュエーターと工程・待ち・分岐ノードを並べる */
export function UnitConfig() {
  const view = usePrefs((s) => s.unitView);
  const setPref = usePrefs((s) => s.setPref);
  const switcher = (
    <span className="seg">
      <button className={view === 'cards' ? 'on' : ''} onClick={() => setPref({ unitView: 'cards' })}>カード</button>
      <button className={view === 'table' ? 'on' : ''} onClick={() => setPref({ unitView: 'table' })}>表（軸の標準値）</button>
    </span>
  );
  if (view === 'table')
    return (
      <div className="unit-config">
        <div className="chart-tools">{switcher}</div>
        <ActuatorTable />
      </div>
    );
  return <UnitCards switcher={switcher} />;
}

function UnitCards({ switcher }: { switcher: React.ReactNode }) {
  const project = useStore((s) => s.project);
  const { addUnit, renameUnit, moveUnit, removeUnit, addActuator, updateActuator, removeActuator, updateNode, select } = useStore.getState();
  const calc = useCalc();
  const unit = project.settings.displayUnit;
  const stats = unitStats(project, calc);
  const units = project.units;
  const validId = (id?: string) => (id && units.some((u) => u.id === id) ? id : '');

  // アクチュエーターを持たない、ユニットを個別に選ぶノード
  const loose = project.nodes.filter((n) => UNIT_KINDS.includes(n.kind));

  const UnitSelect = ({ value, onChange }: { value: string; onChange: (id: string | undefined) => void }) => (
    <select className={value ? '' : 'unset'} value={value} onChange={(e) => onChange(e.target.value || undefined)} title="所属ユニットを変更">
      <option value="">未設定</option>
      {units.map((u) => (
        <option key={u.id} value={u.id}>{u.name}</option>
      ))}
    </select>
  );

  const columns: { id: string; name: string; isUnset?: boolean }[] = [
    ...units.map((u) => ({ id: u.id, name: u.name })),
    { id: '', name: 'ユニット未設定', isUnset: true },
  ];

  return (
    <div className="unit-config">
      <div className="chart-tools">
        {switcher}
        <button className="mini" onClick={() => addUnit()}>＋ ユニットを追加</button>
        <span className="hint">アクチュエーターはタイムチャートの行になります。所属を選ぶと、その動作ノードもそのユニットに入ります。工程・待ち・分岐・タイマー待ちノードは個別に選びます。</span>
      </div>
      <div className="unit-cards">
        {columns.map((col, i) => {
          const acts = project.actuators.filter((a) => validId(a.unitId) === col.id);
          const nodes = loose.filter((n) => validId(n.unitId) === col.id);
          const st = stats.find((s) => (s.unitId ?? '') === col.id);
          return (
            <div key={col.id || '__unset'} className={`unit-card ${col.isUnset ? 'is-unset' : ''}`}>
              <div className="unit-card-head">
                {col.isUnset ? (
                  <b>{col.name}</b>
                ) : (
                  <>
                    <TextField value={col.name} onChange={(v) => renameUnit(col.id, v)} />
                    <button className="mini" disabled={i === 0} title="左へ（タイムチャートでは上）" onClick={() => moveUnit(col.id, -1)}>←</button>
                    <button className="mini" disabled={i === units.length - 1} title="右へ（タイムチャートでは下）" onClick={() => moveUnit(col.id, 1)}>→</button>
                    <button
                      className="mini danger"
                      title="削除"
                      onClick={() => confirm(`ユニット「${col.name}」を削除しますか？（所属していたものは未設定になります）`) && removeUnit(col.id)}
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
              {st && st.count > 0 && (
                <div className="unit-card-stats">
                  <span className="rate-bar"><i style={{ width: `${Math.min(100, st.rate * 100)}%` }} /></span>
                  稼働率 <b>{(st.rate * 100).toFixed(0)}%</b>
                  <div className="muted small">
                    稼働 {fmtTime(st.busy, unit)}
                    {st.dwell > 0 && <> ／ <span className="dwell-text">意図的な待ち {fmtTime(st.dwell, unit)}</span></>} ／ 待ち {fmtTime(st.idle, unit)}
                  </div>
                </div>
              )}

              <div className="unit-card-sec">アクチュエーター</div>
              {acts.length === 0 && <div className="muted small">（なし）</div>}
              {acts.map((a) => (
                <div key={a.id} className="act-member">
                  <ColorPicker value={a.color ?? DEFAULT_ACTUATOR_COLOR} onChange={(c) => updateActuator(a.id, { color: c })} />
                  <TextField value={a.name} onChange={(v) => updateActuator(a.id, { name: v })} />
                  <button
                    className="mini danger"
                    title="削除"
                    onClick={() => confirm(`「${a.name}」を削除しますか？（このアクチュエーターの動作ノードは未割当になります）`) && removeActuator(a.id)}
                  >
                    ×
                  </button>
                  <div className="act-member-sub">
                  <select value={a.kind} title="種類" onChange={(e) => updateActuator(a.id, { kind: e.target.value as ActuatorKind })}>
                    {Object.entries(ACTUATOR_KIND_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                  <UnitSelect value={validId(a.unitId)} onChange={(id) => updateActuator(a.id, { unitId: id })} />
                  </div>
                </div>
              ))}
              <button className="mini add-act" onClick={() => addActuator({ unitId: col.id || undefined })}>＋ アクチュエーター</button>

              <div className="unit-card-sec">工程・待ち・分岐</div>
              {nodes.length === 0 && <div className="muted small">（なし）</div>}
              {nodes.map((n) => (
                <div key={n.id} className="member">
                  <span className="member-name linkish" title={`${KIND_LABEL[n.kind]}（クリックでフローのノードを選択）`} onClick={() => select(n.id)}>
                    {n.label}<small className="muted"> {KIND_LABEL[n.kind]}</small>
                  </span>
                  <UnitSelect value={validId(n.unitId)} onChange={(id) => updateNode(n.id, { unitId: id })} />
                </div>
              ))}
            </div>
          );
        })}
        {units.length === 0 && (
          <div className="empty">
            「＋ ユニットを追加」で供給・移載などのユニットを作ると、ユニットごとにまとめられます。
          </div>
        )}
      </div>
    </div>
  );
}
