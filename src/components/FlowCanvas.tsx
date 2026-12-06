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
import { durationIn, effectiveTiming } from '../engine/duration';
import type { NodeKind } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { nodeTypes, type RFNode } from './nodes/FlowNodes';
import { edgeTypes } from './edges/DownStepEdge';
import { registerFlowExporter } from '../io/exportImage';
import { usePrefs } from '../store/uiPrefs';
import { unitFocusKey } from '../engine/units';
import { FlowFinder } from './FlowFinder';
import { proximityCandidate, type Box, type ConnectCandidate } from '../engine/connect';

/** ノードを近づけてつなぐ距離（中心どうし、フロー座標） */
const PROXIMITY = 130;
/** 選んでいる矢印の色 */
const SELECT_COLOR = '#0ea5e9';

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
  const selectedIds = useStore((s) => s.selectedIds);
  // 検索とユニットの強調（表示だけ。保存しない）
  const [query, setQuery] = useState('');
  const [focusUnit, setFocusUnit] = useState<string | null>(null);
  const showCritical = usePrefs((s) => s.showCritical);
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const actName = new Map(project.actuators.map((a) => [a.id, a.name.toLowerCase()]));
    return project.nodes
      .filter((n) => n.label.toLowerCase().includes(q) || (n.actuatorId && actName.get(n.actuatorId)?.includes(q)))
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  }, [project, query]);
  const { select, setSelection, moveNodes, removeNodes, removeEdges, addEdge, addNode } = useStore.getState();
  const calc = useCalc();
  const rf = useReactFlow<RFNode, Edge>();

  const errorNodes = useMemo(() => new Set(calc.issues.filter((i) => i.level === 'error').map((i) => i.nodeId)), [calc]);

  // ストアのノード → React Flow のノード
  const derivedNodes = useMemo<RFNode[]>(() => {
    const acts = new Map(project.actuators.map((a) => [a.id, a]));
    const sel = new Set(selectedIds);
    const hitSet = new Set(hits.map((n) => n.id));
    return project.nodes.map((n) => {
      const d = durationIn(n, project);
      const loops = calc.items.filter((i) => i.origId === n.id).length;
      const a = n.actuatorId ? acts.get(n.actuatorId) : undefined;
      return {
        id: n.id,
        type: n.kind,
        position: n.position,
        selected: sel.has(n.id),
        data: {
          node: n,
          timeText: fmtTime(d.total, project.settings.displayUnit) + (loops > 1 ? `  ×${loops}` : ''),
          axisMode: n.kind === 'action' && effectiveTiming(n, a) !== n.timing,
          calcMode: n.kind === 'action' && effectiveTiming(n, a).mode === 'calc',
          dwellText: d.dwell > 0 ? fmtTime(d.dwell, project.settings.displayUnit) : undefined,
          critical: showCritical && calc.criticalNodeIds.has(n.id),
          dim: focusUnit !== null && unitFocusKey(n, project) !== focusUnit,
          hit: hitSet.has(n.id),
          actuatorName: a?.name,
          actuatorColor: a?.color,
          hasError: errorNodes.has(n.id),
          pairLabel: n.kind === 'loopEnd' ? project.nodes.find((x) => x.id === n.loopStartId)?.label : undefined,
        },
      };
    });
  }, [project, calc, selectedIds, errorNodes, hits, focusUnit, showCritical]);

  const derivedEdges = useMemo<Edge[]>(() => {
    const inFocus = (id: string) => {
      const n = project.nodes.find((x) => x.id === id);
      return !!n && unitFocusKey(n, project) === focusUnit;
    };
    return project.edges.map((e) => {
        const crit = showCritical && calc.criticalEdgeIds.has(e.id);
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
          type: 'down',
          label: e.kind === 'signal' ? 'IL' : isBranch ? e.sourceHandle : undefined,
          markerEnd: { type: MarkerType.ArrowClosed, color },
          style: {
            opacity: focusUnit !== null && !inFocus(e.source) && !inFocus(e.target) ? 0.15 : 1,
            stroke: color,
            strokeWidth: crit ? 2.5 : 1.5,
            strokeDasharray: e.kind === 'signal' ? '6 4' : unselectedBranch ? '3 3' : undefined,
          },
          labelStyle: { fill: color, fontWeight: 600 },
          labelShowBg: true,
          labelBgStyle: { fill: '#ffffff' },
          labelBgPadding: [3, 1] as [number, number],
        };
      });
  }, [project, calc, focusUnit, showCritical],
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
    },
    [removeNodes],
  );

  // 選択は React Flow 側（クリック・Ctrl+クリック・Shift+ドラッグの範囲選択）からストアへ
  const onSelectionChange = useCallback(({ nodes: ns }: { nodes: RFNode[] }) => setSelection(ns.map((n) => n.id)), [setSelection]);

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

  // ── 近づけてつなぐ ──
  const [tempEdge, setTempEdge] = useState<ConnectCandidate | null>(null);
  const boxesNow = useCallback(() => {
    const m = new Map<string, Box>();
    for (const n of rf.getNodes()) m.set(n.id, { x: n.position.x, y: n.position.y, w: n.measured?.width ?? 160, h: n.measured?.height ?? 59 });
    return m;
  }, [rf]);
  const onNodeDrag = useCallback(
    (_: unknown, node: RFNode, dragged: RFNode[]) => {
      const p = useStore.getState().project;
      if (dragged.length !== 1) {
        setTempEdge(null);
        return;
      }
      const boxes = boxesNow();
      boxes.set(node.id, { x: node.position.x, y: node.position.y, w: node.measured?.width ?? 160, h: node.measured?.height ?? 59 });
      setTempEdge(proximityCandidate(p, node.id, boxes, PROXIMITY));
    },
    [boxesNow],
  );

  const onNodeDragStop = useCallback(
    (_: unknown, __: RFNode, dragged: RFNode[]) => {
      const moves = dragged.map((n) => ({
        id: n.id,
        position: n.measured?.width && n.measured?.height ? snapPosition(n.position, n.measured.width, n.measured.height) : n.position,
      }));
      moveNodes(moves);
      if (tempEdge) addEdge({ source: tempEdge.source, target: tempEdge.target, sourceHandle: tempEdge.sourceHandle, targetHandle: null, kind: 'flow' });
      setTempEdge(null);
    },
    [tempEdge, moveNodes, addEdge],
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

  // 表示用の矢印：選んでいる矢印は水色にして手前に描き（縁の光は styles.css）、近づけたときの下書きの矢印を足す
  const shownEdges = useMemo<Edge[]>(() => {
    let es = edges.map((e) =>
      e.selected
        ? {
            ...e,
            zIndex: 1000,
            style: { ...e.style, stroke: SELECT_COLOR, opacity: 1 },
            markerEnd: { type: MarkerType.ArrowClosed, color: SELECT_COLOR },
            labelStyle: { ...e.labelStyle, fill: SELECT_COLOR },
          }
        : e,
    );
    if (tempEdge)
      es = [
        ...es,
        {
          id: '__proximity',
          source: tempEdge.source,
          target: tempEdge.target,
          sourceHandle: tempEdge.sourceHandle ?? undefined,
          type: 'down',
          selectable: false,
          style: { stroke: '#2563eb', strokeWidth: 2, strokeDasharray: '6 4' },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#2563eb' },
        },
      ];
    return es;
  }, [edges, tempEdge]);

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
        edges={shownEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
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
        <FlowFinder query={query} setQuery={setQuery} hits={hits} focusUnit={focusUnit} setFocusUnit={setFocusUnit} />
        <MiniMap pannable zoomable nodeColor={(n) => ((n.data as RFNode['data']).critical ? '#fca5a5' : '#cbd5e1')} />
      </ReactFlow>
    </div>
  );
}
