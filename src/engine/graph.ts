import type { EdgeKind, FlowNode } from '../model/types';

/** 展開後のノード。ループで複製されると key が `元id@回数` になる */
export interface ENode {
  key: string;
  origId: string;
  /** ループの何回目か（外側→内側の順） */
  iter: number[];
  node: FlowNode;
  /** ループ展開で作った区切りノード */
  synthetic?: boolean;
}

export interface EEdge {
  from: string;
  to: string;
  origEdgeId: string;
  kind: EdgeKind;
}

export interface EGraph {
  nodes: Map<string, ENode>;
  edges: EEdge[];
}

export interface Issue {
  level: 'error' | 'warn';
  message: string;
  nodeId?: string;
}

export function reachableFrom(starts: string[], edges: EEdge[], blocked?: Set<string>): Set<string> {
  const out = new Map<string, string[]>();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from)!.push(e.to);
  }
  const seen = new Set<string>();
  const stack = [...starts];
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    if (blocked?.has(k) && !starts.includes(k)) continue;
    for (const t of out.get(k) ?? []) if (!seen.has(t)) stack.push(t);
  }
  return seen;
}

export function reachableTo(targets: string[], edges: EEdge[], blocked?: Set<string>): Set<string> {
  return reachableFrom(
    targets,
    edges.map((e) => ({ ...e, from: e.to, to: e.from })),
    blocked,
  );
}
