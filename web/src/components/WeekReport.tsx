import SelfNote from './SelfNote';
import { Num, Row, Sec, useCall, type Cell } from './CallEdit';
import { useEffect, useState } from 'react';
import { msg } from '../db';
import { addDays, addMonths, fnTotal, int, loadFunnel, loadPlanRows, loadProducts, loadSales, monthStart, mskToday, pctOr, planIn, rub, total, type Fn, type PlanRow, type Product, type Sale } from '../reports';

// Недельный отчет WB + Ozon для созвона: итоги, выводы, продажи с планом, воронка, реклама и товары.
// Все цифры берутся из базы CRM, руками ничего вносить не нужно.
interface Data { week: string; sales: Sale[]; fn: Fn[]; plan: PlanRow[]; products: Product[] }
type N = number | null;
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const div = (a: N, b: N): N => (a != null && b ? a / b : null);
const show = (n: N, f: (n: number) => string) => (n == null || !Number.isFinite(n) ? '—' : f(n));
const p1 = (n: number) => pctOr(n, 1);
const rub1 = (n: number) => n.toFixed(1).replace('.', ',') + ' ₽';
const diff = (a: N, b: N) => { if (a == null || !b) return '—'; const p = Math.round((a - b) / b * 100); return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%'; };
// Доли (ДРР, CTR, конверсии) сравниваем в процентных пунктах
const chg = (a: N, b: N, f: (n: number) => string) => { if (f !== p1 || a == null || !b) return diff(a, b); const d = Math.round((a - b) * 1000) / 10; return (d > 0 ? '+' : d < 0 ? '−' : '') + String(Math.abs(d)).replace('.', ',') + ' п.п.'; };
// inv: рост это плохо (ДРР, цена клика)
const tone = (a: N, b: N, inv = false) => { if (a == null || !b || diff(a, b) === '0%') return ''; return a > b !== inv ? 'pos' : 'neg'; };

export default function WeekReport({ week, ext }: { week: string; ext: { cur: N; prev: N } }) {
  const { edits, hidden } = useCall();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const end = addDays(week, 6), pFrom = addDays(week, -7), pEnd = addDays(week, -1), qFrom = addDays(week, -14), qEnd = addDays(week, -8);

  useEffect(() => {
    let on = true; setErr('');
    const months: string[] = [];
    for (let m = monthStart(qFrom); m <= end; m = addMonths(m, 1)) months.push(m);
    Promise.all([loadSales(qFrom, end), loadFunnel(qFrom, end), Promise.all(months.map(loadPlanRows)), loadProducts()])
      .then(([sales, fn, plan, products]) => { if (on) setData({ week, sales, fn, plan: plan.flat(), products }); })
      .catch(e => { if (on) setErr(msg(e)); });
    return () => { on = false; };
  }, [week, qFrom, end]);

  if (err) return <p className="err">{err}</p>;
  if (!data || data.week !== week) return <p className="mut">Загрузка…</p>;
  const { sales, fn, plan, products } = data;

  // Исходные цифры площадки за неделю. Ручные правки накладываются на них, всё остальное считается заново
  const raw = (a: string, b: string, mp?: string, id?: string) => {
    const ok = (r: { d: string; mp: string; product_id: string }) => r.d >= a && r.d <= b && (!mp || r.mp === mp) && (id == null || r.product_id === id);
    const t = total(sales, ok), x = fnTotal(fn, ok);
    return { amount: t.amount, qty: t.qty, ad: x.ad_spend, adViews: x.ad_views, adClicks: x.ad_clicks, adOrders: fn.filter(ok).reduce((n, r) => n + r.ad_orders, 0), clicks: x.clicks, carts: x.carts, orders: x.wbOrders, buySum: x.buyouts_sum };
  };
  type Raw = ReturnType<typeof raw>; type Key = keyof Raw;
  const fixed = (a: string, b: string, mp: string) => {
    const r = raw(a, b, mp);
    (Object.keys(r) as Key[]).forEach(k => { r[k] = edits[`${a}|${mp}|s.${k}`]?.v ?? r[k]; });
    return r;
  };
  const calc = (a: string, b: string, mp?: string, id?: string) => {
    let r: Raw;
    if (id != null) r = raw(a, b, mp, id);
    else if (mp) r = fixed(a, b, mp);
    else { const w = fixed(a, b, 'WB'), o = fixed(a, b, 'Ozon'); r = { ...w }; (Object.keys(r) as Key[]).forEach(k => { r[k] = w[k] + o[k]; }); }
    const ad = r.ad || null;
    return {
      amount: r.amount || null, qty: r.qty || null, ad, drr: div(ad, r.amount), adViews: r.adViews || null, adClicks: r.adClicks || null, adOrders: r.adOrders || null,
      adCtr: div(r.adClicks, r.adViews), cpm: div(r.ad * 1000, r.adViews), cpc: div(ad, r.adClicks), cpo: div(ad, r.adOrders),
      clicks: r.clicks || null, carts: r.carts || null, orders: r.clicks ? r.orders : null, toCart: div(r.carts, r.clicks), toOrder: div(r.orders, r.carts), all: div(r.orders, r.clicks), buySum: r.buySum || null
    };
  };
  type C = ReturnType<typeof calc>;
  const T = calc(week, end), P = calc(pFrom, pEnd), Q = calc(qFrom, qEnd);
  const W = calc(week, end, 'WB'), O = calc(week, end, 'Ozon'), PW = calc(pFrom, pEnd, 'WB'), PO = calc(pFrom, pEnd, 'Ozon'), QW = calc(qFrom, qEnd, 'WB'), QO = calc(qFrom, qEnd, 'Ozon');
  const planW = planIn(plan, week, end) || null, planP = planIn(plan, pFrom, pEnd) || null, planQ = planIn(plan, qFrom, qEnd) || null;
  const running = end >= mskToday();

  const rows: { t: string; f: (c: C) => N; fmt: (n: number) => string; inv?: boolean; flat?: boolean; k?: Key }[] = [
    { t: 'Сумма заказов', f: c => c.amount, fmt: rub, k: 'amount' },
    { t: 'Заказано, шт', f: c => c.qty, fmt: int, k: 'qty' },
    { t: 'Средний чек', f: c => div(c.amount, c.qty), fmt: rub },
    { t: 'Реклама внутренняя', f: c => c.ad, fmt: rub, flat: true, k: 'ad' },
    { t: 'ДРР, реклама к заказам', f: c => c.drr, fmt: p1, inv: true }
  ];

  // Товары: сортировка по сумме заказов, изменение к прошлой неделе
  const ids = [...new Set([...sales.map(r => r.product_id), ...fn.filter(r => r.ad_spend).map(r => r.product_id)])];
  const prods = ids.map(id => ({ id, name: products.find(p => p.id === id)?.name ?? (id || 'Без товара'), c: calc(week, end, undefined, id), p: calc(pFrom, pEnd, undefined, id), q: calc(qFrom, qEnd, undefined, id) }))
    .filter(r => r.c.amount || r.p.amount || r.q.amount || r.c.ad).sort((a, b) => (b.c.amount ?? 0) - (a.c.amount ?? 0));
  const moves = prods.map(r => ({ name: r.name, d: (r.c.amount ?? 0) - (r.p.amount ?? 0) })).sort((a, b) => b.d - a.d);
  const up = moves[0]?.d > 0 ? moves[0] : null, down = moves.length && moves[moves.length - 1].d < 0 ? moves[moves.length - 1] : null;

  // Выводы собираются только из цифр этой страницы
  const out: [string, string][] = [];
  if (T.amount && P.amount) out.push([T.amount >= P.amount ? 'Спрос вырос' : 'Спрос снизился', `Заказы ${rub(T.amount)}, ${diff(T.amount, P.amount)} к ${dm(pFrom)}–${dm(pEnd)}. WB ${diff(W.amount, PW.amount)}, Ozon ${diff(O.amount, PO.amount)}.`]);
  if (T.drr != null && P.drr != null) out.push([T.drr <= P.drr ? 'Реклама дешевле' : 'Реклама дороже', `ДРР ${p1(T.drr)} против ${p1(P.drr)}. На WB ${show(W.drr, p1)}, на Ozon ${show(O.drr, p1)}.`]);
  if (W.toCart != null && W.toOrder != null) out.push(['Воронка WB', `В корзину ${p1(W.toCart)} (было ${show(PW.toCart, p1)}), из корзины в заказ ${p1(W.toOrder)} (было ${show(PW.toOrder, p1)}).`]);
  if (up || down) out.push(['Товары', [up && `Больше всех вырос ${up.name}: +${rub(up.d)}.`, down && `Сильнее всех просел ${down.name}: −${rub(-down.d)}.`].filter(Boolean).join(' ')]);

  // Если за часть дней данных нет, сравнение неполное: предупреждаем
  const days = (a: string, b: string, f: (r: Fn) => boolean) => new Set(fn.filter(r => r.d >= a && r.d <= b && f(r)).map(r => r.d)).size;
  const gaps = running ? [] : ([['воронка WB', r => r.mp === 'WB' && r.clicks > 0], ['реклама WB', r => r.mp === 'WB' && r.ad_views > 0], ['реклама Ozon', r => r.mp === 'Ozon' && r.ad_views > 0]] as [string, (r: Fn) => boolean][])
    .flatMap(([t, f]) => ([[week, end], [pFrom, pEnd], [qFrom, qEnd]] as const).map(([a, b]) => ({ t, a, b, n: days(a, b, f) }))).filter(g => g.n < 7);

  // Три недели рядом: позапрошлая, прошлая с изменением, выбранная с изменением
  const s1 = `${dm(qFrom)}–${dm(qEnd)}`, s2 = `${dm(pFrom)}–${dm(pEnd)}`, s3 = `${dm(week)}–${dm(end)}`;
  const heads = <><th className="num">{s1}</th><th className="num">{s2}</th><th className="num">Изм.</th><th className="num">{s3}</th><th className="num">Изм.</th></>;
  const rawNow = { WB: raw(week, end, 'WB'), Ozon: raw(week, end, 'Ozon') };
  const cell = (mp: 'WB' | 'Ozon', k: Key | undefined, label: string): Cell | undefined => k && { k: `${week}|${mp}|s.${k}`, label: `${label}, ${mp}, ${s3}`, raw: rawNow[mp][k] };
  const three = (q: N, p: N, c: N, f: (n: number) => string, inv?: boolean, e?: Cell) => <>
    <td className="num mut">{show(q, f)}</td>
    <td className="num">{show(p, f)}</td><td className={'num ' + (inv === undefined ? '' : tone(p, q, inv))}>{chg(p, q, f)}</td>
    <Num c={e} v={show(c, f)} className="b" /><td className={'num ' + (inv === undefined ? '' : tone(c, p, inv))}>{chg(c, p, f)}</td>
  </>;
  const Card = ({ t, v, sub, a, b, inv }: { t: string; v: string; sub: string; a: N; b: N; inv?: boolean }) => (
    <div className="tile"><small>{t}</small><b className="wr-big">{v}</b><em className={'dl ' + tone(a, b, inv)}>{sub}</em></div>
  );
  const List = ({ id, mp, c, p, q, rows }: { id: string; mp: 'WB' | 'Ozon'; c: C; p: C; q: C; rows: [string, (x: C) => N, (n: number) => string, boolean?, Key?][] }) => (
    <table className="tbl wr-list"><thead><tr><th></th>{heads}</tr></thead>
      <tbody>{rows.map(([t, g, f, inv, k]) => <Row key={t} id={id + '.' + t} name={t}>{three(g(q), g(p), g(c), f, inv, cell(mp, k, t))}</Row>)}</tbody></table>
  );

  return (
    <>
      <SelfNote from={week} to={end} />
      {running && <p className="note">Неделя ещё идёт: цифры неполные, сравнение с полными прошлыми неделями.</p>}
      {gaps.length > 0 && <p className="note">Данные не за все дни: {gaps.map(g => `${g.t} ${dm(g.a)}–${dm(g.b)}, ${g.n} из 7`).join('; ')}.</p>}

      <Sec id="s.total" title="Итоги недели">
      <div className="tiles">
        <Card t="Заказы WB + Ozon" v={show(T.amount, rub)} sub={P.amount ? `${diff(T.amount, P.amount)} к ${s2}` : ''} a={T.amount} b={P.amount} />
        <Card t="План недели" v={planW ? pctOr(div(T.amount ?? 0, planW)) : '—'} sub={planW ? `план ${rub(planW)}` : 'план не задан'} a={null} b={null} />
        <Card t="ДРР итого" v={show(T.drr, p1)} sub={P.drr != null ? `${s2}: ${p1(P.drr)}` : ''} a={T.drr} b={P.drr} inv />
        <Card t="Заказы с внешней рекламы" v={show(ext.cur, int)} sub={ext.prev != null ? `${s2}: ${int(ext.prev)}` : ''} a={ext.cur} b={ext.prev} />
      </div>
      {!running && out.length > 0 && <div className="wr-out">{out.map(([t, x]) => <div key={t}><b>{t}</b><span>{x}</span></div>)}</div>}
      </Sec>

      <Sec id="s.sales" title="Продажи">
      <div className="tw"><table className="tbl wr-3">
        <thead><tr><th>Показатель</th>{heads}<th className="num">WB, {s3}</th><th className="num">Ozon, {s3}</th></tr></thead>
        <tbody>
          {rows.map(({ t, f, fmt, inv, flat, k }) => (
            <Row key={t} id={'sales.' + t} name={t}>{three(f(Q), f(P), f(T), fmt, flat ? undefined : !!inv)}<Num c={cell('WB', k, t)} v={show(f(W), fmt)} /><Num c={cell('Ozon', k, t)} v={show(f(O), fmt)} /></Row>
          ))}
          <Row id="sales.План на неделю" name="План на неделю">{three(planQ, planP, planW, rub)}<td className="num">—</td><td className="num">—</td></Row>
          <Row id="sales.Выполнение плана" name="Выполнение плана">{three(div(Q.amount, planQ), div(P.amount, planP), div(T.amount, planW), p1, false)}<td className="num">—</td><td className="num">—</td></Row>
          <Row id="sales.Выкуплено" name="Выкуплено из заказов недели, WB"><td className="num mut">{show(QW.buySum, rub)}</td><td className="num">{show(PW.buySum, rub)}</td><td className="num">—</td><td className="num b">{show(W.buySum, rub)}</td><td className="num">—</td><Num c={cell('WB', 'buySum', 'Выкуплено')} v={show(W.buySum, rub)} /><td className="num">—</td></Row>
        </tbody>
      </table></div>
      {!hidden.includes('sales.Выкуплено') && <p className="note">Выкупы WB считает на дату заказа и догружает до двух недель, поэтому свежая неделя всегда ниже прошлых.</p>}
      </Sec>

      <Sec id="s.funnel" title="Воронка и реклама">
      <div className="wr-cols">
        <div className="card"><h4>Воронка WB</h4><List id="fun" mp="WB" c={W} p={PW} q={QW} rows={[
          ['Переходы в карточку', x => x.clicks, int, false, 'clicks'], ['Положили в корзину', x => x.carts, int, false, 'carts'], ['Конверсия в корзину', x => x.toCart, p1, false],
          ['Заказали, шт', x => x.orders, int, false, 'orders'], ['Из корзины в заказ', x => x.toOrder, p1, false], ['Из перехода в заказ', x => x.all, p1, false]
        ]} /></div>
        {([['WB', W, PW, QW], ['Ozon', O, PO, QO]] as ['WB' | 'Ozon', C, C, C][]).map(([t, c, p, q]) => (
          <div className="card" key={t}><h4>Реклама {t}</h4><List id="ad" mp={t} c={c} p={p} q={q} rows={[
            ['Затраты', x => x.ad, rub, undefined, 'ad'], ['Показы', x => x.adViews, int, false, 'adViews'], ['Клики', x => x.adClicks, int, false, 'adClicks'], ['CTR', x => x.adCtr, p1, false],
            ['CPM', x => x.cpm, rub, true], ['CPC', x => x.cpc, rub1, true], ['Заказы с рекламы', x => x.adOrders, int, false, 'adOrders'], ['CPO', x => x.cpo, rub, true], ['ДРР', x => x.drr, p1, true]
          ]} /></div>
        ))}
      </div>
      </Sec>

      <Sec id="s.products" title="Товары">
      <div className="tw"><table className="tbl wr-3">
        <thead><tr><th>Товар, заказы</th>{heads}<th className="num">Шт</th><th className="num">Реклама</th><th className="num">ДРР</th><th className="num">ДРР, {s2}</th></tr></thead>
        <tbody>{prods.map(({ id, name, c, p, q }) => (
          <tr key={id}><td>{name}</td>{three(q.amount, p.amount ?? (q.amount ? 0 : null), c.amount ?? (p.amount ? 0 : null), rub, false)}
            <td className="num">{show(c.qty, int)}</td><td className="num">{show(c.ad, rub)}</td><td className="num">{show(c.drr, p1)}</td><td className="num mut">{show(p.drr, p1)}</td></tr>
        ))}{!prods.length && <tr><td colSpan={10} className="mut">За эти недели заказов в базе нет.</td></tr>}</tbody>
      </table></div>
      </Sec>
    </>
  );
}
