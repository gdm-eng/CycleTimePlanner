import { describe, expect, it } from 'vitest';
import type { FlowNode, NodeKind, Project } from '../model/types';
import { defaultSettings, defaultTiming, zeroElec } from '../model/types';
import { branchScenarios } from './branches';

function node(id: string, kind: NodeKind, sec = 0, extra: Partial<FlowNode> = {}): FlowNode {
  return { id, kind, label: id, position: { x: 0, y: 0 }, timing: { ...defaultTiming(kind), fixed: sec, elecMode: 'none' }, ...extra };
}
const e = (s: string, t: string, h?: string) => ({ id: `${s}-${t}`, source: s, target: t, sourceHandle: h, kind: 'flow' as const });

// S → D1 ─OK→ A(1s) → E
//          └NG→ B(2s) → D2 ─OK→ E
//                          └NG→ C(3s) → E
function project(): Project {
  return {
    version: 1,
    name: 'b',
    units: [],
    actuators: [],
    nodes: [
      node('S', 'start'),
      node('D1', 'decision', 0, { branches: ['OK', 'NG'], selectedBranch: 'OK' }),
      node('A', 'process', 1),
      node('B', 'process', 2),
      node('D2', 'decision', 0, { branches: ['OK', 'NG'], selectedBranch: 'NG' }),
      node('C', 'process', 3),
      node('E', 'end'),
    ],
    edges: [e('S', 'D1'), e('D1', 'A', 'OK'), e('D1', 'B', 'NG'), e('A', 'E'), e('B', 'D2'), e('D2', 'E', 'OK'), e('D2', 'C', 'NG'), e('C', 'E')],
    settings: { ...defaultSettings(), elecDefaults: zeroElec() },
  };
}

describe('経路ごとのCT', () => {
  it('組み合わせを全部試し、通らない分岐の違いはまとめる', () => {
    const { scenarios, truncated } = branchScenarios(project());
    expect(truncated).toBe(false);
    const rows = scenarios.map((s) => [s.choices.map((c) => `${c.nodeId}=${c.branch}`).join(','), s.ct]);
    expect(rows).toEqual([
      ['D1=OK', 1],
      ['D1=NG,D2=OK', 2],
      ['D1=NG,D2=NG', 5],
    ]);
  });

  it('今の選び方の経路に印がつく', () => {
    const { scenarios } = branchScenarios(project());
    expect(scenarios.filter((s) => s.current).map((s) => s.choices.length)).toEqual([1]);
    expect(scenarios.find((s) => s.current)!.choices[0].branch).toBe('OK');
  });

  it('出口が1つしかつながっていなければ一覧を出さない', () => {
    const p = project();
    p.nodes = p.nodes.filter((n) => n.id !== 'D2' && n.id !== 'B' && n.id !== 'C');
    p.edges = [e('S', 'D1'), e('D1', 'A', 'OK'), e('A', 'E')];
    expect(branchScenarios(p).scenarios).toEqual([]);
  });
});
