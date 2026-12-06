import type { Actuator, ElecTimes, FlowNode, Project, ProjectSettings, Timing } from '../model/types';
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

/** 動作ノードが実際に使う時間の設定（「軸の標準値」なら軸の設定） */
export function effectiveTiming(node: FlowNode, actuator?: Actuator): Timing {
  return node.kind === 'action' && node.useAxis && actuator?.timing ? actuator.timing : node.timing;
}

export function effectiveElec(node: FlowNode, settings: ProjectSettings, actuator?: Actuator): ElecTimes {
  const t = effectiveTiming(node, actuator);
  switch (t.elecMode) {
    case 'default':
      return settings.elecDefaults;
    case 'custom':
      return t.elec;
    default:
      return zeroElec();
  }
}

/** プロジェクトの中のノードの時間（軸の標準値も考える） */
export function durationIn(node: FlowNode, project: Project): NodeDuration {
  const a = node.actuatorId ? project.actuators.find((x) => x.id === node.actuatorId) : undefined;
  return nodeDuration(node, project.settings, a);
}

export function nodeDuration(node: FlowNode, settings: ProjectSettings, actuator?: Actuator): NodeDuration {
  if (!TIMED_KINDS.includes(node.kind)) return { pre: 0, body: 0, post: 0, dwell: 0, total: 0 };
  // タイマー待ち：決まった時間だけ待つ。全部が意図的な待ち
  if (node.kind === 'timer') {
    const dwell = nz(node.timing.fixed);
    return { pre: 0, body: 0, post: 0, dwell, total: dwell };
  }
  // 手作業：人の作業時間だけ。エレキ時間はない
  if (node.kind === 'manual') {
    const body = nz(node.timing.fixed);
    return { pre: 0, body, post: 0, dwell: 0, total: body };
  }

  const t = effectiveTiming(node, actuator);
  let body = 0;
  let error: string | undefined;
  if (t.mode === 'calc' && node.kind === 'action') {
    const r = motionTime(t.calc);
    if (r.profile === 'invalid') {
      error = '速度が0以下のため移動時間を計算できません';
      body = 0;
    } else body = r.time;
  } else {
    body = Math.max(0, t.fixed || 0);
  }

  const e = effectiveElec(node, settings, actuator);
  const pre = nz(e.pre);
  const post = nz(e.post);
  // 動作後待ちは、センサー応答のあとに入れる
  const dwell = node.kind === 'action' ? nz(node.dwell ?? 0) : 0;
  return { pre, body, post, dwell, total: pre + body + post + dwell, error };
}

const nz = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);
