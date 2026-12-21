import { useEffect, useState } from 'react';
import { msg } from '../db';
import { addDays, addMonths, daysInMonth, delta, fnTotal, int, loadFunnel, loadPlanRows, loadProducts, planIn, type PlanRow, loadSales, monthName, monthStart, mskToday, pct, pctOr, rub, sign, total, type Fn, type Product, type Sale } from '../reports';

export default function Summary() {
  const [today, setToday] = useState(mskToday);
  useEffect(() => {
    let timer: number;
    const refreshDay = () => {
      window.clearTimeout(timer);
      const day = mskToday();
      setToday(day);
      const midnight = Date.parse(addDays(day, 1) + 'T00:00:00+03:00');
      timer = window.setTimeout(refreshDay, Math.max(100, midnight - Date.now()));
    };
    refreshDay();
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);
  const month = monthStart(today);
  const yest = addDays(today, -1);
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [planRows, setPlanRows] = useState<PlanRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([loadSales(addMonths(month, -1), today), loadPlanRows(month), loadFunnel(addMonths(month, -1), today), loadProducts()])
      .then(([s, p, fn, pr]) => { if (!active) return; setSales(s); setPlanRows(p); setFunnel(fn); setProducts(pr); })
      .catch(e => { if (active) setErr(msg(e)); });
    return () => { active = false; };
  }, [month, today]);

  if (err) return <><div className="head"><h2>Сводка</h2></div><p className="err">{err}</p></>;
  if (!sales) return <p className="mut">Загрузка…</p>;

  const dim = daysInMonth(month);
  const dayNo = Number(today.slice(8, 10));
  const share = (dayNo - 1) / dim; // доля месяца, прошедшая к началу сегодняшнего дня
  const inMonth = (r: Sale) => r.d >= month && r.d <= today;
  const prevFrom = addMonths(month, -1);
  const prevTo = addDays(prevFrom, Math.min(dayNo, daysInMonth(prevFrom)) - 1);
  const inPrev = (r: Sale) => r.d >= prevFrom && r.d <= prevTo;

  const m = total(sales, inMonth);
  const planM = planRows.reduce((a, r) => a + r.amount, 0);
  // План на дату: по вчерашний день включительно
  const planToDate = planIn(planRows, month, yest < month ? month : yest);
  const shareP = planM ? planToDate / planM : share; // где должны быть сегодня
  const done = planM ? m.amount / planM : 0;
  const cols = [
    { t: 'Итого', f: (r: Sale) => inMonth(r) },
    { t: 'WB', f: (r: Sale) => inMonth(r) && r.mp === 'WB' },
    { t: 'Ozon', f: (r: Sale) => inMonth(r) && r.mp === 'Ozon' }
  ].map(c => total(sales, c.f));
  const prev = total(sales, inPrev);

  const rowsDef: [string, (t: ReturnType<typeof total>) => number, (n: number) => string, boolean][] = [
    ['Заказы, ₽', t => t.amount, rub, true],
    ['Заказы, шт', t => t.qty, int, false],
    ['Средний чек', t => (t.qty ? t.amount / t.qty : 0), rub, false],
    ['Отмены, шт', t => t.cancelled, int, false]
  ];

  const fm = fnTotal(funnel, r => r.d >= month && r.d <= today, total(sales, r => inMonth(r) && r.mp === 'WB').cancelled);
  // Отчеты: за вчера, а в понедельник за пятницу, субботу, воскресенье и общий за выходные
  const isMonday = new Date(today + 'T00:00:00Z').getUTCDay() === 1;
  const reports = isMonday
    ? [{ from: addDays(today, -3), to: addDays(today, -1), title: 'пятница – воскресенье' },
       { from: yest, to: yest, title: '' }, { from: addDays(today, -2), to: addDays(today, -2), title: '' }, { from: addDays(today, -3), to: addDays(today, -3), title: '' }]
    : [{ from: yest, to: yest, title: '' }];
  return (
    <>
      <div className="head"><h2>Сводка</h2><span className="mut">{monthName(month)}, данные по {new Date(today).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}</span></div>

      {reports.map(rp => <ReportCard key={rp.from + rp.to} {...rp} sales={sales} funnel={funnel} products={products} />)}

      <div className="hero2">
        <div className="hero-main">
          <small>Заказы за месяц</small>
          <b>{rub(m.amount)}</b>
          <span>{int(m.qty)} шт{planM ? `, план ${rub(planM)}` : ''}</span>
          {planM > 0 && (
            <div className="track" aria-label={`Выполнено ${pct(done)} плана`}>
              <i style={{ width: Math.min(done, 1) * 100 + '%' }} />
              <em style={{ left: Math.min(shareP, 1) * 100 + '%' }} title="Где должны быть к сегодняшнему дню" />
            </div>
          )}
          {!planM && <span className="note">План на месяц не задан. Его можно ввести в разделе План / факт продаж.</span>}
        </div>
        <div className="hero-dark"><b>{planM ? pct(done) : '—'}</b><small>месячного плана</small></div>
      </div>

      <div className="tiles">
        <div className="tile"><small>Отклонение от плана на дату</small><b className={m.amount - planToDate < 0 ? 'neg' : 'pos'}>{planM ? rub(m.amount - planToDate) : '—'}</b></div>
        <div className="tile"><small>Средний чек</small><b>{rub(m.qty ? m.amount / m.qty : 0)}</b></div>
        <div className="tile"><small>К прошлому месяцу</small><b className={m.amount < prev.amount ? 'neg' : 'pos'}>{prev.amount ? sign(delta(m.amount, prev.amount)) : '—'}</b></div>
      </div>
      <div className="tiles">
        <div className="tile"><small>СПП, WB</small><b>{pctOr(fm.spp)}</b></div>
        <div className="tile"><small>ДРР МП</small><b>{m.amount && fm.ad_spend ? pctOr(fm.ad_spend / m.amount, 1) : '—'}</b></div>
        <div className="tile"><small>Стоимость заказа МП</small><b>{m.qty && fm.ad_spend ? rub(fm.ad_spend / m.qty) : '—'}</b></div>
        <div className="tile"><small>CTR рекламы</small><b>{pctOr(fm.adCtr, 1)}</b></div>
        <div className="tile"><small>Конверсия в заказ</small><b>{pctOr(fm.toOrder, 1)}</b></div>
        <div className="tile"><small>% выкупа</small><b>{pctOr(fm.buyoutRate)}</b></div>
      </div>

      <h4 className="sec">Показатели месяца</h4>
      <div className="tw"><table className="tbl">
        <thead><tr><th></th><th className="num">Итого</th><th className="num">WB</th><th className="num">Ozon</th><th className="num">План на дату</th><th className="num">Откл.</th><th className="num">Прошлый месяц</th><th className="num">Динамика</th></tr></thead>
        <tbody>
          {rowsDef.map(([t, f, fmt, hasPlan]) => (
            <tr key={t}><td>{t}</td>{cols.map((c, i) => <td key={i} className={'num' + (i === 0 ? ' b' : '')}>{fmt(f(c))}</td>)}
              <td className="num">{hasPlan && planM ? fmt(planToDate) : '—'}</td>
              <td className={'num ' + (hasPlan && planM ? (f(cols[0]) - planToDate < 0 ? 'neg' : 'pos') : '')}>{hasPlan && planM ? fmt(f(cols[0]) - planToDate) : '—'}</td>
              <td className="num">{fmt(f(prev))}</td><td className="num">{f(prev) ? sign(delta(f(cols[0]), f(prev))) : '—'}</td></tr>
          ))}
        </tbody>
      </table></div>
      <p className="note">Прошлый месяц взят за те же дни, с 1 по {prevTo.slice(8, 10)} число.</p>

    </>
  );
}

