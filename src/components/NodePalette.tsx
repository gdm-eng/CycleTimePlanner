import { useReactFlow } from '@xyflow/react';
import type { ActuatorKind, NodeKind } from '../model/types';
import { ACTUATOR_KIND_LABEL } from '../model/types';
import { useStore } from '../store/projectStore';
import { DND_TYPE } from './FlowCanvas';
import { TextField } from './fields';

const ITEMS: { kind: NodeKind; label: string; hint: string }[] = [
  { kind: 'action', label: '▭ 動作', hint: 'アクチュエータの1動作（シリンダ前進、サーボ移動など）' },
  { kind: 'process', label: '▭ 工程', hint: '工程をまとめて時間だけ入れる' },
  { kind: 'decision', label: '◇ 条件分岐', hint: 'OK/NG などで経路が分かれる。計算に使う出口を選ぶ' },
  { kind: 'wait', label: '⏸ インターロック待ち', hint: '他の動作の完了を待つ。横の口に信号線をつなぐ' },
  { kind: 'loopStart', label: '↻ ループ開始', hint: 'ここからループ終了までを n 回繰り返す' },
  { kind: 'loopEnd', label: '↺ ループ終了', hint: 'ループ開始と組にする' },
  { kind: 'marker', label: '⬆ 投入 / ⬇ 排出', hint: 'リードタイムの起点と終点' },
  { kind: 'start', label: '● START', hint: 'サイクルの開始' },
  { kind: 'end', label: '◉ END', hint: 'サイクルの終了（ここまでがCT）' },
];

export function NodePalette() {
  const rf = useReactFlow();
  const addNode = useStore((s) => s.addNode);

  const addAtCenter = (kind: NodeKind) => {
    const el = document.querySelector('.flow-wrap')?.getBoundingClientRect();
    const p = el ? rf.screenToFlowPosition({ x: el.left + el.width / 2, y: el.top + el.height / 2 }) : { x: 0, y: 0 };
    addNode(kind, { x: p.x - 80, y: p.y - 25 });
  };

  return (
    <div className="palette">
      <h3>ノード</h3>
      <p className="hint">ドラッグしてキャンバスに置く（クリックで中央に追加）</p>
      {ITEMS.map((it) => (
        <div
          key={it.kind}
          className={`palette-item pi-${it.kind}`}
          draggable
          title={it.hint}
          onDragStart={(e) => {
            e.dataTransfer.setData(DND_TYPE, it.kind);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onClick={() => addAtCenter(it.kind)}
        >
          {it.label}
        </div>
      ))}
      <ActuatorList />
      <div className="legend">
        <h3>凡例</h3>
        <div><span className="lg lg-crit" /> クリティカルパス（CTを決めている経路）</div>
        <div><span className="lg lg-sig" /> インターロック信号</div>
        <div><span className="lg lg-off" /> 計算に使わない分岐</div>
      </div>
    </div>
  );
}

function ActuatorList() {
  const actuators = useStore((s) => s.project.actuators);
  const { addActuator, updateActuator, removeActuator } = useStore.getState();
  return (
    <div className="actuators">
      <h3>
        アクチュエータ <button className="mini" onClick={() => addActuator()}>＋追加</button>
      </h3>
      {actuators.length === 0 && <p className="hint">タイムチャートの行になります。まず追加してください。</p>}
      {actuators.map((a) => (
        <div key={a.id} className="act-row">
          <input type="color" value={a.color ?? '#2563eb'} onChange={(e) => updateActuator(a.id, { color: e.target.value })} />
          <TextField value={a.name} onChange={(v) => updateActuator(a.id, { name: v })} />
          <select value={a.kind} onChange={(e) => updateActuator(a.id, { kind: e.target.value as ActuatorKind })}>
            {Object.entries(ACTUATOR_KIND_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
          <button
            className="mini danger"
            title="削除"
            onClick={() => confirm(`「${a.name}」を削除しますか？`) && removeActuator(a.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
