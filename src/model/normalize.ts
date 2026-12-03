import type { ElecTimes, Project } from './types';
import { defaultTiming, emptyProject } from './types';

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
    actuators: (p.actuators ?? []).map((a) => ((a.kind as string) === 'servo' ? { ...a, kind: 'electric' as const } : a)),
    nodes: p.nodes.map((n) => {
      const t = defaultTiming(n.kind);
      return {
        ...n,
        timing: {
          ...t,
          ...n.timing,
          calc: { ...t.calc, ...n.timing?.calc },
          elec: normalizeElec(n.timing?.elec, t.elec),
        },
      };
    }),
    edges: (p.edges ?? []).map((e) => ({ ...e, kind: e.kind ?? 'flow' })),
    settings: { ...base.settings, ...p.settings, elecDefaults: normalizeElec(p.settings?.elecDefaults, base.settings.elecDefaults) },
  };
}
