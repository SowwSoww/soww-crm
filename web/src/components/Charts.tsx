// Простые графики на SVG без библиотек: столбцы с накоплением, линии, спарклайн
export type Bucket = { from: string; to: string; label: string };
export type Series = { id: string; name: string; color: string; vals: (number | null)[] };

export const short = (n: number) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' млн' : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + ' тыс' : String(Math.round(n * 10) / 10).replace('.', ','));
const axis = (n: number) => short(n).replace(' тыс', 'k').replace(' млн', 'M');

function scale(max: number) {
  if (max <= 0) return { step: 1, top: 4 };
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const step = [0.25, 0.5, 1, 2, 2.5, 5, 10].map(k => k * p).find(s => s * 4 >= max) ?? p * 10;
  return { step, top: step * 4 };
}

export function StackChart({ buckets, series, fmt, partial }: { buckets: Bucket[]; series: Series[]; fmt: (n: number) => string; partial?: boolean }) {
  const W = 900, H = 260, L = 56, B = 26, T = 10;
  const tot = buckets.map((_, i) => series.reduce((a, s) => a + (s.vals[i] ?? 0), 0));
  const { step, top } = scale(Math.max(...tot, 0));
  const bw = (W - L) / Math.max(buckets.length, 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const every = Math.ceil(buckets.length / 14);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="График">
      {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W} y1={y(step * k)} y2={y(step * k)} className="grid" /><text x={L - 6} y={y(step * k) + 4} textAnchor="end" className="ax">{axis(step * k)}</text></g>)}
      {buckets.map((b, i) => {
        let acc = 0;
        const x = L + i * bw + bw * 0.15, w = bw * 0.7;
        return (
          <g key={b.from} opacity={partial && i === buckets.length - 1 ? 0.55 : 1}>
            {series.map(s => {
              const v = s.vals[i] ?? 0; if (!v) return null;
              const y1 = y(acc + v), h = y(acc) - y1; acc += v;
              return <rect key={s.id} x={x} y={y1} width={w} height={Math.max(h, 0.5)} fill={s.color}><title>{`${s.name}, ${b.label}: ${fmt(v)}`}</title></rect>;
            })}
            <title>{`${b.label}: ${fmt(tot[i])}`}</title>
            {i % every === 0 && <text x={x + w / 2} y={H - 8} textAnchor="middle" className="ax">{b.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// Линии. invert: меньше значит лучше (позиция в поиске), ось перевернута
export function LineChart({ buckets, series, fmt, invert, height = 260 }: { buckets: Bucket[]; series: Series[]; fmt: (n: number) => string; invert?: boolean; height?: number }) {
  const W = 900, H = height, L = 56, B = 26, T = 12, R = 12;
  const all = series.flatMap(s => s.vals.filter((v): v is number => v != null && Number.isFinite(v)));
  const lo = invert ? Math.max(Math.min(...all, 1), 1) : 0;
  const { step, top } = scale(Math.max(...all, 0) - (invert ? 0 : 0));
  const maxV = invert ? Math.max(...all, 1) : top;
  const span = Math.max(maxV - (invert ? lo : 0), 1e-9);
  const x = (i: number) => L + (buckets.length > 1 ? i * (W - L - R) / (buckets.length - 1) : (W - L - R) / 2);
  const y = (v: number) => invert ? T + (H - T - B) * ((v - lo) / span) : T + (H - T - B) * (1 - v / top);
  const ticks = invert ? [0, 1, 2, 3, 4].map(k => lo + span * k / 4) : [0, 1, 2, 3, 4].map(k => step * k);
  const every = Math.ceil(buckets.length / 14);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="График">
      {ticks.map((t, k) => <g key={k}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 6} y={y(t) + 4} textAnchor="end" className="ax">{invert ? Math.round(t) : fmt(t).replace(' ₽', '').replace(/ (тыс|млн)/, m => m === ' тыс' ? 'k' : 'M')}</text></g>)}
      {buckets.map((b, i) => i % every === 0 && <text key={b.from} x={x(i)} y={H - 8} textAnchor="middle" className="ax">{b.label}</text>)}
      {series.map(s => {
        const segs: string[][] = [[]];
        s.vals.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { if (segs[segs.length - 1].length) segs.push([]); } else segs[segs.length - 1].push(`${x(i)},${y(v)}`); });
        return (
          <g key={s.id}>
            {segs.filter(p => p.length > 1).map((p, k) => <polyline key={k} points={p.join(' ')} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" />)}
            {s.vals.map((v, i) => v == null || !Number.isFinite(v) ? null : <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={s.color}><title>{`${s.name}, ${buckets[i].label}: ${fmt(v)}`}</title></circle>)}
          </g>
        );
      })}
    </svg>
  );
}

export function Spark({ vals, color }: { vals: (number | null)[]; color: string }) {
  const W = 220, H = 48;
  const v2 = vals.map(v => (v == null || !Number.isFinite(v) ? 0 : v));
  const max = Math.max(...v2, 1e-9);
  const pts = v2.map((v, i) => [v2.length > 1 ? i * W / (v2.length - 1) : W / 2, H - 4 - v / max * (H - 8)]);
  const line = pts.map(p => p.join(',')).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="spark" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${H} ${line} ${W},${H}`} fill={color} opacity=".15" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Legend({ series, onPick, active }: { series: Series[]; onPick?: (id: string) => void; active?: string }) {
  return <div className="legend">{series.map(s => <button key={s.id} className={'lg' + (active === s.id ? ' on' : '')} onClick={() => onPick?.(s.id)}><i style={{ background: s.color }} />{s.name}</button>)}</div>;
}
