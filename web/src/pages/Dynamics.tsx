import SelfNote from '../components/SelfNote';
import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { addDays, fnTotal, int, loadFunnel, loadProducts, loadSales, mskToday, pctOr, rub, total, type Fn, type Product, type Sale } from '../reports';
import CompareChart, { type CompareLine } from '../components/CompareChart';
import { LineChart, Legend, Spark, StackChart, short, type Bucket, type Series } from '../components/Charts';

// Динамика по товарам: заказы, воронка, реклама и позиции в поиске по неделям или дням
const COLORS = ['#00a86b', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b', '#84cc16', '#0ea5e9'];
const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
type Pos = { date: string; product_id: string; query: string; position: number };
type Agg = { amount: number; qty: number; f: ReturnType<typeof fnTotal>; pos: number | null; price: number | null; priceSpp: number | null };
type Kind = 'sum' | 'ratio' | 'pos' | 'price';
type Metric = { id: string; t: string; kind: Kind; v: (a: Agg) => number | null; fmt: (n: number) => string; cell?: (n: number) => string; note?: string };

const pct1 = (n: number) => pctOr(n, 1);
// Цвета показателей на графике сравнения
const MCOLOR: Record<string, string> = {
  amount: '#0f766e', qty: '#00a86b', price: '#dc2626', priceSpp: '#f59e0b', clicks: '#3b82f6', carts: '#8b5cf6', toCart: '#ec4899',
  toOrder: '#0ea5e9', buyouts: '#84cc16', buyoutRate: '#a16207', adCtr: '#14b8a6', spend: '#64748b', drr: '#334155', pos: '#c026d3'
};
const CMP_KEY = 'soww-dyn-compare';
const CMP_DEF = ['qty', 'clicks', 'carts', 'toCart', 'price', 'priceSpp'];
const readCmp = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(CMP_KEY) || 'null'); return Array.isArray(v) ? v.filter(x => x in MCOLOR) : CMP_DEF; } catch { return CMP_DEF; }
};
const METRICS: Metric[] = [
  { id: 'amount', t: 'Заказы, ₽', kind: 'sum', v: a => a.amount, fmt: rub, cell: short },
  { id: 'qty', t: 'Заказы, шт', kind: 'sum', v: a => a.qty, fmt: n => int(n) + ' шт', cell: int },
  { id: 'price', t: 'Цена до СПП', kind: 'price', v: a => a.price, fmt: rub, cell: int, note: 'Цена в кабинете (без СПП): средняя по заказам. В режиме WB + Ozon считается только по WB. Если заказов не было, цены за этот период нет.' },
  { id: 'priceSpp', t: 'Цена с СПП', kind: 'price', v: a => a.priceSpp, fmt: rub, cell: int, note: 'Цена на сайте (с СПП): цена до СПП минус средняя СПП за дни с заказами. Только WB.' },
  { id: 'clicks', t: 'Переходы в карточку', kind: 'sum', v: a => a.f.clicks, fmt: int, note: 'Только WB, Ozon не отдает переходы без Premium.' },
  { id: 'carts', t: 'Корзины', kind: 'sum', v: a => a.f.carts, fmt: int, note: 'Только WB.' },
  { id: 'toCart', t: 'Конверсия в корзину', kind: 'ratio', v: a => a.f.toCart, fmt: pct1, note: 'Корзины ÷ переходы, только WB.' },
  { id: 'toOrder', t: 'Конверсия в заказ', kind: 'ratio', v: a => a.f.toOrder, fmt: pct1, note: 'Заказы ÷ корзины, как в кабинете WB.' },
  { id: 'buyouts', t: 'Выкупы, шт', kind: 'sum', v: a => a.f.buyouts, fmt: int, note: 'По дате заказа, за последние две недели неполные.' },
  { id: 'buyoutRate', t: '% выкупа', kind: 'ratio', v: a => a.f.buyoutRate, fmt: n => pctOr(n), note: 'Выкупы ÷ (выкупы + отмены), WB.' },
  { id: 'adCtr', t: 'CTR рекламы', kind: 'ratio', v: a => a.f.adCtr, fmt: pct1, note: 'Клики ÷ показы рекламных кампаний WB и Ozon.' },
  { id: 'spend', t: 'Расход на рекламу', kind: 'sum', v: a => a.f.ad_spend, fmt: rub, cell: short },
  { id: 'drr', t: 'ДРР', kind: 'ratio', v: a => (a.amount && a.f.ad_spend ? a.f.ad_spend / a.amount : null), fmt: pct1, note: 'Расход на рекламу ÷ заказы в ₽.' },
  { id: 'pos', t: 'Позиция в поиске', kind: 'pos', v: a => a.pos, fmt: n => Math.round(n) + ' место', cell: n => String(Math.round(n)), note: 'Средняя позиция по запросам, которые вносятся в разделе «Позиции и A/B обложек». Чем меньше, тем лучше.' }
];

