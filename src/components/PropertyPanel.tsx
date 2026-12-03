import { durationIn } from '../engine/duration';
import { motionTime } from '../engine/motion';
import { nodeUnitId } from '../engine/units';
import type { ElecTimes, FlowNode, MotionParams, MarkerType, Timing } from '../model/types';
import { KIND_LABEL, TIMED_KINDS, UNIT_KINDS } from '../model/types';
import { usePrefs } from '../store/uiPrefs';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { BulkPanel } from './BulkPanel';
import { ELEC_STEP_S, NumField, TextField, TimeField } from './fields';

const ELEC_LABELS: [keyof ElecTimes, string, string][] = [
  ['pre', '動作前の遅れ', '通信・PLCスキャン・バルブ/ドライバー応答など'],
  ['post', '動作後の遅れ', 'センサー応答など'],
];

export function PropertyPanel() {
  const selectedIds = useStore((s) => s.selectedIds);
  if (selectedIds.length > 1) return <BulkPanel ids={selectedIds} />;
  return <SinglePanel />;
}

function SinglePanel() {
  const selectedId = useStore((s) => s.selectedId);
  const node = useStore((s) => s.project.nodes.find((n) => n.id === s.selectedId));
  if (!selectedId || !node) return <ProjectSettingsPanel />;
  return <NodeProps node={node} />;
}

