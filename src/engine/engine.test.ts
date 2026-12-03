import { describe, expect, it } from 'vitest';
import type { FlowEdge, FlowNode, NodeKind, Project } from '../model/types';
import { defaultSettings, defaultTiming, zeroElec } from '../model/types';
import { motionTime } from './motion';
import { calculate } from './calculate';

// ---- テスト用の小さなビルダー ----
function node(id: string, kind: NodeKind, sec = 0, extra: Partial<FlowNode> = {}): FlowNode {
  const t = defaultTiming(kind);
  return {
    id,
    kind,
    label: id,
    position: { x: 0, y: 0 },
    timing: { ...t, fixed: sec, elecMode: 'none' },
    actuatorId: kind === 'action' ? `act_${id}` : undefined,
    ...extra,
  };
}
let eid = 0;
const edge = (s: string, t: string, h?: string, kind: FlowEdge['kind'] = 'flow'): FlowEdge => ({
  id: `e${eid++}`,
  source: s,
  target: t,
  sourceHandle: h,
  kind,
});
function project(nodes: FlowNode[], edges: FlowEdge[], stay = 1): Project {
  return {
    version: 1,
    name: 't',
    units: [],
    actuators: [],
    nodes,
    edges,
    settings: { ...defaultSettings(), elecDefaults: zeroElec(), stayCycles: stay },
  };
}
const item = (r: ReturnType<typeof calculate>, key: string) => r.items.find((i) => i.key === key)!;

describe('motionTime', () => {
  it('台形プロファイル', () => {
    // v=500, a=d=5000 → 加減速それぞれ 0.1s・25mm、定速 50mm → 0.1s。合計 0.3s
    const r = motionTime({ stroke: 100, vmax: 500, accel: 5000, decel: 5000, settle: 0 });
    expect(r.profile).toBe('trapezoid');
    expect(r.time).toBeCloseTo(0.3, 9);
  });
  it('三角形プロファイル（最高速度に届かない）', () => {
    // s=10, a=d=1000 → vp=sqrt(10000)=100, t=0.2
    const r = motionTime({ stroke: 10, vmax: 500, accel: 1000, decel: 1000, settle: 0.05 });
    expect(r.profile).toBe('triangle');
    expect(r.time).toBeCloseTo(0.25, 9);
  });
  it('加速度0は瞬時加速', () => {
    expect(motionTime({ stroke: 100, vmax: 200, accel: 0, decel: 0, settle: 0 }).time).toBeCloseTo(0.5, 9);
  });
  it('速度0は計算不可', () => {
    expect(motionTime({ stroke: 100, vmax: 0, accel: 1, decel: 1, settle: 0 }).profile).toBe('invalid');
  });
});

