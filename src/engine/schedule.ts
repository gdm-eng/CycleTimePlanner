import type { NodeKind } from '../model/types';
import type { EGraph, Issue } from './graph';
import type { NodeDuration } from './duration';

export const EPS = 1e-9;

export interface ScheduledItem {
  key: string;
  origId: string;
  iter: number[];
  label: string;
  kind: NodeKind;
  actuatorId?: string;
  marker?: 'in' | 'out';
  start: number;
  end: number;
  pre: number;
  body: number;
  post: number;
  /** 意図的な待ち（棒の最後の部分） */
  dwell: number;
  /** 余裕時間（遅れてもCTが伸びない時間） */
  float: number;
  critical: boolean;
}

export interface ScheduleResult {
  items: ScheduledItem[];
  makespan: number;
  criticalEdgeIds: Set<string>;
  ok: boolean;
}

/**
 * DAGを前向きに計算して最早開始・終了を求め、後ろ向きに計算して余裕時間を求める。
 * 複数の入力があるノードはすべての入力が終わってから始まる（AND合流）。
 */
export function schedule(
  g: EGraph,
  durationOf: (key: string) => NodeDuration,
  issues: Issue[],
): ScheduleResult {
  const keys = [...g.nodes.keys()];
  const preds = new Map<string, string[]>(keys.map((k) => [k, []]));
  const succs = new Map<string, string[]>(keys.map((k) => [k, []]));
  for (const e of g.edges) {
    preds.get(e.to)!.push(e.from);
    succs.get(e.from)!.push(e.to);
  }

  // トポロジカル順（Kahn）
  const indeg = new Map(keys.map((k) => [k, preds.get(k)!.length]));
  const queue = keys.filter((k) => indeg.get(k) === 0);
  const order: string[] = [];
  while (queue.length) {
    const k = queue.shift()!;
    order.push(k);
    for (const s of succs.get(k)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) queue.push(s);
    }
  }
  const ok = order.length === keys.length;
  if (!ok) {
    const stuck = keys.filter((k) => !order.includes(k)).map((k) => g.nodes.get(k)!);
    const names = [...new Set(stuck.map((n) => n.node.label))].slice(0, 6).join('、');
    issues.push({
      level: 'error',
      message: `矢印が輪になっています（${names}）。繰り返しはループ開始／終了ノードで表してください`,
      nodeId: stuck[0]?.origId,
    });
  }

  const dur = new Map(order.map((k) => [k, durationOf(k)]));
  const ES = new Map<string, number>();
  const EF = new Map<string, number>();
  for (const k of order) {
    const es = Math.max(0, ...preds.get(k)!.map((p) => EF.get(p) ?? 0));
    ES.set(k, es);
    EF.set(k, es + dur.get(k)!.total);
  }
  const makespan = Math.max(0, ...order.map((k) => EF.get(k)!));

  const LF = new Map<string, number>();
  const LS = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const k = order[i];
    const ss = succs.get(k)!.filter((s) => LS.has(s));
    const lf = ss.length ? Math.min(...ss.map((s) => LS.get(s)!)) : makespan;
    LF.set(k, lf);
    LS.set(k, lf - dur.get(k)!.total);
  }

  const items: ScheduledItem[] = order.map((k) => {
    const n = g.nodes.get(k)!;
    const d = dur.get(k)!;
    const float = Math.max(0, LS.get(k)! - ES.get(k)!);
    return {
      key: k,
      origId: n.origId,
      iter: n.iter,
      label: n.node.label,
      kind: n.node.kind,
      actuatorId: n.node.actuatorId,
      marker: n.node.kind === 'marker' ? n.node.marker : undefined,
      start: ES.get(k)!,
      end: EF.get(k)!,
      pre: d.pre,
      body: d.body,
      post: d.post,
      dwell: d.dwell,
      float,
      critical: float < 1e-7,
    };
  });

  const crit = new Map(items.map((i) => [i.key, i]));
  const criticalEdgeIds = new Set<string>();
  for (const e of g.edges) {
    const a = crit.get(e.from);
    const b = crit.get(e.to);
    if (a?.critical && b?.critical && Math.abs(a.end - b.start) < 1e-7) criticalEdgeIds.add(e.origEdgeId);
  }

  return { items, makespan, criticalEdgeIds, ok };
}
