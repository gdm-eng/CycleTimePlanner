import type { EdgeKind, Project } from '../model/types';
import { durationIn } from './duration';
import { buildGraph } from './expand';
import type { Issue } from './graph';
import { schedule, type ScheduledItem } from './schedule';

export interface CalcResult {
  items: ScheduledItem[];
  /** サイクルタイム（＝ctTo − ctFrom） */
  ct: number;
  /** CTを測る区間。CT開始・CT終了マーカーがなければ 0 〜 END */
  ctFrom: number;
  ctTo: number;
  /** CTをどこからどこまでで測ったか */
  ctBasis: 'markers' | 'end' | 'makespan';
  /** リードタイム（投入・排出マーカーがなければ undefined） */
  lt?: number;
  ltDetail?: { inTime: number; outTime: number; stayCycles: number };
  criticalNodeIds: Set<string>;
  criticalEdgeIds: Set<string>;
  issues: Issue[];
  /** 展開後のつながり（タイムチャートの矢印用） */
  links: { from: string; to: string; kind: EdgeKind }[];
}

export function calculate(project: Project): CalcResult {
  const { graph, issues } = buildGraph(project);

  for (const n of project.nodes) {
    const d = durationIn(n, project);
    if (d.error) issues.push({ level: 'warn', message: `「${n.label}」: ${d.error}`, nodeId: n.id });
    if (n.kind === 'action' && !n.actuatorId) {
      issues.push({ level: 'warn', message: `「${n.label}」にアクチュエーターが割り当てられていません`, nodeId: n.id });
    }
  }

  // CT開始・CT終了マーカー（ループ内なら最初の開始と最後の終了）
  const markerKeys = (m: 'ctStart' | 'ctEnd') =>
    [...graph.nodes.entries()].filter(([, n]) => n.node.kind === 'marker' && n.node.marker === m).map(([k]) => k);
  const fromKeys = markerKeys('ctStart');
  const toKeys = markerKeys('ctEnd');
  const placed = (m: 'ctStart' | 'ctEnd') => project.nodes.some((n) => n.kind === 'marker' && n.marker === m);
  let useMarkers = fromKeys.length > 0 && toKeys.length > 0;
  if (placed('ctStart') !== placed('ctEnd')) {
    issues.push({ level: 'warn', message: 'CT開始とCT終了は組で置いてください。今はSTART〜ENDでCTを計算しています' });
    useMarkers = false;
  }

  // 終点は一番遅い CT終了。前向き計算のあとでないと分からないので、いったん計算してから決め直す
  const durOf = (k: string) => durationIn(graph.nodes.get(k)!.node, project);
  let sched = schedule(graph, durOf, []);
  let range: { from?: string; to?: string } | undefined;
  if (useMarkers) {
    const at = new Map(sched.items.map((i) => [i.key, i]));
    const from = fromKeys.filter((k) => at.has(k)).sort((a, b) => at.get(a)!.start - at.get(b)!.start)[0];
    const to = toKeys.filter((k) => at.has(k)).sort((a, b) => at.get(b)!.end - at.get(a)!.end)[0];
    if (from && to) range = { from, to };
    else useMarkers = false;
  }
  sched = schedule(graph, durOf, issues, range);
  const items = sched.items;

  // CT: CT開始〜CT終了。マーカーがなければ ENDノードの終了時刻（ENDもなければ全体の終了時刻）
  const ends = items.filter((i) => i.kind === 'end');
  let ctFrom = 0;
  let ctTo: number;
  let ctBasis: CalcResult['ctBasis'];
  if (useMarkers && range) {
    ctFrom = items.find((i) => i.key === range!.from)!.start;
    ctTo = items.find((i) => i.key === range!.to)!.end;
    ctBasis = 'markers';
    if (ctTo < ctFrom) issues.push({ level: 'warn', message: 'CT終了がCT開始より先に来ています。マーカーの位置を確認してください' });
  } else {
    if (ends.length === 0 && project.nodes.length > 0) issues.push({ level: 'warn', message: 'ENDノードがありません。最後に終わる動作までをCTとしています' });
    ctTo = ends.length ? Math.max(...ends.map((i) => i.end)) : sched.makespan;
    ctBasis = ends.length ? 'end' : 'makespan';
  }
  const ct = Math.max(0, ctTo - ctFrom);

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
  const links = graph.edges.map((e) => ({ from: e.from, to: e.to, kind: e.kind }));
  return { items, ct, ctFrom, ctTo, ctBasis, lt, ltDetail, criticalNodeIds, criticalEdgeIds: sched.criticalEdgeIds, issues, links };
}