function NodeProps({ node }: { node: FlowNode }) {
  const project = useStore((s) => s.project);
  const { updateNode, updateTiming, addActuator, removeNodes } = useStore.getState();
  const calc = useCalc();
  const unit = project.settings.displayUnit;
  const d = durationIn(node, project);
  const occurrences = calc.items.filter((i) => i.origId === node.id);
  const t = node.timing;
  const timed = TIMED_KINDS.includes(node.kind);
  const unitId = nodeUnitId(node, project);
  const unitName = project.units.find((u) => u.id === unitId)?.name;

  const actuator = node.actuatorId ? project.actuators.find((a) => a.id === node.actuatorId) : undefined;
  const axis = node.kind === 'action' && !!node.useAxis && !!actuator?.timing;
  // 軸の標準値から個別に切り替えるときは、軸の値を写してから変える
  const setOwn = (mode: 'fixed' | 'calc') =>
    axis && actuator?.timing
      ? updateNode(node.id, { useAxis: false, timing: { ...actuator.timing, mode } })
      : node.useAxis
        ? updateNode(node.id, { useAxis: false, timing: { ...t, mode } })
        : updateTiming(node.id, { mode });
  const setCalc = (patch: Partial<MotionParams>) => updateTiming(node.id, { calc: { ...t.calc, ...patch } });
  const setElec = (patch: Partial<ElecTimes>) => updateTiming(node.id, { elec: { ...t.elec, ...patch } });

  return (
    <div className="props">
      <h3>{KIND_LABEL[node.kind]} のプロパティ</h3>
      <label className="row">
        <span>名前</span>
        <TextField value={node.label} onChange={(v) => updateNode(node.id, { label: v })} />
      </label>

      {node.kind === 'action' && (
        <label className="row">
          <span>アクチュエーター</span>
          <select
            value={node.actuatorId ?? ''}
            onChange={(e) => {
              if (e.target.value === '__new') {
                // 名前は下パネルの「ユニット構成」で変更できる
                updateNode(node.id, { actuatorId: addActuator() });
              } else updateNode(node.id, { actuatorId: e.target.value || undefined });
            }}
          >
            <option value="">（未設定）</option>
            {project.actuators.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
            <option value="__new">＋ 新しく追加…</option>
          </select>
        </label>
      )}

      {node.kind === 'action' && (
        <div className="row">
          <span>ユニット</span>
          <span className={unitId ? '' : 'muted'} title="アクチュエーターのユニットに従います（下パネルの「ユニット構成」で変更）">
            {unitName ?? '未設定'}<small className="muted">（アクチュエーターから）</small>
          </span>
        </div>
      )}
      {UNIT_KINDS.includes(node.kind) && (
        <label className="row">
          <span>ユニット</span>
          <select className={node.unitId ? '' : 'unset'} value={node.unitId ?? ''} onChange={(e) => updateNode(node.id, { unitId: e.target.value || undefined })}>
            <option value="">未設定</option>
            {project.units.map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>
        </label>
      )}

      {node.kind === 'decision' && <DecisionProps node={node} />}

      {node.kind === 'loopStart' && (
        <label className="row">
          <span>繰り返し回数</span>
          <NumField value={node.loopCount ?? 1} min={1} step={1} unit="回" onChange={(v) => updateNode(node.id, { loopCount: Math.max(1, Math.round(v)) })} />
        </label>
      )}

      {node.kind === 'loopEnd' && (
        <label className="row">
          <span>対応するループ開始</span>
          <select value={node.loopStartId ?? ''} onChange={(e) => updateNode(node.id, { loopStartId: e.target.value || undefined })}>
            <option value="">（未設定）</option>
            {project.nodes.filter((n) => n.kind === 'loopStart').map((n) => (
              <option key={n.id} value={n.id}>{n.label}</option>
            ))}
          </select>
        </label>
      )}

      {node.kind === 'marker' && (
        <label className="row">
          <span>種類</span>
          <select value={node.marker ?? 'in'} onChange={(e) => updateNode(node.id, { marker: e.target.value as MarkerType })}>
            <option value="in">投入（LTの起点）</option>
            <option value="out">排出（LTの終点）</option>
            <option value="ctStart">CT開始（CTの起点）</option>
            <option value="ctEnd">CT終了（CTの終点）</option>
          </select>
        </label>
      )}

      {timed && (
        <fieldset>
          <legend>時間</legend>
          {node.kind === 'action' && (
            <div className="seg">
              <button
                className={axis ? 'on' : ''}
                disabled={!actuator}
                title={actuator ? `「${actuator.name}」の標準値を使う` : 'アクチュエーターを選ぶと使えます'}
                onClick={() => updateNode(node.id, { useAxis: true })}
              >
                軸の標準値
              </button>
              <button className={!axis && t.mode === 'fixed' ? 'on' : ''} onClick={() => setOwn('fixed')}>固定値</button>
              <button className={!axis && t.mode === 'calc' ? 'on' : ''} onClick={() => setOwn('calc')}>ストロークから計算</button>
            </div>
          )}
          {axis && actuator && (
            <p className="hint">
              「{actuator.name}」の標準値（{timingSummary(actuator.timing!, unit)}）を使います。標準値は下パネルの「ユニット構成」で変えられます。
            </p>
          )}
          {!axis && (t.mode === 'fixed' || node.kind !== 'action') && (
            <label className="row">
              <span>{node.kind === 'decision' ? '判定時間' : node.kind === 'wait' ? '確認時間' : node.kind === 'timer' ? '待ち時間' : '動作時間'}</span>
              <TimeField value={t.fixed} onChange={(v) => updateTiming(node.id, { fixed: v })} />
            </label>
          )}
          {!axis && t.mode === 'calc' && node.kind === 'action' && <MotionFields p={t.calc} set={setCalc} unit={unit} />}
          {node.kind === 'timer' && <p className="hint">硬化待ち・温度安定など、決まった時間だけ待ちます。ユニットの「意図的な待ち」に数えます。</p>}
        </fieldset>
      )}

      {node.kind === 'action' && (
        <fieldset>
          <legend>動作後の待ち</legend>
          <label className="row">
            <span>待ち時間</span>
            <TimeField value={node.dwell ?? 0} onChange={(v) => updateNode(node.id, { dwell: Math.max(0, v) })} />
          </label>
          <label className="row">
            <span>理由</span>
            <TextField value={node.dwellReason ?? ''} onChange={(v) => updateNode(node.id, { dwellReason: v })} placeholder="ワーク安定、振動収まりなど" />
          </label>
          <p className="hint">動作が終わってから次へ進むまで、わざと待つ時間。タイムチャートではオレンジの斜線で表示し、ユニットの「意図的な待ち」に数えます。</p>
        </fieldset>
      )}

      {timed && node.kind !== 'timer' && !axis && (
        <fieldset>
          <legend>エレキ時間</legend>
          <div className="seg">
            <button className={t.elecMode === 'default' ? 'on' : ''} onClick={() => updateTiming(node.id, { elecMode: 'default' })}>共通設定</button>
            <button
              className={t.elecMode === 'custom' ? 'on' : ''}
              onClick={() => updateTiming(node.id, { elecMode: 'custom', elec: t.elecMode === 'default' ? { ...project.settings.elecDefaults } : t.elec })}
            >
              個別
            </button>
            <button className={t.elecMode === 'none' ? 'on' : ''} onClick={() => updateTiming(node.id, { elecMode: 'none' })}>なし</button>
          </div>
          {t.elecMode === 'custom' &&
            ELEC_LABELS.map(([k, label, when]) => (
              <label className="row" key={k}>
                <span title={when}>{label}</span>
                <TimeField stepS={ELEC_STEP_S} value={t.elec[k]} onChange={(v) => setElec({ [k]: v })} />
              </label>
            ))}
          {t.elecMode === 'default' && <p className="hint">プロジェクト設定の値を使います（何も選んでいない状態で右パネルに表示）</p>}
        </fieldset>
      )}

      {timed && (
        <div className="summary">
          {node.kind !== 'timer' && (
            <>
              <div>動作前エレキ <b>{fmtTime(d.pre, unit)}</b></div>
              <div>本体 <b>{fmtTime(d.body, unit)}</b></div>
              <div>動作後エレキ <b>{fmtTime(d.post, unit)}</b></div>
            </>
          )}
          {d.dwell > 0 && <div className="dwell-text">意図的な待ち <b>{fmtTime(d.dwell, unit)}</b></div>}
          <div className="total">合計 <b>{fmtTime(d.total, unit)}</b></div>
          {d.error && <div className="err">{d.error}</div>}
        </div>
      )}

      {occurrences.length > 0 && timed && (
        <div className="summary">
          {occurrences.slice(0, 5).map((o) => (
            <div key={o.key}>
              {o.iter.length ? `${o.iter.join('-')}回目 ` : ''}開始 {fmtTime(o.start, unit)} / 余裕 {fmtTime(o.float, unit)}
              {o.critical && <span className="crit-tag">CP</span>}
            </div>
          ))}
          {occurrences.length > 5 && <div>…ほか {occurrences.length - 5} 回</div>}
        </div>
      )}
      {occurrences.length === 0 && node.kind !== 'start' && <p className="hint warn">このノードは計算に含まれていません（未接続、または選ばれていない分岐の先）。</p>}

      <label className="row col">
        <span>メモ</span>
        <TextField value={node.note ?? ''} onChange={(v) => updateNode(node.id, { note: v })} placeholder="型式や根拠など" />
      </label>

      <button className="danger" onClick={() => removeNodes([node.id])}>このノードを削除</button>
    </div>
  );
}

function MotionFields({ p, set, unit }: { p: MotionParams; set: (x: Partial<MotionParams>) => void; unit: 's' | 'ms' }) {
  const r = motionTime(p);
  return (
    <>
      <label className="row"><span>ストローク</span><NumField value={p.stroke} unit="mm" onChange={(v) => set({ stroke: v })} /></label>
      <label className="row"><span>最高速度</span><NumField value={p.vmax} unit="mm/s" onChange={(v) => set({ vmax: v })} /></label>
      <label className="row"><span>加減速度</span><NumField value={p.accel} unit="G" step={0.1} onChange={(v) => set({ accel: v })} title="加速・減速とも同じ値。1G＝9806.65 mm/s²。0 にすると瞬時に加減速" /></label>
      <label className="row"><span>整定時間</span><TimeField value={p.settle} onChange={(v) => set({ settle: v })} /></label>
      <p className="hint">
        {r.profile === 'invalid'
          ? '最高速度を入力してください'
          : `${r.profile === 'trapezoid' ? '台形' : r.profile === 'triangle' ? '三角（最高速度に届かない）' : '等速'}  / 到達速度 ${r.peakVelocity.toFixed(0)} mm/s / ${fmtTime(r.time, unit)}`}
      </p>
    </>
  );
}

function DecisionProps({ node }: { node: FlowNode }) {
  const { updateNode } = useStore.getState();
  const branches = node.branches ?? ['OK', 'NG'];
  const sel = node.selectedBranch ?? branches[0];
  return (
    <fieldset>
      <legend>出口（計算に使う経路を選ぶ）</legend>
      {branches.map((b, i) => (
        <div className="row" key={i}>
          <input type="radio" checked={b === sel} onChange={() => updateNode(node.id, { selectedBranch: b })} />
          <TextField
            value={b}
            onChange={(v) => {
              if (!v || branches.includes(v)) return;
              const nb = [...branches];
              nb[i] = v;
              const st = useStore.getState();
              // つながっている矢印の出口名も変える
              st.setProject({
                ...st.project,
                nodes: st.project.nodes.map((n) => (n.id === node.id ? { ...n, branches: nb, selectedBranch: sel === b ? v : sel } : n)),
                edges: st.project.edges.map((e) => (e.source === node.id && e.sourceHandle === b ? { ...e, sourceHandle: v } : e)),
              });
              st.select(node.id);
            }}
          />
          {branches.length > 2 && (
            <button className="mini danger" onClick={() => updateNode(node.id, { branches: branches.filter((_, j) => j !== i), selectedBranch: b === sel ? branches[0] : sel })}>×</button>
          )}
        </div>
      ))}
      <button className="mini" onClick={() => updateNode(node.id, { branches: [...branches, `分岐${branches.length + 1}`] })}>＋出口を追加</button>
    </fieldset>
  );
}

function ProjectSettingsPanel() {
  const project = useStore((s) => s.project);
  const { updateSettings, rename } = useStore.getState();
  const s = project.settings;
  return (
    <div className="props">
      <h3>プロジェクト設定</h3>
      <p className="hint">ノードを選ぶとそのノードのプロパティが表示されます。</p>
      <label className="row"><span>名前</span><TextField value={project.name} onChange={rename} /></label>
      <label className="row">
        <span>時間の表示単位</span>
        <select value={s.displayUnit} onChange={(e) => updateSettings({ displayUnit: e.target.value as 's' | 'ms' })}>
          <option value="s">秒 (s)</option>
          <option value="ms">ミリ秒 (ms)</option>
        </select>
      </label>
      <fieldset>
        <legend>リードタイム</legend>
        <label className="row">
          <span>滞在サイクル数</span>
          <NumField value={s.stayCycles} min={1} step={1} unit="サイクル" onChange={(v) => updateSettings({ stayCycles: Math.max(1, Math.round(v)) })} />
        </label>
        <p className="hint">ワークが投入から排出まで何サイクル機内にいるか。1なら同じサイクル内で投入→排出。LT＝(排出−投入)＋(滞在数−1)×CT</p>
      </fieldset>
      <fieldset>
        <legend>エレキ時間の共通設定</legend>
        {ELEC_LABELS.map(([k, label, when]) => (
          <label className="row" key={k}>
            <span title={when}>{label}</span>
            <TimeField stepS={ELEC_STEP_S} value={s.elecDefaults[k]} onChange={(v) => updateSettings({ elecDefaults: { ...s.elecDefaults, [k]: v } })} />
          </label>
        ))}
        <p className="hint">動作前＝通信・PLCスキャン・バルブ/ドライバー応答など、動作後＝センサー応答など。「共通設定」を選んだ動作すべてに足されます。</p>
      </fieldset>
      <ViewPrefs />
    </div>
  );
}

function ViewPrefs() {
  const invert = usePrefs((s) => s.invertWheelZoom);
  const setPref = usePrefs((s) => s.setPref);
  return (
    <fieldset>
      <legend>操作（このブラウザーだけの設定）</legend>
      <label className="chart-toggle">
        <input type="checkbox" checked={invert} onChange={(e) => setPref({ invertWheelZoom: e.target.checked })} />
        ホイールを手前に回すと拡大（ズームの向きを逆にする）
      </label>
    </fieldset>
  );
}

/** 時間の設定を1行で表す（例：「ストローク 60 mm・400 mm/s・0.4 G」「0.300 s」） */
export function timingSummary(t: Timing, unit: 's' | 'ms') {
  const body = t.mode === 'calc' ? `${t.calc.stroke} mm・${t.calc.vmax} mm/s・${t.calc.accel} G` : fmtTime(t.fixed, unit);
  const elec = t.elecMode === 'default' ? '・エレキ共通' : t.elecMode === 'custom' ? '・エレキ個別' : '';
  return body + elec;
}
