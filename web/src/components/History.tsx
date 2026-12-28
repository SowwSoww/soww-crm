import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, int, loadFunnel, loadProducts, loadSales, mskToday, pctOr, rub, type Fn, type Product, type Sale } from '../reports';
import { calc, parse, type Row } from '../pages/Unit';
import { avgPriceByDay, loadPrices, priceByDay, zones, type Order } from '../history';

// История: заказы и реклама по дням, фоном цена товара, флажками действия. Всё на одной шкале в рублях.
interface Act { id: string; date: string; text: string; product: string }
const KEY = 'history_events', START = '2026-11-01';
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const T = 58, H = 316, B = 288, L = 34, HEAD = 34;
const AD = 0.15; // Реклама в марже: 15% от цены
// Названия товаров в листе «Юнит-экономика» короче, чем в CRM, поэтому ищем по началу слова
const UNIT: Record<string, string> = { inositol: 'инозитол', collagen: 'коллаген', magncomplex: 'магний', multivitamin: 'мультивитамин', giftboxshe: 'набор she', chrompicolinat: 'пиколинат', probioticprebiotic: 'пробиотик', chlorophyll: 'хлорофилл' };

export default function History() {
  const { level } = useSession();
  const editable = level('dyn') === 'edit' || level('call') === 'edit';
  const today = mskToday(), end = addDays(today, -1);
  const [span, setSpan] = useState<'all' | '30'>('all');
  const [mp, setMp] = useState<'all' | 'WB' | 'Ozon'>('WB');
  const [focus, setFocus] = useState('');
  const [priceOf, setPriceOf] = useState('magncomplex');
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [acts, setActs] = useState<Act[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [unit, setUnit] = useState<{ list: Row[]; tax: number }>({ list: [], tax: 0 });
  const [form, setForm] = useState<Act | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cur, setCur] = useState('');
  const [W, setW] = useState(640);
  const box = useRef<HTMLDivElement>(null);

  const loadActs = async () => {
    const { data, error } = await db.from('settings').select('value').eq('key', KEY).maybeSingle();
    if (error) throw error;
    const list = (Array.isArray(data?.value) ? data.value : []) as Act[];
    return list.sort((a, b) => a.date.localeCompare(b.date));
  };
  useEffect(() => {
    Promise.all([loadSales(START, today), loadFunnel(START, today), loadProducts(), loadActs()])
      .then(([s, f, p, a]) => { setSales(s); setFunnel(f); setProducts(p); setActs(a); }).catch(e => setErr(msg(e)));
  }, [today]);
  // Без ставок график работает как раньше, просто без маржи
  useEffect(() => {
    db.from('sheet_reports').select('rows').eq('tab', 'Юнит-экономика').maybeSingle().then(({ data }) => { if (data) setUnit(parse(data.rows as string[][])); });
  }, []);
  const priced = focus || priceOf, priceMp = mp === 'Ozon' ? 'Ozon' : 'WB';
  useEffect(() => {
    let live = true;
    setOrders([]);
    loadPrices(priced, priceMp, START).then(o => { if (live) setOrders(o); }).catch(e => { if (live) setErr(msg(e)); });
    return () => { live = false; };
  }, [priced, priceMp]);
  const ready = !!sales;
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(e => setW(Math.max(280, Math.round(e[0].contentRect.width))));
    o.observe(box.current);
    return () => o.disconnect();
  }, [ready]);

  // Заказы маркетплейса могли начать собирать позже: до этого дня сравнивать нечестно, поэтому график начинаем с него
  const since = (m: string) => (sales ?? []).filter(r => r.mp === m && r.qty > 0).reduce((a, r) => (r.d < a ? r.d : a), end);
  const need = mp === 'all' ? [since('WB'), since('Ozon')].sort()[1] : since(mp);
  const start = [START, need, span === '30' ? addDays(end, -29) : START].sort()[2];
  const days = useMemo(() => { const a: string[] = []; for (let d = start; d <= end; d = addDays(d, 1)) a.push(d); return a; }, [start, end]);
  const okP = (r: { mp: string; product_id: string }) => (mp === 'all' || r.mp === mp) && (!focus || r.product_id === focus);
  const sum = <R extends { d: string; mp: string; product_id: string }>(rows: R[], v: (r: R) => number) => {
    const m = new Map<string, number>(); rows.filter(okP).forEach(r => m.set(r.d, (m.get(r.d) ?? 0) + v(r))); return days.map(d => m.get(d) ?? 0);
  };
  const amount = sum(sales ?? [], r => r.amount), qty = sum(sales ?? [], r => r.qty), ads = sum(funnel, r => r.ad_spend);
  // Расходы на рекламу в CRM тоже собираются не с первого дня: до этой даты показываем «нет данных», а не ноль
  const adOf = (m: string) => funnel.filter(r => r.mp === m && r.ad_spend > 0).reduce((a, r) => (r.d < a ? r.d : a), end);
  const adFrom = mp === 'all' ? [adOf('WB'), adOf('Ozon')].sort()[1] : adOf(mp);
  // Среднюю считаем с начала истории, чтобы на «30 дней» набор товаров был тем же
  const base = [START, need].sort()[1];
  const avg = useMemo(() => {
    if (priced) return null;
    const all: string[] = []; for (let d = base; d <= end; d = addDays(d, 1)) all.push(d);
    const r = avgPriceByDay(orders, all);
    return { ids: r.ids, prices: r.prices.slice(-days.length) };
  }, [priced, orders, base, end, days]);
  const prices = useMemo(() => avg ? avg.prices : priceByDay(orders, days), [avg, orders, days]);
  const zs = useMemo(() => zones(prices), [prices]);
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  const shown = acts.filter(a => a.date >= start && a.date <= end && (!a.product || !focus || a.product === focus));

  if (err && !sales) return <p className="err">{err}</p>;
  if (!sales) return <p className="mut">Загрузка…</p>;

  const n = days.length, slot = (W - L) / Math.max(n, 1), x = (i: number) => L + (i + 0.5) * slot, w = Math.min(slot * 0.74, 26);
  const top = Math.max(...amount, ...ads, 1);
  const step = [1000, 2000, 5000, 10000, 20000, 50000, 100000].find(s => top / s <= 5) ?? 200000;
  const y = (v: number) => B - v / top * (B - T - HEAD);
  const best = amount.indexOf(Math.max(...amount));
  const at = days.indexOf(cur) >= 0 ? days.indexOf(cur) : best;
  const ps = prices.filter((p): p is number => p != null), lo = Math.min(...ps), hi = Math.max(...ps);
  const shade = (p: number) => 0.06 + 0.2 * (hi > lo ? (p - lo) / (hi - lo) : 0.4);
  // Маржа после рекламы (AD) и налога при этой цене. Формула и ставки те же, что в «Юнит-экономике»
  const rate = priced && UNIT[priced] ? unit.list.find(r => r.mp === priceMp && r.name.toLowerCase().startsWith(UNIT[priced])) : undefined;
  const marginAt = (p: number | null) => (rate && rate.cost > 0 && p ? calc({ ...rate, price: p, drr: AD }, unit.tax, 0).margin : null);
  const every = Math.ceil(46 / slot);
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / slot);
    setCur(days[Math.min(n - 1, Math.max(0, i))]);
  };
  // Соседние флажки не должны накрывать друг друга: второй опускаем ниже
  const flags = shown.map((a, k) => ({ a, k, i: days.indexOf(a.date), low: false }));
  flags.forEach((f, k) => { const p = flags[k - 1]; f.low = !!p && !p.low && x(f.i) - x(p.i) < 22; });

  const store = async (change: (list: Act[]) => Act[]) => {
    setBusy(true); setErr('');
    try {
      // Берем свежий список, чтобы не затереть действие, которое добавил кто-то другой
      const next = change(await loadActs()).sort((a, b) => a.date.localeCompare(b.date));
      const { error } = await db.from('settings').upsert({ key: KEY, value: next });
      if (error) throw error;
      setActs(next); setForm(null);
    } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const save = (e: FormEvent) => {
    e.preventDefault(); if (!form) return;
    const a = { ...form, text: form.text.trim() };
    if (!a.date || !a.text) return setErr('Укажи дату и что сделали');
    store(list => [...list.filter(o => o.id !== a.id), a]);
  };
  const active = products.filter(p => p.is_active);

  return (
    <div className="card chart-card hist">
      <div className="row">
        <div className="seg">{([['30', '30 дней'], ['all', 'С 1 ноября']] as const).map(([v, t]) => <button key={v} aria-pressed={span === v} onClick={() => setSpan(v)}>{t}</button>)}</div>
        <select value={mp} onChange={e => setMp(e.target.value as 'all')} aria-label="Маркетплейс"><option value="WB">WB</option><option value="Ozon">Ozon</option><option value="all">WB + Ozon</option></select>
        <select value={focus} onChange={e => setFocus(e.target.value)} aria-label="Заказы по товару"><option value="">Заказы: все товары</option>{active.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        {!focus && <select value={priceOf} onChange={e => setPriceOf(e.target.value)} aria-label="Цена на фоне"><option value="">Цена на фоне: все товары</option>{active.map(p => <option key={p.id} value={p.id}>Цена на фоне: {p.name}</option>)}</select>}
        {editable && !form && <button className="cta" onClick={() => { setErr(''); setForm({ id: crypto.randomUUID(), date: days[at] ?? end, text: '', product: focus }); }}>+ Действие</button>}
      </div>
      {err && <p className="err">{err}</p>}
      {form && <form className="hist-form" onSubmit={save}>
        <label>Дата<input type="date" value={form.date} max={today} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
        <label>Что сделали<input value={form.text} maxLength={120} placeholder="Например, поменяли обложку" onChange={e => setForm({ ...form, text: e.target.value })} /></label>
        <label>Товар<select value={form.product} onChange={e => setForm({ ...form, product: e.target.value })}><option value="">Все товары</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div className="row"><button className="cta" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить'}</button><button type="button" onClick={() => setForm(null)}>Отмена</button>
          {acts.some(a => a.id === form.id) && <button type="button" disabled={busy} onClick={() => store(list => list.filter(o => o.id !== form.id))}>Удалить</button>}</div>
      </form>}

      <div className="hist-leg"><span><i style={{ background: '#00a86b' }} />Заказы, ₽</span><span><i style={{ background: '#f47230' }} />Реклама, ₽</span>
        <span><i style={{ background: '#2563eb40' }} />Фон: {avg ? `средняя цена, ${avg.ids.map(name).join(', ')}` : `цена «${name(priced)}»`}, {priceMp} в кабинете (без СПП)</span>
        {rate && <span><b style={{ color: '#15803d' }}>%</b> под ценой: маржа после рекламы {pctOr(AD)} и налога, как в «Юнит-экономике»</span>}</div>
      <div ref={box} className="hist-box" onPointerMove={pick} onPointerDown={pick}>
        <svg width={W} height={H} role="img" aria-label={`Заказы и реклама по дням с ${dm(start)} по ${dm(end)}. Лучший день ${dm(days[best])}, ${rub(amount[best])}`}>
          {zs.map(z => { const zx = L + z.a * slot, zw = (z.b - z.a + 1) * slot, t = (z.move ? 'до ' : '') + int(z.to), m = marginAt(z.to);
            return <g key={z.a}><rect x={zx} y={T - 14} width={zw} height={B - T + 14} fill="#2563eb" opacity={z.move ? 0.04 : shade(z.to)} />
              <line x1={zx} x2={zx} y1={T - 14} y2={B} stroke="#2563eb" opacity="0.35" />
              {zw > t.length * 6.6 + 6 && <text x={zx + zw / 2} y={T} textAnchor="middle" className="cmp-on">{t}</text>}
              {m != null && zw > 30 && <text x={zx + zw / 2} y={T + 16} textAnchor="middle" className="cmp-on" style={{ fill: m < 0 ? '#b91c1c' : '#15803d' }}>{pctOr(m)}</text>}</g>; })}
          {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map(v => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="#64748b" opacity={v ? 0.15 : 0.6} />
            <text x={L - 5} y={y(v) + 4} textAnchor="end" className="cmp-tx">{v ? v / 1000 + 'к' : 0}</text></g>)}
          {days.map((d, i) => <g key={d}><rect x={x(i) - w / 2} y={y(amount[i])} width={w} height={B - y(amount[i])} rx={Math.min(2, w / 4)} fill="#00a86b" opacity={i === at ? 1 : 0.8} />
            <rect x={x(i) - w / 2} y={y(ads[i])} width={w} height={B - y(ads[i])} fill="#f47230" />
            {i === at && <rect x={x(i) - w / 2 - 1.5} y={y(Math.max(amount[i], ads[i])) - 1.5} width={w + 3} height={B - y(Math.max(amount[i], ads[i])) + 1.5} rx="2" fill="none" stroke="var(--ink)" strokeWidth="1.5" />}
            {(i === at || (i % every === 0 && Math.abs(i - at) >= every)) && <text x={Math.min(W - 17, x(i))} y={B + 18} textAnchor="middle" className={i === at ? 'cmp-on' : 'cmp-tx'}>{dm(d)}</text>}</g>)}
          {start < adFrom && <line x1={L} x2={L + days.filter(d => d < adFrom).length * slot} y1={B + 3} y2={B + 3} stroke="#f47230" strokeWidth="2" strokeDasharray="4 4" />}
          {flags.map(f => { const fy = f.low ? 32 : 11; return <g key={f.a.id}><line x1={x(f.i)} x2={x(f.i)} y1={fy + 10} y2={Math.max(fy + 10, y(amount[f.i]) - 3)} stroke="#475569" strokeDasharray="2 3" />
            <circle cx={x(f.i)} cy={fy} r="10" fill="#2563eb" /><text x={x(f.i)} y={fy + 4} textAnchor="middle" className="hist-n">{f.k + 1}</text></g>; })}
        </svg>
      </div>
      <div className="hist-now"><b>{dm(days[at])}</b><span>заказы {rub(amount[at])}, {int(qty[at])} шт</span><span>реклама {days[at] < adFrom ? 'нет данных' : rub(ads[at])}</span>
        <span>ДРР {amount[at] && days[at] >= adFrom ? pctOr(ads[at] / amount[at], 1) : '—'}</span><span>{avg ? 'средняя цена' : 'цена'} {prices[at] == null ? 'нет данных' : rub(prices[at]!)}</span>
        {marginAt(prices[at]) != null && <span>маржа {pctOr(marginAt(prices[at]))}, {rub(marginAt(prices[at])! * prices[at]!)} с шт</span>}</div>
      {shown.length > 0 && <ol className="hist-acts">{shown.map((a, k) => <li key={a.id}><button className={a.date === days[at] ? 'on' : ''} onClick={() => setCur(a.date)}><i>{k + 1}</i><em>{dm(a.date)}</em><span>{a.text}{a.product ? <small> {name(a.product)}</small> : null}</span></button>
        {editable && <button className="hist-ed" onClick={() => { setErr(''); setForm(a); }}>Изменить</button>}</li>)}</ol>}
      {start < adFrom && <p className="note">Расходы на рекламу в CRM есть с {dm(adFrom)}. Раньше реклама тоже шла, но на графике её нет (оранжевый пунктир под датами без данных).</p>}
      {mp !== 'WB' && need > START && span === 'all' && <p className="note">Заказы Ozon в CRM собираются с {dm(need)}, поэтому график начинается с этой даты.</p>}
      <p className="note">Заказы по дате заказа, без отменённых. В ноябре внутри есть самовыкупы. Цена взята из заказов, самая высокая за день.{rate && ' Маржа посчитана от цены в кабинете по сегодняшним ставкам из «Юнит-экономики»: минус себестоимость, комиссия, логистика, реклама 15% от цены и налог УСН с прибыли.'}</p>
    </div>
  );
}
