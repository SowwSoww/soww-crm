import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, addMonths, daysInMonth, fnTotal, int, loadFunnel, loadPlanRows, loadProducts, loadSales, monthName, monthStart, mskToday, pctOr, planIn, rub, total, type Fn, type PlanRow, type Product, type Sale } from '../reports';
import { GoalFunnel, GoalPanels, type Panel, type Stage } from '../components/GoalCharts';

// Цели на месяц по товарам: факт, последние 7 дней и лучшая неделя рядом с целью. Цели лежат в таблице goals отдельно по WB и Ozon.
type Mp = 'WB' | 'Ozon';
type Goal = { product_id: string; mp: Mp; metric: string; value: number };
type Vals = Record<string, number | null>;
type M = { id: string; t: string; vol?: boolean; rate?: boolean; wb?: boolean; calc?: boolean; low?: boolean; fmt: (n: number) => string };
const p1 = (n: number) => pctOr(n, 1);
const METRICS: M[] = [
  { id: 'amount', t: 'Заказы, ₽', vol: true, fmt: rub },
  { id: 'qty', t: 'Заказы, шт', vol: true, fmt: int },
  { id: 'spend', t: 'Расход на рекламу', vol: true, low: true, fmt: rub },
  { id: 'drr', t: 'ДРР', calc: true, low: true, fmt: p1 },
  { id: 'adCtr', t: 'CTR рекламы', rate: true, fmt: p1 },
  { id: 'clicks', t: 'Переходы в карточку', vol: true, wb: true, calc: true, fmt: int },
  { id: 'toCart', t: 'Конверсия в корзину', rate: true, wb: true, fmt: p1 },
  { id: 'toOrder', t: 'Конверсия в заказ', rate: true, wb: true, fmt: p1 },
  { id: 'buyoutRate', t: '% выкупа', rate: true, wb: true, fmt: p1 }
];
const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const nDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000) + 1;

