import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, addMonths, daysInMonth, int, loadPlan, loadProducts, loadSales, monthName, monthStart, mskToday, pct, rub, total, type Product, type Sale } from '../reports';

export default function PlanFact() {
  const { level } = useSession();
  const editable = level('plan') === 'edit';
  const today = mskToday();
  const [month, setMonth] = useState(monthStart(today));
  const [view, setView] = useState<'day' | 'week'>('day');
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [plan, setPlan] = useState<Record<string, number>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    setSales(null);
    const end = addDays(addMonths(month, 1), -1);
    Promise.all([loadSales(month, end), loadPlan(month), loadProducts()])
      .then(([s, p, pr]) => { setSales(s); setPlan(p); setProducts(pr); setDraft({}); })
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
    setPlan(p => ({ ...p, [id]: v }));
    setDraft(d => { const n = { ...d }; delete n[id]; return n; });
    setSaved('План сохранен');
    setTimeout(() => setSaved(''), 2000);
  };

  const dim = daysInMonth(month);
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
          <div className="seg">{([['day', 'По дням'], ['week', 'По неделям']] as const).map(([v, t]) => <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t}</button>)}</div>
        </div>
      </div>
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
                  <input inputMode="decimal" disabled={!editable} value={draft[p.id] ?? (plan[p.id] ? String(plan[p.id]) : '')} placeholder="0"
                    onChange={e => setDraft(d => ({ ...d, [p.id]: e.target.value }))} onBlur={() => savePlan(p.id)} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                  <small>факт {rub(f)}{plan[p.id] ? `, ${pct(f / plan[p.id])}` : ''}</small>
                </label>
              );
            })}
          </div>
          <p className="note">Итого план {rub(planM)}. План на день считается равномерно, {rub(planM / dim)} в день.</p>
        </div>

        <div className="tw tall"><table className="tbl">
          <thead><tr><th>{view === 'day' ? 'День' : 'Неделя'}</th><th className="num">План</th><th className="num">WB</th><th className="num">Ozon</th><th className="num">Итого</th><th className="num">Шт</th><th className="num">% плана</th><th className="num">Факт с начала мес.</th><th className="num">План с начала мес.</th><th className="num">Откл.</th></tr></thead>
          <tbody>
            {lines.map(l => {
              const n = Math.round((new Date(l.to).getTime() - new Date(l.from).getTime()) / 86400_000) + 1;
              const inL = (r: Sale) => r.d >= l.from && r.d <= l.to;
              const wb = total(sales, r => inL(r) && r.mp === 'WB'); const oz = total(sales, r => inL(r) && r.mp === 'Ozon');
              const f = wb.amount + oz.amount; const p = planM / dim * n;
              const future = l.from > today;
              cumF += f; cumP += p;
              return (
                <tr key={l.from} className={(future ? 'dim ' : '') + (l.from <= today && today <= l.to ? 'now' : '')}>
                  <td>{l.label}</td><td className="num">{planM ? rub(p) : '—'}</td>
                  <td className="num">{future ? '' : rub(wb.amount)}</td><td className="num">{future ? '' : rub(oz.amount)}</td>
                  <td className="num b">{future ? '' : rub(f)}</td><td className="num">{future ? '' : int(wb.qty + oz.qty)}</td>
                  <td className={'num ' + (!future && planM ? (f < p ? 'neg' : 'pos') : '')}>{!future && planM ? pct(f / p) : ''}</td>
                  <td className="num">{future ? '' : rub(cumF)}</td><td className="num">{planM ? rub(cumP) : '—'}</td>
                  <td className={'num ' + (!future && planM ? (cumF < cumP ? 'neg' : 'pos') : '')}>{!future && planM ? rub(cumF - cumP) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        <p className="note">Воронка, реклама и выкупы добавятся в эту таблицу на следующем этапе.</p>
      </>)}
    </>
  );
}