export default function Dynamics() {
  const today = mskToday();
  const end = addDays(today, -1);
  const [step, setStep] = useState<'week' | 'day'>('week');
  const [span, setSpan] = useState(12);
  const [mp, setMp] = useState<'all' | 'WB' | 'Ozon'>('all');
  const [mid, setMid] = useState('amount');
  const [focus, setFocus] = useState('');
  const [compare, setCompare] = useState(false);
  const [picked, setPicked] = useState<string[]>(readCmp);
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id];
    setPicked(next);
    try { localStorage.setItem(CMP_KEY, JSON.stringify(next)); } catch { /* выбор просто не запомнится */ }
  };
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [pos, setPos] = useState<Pos[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');

  const start = step === 'week' ? addDays(monday(end), -7 * (span - 1)) : addDays(end, -(span - 1));
  const loadFrom = [start, addDays(end, -55)].sort()[0];

  useEffect(() => {
    setSales(null);
    Promise.all([loadSales(loadFrom, today), loadFunnel(loadFrom, today), loadProducts(),
      db.from('search_positions').select('date, product_id, query, position').gte('date', loadFrom).then(r => (r.error ? [] : (r.data ?? []) as Pos[]))])
      .then(([s, f, p, ps]) => { setSales(s); setFunnel(f); setProducts(p); setPos(ps); })
      .catch(e => setErr(msg(e)));
  }, [loadFrom, today]);

  const metric = METRICS.find(m => m.id === mid)!;
  const head = (<>
    <div className="head">
      <h2>Динамика товаров</h2>
      <div className="row">
        <div className="seg">{([[false, 'Один показатель'], [true, 'Сравнить']] as const).map(([v, t]) =>
          <button key={t} aria-pressed={compare === v} onClick={() => setCompare(v)}>{t}</button>)}</div>
        <div className="seg">{([['week', 'По неделям'], ['day', 'По дням']] as const).map(([v, t]) =>
          <button key={v} aria-pressed={step === v} onClick={() => { setStep(v); setSpan(v === 'week' ? 12 : 30); }}>{t}</button>)}</div>
        <select value={span} onChange={e => setSpan(Number(e.target.value))} aria-label="Период">
          {(step === 'week' ? [4, 8, 12, 16, 26] : [14, 30, 60]).map(v => <option key={v} value={v}>{step === 'week' ? `${v} нед.` : `${v} дн.`}</option>)}
        </select>
        <select value={mp} onChange={e => setMp(e.target.value as 'all')} aria-label="Маркетплейс"><option value="all">WB + Ozon</option><option value="WB">WB</option><option value="Ozon">Ozon</option></select>
      </div>
    </div>
    <SelfNote from={start} to={end} mp={mp} />
  </>);
  const chips = compare ? (
    <div className="chips">{METRICS.map(m => <button key={m.id} aria-pressed={picked.includes(m.id)} onClick={() => toggle(m.id)}
      style={picked.includes(m.id) ? { background: MCOLOR[m.id], borderColor: MCOLOR[m.id] } : undefined}>{m.t}</button>)}</div>
  ) : (
    <div className="chips">{METRICS.map(m => <button key={m.id} aria-pressed={m.id === mid} onClick={() => setMid(m.id)}>{m.t}</button>)}</div>
  );
  if (err) return <>{head}<p className="err">{err}</p></>;
  if (!sales) return <>{head}{chips}<p className="mut">Загрузка…</p></>;

  const okMp = (x: { mp: string }) => mp === 'all' || x.mp === mp;
  const sppBy = new Map(funnel.filter(r => r.mp === 'WB' && r.spp != null).map(r => [r.d + '|' + r.product_id, r.spp as number]));
  const agg = (id: string, a: string, b: string): Agg => {
    const okS = (r: Sale) => okMp(r) && (id === '*' || r.product_id === id) && r.d >= a && r.d <= b;
    const s = total(sales, okS);
    const f = fnTotal(funnel, r => okMp(r) && (id === '*' || r.product_id === id) && r.d >= a && r.d <= b, total(sales, r => okS(r) && r.mp === 'WB').cancelled);
    const ps = mp === 'Ozon' ? [] : pos.filter(p => (id === '*' || p.product_id === id) && p.date >= a && p.date <= b);
    // Средняя цена заказа до вычета самовыкупов. СПП взвешиваем по заказам тех дней, где она известна
    const pm = mp === 'Ozon' ? 'Ozon' : 'WB';
    let q = 0, sum = 0, sppSum = 0, sppBase = 0;
    for (const r of sales) {
      if (r.mp !== pm || !okS(r) || !r.rawQty) continue;
      const am = r.rawAmount ?? 0;
      q += r.rawQty; sum += am;
      const spp = pm === 'WB' ? sppBy.get(r.d + '|' + r.product_id) : undefined;
      if (spp != null) { sppSum += am * spp / 100; sppBase += am; }
    }
    const price = q && sum ? sum / q : null;
    return { amount: s.amount, qty: s.qty, f, pos: ps.length ? ps.reduce((x, p) => x + p.position, 0) / ps.length : null,
      price, priceSpp: price != null && sppBase ? price * (1 - sppSum / sppBase) : null };
  };
  const val = (id: string, a: string, b: string) => { const v = metric.v(agg(id, a, b)); return v == null || !Number.isFinite(v) ? null : v; };

  const buckets: Bucket[] = [];
  for (let d = start; d <= end; d = addDays(d, step === 'week' ? 7 : 1)) buckets.push({ from: d, to: step === 'week' ? [addDays(d, 6), end].sort()[0] : d, label: dm(d) });
  const partial = step === 'week' && buckets.length > 0 && buckets[buckets.length - 1].to < addDays(buckets[buckets.length - 1].from, 6);

  const known = new Map(products.map(p => [p.id, p.name]));
  const ids = [...new Set([...products.filter(p => p.is_active).map(p => p.id), ...sales.filter(okMp).map(r => r.product_id)])];
  const name = (id: string) => known.get(id) ?? id;
  const color = (id: string) => COLORS[ids.indexOf(id) % COLORS.length];

  if (compare) {
    const aggs = buckets.map(b => agg(focus || '*', b.from, b.to));
    const lines: CompareLine[] = METRICS.filter(m => picked.includes(m.id)).map(m => {
      const raw = aggs.map(a => { const v = m.v(a); return v == null || !Number.isFinite(v) ? null : v; });
      // Нули до первых данных это «еще не собирали», а не ноль
      const first = raw.findIndex(v => !!v);
      return { id: m.id, name: m.t, color: MCOLOR[m.id], fmt: m.fmt, invert: m.kind === 'pos', group: m.kind === 'price' ? 'price' : m.id,
        skipLast: partial && m.kind === 'sum', vals: raw.map((v, i) => (m.kind === 'sum' && (first < 0 || i < first) ? null : v)) };
    });
    return (
      <>
        {head}
        {chips}
        <div className="card chart-card">
          <div className="row between">
            <h4>Сравнение показателей, {focus ? name(focus) : 'все товары'}</h4>
            <select value={focus} onChange={e => setFocus(e.target.value)} aria-label="Товар">
              <option value="">Все товары</option>
              {ids.filter(Boolean).map(id => <option key={id} value={id}>{name(id)}</option>)}
            </select>
          </div>
          {!lines.length ? <p className="mut">Выбери показатели выше, и они появятся на графике.</p> : <CompareChart buckets={buckets} lines={lines} partial={partial} />}
          <p className="note">У каждой линии свой масштаб: верх графика это ее максимум за период, низ ее минимум. Смотри, что растет и падает вместе, а размер изменений проверяй по цифрам. Обе цены в одном масштабе, поэтому расстояние между ними это СПП.</p>
          {!focus && (picked.includes('price') || picked.includes('priceSpp')) && <p className="note">По всем товарам средняя цена зависит и от того, что именно заказывали. Чтобы увидеть влияние цены, выбери один товар.</p>}
          {partial && <p className="note">Последняя неделя неполная, по {dm(end)}, поэтому у сумм ее нет на графике, цифры есть в таблице.</p>}
        </div>
        {lines.length > 0 && <>
          <h4 className="sec">Цифры по {step === 'week' ? 'неделям' : 'дням'}</h4>
          <div className="tw"><table className="tbl heat">
            <thead><tr><th>Показатель</th>{buckets.map(b => <th key={b.from} className="num">{b.label}</th>)}</tr></thead>
            <tbody>{lines.map(l => <tr key={l.id}><td><i className="dot" style={{ background: l.color }} />{l.name}</td>
              {l.vals.map((v, i) => <td key={i} className="num">{v == null ? '·' : l.fmt(v)}</td>)}</tr>)}</tbody>
          </table></div>
        </>}
        <p className="note">Цена до СПП: в кабинете, средняя по заказам. Цена с СПП: на сайте WB. В режиме WB + Ozon обе цены только по WB. Переходы и корзины тоже только WB. Самовыкупы вычтены из заказов.</p>
      </>
    );
  }

  const weight = (id: string) => total(sales, r => okMp(r) && r.product_id === id && r.d >= start).amount;
  const series: Series[] = ids.map(id => ({ id, name: name(id), color: color(id), vals: buckets.map(b => val(id, b.from, b.to)) }))
    .filter(s => metric.kind === 'sum' || s.vals.some(v => v != null))
    .sort((a, b) => weight(b.id) - weight(a.id));
  const totalLine: Series = { id: '*', name: 'Все товары', color: '#334155', vals: buckets.map(b => val('*', b.from, b.to)) };
  const shown = focus ? series.filter(s => s.id === focus) : series;

  // Карточки: 7 и 28 дней к предыдущим
  const per = (id: string, days: number, back = 0) => { const to = addDays(end, -days * back); return val(id, addDays(to, -days + 1), to); };
  const cell = metric.cell ?? metric.fmt;

  return (
    <>
      {head}
      {chips}
      {metric.note && <p className="note">{metric.note}</p>}
      <div className="tiles">
        <Kpi t="Последние 7 дней" v={per('*', 7)} p={per('*', 7, 1)} m={metric} />
        <Kpi t="Последние 28 дней" v={per('*', 28)} p={per('*', 28, 1)} m={metric} />
      </div>

      <div className="card chart-card">
        <div className="row between">
          <h4>{metric.t}, {focus ? name(focus) : 'все товары'}</h4>
          {focus && <button className="link dark" onClick={() => setFocus('')}>Показать все товары</button>}
        </div>
        {!series.length ? <p className="mut">Нет данных за этот период.</p>
          : metric.kind === 'sum' ? <StackChart buckets={buckets} series={shown} fmt={metric.fmt} partial={partial} />
          : <LineChart buckets={buckets} series={metric.kind === 'price' ? shown : focus ? [totalLine, ...shown] : [totalLine]} fmt={metric.fmt} invert={metric.kind === 'pos'} />}
        <Legend series={metric.kind === 'sum' ? shown : metric.kind === 'price' ? series : [totalLine, ...series]} active={focus} onPick={id => setFocus(id === '*' || focus === id ? '' : id)} />
        {metric.kind !== 'sum' && metric.kind !== 'price' && <p className="note">Темная линия это все товары вместе. Нажми на товар, чтобы сравнить его с общей линией. По одному товару в день цифры скачут из-за малых чисел, по неделям смотреть надежнее.</p>}
        {partial && <p className="note">Последняя неделя неполная, по {dm(end)}.</p>}
      </div>

      <h4 className="sec">Товары, последние 7 и 28 дней к предыдущим</h4>
      <div className="pcards">
        {series.map(s => {
          const a7 = per(s.id, 7), b7 = per(s.id, 7, 1), a28 = per(s.id, 28), b28 = per(s.id, 28, 1);
          return (
            <button key={s.id} className={'pcard' + (focus === s.id ? ' on' : '')} onClick={() => setFocus(focus === s.id ? '' : s.id)}>
              <div className="pc-top"><i style={{ background: s.color }} /><b>{s.name}</b></div>
              <Spark vals={metric.kind === 'pos' ? s.vals.map(v => (v == null ? null : 100 - v)) : s.vals} color={s.color} />
              <div className="pc-nums">
                <div><small>7 дн.</small><span>{a7 == null ? '—' : metric.fmt(a7)}</span><Delta a={a7} b={b7} m={metric} /></div>
                <div><small>28 дн.</small><span>{a28 == null ? '—' : metric.fmt(a28)}</span><Delta a={a28} b={b28} m={metric} /></div>
              </div>
            </button>
          );
        })}
      </div>

      <h4 className="sec">{metric.t} по {step === 'week' ? 'неделям' : 'дням'}</h4>
      <div className="tw"><table className="tbl heat">
        <thead><tr><th>Товар</th>{buckets.map(b => <th key={b.from} className="num">{b.label}</th>)}</tr></thead>
        <tbody>
          {[...series, ...(metric.kind === 'sum' ? [] : [totalLine])].map(s => {
            const vs = s.vals.filter((v): v is number => v != null);
            const max = Math.max(...vs, 1e-9), min = Math.min(...vs, 0);
            const t = (v: number) => (metric.kind === 'pos' ? (max - v) / Math.max(max - min, 1) : v / max);
            const c = s.id === '*' ? '#00a86b' : s.color;
            return <tr key={s.id} className={s.id === '*' ? 'tot' : ''}><td><i className="dot" style={{ background: s.id === '*' ? 'var(--ink)' : s.color }} />{s.name}</td>
              {s.vals.map((v, i) => <td key={i} className="num" style={{ background: v ? `color-mix(in srgb, ${c} ${Math.round(8 + 42 * t(v))}%, transparent)` : undefined }} title={`${s.name}, ${buckets[i].label}: ${v == null ? '—' : metric.fmt(v)}`}>{v == null || (!v && metric.kind === 'sum') ? '·' : cell(v)}</td>)}
            </tr>;
          })}
          {metric.kind === 'sum' && <tr className="tot"><td>Итого</td>{buckets.map((b, i) => { const v = val('*', b.from, b.to); return <td key={i} className="num b">{v ? cell(v) : '·'}</td>; })}</tr>}
        </tbody>
      </table></div>
      <p className="note">Заказы по дате заказа, Москва. Сумма заказов WB в ценах кабинета (без СПП). Нажми на товар, чтобы оставить на графике только его.</p>
    </>
  );
}

