import { useEffect, useRef, useState } from 'react';
import type { Bucket } from './Charts';

// Сравнение показателей: у каждого своя дорожка со своей шкалой, даты общие. Столбцы от нуля, линии от минимума до максимума
export type CompareLine = { id: string; name: string; color: string; group: string; bar?: boolean; invert?: boolean; fmt: (n: number) => string; cell: (n: number) => string; vals: (number | null)[] };

export default function CompareChart({ buckets, lines, partial }: { buckets: Bucket[]; lines: CompareLine[]; partial?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const [W, setW] = useState(640);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(e => setW(Math.max(200, Math.round(e[0].contentRect.width))));
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const n = buckets.length, slot = W / Math.max(n, 1);
  const cur = hover != null && hover < n ? hover : Math.max(0, n - (partial ? 2 : 1));
  const x = (i: number) => (i + 0.5) * slot;
  const lanes: CompareLine[][] = [];
  for (const l of lines) { const g = lanes.find(a => a[0].group === l.group); if (g) g.push(l); else lanes.push([l]); }
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setHover(Math.min(n - 1, Math.max(0, Math.floor((e.clientX - b.left) / slot))));
  };
  const every = Math.ceil(44 / slot);
  const dates = (
    <svg width={W} height={22} className="cmp-svg" aria-hidden="true">
      {buckets.map((b, i) => (i === cur || (i % every === 0 && Math.abs(i - cur) >= every)) &&
        <text key={b.from} x={Math.min(W - 17, Math.max(17, x(i)))} y={15} textAnchor="middle" className={i === cur ? 'cmp-on' : 'cmp-tx'}>{b.label}</text>)}
    </svg>
  );
  return (
    <div ref={box} className="cmp" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
      {dates}
      {lanes.map(lane => {
        const all = lane.flatMap(l => l.vals.filter((v): v is number => v != null));
        const bar = !!lane[0].bar, T = 20, B = lane.length > 1 ? 20 : 6, H = lane.length > 1 ? 130 : 88;
        const lo = bar ? 0 : Math.min(...all), hi = Math.max(...all);
        const y = (l: CompareLine, v: number) => { const k = hi > lo ? (v - lo) / (hi - lo) : bar ? 0 : 0.5; return T + (H - T - B) * (l.invert ? k : 1 - k); };
        const fits = slot >= Math.max(...lane.flatMap(l => l.vals.map(v => (v == null ? 0 : l.cell(v).length)))) * 6.6 + 4;
        return (
          <div key={lane[0].group} className="cmp-lane">
            <div className="cmp-head">{lane.map(l => { const v = l.vals[cur];
              return <span key={l.id}><i style={{ background: l.color }} />{l.name} <b>{v == null ? 'нет данных' : l.fmt(v)}</b></span>; })}</div>
            <svg width={W} height={H} className="cmp-svg" role="img" aria-label={lane.map(l => l.name).join(', ')}>
              <rect x={cur * slot} y={0} width={slot} height={H} className="cmp-col" />
              {bar && <line x1={0} x2={W} y1={H - B} y2={H - B} className="cmp-base" />}
              {lane.map((l, li) => (
                <g key={l.id}>
                  {l.vals.map((v, i) => {
                    if (v == null) return null;
                    if (bar) { const w = Math.min(slot * 0.62, 40), t = y(l, v);
                      return <rect key={i} x={x(i) - w / 2} y={t} width={w} height={Math.max(H - B - t, 1)} rx={Math.min(3, w / 4)} fill={l.color} opacity={partial && i === n - 1 ? 0.4 : 1} />; }
                    const p = i ? l.vals[i - 1] : null;
                    return <g key={i}>
                      {p != null && <line x1={x(i - 1)} y1={y(l, p)} x2={x(i)} y2={y(l, v)} stroke={l.color} strokeWidth="2" strokeLinecap="round" />}
                      <circle cx={x(i)} cy={y(l, v)} r={slot < 14 ? 2 : 4} fill={l.color} />
                    </g>;
                  })}
                  {l.vals.map((v, i) => v != null && (fits || i === cur) &&
                    <text key={i} x={Math.min(W - l.cell(v).length * 3.6, Math.max(l.cell(v).length * 3.6, x(i)))} y={li ? y(l, v) + 17 : y(l, v) - 7} textAnchor="middle" className={i === cur ? 'cmp-on' : 'cmp-tx'}>{l.cell(v)}</text>)}
                </g>
              ))}
            </svg>
          </div>
        );
      })}
      {dates}
    </div>
  );
}
