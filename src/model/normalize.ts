import type { Project } from './types';
import { defaultTiming, emptyProject } from './types';

/** 読み込んだデータの欠けている項目を補う */
export function normalizeProject(raw: unknown): Project {
  const p = raw as Partial<Project>;
  const base = emptyProject();
  if (!p || !Array.isArray(p.nodes)) throw new Error('プロジェクトファイルの形式が正しくありません');
  return {
    version: 1,
    name: p.name ?? base.name,
    units: p.units ?? [],
    actuators: p.actuators ?? [],
    nodes: p.nodes.map((n) => {
      const t = defaultTiming(n.kind);
      return {
        ...n,
        timing: {
          ...t,
          ...n.timing,
          calc: { ...t.calc, ...n.timing?.calc },
          elec: { ...t.elec, ...n.timing?.elec },
        },
      };
    }),
    edges: (p.edges ?? []).map((e) => ({ ...e, kind: e.kind ?? 'flow' })),
    settings: { ...base.settings, ...p.settings, elecDefaults: { ...base.settings.elecDefaults, ...p.settings?.elecDefaults } },
  };
}
