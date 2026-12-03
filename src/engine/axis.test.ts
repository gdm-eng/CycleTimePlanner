import { describe, expect, it } from 'vitest';
import type { Actuator, FlowNode } from '../model/types';
import { defaultSettings, defaultTiming } from '../model/types';
import { normalizeProject } from '../model/normalize';
import { effectiveTiming, nodeDuration } from './duration';

const act = (fixed: number): Actuator => ({ id: 'a', name: 'X軸', kind: 'electric', timing: { ...defaultTiming('action'), fixed, elecMode: 'none' } });
const node = (useAxis: boolean, fixed = 0.2): FlowNode =>
  ({ id: 'n', kind: 'action', label: '', position: { x: 0, y: 0 }, actuatorId: 'a', useAxis, timing: { ...defaultTiming('action'), fixed, elecMode: 'none' } }) as FlowNode;

describe('軸の標準値', () => {
  it('useAxis なら軸の設定で計算し、そうでなければノードの設定', () => {
    const s = defaultSettings();
    expect(nodeDuration(node(true), s, act(0.7)).total).toBeCloseTo(0.7);
    expect(nodeDuration(node(false), s, act(0.7)).total).toBeCloseTo(0.2);
  });
  it('軸に設定がなければノードの設定を使う', () => {
    const a = { ...act(0.7), timing: undefined };
    expect(effectiveTiming(node(true), a).fixed).toBeCloseTo(0.2);
  });
  it('動作後の待ちはノードごとに足す', () => {
    const n = { ...node(true), dwell: 0.05 };
    expect(nodeDuration(n, defaultSettings(), act(0.7)).total).toBeCloseTo(0.75);
  });
  it('古いデータの軸には標準値が入る', () => {
    const p = normalizeProject({ actuators: [{ id: 'a', name: 'X', kind: 'servo' }], nodes: [], edges: [] });
    expect(p.actuators[0].timing?.mode).toBe('fixed');
  });
});
