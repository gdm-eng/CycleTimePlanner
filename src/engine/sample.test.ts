import { describe, expect, it } from 'vitest';
import sample from '../../samples/pick-and-place.json';
import { normalizeProject as normalizeProjectData } from '../model/normalize';
import { calculate } from './calculate';

describe('サンプル', () => {
  it('エラーなく計算でき、撮像は3回展開される', () => {
    const r = calculate(normalizeProjectData(sample));
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(r.items.filter((i) => i.origId === 'n6')).toHaveLength(3);
    expect(r.items.find((i) => i.origId === 'ng1')).toBeUndefined();
    expect(r.ct).toBeGreaterThan(0);
    expect(r.lt).toBeGreaterThan(0);
    // 供給後退は Z上昇（取出し）の完了を待つ
    const zUp = r.items.find((i) => i.origId === 'n4')!;
    const back = r.items.find((i) => i.origId === 'n13')!;
    expect(back.start).toBeGreaterThanOrEqual(zUp.end - 1e-9);
  });
});
