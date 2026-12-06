import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FlowNode, MarkerType } from '../../model/types';
import { HandIcon } from '../HandIcon';

const MARKER_ICON: Record<MarkerType, string> = { in: '⬆', out: '⬇', ctStart: '▶', ctEnd: '■' };

export interface NodeViewData extends Record<string, unknown> {
  node: FlowNode;
  timeText: string;
  critical: boolean;
  actuatorName?: string;
  actuatorColor?: string;
  hasError: boolean;
  /** 動作後待ちの時間（表示用） */
  dwellText?: string;
  axisMode?: boolean;
  /** ユニットの強調で、対象外として薄く表示 */
  dim?: boolean;
  /** 検索に当たった */
  hit?: boolean;
  calcMode?: boolean;
  pairLabel?: string;
}

export type RFNode = Node<NodeViewData>;

const cls = (d: NodeViewData, selected: boolean | undefined, base: string) =>
  [base, d.critical ? 'is-critical' : '', selected ? 'is-selected' : '', d.hasError ? 'has-error' : '', d.dim ? 'is-dim' : '', d.hit ? 'is-hit' : ''].join(' ');

const In = () => <Handle type="target" position={Position.Top} />;
const Out = () => <Handle type="source" position={Position.Bottom} />;

export const TerminalNode = memo(({ data, selected }: NodeProps<RFNode>) => (
  <div className={cls(data, selected, 'fn fn-terminal')}>
    {data.node.kind === 'end' && <In />}
    <span>{data.node.label}</span>
    {data.node.kind === 'start' && <Out />}
  </div>
));

export const ActionNode = memo(({ data, selected }: NodeProps<RFNode>) => {
  const n = data.node;
  return (
    <div className={cls(data, selected, `fn fn-${n.kind}`)} style={{ borderLeftColor: n.kind === 'action' ? data.actuatorColor ?? '#94a3b8' : undefined }}>
      <In />
      {n.kind === 'action' && <div className="fn-sub">{data.actuatorName ?? '（アクチュエーター未設定）'}</div>}
      {n.kind === 'process' && <div className="fn-sub">工程</div>}
      <div className="fn-label">{n.label}</div>
      <div className="fn-time">
        {data.calcMode ? '⚙ ' : ''}
        {data.timeText}
      </div>
      {n.kind === 'action' && (n.dwell ?? 0) > 0 && (
        <div className="fn-dwell" title={n.dwellReason || '動作後の待ち'}>⏱ {n.dwellReason || '動作後待ち'} {data.dwellText}</div>
      )}
      <Out />
    </div>
  );
});

export const TimerNode = memo(({ data, selected }: NodeProps<RFNode>) => (
  <div className={cls(data, selected, 'fn fn-timer')}>
    <In />
    <div className="fn-sub">⏱ タイマー待ち</div>
    <div className="fn-label">{data.node.label}</div>
    <div className="fn-time">{data.timeText}</div>
    <Out />
  </div>
));

export const ManualNode = memo(({ data, selected }: NodeProps<RFNode>) => (
  <div className={cls(data, selected, 'fn fn-manual')}>
    <In />
    <div className="fn-sub fn-manual-sub"><HandIcon /> 手作業</div>
    <div className="fn-label">{data.node.label}</div>
    <div className="fn-time">{data.timeText}</div>
    <Out />
  </div>
));

export const DecisionNode = memo(({ data, selected }: NodeProps<RFNode>) => {
  const n = data.node;
  const branches = n.branches?.length ? n.branches : ['OK', 'NG'];
  const sel = n.selectedBranch ?? branches[0];
  return (
    <div className={cls(data, selected, 'fn fn-decision')}>
      <In />
      <div className="fn-sub">◇ 条件分岐</div>
      <div className="fn-label">{n.label}</div>
      <div className="fn-time">{data.timeText}</div>
      <div className="fn-branches">
        {branches.map((b, i) => (
          <span key={b} className={b === sel ? 'branch is-sel' : 'branch'} style={{ left: `${((i + 1) / (branches.length + 1)) * 100}%` }}>
            {b}
          </span>
        ))}
      </div>
      {branches.map((b, i) => (
        <Handle
          key={b}
          id={b}
          type="source"
          position={Position.Bottom}
          style={{ left: `${((i + 1) / (branches.length + 1)) * 100}%`, background: b === sel ? '#0f172a' : '#cbd5e1' }}
        />
      ))}
    </div>
  );
});

export const WaitNode = memo(({ data, selected }: NodeProps<RFNode>) => (
  <div className={cls(data, selected, 'fn fn-wait')}>
    <In />
    <Handle id="sig" type="target" position={Position.Left} className="sig-handle" title="インターロック信号をここにつなぐ" />
    <Handle id="sig-r" type="target" position={Position.Right} className="sig-handle" title="インターロック信号をここにつなぐ" />
    <div className="fn-sub">⏸ インターロック待ち</div>
    <div className="fn-label">{data.node.label}</div>
    <div className="fn-time">{data.timeText}</div>
    <Out />
  </div>
));

export const LoopNode = memo(({ data, selected }: NodeProps<RFNode>) => {
  const n = data.node;
  return (
    <div className={cls(data, selected, `fn fn-loop ${n.kind === 'loopStart' ? 'fn-loop-start' : 'fn-loop-end'}`)}>
      <In />
      <div className="fn-label">
        {n.kind === 'loopStart' ? `↻ ${n.label}  ×${n.loopCount ?? 1}` : `↺ ${n.label}`}
      </div>
      {n.kind === 'loopEnd' && <div className="fn-sub">{data.pairLabel ? `← ${data.pairLabel}` : '対応するループ開始が未設定'}</div>}
      <Out />
    </div>
  );
});

export const MarkerNode = memo(({ data, selected }: NodeProps<RFNode>) => (
  <div className={cls(data, selected, `fn fn-marker is-${data.node.marker ?? 'in'}`)}>
    <In />
    <span>{MARKER_ICON[data.node.marker ?? 'in']} {data.node.label}</span>
    <Out />
  </div>
));

export const nodeTypes = {
  start: TerminalNode,
  end: TerminalNode,
  action: ActionNode,
  process: ActionNode,
  decision: DecisionNode,
  wait: WaitNode,
  timer: TimerNode,
  manual: ManualNode,
  loopStart: LoopNode,
  loopEnd: LoopNode,
  marker: MarkerNode,
};