// Темная карточка отчета для скриншота. Сравнение с таким же периодом прямо перед ним.
function ReportCard({ from, to, title, sales, funnel, products }: { from: string; to: string; title: string; sales: Sale[]; funnel: Fn[]; products: Product[] }) {
  const n = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400_000) + 1;
  // Один день сравниваем с предыдущим днем, выходные с прошлыми выходными
  const pFrom = n > 1 ? addDays(from, -7) : addDays(from, -1); const pTo = n > 1 ? addDays(to, -7) : addDays(from, -1);
  const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  const wd = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('ru-RU', { weekday: 'long', timeZone: 'UTC' });
  const rows = [['WB', 'WB'], ['Ozon', 'Ozon'], ['Итого', '']].map(([t, mp]) => ({
    t,
    y: total(sales, r => r.d >= from && r.d <= to && (!mp || r.mp === mp)),
    b: total(sales, r => r.d >= pFrom && r.d <= pTo && (!mp || r.mp === mp)),
    fn: fnTotal(funnel, r => r.d >= from && r.d <= to && (!mp || r.mp === mp))
  }));
  const all = rows[2].y;
  // По товарам: продажи, воронка WB, реклама и статус к обычному уровню товара
  const names = new Map(products.map(p => [p.id, p.name]));
  const bFrom = addDays(from, -7 * Math.max(1, Math.ceil(n / 7))); const bTo = addDays(from, -1); // база: 7 дней до периода
  const bDays = Math.round((new Date(bTo).getTime() - new Date(bFrom).getTime()) / 86400_000) + 1;
  const ids = [...new Set(sales.filter(r => (r.d >= from && r.d <= to) || (r.d >= pFrom && r.d <= pTo)).map(r => r.product_id))];
  const inP = (d: string) => d >= from && d <= to; const inB = (d: string) => d >= pFrom && d <= pTo;
  const byProd = ids.map(id => {
    const y = total(sales, r => r.product_id === id && inP(r.d));
    const b = total(sales, r => r.product_id === id && inB(r.d));
    const base = total(sales, r => r.product_id === id && r.d >= bFrom && r.d <= bTo).amount / bDays * n;
    const f = fnTotal(funnel, r => r.product_id === id && inP(r.d));
    const fb = fnTotal(funnel, r => r.product_id === id && inB(r.d));
    const wf = fnTotal(funnel, r => r.product_id === id && inP(r.d) && r.mp === 'WB');
    const wfb = fnTotal(funnel, r => r.product_id === id && inB(r.d) && r.mp === 'WB');
    const ratio = base ? y.amount / base : y.amount ? 2 : 0;
    const st = !y.qty && !base ? ['Нет заказов', 'st-off'] : !base ? ['Новые продажи', 'st-up'] : ratio >= 1.15 ? ['Растёт', 'st-up'] : ratio <= 0.75 ? ['Просел', 'st-dn'] : ['Ровно', 'st-eq'];
    const drr = y.amount ? f.ad_spend / y.amount : null;
    const flags: string[] = [];
    if (f.ad_spend > 0 && !y.qty) flags.push('Реклама без заказов');
    else if (drr != null && drr > 0.3) flags.push('ДРР выше 30%');
    if (wfb.clicks >= 20 && wf.clicks < wfb.clicks * 0.7) flags.push('Меньше переходов');
    if (wf.toCart != null && wfb.toCart != null && wfb.clicks >= 20 && wf.toCart < wfb.toCart * 0.75) flags.push('Упала конверсия в корзину');
    if (wf.toOrder != null && wfb.toOrder != null && wfb.carts >= 5 && wf.toOrder < wfb.toOrder * 0.7) flags.push('Корзины не доходят до заказа');
    return {
      id, name: names.get(id) ?? id, y, b, f, fb, wf, wfb, ratio, st, drr, flags,
      week: Array.from({ length: 7 }, (_, i) => addDays(to, i - 6)).map(d => total(sales, r => r.product_id === id && r.d === d).amount)
    };
  }).filter(r => r.y.qty || r.b.qty).sort((a, b) => b.y.amount - a.y.amount || b.b.amount - a.b.amount);
  const cnt = (c: string) => byProd.filter(r => r.st[1] === c).length;
  const dd = (a: number, b: number) => b ? <span className={a < b ? 'dn' : 'up'}>{sign(delta(a, b))}</span> : null;
  return (
    <div className="report">
      <div className="rep-head"><b>SOWW · {n > 1 ? `${fmt(from)}–${fmt(to)}` : fmt(from)} · МСК</b><small>{title || wd(from)}{n > 1 ? `, сравнение с ${fmt(pFrom)}–${fmt(pTo)}` : ''}</small></div>
      <table>
        <thead><tr><th></th><th>Заказы</th><th>Доля</th><th>Сумма</th><th>Ср. чек</th><th>Реклама</th><th>ДРР</th><th>СПП</th><th>CTR рекл.</th></tr></thead>
        <tbody>
          {rows.map(({ t, y, b, fn }) => (
            <tr key={t} className={t === 'Итого' ? 'tot' : ''}>
              <td>{t}</td>
              <td>{int(y.qty)} <span className={y.qty < b.qty ? 'dn' : 'up'}>{b.qty ? sign(delta(y.qty, b.qty)) : ''}</span></td>
              <td>{all.amount ? pct(y.amount / all.amount) : '—'}</td>
              <td>{rub(y.amount)} <span className={y.amount < b.amount ? 'dn' : 'up'}>{b.amount ? sign(delta(y.amount, b.amount)) : ''}</span></td>
              <td>{rub(y.qty ? y.amount / y.qty : 0)}</td>
              <td>{fn.ad_spend ? rub(fn.ad_spend) : '—'}</td><td>{y.amount && fn.ad_spend ? pctOr(fn.ad_spend / y.amount, 1) : '—'}</td>
              <td>{pctOr(fn.spp)}</td><td>{pctOr(fn.adCtr, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {byProd.length > 0 && (<>
        <div className="rep-sub">По товарам{n > 1 ? '' : ', к предыдущему дню'} · <span className="up">растут {cnt('st-up')}</span> · ровно {cnt('st-eq')} · <span className="dn">просели {cnt('st-dn')}</span></div>
        <div className="pgrid">
          {byProd.map(r => (
            <div key={r.id} className={'pc ' + r.st[1]}>
              <div className="pc-top"><b>{r.name}</b><span className="st">{r.st[0]}</span></div>
              <div className="pc-main">
                <div><big>{rub(r.y.amount)}</big> {dd(r.y.amount, r.b.amount)}<small>{int(r.y.qty)} шт {dd(r.y.qty, r.b.qty)} · доля {all.amount ? pct(r.y.amount / all.amount) : '—'}</small></div>
                <Bars vals={r.week} />
              </div>
              <div className="pc-row">
                <div><small>Переходы</small><b>{int(r.wf.clicks)}</b>{dd(r.wf.clicks, r.wfb.clicks)}</div>
                <div><small>В корзину</small><b>{pctOr(r.wf.toCart)}</b><i>{int(r.wf.carts)} шт</i></div>
                <div><small>В заказ</small><b>{pctOr(r.wf.toOrder)}</b><i>{int(r.wf.wbOrders)} шт</i></div>
              </div>
              <div className="pc-row">
                <div><small>Реклама</small><b>{r.f.ad_spend ? rub(r.f.ad_spend) : '—'}</b>{dd(r.f.ad_spend, r.fb.ad_spend)}</div>
                <div><small>ДРР</small><b className={r.drr != null && r.drr > 0.3 ? 'dn' : ''}>{r.f.ad_spend && r.drr != null ? pctOr(r.drr, 0) : '—'}</b></div>
                <div><small>CTR рекл.</small><b>{pctOr(r.f.adCtr, 1)}</b></div>
              </div>
              {r.flags.length > 0 && <div className="pc-flags">{r.flags.map(x => <span key={x}>{x}</span>)}</div>}
            </div>
          ))}
        </div>
        <div className="rep-foot">Статус: выручка к среднему за 7 дней до {n > 1 ? 'периода' : 'дня'}. Растёт от +15%, просел от −25%. Воронка по WB, реклама WB и Ozon.</div>
      </>)}
    </div>
  );
}

// Мини-столбики продаж за 7 дней, последний день выделен
function Bars({ vals }: { vals: number[] }) {
  const max = Math.max(...vals, 1);
  return (
    <svg viewBox="0 0 84 22" className="rep-bars" aria-hidden="true">
      {vals.map((v, i) => <rect key={i} x={i * 12} y={22 - Math.max(v / max * 22, v ? 2 : 1)} width="9" height={Math.max(v / max * 22, v ? 2 : 1)} rx="1.5" fill={i === vals.length - 1 ? '#ffe14d' : v ? '#3fd49a' : '#333'} />)}
    </svg>
  );
}
