import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useReactFlow,
  type Connection,
  type Edge,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { nodeDuration } from '../engine/duration';
import type { NodeKind } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { nodeTypes, type RFNode } from './nodes/FlowNodes';
import { registerFlowExporter } from '../io/exportImage';
import { usePrefs } from '../store/uiPrefs';

export const DND_TYPE = 'application/x-timechart-node';

/**
 * スナップ間隔。標準ノード（約160×60）の半分よりやや大きい。
 * ノードの左上ではなく「中心」を格子に合わせるので、幅の違うノード（START、投入など）も縦一列にそろう。
 */
export const GRID_X = 90;
export const GRID_Y = 35;
const DOT = 1.6;

/** 置いたばかりでまだ大きさが測れていないときの見込みの大きさ */
const EST_SIZE: Partial<Record<NodeKind, [number, number]>> = {
  start: [110, 30],
  end: [110, 30],
  marker: [90, 30],
  loopStart: [140, 32],
  loopEnd: [140, 46],
  decision: [160, 81],
  process: [160, 63],
};

/** 中心を格子に合わせた左上の座標 */
export function snapPosition(pos: { x: number; y: number }, w: number, h: number) {
  return {
    x: Math.round((pos.x + w / 2) / GRID_X) * GRID_X - w / 2,
    y: Math.round((pos.y + h / 2) / GRID_Y) * GRID_Y - h / 2,
  };
}

/** 中心を指定して置くときの左上の座標（格子に合わせる） */
export function placeAtCenter(kind: NodeKind, center: { x: number; y: number }) {
  const [w, h] = EST_SIZE[kind] ?? [160, 59];
  return snapPosition({ x: center.x - w / 2, y: center.y - h / 2 }, w, h);
}

