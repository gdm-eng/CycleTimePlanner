import { describe, expect, it } from 'vitest';
import type { FlowEdge, FlowNode, NodeKind, Project } from '../model/types';
import { defaultTiming, emptyProject } from '../model/types';
import { freeSourceHandle, proximityCandidate, type Box } from './connect';

const node = (id: string, kind: NodeKind, y: number, extra: Partial<FlowNode> = {}): FlowNode =>
  ({ id, kind, label: id, position: { x: 0, y }, timing: defaultTiming(kind), ...extra }) as FlowNode;
const edge = (source: string, target: string, sourceHandle: string | null = null): FlowEdge => ({ id: `${source}-${target}`, source, target, sourceHandle, kind: 'flow' });
const proj = (nodes: FlowNode[], edges: FlowEdge[]): Project => ({ ...emptyProject(), nodes, edges });
const boxes = (p: Project) => new Map<string, Box>(p.nodes.map((n) => [n.id, { x: n.position.x, y: n.position.y, w: 160, h: 60 }]));

describe('近づけてつなぐ', () => {
  it('上のノードの出口が空いていれば「上→自分」', () => {
    const p = proj([node('A', 'action', 0), node('D', 'action', 100)], []);
    expect(proximityCandidate(p, 'D', boxes(p), 130)).toEqual({ source: 'A', target: 'D', sourceHandle: null });
  });
  it('下のノードなら「自分→下」', () => {
    const p = proj([node('D', 'action', 0), node('B', 'action', 100)], []);
    expect(proximityCandidate(p, 'D', boxes(p), 130)).toEqual({ source: 'D', target: 'B', sourceHandle: null });
  });
  it('出口・入口がふさがっていたり、遠かったりすればつながない', () => {
    const p = proj([node('A', 'action', 0), node('X', 'action', 200), node('D', 'action', 100)], [edge('A', 'X')]);
    // A の出口も X の入口もふさがっている
    expect(proximityCandidate(p, 'D', boxes(p), 130)).toBeNull();
    const far = proj([node('A', 'action', 0), node('D', 'action', 400)], []);
    expect(proximityCandidate(far, 'D', boxes(far), 130)).toBeNull();
  });
  it('条件分岐は空いている出口（計算に使う経路から）を使う', () => {
    const d = node('C', 'decision', 0, { branches: ['OK', 'NG'], selectedBranch: 'OK' });
    expect(freeSourceHandle(d, [])).toBe('OK');
    expect(freeSourceHandle(d, [edge('C', 'x', 'OK')])).toBe('NG');
    expect(freeSourceHandle(d, [edge('C', 'x', 'OK'), edge('C', 'y', 'NG')])).toBeUndefined();
  });
});
