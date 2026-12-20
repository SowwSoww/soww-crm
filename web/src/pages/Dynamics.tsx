import { useEffect, useState } from 'react';
import { msg } from '../db';
import { addDays, int, loadProducts, loadSales, mskToday, rub, type Product, type Sale } from '../reports';

// Динамика продаж по товарам: общий график, карточки товаров со спарклайнами и тепловая таблица по неделям
const COLORS = ['#00a86b', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b', '#84cc16', '#0ea5e9'];
const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const short = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тыс' : String(Math.round(n)));
const chg = (a: number, b: number) => (b ? (a - b) / b : a ? 1 : 0);

type Bucket = { from: string; to: string; label: string };

export default function Dynamics() {
  const today = mskToday();
  const end = addDays(today, -1); // последний полный день
  const [step, setStep] = useState<'week' | 'day'>('week');
  const [span, setSpan] = useState(12); // недель или дней
  const [mp, setMp] = useState<'all' | 'WB' | 'Ozon'>('all');
  const [metric, setMetric] = useState<'amount' | 'qty'>('amount');
  const [focus, setFocus] = useState('');
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');

  const start = step === 'week' ? addDays(monday(end), -7 * (span - 1)) : addDays(end, -(span - 1));
  const loadFrom = [start, addDays(end, -55)].sort()[0];

  useEffect(() => {
    setSales(null);
    Promise.all([loadSales(loadFrom, today), loadProducts()])
      .then(([s, p]) => { setSales(s); setProducts(p); })
      .catch(e => setErr(msg(e)));
  }, [loadFrom, today]);

  const head = (
    <div className="head">
      <h2>Динамика товаров</h2>
      <div className="row">
        <div className="seg">{([['week', 'По неделям'], ['day', 'По дням']] as const).map(([v, t]) =>
          <button key={v} aria-pressed={step === v} onClick={() => { setStep(v); setSpan(v === 'week' ? 12 : 30); }}>{t}</button>)}</div>
        <select value={span} onChange={e => setSpan(Number(e.target.value))} aria-label="Период">
          {(step === 'week' ? [4, 8, 12, 16, 26] : [14, 30, 60]).map(v => <option key={v} value={v}>{step === 'week' ? `${v} нед.` : `${v} дн.`}</option>)}
        </select>
        <select value={mp} onChange={e => setMp(e.target.value as 'all')} aria-label="Маркетплейс"><option value="all">WB + Ozon</option><option value="WB">WB</option><option value="Ozon">Ozon</option></select>
        <div className="seg">{([['amount', '₽'], ['qty', 'шт']] as const).map(([v, t]) =>
          <button key={v} aria-pressed={metric === v} onClick={() => setMetric(v)}>{t}</button>)}</div>
      </div>
    </div>
  );
  if (err) return <>{head}<p className="err">{err}</p></>;
  if (!sales) return <>{head}<p className="mut">Загрузка…</p></>;

  const val = (r: Sale) => (metric === 'amount' ? r.amount : r.qty);
  const fmt = metric === 'amount' ? rub : (v: number) => int(v) + ' шт';
  const okMp = (r: Sale) => mp === 'all' || r.mp === mp;
  const sum = (f: (r: Sale) => boolean) => sales.reduce((a, r) => (okMp(r) && f(r) ? a + val(r) : a), 0);

  // Отрезки графика
  const buckets: Bucket[] = [];
  for (let d = start; d <= end; d = addDays(d, step === 'week' ? 7 : 1)) {
    const to = step === 'week' ? [addDays(d, 6), end].sort()[0] : d;
    buckets.push({ from: d, to, label: step === 'week' ? dm(d) : dm(d) });
  }
  // Товары: из справочника + все, что встречается в продажах
  const known = new Map(products.map(p => [p.id, p.name]));
  const ids = [...new Set([...products.filter(p => p.is_active).map(p => p.id), ...sales.filter(okMp).map(r => r.product_id)])];
  const name = (id: string) => known.get(id) ?? id;
  const color = (id: string) => COLORS[ids.indexOf(id) % COLORS.length];
  const series = ids.map(id => ({ id, vals: buckets.map(b => sum(r => r.product_id === id && r.d >= b.from && r.d <= b.to)) }))
    .sort((a, b) => b.vals.reduce((x, y) => x + y, 0) - a.vals.reduce((x, y) => x + y, 0));
  const totals = buckets.map((_, i) => series.reduce((a, s) => a + s.vals[i], 0));
  const partial = step === 'week' && buckets.length > 0 && buckets[buckets.length - 1].to < addDays(buckets[buckets.length - 1].from, 6);

  // Сравнение периодов для карточек
  const per = (id: string, days: number, back = 0) => {
    const to = addDays(end, -days * back); const from = addDays(to, -days + 1);
    return sum(r => (id === '*' || r.product_id === id) && r.d >= from && r.d <= to);
  };
  const full = partial ? totals.slice(0, -1) : totals;
  const all7 = per('*', 7); const all28 = per('*', 28);
  const shown = focus ? series.filter(s => s.id === focus) : series;

  return (
    <>
      {head}
      <div className="tiles">
        <Kpi t="Последние 7 дней" v={fmt(all7)} d={chg(all7, per('*', 7, 1))} />
        <Kpi t="Последние 28 дней" v={fmt(all28)} d={chg(all28, per('*', 28, 1))} />
        <Kpi t={`В среднем за ${step === 'week' ? 'неделю' : 'день'}`} v={fmt(full.reduce((a, b) => a + b, 0) / Math.max(1, full.length))} />
      </div>

      <div className="card chart-card">
        <div className="row between">
          <h4>{focus ? name(focus) : 'Все товары'}, {metric === 'amount' ? 'заказы в ₽' : 'заказы в шт'}</h4>
          {focus && <button className="link dark" onClick={() => setFocus('')}>Показать все товары</button>}
        </div>
        <StackChart buckets={buckets} series={shown.map(s => ({ ...s, color: color(s.id), name: name(s.id) }))} fmt={fmt} partial={partial} />
        <div className="legend">{shown.map(s => <button key={s.id} className="lg" onClick={() => setFocus(focus === s.id ? '' : s.id)}><i style={{ background: color(s.id) }} />{name(s.id)}</button>)}</div>
        {partial && <p className="note">Последняя неделя неполная, по {dm(end)}.</p>}
      </div>

      <h4 className="sec">Товары, последние 7 и 28 дней к предыдущим</h4>
      <div className="pcards">
        {series.map(s => {
          const a7 = per(s.id, 7), b7 = per(s.id, 7, 1), a28 = per(s.id, 28), b28 = per(s.id, 28, 1);
          return (
            <button key={s.id} className={'pcard' + (focus === s.id ? ' on' : '')} onClick={() => setFocus(focus === s.id ? '' : s.id)}>
              <div className="pc-top"><i style={{ background: color(s.id) }} /><b>{name(s.id)}</b></div>
              <Spark vals={s.vals} color={color(s.id)} />
              <div className="pc-nums">
                <div><small>7 дн.</small><span>{fmt(a7)}</span><Delta d={chg(a7, b7)} has={!!(a7 || b7)} /></div>
                <div><small>28 дн.</small><span>{fmt(a28)}</span><Delta d={chg(a28, b28)} has={!!(a28 || b28)} /></div>
                <div><small>Доля 28 дн.</small><span>{all28 ? Math.round(a28 / all28 * 100) + '%' : '—'}</span></div>
              </div>
            </button>
          );
        })}
      </div>

      <h4 className="sec">По {step === 'week' ? 'неделям' : 'дням'}</h4>
      <div className="tw"><table className="tbl heat">
        <thead><tr><th>Товар</th>{buckets.map(b => <th key={b.from} className="num">{b.label}</th>)}<th className="num">Итого</th></tr></thead>
        <tbody>
          {series.map(s => {
            const max = Math.max(...s.vals, 1);
            return <tr key={s.id}><td><i className="dot" style={{ background: color(s.id) }} />{name(s.id)}</td>
              {s.vals.map((v, i) => <td key={i} className="num" style={{ background: v ? `color-mix(in srgb, ${color(s.id)} ${Math.round(8 + 42 * v / max)}%, transparent)` : undefined }} title={`${name(s.id)}, ${buckets[i].label}: ${fmt(v)}`}>{v ? (metric === 'amount' ? short(v) : int(v)) : '·'}</td>)}
              <td className="num b">{metric === 'amount' ? short(s.vals.reduce((a, b) => a + b, 0)) : int(s.vals.reduce((a, b) => a + b, 0))}</td></tr>;
          })}
          <tr className="tot"><td>Итого</td>{totals.map((v, i) => <td key={i} className="num b">{metric === 'amount' ? short(v) : int(v)}</td>)}<td className="num b">{metric === 'amount' ? short(totals.reduce((a, b) => a + b, 0)) : int(totals.reduce((a, b) => a + b, 0))}</td></tr>
        </tbody>
      </table></div>
      <p className="note">Заказы по дате заказа, Москва. Сумма заказов WB в ценах кабинета (без СПП), как в отчете воронки WB. Нажми на товар, чтобы увидеть только его.</p>
    </>
  );
}

function Kpi({ t, v, d }: { t: string; v: string; d?: number }) {
  return <div className="tile"><small>{t}</small><b>{v}</b>{d !== undefined && <Delta d={d} has />}</div>;
}
function Delta({ d, has }: { d: number; has: boolean }) {
  if (!has) return <em className="dl">—</em>;
  const p = Math.round(d * 100);
  return <em className={'dl ' + (p > 0 ? 'pos' : p < 0 ? 'neg' : '')}>{p > 0 ? '▲ +' : p < 0 ? '▼ ' : ''}{p}%</em>;
}

function Spark({ vals, color }: { vals: number[]; color: string }) {
  const W = 220, H = 48, max = Math.max(...vals, 1);
  const pts = vals.map((v, i) => [vals.length > 1 ? i * W / (vals.length - 1) : W / 2, H - 4 - v / max * (H - 8)]);
  const line = pts.map(p => p.join(',')).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="spark" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${H} ${line} ${W},${H}`} fill={color} opacity=".15" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function StackChart({ buckets, series, fmt, partial }: { buckets: Bucket[]; series: { id: string; name: string; color: string; vals: number[] }[]; fmt: (n: number) => string; partial: boolean }) {
  const W = 900, H = 260, L = 56, B = 26, T = 10;
  const tot = buckets.map((_, i) => series.reduce((a, s) => a + s.vals[i], 0));
  const max = Math.max(...tot, 1);
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return Math.ceil(max / p / 2) * p * 2 / 4; })();
  const top = nice * 4;
  const bw = (W - L) / Math.max(buckets.length, 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const every = Math.ceil(buckets.length / 14);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="График заказов">
      {[0, 1, 2, 3, 4].map(k => <g key={k}><line x1={L} x2={W} y1={y(nice * k)} y2={y(nice * k)} className="grid" /><text x={L - 6} y={y(nice * k) + 4} textAnchor="end" className="ax">{short(nice * k).replace(' тыс', 'k').replace(' млн', 'M')}</text></g>)}
      {buckets.map((b, i) => {
        let acc = 0;
        const x = L + i * bw + bw * 0.15, w = bw * 0.7;
        return (
          <g key={b.from} opacity={partial && i === buckets.length - 1 ? 0.55 : 1}>
            {series.map(s => {
              const v = s.vals[i]; if (!v) return null;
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
