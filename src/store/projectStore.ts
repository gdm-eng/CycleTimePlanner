import { create } from 'zustand';
import { temporal } from 'zundo';
import type { Actuator, FlowEdge, FlowNode, NodeKind, Project, ProjectSettings, Timing } from '../model/types';
import { DEFAULT_ACTUATOR_COLOR, defaultTiming, emptyProject, KIND_LABEL, MARKER_LABEL } from '../model/types';
import { normalizeProject } from '../model/normalize';

export const uid = (p: string) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;


// アプリ名を変えても、今まで保存したデータを読めるようにキーは変えない
const STORAGE_KEY = 'timechart-tool:autosave';

interface State {
  project: Project;
  selectedId: string | null;
  /** 複数選択（1つだけなら selectedId と同じ） */
  selectedIds: string[];
  /** ファイルを開くたびに増える（表示の全体フィット用） */
  loadSeq: number;
  setProject: (p: Project) => void;
  loadProject: (p: Project) => void;
  select: (id: string | null) => void;
  setSelection: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  /** 複数のノードをまとめて変える（元に戻すは1回） */
  editNodes: (ids: string[], fn: (n: FlowNode, p: Project) => void) => void;
  /** 貼り付け：新しいIDのノードと矢印を足して、それを選ぶ */
  insertNodes: (nodes: FlowNode[], edges: FlowEdge[]) => void;
  addNode: (kind: NodeKind, position: { x: number; y: number }, variant?: string) => string;
  updateNode: (id: string, patch: Partial<FlowNode>) => void;
  updateTiming: (id: string, patch: Partial<Timing>) => void;
  removeNodes: (ids: string[]) => void;
  moveNodes: (moves: { id: string; position: { x: number; y: number } }[]) => void;
  addEdge: (e: Omit<FlowEdge, 'id'>) => void;
  removeEdges: (ids: string[]) => void;
  addActuator: (a?: Partial<Actuator>) => string;
  updateActuator: (id: string, patch: Partial<Actuator>) => void;
  removeActuator: (id: string) => void;
  addUnit: (name?: string) => string;
  renameUnit: (id: string, name: string) => void;
  moveUnit: (id: string, dir: -1 | 1) => void;
  removeUnit: (id: string) => void;
  updateSettings: (patch: Partial<ProjectSettings>) => void;
  rename: (name: string) => void;
}

function loadAutosave(): Project {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      // 試作した複数案の形式で自動保存されていた場合は、開いていた案を読む
      if (Array.isArray(data?.plans)) return normalizeProject(data.plans[data.activeIdx ?? 0] ?? data.plans[0]);
      return normalizeProject(data);
    }
  } catch {
    /* 読めなければ新規 */
  }
  return emptyProject();
}

export { normalizeProject };

