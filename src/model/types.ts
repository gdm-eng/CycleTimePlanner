// すべての時間は秒、距離は mm、速度は mm/s、加減速度は G（1G＝9806.65 mm/s²）で保持する

export type NodeKind =
  | 'start'
  | 'end'
  | 'action'
  | 'process'
  | 'decision'
  | 'wait'
  | 'timer'
  | 'manual'
  | 'loopStart'
  | 'loopEnd'
  | 'marker';

/** electric: 電動シリンダー（サーボ・ステッピングの単軸など）、cylinder: エアシリンダー */
export type ActuatorKind = 'electric' | 'cylinder' | 'motor' | 'vacuum' | 'other';

/** 機械のユニット（ステーション）。例：供給ユニット、移載ユニット */
export interface Unit {
  id: string;
  name: string;
}

export interface Actuator {
  id: string;
  name: string;
  kind: ActuatorKind;
  color?: string;
  /** 所属ユニット。動作ノードはアクチュエーターのユニットに属する */
  unitId?: string;
  /** 軸の標準の動き（「軸の標準値」を選んだ動作ノードはこれを使う） */
  timing?: Timing;
}

/** エレキ時間（信号の遅れ） */
export interface ElecTimes {
  /** 動作前の遅れ：指令が出てから動き出すまで（通信・PLCスキャン・バルブ／ドライバー応答など） */
  pre: number;
  /** 動作後の遅れ：動き終わってから確認できるまで（センサー応答など） */
  post: number;
}

export type ElecMode = 'default' | 'custom' | 'none';

export interface MotionParams {
  stroke: number; // mm
  vmax: number; // mm/s
  /** 加減速度 G（加速・減速とも同じ。0 で瞬時に加減速） */
  accel: number;
  settle: number; // 整定時間 s
}

export interface Timing {
  mode: 'fixed' | 'calc';
  fixed: number; // s
  calc: MotionParams;
  elecMode: ElecMode;
  elec: ElecTimes;
}

export interface FlowNode {
  id: string;
  kind: NodeKind;
  position: { x: number; y: number };
  label: string;
  actuatorId?: string;
  timing: Timing;
  /** action: 時間・エレキをアクチュエーター（軸）の標準値で計算する */
  useAxis?: boolean;
  /** decision: 出口の名前と、計算に使う出口 */
  branches?: string[];
  selectedBranch?: string;
  /** loopStart: 繰り返し回数 */
  loopCount?: number;
  /** loopEnd: 対応する loopStart の id */
  loopStartId?: string;
  /** marker: 投入・排出（LTの起点・終点）、CT開始・CT終了（CTの起点・終点） */
  marker?: MarkerType;
  /** action: 動作後の意図的な待ち時間（ワーク安定・振動収まりなど） s */
  dwell?: number;
  /** action: 動作後の待ちの理由 */
  dwellReason?: string;
  /** 工程・待ち・分岐・タイマーノードの所属ユニット（動作ノードはアクチュエーターから決まるので使わない） */
  unitId?: string;
  note?: string;
}

export type MarkerType = 'in' | 'out' | 'ctStart' | 'ctEnd';

export const MARKER_LABEL: Record<MarkerType, string> = {
  in: '投入',
  out: '排出',
  ctStart: 'CT開始',
  ctEnd: 'CT終了',
};

export type EdgeKind = 'flow' | 'signal';

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  kind: EdgeKind;
}

export interface ProjectSettings {
  elecDefaults: ElecTimes;
  /** ワークが機内に何サイクル分とどまるか（LT計算用） */
  stayCycles: number;
  displayUnit: 's' | 'ms';
}

export interface Project {
  version: 1;
  name: string;
  units: Unit[];
  actuators: Actuator[];
  nodes: FlowNode[];
  edges: FlowEdge[];
  settings: ProjectSettings;
}

export const KIND_LABEL: Record<NodeKind, string> = {
  start: 'START',
  end: 'END',
  action: '動作',
  process: '工程',
  decision: '条件分岐',
  wait: 'インターロック待ち',
  timer: 'タイマー待ち',
  manual: '手作業',
  loopStart: 'ループ開始',
  loopEnd: 'ループ終了',
  marker: 'マーカー',
};

export const ACTUATOR_KIND_LABEL: Record<ActuatorKind, string> = {
  electric: '電動シリンダー',
  cylinder: 'エアシリンダー',
  motor: 'モーター',
  vacuum: '吸着',
  other: 'その他',
};

/** 時間を持ちうるノード種別（タイムチャートに表示される） */
export const TIMED_KINDS: NodeKind[] = ['action', 'process', 'decision', 'wait', 'timer', 'manual'];

/** ユニットを個別に選ぶノード（動作ノードはアクチュエーターのユニットに従う。手作業はユニットに属さない） */
export const UNIT_KINDS: NodeKind[] = ['process', 'wait', 'decision', 'timer'];

/** アクチュエーターの色の初期値（追加したときは全部この色。色分けしたいときだけ変える） */
export const DEFAULT_ACTUATOR_COLOR = '#2563eb';

/**
 * アクチュエーターの色の選択肢（色相環の順）。
 * タイムチャートで意味を持つ色（赤＝クリティカルパス、橙＝意図的な待ち、紫＝インターロック、青緑＝条件分岐、茶＝手作業）は避ける
 */
export const ACTUATOR_COLORS: [name: string, color: string][] = [
  ['黄', '#ca8a04'],
  ['黄緑', '#65a30d'],
  ['緑', '#16a34a'],
  ['空色', '#0ea5e9'],
  ['青', '#2563eb'],
  ['藍', '#1e40af'],
  ['青紫', '#4f46e5'],
  ['赤紫', '#c026d3'],
  ['ピンク', '#db2777'],
  ['灰色', '#64748b'],
];

/** 1G [mm/s²] */
export const G_MM_S2 = 9806.65;

export const zeroElec = (): ElecTimes => ({ pre: 0, post: 0 });

export const defaultTiming = (kind: NodeKind): Timing => ({
  mode: 'fixed',
  fixed: kind === 'action' ? 0.5 : kind === 'process' ? 1 : kind === 'timer' ? 0.1 : kind === 'manual' ? 3 : 0,
  calc: { stroke: 100, vmax: 500, accel: 0.5, settle: 0 },
  elecMode: kind === 'action' ? 'default' : 'none',
  elec: zeroElec(),
});

export const defaultSettings = (): ProjectSettings => ({
  elecDefaults: { pre: 0.01, post: 0.01 },
  stayCycles: 1,
  displayUnit: 's',
});

// START/END（110×30）の中心がスナップの格子（90×35、FlowCanvas の GRID_X/GRID_Y）に乗る位置。
// 中心は (270, 0) と (270, 315)。
export const emptyProject = (): Project => ({
  version: 1,
  name: '新規プロジェクト',
  units: [],
  actuators: [],
  nodes: [
    {
      id: 'start',
      kind: 'start',
      position: { x: 215, y: -15 },
      label: 'START',
      timing: defaultTiming('start'),
    },
    {
      id: 'end',
      kind: 'end',
      position: { x: 215, y: 300 },
      label: 'END',
      timing: defaultTiming('end'),
    },
  ],
  edges: [],
  settings: defaultSettings(),
});
