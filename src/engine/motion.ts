import type { MotionParams } from '../model/types';
import { G_MM_S2 } from '../model/types';

export interface MotionResult {
  time: number; // s（整定時間込み）
  profile: 'trapezoid' | 'triangle' | 'constant' | 'invalid';
  peakVelocity: number;
}

/**
 * 台形速度プロファイルで移動時間を求める。加速と減速は同じ加減速度（G）。
 * 加減速度が 0 以下の場合は「瞬時に加減速できる」とみなす。
 * 最高速度に届かない短い距離は三角形プロファイルになる。
 */
export function motionTime(p: MotionParams): MotionResult {
  const s = Math.abs(p.stroke);
  const v = p.vmax;
  const settle = Math.max(0, p.settle || 0);
  if (s === 0) return { time: settle, profile: 'constant', peakVelocity: 0 };
  if (!(v > 0)) return { time: NaN, profile: 'invalid', peakVelocity: 0 };

  const a = p.accel > 0 ? p.accel * G_MM_S2 : Infinity;
  const d = a;
  const sAcc = (v * v) / (2 * a);
  const sDec = (v * v) / (2 * d);

  if (a === Infinity && d === Infinity) {
    return { time: s / v + settle, profile: 'constant', peakVelocity: v };
  }

  if (s >= sAcc + sDec) {
    const t = v / a + v / d + (s - sAcc - sDec) / v;
    return { time: t + settle, profile: 'trapezoid', peakVelocity: v };
  }

  // 三角形: s = vp²/(2a) + vp²/(2d)  →  vp = sqrt(2 s a d / (a + d))
  let vp: number;
  if (a === Infinity) vp = Math.sqrt(2 * s * d);
  else if (d === Infinity) vp = Math.sqrt(2 * s * a);
  else vp = Math.sqrt((2 * s * a * d) / (a + d));
  const t = vp / a + vp / d;
  return { time: t + settle, profile: 'triangle', peakVelocity: vp };
}
