import { useMemo, useRef, useState } from 'react';
import { branchScenarios, SCENARIO_LIMIT } from '../engine/branches';
import { useStore as useZustand } from 'zustand';
import { emptyProject } from '../model/types';
import { clearHistory, redo, undo, useStore, normalizeProject } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { readProjectFile, saveProjectJson } from '../io/jsonFile';
import { exportChartPng, exportFlowPng, exportPdf } from '../io/exportImage';
import { exportCsv, exportExcel } from '../io/exportExcel';
import sample from '../../samples/pick-and-place.json';

export function Toolbar() {
  const project = useStore((s) => s.project);
  const { loadProject, select, editNodes } = useStore.getState();
  const calc = useCalc();
  const fileRef = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<'export' | 'issues' | 'paths' | null>(null);
  const canUndo = useZustand(useStore.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useZustand(useStore.temporal, (s) => s.futureStates.length > 0);
  const unit = project.settings.displayUnit;
  const errors = calc.issues.filter((i) => i.level === 'error').length;
  // 出口が2つ以上つながった条件分岐があれば、CTから経路ごとのCTを開ける
  const hasBranches = project.nodes.some(
    (n) => n.kind === 'decision' && new Set(project.edges.filter((e) => e.source === n.id && e.kind === 'flow').map((e) => e.sourceHandle)).size > 1,
  );
  const paths = useMemo(() => (menu === 'paths' ? branchScenarios(project) : null), [menu, project]);
  const maxCt = paths?.scenarios.length ? Math.max(...paths.scenarios.map((s) => s.ct)) : 0;

  const load = (p: typeof project) => {
    loadProject(p);
    clearHistory();
  };
  const run = async (fn: () => unknown) => {
    setMenu(null);
    try {
      await fn();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <header className="toolbar">
      <div className="brand">⏱ CycleTimePlanner</div>
      <div className="group">
        <button onClick={() => confirm('今の内容を破棄して新規作成しますか？（保存していない変更は失われます）') && load(emptyProject())}>新規</button>
        <button onClick={() => fileRef.current?.click()}>開く</button>
        <button onClick={() => saveProjectJson(project)}>保存</button>
        <button onClick={() => confirm('サンプルを開きますか？（今の内容は置き換わります）') && load(normalizeProject(sample))}>サンプル</button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) await run(async () => load(await readProjectFile(f)));
          }}
        />
      </div>
      <div className="group">
        <button disabled={!canUndo} onClick={undo} title="元に戻す (Ctrl+Z)">↶</button>
        <button disabled={!canRedo} onClick={redo} title="やり直す (Ctrl+Y)">↷</button>
      </div>
      <div className="group rel">
        <button onClick={() => setMenu(menu === 'export' ? null : 'export')}>出力 ▾</button>
        {menu === 'export' && (
          <div className="menu">
            <button onClick={() => run(() => exportChartPng(project.name))}>タイムチャート画像 (PNG)</button>
            <button onClick={() => run(() => exportFlowPng(project.name))}>フロー図画像 (PNG)</button>
            <button onClick={() => run(() => exportPdf(project.name))}>PDF（タイムチャート＋フロー図）</button>
            <button onClick={() => run(() => exportExcel(project, calc))}>Excel（サマリ・時刻表・動作設定）</button>
            <button onClick={() => run(() => exportCsv(project, calc))}>CSV（時刻表）</button>
          </div>
        )}
      </div>

      <div className="spacer" />

      <div className="group rel">
        <button
          className={`issues ${errors ? 'has-err' : calc.issues.length ? 'has-warn' : 'ok'}`}
          onClick={() => setMenu(menu === 'issues' ? null : 'issues')}
        >
          {errors ? `⛔ エラー ${errors}` : calc.issues.length ? `⚠ 注意 ${calc.issues.length}` : '✓ 問題なし'}
        </button>
        {menu === 'issues' && calc.issues.length > 0 && (
          <div className="menu right wide">
            {calc.issues.map((i, k) => (
              <button key={k} className={i.level} onClick={() => { if (i.nodeId) select(i.nodeId); setMenu(null); }}>
                {i.level === 'error' ? '⛔' : '⚠'} {i.message}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="rel">
        <div
          className={`metric ${hasBranches ? 'clickable' : ''}`}
          onClick={() => hasBranches && setMenu(menu === 'paths' ? null : 'paths')}
          title={
            (calc.ctBasis === 'markers' ? `CT開始 ${fmtTime(calc.ctFrom, unit)} → CT終了 ${fmtTime(calc.ctTo, unit)}` : 'START〜END。CT開始・CT終了マーカーを置くと、その間をCTにします') +
            (hasBranches ? '\nクリックで、条件分岐の経路ごとのCTを表示' : '')
          }
        >
          <span>サイクルタイム{hasBranches ? ' ▾' : ''}</span>
          <b className="ct">{fmtTime(calc.ct, unit)}</b>
        </div>
        {menu === 'paths' && paths && (
          <div className="menu right paths">
            <div className="paths-head">経路ごとのCT（クリックでその経路を表示）</div>
            <table>
              <thead>
                <tr><th></th><th>経路</th><th>CT</th><th>LT</th></tr>
              </thead>
              <tbody>
                {paths.scenarios.map((s, k) => (
                  <tr
                    key={k}
                    className={s.current ? 'cur' : ''}
                    onClick={() => {
                      const pick = new Map(s.choices.map((c) => [c.nodeId, c.branch]));
                      editNodes([...pick.keys()], (n) => void (n.selectedBranch = pick.get(n.id)));
                      setMenu(null);
                    }}
                  >
                    <td>{s.current ? '●' : ''}</td>
                    <td>{s.choices.map((c) => `${c.label}=${c.branch}`).join('、')}</td>
                    <td className={`num ${s.ct >= maxCt - 1e-9 && paths.scenarios.length > 1 ? 'max' : ''}`}>{fmtTime(s.ct, unit)}</td>
                    <td className="num">{fmtTime(s.lt, unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {paths.truncated && <div className="paths-note">組み合わせが多いので、最初の {SCENARIO_LIMIT} 通りだけ計算しました。</div>}
          </div>
        )}
      </div>
      <div className="metric" title={calc.ltDetail ? `投入 ${fmtTime(calc.ltDetail.inTime, unit)} → 排出 ${fmtTime(calc.ltDetail.outTime, unit)}、滞在 ${calc.ltDetail.stayCycles} サイクル` : '投入・排出ノードを置くと計算されます'}>
        <span>リードタイム</span>
        <b>{fmtTime(calc.lt, unit)}</b>
      </div>
    </header>
  );
}
