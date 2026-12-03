// すべての時間は秒、距離は mm、速度は mm/s、加速度は mm/s² で保持する

export type NodeKind =
  | 'start'
  | 'end'
  | 'action'
  | 'process'
  | 'decision'
  | 'wait'
  | 'timer'
  | 'loopStart'
  | 'loopEnd'
  | 'marker';

export type ActuatorKind = 'cylinder' | 'servo' | 'motor' | 'vacuum' | 'other';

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
}

/** エレキ時間（信号の遅れ）の内訳 */
export interface ElecTimes {
  comm: number; // 通信遅延
  scan: number; // PLCスキャン
  valve: number; // バルブ／ドライバー応答
  sensor: number; // センサー応答（動作後）
  other: number; // その他
}

export type ElecMode = 'default' | 'custom' | 'none';

export interface MotionParams {
  stroke: number; // mm
  vmax: number; // mm/s
  accel: number; // mm/s²
  decel: number; // mm/s²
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
  /** decision: 出口の名前と、計算に使う出口 */
  branches?: string[];
  selectedBranch?: string;
  /** loopStart: 繰り返し回数 */
  loopCount?: number;
  /** loopEnd: 対応する loopStart の id */
  loopStartId?: string;
  /** marker: 投入 / 排出 */
  marker?: 'in' | 'out';
  /** action: 動作後の意図的な待ち時間（ワーク安定・振動収まりなど） s */
  dwell?: number;
  /** action: 動作後の待ちの理由 */
  dwellReason?: string;
  /** 工程・待ち・分岐ノードの所属ユニット（動作ノードはアクチュエーターから決まるので使わない） */
  unitId?: string;
  note?: string;
}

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
  loopStart: 'ループ開始',
  loopEnd: 'ループ終了',
  marker: '投入/排出',
};

export const ACTUATOR_KIND_LABEL: Record<ActuatorKind, string> = {
  cylinder: 'シリンダー',
  servo: 'サーボ',
  motor: 'モーター',
  vacuum: '吸着',
  other: 'その他',
};

/** 時間を持ちうるノード種別（タイムチャートに表示される） */
export const TIMED_KINDS: NodeKind[] = ['action', 'process', 'decision', 'wait', 'timer'];

/** ユニットを個別に選ぶノード（動作ノードはアクチュエーターのユニットに従う） */
export const UNIT_KINDS: NodeKind[] = ['process', 'wait', 'decision', 'timer'];

/** アクチュエーターの色の初期値（追加したときは全部この色。色分けしたいときだけ変える） */
export const DEFAULT_ACTUATOR_COLOR = '#2563eb';

export const zeroElec = (): ElecTimes => ({ comm: 0, scan: 0, valve: 0, sensor: 0, other: 0 });

export const defaultTiming = (kind: NodeKind): Timing => ({
  mode: 'fixed',
  fixed: kind === 'action' ? 0.5 : kind === 'process' ? 1 : kind === 'timer' ? 0.1 : 0,
  calc: { stroke: 100, vmax: 500, accel: 5000, decel: 5000, settle: 0 },
  elecMode: kind === 'action' ? 'default' : 'none',
  elec: zeroElec(),
});

export const defaultSettings = (): ProjectSettings => ({
  elecDefaults: { comm: 0.005, scan: 0.01, valve: 0.02, sensor: 0.01, other: 0 },
  stayCycles: 1,
  displayUnit: 's',
});

export const emptyProject = (): Project => ({
  version: 1,
  name: '新規プロジェクト',
  units: [],
  actuators: [],
  nodes: [
    {
      id: 'start',
      kind: 'start',
      position: { x: 200, y: 0 },
      label: 'START',
      timing: defaultTiming('start'),
    },
    {
      id: 'end',
      kind: 'end',
      position: { x: 200, y: 300 },
      label: 'END',
      timing: defaultTiming('end'),
    },
  ],
  edges: [],
  settings: defaultSettings(),
});
