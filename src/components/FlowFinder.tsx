import { Panel, useReactFlow } from '@xyflow/react';
import { useMemo, useState } from 'react';
import { nodeUnitId } from '../engine/units';
import type { FlowNode } from '../model/types';
import { useStore } from '../store/projectStore';
import { usePrefs } from '../store/uiPrefs';

/** フロー図の左上：ノードの検索とジャンプ、ユニットの強調 */
export function FlowFinder({
  query,
  setQuery,
  hits,
  focusUnit,
  setFocusUnit,
}: {
  query: string;
  setQuery: (q: string) => void;
  hits: FlowNode[];
  focusUnit: string | null;
  setFocusUnit: (id: string | null) => void;
}) {
  const rf = useReactFlow();
  const project = useStore((s) => s.project);
  const { select, setSelection } = useStore.getState();
  const [cur, setCur] = useState(0);
  const showCritical = usePrefs((s) => s.showCritical);
  const setPref = usePrefs((s) => s.setPref);

  const unitNodes = useMemo(
    () => (focusUnit === null ? [] : project.nodes.filter((n) => (nodeUnitId(n, project) ?? '') === focusUnit)),
    [project, focusUnit],
  );

  const jump = (i: number) => {
    if (!hits.length) return;
    const k = ((i % hits.length) + hits.length) % hits.length;
    setCur(k);
    const n = hits[k];
    const m = rf.getNode(n.id)?.measured;
    const zoom = Math.max(rf.getZoom(), 0.9);
    rf.setCenter(n.position.x + (m?.width ?? 160) / 2, n.position.y + (m?.height ?? 60) / 2, { zoom, duration: 300 });
    select(n.id);
  };

  const pickUnit = (v: string) => {
    const id = v === '*' ? null : v;
    setFocusUnit(id);
    if (id === null) return;
    const ns = project.nodes.filter((n) => (nodeUnitId(n, project) ?? '') === id);
    if (ns.length) void rf.fitView({ nodes: ns.map((n) => ({ id: n.id })), padding: 0.15, maxZoom: 1, duration: 300 });
  };

  return (
    <Panel position="top-left" className="flow-finder">
      <input
        type="search"
        placeholder="ノードを検索" title="名前・アクチュエーター名で探す。Enterで次へ、Shift+Enterで前へ"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCur(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') jump(e.shiftKey ? cur - 1 : cur + 1);
          if (e.key === 'Escape') setQuery('');
        }}
      />
      {query && (
        <>
          <span className="muted small">{hits.length ? `${cur >= 0 ? cur + 1 : '-'} / ${hits.length}件` : '0件'}</span>
          <button className="mini" disabled={!hits.length} title="前へ（Shift+Enter）" onClick={() => jump(cur - 1)}>↑</button>
          <button className="mini" disabled={!hits.length} title="次へ（Enter）" onClick={() => jump(cur + 1)}>↓</button>
          <button className="mini" disabled={!hits.length} title="見つかったノードをすべて選ぶ（まとめて編集できる）" onClick={() => setSelection(hits.map((n) => n.id))}>全部選択</button>
        </>
      )}
      <span className="sep" />
      <label className="muted small">ユニット</label>
      <select value={focusUnit ?? '*'} onChange={(e) => pickUnit(e.target.value)} title="選んだユニットのノードだけを濃く表示">
        <option value="*">すべて表示</option>
        {project.units.map((u) => (
          <option key={u.id} value={u.id}>{u.name}</option>
        ))}
        <option value="">ユニット未設定</option>
      </select>
      {focusUnit !== null && (
        <button className="mini" title="このユニットのノードをすべて選ぶ（まとめて編集できる）" onClick={() => setSelection(unitNodes.map((n) => n.id))}>
          {unitNodes.length}個を選択
        </button>
      )}
      <span className="sep" />
      <label className="small check" title="フロー図の矢印・ノードの枠をクリティカルパスで赤くする（タイムチャートは常に表示）">
        <input type="checkbox" checked={showCritical} onChange={(e) => setPref({ showCritical: e.target.checked })} /> クリティカルパス表示
      </label>
    </Panel>
  );
}