describe('calculate', () => {
  it('直列', () => {
    const r = calculate(
      project(
        [node('S', 'start'), node('A', 'action', 1), node('B', 'action', 2), node('E', 'end')],
        [edge('S', 'A'), edge('A', 'B'), edge('B', 'E')],
      ),
    );
    expect(r.ct).toBeCloseTo(3);
    expect(item(r, 'B').start).toBeCloseTo(1);
    expect(r.criticalNodeIds.has('A')).toBe(true);
  });

  it('並列分岐と合流・余裕時間', () => {
    const r = calculate(
      project(
        [node('S', 'start'), node('A', 'action', 1), node('B', 'action', 3), node('C', 'action', 0.5), node('E', 'end')],
        [edge('S', 'A'), edge('S', 'B'), edge('A', 'C'), edge('B', 'C'), edge('C', 'E')],
      ),
    );
    expect(item(r, 'C').start).toBeCloseTo(3);
    expect(r.ct).toBeCloseTo(3.5);
    expect(item(r, 'A').float).toBeCloseTo(2);
    expect(item(r, 'A').critical).toBe(false);
    expect(item(r, 'B').critical).toBe(true);
  });

  it('エレキ時間が加算される', () => {
    const p = project([node('S', 'start'), node('A', 'action', 1), node('E', 'end')], [edge('S', 'A'), edge('A', 'E')]);
    p.settings.elecDefaults = { pre: 0.06, post: 0.04 };
    p.nodes[1].timing.elecMode = 'default';
    const r = calculate(p);
    expect(r.ct).toBeCloseTo(1.1);
    expect(item(r, 'A').pre).toBeCloseTo(0.06);
    expect(item(r, 'A').post).toBeCloseTo(0.04);
  });

  it('条件分岐は選んだ出口だけ計算する', () => {
    const dec = node('D', 'decision', 0.1, { branches: ['OK', 'NG'], selectedBranch: 'NG' });
    const r = calculate(
      project(
        [node('S', 'start'), dec, node('ok', 'action', 1), node('ng', 'action', 5), node('E', 'end')],
        [edge('S', 'D'), edge('D', 'ok', 'OK'), edge('D', 'ng', 'NG'), edge('ok', 'E'), edge('ng', 'E')],
      ),
    );
    expect(r.ct).toBeCloseTo(5.1);
    expect(r.items.find((i) => i.key === 'ok')).toBeUndefined();
  });

  it('条件分岐でNG側が前に戻っても輪にならない', () => {
    const dec = node('D', 'decision', 0, { branches: ['OK', 'NG'], selectedBranch: 'OK' });
    const r = calculate(
      project(
        [node('S', 'start'), node('A', 'action', 1), dec, node('retry', 'action', 1), node('E', 'end')],
        [edge('S', 'A'), edge('A', 'D'), edge('D', 'E', 'OK'), edge('D', 'retry', 'NG'), edge('retry', 'A')],
      ),
    );
    expect(r.issues.filter((i) => i.level === 'error')).toHaveLength(0);
    expect(r.ct).toBeCloseTo(1);
  });

  it('ループ展開', () => {
    const r = calculate(
      project(
        [
          node('S', 'start'),
          node('L', 'loopStart', 0, { loopCount: 3 }),
          node('A', 'action', 1),
          node('B', 'action', 0.5),
          node('LE', 'loopEnd', 0, { loopStartId: 'L' }),
          node('E', 'end'),
        ],
        [edge('S', 'L'), edge('L', 'A'), edge('A', 'B'), edge('B', 'LE'), edge('LE', 'E')],
      ),
    );
    expect(r.ct).toBeCloseTo(4.5);
    expect(item(r, 'A@3').start).toBeCloseTo(3);
    expect(r.items.filter((i) => i.origId === 'A')).toHaveLength(3);
  });

  it('入れ子ループ', () => {
    const r = calculate(
      project(
        [
          node('S', 'start'),
          node('L1', 'loopStart', 0, { loopCount: 2 }),
          node('L2', 'loopStart', 0, { loopCount: 3 }),
          node('A', 'action', 1),
          node('L2E', 'loopEnd', 0, { loopStartId: 'L2' }),
          node('B', 'action', 0.5),
          node('L1E', 'loopEnd', 0, { loopStartId: 'L1' }),
          node('E', 'end'),
        ],
        [edge('S', 'L1'), edge('L1', 'L2'), edge('L2', 'A'), edge('A', 'L2E'), edge('L2E', 'B'), edge('B', 'L1E'), edge('L1E', 'E')],
      ),
    );
    // (3*1 + 0.5) * 2 = 7
    expect(r.ct).toBeCloseTo(7);
    expect(r.items.filter((i) => i.origId === 'A')).toHaveLength(6);
    expect(r.issues.filter((i) => i.level === 'error')).toHaveLength(0);
  });

  it('インターロック待ち（signal エッジ）', () => {
    // ユニットA: S→a1(1)→W(待ち)→a2(1)→E、ユニットB: S→b1(2.5)→(signal)→W
    const r = calculate(
      project(
        [node('S', 'start'), node('a1', 'action', 1), node('W', 'wait', 0), node('a2', 'action', 1), node('b1', 'action', 2.5), node('E', 'end')],
        [edge('S', 'a1'), edge('a1', 'W'), edge('W', 'a2'), edge('a2', 'E'), edge('S', 'b1'), edge('b1', 'W', undefined, 'signal')],
      ),
    );
    expect(item(r, 'a2').start).toBeCloseTo(2.5);
    expect(r.ct).toBeCloseTo(3.5);
  });

  it('輪の検出', () => {
    const r = calculate(
      project(
        [node('S', 'start'), node('A', 'action', 1), node('B', 'action', 1), node('E', 'end')],
        [edge('S', 'A'), edge('A', 'B'), edge('B', 'A'), edge('B', 'E')],
      ),
    );
    expect(r.issues.some((i) => i.level === 'error' && i.message.includes('輪'))).toBe(true);
  });

  it('リードタイム', () => {
    const r = calculate(
      project(
        [
          node('S', 'start'),
          node('in', 'marker', 0, { marker: 'in' }),
          node('A', 'action', 2),
          node('out', 'marker', 0, { marker: 'out' }),
          node('B', 'action', 1),
          node('E', 'end'),
        ],
        [edge('S', 'B'), edge('B', 'in'), edge('in', 'A'), edge('A', 'out'), edge('out', 'E')],
        3,
      ),
    );
    // CT=3, 投入1→排出3 → 2 + (3-1)*3 = 8
    expect(r.ct).toBeCloseTo(3);
    expect(r.lt).toBeCloseTo(8);
  });

  it('同じアクチュエーターの同時動作を警告', () => {
    const a = node('A', 'action', 1, { actuatorId: 'X' });
    const b = node('B', 'action', 1, { actuatorId: 'X' });
    const r = calculate(project([node('S', 'start'), a, b, node('E', 'end')], [edge('S', 'A'), edge('S', 'B'), edge('A', 'E'), edge('B', 'E')]));
    expect(r.issues.some((i) => i.message.includes('同時'))).toBe(true);
  });
});

