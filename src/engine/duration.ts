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
  if (!TIMED_KINDS.includes(node.kind)) return { pre: 0, body: 0, post: 0, total: 0 };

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
  return { pre, body, post, total: pre + body + post, error };
}

const nz = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);
