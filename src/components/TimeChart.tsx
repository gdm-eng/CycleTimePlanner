import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ScheduledItem } from '../engine/schedule';
import { crossUnitLinks, manualStats, nodeUnitId, unitStats, type UnitStats } from '../engine/units';
import { DEFAULT_ACTUATOR_COLOR, KIND_LABEL } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { registerChartElement } from '../io/exportImage';

const LABEL_W = 180;
const HEADER_H = 40;
const AXIS_H = 26;
const ROW_H = 30;
const BAR_H = 18;
const PAD_R = 60;
const UNIT_H = 32;
const CRIT = '#dc2626';
/** 意図的な待ち（動作後待ち・タイマー待ち）の色 */
export const DWELL = '#d97706';
/** 手作業の色（茶色） */
const MANUAL = '#a0826d';
/** タイムチャートで手作業の行をまとめるグループ（ユニットではない） */
const MANUAL_GROUP = '__manual__';

interface Row {
  id: string;
  label: string;
  sub?: string;
  color: string;
  items: ScheduledItem[];
  unitId: string | null;
}

type Line =
  | { kind: 'unit'; y: number; stats: UnitStats; manual?: boolean }
  | { kind: 'row'; y: number; row: Row; idx: number };

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

export function TimeChart() {
  const project = useStore((s) => s.project);
  const selectedIds = useStore((s) => s.selectedIds);
  const select = useStore((s) => s.select);
  const calc = useCalc();
  const unit = project.settings.displayUnit;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [wrapW, setWrapW] = useState(800);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [scrollX, setScrollX] = useState(0);
  const [groupByUnit, setGroupByUnit] = useState(true);
  const [showLinks, setShowLinks] = useState(true);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWrapW(el.clientWidth));
    ro.observe(el);
    setWrapW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => registerChartElement(() => svgRef.current, () => wrapRef.current), []);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const validUnit = (id?: string) => (id && project.units.some((u) => u.id === id) ? id : null);
    const nodes = new Map(project.nodes.map((n) => [n.id, n]));
    for (const a of project.actuators) {
      const its = calc.items.filter((i) => i.actuatorId === a.id && i.kind === 'action');
      if (its.length) out.push({ id: a.id, label: a.name, color: a.color ?? DEFAULT_ACTUATOR_COLOR, items: its, unitId: validUnit(a.unitId) });
    }
    const others = new Map<string, ScheduledItem[]>();
    for (const i of calc.items) {
      const timed = i.end - i.start > 0;
      const unassigned = i.kind === 'action' && (!i.actuatorId || !project.actuators.some((a) => a.id === i.actuatorId));
      if (unassigned || (timed && (i.kind === 'process' || i.kind === 'decision' || i.kind === 'wait' || i.kind === 'timer' || i.kind === 'manual'))) {
        if (!others.has(i.origId)) others.set(i.origId, []);
        others.get(i.origId)!.push(i);
      }
    }
    for (const [id, its] of others) {
      const k = its[0].kind;
      out.push({
        id,
        label: its[0].label,
        sub: k === 'action' ? '未割当' : KIND_LABEL[k],
        color: k === 'process' ? '#64748b' : k === 'decision' ? '#0f766e' : k === 'wait' ? '#7c3aed' : k === 'timer' ? DWELL : k === 'manual' ? MANUAL : '#94a3b8',
        items: its,
        unitId: k === 'manual' ? MANUAL_GROUP : nodes.has(id) ? nodeUnitId(nodes.get(id)!, project) ?? null : null,
      });
    }
    return out;
  }, [project, calc]);

  // ユニットごとにまとめた行の並び（ユニットの見出し行＋そのユニットの行）
  const grouped = groupByUnit && project.units.length > 0;
  const stats = useMemo(() => unitStats(project, calc), [project, calc]);
  const mStats = useMemo(() => manualStats(calc), [calc]);
  const lines: Line[] = [];
  let yy = HEADER_H + AXIS_H;
  const pushRow = (row: Row) => {
    lines.push({ kind: 'row', y: yy, row, idx: lines.filter((l) => l.kind === 'row').length });
    yy += ROW_H;
  };
  if (grouped) {
    const groups: (string | null)[] = [...project.units.map((u) => u.id), null, MANUAL_GROUP];
    for (const g of groups) {
      const rs = rows.filter((r) => r.unitId === g);
      if (rs.length === 0) continue;
      if (g === MANUAL_GROUP && mStats) {
        lines.push({ kind: 'unit', y: yy, stats: mStats, manual: true });
        yy += UNIT_H;
        rs.forEach(pushRow);
        continue;
      }
      const st = stats.find((x) => x.unitId === g) ?? { unitId: null, name: '（ユニット未設定）', busy: 0, dwell: 0, idle: calc.ct, rate: 0, count: 0, busyIntervals: [], dwellIntervals: [] };
      lines.push({ kind: 'unit', y: yy, stats: st });
      yy += UNIT_H;
      rs.forEach(pushRow);
    }
  } else rows.forEach(pushRow);
  const bodyBottom = yy;

  // ユニットをまたぐ指令の矢印。棒が表示されているものどうしを結ぶ
  const rowYOf = new Map<string, number>();
  for (const ln of lines) if (ln.kind === 'row') for (const it of ln.row.items) rowYOf.set(it.key, ln.y);
  const links = useMemo(
    () => (showLinks && project.units.length > 0 ? crossUnitLinks(project, calc, new Set(rowYOf.keys())) : []),
    // rowYOf は rows から決まる
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showLinks, project, calc, rows],
  );
  const itemOf = new Map(calc.items.map((i) => [i.key, i]));

  const span = Math.max(calc.ctTo, ...calc.items.map((i) => i.end), 0.001);
  const fitScale = Math.max(10, (wrapW - LABEL_W - PAD_R) / span);
  const scale = zoom === 'fit' ? fitScale : zoom;
  const chartW = span * scale;
  const W = Math.max(wrapW, LABEL_W + chartW + PAD_R);
  const H = bodyBottom + 16;
  const x = (t: number) => LABEL_W + t * scale;
  const step = niceStep(80 / scale);
  const ticks: number[] = [];
  for (let t = 0; t <= span + 1e-9; t += step) ticks.push(t);
  const fmtTick = (t: number) => (unit === 'ms' ? `${Math.round(t * 1000)}` : t.toFixed(step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0));

  const ins = calc.items.filter((i) => i.marker === 'in');
  const outs = calc.items.filter((i) => i.marker === 'out');

  const zoomBy = (f: number) => setZoom(Math.min(20000, Math.max(5, scale * f)));

  return (
    <div className="chart-panel">
      <div className="chart-tools">
        <button className="mini" onClick={() => zoomBy(1 / 1.5)}>－</button>
        <button className="mini" onClick={() => zoomBy(1.5)}>＋</button>
        <button className={`mini ${zoom === 'fit' ? 'on' : ''}`} onClick={() => setZoom('fit')}>全体表示</button>
        {project.units.length > 0 && (
          <label className="chart-toggle">
            <input type="checkbox" checked={groupByUnit} onChange={(e) => setGroupByUnit(e.target.checked)} /> ユニットでまとめる
          </label>
        )}
        {project.units.length > 0 && (
          <label className="chart-toggle" title="別のユニットへの指令（矢印・インターロック信号）を、出す側の棒の終わりから受ける側の棒の始まりへ矢印で表示">
            <input type="checkbox" checked={showLinks} onChange={(e) => setShowLinks(e.target.checked)} /> ユニット間の指令を矢印で表示
          </label>
        )}
        <span className="hint">棒をクリックするとフローのノードを選択。薄い斜線＝エレキ時間、オレンジの斜線＝意図的な待ち、点線＝次の動作が始まるまでの空き</span>
      </div>
      <div className="chart-scroll" ref={wrapRef} onScroll={(e) => setScrollX((e.target as HTMLDivElement).scrollLeft)}>
        {rows.length === 0 ? (
          <div className="empty">動作ノードをSTARTからENDまで矢印でつなぐと、ここにタイムチャートが表示されます。</div>
        ) : (
          <svg ref={svgRef} width={W} height={H} className="timechart" xmlns="http://www.w3.org/2000/svg" fontFamily="system-ui, 'Segoe UI', 'Yu Gothic UI', Meiryo, sans-serif">
            <defs>
              {[
                ['arrowFlow', '#475569'],
                ['arrowSig', '#7c3aed'],
                ['arrowCrit', CRIT],
              ].map(([id, c]) => (
                <marker key={id} id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L8,4 L0,8 z" fill={c} />
                </marker>
              ))}
              <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill="#fff" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="#94a3b8" strokeWidth="2" />
              </pattern>
              <pattern id="dwellHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
                <rect width="6" height="6" fill="#fef3c7" />
                <line x1="0" y1="0" x2="0" y2="6" stroke={DWELL} strokeWidth="2.5" />
              </pattern>
            </defs>
            <rect width={W} height={H} fill="#fff" />

            {/* ヘッダー */}
            <g transform={`translate(${scrollX},0)`}>
              <text x={12} y={26} fontSize={15} fontWeight={700} fill="#0f172a">{project.name}</text>
              <text x={12 + Math.min(360, project.name.length * 15 + 24)} y={26} fontSize={13} fill="#334155">
                CT <tspan fontWeight={700} fill={CRIT}>{fmtTime(calc.ct, unit)}</tspan>
                {'　'}LT <tspan fontWeight={700}>{fmtTime(calc.lt, unit)}</tspan>
              </text>
            </g>

            {/* 目盛り */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={HEADER_H + AXIS_H - 4} y2={H - 10} stroke="#e2e8f0" />
                <text x={x(t)} y={HEADER_H + AXIS_H - 8} fontSize={10} textAnchor="middle" fill="#64748b">{fmtTick(t)}</text>
              </g>
            ))}
            <text x={x(span) + 8} y={HEADER_H + AXIS_H - 8} fontSize={10} fill="#64748b">[{unit}]</text>

            {/* 行 */}
            {lines.map((ln) => {
              if (ln.kind === 'unit') {
                const st = ln.stats;
                const m = ln.manual;
                return (
                  <g key={`u-${m ? 'manual' : st.unitId ?? 'none'}`}>
                    <rect x={0} y={ln.y} width={W} height={UNIT_H} fill={m ? '#faf7f4' : '#eef2ff'} />
                    <line x1={0} x2={W} y1={ln.y} y2={ln.y} stroke={m ? '#e3d6cc' : '#c7d2fe'} />
                    <text x={LABEL_W + 6} y={ln.y + 12} fontSize={10} fill={m ? '#6b4f3a' : '#3730a3'}>
                      {m
                        ? `作業 ${fmtTime(st.busy, unit)}　手待ち ${fmtTime(st.idle, unit)}　作業率 ${(st.rate * 100).toFixed(0)}%`
                        : `稼働 ${fmtTime(st.busy, unit)}　${st.dwell > 0 ? `意図的な待ち ${fmtTime(st.dwell, unit)}　` : ''}待ち ${fmtTime(st.idle, unit)}　稼働率 ${(st.rate * 100).toFixed(0)}%`}
                    </text>
                    <rect x={x(calc.ctFrom)} y={ln.y + 17} width={calc.ct * scale} height={8} fill={m ? '#efe7e0' : '#e0e7ff'} />
                    {st.busyIntervals.map(([a, b], k) => (
                      <rect key={k} x={x(a)} y={ln.y + 17} width={Math.max(1, (b - a) * scale)} height={8} fill={m ? MANUAL : '#6366f1'}>
                        <title>{`${st.name} ${m ? '作業' : '稼働'} ${fmtTime(a, unit)} → ${fmtTime(b, unit)}`}</title>
                      </rect>
                    ))}
                    {st.dwellIntervals.map(([a, b], k) => (
                      <rect key={`d${k}`} x={x(a)} y={ln.y + 17} width={Math.max(1, (b - a) * scale)} height={8} fill={DWELL}>
                        <title>{`${st.name} 意図的な待ち ${fmtTime(a, unit)} → ${fmtTime(b, unit)}`}</title>
                      </rect>
                    ))}
                  </g>
                );
              }
              const r = ln.row;
              const ri = ln.idx;
              const y0 = ln.y;
              const yb = y0 + (ROW_H - BAR_H) / 2;
              return (
                <g key={r.id}>
                  {ri % 2 === 0 && <rect x={LABEL_W} y={y0} width={W - LABEL_W} height={ROW_H} fill="#f8fafc" />}
                  <line x1={0} x2={W} y1={y0 + ROW_H} y2={y0 + ROW_H} stroke="#f1f5f9" />
                  {r.items.map((it) => {
                    const sel = selectedIds.includes(it.origId);
                    const xs = x(it.start);
                    const wPre = it.pre * scale;
                    const isTimer = it.kind === 'timer';
                    const wBody = isTimer ? 0 : Math.max(1, it.body * scale);
                    const wPost = it.post * scale;
                    const wDwell = Math.max(isTimer ? 1 : 0, it.dwell * scale);
                    const wAll = wPre + wBody + wPost + wDwell;
                    const tip = `${it.label}${it.iter.length ? `（${it.iter.join('-')}回目）` : ''}\n開始 ${fmtTime(it.start, unit)} → 終了 ${fmtTime(it.end, unit)}\n${isTimer ? '' : `本体 ${fmtTime(it.body, unit)} / エレキ ${fmtTime(it.pre + it.post, unit)}\n`}${it.dwell > 0 ? `意図的な待ち ${fmtTime(it.dwell, unit)}\n` : ''}余裕 ${fmtTime(it.float, unit)}（CTを伸ばさずに遅れられる）
点線 ${fmtTime(it.freeFloat, unit)}（次の動作を遅らせずに遅れられる）${it.critical ? '（クリティカル）' : ''}`;
                    return (
                      <g key={it.key} onClick={() => select(it.origId)} style={{ cursor: 'pointer' }}>
                        <title>{tip}</title>
                        {!it.critical && it.freeFloat > 1e-6 && (
                          <g stroke="#94a3b8">
                            <line x1={xs + wAll} x2={xs + wAll + it.freeFloat * scale} y1={yb + BAR_H / 2} y2={yb + BAR_H / 2} strokeDasharray="3 3" />
                            <line x1={xs + wAll + it.freeFloat * scale} x2={xs + wAll + it.freeFloat * scale} y1={yb + 4} y2={yb + BAR_H - 4} />
                          </g>
                        )}
                        {wPre > 0 && <rect x={xs} y={yb} width={wPre} height={BAR_H} fill="url(#hatch)" />}
                        {wBody > 0 && <rect x={xs + wPre} y={yb} width={wBody} height={BAR_H} fill={r.color} opacity={it.kind === 'wait' ? 0.5 : 0.9} />}
                        {wPost > 0 && <rect x={xs + wPre + wBody} y={yb} width={wPost} height={BAR_H} fill="url(#hatch)" />}
                        {wDwell > 0 && <rect x={xs + wPre + wBody + wPost} y={yb} width={wDwell} height={BAR_H} fill="url(#dwellHatch)" />}
                        <rect
                          x={xs}
                          y={yb}
                          width={wAll}
                          height={BAR_H}
                          fill="none"
                          stroke={sel ? '#0ea5e9' : it.critical ? CRIT : '#475569'}
                          strokeWidth={sel ? 2.5 : it.critical ? 2 : 0.6}
                        />
                        {wAll > it.label.length * 11 + 8 && (
                          <text x={xs + wPre + 4} y={yb + BAR_H / 2 + 4} fontSize={11} fill={isTimer ? '#78350f' : '#fff'} pointerEvents="none">{it.label}</text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* ユニットをまたぐ指令 */}
            {links.map((l) => {
              const a = itemOf.get(l.from)!;
              const b = itemOf.get(l.to)!;
              const ya = rowYOf.get(l.from)!;
              const yb = rowYOf.get(l.to)!;
              const down = yb > ya;
              const x1 = x(a.end);
              const x2 = x(b.start);
              const y1 = ya + (down ? (ROW_H + BAR_H) / 2 : (ROW_H - BAR_H) / 2);
              const yMid = yb + ROW_H / 2;
              const yEdge = yb + (down ? (ROW_H - BAR_H) / 2 : (ROW_H + BAR_H) / 2);
              const color = l.critical ? CRIT : l.signal ? '#7c3aed' : '#475569';
              // 受ける側がすぐ始まるなら縦に、待ってから始まるなら縦→横で棒の頭へ
              const d = x2 - x1 > 6 ? `M${x1},${y1} V${yMid} H${x2 - 1}` : `M${x1},${y1} V${yEdge - (down ? 1 : -1)}`;
              return (
                <path
                  key={`${l.from}>${l.to}`}
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={l.critical ? 1.8 : 1.2}
                  strokeDasharray={l.signal ? '4 3' : undefined}
                  markerEnd={`url(#${l.critical ? 'arrowCrit' : l.signal ? 'arrowSig' : 'arrowFlow'})`}
                  opacity={0.85}
                  pointerEvents="none"
                />
              );
            })}

            {/* 投入・排出・CT の縦線 */}
            {ins.map((m) => (
              <g key={m.key}>
                <line x1={x(m.start)} x2={x(m.start)} y1={HEADER_H + AXIS_H} y2={H - 10} stroke="#16a34a" strokeWidth={1.5} />
                <text x={x(m.start) + 3} y={H - 2} fontSize={10} fill="#16a34a">投入</text>
              </g>
            ))}
            {outs.map((m) => (
              <g key={m.key}>
                <line x1={x(m.end)} x2={x(m.end)} y1={HEADER_H + AXIS_H} y2={H - 10} stroke="#ea580c" strokeWidth={1.5} />
                <text x={x(m.end) + 3} y={H - 2} fontSize={10} fill="#ea580c">排出</text>
              </g>
            ))}
            {calc.ctBasis === 'markers' && (
              <>
                <line x1={x(calc.ctFrom)} x2={x(calc.ctFrom)} y1={HEADER_H + 4} y2={H - 10} stroke={CRIT} strokeWidth={1.5} strokeDasharray="6 3" />
                <text x={x(calc.ctFrom) + 4} y={HEADER_H + 12} fontSize={11} fontWeight={700} fill={CRIT}>CT開始</text>
              </>
            )}
            <line x1={x(calc.ctTo)} x2={x(calc.ctTo)} y1={HEADER_H + 4} y2={H - 10} stroke={CRIT} strokeWidth={1.5} strokeDasharray="6 3" />
            <text x={x(calc.ctTo) + 4} y={HEADER_H + 12} fontSize={11} fontWeight={700} fill={CRIT}>CT {fmtTime(calc.ct, unit)}</text>

            {/* 左の行ラベル（横スクロールしても固定） */}
            <g transform={`translate(${scrollX},0)`}>
              <rect x={0} y={HEADER_H} width={LABEL_W} height={H - HEADER_H} fill="#fff" />
              <line x1={LABEL_W} x2={LABEL_W} y1={HEADER_H} y2={H} stroke="#cbd5e1" />
              {lines.map((ln) => {
                if (ln.kind === 'unit') {
                  const st = ln.stats;
                  const m = ln.manual;
                  return (
                    <g key={`ul-${m ? 'manual' : st.unitId ?? 'none'}`}>
                      <rect x={0} y={ln.y} width={LABEL_W} height={UNIT_H} fill={m ? '#faf7f4' : '#eef2ff'} />
                      <text x={8} y={ln.y + 14} fontSize={12} fontWeight={700} fill={m ? '#5c4331' : '#312e81'}>
                        {m ? '手作業' : st.name.length > 13 ? st.name.slice(0, 12) + '…' : st.name}
                      </text>
                      <text x={8} y={ln.y + 27} fontSize={10} fill={m ? '#6b4f3a' : '#4338ca'}>{`${m ? '作業率' : '稼働率'} ${(st.rate * 100).toFixed(0)}%`}</text>
                    </g>
                  );
                }
                const r = ln.row;
                const y0 = ln.y;
                const indent = grouped ? 10 : 0;
                return (
                  <g key={r.id}>
                    <rect x={8 + indent} y={y0 + 9} width={10} height={12} fill={r.color} rx={2} />
                    <text x={24 + indent} y={y0 + 19} fontSize={12} fill="#0f172a">
                      {r.label.length > 13 ? r.label.slice(0, 12) + '…' : r.label}
                      {r.sub && <tspan fontSize={10} fill="#64748b">{`  ${r.sub}`}</tspan>}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
}
