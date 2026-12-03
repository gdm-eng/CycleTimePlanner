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
      setNodes((ns) => changes.applyTo(ns));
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
      const kind = ev.dataTransfer.getData(DND_TYPE) as NodeKind;
      if (!kind) return;
      const pos = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      addNode(kind, { x: pos.x - 80, y: pos.y - 25 });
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
        onNodeDragStop={(_, __, dragged) => moveNodes(dragged.map((n) => ({ id: n.id, position: n.position })))}
        onPaneClick={() => select(null)}
        deleteKeyCode={['Delete', 'Backspace']}
        snapToGrid
        snapGrid={[10, 10]}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: 0.1 }}
        forceColorMode="light"
        minZoom={0.05}
        maxZoom={2}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} />
        <Controls />
        <MiniMap pannable zoomable nodeColor={(n) => ((n.data as RFNode['data']).critical ? '#fca5a5' : '#cbd5e1')} />
      </ReactFlow>
    </div>
  );
}
