import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ScheduledItem } from '../engine/schedule';
import { KIND_LABEL } from '../model/types';
import { useStore } from '../store/projectStore';
import { fmtTime, useCalc } from '../store/useCalc';
import { registerChartElement } from '../io/exportImage';

const LABEL_W = 180;
const HEADER_H = 40;
const AXIS_H = 26;
const ROW_H = 30;
const BAR_H = 18;
const PAD_R = 60;
const CRIT = '#dc2626';

interface Row {
  id: string;
  label: string;
  sub?: string;
  color: string;
  items: ScheduledItem[];
}

function niceStep(raw: number) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}

export function TimeChart() {
  const project = useStore((s) => s.project);
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const calc = useCalc();
  const unit = project.settings.displayUnit;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [wrapW, setWrapW] = useState(800);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [scrollX, setScrollX] = useState(0);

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
    for (const a of project.actuators) {
      const its = calc.items.filter((i) => i.actuatorId === a.id && i.kind === 'action');
      if (its.length) out.push({ id: a.id, label: a.name, color: a.color ?? '#2563eb', items: its });
    }
    const others = new Map<string, ScheduledItem[]>();
    for (const i of calc.items) {
      const timed = i.end - i.start > 0;
      const unassigned = i.kind === 'action' && (!i.actuatorId || !project.actuators.some((a) => a.id === i.actuatorId));
      if (unassigned || (timed && (i.kind === 'process' || i.kind === 'decision' || i.kind === 'wait'))) {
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
        color: k === 'process' ? '#64748b' : k === 'decision' ? '#0f766e' : k === 'wait' ? '#7c3aed' : '#94a3b8',
        items: its,
      });
    }
    return out;
  }, [project, calc]);

  const span = Math.max(calc.ct, ...calc.items.map((i) => i.end + (i.critical ? 0 : 0)), 0.001);
  const fitScale = Math.max(10, (wrapW - LABEL_W - PAD_R) / span);
  const scale = zoom === 'fit' ? fitScale : zoom;
  const chartW = span * scale;
  const W = Math.max(wrapW, LABEL_W + chartW + PAD_R);
  const H = HEADER_H + AXIS_H + rows.length * ROW_H + 16;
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
        <span className="hint">棒をクリックするとフローのノードを選択。薄い斜線＝エレキ時間、点線＝余裕時間</span>
      </div>
      <div className="chart-scroll" ref={wrapRef} onScroll={(e) => setScrollX((e.target as HTMLDivElement).scrollLeft)}>
        {rows.length === 0 ? (
          <div className="empty">動作ノードをSTARTからENDまで矢印でつなぐと、ここにタイムチャートが表示されます。</div>
        ) : (
          <svg ref={svgRef} width={W} height={H} className="timechart" xmlns="http://www.w3.org/2000/svg" fontFamily="system-ui, 'Segoe UI', 'Yu Gothic UI', Meiryo, sans-serif">
            <defs>
              <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="5" height="5" fill="#fff" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="#94a3b8" strokeWidth="2" />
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
            {rows.map((r, ri) => {
              const y0 = HEADER_H + AXIS_H + ri * ROW_H;
              const yb = y0 + (ROW_H - BAR_H) / 2;
              return (
                <g key={r.id}>
                  {ri % 2 === 0 && <rect x={LABEL_W} y={y0} width={W - LABEL_W} height={ROW_H} fill="#f8fafc" />}
                  <line x1={0} x2={W} y1={y0 + ROW_H} y2={y0 + ROW_H} stroke="#f1f5f9" />
                  {r.items.map((it) => {
                    const sel = it.origId === selectedId;
                    const xs = x(it.start);
                    const wPre = it.pre * scale;
                    const wBody = Math.max(1, it.body * scale);
                    const wPost = it.post * scale;
                    const wAll = wPre + wBody + wPost;
                    const tip = `${it.label}${it.iter.length ? `（${it.iter.join('-')}回目）` : ''}\n開始 ${fmtTime(it.start, unit)} → 終了 ${fmtTime(it.end, unit)}\n本体 ${fmtTime(it.body, unit)} / エレキ ${fmtTime(it.pre + it.post, unit)}\n余裕 ${fmtTime(it.float, unit)}${it.critical ? '（クリティカル）' : ''}`;
                    return (
                      <g key={it.key} onClick={() => select(it.origId)} style={{ cursor: 'pointer' }}>
                        <title>{tip}</title>
                        {!it.critical && it.float > 1e-6 && (
                          <g stroke="#94a3b8">
                            <line x1={xs + wAll} x2={xs + wAll + it.float * scale} y1={yb + BAR_H / 2} y2={yb + BAR_H / 2} strokeDasharray="3 3" />
                            <line x1={xs + wAll + it.float * scale} x2={xs + wAll + it.float * scale} y1={yb + 4} y2={yb + BAR_H - 4} />
                          </g>
                        )}
                        {wPre > 0 && <rect x={xs} y={yb} width={wPre} height={BAR_H} fill="url(#hatch)" />}
                        <rect x={xs + wPre} y={yb} width={wBody} height={BAR_H} fill={r.color} opacity={it.kind === 'wait' ? 0.5 : 0.9} />
                        {wPost > 0 && <rect x={xs + wPre + wBody} y={yb} width={wPost} height={BAR_H} fill="url(#hatch)" />}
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
                          <text x={xs + wPre + 4} y={yb + BAR_H / 2 + 4} fontSize={11} fill="#fff" pointerEvents="none">{it.label}</text>
                        )}
                      </g>
                    );
                  })}
                </g>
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
            <line x1={x(calc.ct)} x2={x(calc.ct)} y1={HEADER_H + 4} y2={H - 10} stroke={CRIT} strokeWidth={1.5} strokeDasharray="6 3" />
            <text x={x(calc.ct) + 4} y={HEADER_H + 12} fontSize={11} fontWeight={700} fill={CRIT}>CT {fmtTime(calc.ct, unit)}</text>

            {/* 左の行ラベル（横スクロールしても固定） */}
            <g transform={`translate(${scrollX},0)`}>
              <rect x={0} y={HEADER_H} width={LABEL_W} height={H - HEADER_H} fill="#fff" />
              <line x1={LABEL_W} x2={LABEL_W} y1={HEADER_H} y2={H} stroke="#cbd5e1" />
              {rows.map((r, ri) => {
                const y0 = HEADER_H + AXIS_H + ri * ROW_H;
                return (
                  <g key={r.id}>
                    <rect x={8} y={y0 + 9} width={10} height={12} fill={r.color} rx={2} />
                    <text x={24} y={y0 + 19} fontSize={12} fill="#0f172a">
                      {r.label.length > 14 ? r.label.slice(0, 13) + '…' : r.label}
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
