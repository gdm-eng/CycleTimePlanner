import { describe, expect, it } from 'vitest';
import sample from '../../samples/pick-and-place.json';
import { normalizeProject as normalizeProjectData } from '../model/normalize';
import { calculate } from './calculate';
import { unitStats } from './units';

describe('サンプル', () => {
  it('エラーなく計算でき、撮像は3回展開される', () => {
    const r = calculate(normalizeProjectData(sample));
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(r.items.filter((i) => i.origId === 'n6')).toHaveLength(3);
    expect(r.items.find((i) => i.origId === 'ng1')).toBeUndefined();
    expect(r.ct).toBeGreaterThan(0);
    // CTはCT開始（STARTの直後）〜CT終了（ENDの直前）で測る
    expect(r.ctBasis).toBe('markers');
    expect(r.ctFrom).toBe(0);
    expect(r.ctTo).toBeCloseTo(r.items.find((i) => i.kind === 'end')!.end);
    expect(r.lt).toBeGreaterThan(0);
    // 供給後退は Z上昇（取出し）の完了を待つ
    const zUp = r.items.find((i) => i.origId === 'n4')!;
    const back = r.items.find((i) => i.origId === 'n13')!;
    expect(back.start).toBeGreaterThanOrEqual(zUp.end - 1e-9);
    // 供給側の一本道（取出し完了待ち→供給後退→次ワーク搬入）は、全余裕は同じだが、点線（自由余裕）は最後だけ
    const w1 = r.items.find((i) => i.origId === 'w1')!;
    const conv = r.items.find((i) => i.origId === 'n14')!;
    expect(w1.float).toBeCloseTo(conv.float);
    expect(w1.float).toBeGreaterThan(0);
    expect(w1.freeFloat).toBeCloseTo(0);
    expect(back.freeFloat).toBeCloseTo(0);
    expect(conv.freeFloat).toBeCloseTo(conv.float);
  });

  it('3ユニットすべてに割り当て済みで、稼働率は0〜100%', () => {
    const p = normalizeProjectData(sample);
    const s = unitStats(p, calculate(p));
    expect(s.map((u) => u.name)).toEqual(['供給ユニット', '移載ユニット', '検査ユニット']);
    for (const u of s) {
      expect(u.rate).toBeGreaterThan(0);
      expect(u.rate).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});
