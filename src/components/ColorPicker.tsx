import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ACTUATOR_COLORS } from '../model/types';

/** 色の四角。クリックすると決まった色の選択肢が開き、「その他の色…」で好きな色も選べる */
export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const custom = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const cur = value.toLowerCase();

  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || pop.current?.contains(t)) return;
      setPos(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPos(null);
    const off = () => setPos(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', off);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', off);
      document.removeEventListener('scroll', close, true);
    };
  }, [pos]);

  const open = () => {
    if (pos) return setPos(null);
    const r = btn.current!.getBoundingClientRect();
    // 下に入りきらなければ上に開く（選択肢の高さは約 100px）
    const below = r.bottom + 110 < window.innerHeight;
    setPos({ x: Math.min(r.left, window.innerWidth - 170), y: below ? r.bottom + 4 : r.top - 106 });
  };

  return (
    <>
      <button ref={btn} type="button" className="color-swatch" style={{ background: value }} title="色を選ぶ" aria-label="色を選ぶ" onClick={open} />
      {pos &&
        createPortal(
          <div ref={pop} className="color-pop" style={{ left: pos.x, top: pos.y }}>
            <div className="color-grid">
              {ACTUATOR_COLORS.map(([name, c]) => (
                <button
                  key={c}
                  type="button"
                  className={`color-swatch ${c === cur ? 'is-cur' : ''}`}
                  style={{ background: c }}
                  title={name}
                  aria-label={name}
                  onClick={() => {
                    onChange(c);
                    setPos(null);
                  }}
                />
              ))}
            </div>
            <button type="button" className="color-more" onClick={() => custom.current?.click()}>その他の色…</button>
            <input ref={custom} type="color" className="color-native" value={value} onChange={(e) => onChange(e.target.value)} />
          </div>,
          document.body,
        )}
    </>
  );
}
