import { describe, expect, it } from 'vitest';
import type { FlowNode, NodeKind, Project } from '../model/types';
import { defaultSettings, defaultTiming, zeroElec } from '../model/types';
import { normalizeElec, normalizeMotion, normalizeProject } from '../model/normalize';
import { calculate } from './calculate';
import { nodeDuration } from './duration';
import { crossUnitLinks, manualStats, nodeUnitId, subtractIntervals, unionLength, unitStats } from './units';

function node(id: string, kind: NodeKind, sec = 0, extra: Partial<FlowNode> = {}): FlowNode {
  return { id, kind, label: id, position: { x: 0, y: 0 }, timing: { ...defaultTiming(kind), fixed: sec, elecMode: 'none' }, ...extra };
}

// 供給ユニット: F(1s) → 工程P(2s)  /  移載ユニット: A(1.5s) と B(1s) を並列（重なり）→ C(0.5s)
function project(): Project {
  const e = (s: string, t: string, i: number) => ({ id: `e${i}`, source: s, target: t, kind: 'flow' as const });
  return {
    version: 1,
    name: 't',
    units: [
      { id: 'uF', name: '供給' },
      { id: 'uT', name: '移載' },
    ],
    actuators: [
      { id: 'af', name: '供給シリンダー', kind: 'cylinder', unitId: 'uF' },
      { id: 'aa', name: 'Z', kind: 'cylinder', unitId: 'uT' },
      { id: 'ab', name: 'X', kind: 'electric', unitId: 'uT' },
      { id: 'ax', name: '未割当', kind: 'other' },
    ],
    nodes: [
      node('S', 'start'),
      node('F', 'action', 1, { actuatorId: 'af' }),
      node('P', 'process', 2, { unitId: 'uF' }),
      node('A', 'action', 1.5, { actuatorId: 'aa' }),
      node('B', 'action', 1, { actuatorId: 'ab' }),
      node('C', 'action', 0.5, { actuatorId: 'aa' }),
      node('X', 'action', 0.2, { actuatorId: 'ax' }),
      node('E', 'end'),
    ],
    edges: [e('S', 'F', 1), e('F', 'P', 2), e('P', 'E', 3), e('S', 'A', 4), e('S', 'B', 5), e('A', 'C', 6), e('B', 'C', 7), e('C', 'X', 8), e('X', 'E', 9)],
    settings: { ...defaultSettings(), elecDefaults: zeroElec() },
  };
}

describe('ユニット', () => {
  it('区間の和集合', () => {
    expect(unionLength([[0, 1], [0.5, 2], [3, 4]], 0, 10)).toBeCloseTo(3);
    expect(unionLength([[0, 5]], 1, 3)).toBeCloseTo(2);
    expect(unionLength([], 0, 1)).toBe(0);
  });

  it('動作ノードはアクチュエーターのユニット、工程はノードのユニット', () => {
    const p = project();
    expect(nodeUnitId(p.nodes.find((n) => n.id === 'A')!, p)).toBe('uT');
    expect(nodeUnitId(p.nodes.find((n) => n.id === 'P')!, p)).toBe('uF');
    expect(nodeUnitId(p.nodes.find((n) => n.id === 'X')!, p)).toBeUndefined();
  });

  it('稼働・待ち・稼働率', () => {
    const p = project();
    const c = calculate(p);
    expect(c.ct).toBeCloseTo(3); // 供給 1+2 = 3、移載 1.5+0.5+0.2 = 2.2
    const s = unitStats(p, c);
    const feed = s.find((x) => x.unitId === 'uF')!;
    const trans = s.find((x) => x.unitId === 'uT')!;
    expect(feed.busy).toBeCloseTo(3);
    expect(feed.rate).toBeCloseTo(1);
    // 移載：A[0,1.5] と B[0,1] は重なる → 1.5、C[1.5,2.0] → 合計 2.0
    expect(trans.busy).toBeCloseTo(2.0);
    expect(trans.idle).toBeCloseTo(1.0);
    expect(trans.count).toBe(3);
    // 未割当の動作は最後にまとまる
    expect(s[s.length - 1].unitId).toBeNull();
    expect(s[s.length - 1].busy).toBeCloseTo(0.2);
  });

  it('区間の引き算', () => {
    expect(subtractIntervals([[0, 4]], [[1, 2]])).toEqual([[0, 1], [2, 4]]);
    expect(subtractIntervals([[0, 1], [3, 5]], [[0.5, 4]])).toEqual([[0, 0.5], [4, 5]]);
    expect(subtractIntervals([[1, 2]], [[0, 3]])).toEqual([]);
  });
});

