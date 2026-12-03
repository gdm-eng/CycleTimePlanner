import { useEffect, useState } from 'react';
import type { ElecMode, FlowNode, MotionParams } from '../model/types';
import { KIND_LABEL, TIMED_KINDS, UNIT_KINDS } from '../model/types';
import { copySelection, pasteClip } from '../store/clipboard';
import { useStore } from '../store/projectStore';
import { TIME_STEP_S } from './fields';

/** 複数のノードを選んだときの右パネル：共通の項目をまとめて変える */
export function BulkPanel({ ids }: { ids: string[] }) {
  const project = useStore((s) => s.project);
  const { editNodes, removeNodes, setSelection } = useStore.getState();
  const unit = project.settings.displayUnit;
  const want = new Set(ids);
  const nodes = project.nodes.filter((n) => want.has(n.id));
  const actOf = (n: FlowNode) => project.actuators.find((a) => a.id === n.actuatorId);
  const isAxis = (n: FlowNode) => n.kind === 'action' && !!n.useAxis && !!actOf(n)?.timing;

  const actions = nodes.filter((n) => n.kind === 'action');
  const own = nodes.filter((n) => TIMED_KINDS.includes(n.kind) && !isAxis(n));
  const ownFixed = own.filter((n) => n.kind !== 'action' || n.timing.mode === 'fixed');
  const ownCalc = own.filter((n) => n.kind === 'action' && n.timing.mode === 'calc');
  const ownElec = own.filter((n) => n.kind !== 'timer');
  const unitNodes = nodes.filter((n) => UNIT_KINDS.includes(n.kind));
  const idsOf = (ns: FlowNode[]) => ns.map((n) => n.id);

  const counts = new Map<string, number>();
  for (const n of nodes) counts.set(KIND_LABEL[n.kind], (counts.get(KIND_LABEL[n.kind]) ?? 0) + 1);

  // アクチュエーターごとにまとめて置き換える
  const byAct = new Map<string, FlowNode[]>();
  for (const n of actions) byAct.set(n.actuatorId ?? '', [...(byAct.get(n.actuatorId ?? '') ?? []), n]);

  const modeOf = (n: FlowNode) => (isAxis(n) ? 'axis' : n.timing.mode);
  const modes = new Set(actions.map(modeOf));
  const setMode = (m: 'axis' | 'fixed' | 'calc') =>
    editNodes(idsOf(actions), (n, p) => {
      const a = p.actuators.find((x) => x.id === n.actuatorId);
      if (m === 'axis') {
        if (a?.timing) n.useAxis = true;
        return;
      }
      if (n.useAxis && a?.timing) n.timing = structuredClone(a.timing);
      n.useAxis = false;
      n.timing.mode = m;
    });
  const setCalc = (k: keyof MotionParams, v: number) => editNodes(idsOf(ownCalc), (n) => void (n.timing.calc[k] = v));
  const elecModes = new Set(ownElec.map((n) => n.timing.elecMode));
  const timeScale = unit === 'ms' ? 1000 : 1;

  return (
    <div className="props">
      <h3>{nodes.length}個のノードを選択中</h3>
      <p className="muted small">{[...counts].map(([k, v]) => `${k} ${v}`).join('・')}</p>
      <div className="row-buttons">
        <button className="mini" onClick={() => copySelection()} title="Ctrl+C">コピー</button>
        <button className="mini" onClick={() => copySelection() && pasteClip()} title="Ctrl+D">複製</button>
        <button className="mini" onClick={() => setSelection([])}>選択を解除</button>
        <button className="mini danger" onClick={() => confirm(`${nodes.length}個のノードを削除しますか？`) && removeNodes(ids)}>削除</button>
      </div>
      <p className="hint">ここで変えると、選んだノードすべてに入ります。空欄（混在）はそのまま。Ctrl+クリックで追加、Shift+ドラッグで範囲選択、Ctrl+V で貼り付け。</p>

      {actions.length > 0 && (
        <fieldset>
          <legend>アクチュエーター（動作 {actions.length}個）</legend>
          {[...byAct].map(([aid, ns]) => (
            <label key={aid || '__none'} className="row">
              <span>
                {project.actuators.find((a) => a.id === aid)?.name ?? '未設定'} <small className="muted">×{ns.length}</small>
              </span>
              <select value={aid} onChange={(e) => editNodes(idsOf(ns), (n) => void (n.actuatorId = e.target.value || undefined))}>
                <option value="">未設定</option>
                {project.actuators.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
          ))}
          <p className="hint">左が今のアクチュエーター。右で選んだものに置き換えます（コピーしたフローを別の軸に付け替えるとき）。</p>
        </fieldset>
      )}

      {actions.length > 0 && (
        <fieldset>
          <legend>時間の入れ方（動作）</legend>
          <div className="seg">
            <button className={modes.size === 1 && modes.has('axis') ? 'on' : ''} onClick={() => setMode('axis')}>軸の標準値</button>
            <button className={modes.size === 1 && modes.has('fixed') ? 'on' : ''} onClick={() => setMode('fixed')}>固定値</button>
            <button className={modes.size === 1 && modes.has('calc') ? 'on' : ''} onClick={() => setMode('calc')}>ストロークから計算</button>
          </div>
          {modes.size > 1 && <p className="hint">いまは混在しています。</p>}
        </fieldset>
      )}

      {ownFixed.length > 0 && (
        <fieldset>
          <legend>時間（固定値のノード {ownFixed.length}個）</legend>
          <label className="row">
            <span>時間</span>
            <Mixed values={ownFixed.map((n) => n.timing.fixed)} unit={unit} scale={timeScale} step={TIME_STEP_S * timeScale} onSet={(v) => editNodes(idsOf(ownFixed), (n) => void (n.timing.fixed = v))} />
          </label>
        </fieldset>
      )}

      {ownCalc.length > 0 && (
        <fieldset>
          <legend>ストロークから計算（{ownCalc.length}個）</legend>
          <label className="row"><span>ストローク</span><Mixed values={ownCalc.map((n) => n.timing.calc.stroke)} unit="mm" onSet={(v) => setCalc('stroke', v)} /></label>
          <label className="row"><span>最高速度</span><Mixed values={ownCalc.map((n) => n.timing.calc.vmax)} unit="mm/s" onSet={(v) => setCalc('vmax', v)} /></label>
          <label className="row"><span>加減速度</span><Mixed values={ownCalc.map((n) => n.timing.calc.accel)} unit="G" step={0.1} onSet={(v) => setCalc('accel', v)} /></label>
          <label className="row"><span>整定時間</span><Mixed values={ownCalc.map((n) => n.timing.calc.settle)} unit={unit} scale={timeScale} step={TIME_STEP_S * timeScale} onSet={(v) => setCalc('settle', v)} /></label>
        </fieldset>
      )}

      {ownElec.length > 0 && (
        <fieldset>
          <legend>エレキ時間（{ownElec.length}個）</legend>
          <div className="seg">
            {(['default', 'custom', 'none'] as ElecMode[]).map((m) => (
              <button
                key={m}
                className={elecModes.size === 1 && elecModes.has(m) ? 'on' : ''}
                onClick={() =>
                  editNodes(idsOf(ownElec), (n) => {
                    if (m === 'custom' && n.timing.elecMode === 'default') n.timing.elec = { ...project.settings.elecDefaults };
                    n.timing.elecMode = m;
                  })
                }
              >
                {m === 'default' ? '共通設定' : m === 'custom' ? '個別' : 'なし'}
              </button>
            ))}
          </div>
          {actions.some(isAxis) && <p className="hint">軸の標準値を使う動作は、軸のエレキ設定に従います（ここでは変わりません）。</p>}
        </fieldset>
      )}

      {actions.length > 0 && (
        <fieldset>
          <legend>動作後の待ち（動作 {actions.length}個）</legend>
          <label className="row">
            <span>待ち時間</span>
            <Mixed values={actions.map((n) => n.dwell ?? 0)} unit={unit} scale={timeScale} step={TIME_STEP_S * timeScale} onSet={(v) => editNodes(idsOf(actions), (n) => void (n.dwell = v))} />
          </label>
          <label className="row">
            <span>理由</span>
            <MixedText values={actions.map((n) => n.dwellReason ?? '')} onSet={(v) => editNodes(idsOf(actions), (n) => void (n.dwellReason = v))} />
          </label>
        </fieldset>
      )}

      {unitNodes.length > 0 && (
        <fieldset>
          <legend>ユニット（工程・待ち・分岐・タイマー {unitNodes.length}個）</legend>
          <select
            value={new Set(unitNodes.map((n) => n.unitId ?? '')).size === 1 ? unitNodes[0].unitId ?? '' : '*'}
            onChange={(e) => e.target.value !== '*' && editNodes(idsOf(unitNodes), (n) => void (n.unitId = e.target.value || undefined))}
          >
            <option value="*" disabled>（混在）</option>
            <option value="">未設定</option>
            {project.units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
          <p className="hint">動作ノードのユニットはアクチュエーターの所属で決まります。</p>
        </fieldset>
      )}
    </div>
  );
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;

/** 値がそろっていれば表示し、混在なら空欄。確定した値を全部に入れる */
function Mixed({ values, unit, scale = 1, step, onSet }: { values: number[]; unit?: string; scale?: number; step?: number; onSet: (v: number) => void }) {
  const same = values.length > 0 && values.every((v) => Math.abs(v - values[0]) < 1e-12);
  const shown = same ? String(round(values[0] * scale)) : '';
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const v = parseFloat(text);
    if (text !== shown && Number.isFinite(v) && v >= 0) onSet(v / scale);
    else setText(shown);
  };
  return (
    <span className="numfield">
      <input
        type="number"
        step={step ?? 'any'}
        value={text}
        placeholder={same ? undefined : '混在'}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

function MixedText({ values, onSet }: { values: string[]; onSet: (v: string) => void }) {
  const same = values.every((v) => v === values[0]);
  const shown = same ? values[0] ?? '' : '';
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  return (
    <input
      type="text"
      value={text}
      placeholder={same ? 'ワーク安定、振動収まりなど' : '混在'}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== shown && onSet(text)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
