import { useReactFlow } from '@xyflow/react';
import type { ReactNode } from 'react';
import type { NodeKind } from '../model/types';
import { HandIcon } from './HandIcon';
import { useStore } from '../store/projectStore';
import { DND_TYPE, placeAtCenter } from './FlowCanvas';

const ITEMS: { kind: NodeKind; variant?: string; label: ReactNode; hint: string }[] = [
  { kind: 'action', label: '▭ 動作', hint: 'アクチュエーターの1動作（シリンダー前進、サーボ移動など）' },
  { kind: 'process', label: '▭ 工程', hint: '工程をまとめて時間だけ入れる' },
  { kind: 'manual', label: <><HandIcon size={14} /> 手作業</>, hint: '作業者の手作業（ワークのセット・取り出しなど）。ユニットには属さないが、CT・LTには含める' },
  { kind: 'decision', label: '◇ 条件分岐', hint: 'OK/NG などで経路が分かれる。計算に使う出口を選ぶ' },
  { kind: 'wait', label: '⏸ インターロック待ち', hint: '他の動作の完了を待つ。横の口に信号線をつなぐ' },
  { kind: 'timer', label: '⏱ タイマー待ち', hint: '決まった時間だけ待つ（硬化待ち・温度安定など）。動作の直後の安定待ちは、動作ノードの「動作後の待ち」でも入れられる' },
  { kind: 'loopStart', label: '↻ ループ開始', hint: 'ここからループ終了までを n 回繰り返す' },
  { kind: 'loopEnd', label: '↺ ループ終了', hint: 'ループ開始と組にする' },
  { kind: 'marker', label: '⬆ 投入 / ⬇ 排出', hint: 'リードタイムの起点と終点' },
  { kind: 'marker', variant: 'ct', label: '▶ CT開始 / ■ CT終了', hint: 'サイクルタイムを測る起点と終点。置かなければ START〜END がCT' },
  { kind: 'start', label: '● START', hint: 'サイクルの開始' },
  { kind: 'end', label: '◉ END', hint: 'サイクルの終了（ここまでがCT）' },
];

export function NodePalette() {
  const rf = useReactFlow();
  const addNode = useStore((s) => s.addNode);

  const addAtCenter = (kind: NodeKind, variant?: string) => {
    const el = document.querySelector('.flow-wrap')?.getBoundingClientRect();
    const p = el ? rf.screenToFlowPosition({ x: el.left + el.width / 2, y: el.top + el.height / 2 }) : { x: 0, y: 0 };
    addNode(kind, placeAtCenter(kind, p), variant);
  };

  return (
    <div className="palette">
      <h3>ノード</h3>
      <p className="hint">ドラッグしてキャンバスに置く（クリックで中央に追加）</p>
      {ITEMS.map((it) => (
        <div
          key={it.kind + (it.variant ?? '')}
          className={`palette-item pi-${it.kind}${it.variant ? `-${it.variant}` : ''}`}
          draggable
          title={it.hint}
          onDragStart={(e) => {
            e.dataTransfer.setData(DND_TYPE, it.variant ? `${it.kind}:${it.variant}` : it.kind);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onClick={() => addAtCenter(it.kind, it.variant)}
        >
          {it.label}
        </div>
      ))}
      <div className="legend">
        <h3>凡例</h3>
        <div><span className="lg lg-crit" /> クリティカルパス（CTを決めている経路）</div>
        <div><span className="lg lg-sig" /> インターロック信号</div>
        <div><span className="lg lg-off" /> 計算に使わない分岐</div>
      </div>
    </div>
  );
}