describe('意図的な待ち', () => {
  it('動作後待ちは動作時間に足され、センサー応答のあとに来る', () => {
    const n = node('A', 'action', 0.5, { dwell: 0.2, timing: { ...defaultTiming('action'), fixed: 0.5, elecMode: 'custom', elec: { ...zeroElec(), post: 0.01 } } });
    const d = nodeDuration(n, defaultSettings());
    expect(d.dwell).toBeCloseTo(0.2);
    expect(d.total).toBeCloseTo(0.71);
  });

  it('タイマー待ちは全部が待ちで、エレキ時間は足さない', () => {
    const n = node('T', 'timer', 0.3, { timing: { ...defaultTiming('timer'), fixed: 0.3, elecMode: 'default' } });
    const d = nodeDuration(n, defaultSettings());
    expect(d).toMatchObject({ pre: 0, body: 0, post: 0, dwell: 0.3, total: 0.3 });
  });

  it('ユニットの稼働・意図的な待ち・待ちに分かれる', () => {
    // 移載：A(1s, 動作後待ち0.5s) → T(タイマー0.5s) → E。供給：F(3s)
    const e = (s: string, t: string, i: number) => ({ id: `e${i}`, source: s, target: t, kind: 'flow' as const });
    const p: Project = {
      ...project(),
      nodes: [
        node('S', 'start'),
        node('A', 'action', 1, { actuatorId: 'aa', dwell: 0.5 }),
        node('T', 'timer', 0.5, { unitId: 'uT' }),
        node('F', 'action', 3, { actuatorId: 'af' }),
        node('E', 'end'),
      ],
      edges: [e('S', 'A', 1), e('A', 'T', 2), e('T', 'E', 3), e('S', 'F', 4), e('F', 'E', 5)],
    };
    const c = calculate(p);
    expect(c.ct).toBeCloseTo(3);
    const trans = unitStats(p, c).find((x) => x.unitId === 'uT')!;
    expect(trans.busy).toBeCloseTo(1);
    expect(trans.dwell).toBeCloseTo(1);
    expect(trans.idle).toBeCloseTo(1);
    expect(trans.rate).toBeCloseTo(1 / 3);
    expect(trans.dwellIntervals).toEqual([[1, 2]]);
  });
});

describe('エレキ時間の引き継ぎ', () => {
  it('古い5項目は動作前・動作後に合計して引き継ぐ', () => {
    const e = normalizeElec({ comm: 0.005, scan: 0.01, valve: 0.02, other: 0.001, sensor: 0.01 }, zeroElec());
    expect(e.pre).toBeCloseTo(0.036);
    expect(e.post).toBeCloseTo(0.01);
  });
  it('新しい形式はそのまま、欠けていれば初期値', () => {
    expect(normalizeElec({ pre: 0.1, post: 0.2 }, zeroElec())).toEqual({ pre: 0.1, post: 0.2 });
    expect(normalizeElec(undefined, { pre: 0.035, post: 0.01 })).toEqual({ pre: 0.035, post: 0.01 });
  });
});

describe('アクチュエーターの種類の引き継ぎ', () => {
  it('以前の「サーボ」は「電動シリンダー」になる', () => {
    const p = normalizeProject({ nodes: [], actuators: [{ id: 'a', name: 'X', kind: 'servo' }, { id: 'b', name: 'Z', kind: 'cylinder' }] });
    expect(p.actuators.map((a) => a.kind)).toEqual(['electric', 'cylinder']);
  });
});

