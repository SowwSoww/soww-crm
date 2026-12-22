import { useState } from 'react';
import type { Bucket } from './Charts';

// Сравнение разных показателей на одном графике. Единицы разные, поэтому у каждой группы свой масштаб от минимума до максимума
export type CompareLine = { id: string; name: string; color: string; group: string; invert?: boolean; skipLast?: boolean; fmt: (n: number) => string; vals: (number | null)[] };

export default function CompareChart({ buckets, lines, partial }: { buckets: Bucket[]; lines: CompareLine[]; partial?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 320, L = 14, R = 14, T = 14, B = 28;
  const n = buckets.length;
  const cur = hover != null && hover < n ? hover : Math.max(0, n - (partial ? 2 : 1));
  const x = (i: number) => (n > 1 ? L + i * (W - L - R) / (n - 1) : W / 2);
  // Неполную неделю у сумм не рисуем: она сплющила бы весь масштаб
  const drawn = lines.map(l => (l.skipLast ? { ...l, vals: l.vals.map((v, i) => (i === n - 1 ? null : v)) } : l));
  const range = new Map<string, [number, number]>();
  for (const l of drawn) for (const v of l.vals) {
    if (v == null) continue;
    const r = range.get(l.group);
    range.set(l.group, r ? [Math.min(r[0], v), Math.max(r[1], v)] : [v, v]);
  }
  const y = (l: CompareLine, v: number) => {
    const [lo, hi] = range.get(l.group)!;
    const k = hi > lo ? (v - lo) / (hi - lo) : 0.5;
    return T + (H - T - B) * (l.invert ? k : 1 - k);
  };
  const every = Math.ceil(n / 14);
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - box.left) / box.width * W;
    setHover(Math.min(n - 1, Math.max(0, Math.round((px - L) / (W - L - R) * (n - 1)))));
  };
  return (
    <>
      <p className="note">{buckets[cur]?.from === buckets[cur]?.to ? 'День' : 'Неделя с'} {buckets[cur]?.label}. Наведи на график, чтобы увидеть цифры за другую дату.</p>
      <div className="cmp-vals">{lines.map(l => {
        const v = l.vals[cur];
        return <div key={l.id}><i style={{ background: l.color }} /><small>{l.name}</small><b>{v == null ? '—' : l.fmt(v)}</b></div>;
      })}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Сравнение показателей" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map(k => <line key={k} x1={L} x2={W - R} y1={T + (H - T - B) * k / 4} y2={T + (H - T - B) * k / 4} className="grid" />)}
        {buckets.map((b, i) => i % every === 0 && <text key={b.from} x={x(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="ax">{b.label}</text>)}
        <line x1={x(cur)} x2={x(cur)} y1={T} y2={H - B} className="cmp-cur" />
        {drawn.map(l => (
          <g key={l.id}>
            {l.vals.map((v, i) => {
              const p = i ? l.vals[i - 1] : null;
              if (v == null || p == null) return null;
              return <line key={i} x1={x(i - 1)} y1={y(l, p)} x2={x(i)} y2={y(l, v)} stroke={l.color} strokeWidth="2.5" strokeLinecap="round" />;
            })}
            {l.vals.map((v, i) => v == null ? null : <circle key={i} cx={x(i)} cy={y(l, v)} r={i === cur ? 5 : 3} fill={l.color}><title>{`${l.name}, ${buckets[i].label}: ${l.fmt(v)}`}</title></circle>)}
          </g>
        ))}
      </svg>
    </>
  );
}
