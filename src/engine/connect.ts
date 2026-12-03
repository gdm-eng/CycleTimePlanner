import type { FlowEdge, FlowNode, Project } from '../model/types';

/** つなぐ候補（下書きの矢印） */
export interface ConnectCandidate {
  source: string;
  target: string;
  sourceHandle: string | null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const cx = (b: Box) => b.x + b.w / 2;
const cy = (b: Box) => b.y + b.h / 2;

/**
 * 出口が空いていれば、その出口（条件分岐なら空いている出口名、ほかは null）。空いていなければ undefined。
 * 条件分岐は「計算に使う経路」を先に使う。
 */
export function freeSourceHandle(n: FlowNode, edges: FlowEdge[]): string | null | undefined {
  if (n.kind === 'end') return undefined;
  const outs = edges.filter((e) => e.kind === 'flow' && e.source === n.id);
  if (n.kind === 'decision') {
    const used = new Set(outs.map((e) => e.sourceHandle ?? ''));
    const order = [n.selectedBranch, ...(n.branches ?? [])].filter((b): b is string => !!b);
    return order.find((b) => !used.has(b));
  }
  return outs.length ? undefined : null;
}

/** 入口が空いているか */
export function hasFreeInput(n: FlowNode, edges: FlowEdge[]): boolean {
  if (n.kind === 'start') return false;
  return !edges.some((e) => e.kind === 'flow' && e.target === n.id);
}

/**
 * ドラッグ中のノードを近づけたときにつなぐ相手。
 * 上にあるノードの出口が空いていて自分の入口が空いていれば「上→自分」、
 * 下にあるノードの入口が空いていて自分の出口が空いていれば「自分→下」。いちばん近いものを選ぶ。
 */
export function proximityCandidate(project: Project, draggedId: string, boxes: Map<string, Box>, maxDist: number): ConnectCandidate | null {
  const d = project.nodes.find((n) => n.id === draggedId);
  const db = boxes.get(draggedId);
  if (!d || !db) return null;
  const linked = (a: string, b: string) => project.edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
  let best: { c: ConnectCandidate; dist: number } | null = null;
  for (const x of project.nodes) {
    if (x.id === draggedId) continue;
    const xb = boxes.get(x.id);
    if (!xb) continue;
    const dist = Math.hypot(cx(xb) - cx(db), cy(xb) - cy(db));
    if (dist > maxDist || (best && dist >= best.dist) || linked(x.id, d.id)) continue;
    let c: ConnectCandidate | null = null;
    if (cy(xb) < cy(db)) {
      const h = freeSourceHandle(x, project.edges);
      if (h !== undefined && hasFreeInput(d, project.edges)) c = { source: x.id, target: d.id, sourceHandle: h };
    } else {
      const h = freeSourceHandle(d, project.edges);
      if (h !== undefined && hasFreeInput(x, project.edges)) c = { source: d.id, target: x.id, sourceHandle: h };
    }
    if (c) best = { c, dist };
  }
  return best?.c ?? null;
}
