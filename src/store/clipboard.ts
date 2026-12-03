import type { FlowEdge, FlowNode } from '../model/types';
import { uid, useStore } from './projectStore';

/** コピーしたノードは localStorage に置く（別のファイルを開いても貼り付けられる） */
const KEY = 'timechart-tool:clipboard';

interface Clip {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** 同じものを続けて貼るたびに、さらにずらす */
let pasteCount = 0;

/** 1つしか置けないノード（START・END・マーカー）はコピーしない */
const copyable = (n: FlowNode) => n.kind !== 'start' && n.kind !== 'end' && n.kind !== 'marker';

/** 選んでいるノードと、その間の矢印をコピーする。コピーした数を返す */
export function copySelection(): number {
  const { project, selectedIds } = useStore.getState();
  const ids = new Set(selectedIds);
  const nodes = project.nodes.filter((n) => ids.has(n.id) && copyable(n));
  const keep = new Set(nodes.map((n) => n.id));
  const edges = project.edges.filter((e) => keep.has(e.source) && keep.has(e.target));
  if (!nodes.length) return 0;
  try {
    localStorage.setItem(KEY, JSON.stringify({ nodes, edges } satisfies Clip));
  } catch {
    return 0;
  }
  pasteCount = 0;
  return nodes.length;
}

export function hasClip(): boolean {
  return !!localStorage.getItem(KEY);
}

/** コピーしたノードを、少しずらして新しいIDで貼り付ける。貼り付けた数を返す */
export function pasteClip(offset = { x: 90, y: 70 }): number {
  let clip: Clip;
  try {
    clip = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return 0;
  }
  if (!clip?.nodes?.length) return 0;
  const { project, insertNodes } = useStore.getState();
  const actIds = new Set(project.actuators.map((a) => a.id));
  const unitIds = new Set(project.units.map((u) => u.id));
  pasteCount++;
  const dx = offset.x * pasteCount;
  const dy = offset.y * pasteCount;
  const idMap = new Map(clip.nodes.map((n) => [n.id, uid('n')]));

  const nodes = clip.nodes.map((n): FlowNode => {
    const c: FlowNode = structuredClone(n);
    c.id = idMap.get(n.id)!;
    c.position = { x: n.position.x + dx, y: n.position.y + dy };
    // 別のファイルから貼ったときに、無いアクチュエーター・ユニットは外す
    if (c.actuatorId && !actIds.has(c.actuatorId)) c.actuatorId = undefined;
    if (c.unitId && !unitIds.has(c.unitId)) c.unitId = undefined;
    // ループ終了は、一緒にコピーしたループ開始と組にする（なければ組なし）
    if (c.kind === 'loopEnd') c.loopStartId = c.loopStartId ? idMap.get(c.loopStartId) : undefined;
    return c;
  });
  const edges = clip.edges.map((e): FlowEdge => ({ ...e, id: uid('e'), source: idMap.get(e.source)!, target: idMap.get(e.target)! }));
  insertNodes(nodes, edges);
  return nodes.length;
}
