import { ReactFlowProvider } from '@xyflow/react';
import { useEffect, useState } from 'react';
import { FlowCanvas } from './components/FlowCanvas';
import { NodePalette } from './components/NodePalette';
import { NodeTable } from './components/NodeTable';
import { PropertyPanel } from './components/PropertyPanel';
import { TimeChart } from './components/TimeChart';
import { UnitConfig } from './components/UnitConfig';
import { Toolbar } from './components/Toolbar';
import { copySelection, pasteClip } from './store/clipboard';
import { redo, undo, useStore } from './store/projectStore';

export default function App() {
  const [tab, setTab] = useState<'units' | 'table' | 'chart'>('chart');
  const [bottomH, setBottomH] = useState(() => Math.max(120, Math.min(340, Math.round(window.innerHeight * 0.38))));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      if (t.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'c') {
        if (copySelection()) e.preventDefault();
      } else if (mod && k === 'v') {
        if (pasteClip()) e.preventDefault();
      } else if (mod && k === 'd') {
        // 複製＝コピーしてすぐ貼り付け
        e.preventDefault();
        if (copySelection()) pasteClip();
      } else if (mod && k === 'a') {
        e.preventDefault();
        const s = useStore.getState();
        s.setSelection(s.project.nodes.map((n) => n.id));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = bottomH;
    const move = (ev: MouseEvent) => setBottomH(Math.min(window.innerHeight - 200, Math.max(120, h0 - (ev.clientY - y0))));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <ReactFlowProvider>
      <div className="app" style={{ gridTemplateRows: `auto 1fr 6px ${bottomH}px` }}>
        <Toolbar />
        <div className="main">
          <aside className="left">
            <NodePalette />
          </aside>
          <section className="center">
            <FlowCanvas />
          </section>
          <aside className="right">
            <PropertyPanel />
          </aside>
        </div>
        <div className="splitter" onMouseDown={startResize} title="ドラッグで高さを変更" />
        <div className="bottom">
          <div className="tabs">
            <button className={tab === 'units' ? 'on' : ''} onClick={() => setTab('units')}>ユニット構成</button>
            <button className={tab === 'table' ? 'on' : ''} onClick={() => setTab('table')}>動作一覧表</button>
            <button className={tab === 'chart' ? 'on' : ''} onClick={() => setTab('chart')}>タイムチャート</button>
          </div>
          <div className="tab-body">{tab === 'units' ? <UnitConfig /> : tab === 'table' ? <NodeTable /> : <TimeChart />}</div>
        </div>
      </div>
    </ReactFlowProvider>
  );
}