describe('CT開始・CT終了マーカー', () => {
  const mk = (id: string, m: 'ctStart' | 'ctEnd') => node(id, 'marker', 0, { marker: m });

  it('CTはCT開始〜CT終了の間。前後の動作はクリティカルにしない', () => {
    // S → A(1) → [CT開始] → B(2) → C(1) → [CT終了] → D(0.5) → E
    const p = project(
      [node('S', 'start'), node('A', 'action', 1), mk('CS', 'ctStart'), node('B', 'action', 2), node('C', 'action', 1), mk('CE', 'ctEnd'), node('D', 'action', 0.5), node('E', 'end')],
      [edge('S', 'A'), edge('A', 'CS'), edge('CS', 'B'), edge('B', 'C'), edge('C', 'CE'), edge('CE', 'D'), edge('D', 'E')],
    );
    const r = calculate(p);
    expect(r.ctBasis).toBe('markers');
    expect(r.ctFrom).toBeCloseTo(1);
    expect(r.ctTo).toBeCloseTo(4);
    expect(r.ct).toBeCloseTo(3);
    expect(item(r, 'B').critical).toBe(true);
    expect(item(r, 'C').critical).toBe(true);
    expect(item(r, 'A').critical).toBe(false);
    expect(item(r, 'D').critical).toBe(false);
  });

  it('CT開始より前に始まり、CT終了を遅らせている並列の動作はクリティカル', () => {
    // S → A(1) → [CT開始] → B(2) → [CT終了] → E、S → P(4) → [CT終了]
    const p = project(
      [node('S', 'start'), node('A', 'action', 1), mk('CS', 'ctStart'), node('B', 'action', 2), node('P', 'action', 4), mk('CE', 'ctEnd'), node('E', 'end')],
      [edge('S', 'A'), edge('A', 'CS'), edge('CS', 'B'), edge('B', 'CE'), edge('S', 'P'), edge('P', 'CE'), edge('CE', 'E')],
    );
    const r = calculate(p);
    expect(r.ct).toBeCloseTo(3); // 4 − 1
    expect(item(r, 'P').critical).toBe(true);
    expect(item(r, 'B').critical).toBe(false);
    expect(item(r, 'B').float).toBeCloseTo(1);
  });

  it('片方しかなければ警告して START〜END で計算する', () => {
    const p = project([node('S', 'start'), mk('CS', 'ctStart'), node('A', 'action', 1), node('E', 'end')], [edge('S', 'CS'), edge('CS', 'A'), edge('A', 'E')]);
    const r = calculate(p);
    expect(r.ctBasis).toBe('end');
    expect(r.ct).toBeCloseTo(1);
    expect(r.issues.some((i) => i.message.includes('CT開始とCT終了'))).toBe(true);
  });
});
