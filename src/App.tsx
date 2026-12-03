import { ReactFlowProvider } from '@xyflow/react';
import { useEffect, useRef, useState } from 'react';
import { FlowCanvas } from './components/FlowCanvas';
import { NodePalette } from './components/NodePalette';
import { NodeTable } from './components/NodeTable';
import { PropertyPanel } from './components/PropertyPanel';
import { TimeChart } from './components/TimeChart';
import { UnitConfig } from './components/UnitConfig';
import { Toolbar } from './components/Toolbar';
import { copySelection, pasteClip } from './store/clipboard';
import { redo, undo, useStore } from './store/projectStore';
import { usePrefs } from './store/uiPrefs';

/** 下パネルの開閉 */
const toggleBottom = () => usePrefs.getState().setPref({ bottomCollapsed: !usePrefs.getState().bottomCollapsed });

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

  const collapsed = usePrefs((s) => s.bottomCollapsed);
  const setPref = usePrefs((s) => s.setPref);
  // たたんでいるときにタブを押すと開く。開いているときに今のタブを押すとたたむ
  const pickTab = (t: typeof tab) => {
    if (collapsed) setPref({ bottomCollapsed: false });
    else if (t === tab) setPref({ bottomCollapsed: true });
    setTab(t);
  };

  const bottomRef = useRef<HTMLDivElement>(null);
  // 今見えている高さからそのまま動かす。タブ列より少し低くするとたたみ、上げると開く
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = bottomRef.current?.getBoundingClientRect().height ?? bottomH;
    const tabsH = bottomRef.current?.querySelector('.tabs')?.getBoundingClientRect().height ?? 32;
    const closeBelow = tabsH + 8;
    // ドラッグでたたんだときは、次に開く高さを元の高さに戻しておく
    const openH = bottomH;
    const move = (ev: MouseEvent) => {
      const h = Math.min(window.innerHeight - 200, h0 - (ev.clientY - y0));
      const isCollapsed = usePrefs.getState().bottomCollapsed;
      if (h < closeBelow) {
        if (!isCollapsed) setPref({ bottomCollapsed: true });
        setBottomH(openH);
        return;
      }
      if (isCollapsed) setPref({ bottomCollapsed: false });
      setBottomH(h);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <ReactFlowProvider>
      <div className="app" style={{ gridTemplateRows: collapsed ? 'auto 1fr 6px auto' : `auto 1fr 6px ${bottomH}px` }}>
        <Toolbar />
        <div className="main">
          <aside className="left">
            <NodePalette />
          </aside>
          <section className="center">
            <FlowCanvas />
            {/* フローを描いているときマウスは真ん中あたりにあるので、開閉ボタンはフロー図の下端の真ん中に置く */}
            <button className="panel-toggle" onClick={toggleBottom} title={collapsed ? '下パネルを開く' : '下パネルをたたむ'}>
              {collapsed ? '▴ 下パネルを開く' : '▾ 下パネルをたたむ'}
            </button>
          </section>
          <aside className="right">
            <PropertyPanel />
          </aside>
        </div>
        <div className="splitter" onMouseDown={startResize} onDoubleClick={toggleBottom} title="ドラッグで高さを変更、ダブルクリックで開閉" />
        <div className="bottom" ref={bottomRef}>
          <div className={`tabs ${collapsed ? 'is-collapsed' : ''}`}>
            <button className={tab === 'units' ? 'on' : ''} onClick={() => pickTab('units')}>ユニット構成</button>
            <button className={tab === 'table' ? 'on' : ''} onClick={() => pickTab('table')}>動作一覧表</button>
            <button className={tab === 'chart' ? 'on' : ''} onClick={() => pickTab('chart')}>タイムチャート</button>
          </div>
          {!collapsed && <div className="tab-body">{tab === 'units' ? <UnitConfig /> : tab === 'table' ? <NodeTable /> : <TimeChart />}</div>}
        </div>
      </div>
    </ReactFlowProvider>
  );
}
