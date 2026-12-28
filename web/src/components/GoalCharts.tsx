import { useState } from 'react';
import { pctOr } from '../reports';

// Раздел «Цели», вид «Графики»: воронка с заливкой до цели и все показатели по неделям с общей подсветкой недели
export type Stage = { t: string; v: number | null; goal: number | null; conv?: { t: string; v: number | null; goal: number | null } };
export type Panel = { id: string; t: string; vals: (number | null)[]; goal: number | null; fmt: (n: number) => string; bar: boolean; low?: boolean };
const num = (n: number) => Math.round(n).toLocaleString('ru-RU');
const FILL = 'light-dark(#8fdcbc, #0f6b49)';

export function GoalFunnel({ stages }: { stages: Stage[] }) {
  const worst = stages.flatMap(s => (s.conv && s.conv.v != null && s.conv.goal ? [{ ...s.conv, k: s.conv.v / s.conv.goal }] : [])).sort((a, b) => a.k - b.k)[0];
  const cut = 36 / stages.length; // насколько сужается каждая ступень, в процентах ширины
  return (
    <>
      {worst && worst.k < 0.995 && <p style={{ margin: '0 0 10px' }}>Узкое место: <b>{worst.t}</b>, {pctOr(worst.v, 1)} при цели {pctOr(worst.goal, 1)}</p>}
      {stages.map((s, i) => {
        const a = cut * i, b = cut * (i + 1), done = s.v != null && s.goal ? s.v / s.goal : null;
        return (
          <div key={s.t} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 11fr) minmax(0, 4fr)', columnGap: 8, alignItems: 'center' }}>
            {s.conv && <div style={{ gridColumn: '1 / -1', textAlign: 'center', fontSize: 13, padding: '4px 0' }}>
              ↓ {s.conv.t} <b>{pctOr(s.conv.v, 1)}</b>{s.conv.goal != null && s.conv.v != null && <span className={s.conv.v >= s.conv.goal ? 'pos' : 'neg'}> цель {pctOr(s.conv.goal, 1)}</span>}</div>}
            <div style={{ gridColumn: 1, fontSize: 14 }}>{s.t}</div>
            <div style={{ position: 'relative', height: 46, background: 'light-dark(#e9efec, #17342a)', clipPath: `polygon(${a}% 0, ${100 - a}% 0, ${100 - b}% 100%, ${b}% 100%)`, display: 'grid', placeItems: 'center' }}>
              <i style={{ position: 'absolute', top: 0, bottom: 0, left: a + '%', width: (100 - 2 * a) * Math.min(done ?? 0, 1) + '%', background: FILL }} />
              <b style={{ position: 'relative', fontSize: 18 }}>{s.v == null ? '—' : num(s.v)}</b>
            </div>
            <div style={{ fontSize: 13, textAlign: 'right' }}>{done == null ? <span className="mut">цели нет</span> : <><b className={done >= 1 ? 'pos' : 'neg'}>{pctOr(done)} цели</b><br /><span className="mut">нужно {num(s.goal!)}</span></>}</div>
          </div>
        );
      })}
    </>
  );
}

export function GoalPanels({ weeks, panels, onPick }: { weeks: string[]; panels: Panel[]; onPick: (id: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const cur = hover ?? weeks.length - 1;
  const W = 260, H = 104, B = 16, T = 8, bw = W / Math.max(weeks.length, 1);
  return (
    <>
      <p className="mut" style={{ margin: '0 0 10px' }}>Неделя <b style={{ color: 'var(--ink)' }}>{weeks[cur]}</b>, пунктир это цель</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }} onPointerLeave={() => setHover(null)}>
        {panels.map(p => {
          const v = p.vals[cur]; const top = Math.max(...p.vals.map(x => x ?? 0), p.goal ?? 0, 1e-9) * 1.06;
          const y = (n: number) => T + (H - T - B) * (1 - n / top), x = (i: number) => bw * (i + 0.5);
          const ok = v == null || p.goal == null ? null : p.low ? v <= p.goal : v >= p.goal;
          const d = v == null || !p.goal ? null : p.bar ? v / p.goal - 1 : v - p.goal;
          return (
            <div key={p.id} className="card" style={{ padding: 12 }}>
              <button className="link dark" style={{ padding: 0, minHeight: 28, fontSize: 13 }} title="Открыть в таблице по товарам" onClick={() => onPick(p.id)}>{p.t}</button>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                <b style={{ fontSize: 20, whiteSpace: 'nowrap' }}>{v == null ? '—' : p.fmt(v)}</b>
                {d != null && <b className={ok ? 'pos' : 'neg'} style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{d > 0 ? '+' : ''}{(d * 100).toFixed(p.bar ? 0 : 1).replace('.', ',')}{p.bar ? '%' : ' п.п.'}</b>}
              </div>
              <small className="mut">{p.goal == null ? 'цели нет' : `цель ${p.fmt(p.goal)}${p.bar ? ' в неделю' : ''}`}</small>
              <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', display: 'block', marginTop: 6 }} role="img" aria-label={`${p.t} по неделям`}>
                <rect x={bw * cur} y={0} width={bw} height={H - B} fill="var(--ink)" opacity=".06" />
                <line x1={0} x2={W} y1={H - B} y2={H - B} stroke="var(--line)" />
                {p.bar ? p.vals.map((n, i) => n != null && <rect key={i} x={bw * i + 3} y={y(n)} width={bw - 6} height={H - B - y(n)} rx={2} fill="var(--em)" opacity={i === cur ? 1 : 0.45} />)
                  : <>{p.vals.map((n, i) => { const q = p.vals[i - 1]; return n != null && q != null ? <line key={i} x1={x(i - 1)} y1={y(q)} x2={x(i)} y2={y(n)} stroke="var(--em)" strokeWidth={2} strokeLinecap="round" /> : null; })}
                    {p.vals.map((n, i) => n != null && <circle key={i} cx={x(i)} cy={y(n)} r={i === cur ? 5 : 3} fill="var(--em)" stroke="var(--bg)" strokeWidth={1.5} />)}</>}
                {p.goal != null && <line x1={0} x2={W} y1={y(p.goal)} y2={y(p.goal)} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="5 4" />}
                <text x={0} y={H - 3} fontSize={11} fill="var(--mut)">{weeks[0]?.slice(0, 5)}</text>
                <text x={W} y={H - 3} fontSize={11} fill="var(--mut)" textAnchor="end">{weeks[weeks.length - 1]?.slice(0, 5)}</text>
                {weeks.map((w, i) => <rect key={w} x={bw * i} y={0} width={bw} height={H} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />)}
              </svg>
            </div>
          );
        })}
      </div>
    </>
  );
}