export function FlowCanvas() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const { select, moveNodes, removeNodes, removeEdges, addEdge, addNode } = useStore.getState();
  const calc = useCalc();
  const rf = useReactFlow<RFNode, Edge>();

  const errorNodes = useMemo(() => new Set(calc.issues.filter((i) => i.level === 'error').map((i) => i.nodeId)), [calc]);

  // ストアのノード → React Flow のノード
  const derivedNodes = useMemo<RFNode[]>(() => {
    const acts = new Map(project.actuators.map((a) => [a.id, a]));
    return project.nodes.map((n) => {
      const d = nodeDuration(n, project.settings);
      const loops = calc.items.filter((i) => i.origId === n.id).length;
      const a = n.actuatorId ? acts.get(n.actuatorId) : undefined;
      return {
        id: n.id,
        type: n.kind,
        position: n.position,
        selected: n.id === selectedId,
        data: {
          node: n,
          timeText: fmtTime(d.total, project.settings.displayUnit) + (loops > 1 ? `  ×${loops}` : ''),
          dwellText: d.dwell > 0 ? fmtTime(d.dwell, project.settings.displayUnit) : undefined,
          critical: calc.criticalNodeIds.has(n.id),
          actuatorName: a?.name,
          actuatorColor: a?.color,
          hasError: errorNodes.has(n.id),
          pairLabel: n.kind === 'loopEnd' ? project.nodes.find((x) => x.id === n.loopStartId)?.label : undefined,
        },
      };
    });
  }, [project, calc, selectedId, errorNodes]);

  const derivedEdges = useMemo<Edge[]>(
    () =>
      project.edges.map((e) => {
        const crit = calc.criticalEdgeIds.has(e.id);
        const src = project.nodes.find((n) => n.id === e.source);
        const isBranch = src?.kind === 'decision' && e.sourceHandle;
        const unselectedBranch = isBranch && e.sourceHandle !== (src.selectedBranch ?? src.branches?.[0]);
        const color = crit ? '#dc2626' : e.kind === 'signal' ? '#7c3aed' : unselectedBranch ? '#cbd5e1' : '#64748b';
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? undefined,
          targetHandle: e.kind === 'signal' ? e.targetHandle ?? 'sig' : undefined,
          type: 'smoothstep',
          label: e.kind === 'signal' ? 'IL' : isBranch ? e.sourceHandle : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, color },
          style: {
            stroke: color,
            strokeWidth: crit ? 2.5 : 1.5,
            strokeDasharray: e.kind === 'signal' ? '6 4' : unselectedBranch ? '3 3' : undefined,
          },
          labelStyle: { fill: color, fontWeight: 600 },
          labelShowBg: true,
          labelBgStyle: { fill: '#ffffff' },
          labelBgPadding: [3, 1] as [number, number],
        };
      }),
    [project, calc],
  );

  // ドラッグ中は手元の状態だけ動かし、離したときにストアへ書く
  const [nodes, setNodes] = useState<RFNode[]>(derivedNodes);
  const [edges, setEdges] = useState<Edge[]>(derivedEdges);
  useEffect(() => setNodes(derivedNodes), [derivedNodes]);
  useEffect(() => setEdges((prev) => {
    const sel = new Set(prev.filter((e) => e.selected).map((e) => e.id));
    return derivedEdges.map((e) => (sel.has(e.id) ? { ...e, selected: true } : e));
  }), [derivedEdges]);

  const onNodesChange: OnNodesChange<RFNode> = useCallback(
    (changes) => {
      const moved = new Set(changes.getByType('position').filter((c) => c.position).map((c) => c.id));
      setNodes((ns) =>
        changes.applyTo(ns).map((n) => {
          if (!moved.has(n.id) || !n.measured?.width || !n.measured?.height) return n;
          return { ...n, position: snapPosition(n.position, n.measured.width, n.measured.height) };
        }),
      );
      const removed = changes.getByType('remove').map((c) => c.id);
      if (removed.length) removeNodes(removed);
      const sel = changes.getByType('select');
      const on = sel.find((c) => c.selected);
      if (on) select(on.id);
      else if (sel.length && sel.every((c) => !c.selected) && sel.some((c) => c.id === useStore.getState().selectedId)) select(null);
    },
    [removeNodes, select],
  );

  const onEdgesChange: OnEdgesChange<Edge> = useCallback(
    (changes) => {
      setEdges((es) => changes.applyTo(es));
      const removed = changes.getByType('remove').map((c) => c.id);
      if (removed.length) removeEdges(removed);
    },
    [removeEdges],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const signal = c.targetHandle === 'sig' || c.targetHandle === 'sig-r';
      addEdge({
        source: c.source,
        target: c.target,
        sourceHandle: c.sourceHandle ?? null,
        targetHandle: signal ? c.targetHandle : null,
        kind: signal ? 'signal' : 'flow',
      });
    },
    [addEdge],
  );

  const onDrop = useCallback(
    (ev: DragEvent) => {
      ev.preventDefault();
      const [kind, variant] = ev.dataTransfer.getData(DND_TYPE).split(':') as [NodeKind, string | undefined];
      if (!kind) return;
      const pos = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      addNode(kind, placeAtCenter(kind, pos), variant);
    },
    [rf, addNode],
  );

  useEffect(() => registerFlowExporter(() => rf.getNodes()), [rf]);

  // ファイルを開いたときは全体が見えるようにする
  const loadSeq = useStore((s) => s.loadSeq);
  useEffect(() => {
    if (loadSeq === 0) return;
    const t = setTimeout(() => rf.fitView({ padding: 0.1, maxZoom: 1, duration: 200 }), 50);
    return () => clearTimeout(t);
  }, [loadSeq, rf]);

  // ホイールズームの向きを逆にする（React Flow に渡す前に横取りして自前でズーム）
  const wrapRef = useRef<HTMLDivElement>(null);
  const invertWheelZoom = usePrefs((s) => s.invertWheelZoom);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !invertWheelZoom) return;
    const onWheel = (e: WheelEvent) => {
      // トラックパッドのピンチ（ctrl付き）とミニマップはそのまま
      if (e.ctrlKey || (e.target as Element).closest('.react-flow__minimap')) return;
      e.preventDefault();
      e.stopPropagation();
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002;
      const { x, y, zoom } = rf.getViewport();
      const next = Math.min(2, Math.max(0.05, zoom * Math.pow(2, e.deltaY * unit)));
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const k = next / zoom;
      rf.setViewport({ x: px - (px - x) * k, y: py - (py - y) * k, zoom: next });
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, { capture: true });
  }, [rf, invertWheelZoom]);

  return (
    <div ref={wrapRef} className="flow-wrap" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }} onDrop={onDrop}>
      <ReactFlow<RFNode, Edge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={(_, __, dragged) =>
          moveNodes(
            dragged.map((n) => ({
              id: n.id,
              position: n.measured?.width && n.measured?.height ? snapPosition(n.position, n.measured.width, n.measured.height) : n.position,
            })),
          )
        }
        onPaneClick={() => select(null)}
        deleteKeyCode={['Delete', 'Backspace']}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: 0.1 }}
        forceColorMode="light"
        minZoom={0.05}
        maxZoom={2}
        proOptions={{ hideAttribution: false }}
      >
        {/* 点がちょうどスナップ位置（ノードの中心が来る所）に並ぶようにずらす */}
        <Background variant={BackgroundVariant.Dots} gap={[GRID_X, GRID_Y]} size={DOT} offset={[DOT / 2 - GRID_X / 2, DOT / 2 - GRID_Y / 2]} />
        <Controls />
        <MiniMap pannable zoomable nodeColor={(n) => ((n.data as RFNode['data']).critical ? '#fca5a5' : '#cbd5e1')} />
      </ReactFlow>
    </div>
  );
}
