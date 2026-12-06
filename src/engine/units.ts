import type { FlowNode, Project } from '../model/types';
import type { CalcResult } from './calculate';

/** ノードの所属ユニット。動作ノードはアクチュエーターのユニット、それ以外はノード自身の設定 */
export function nodeUnitId(node: FlowNode, project: Project): string | undefined {
  if (node.kind === 'manual') return undefined;
  const id = node.kind === 'action' ? project.actuators.find((a) => a.id === node.actuatorId)?.unitId : node.unitId;
  return id && project.units.some((u) => u.id === id) ? id : undefined;
}

/** フロー図の「ユニット」の絞り込みで使うキー（未設定は ''、手作業はどのユニットにも当たらない null） */
export function unitFocusKey(node: FlowNode, project: Project): string | null {
  return node.kind === 'manual' ? null : nodeUnitId(node, project) ?? '';
}

export interface UnitStats {
  /** 未設定のときは null */
  unitId: string | null;
  name: string;
  /** 動作・工程・判定のどれかが動いている時間（重なりは1回と数える） */
  busy: number;
  /** 意図的な待ち（動作後待ち・タイマー待ち）のうち、稼働と重ならない時間 */
  dwell: number;
  /** サイクルのうち何もしていない時間（＝CT − 稼働 − 意図的な待ち） */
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
  /** 意図的に待っている区間（稼働と重なる部分を除いたもの） */
  dwellIntervals: [number, number][];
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

/** まとめ済みの区間 a から、まとめ済みの区間 b と重なる部分を取り除く */
export function subtractIntervals(a: [number, number][], b: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [s0, e0] of a) {
    let s = s0;
    for (const [bs, be] of b) {
      if (be <= s || bs >= e0) continue;
      if (bs > s) out.push([s, bs]);
      s = Math.max(s, be);
      if (s >= e0) break;
    }
    if (s < e0) out.push([s, e0]);
  }
  return out;
}

const BUSY_KINDS = new Set(['action', 'process', 'decision', 'timer']);

type Acc = { busy: [number, number][]; dwell: [number, number][]; count: number };

/** 稼働・意図的な待ちの区間から、CT区間の中の集計を出す */
function summarize(uid: string | null, name: string, g: Acc, calc: CalcResult): UnitStats {
  const ct = calc.ct;
  const all = [...g.busy, ...g.dwell];
  const busyIntervals = mergeIntervals(g.busy, calc.ctFrom, calc.ctTo);
  const dwellIntervals = subtractIntervals(mergeIntervals(g.dwell, calc.ctFrom, calc.ctTo), busyIntervals);
  const len = (ivs: [number, number][]) => ivs.reduce((t, [a, b]) => t + (b - a), 0);
  const busy = len(busyIntervals);
  const dwell = len(dwellIntervals);
  return {
    unitId: uid,
    name,
    busy,
    dwell,
    idle: Math.max(0, ct - busy - dwell),
    rate: ct > 0 ? busy / ct : 0,
    first: all.length ? Math.min(...all.map((i) => i[0])) : undefined,
    last: all.length ? Math.max(...all.map((i) => i[1])) : undefined,
    count: g.count,
    busyIntervals,
    dwellIntervals,
  };
}

/** ユニットごとの稼働・意図的な待ち・待ち時間。ユニット未設定の動作があれば最後に「未設定」としてまとめる。手作業は含めない */
export function unitStats(project: Project, calc: CalcResult): UnitStats[] {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const groups = new Map<string | null, Acc>();
  const group = (uid: string | null) => {
    if (!groups.has(uid)) groups.set(uid, { busy: [], dwell: [], count: 0 });
    return groups.get(uid)!;
  };
  for (const u of project.units) group(u.id);
  for (const it of calc.items) {
    if (!BUSY_KINDS.has(it.kind) || it.end - it.start <= 0) continue;
    const n = nodes.get(it.origId);
    if (!n) continue;
    const g = group(nodeUnitId(n, project) ?? null);
    g.count++;
    const d = Math.min(it.dwell ?? 0, it.end - it.start);
    if (it.end - d > it.start) g.busy.push([it.start, it.end - d]);
    if (d > 0) g.dwell.push([it.end - d, it.end]);
  }
  const out = project.units.map((u) => summarize(u.id, u.name, groups.get(u.id)!, calc));
  const none = groups.get(null);
  if (none?.count) out.push(summarize(null, '（ユニット未設定）', none, calc));
  return out;
}

/** 手作業ノードの作業時間（人が作業している時間）。手作業がなければ undefined */
export function manualStats(calc: CalcResult): UnitStats | undefined {
  const g: Acc = { busy: [], dwell: [], count: 0 };
  for (const it of calc.items) {
    if (it.kind !== 'manual' || it.end - it.start <= 0) continue;
    g.count++;
    g.busy.push([it.start, it.end]);
  }
  return g.count ? summarize(null, '手作業', g, calc) : undefined;
}

export interface CrossLink {
  /** 指令を出す側・受ける側（展開後のキー） */
  from: string;
  to: string;
  /** 途中にインターロック信号線を含むか */
  signal: boolean;
  /** CTを決めている経路上のつながりか */
  critical: boolean;
}

/**
 * ユニットをまたぐ指令（つながり）を求める。ユニットと手作業のあいだのつながりも含める。
 * 表示されない途中のノード（マーカー・ループ・時間0のもの）は飛ばして、表示される相手までたどる。
 * @param shown タイムチャートに棒として表示されるキー
 */
const MANUAL_KEY = '__manual__';

export function crossUnitLinks(project: Project, calc: CalcResult, shown: Set<string>): CrossLink[] {
  const items = new Map(calc.items.map((i) => [i.key, i]));
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  // 手作業はユニットではないが、ユニットとのやりとりは矢印で見せたいので、1つのまとまりとして扱う
  const unitOfKey = (k: string) => {
    const it = items.get(k);
    const n = it && nodes.get(it.origId);
    if (!n) return null;
    return n.kind === 'manual' ? MANUAL_KEY : nodeUnitId(n, project) ?? null;
  };
  const out = new Map<string, { to: string; signal: boolean }[]>();
  for (const l of calc.links) {
    if (!out.has(l.from)) out.set(l.from, []);
    out.get(l.from)!.push({ to: l.to, signal: l.kind === 'signal' });
  }
  const res: CrossLink[] = [];
  const seenPair = new Set<string>();
  for (const from of shown) {
    const uf = unitOfKey(from);
    if (uf === null) continue;
    const a = items.get(from)!;
    // 表示されないノードを飛ばしながら、表示される相手を探す
    const stack = (out.get(from) ?? []).map((e) => ({ k: e.to, signal: e.signal }));
    const visited = new Set<string>();
    while (stack.length) {
      const { k, signal } = stack.pop()!;
      if (visited.has(k + signal)) continue;
      visited.add(k + signal);
      if (!shown.has(k)) {
        for (const e of out.get(k) ?? []) stack.push({ k: e.to, signal: signal || e.signal });
        continue;
      }
      const ut = unitOfKey(k);
      if (ut === null || ut === uf) continue;
      const pair = `${from}>${k}`;
      if (seenPair.has(pair)) continue;
      seenPair.add(pair);
      const b = items.get(k)!;
      res.push({ from, to: k, signal, critical: a.critical && b.critical && Math.abs(a.end - b.start) < 1e-7 });
    }
  }
  return res;
}