export const useStore = create<State>()(
  temporal(
    (set, get) => {
      const mut = (fn: (p: Project) => void) =>
        set((s) => {
          const p = structuredClone(s.project);
          fn(p);
          return { project: p };
        });

      return {
        project: loadAutosave(),
        selectedId: null,
        selectedIds: [],
        loadSeq: 0,
        setProject: (p) => set({ project: p }),
        loadProject: (p) => set((s) => ({ project: p, selectedId: null, selectedIds: [], loadSeq: s.loadSeq + 1 })),
        select: (id) => set({ selectedId: id, selectedIds: id ? [id] : [] }),
        setSelection: (ids) => {
          const cur = get().selectedIds;
          if (cur.length === ids.length && ids.every((x) => cur.includes(x))) return;
          const prev = get().selectedId;
          set({ selectedIds: ids, selectedId: prev && ids.includes(prev) ? prev : ids[ids.length - 1] ?? null });
        },
        toggleSelect: (id) => {
          const cur = get().selectedIds;
          get().setSelection(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
        },
        editNodes: (ids, fn) => {
          const want = new Set(ids);
          mut((p) => {
            for (const n of p.nodes) if (want.has(n.id)) fn(n, p);
          });
        },
        insertNodes: (nodes, edges) => {
          mut((p) => {
            p.nodes.push(...nodes);
            p.edges.push(...edges);
          });
          set({ selectedIds: nodes.map((n) => n.id), selectedId: nodes.length === 1 ? nodes[0].id : null });
        },

        addNode: (kind, position, variant) => {
          const id = uid('n');
          const p = get().project;
          const count = p.nodes.filter((n) => n.kind === kind).length + 1;
          const node: FlowNode = {
            id,
            kind,
            position,
            label: kind === 'start' || kind === 'end' ? KIND_LABEL[kind] : `${KIND_LABEL[kind]}${count}`,
            timing: defaultTiming(kind),
          };
          if (kind === 'decision') {
            node.branches = ['OK', 'NG'];
            node.selectedBranch = 'OK';
            node.label = `判定${count}`;
            node.timing.fixed = 0.01;
          }
          if (kind === 'loopStart') node.loopCount = 2;
          if (kind === 'loopEnd') {
            // まだ相手のいないループ開始と自動で組にする
            const paired = new Set(p.nodes.filter((n) => n.kind === 'loopEnd').map((n) => n.loopStartId));
            const free = p.nodes.filter((n) => n.kind === 'loopStart' && !paired.has(n.id)).pop();
            if (free) {
              node.loopStartId = free.id;
              node.label = `${free.label} 終了`;
            }
          }
          if (kind === 'marker') {
            // 投入→排出、CT開始→CT終了の順に、まだ無いほうを置く
            const [a, b] = variant === 'ct' ? (['ctStart', 'ctEnd'] as const) : (['in', 'out'] as const);
            const m = p.nodes.some((n) => n.marker === a) ? b : a;
            node.marker = m;
            node.label = MARKER_LABEL[m];
          }
          if (kind === 'action') {
            // 新しい動作は軸の標準値を使う（個別に変えたいときだけ右パネルで切り替える）
            node.useAxis = true;
            if (p.actuators.length) node.actuatorId = p.actuators[0].id;
          }
          mut((q) => q.nodes.push(node));
          set({ selectedId: id, selectedIds: [id] });
          return id;
        },

        updateNode: (id, patch) =>
          mut((p) => {
            const n = p.nodes.find((x) => x.id === id);
            if (n) Object.assign(n, patch);
          }),

        updateTiming: (id, patch) =>
          mut((p) => {
            const n = p.nodes.find((x) => x.id === id);
            if (n) n.timing = { ...n.timing, ...patch };
          }),

        removeNodes: (ids) => {
          const del = new Set(ids);
          mut((p) => {
            p.nodes = p.nodes.filter((n) => !del.has(n.id));
            p.edges = p.edges.filter((e) => !del.has(e.source) && !del.has(e.target));
          });
          const keep = get().selectedIds.filter((x) => !del.has(x));
          set({ selectedIds: keep, selectedId: get().selectedId && del.has(get().selectedId!) ? keep[0] ?? null : get().selectedId });
        },

        moveNodes: (moves) =>
          mut((p) => {
            for (const m of moves) {
              const n = p.nodes.find((x) => x.id === m.id);
              if (n) n.position = { x: Math.round(m.position.x), y: Math.round(m.position.y) };
            }
          }),

        addEdge: (e) =>
          mut((p) => {
            if (e.source === e.target) return;
            const dup = p.edges.some((x) => x.source === e.source && x.target === e.target && (x.sourceHandle ?? null) === (e.sourceHandle ?? null));
            if (!dup) p.edges.push({ ...e, id: uid('e') });
          }),

        removeEdges: (ids) => {
          const del = new Set(ids);
          mut((p) => {
            p.edges = p.edges.filter((e) => !del.has(e.id));
          });
        },

        addActuator: (a) => {
          const id = uid('a');
          const p = get().project;
          mut((q) =>
            q.actuators.push({
              id,
              name: a?.name ?? `アクチュエーター${p.actuators.length + 1}`,
              kind: a?.kind ?? 'cylinder',
              color: a?.color ?? DEFAULT_ACTUATOR_COLOR,
              unitId: a?.unitId,
              timing: a?.timing ?? defaultTiming('action'),
            }),
          );
          return id;
        },
        updateActuator: (id, patch) =>
          mut((p) => {
            const a = p.actuators.find((x) => x.id === id);
            if (a) Object.assign(a, patch);
          }),
        removeActuator: (id) =>
          mut((p) => {
            p.actuators = p.actuators.filter((a) => a.id !== id);
            for (const n of p.nodes) if (n.actuatorId === id) n.actuatorId = undefined;
          }),

        addUnit: (name) => {
          const id = uid('u');
          mut((p) => p.units.push({ id, name: name ?? `ユニット${p.units.length + 1}` }));
          return id;
        },
        renameUnit: (id, name) =>
          mut((p) => {
            const u = p.units.find((x) => x.id === id);
            if (u) u.name = name;
          }),
        moveUnit: (id, dir) =>
          mut((p) => {
            const i = p.units.findIndex((u) => u.id === id);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= p.units.length) return;
            [p.units[i], p.units[j]] = [p.units[j], p.units[i]];
          }),
        removeUnit: (id) =>
          mut((p) => {
            p.units = p.units.filter((u) => u.id !== id);
            for (const a of p.actuators) if (a.unitId === id) a.unitId = undefined;
            for (const n of p.nodes) if (n.unitId === id) n.unitId = undefined;
          }),

        updateSettings: (patch) => mut((p) => (p.settings = { ...p.settings, ...patch })),
        rename: (name) => mut((p) => (p.name = name)),
      };
    },
    {
      partialize: (s) => ({ project: s.project }),
      limit: 200,
      equality: (a, b) => a.project === b.project,
    },
  ),
);

// 自動保存（ブラウザー内）
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s.project));
    } catch {
      /* 容量超過などは無視 */
    }
  }, 300);
});

export const undo = () => useStore.temporal.getState().undo();
export const redo = () => useStore.temporal.getState().redo();
export const clearHistory = () => useStore.temporal.getState().clear();
