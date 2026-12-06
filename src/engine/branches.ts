import type { FlowNode, Project } from '../model/types';
import { calculate, type CalcResult } from './calculate';

export interface BranchChoice {
  nodeId: string;
  label: string;
  branch: string;
}

export interface BranchScenario {
  /** 計算に入った条件分岐と、選んだ出口（通る順） */
  choices: BranchChoice[];
  ct: number;
  lt?: number;
  /** 今の「計算に使う経路」の組み合わせ */
  current: boolean;
}

/** 試す組み合わせの上限（分岐が多すぎるときは打ち切る） */
export const SCENARIO_LIMIT = 256;

const selectedOf = (n: FlowNode) => n.selectedBranch ?? n.branches?.[0] ?? '';

/** 分岐ノードの、矢印がつながっている出口 */
function connectedBranches(n: FlowNode, project: Project): string[] {
  const used = new Set(project.edges.filter((e) => e.source === n.id && e.kind === 'flow').map((e) => e.sourceHandle ?? ''));
  return (n.branches?.length ? n.branches : ['OK', 'NG']).filter((b) => used.has(b));
}

/** 計算に入った分岐と、その出口（通った順） */
function reachedChoices(project: Project, calc: CalcResult): BranchChoice[] {
  const nodes = new Map(project.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const out: BranchChoice[] = [];
  for (const it of [...calc.items].sort((a, b) => a.start - b.start)) {
    if (it.kind !== 'decision' || seen.has(it.origId)) continue;
    seen.add(it.origId);
    const n = nodes.get(it.origId)!;
    out.push({ nodeId: n.id, label: n.label, branch: selectedOf(n) });
  }
  return out;
}

const keyOf = (cs: BranchChoice[]) => cs.map((c) => `${c.nodeId}=${c.branch}`).join('|');

/** 出口を選び直したプロジェクト */
export function withChoices(project: Project, choices: Record<string, string>): Project {
  return { ...project, nodes: project.nodes.map((n) => (n.id in choices ? { ...n, selectedBranch: choices[n.id] } : n)) };
}

/**
 * 条件分岐の出口の組み合わせを全部試して、経路ごとのCT・LTを出す。
 * 選ばなかった出口の先にある分岐は計算に入らないので、同じ経路になる組み合わせはまとめる。
 */
export function branchScenarios(project: Project): { scenarios: BranchScenario[]; truncated: boolean } {
  const decisions = project.nodes
    .filter((n) => n.kind === 'decision')
    .map((n) => ({ n, opts: connectedBranches(n, project) }))
    .filter((d) => d.opts.length > 0);
  if (!decisions.some((d) => d.opts.length > 1)) return { scenarios: [], truncated: false };

  const curKey = keyOf(reachedChoices(project, calculate(project)));
  const byKey = new Map<string, BranchScenario>();
  let tried = 0;
  let truncated = false;
  const pick: Record<string, string> = {};
  const walk = (i: number) => {
    if (truncated) return;
    if (i === decisions.length) {
      if (tried++ >= SCENARIO_LIMIT) {
        truncated = true;
        return;
      }
      const p = withChoices(project, pick);
      const c = calculate(p);
      const choices = reachedChoices(p, c);
      const key = keyOf(choices);
      if (!byKey.has(key)) byKey.set(key, { choices, ct: c.ct, lt: c.lt, current: key === curKey });
      return;
    }
    for (const b of decisions[i].opts) {
      pick[decisions[i].n.id] = b;
      walk(i + 1);
    }
  };
  walk(0);
  return { scenarios: [...byKey.values()], truncated };
}
