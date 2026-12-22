import SelfNote from '../components/SelfNote';
import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { SELF_ON, addDays, addMonths, daysInMonth, fnTotal, int, loadFunnel, loadPlanRows, loadProducts, planIn, type PlanRow, loadSales, loadSelf, type SelfBuy, monthName, monthStart, mskToday, pct, pctOr, rub, total, type Fn, type Product, type Sale } from '../reports';

export default function PlanFact() {
  const { level } = useSession();
  const editable = level('plan') === 'edit';
  const today = mskToday();
  const [month, setMonth] = useState(monthStart(today));
  const [view, setView] = useState<'day' | 'week'>('day');
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [mpF, setMpF] = useState<'all' | 'WB' | 'Ozon'>('all');
  const [prodF, setProdF] = useState('all');
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selfB, setSelfB] = useState<SelfBuy[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    setSales(null);
    const end = addDays(addMonths(month, 1), -1);
    Promise.all([loadSales(month, end), loadPlanRows(month), loadProducts(), loadFunnel(month, end), loadSelf(month, end).catch(() => [] as SelfBuy[])])
      .then(([s, p, pr, fn, sb]) => { setSales(s); setPlanRows(p); setProducts(pr); setFunnel(fn); setSelfB(sb); setDraft({}); })
      .catch(e => setErr(msg(e)));
  }, [month]);

  const savePlan = async (id: string) => {
    if (draft[id] === undefined) return;
    const v = Number(draft[id].replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(v)) return setErr('План должен быть числом');
    setErr('');
    const { error } = v
      ? await db.from('sales_plan').upsert({ date: month, product_id: id, mp: '*', amount: v })
      : await db.from('sales_plan').delete().eq('date', month).eq('product_id', id).eq('mp', '*');
    if (error) return setErr(msg(error));
    setPlanRows(rs => [...rs.filter(r => !(r.product_id === id && r.mp === '*')), ...(v ? [{ date: month, product_id: id, mp: '*', amount: v }] : [])]);
    setDraft(d => { const n = { ...d }; delete n[id]; return n; });
    setSaved('План сохранен');
    setTimeout(() => setSaved(''), 2000);
  };

  const dim = daysInMonth(month);
  // Самовыкупы за отрезок: строки «весь месяц» делим поровну по дням
  const selfIn = (a: string, b: string) => selfB.reduce((acc, s) => {
    if ((mpF !== 'all' && s.mp !== mpF) || (prodF !== 'all' && s.product_id !== prodF)) return acc;
    const n = s.whole_month ? Math.max(0, Math.round((Date.parse(b < addDays(addMonths(s.date, 1), -1) ? b : addDays(addMonths(s.date, 1), -1)) - Date.parse(a > s.date ? a : s.date)) / 86400_000) + 1) / daysInMonth(s.date) : (s.date >= a && s.date <= b ? 1 : 0);
    return { qty: acc.qty + s.qty * n, amount: acc.amount + s.amount * n };
  }, { qty: 0, amount: 0 });
  const plan: Record<string, number> = {};
  for (const r of planRows) plan[r.product_id] = (plan[r.product_id] ?? 0) + r.amount;
  const daily = new Set(planRows.filter(r => r.mp !== '*').map(r => r.product_id)); // у этих товаров план по дням из таблицы
  const planM = Object.values(plan).reduce((a, b) => a + b, 0);
  const days = Array.from({ length: dim }, (_, i) => addDays(month, i));

  // Строки таблицы: по дням или по неделям (пн–вс)
  type Line = { label: string; from: string; to: string };
  const lines: Line[] = view === 'day'
    ? days.map(d => ({ label: new Date(d + 'T00:00:00Z').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', weekday: 'short', timeZone: 'UTC' }), from: d, to: d }))
    : days.reduce<Line[]>((acc, d) => {
        const wd = new Date(d + 'T00:00:00Z').getUTCDay();
        if (!acc.length || wd === 1) acc.push({ label: '', from: d, to: d }); else acc[acc.length - 1].to = d;
        return acc;
      }, []).map(l => ({ ...l, label: `${l.from.slice(8, 10)}–${l.to.slice(8, 10)}.${l.to.slice(5, 7)}` }));

  let cumF = 0; let cumP = 0;
  return (
    <>
      <div className="head">
        <h2>План / факт продаж</h2>
        <div className="row">
          <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Месяц">
            {[-2, -1, 0, 1].map(n => { const m = addMonths(monthStart(today), n); return <option key={m} value={m}>{monthName(m)}</option>; })}
          </select>
          <select value={mpF} onChange={e => setMpF(e.target.value as 'all')} aria-label="Маркетплейс"><option value="all">WB + Ozon</option><option value="WB">WB</option><option value="Ozon">Ozon</option></select>
          <select value={prodF} onChange={e => setProdF(e.target.value)} aria-label="Товар"><option value="all">Все товары</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <div className="seg">{([['day', 'По дням'], ['week', 'По неделям']] as const).map(([v, t]) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t}</button>)}</div>
        </div>
      </div>
      <SelfNote from={month} to={[addDays(addMonths(month, 1), -1), today].sort()[0]} mp={mpF} product={prodF} />
      {err && <p className="err">{err}</p>}
      {!sales && !err && <p className="mut">Загрузка…</p>}
      {sales && (<>
        <div className="card plan-card">
          <div className="row between"><h4>План на {monthName(month)}, ₽</h4><span className="ok">{saved}</span></div>
          <div className="plan-grid">
            {products.filter(p => p.is_active || plan[p.id]).map(p => {
              const f = total(sales, r => r.product_id === p.id).amount;
              return (
                <label key={p.id}>{p.name}
                  <input inputMode="decimal" disabled={!editable || daily.has(p.id)} title={daily.has(p.id) ? 'План загружен по дням' : ''} value={draft[p.id] ?? (plan[p.id] ? String(Math.round(plan[p.id])) : '')} placeholder="0"
                    onChange={e => setDraft(d => ({ ...d, [p.id]: e.target.value }))} onBlur={() => savePlan(p.id)} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                  <small>факт {rub(f)}{plan[p.id] ? `, ${pct(f / plan[p.id])}` : ''}</small>
                </label>
              );
            })}
          </div>
          <p className="note">Итого план {rub(planM)}. {daily.size ? 'План загружен по дням, товарам и маркетплейсам, поэтому фильтр WB или Ozon показывает свой план. Товары с планом по дням здесь не редактируются.' : `План на день считается равномерно, ${rub(planM / dim)} в день.`}</p>
        </div>

        <div className="tw tall"><table className="tbl big">
          <thead>
            <tr className="grp-row"><th></th><th colSpan={SELF_ON ? 7 : 6}>Заказы</th><th colSpan={6}>Реклама</th><th>Цена</th></tr>
            <tr><th>{view === 'day' ? 'День' : 'Неделя'}</th>
              <th className="num">План</th><th className="num">Факт</th><th className="num">Шт</th>{SELF_ON && <th className="num">Самовыкупы</th>}<th className="num">% плана</th><th className="num">С начала мес.</th><th className="num">Откл.</th>
              <th className="num">Показы</th><th className="num">Клики</th><th className="num">CTR</th><th className="num">Расход</th><th className="num">ДРР</th><th className="num">Стоим. заказа</th>
              <th className="num">СПП</th></tr>
          </thead>
          <tbody>
            {lines.map(l => {
              const okS = (r: Sale) => r.d >= l.from && r.d <= l.to && (mpF === 'all' || r.mp === mpF) && (prodF === 'all' || r.product_id === prodF);
              const okF = (r: Fn) => r.d >= l.from && r.d <= l.to && (mpF === 'all' || r.mp === mpF) && (prodF === 'all' || r.product_id === prodF);
              const t = total(sales, okS); const fn = fnTotal(funnel, okF); const sb = selfIn(l.from, l.to);
              const f = t.amount;
              const p = planIn(planRows, l.from, l.to, r => (prodF === 'all' || r.product_id === prodF) && (mpF === 'all' || r.mp === mpF));
              const future = l.from > today;
              cumF += f; cumP += p;
              const e = (v: string) => (future ? '' : v);
              return (
                <tr key={l.from} className={(future ? 'dim ' : '') + (l.from <= today && today <= l.to ? 'now' : '')}>
                  <td>{l.label}</td>
                  <td className="num">{p ? rub(p) : '—'}</td><td className="num b">{e(rub(f))}</td><td className="num">{e(int(t.qty))}</td>
                  {SELF_ON && <td className="num" style={{ color: "#b45309" }}>{!future && sb.amount ? `${int(sb.qty)} шт · ${rub(sb.amount)}` : ''}</td>}
                  <td className={'num ' + (!future && p ? (f < p ? 'neg' : 'pos') : '')}>{!future && p ? pct(f / p) : ''}</td>
                  <td className="num">{e(rub(cumF))}</td>
                  <td className={'num ' + (!future && cumP ? (cumF < cumP ? 'neg' : 'pos') : '')}>{!future && cumP ? rub(cumF - cumP) : ''}</td>
                  <td className="num">{e(fn.ad_views ? int(fn.ad_views) : '—')}</td><td className="num">{e(fn.ad_clicks ? int(fn.ad_clicks) : '—')}</td><td className="num">{e(pctOr(fn.adCtr, 1))}</td>
                  <td className="num">{e(fn.ad_spend ? rub(fn.ad_spend) : '—')}</td><td className="num">{e(f && fn.ad_spend ? pctOr(fn.ad_spend / f, 1) : '—')}</td>
                  <td className="num">{e(t.qty && fn.ad_spend ? rub(fn.ad_spend / t.qty) : '—')}</td>
                  <td className="num">{e(pctOr(fn.spp))}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <p className="note">Воронка, выкупы и конверсии по товарам теперь в разделе «Воронка WB», графики по товарам в разделе «Динамика товаров». Реклама WB и Ozon: показы, клики и CTR по рекламным кампаниям.</p>
      </>)}
    </>
  );
}
