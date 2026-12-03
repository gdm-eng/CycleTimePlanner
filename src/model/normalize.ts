import type { ElecTimes, MotionParams, Project } from './types';
import { defaultTiming, emptyProject, G_MM_S2 } from './types';

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/**
 * エレキ時間を「動作前／動作後」の2項目にそろえる。
 * 古い形式（通信・スキャン・バルブ・その他・センサー）は合計して引き継ぐ。
 */
export function normalizeElec(raw: unknown, fallback: ElecTimes): ElecTimes {
  const e = (raw ?? {}) as Record<string, unknown>;
  const isOld = ['comm', 'scan', 'valve', 'sensor', 'other'].some((k) => k in e);
  if (isOld && !('pre' in e)) {
    return { pre: num(e.comm) + num(e.scan) + num(e.valve) + num(e.other), post: num(e.sensor) };
  }
  return { pre: 'pre' in e ? num(e.pre) : fallback.pre, post: 'post' in e ? num(e.post) : fallback.post };
}

/**
 * 移動の条件をそろえる。古い形式（加速度・減速度を mm/s² で別々に持つ）は、
 * 遅いほうの値を G に直して加減速度として引き継ぐ。
 */
export function normalizeMotion(raw: unknown, fallback: MotionParams): MotionParams {
  const c = { ...fallback, ...((raw ?? {}) as Partial<MotionParams>) } as MotionParams & { decel?: number };
  if (c.decel !== undefined) {
    const vals = [c.accel, c.decel].filter((x) => typeof x === 'number' && x > 0);
    const mm = vals.length ? Math.min(...vals) : 0;
    const { decel: _, ...rest } = c;
    return { ...rest, accel: Math.round((mm / G_MM_S2) * 10000) / 10000 };
  }
  return c;
}

/** 読み込んだデータの欠けている項目を補う */
export function normalizeProject(raw: unknown): Project {
  const p = raw as Partial<Project>;
  const base = emptyProject();
  if (!p || !Array.isArray(p.nodes)) throw new Error('プロジェクトファイルの形式が正しくありません');
  return {
    version: 1,
    name: p.name ?? base.name,
    units: p.units ?? [],
    // 以前の「サーボ」は「電動シリンダー」に引き継ぐ
    actuators: (p.actuators ?? []).map((a) => {
      const t = defaultTiming('action');
      return {
        ...a,
        kind: (a.kind as string) === 'servo' ? ('electric' as const) : a.kind,
        timing: { ...t, ...a.timing, calc: normalizeMotion(a.timing?.calc, t.calc), elec: normalizeElec(a.timing?.elec, t.elec) },
      };
    }),
    nodes: p.nodes.map((n) => {
      const t = defaultTiming(n.kind);
      return {
        ...n,
        timing: {
          ...t,
          ...n.timing,
          calc: normalizeMotion(n.timing?.calc, t.calc),
          elec: normalizeElec(n.timing?.elec, t.elec),
        },
      };
    }),
    edges: (p.edges ?? []).map((e) => ({ ...e, kind: e.kind ?? 'flow' })),
    settings: { ...base.settings, ...p.settings, elecDefaults: normalizeElec(p.settings?.elecDefaults, base.settings.elecDefaults) },
  };
}
