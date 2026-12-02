import { calculate, type CalcResult } from '../engine/calculate';
import type { Project } from '../model/types';
import { useStore } from './projectStore';

let cache: { project: Project; result: CalcResult } | null = null;

/** 計算結果（プロジェクトが変わったときだけ再計算し、全画面で共有する） */
export function getCalc(project: Project): CalcResult {
  if (cache?.project !== project) cache = { project, result: calculate(project) };
  return cache.result;
}

export function useCalc(): CalcResult {
  const project = useStore((s) => s.project);
  return getCalc(project);
}

export function fmtTime(sec: number | undefined, unit: 's' | 'ms', digits?: number): string {
  if (sec === undefined || !Number.isFinite(sec)) return '—';
  if (unit === 'ms') return `${(sec * 1000).toFixed(digits ?? 0)} ms`;
  return `${sec.toFixed(digits ?? 3)} s`;
}
