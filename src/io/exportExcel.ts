import * as XLSX from 'xlsx';
import type { CalcResult } from '../engine/calculate';
import { durationIn, effectiveTiming } from '../engine/duration';
import { motionTime } from '../engine/motion';
import { manualStats, nodeUnitId, unitStats } from '../engine/units';
import type { Project } from '../model/types';
import { KIND_LABEL, MARKER_LABEL, TIMED_KINDS } from '../model/types';
import { downloadBlob, safeName } from './download';

const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** ノードid → ユニット名 */
function unitNameOf(p: Project) {
  const units = new Map(p.units.map((u) => [u.id, u.name]));
  const nodes = new Map(p.nodes.map((n) => [n.id, n]));
  return (nodeId: string) => {
    const n = nodes.get(nodeId);
    const id = n ? nodeUnitId(n, p) : undefined;
    return id ? units.get(id) ?? '' : '';
  };
}

function timetableRows(p: Project, c: CalcResult) {
  const acts = new Map(p.actuators.map((a) => [a.id, a.name]));
  const unitOf = unitNameOf(p);
  return c.items
    .filter((i) => TIMED_KINDS.includes(i.kind) || i.kind === 'marker')
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((i, k) => ({
      No: k + 1,
      動作: i.label,
      種類: i.kind === 'marker' ? MARKER_LABEL[i.marker ?? 'in'] : KIND_LABEL[i.kind],
      ユニット: unitOf(i.origId),
      アクチュエーター: i.actuatorId ? acts.get(i.actuatorId) ?? '' : '',
      回目: i.iter.join('-'),
      '開始[s]': r4(i.start),
      '終了[s]': r4(i.end),
      '時間[s]': r4(i.end - i.start),
      '本体[s]': r4(i.body),
      '動作前エレキ[s]': r4(i.pre),
      '動作後エレキ[s]': r4(i.post),
      '意図的な待ち[s]': r4(i.dwell),
      '余裕[s]': r4(i.float),
      クリティカル: i.critical ? '○' : '',
    }));
}

function settingRows(p: Project) {
  const acts = new Map(p.actuators.map((a) => [a.id, a.name]));
  const unitOf = unitNameOf(p);
  return p.nodes
    .filter((n) => TIMED_KINDS.includes(n.kind))
    .map((n) => {
      const d = durationIn(n, p);
      const act = n.actuatorId ? p.actuators.find((a) => a.id === n.actuatorId) : undefined;
      const t = effectiveTiming(n, act);
      const axis = t !== n.timing;
      const calc = n.kind === 'action' && t.mode === 'calc';
      return {
        動作: n.label,
        種類: KIND_LABEL[n.kind],
        ユニット: unitOf(n.id),
        アクチュエーター: n.actuatorId ? acts.get(n.actuatorId) ?? '' : '',
        時間の入れ方: (axis ? '軸の標準・' : '') + (calc ? '計算' : '固定値'),
        '固定値[s]': calc ? '' : t.fixed,
        'ストローク[mm]': calc ? t.calc.stroke : '',
        '最高速度[mm/s]': calc ? t.calc.vmax : '',
        '加減速度[G]': calc ? t.calc.accel : '',
        '整定[s]': calc ? t.calc.settle : '',
        '計算した移動時間[s]': calc ? r4(motionTime(t.calc).time) : '',
        エレキ: t.elecMode === 'default' ? '共通' : t.elecMode === 'custom' ? '個別' : 'なし',
        '本体[s]': r4(d.body),
        'エレキ合計[s]': r4(d.pre + d.post),
        '意図的な待ち[s]': r4(d.dwell),
        待ちの理由: n.kind === 'action' ? n.dwellReason ?? '' : n.kind === 'timer' ? n.label : '',
        '合計[s]': r4(d.total),
        メモ: n.note ?? '',
      };
    });
}

export function exportExcel(p: Project, c: CalcResult) {
  const wb = XLSX.utils.book_new();
  const summary = [
    ['プロジェクト', p.name],
    ['サイクルタイム[s]', r4(c.ct)],
    ['CTの区間', c.ctBasis === 'markers' ? `CT開始 ${r4(c.ctFrom)} s → CT終了 ${r4(c.ctTo)} s` : 'START〜END'],
    ['リードタイム[s]', c.lt === undefined ? '（投入/排出マーカーなし）' : r4(c.lt)],
    ['滞在サイクル数', p.settings.stayCycles],
    [],
    ['エレキ共通設定[s]'],
    ['動作前の遅れ（通信・スキャン・バルブ応答など）', p.settings.elecDefaults.pre],
    ['動作後の遅れ（センサー応答など）', p.settings.elecDefaults.post],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), 'サマリ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(timetableRows(p, c)), '時刻表');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settingRows(p)), '動作設定');
  const ms = manualStats(c);
  const us = [...unitStats(p, c), ...(ms ? [ms] : [])];
  if (us.length) {
    const rows = us.map((u) => ({
      ユニット: u.name,
      '稼働[s]': r4(u.busy),
      '意図的な待ち[s]': r4(u.dwell),
      '待ち[s]': r4(u.idle),
      '稼働率[%]': r4(u.rate * 100),
      '最初の開始[s]': u.first === undefined ? '' : r4(u.first),
      '最後の終了[s]': u.last === undefined ? '' : r4(u.last),
      動作数: u.count,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'ユニット別');
  }
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeName(p.name)}.xlsx`);
}

export function exportCsv(p: Project, c: CalcResult) {
  const csv = XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(timetableRows(p, c)));
  // Excel で文字化けしないよう BOM を付ける
  downloadBlob(new Blob(['﻿' + csv], { type: 'text/csv' }), `${safeName(p.name)}_時刻表.csv`);
}