function Kpi({ t, v, p, m }: { t: string; v: number | null; p: number | null; m: Metric }) {
  return <div className="tile"><small>{t}</small><b>{v == null ? '—' : m.fmt(v)}</b><Delta a={v} b={p} m={m} /></div>;
}
// Изменение: для сумм в %, для долей в п.п., для позиций в местах (меньше лучше)
function Delta({ a, b, m }: { a: number | null; b: number | null; m: Metric }) {
  if (a == null || b == null || (!a && !b)) return <em className="dl">—</em>;
  if (m.kind === 'sum' || m.kind === 'price') {
    const p = b ? Math.round((a - b) / b * 100) : 100;
    if (m.kind === 'price') return <em className="dl">{p > 0 ? '▲ +' : p < 0 ? '▼ ' : ''}{p}%</em>;
    const good = m.id === 'spend' ? p < 0 : p > 0;
    return <em className={'dl ' + (p ? (good ? 'pos' : 'neg') : '')}>{p > 0 ? '▲ +' : p < 0 ? '▼ ' : ''}{p}%</em>;
  }
  if (m.kind === 'pos') {
    const d = Math.round(b - a);
    return <em className={'dl ' + (d ? (d > 0 ? 'pos' : 'neg') : '')}>{d > 0 ? `▲ на ${d} выше` : d < 0 ? `▼ на ${-d} ниже` : 'без изменений'}</em>;
  }
  const pp = Math.round((a - b) * 1000) / 10;
  const good = m.id === 'drr' ? pp < 0 : pp > 0;
  return <em className={'dl ' + (pp ? (good ? 'pos' : 'neg') : '')}>{pp > 0 ? '▲ +' : pp < 0 ? '▼ ' : ''}{String(pp).replace('.', ',')} п.п.</em>;
}
