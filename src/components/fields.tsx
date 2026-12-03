import { useEffect, useState } from 'react';
import { useStore } from '../store/projectStore';

/** 入力中は文字列のまま持ち、確定（blur/Enter）で数値にする */
export function NumField({
  value,
  onChange,
  unit,
  scale = 1,
  step,
  min = 0,
  width,
  title,
}: {
  value: number;
  onChange: (v: number) => void;
  unit?: string;
  scale?: number;
  step?: number;
  min?: number;
  width?: number;
  title?: string;
}) {
  const shown = round(value * scale);
  const [text, setText] = useState(String(shown));
  useEffect(() => setText(String(shown)), [shown]);
  const commit = () => {
    const v = parseFloat(text);
    if (Number.isFinite(v) && v >= min) {
      if (round(v) !== shown) onChange(v / scale);
    } else setText(String(shown));
  };
  return (
    <span className="numfield" title={title}>
      <input
        type="number"
        value={text}
        step={step ?? 'any'}
        style={width ? { width } : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

const round = (x: number) => Math.round(x * 1e6) / 1e6;

/** 時間入力の矢印キー・ホイール・スピンの増減幅（0.1 s） */
export const TIME_STEP_S = 0.1;
/** エレキ時間の増減幅（0.001 s） */
export const ELEC_STEP_S = 0.001;

/** 表示単位（s / ms）に合わせた時間入力 */
export function TimeField({ stepS = TIME_STEP_S, ...props }: { value: number; onChange: (v: number) => void; width?: number; title?: string; /** 増減幅 [s] */ stepS?: number }) {
  const unit = useStore((s) => s.project.settings.displayUnit);
  const scale = unit === 'ms' ? 1000 : 1;
  return <NumField {...props} unit={unit} scale={scale} step={round(stepS * scale)} />;
}

export function TextField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      type="text"
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onChange(text)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