describe('加減速度の引き継ぎ', () => {
  it('古い mm/s² の加速度・減速度は、遅いほうを G に直す', () => {
    const fb = { stroke: 100, vmax: 500, accel: 0.5, settle: 0 };
    const m = normalizeMotion({ stroke: 50, vmax: 300, accel: 9806.65, decel: 4903.325, settle: 0 }, fb);
    expect(m.accel).toBeCloseTo(0.5);
    expect('decel' in m).toBe(false);
    expect(normalizeMotion({ stroke: 50, vmax: 300, accel: 0.8, settle: 0 }, fb).accel).toBe(0.8);
  });
});

describe('ユニットをまたぐ指令', () => {
  it('信号線と、表示されないノードを挟んだ矢印もたどる', () => {
    // 供給: F(1) → W(待ち) → G(1)、移載: M(投入マーカー) → A(2)。F → M → A、A ⇢(信号) W
    const e = (s: string, t: string, i: number, kind: 'flow' | 'signal' = 'flow') => ({ id: `e${i}`, source: s, target: t, kind });
    const p: Project = {
      ...project(),
      nodes: [
        node('S', 'start'),
        node('F', 'action', 1, { actuatorId: 'af' }),
        node('W', 'wait', 0.01, { unitId: 'uF' }),
        node('G', 'action', 1, { actuatorId: 'af' }),
        node('M', 'marker', 0, { marker: 'in' }),
        node('A', 'action', 2, { actuatorId: 'aa' }),
        node('E', 'end'),
      ],
      edges: [e('S', 'F', 1), e('F', 'W', 2), e('W', 'G', 3), e('G', 'E', 4), e('F', 'M', 5), e('M', 'A', 6), e('A', 'W', 7, 'signal'), e('A', 'E', 8)],
    };
    const c = calculate(p);
    const shown = new Set(['F', 'W', 'G', 'A']);
    const links = crossUnitLinks(p, c, shown).map((l) => `${l.from}>${l.to}${l.signal ? '(IL)' : ''}${l.critical ? '*' : ''}`).sort();
    expect(links).toEqual(['A>W(IL)*', 'F>A*']);
  });
});

describe('手作業', () => {
  // S → 手作業M(3s) → 動作A(1s) → E
  const p = (): Project => ({
    version: 1,
    name: 'm',
    units: [{ id: 'u', name: '供給' }],
    actuators: [{ id: 'a', name: 'Z', kind: 'cylinder', unitId: 'u' }],
    nodes: [
      node('S', 'start'),
      { ...node('M', 'manual', 3), timing: { ...defaultTiming('manual'), fixed: 3, elecMode: 'default' }, unitId: 'u' },
      node('A', 'action', 1, { actuatorId: 'a' }),
      node('E', 'end'),
    ],
    edges: [
      { id: 'e1', source: 'S', target: 'M', kind: 'flow' },
      { id: 'e2', source: 'M', target: 'A', kind: 'flow' },
      { id: 'e3', source: 'A', target: 'E', kind: 'flow' },
    ],
    settings: { ...defaultSettings(), elecDefaults: { pre: 0.1, post: 0.1 } },
  });

  it('時間は作業時間だけで、エレキ時間を足さない', () => {
    const d = nodeDuration(p().nodes[1], p().settings);
    expect(d.total).toBeCloseTo(3);
    expect(d.body).toBeCloseTo(3);
  });

  it('CTとクリティカルパスに含める', () => {
    const c = calculate(p());
    expect(c.ct).toBeCloseTo(3 + 1);
    expect(c.items.find((i) => i.origId === 'M')!.critical).toBe(true);
  });

  it('ユニットには属さず、作業時間は別に数える', () => {
    const pr = p();
    const c = calculate(pr);
    expect(nodeUnitId(pr.nodes[1], pr)).toBeUndefined();
    const us = unitStats(pr, c);
    expect(us).toHaveLength(1);
    expect(us[0].busy).toBeCloseTo(1);
    const m = manualStats(c)!;
    expect(m.busy).toBeCloseTo(3);
    expect(m.rate).toBeCloseTo(0.75);
  });

  it('ユニットと手作業のつながりも、ユニットをまたぐ指令として矢印にする', () => {
    const pr = p();
    const c = calculate(pr);
    const links = crossUnitLinks(pr, c, new Set(['M', 'A'])).map((l) => `${l.from}>${l.to}${l.critical ? '*' : ''}`);
    expect(links).toEqual(['M>A*']);
  });
});
