import { create } from 'zustand';

/** プロジェクトに入れない、このブラウザーだけの表示の好み（localStorage に保存） */
const KEY = 'timechart-tool:prefs';

interface Prefs {
  /** ホイールを手前に回すと拡大（既定の逆） */
  invertWheelZoom: boolean;
  /** ユニット構成の表示（カード／表） */
  unitView: 'cards' | 'table';
  /** 下パネルをたたんでいる */
  bottomCollapsed: boolean;
  /** フロー図でクリティカルパスを赤で表示する */
  showCritical: boolean;
}

function load(): Prefs {
  const def: Prefs = { invertWheelZoom: true, unitView: 'cards', bottomCollapsed: false, showCritical: true };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return def;
  }
}

export const usePrefs = create<Prefs & { setPref: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...load(),
  setPref: (p) => {
    set(p);
    const { setPref: _, ...rest } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch {
      /* 保存できなくても動作は続ける */
    }
  },
}));
