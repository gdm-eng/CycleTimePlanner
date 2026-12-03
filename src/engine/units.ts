import type { FlowNode, Project } from '../model/types';
import type { CalcResult } from './calculate';

/** ノードの所属ユニット。動作ノードはアクチュエーターのユニット、それ以外はノード自身の設定 */
export function nodeUnitId(node: FlowNode, project: Project): string | undefined {
  const id = node.kind === 'action' ? project.actuators.find((a) => a.id === node.actuatorId)?.unitId : node.unitId;
  return id && project.units.some((u) => u.id === id) ? id : undefined;
}

export interface UnitStats {
  /** 未設定のときは null */
  unitId: string | null;
  name: string;
  /** 動作・工程・判定のどれかが動いている時間（重なりは1回と数える） */
  busy: number;
  /** サイクルのうち何も動いていない時間（＝CT − 稼働） */
  idle: number;
  /** 稼働 / CT */
  rate: number;
  /** 最初に動き出す時刻と、最後に動き終わる時刻 */
  first?: number;
  last?: number;
  /** 計算に含まれた動作の数（ループは回数分） */
  count: number;
  /** 稼働している区間（重なりをまとめたもの） */
  busyIntervals: [number, number][];
}

/** 区間を [lo, hi] に切り詰めて、重なりをまとめる */
export function mergeIntervals(intervals: [number, number][], lo: number, hi: number): [number, number][] {
  const xs = intervals
    .map(([a, b]) => [Math.max(lo, a), Math.min(hi, b)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  for (const iv of xs) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

/** 区間の和集合の長さ */
export function unionLength(intervals: [number, number][], lo: number, hi: number): number {
  return mergeIntervals(intervals, lo, hi).reduce((t, [a, b]) => t + (b - a), 0);
}

const BUSY_KINDS = new Set(['action', 'process', 'decision']);

/** ユニットごとの稼働・待ち時間。ユニット未設定の動作があれば最後に「未設定」としてまとめる */
export function unitStats(project: Project, calc: CalcResult): UnitStats[] {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const groups = new Map<string | null, [number, number][]>();
  for (const u of project.units) groups.set(u.id, []);
  for (const it of calc.items) {
    if (!BUSY_KINDS.has(it.kind) || it.end - it.start <= 0) continue;
    const n = nodes.get(it.origId);
    if (!n) continue;
    const uid = nodeUnitId(n, project) ?? null;
    if (!groups.has(uid)) groups.set(uid, []);
    groups.get(uid)!.push([it.start, it.end]);
  }
  const ct = calc.ct;
  const out: UnitStats[] = [];
  const push = (uid: string | null, name: string) => {
    const ivs = groups.get(uid) ?? [];
    const busyIntervals = mergeIntervals(ivs, 0, ct);
    const busy = busyIntervals.reduce((t, [a, b]) => t + (b - a), 0);
    out.push({
      unitId: uid,
      name,
      busy,
      idle: Math.max(0, ct - busy),
      rate: ct > 0 ? busy / ct : 0,
      first: ivs.length ? Math.min(...ivs.map((i) => i[0])) : undefined,
      last: ivs.length ? Math.max(...ivs.map((i) => i[1])) : undefined,
      count: ivs.length,
      busyIntervals,
    });
  };
  for (const u of project.units) push(u.id, u.name);
  if (groups.get(null)?.length) push(null, '（ユニット未設定）');
  return out;
}
