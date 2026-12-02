import type { Project } from '../model/types';
import type { EEdge, EGraph, ENode, Issue } from './graph';
import { reachableFrom, reachableTo } from './graph';

/**
 * プロジェクトを計算用のグラフに変換する。
 * 1. 条件分岐で選ばれていない出口を切り落とす
 * 2. STARTから届かないノードを取り除く
 * 3. ループを回数分に展開する（内側のループから）
 */
export function buildGraph(project: Project): { graph: EGraph; issues: Issue[] } {
  const issues: Issue[] = [];
  const nodes = new Map<string, ENode>();
  for (const n of project.nodes) nodes.set(n.id, { key: n.id, origId: n.id, iter: [], node: n });

  let edges: EEdge[] = project.edges
    .filter((e) => nodes.has(e.source) && nodes.has(e.target))
    .map((e) => ({ from: e.source, to: e.target, origEdgeId: e.id, kind: e.kind }));

  const starts = project.nodes.filter((n) => n.kind === 'start').map((n) => n.id);
  if (starts.length === 0) issues.push({ level: 'error', message: 'STARTノードがありません' });

  const reachAll = reachableFrom(starts, edges);

  // 1. 条件分岐の剪定
  const handleOf = new Map(project.edges.map((e) => [e.id, e.sourceHandle ?? null]));
  for (const n of project.nodes) {
    if (n.kind !== 'decision') continue;
    const sel = n.selectedBranch ?? n.branches?.[0];
    const outs = edges.filter((e) => e.from === n.id && e.kind === 'flow');
    if (outs.length && !outs.some((e) => handleOf.get(e.origEdgeId) === sel)) {
      issues.push({ level: 'warn', message: `「${n.label}」の計算に使う出口「${sel}」がどこにもつながっていません`, nodeId: n.id });
    }
    edges = edges.filter((e) => {
      if (e.from !== n.id || e.kind !== 'flow') return true;
      const h = handleOf.get(e.origEdgeId);
      return h == null || h === sel;
    });
  }

  // 2. 届かないノードの除去
  const reach = reachableFrom(starts, edges);
  for (const n of project.nodes) {
    if (!reachAll.has(n.id) && n.kind !== 'start') {
      issues.push({ level: 'warn', message: `「${n.label}」はSTARTからつながっていません`, nodeId: n.id });
    }
  }
  for (const k of [...nodes.keys()]) if (!reach.has(k)) nodes.delete(k);
  edges = edges.filter((e) => nodes.has(e.from) && nodes.has(e.to));

  // 3. ループ展開
  const graph: EGraph = { nodes, edges };
  expandLoops(graph, issues);
  return { graph, issues };
}

function expandLoops(g: EGraph, issues: Issue[]) {
  const pending = () =>
    [...g.nodes.values()].filter((n) => n.node.kind === 'loopEnd' && !n.synthetic);

  // 対応関係チェック
  for (const end of pending()) {
    const sid = end.node.loopStartId;
    const start = [...g.nodes.values()].find((n) => n.origId === sid && n.node.kind === 'loopStart' && sameIter(n.iter, end.iter));
    if (!sid || !start) {
      issues.push({ level: 'error', message: `「${end.node.label}」に対応するループ開始が設定されていません`, nodeId: end.origId });
      end.synthetic = true; // 以降は無視
    }
  }

  for (let guard = 0; guard < 10000; guard++) {
    const ends = pending();
    if (ends.length === 0) return;
    let progressed = false;
    for (const end of ends) {
      const start = [...g.nodes.values()].find(
        (n) => n.origId === end.node.loopStartId && n.node.kind === 'loopStart' && sameIter(n.iter, end.iter),
      )!;
      const body = loopBody(g, start.key, end.key);
      // 内側に未展開のループがあれば後回し
      const hasInner = [...body].some((k) => {
        const n = g.nodes.get(k)!;
        return n.node.kind === 'loopEnd' && !n.synthetic;
      });
      if (hasInner) continue;
      expandOne(g, start, end, body, issues);
      progressed = true;
      break;
    }
    if (!progressed) {
      for (const end of pending()) {
        issues.push({ level: 'error', message: `「${end.node.label}」のループが入れ子になっていないため展開できません`, nodeId: end.origId });
        end.synthetic = true;
      }
      return;
    }
  }
}

function sameIter(a: number[], b: number[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** ループ開始から進めて、かつループ終了に戻れるノード（flowエッジのみ） */
function loopBody(g: EGraph, s: string, e: string): Set<string> {
  const flow = g.edges.filter((x) => x.kind === 'flow');
  const fwd = reachableFrom([s], flow, new Set([e]));
  const bwd = reachableTo([e], flow, new Set([s]));
  const body = new Set<string>();
  for (const k of fwd) if (bwd.has(k) && k !== s && k !== e) body.add(k);
  return body;
}

function expandOne(g: EGraph, start: ENode, end: ENode, body: Set<string>, issues: Issue[]) {
  const n = Math.max(1, Math.floor(start.node.loopCount ?? 1));
  end.synthetic = true;
  if (body.size === 0) {
    issues.push({ level: 'warn', message: `「${start.node.label}」のループの中に動作がありません`, nodeId: start.origId });
    return;
  }

  // 区切りノード J0..Jn
  const J: string[] = [start.key];
  for (let k = 1; k < n; k++) {
    const key = `${start.key}@j${k}`;
    g.nodes.set(key, {
      key,
      origId: start.origId,
      iter: [...start.iter, k],
      synthetic: true,
      node: { ...start.node, label: `${start.node.label} (${k}回目終了)` },
    });
    J.push(key);
  }
  J.push(end.key);

  const copyKey = (b: string, k: number) => `${b}@${k}`;
  for (const b of body) {
    const orig = g.nodes.get(b)!;
    for (let k = 1; k <= n; k++) {
      g.nodes.set(copyKey(b, k), { ...orig, key: copyKey(b, k), iter: [...orig.iter, k] });
    }
  }

  const next: EEdge[] = [];
  for (const e of g.edges) {
    const fIn = body.has(e.from);
    const tIn = body.has(e.to);
    if (!fIn && !tIn) {
      next.push(e);
    } else if (fIn && tIn) {
      for (let k = 1; k <= n; k++) next.push({ ...e, from: copyKey(e.from, k), to: copyKey(e.to, k) });
    } else if (tIn) {
      if (e.from === start.key) {
        for (let k = 1; k <= n; k++) next.push({ ...e, from: J[k - 1], to: copyKey(e.to, k) });
      } else {
        for (let k = 1; k <= n; k++) next.push({ ...e, to: copyKey(e.to, k) });
      }
    } else {
      // fIn のみ
      if (e.to === end.key) {
        for (let k = 1; k <= n; k++) next.push({ ...e, from: copyKey(e.from, k), to: J[k] });
      } else {
        next.push({ ...e, from: copyKey(e.from, n) });
      }
    }
  }
  for (const b of body) g.nodes.delete(b);
  g.edges = next;
}
