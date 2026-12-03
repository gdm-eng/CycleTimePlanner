import type { Project } from '../model/types';
import { nodeDuration } from './duration';
import { buildGraph } from './expand';
import type { Issue } from './graph';
import { schedule, type ScheduledItem } from './schedule';

export interface CalcResult {
  items: ScheduledItem[];
  /** サイクルタイム */
  ct: number;
  /** リードタイム（投入・排出マーカーがなければ undefined） */
  lt?: number;
  ltDetail?: { inTime: number; outTime: number; stayCycles: number };
  criticalNodeIds: Set<string>;
  criticalEdgeIds: Set<string>;
  issues: Issue[];
}

export function calculate(project: Project): CalcResult {
  const { graph, issues } = buildGraph(project);

  for (const n of project.nodes) {
    const d = nodeDuration(n, project.settings);
    if (d.error) issues.push({ level: 'warn', message: `「${n.label}」: ${d.error}`, nodeId: n.id });
    if (n.kind === 'action' && !n.actuatorId) {
      issues.push({ level: 'warn', message: `「${n.label}」にアクチュエーターが割り当てられていません`, nodeId: n.id });
    }
  }

  const sched = schedule(graph, (k) => nodeDuration(graph.nodes.get(k)!.node, project.settings), issues);
  const items = sched.items;

  // CT: ENDノードの終了時刻。ENDがなければ全体の終了時刻
  const ends = items.filter((i) => i.kind === 'end');
  if (ends.length === 0 && project.nodes.length > 0) issues.push({ level: 'warn', message: 'ENDノードがありません。最後に終わる動作までをCTとしています' });
  const ct = ends.length ? Math.max(...ends.map((i) => i.end)) : sched.makespan;

  // LT
  let lt: number | undefined;
  let ltDetail: CalcResult['ltDetail'];
  const ins = items.filter((i) => i.marker === 'in');
  const outs = items.filter((i) => i.marker === 'out');
  if (ins.length && outs.length) {
    const inTime = Math.min(...ins.map((i) => i.start));
    const outTime = Math.max(...outs.map((i) => i.end));
    const stay = Math.max(1, Math.floor(project.settings.stayCycles || 1));
    lt = outTime - inTime + (stay - 1) * ct;
    ltDetail = { inTime, outTime, stayCycles: stay };
    if (outTime < inTime) issues.push({ level: 'warn', message: '排出が投入より先に起きています。滞在サイクル数を確認してください' });
  }

  // 同じアクチュエーターの動作が重なっていないか
  const byAct = new Map<string, ScheduledItem[]>();
  for (const i of items) {
    if (!i.actuatorId || i.end - i.start <= 0) continue;
    if (!byAct.has(i.actuatorId)) byAct.set(i.actuatorId, []);
    byAct.get(i.actuatorId)!.push(i);
  }
  for (const [aid, list] of byAct) {
    list.sort((a, b) => a.start - b.start);
    for (let k = 1; k < list.length; k++) {
      if (list[k].start < list[k - 1].end - 1e-7) {
        const name = project.actuators.find((a) => a.id === aid)?.name ?? aid;
        issues.push({
          level: 'warn',
          message: `${name}: 「${list[k - 1].label}」と「${list[k].label}」が同時に動いています`,
          nodeId: list[k].origId,
        });
      }
    }
  }

  const criticalNodeIds = new Set(items.filter((i) => i.critical).map((i) => i.origId));
  return { items, ct, lt, ltDetail, criticalNodeIds, criticalEdgeIds: sched.criticalEdgeIds, issues };
}
