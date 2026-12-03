import type { ElecTimes, FlowNode, ProjectSettings } from '../model/types';
import { TIMED_KINDS, zeroElec } from '../model/types';
import { motionTime } from './motion';

export interface NodeDuration {
  /** 動作前のエレキ時間（通信・スキャン・バルブ応答・その他） */
  pre: number;
  /** 本体の時間（機械が動いている時間） */
  body: number;
  /** 動作後のエレキ時間（センサー応答） */
  post: number;
  /** 意図的な待ち時間（動作後待ち、またはタイマー待ちノードの時間） */
  dwell: number;
  total: number;
  /** 計算できなかった理由 */
  error?: string;
}

export function effectiveElec(node: FlowNode, settings: ProjectSettings): ElecTimes {
  switch (node.timing.elecMode) {
    case 'default':
      return settings.elecDefaults;
    case 'custom':
      return node.timing.elec;
    default:
      return zeroElec();
  }
}

export function nodeDuration(node: FlowNode, settings: ProjectSettings): NodeDuration {
  if (!TIMED_KINDS.includes(node.kind)) return { pre: 0, body: 0, post: 0, dwell: 0, total: 0 };
  // タイマー待ち：決まった時間だけ待つ。全部が意図的な待ち
  if (node.kind === 'timer') {
    const dwell = nz(node.timing.fixed);
    return { pre: 0, body: 0, post: 0, dwell, total: dwell };
  }

  let body = 0;
  let error: string | undefined;
  if (node.timing.mode === 'calc' && node.kind === 'action') {
    const r = motionTime(node.timing.calc);
    if (r.profile === 'invalid') {
      error = '速度が0以下のため移動時間を計算できません';
      body = 0;
    } else body = r.time;
  } else {
    body = Math.max(0, node.timing.fixed || 0);
  }

  const e = effectiveElec(node, settings);
  const pre = nz(e.comm) + nz(e.scan) + nz(e.valve) + nz(e.other);
  const post = nz(e.sensor);
  // 動作後待ちは、センサー応答のあとに入れる
  const dwell = node.kind === 'action' ? nz(node.dwell ?? 0) : 0;
  return { pre, body, post, dwell, total: pre + body + post + dwell, error };
}

const nz = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);