export default function Goals() {
  const { level } = useSession();
  const canEdit = level('goals') === 'edit';
  const today = mskToday();
  const end = addDays(today, -1); // сегодняшний день неполный, считаем по вчера
  const cur = monthStart(today);
  const [month, setMonth] = useState(cur < '2027-01-01' ? '2027-01-01' : cur);
  const [mp, setMp] = useState<'all' | Mp>('all');
  const [view, setView] = useState<'charts' | 'metric' | 'product'>('charts');
  const [mid, setMid] = useState('amount');
  const [prod, setProd] = useState('');
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [plan, setPlan] = useState<PlanRow[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');

  const firstWeek = addDays(monday(end), -84);
  const loadFrom = month < firstWeek ? month : firstWeek;
  useEffect(() => {
    let live = true;
    setSales(null); setErr(''); setDraft({});
    Promise.all([loadSales(loadFrom, end), loadFunnel(loadFrom, end), loadProducts(), loadPlanRows(month).catch(() => [] as PlanRow[]),
      db.from('goals').select('product_id, mp, metric, value').eq('month', month).then(r => { if (r.error) throw r.error; return (r.data as Goal[]).map(g => ({ ...g, value: Number(g.value) })); })])
      .then(([s, f, p, pl, g]) => { if (live) { setSales(s); setFunnel(f); setProducts(p); setPlan(pl); setGoals(g); } })
      .catch(e => { if (live) setErr(msg(e)); });
    return () => { live = false; };
  }, [month, loadFrom, end]);

  const head = (
    <div className="head">
      <h2>Цели</h2>
      <div className="row">
        <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Месяц">
          {[...new Set([-1, 0, 1, 2].map(n => addMonths(cur, n)))].map(m => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
        <div className="seg">{([['all', 'WB + Ozon'], ['WB', 'WB'], ['Ozon', 'Ozon']] as const).map(([v, t]) => <button key={v} aria-pressed={mp === v} onClick={() => { setMp(v); setDraft({}); if (v === 'Ozon' && METRICS.find(m => m.id === mid)?.wb) setMid('amount'); }}>{t}</button>)}</div>
      </div>
    </div>
  );
  if (!sales) return <>{head}{err ? <p className="err">{err}</p> : <p className="mut">Загрузка…</p>}</>;

  // Факт за отрезок. В режиме WB + Ozon CTR и воронка считаются по WB, как и цели по ним.
  const fact = (a: string, b: string, id = ''): Vals => {
    const ok = (r: { d: string; mp: string; product_id: string }) => r.d >= a && r.d <= b && (!id || r.product_id === id);
    const mine = (r: { mp: string }) => mp === 'all' || r.mp === mp;
    const s = total(sales, r => ok(r) && mine(r));
    const f = fnTotal(funnel, r => ok(r) && mine(r));
    const w = fnTotal(funnel, r => ok(r) && r.mp === 'WB', total(sales, r => ok(r) && r.mp === 'WB').cancelled);
    return { amount: s.amount, qty: s.qty, spend: f.ad_spend, drr: s.amount && f.ad_spend ? f.ad_spend / s.amount : null, adCtr: mp === 'Ozon' ? f.adCtr : w.adCtr, adViews: mp === 'Ozon' ? f.ad_views : w.ad_views, clicks: w.clicks, carts: w.carts, toCart: w.toCart, toOrder: w.toOrder, buyoutRate: w.buyoutRate, buyouts: w.buyouts, wq: w.wbOrders, adClicks: mp === 'Ozon' ? f.ad_clicks : w.ad_clicks, adSpend: mp === 'Ozon' ? f.ad_spend : w.ad_spend };
  };
  const val = (id: string, m: Mp, k: string) => goals.find(g => g.product_id === id && g.mp === m && g.metric === k)?.value ?? null;
  const last7 = (id = '') => fact(addDays(end, -6), end, id);
  const ids = products.filter(p => p.is_active || goals.some(g => g.product_id === p.id)).map(p => p.id)
    .sort((a, b) => ((val(b, 'WB', 'amount') ?? 0) + (val(b, 'Ozon', 'amount') ?? 0)) - ((val(a, 'WB', 'amount') ?? 0) + (val(a, 'Ozon', 'amount') ?? 0)));
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  const goal1 = (id: string): Vals => {
    const sum = (k: string) => { const v = (mp === 'all' ? ['WB', 'Ozon'] as Mp[] : [mp]).map(m => val(id, m, k)).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
    const amount = sum('amount'), spend = sum('spend'), tc = val(id, 'WB', 'toCart'), to = val(id, 'WB', 'toOrder'), wq = val(id, 'WB', 'qty');
    const carts = wq != null && to ? wq / to : null;
    return { amount, qty: sum('qty'), spend, drr: amount && spend != null ? spend / amount : null, adCtr: val(id, mp === 'Ozon' ? 'Ozon' : 'WB', 'adCtr'), toCart: tc, toOrder: to, buyoutRate: val(id, 'WB', 'buyoutRate'), wq, carts, clicks: carts != null && tc ? carts / tc : null };
  };
  // Итог по всем товарам: суммы складываем, конверсии выводим из сумм
  const goalAll = (): Vals => {
    const g = ids.map(goal1); const w28 = ids.map(id => fact(addDays(end, -27), end, id).adViews ?? 0);
    const s = (k: string) => (g.some(x => x[k] != null) ? g.reduce((a, x) => a + (x[k] ?? 0), 0) : null);
    const avg = (k: string, w: number[]) => { let a = 0, b = 0; g.forEach((x, i) => { if (x[k] != null) { a += x[k]! * w[i]; b += w[i]; } }); return b ? a / b : null; };
    const amount = s('amount'), spend = s('spend'), clicks = s('clicks'), carts = s('carts'), wq = s('wq');
    return { amount, qty: s('qty'), spend, clicks, carts, wq, drr: amount && spend != null ? spend / amount : null, toCart: clicks && carts != null ? carts / clicks : null, toOrder: carts && wq != null ? wq / carts : null, adCtr: avg('adCtr', w28), buyoutRate: avg('buyoutRate', g.map(x => x.wq ?? 0)) };
  };
  const goalOf = (id = '') => (id ? goal1(id) : goalAll());

  const dim = daysInMonth(month); const monthEnd = addDays(month, dim - 1);
  const to = end < monthEnd ? end : monthEnd;
  const started = to >= month;
  // Доля месяца, которая должна быть выполнена: по дневному плану продаж (в праздники он ниже), без него поровну
  const planSum = planIn(plan, month, monthEnd);
  const share = !started ? 0 : planSum ? planIn(plan, month, to) / planSum : nDays(month, to) / dim;
  const weeks = Array.from({ length: 13 }, (_, i) => addDays(firstWeek, i * 7)).filter(w => addDays(w, 6) <= end);
  // Лучшая полная неделя. Недели, где данных слишком мало для процента, не берем.
  const best = (m: M, id = '') => {
    let r: { v: number; w: string } | null = null;
    if (m.id === 'spend') return r; // больше потратить не значит лучше
    for (const w of weeks) {
      const x = fact(w, addDays(w, 6), id); const v = x[m.id];
      if (v == null || !v) continue;
      if (m.id === 'toCart' && (x.clicks ?? 0) < 50) continue;
      if (m.id === 'toOrder' && (x.carts ?? 0) < 20) continue;
      if (m.id === 'adCtr' && (x.adViews ?? 0) < 500) continue;
      if (m.id === 'buyoutRate' && (x.buyouts ?? 0) < 5) continue;
      if (m.id === 'drr' && new Set(funnel.filter(f => f.d >= w && f.d <= addDays(w, 6) && f.ad_spend && (mp === 'all' || f.mp === mp) && (!id || f.product_id === id)).map(f => f.d)).size < 5) continue;
      if (!r || (m.id === 'drr' ? v < r.v : v > r.v)) r = { v, w };
    }
    return r;
  };

  const save = async (id: string, m: M) => {
    const key = id + m.id; const raw = draft[key];
    if (raw === undefined) return;
    const drop = () => setDraft(d => { const n = { ...d }; delete n[key]; return n; });
    const n = Number(raw.replace(/[\s%₽]/g, '').replace(',', '.'));
    if (!raw.trim()) return drop();
    if (!Number.isFinite(n) || n < 0 || (m.rate && n > 100)) return setErr(`${name(id)}, ${m.t}: нужно число${m.rate ? ' от 0 до 100' : ''}`);
    let rows: { mp: Mp; value: number }[];
    if (m.rate) rows = [{ mp: mp === 'Ozon' ? 'Ozon' : 'WB', value: n / 100 }];
    else if (mp !== 'all') rows = [{ mp, value: n }];
    else { // общую цель делим между площадками в той же пропорции, что была
      const a = val(id, 'WB', m.id) ?? 0, b = val(id, 'Ozon', m.id) ?? 0;
      const wb = a + b ? Math.round(n * a / (a + b)) : n;
      rows = [{ mp: 'WB', value: wb }, { mp: 'Ozon', value: n - wb }];
    }
    setErr('');
    const { error } = await db.from('goals').upsert(rows.map(r => ({ ...r, month, product_id: id, metric: m.id })));
    if (error) return setErr(msg(error));
    setGoals(gs => [...gs.filter(g => !(g.product_id === id && g.metric === m.id && rows.some(r => r.mp === g.mp))), ...rows.map(r => ({ ...r, product_id: id, metric: m.id }))]);
    drop(); setSaved('Цель сохранена'); setTimeout(() => setSaved(''), 2000);
  };

  const list = METRICS.filter(m => mp !== 'Ozon' || !m.wb);
  const title = (m: M) => m.t + (mp === 'all' && (m.wb || m.id === 'adCtr') ? ' (WB)' : '');
  const metric = METRICS.find(m => m.id === mid)!;
  const pid = prod || ids[0] || '';
  const lines = view === 'metric' ? [...ids.map(id => ({ id, m: metric, t: name(id) })), { id: '', m: metric, t: 'Итого' }] : list.map(m => ({ id: pid, m, t: title(m) }));
  const line = ({ id, m, t }: { id: string; m: M; t: string }) => {
    const g = goalOf(id)[m.id], w = last7(id)[m.id], f = started ? fact(month, to, id)[m.id] : null, b = best(m, id);
    // Месяц идет: факт против цели к этой дате. Еще не начался: темп последних 7 дней против цели.
    const now = started ? f : m.vol && w != null ? w / 7 * dim : w;
    const need = m.vol && started && g != null ? g * share : g;
    const d = now == null || need == null || !need ? null : m.vol ? now / need - 1 : now - need;
    const good = d == null ? null : Math.abs(d) < 0.0005 ? null : m.low ? d < 0 : d > 0;
    const key = id + m.id; const edit = canEdit && id && !m.calc;
    return (
      <tr key={key} className={id ? '' : 'wf-b'}>
        <td>{t}</td>
        <td className="num">{f == null ? '—' : m.fmt(f)}</td>
        <td className="num">{w == null ? '—' : m.fmt(w)}</td>
        <td className="num">{b ? <>{m.fmt(b.v)} <small className="mut">{dm(b.w)}–{dm(addDays(b.w, 6))}</small></> : '—'}</td>
        <td className="num b">{edit ? <input className="u-in" inputMode="decimal" aria-label={`Цель: ${name(id)}, ${m.t}`} placeholder="—"
          value={draft[key] ?? (g == null ? '' : m.rate ? p1(g) : int(g))}
          onChange={e => setDraft(x => ({ ...x, [key]: e.target.value }))} onBlur={() => save(id, m)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} /> : g == null ? '—' : m.fmt(g)}</td>
        <td className={'num b ' + (good == null ? '' : good ? 'pos' : 'neg')}>{d == null ? '—' : (d > 0 ? '+' : '') + (d * 100).toFixed(m.vol ? 0 : 1).replace('.', ',') + (m.vol ? '%' : ' п.п.')}</td>
        <td className="num">{m.vol && g != null ? m.fmt(g / dim * 7) : '—'}</td>
      </tr>
    );
  };

  // Вид «Графики»: воронка за 7 дней против недельной цели и 12 полных недель по каждому показателю
  const charts = () => {
    const x = last7(prod), g = goalOf(prod), m28 = fact(addDays(end, -27), end, prod), oz = mp === 'Ozon';
    const wk = (n: number | null | undefined) => (n == null ? null : n / dim * 7);
    const div = (a: number | null | undefined, b: number | null | undefined) => (a != null && b ? a / b : null);
    // Целевые клики и показы выводим из бюджета: бюджет ÷ цена клика за 28 дней, показы = клики ÷ целевой CTR
    const budget = (prod ? [prod] : ids).reduce((a, id) => a + (val(id, oz ? 'Ozon' : 'WB', 'spend') ?? 0), 0);
    const adClicks = budget ? wk(div(budget, div(m28.adSpend, m28.adClicks))) : null;
    const stages: Stage[] = [
      { t: 'Показы рекламы', v: x.adViews, goal: div(adClicks, g.adCtr) },
      { t: 'Клики по рекламе', v: x.adClicks, goal: adClicks, conv: { t: 'CTR рекламы', v: x.adCtr, goal: g.adCtr } },
      ...(oz ? [{ t: 'Заказы', v: x.qty, goal: wk(g.qty) }] : [
        { t: 'Переходы в карточку', v: x.clicks, goal: wk(g.clicks), conv: { t: 'доля рекламы в переходах', v: div(x.adClicks, x.clicks), goal: null } },
        { t: 'Корзины', v: x.carts, goal: wk(g.carts), conv: { t: 'конверсия в корзину', v: x.toCart, goal: g.toCart } },
        { t: 'Заказы', v: x.wq, goal: wk(g.wq), conv: { t: 'конверсия в заказ', v: x.toOrder, goal: g.toOrder } }
      ])
    ];
    const last = weeks.slice(-12); const facts = last.map(w => fact(w, addDays(w, 6), prod));
    const panels: Panel[] = list.map(m => ({ id: m.id, t: title(m), vals: facts.map(f => f[m.id] || null), goal: m.vol ? wk(g[m.id]) : g[m.id], fmt: m.fmt, bar: !!m.vol, low: m.low }));
    return (<>
      <div className="card" style={{ marginBottom: 14 }}>
        <h4>Воронка {oz ? 'Ozon' : 'WB'}, {dm(addDays(end, -6))}–{dm(end)}</h4>
        <GoalFunnel stages={stages} />
        <p className="note">Заливка показывает, какая часть недельной цели выполнена. Ширина ступеней условная. Цель по показам и кликам посчитана из бюджета при цене клика за последние 28 дней.{!oz && ' Переходы включают и бесплатный трафик.'}</p>
      </div>
      <h4>Все показатели по неделям</h4>
      <GoalPanels weeks={last.map(w => `${dm(w)}–${dm(addDays(w, 6))}`)} panels={panels} onPick={id => { setMid(id); setView('metric'); }} />
    </>);
  };

  const G = goalAll(), F = started ? fact(month, to) : null, W = last7();
  const left = !started ? dim : nDays(to, monthEnd) - 1;
  const forecast = (k: string) => (F && share ? (F[k] ?? 0) / share : (W[k] ?? 0) / 7 * dim);
  const tile = (k: string, t: string, low = false) => {
    const g = G[k], fc = forecast(k), rest = Math.max(0, (g ?? 0) - (F?.[k] ?? 0));
    return (
      <div className="tile"><small>{t}, цель</small><b>{g == null ? '—' : rub(g)}</b>
        <small>Факт {rub(F?.[k] ?? 0)}{g ? `, ${pctOr((F?.[k] ?? 0) / g)}` : ''}</small>
        <small>Прогноз <span className={g ? ((low ? fc <= g : fc >= g) ? 'pos' : 'neg') : ''}>{rub(fc)}</span></small>
        {g != null && left > 0 && <small>{low ? 'Можно тратить' : 'Нужно'} {rub(rest / left)} в день</small>}</div>
    );
  };

  return (
    <>
      {head}
      <p className="mut">{started ? `${monthName(month)}, факт по ${dm(to)}` : `${monthName(month)} еще не начался: прогноз и отклонение по темпу последних 7 дней`}</p>
      {err && <p className="err">{err}</p>}
      {!goals.length && <div className="card empty"><p>На этот месяц целей пока нет.</p>{canEdit && <p className="mut">Впиши их в столбец «Цель на месяц» ниже.</p>}</div>}
      <div className="tiles">
        {tile('amount', 'Заказы')}
        {tile('spend', 'Реклама', true)}
        <div className="tile"><small>ДРР, цель не выше</small><b>{pctOr(G.drr, 1)}</b><small>{started ? 'Факт месяца' : 'Последние 7 дней'} {pctOr((F ?? W).drr, 1)}</small><small>Блогеры сюда не входят</small></div>
        {mp !== 'Ozon' && <div className="tile"><small>Конверсия в заказ WB, цель</small><b>{pctOr(G.toOrder, 1)}</b><small>{started ? 'Факт месяца' : 'Последние 7 дней'} {pctOr((F ?? W).toOrder, 1)}</small></div>}
      </div>
      <div className="row between sec">
        <div className="seg">{([['charts', 'Графики'], ['metric', 'По показателю'], ['product', 'По товару']] as const).map(([v, t]) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t}</button>)}</div>
        <span className="ok" role="status">{saved}</span>
      </div>
      <div className="chips">{view === 'metric'
        ? list.map(m => <button key={m.id} aria-pressed={mid === m.id} onClick={() => setMid(m.id)}>{title(m)}</button>)
        : <>{view === 'charts' && <button aria-pressed={!prod} onClick={() => setProd('')}>Все товары</button>}{ids.map(id => <button key={id} aria-pressed={(view === 'charts' ? prod : pid) === id} onClick={() => setProd(id)}>{name(id)}</button>)}</>}</div>
      {view === 'charts' ? charts() : <div className="tw"><table className="tbl big">
        <thead><tr><th>{view === 'metric' ? 'Товар' : 'Показатель'}</th><th className="num">Факт месяца</th><th className="num">Последние 7 дней</th><th className="num">Лучшая неделя</th><th className="num">Цель на месяц</th><th className="num">Отклонение</th><th className="num">Цель в неделю</th></tr></thead>
        <tbody>{lines.map(line)}</tbody>
      </table></div>}
      <p className="note">Цели меняются прямо в таблице. Переходы и ДРР считаются сами: переходы = заказы WB ÷ конверсия в заказ ÷ конверсия в корзину, ДРР = реклама ÷ заказы. {mp === 'all' && 'Если поменять общую цель, она делится между WB и Ozon в прежней пропорции. '}Переходов и корзин по Ozon нет без Premium. Лучшая неделя выбирается за последние 12 полных недель, без недель, где данных слишком мало. Самовыкупы из заказов не вычитаются.</p>
    </>
  );
}
