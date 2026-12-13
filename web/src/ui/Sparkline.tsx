/** Tiny line chart; values may contain nulls (gaps). */
export function Sparkline({ values, zero, color = "var(--aurora)", height = 44 }: { values: (number | null)[]; zero?: boolean; color?: string; height?: number }) {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return null;
  const min = Math.min(...nums, zero ? 0 : Infinity);
  const max = Math.max(...nums, zero ? 0 : -Infinity);
  const span = max - min || 1;
  const w = 100;
  const pts = values.map((v, i) => (v === null ? null : [(i / (values.length - 1)) * w, height - ((v - min) / span) * (height - 4) - 2] as const));
  let d = "";
  let pen = false;
  for (const p of pts) {
    if (!p) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`;
    pen = true;
  }
  const zeroY = height - ((0 - min) / span) * (height - 4) - 2;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden="true">
      {zero && <line x1="0" x2={w} y1={zeroY} y2={zeroY} stroke="rgba(255,255,255,0.18)" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}
