/** 手作業の手の形のアイコン（線だけ。色は文字の色に合わせる） */
const HAND_PATH =
  'M8 13V5.5a1.5 1.5 0 0 1 3 0V11 M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5 M14 10.5V5.5a1.5 1.5 0 0 1 3 0V11 M17 11V8.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7l-3-4.6a1.6 1.6 0 0 1 2.6-1.8L8 13.5';

export function HandIcon({ size = 13 }: { size?: number }) {
  return (
    <svg className="hand-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={HAND_PATH} />
    </svg>
  );
}
