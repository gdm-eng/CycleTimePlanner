import type { MarkerType, NodeKind } from '../model/types';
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
  marker?: MarkerType;
  start: number;
  end: number;
  pre: number;
  body: number;
  post: number;
  /** 意図的な待ち（棒の最後の部分） */
  dwell: number;
  /** 余裕時間（遅れてもCTが伸びない時間） */
  float: number;
  /** 自由余裕（後ろの動作を遅らせずに遅れられる時間）。タイムチャートの点線に使う */
  freeFloat: number;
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
  /** CTの起点・終点（展開後のキー）。終点があれば、そこを基準に余裕時間とクリティカルパスを求める */
  ctRange?: { from?: string; to?: string },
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

  // CTの終点（なければ全体の終わり）に影響するノード
  const sink = ctRange?.to && EF.has(ctRange.to) ? ctRange.to : undefined;
  const affects = new Set<string>();
  if (sink) {
    const stack = [sink];
    while (stack.length) {
      const k = stack.pop()!;
      if (affects.has(k)) continue;
      affects.add(k);
      stack.push(...preds.get(k)!);
    }
  }
  const windowStart = ctRange?.from && ES.has(ctRange.from) ? ES.get(ctRange.from)! : 0;

  const LF = new Map<string, number>();
  const LS = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const k = order[i];
    let lf: number;
    if (sink && affects.has(k)) {
      const ss = succs.get(k)!.filter((s) => affects.has(s) && LS.has(s));
      lf = k === sink ? EF.get(k)! : ss.length ? Math.min(...ss.map((s) => LS.get(s)!)) : EF.get(sink)!;
    } else {
      const ss = succs.get(k)!.filter((s) => LS.has(s) && (!sink || !affects.has(s)));
      lf = ss.length ? Math.min(...ss.map((s) => LS.get(s)!)) : makespan;
    }
    LF.set(k, lf);
    LS.set(k, lf - dur.get(k)!.total);
  }
  // CTの区間（起点〜終点）でCTを決めているものだけをクリティカルとする
  const isCritical = (k: string, float: number) =>
    float < 1e-7 && (!sink || (affects.has(k) && (ES.get(k)! >= windowStart - 1e-9 || EF.get(k)! > windowStart + 1e-9)));

  const items: ScheduledItem[] = order.map((k) => {
    const n = g.nodes.get(k)!;
    const d = dur.get(k)!;
    const float = Math.max(0, LS.get(k)! - ES.get(k)!);
    // 後ろがあれば、いちばん早く始まる後ろまでの隙間。後ろがなければ全余裕と同じ
    const ss = succs.get(k)!.filter((s) => ES.has(s));
    const gap = ss.length ? Math.min(...ss.map((s) => ES.get(s)!)) - EF.get(k)! : float;
    const freeFloat = Math.max(0, Math.min(float, gap));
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
      freeFloat,
      critical: isCritical(k, float),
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
