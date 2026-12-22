import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { Num, Row, Sec, useCall, type Cell } from './CallEdit';
import { addDays, int, loadSales, loadSelf, monthStart, daysInMonth, pctOr, rub, total, type Sale, type SelfBuy } from '../reports';

// Финрезультат недели, самовыкупы, блогеры и креаторы для созвона.
// Операции, отчёт по блогерам и подменные артикулы присылает скрипт из Google таблиц (вкладки «Неделя: …» в sheet_reports).
type N = number | null;
type Rows = string[][];
interface Prod { id: string; name: string; cost: number }
interface Data { week: string; ops: Rows | null; blog: Rows | null; arts: Rows | null; at: string; prods: Prod[]; sales: Sale[]; self: SelfBuy[]; test: { date: string; spend: number }[] }
// Тест Ozon: оплата за клик на семи товарах, кампании запущены 13.12.2026
const TEST_OZON = ['55411003', '55411004', '55411005', '55411006', '55411007', '55411008', '55411009'];
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const num = (s: string | undefined) => Number(String(s ?? '').replace(/[\s\u00a0\u202f₽]/g, '').replace('−', '-').replace(',', '.')) || 0;
const show = (n: N, f: (n: number) => string) => (n == null || !Number.isFinite(n) ? '—' : f(n));
const div = (a: number, b: number): N => (b ? a / b : null);
const money = (n: number) => rub(n).replace('-', '−');

// Статьи таблицы в строки отчёта. Операции Ozon без статьи приходят как «? название»
type G = 'rev' | 'com' | 'ads' | 'rvw' | 'sub' | 'log';
const GROUP: Record<string, G> = { 'Выручка': 'rev', 'Комиссия': 'com', 'Эквайринг': 'com', 'Клики и поиск': 'ads', 'Оплата за заказ': 'ads', 'Звёздные товары': 'ads', 'Внешняя реклама': 'ads', '? Promotion': 'ads', 'Отзывы': 'rvw', 'Подписки': 'sub' };

function finance(ops: Rows, week: string, prods: Prod[], mp?: string) {
  const t = { rev: 0, com: 0, ads: 0, rvw: 0, sub: 0, log: 0, qty: 0, cogs: 0, noCost: new Set<string>(), any: false };
  for (const [w, m, art, prod, sv, sum, q] of ops) {
    if (w !== week || (mp && m !== mp) || sv) continue; // «СВ» это сторно самовыкупов одной суммой за месяц
    t.any = true;
    const g = GROUP[art] ?? 'log';
    t[g] += num(sum);
    if (g === 'rev') {
      const p = prods.find(x => x.id === prod); const n = num(q);
      t.qty += n; t.cogs -= n * (p?.cost ?? 0);
      if (n && !p?.cost) t.noCost.add(p?.name ?? prod);
    }
  }
  const margin = t.rev + t.com + t.log + t.cogs;
  return { ...t, margin, profit: margin + t.ads + t.rvw + t.sub };
}

const KEYS = ['rev', 'qty', 'com', 'log', 'cogs', 'ads', 'test', 'rvw', 'sub'] as const;
type Key = typeof KEYS[number];

function selfIn(rows: SelfBuy[], a: string, b: string, mp?: string) {
  let qty = 0, amount = 0;
  for (const s of rows) {
    if (mp && s.mp !== mp) continue;
    let k = s.date >= a && s.date <= b ? 1 : 0;
    if (s.whole_month) {
      const dim = daysInMonth(s.date), last = s.date.slice(0, 8) + dim;
      const x = a > s.date ? a : s.date, y = b < last ? b : last;
      k = Math.max(0, Math.round((Date.parse(y) - Date.parse(x)) / 86400_000) + 1) / dim;
    }
    qty += s.qty * k; amount += s.amount * k;
  }
  return { qty, amount };
}

function useWeek(week: string) {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let on = true; setErr('');
    const from = addDays(week, -14), to = addDays(week, 6);
    Promise.all([
      db.from('sheet_reports').select('tab, rows, updated_at').like('tab', 'Неделя:%'),
      db.from('products').select('id, name, cost'), loadSales(from, to), loadSelf(monthStart(from), to),
      db.from('ads_daily').select('date, spend').eq('mp', 'Ozon').in('campaign_id', TEST_OZON).gte('date', from).lte('date', to)
    ]).then(([s, p, sales, self, ads]) => {
      if (s.error) throw s.error;
      if (p.error) throw p.error;
      if (ads.error) throw ads.error;
      const tabs = (s.data ?? []) as { tab: string; rows: Rows; updated_at: string }[];
      const get = (n: string) => tabs.find(x => x.tab === 'Неделя: ' + n)?.rows ?? null;
      if (on) setData({ week, ops: get('операции'), blog: get('блогеры'), arts: get('артикулы'), at: tabs[0]?.updated_at ?? '', prods: (p.data ?? []).map(x => ({ ...x, cost: Number(x.cost) })) as Prod[], sales, self, test: (ads.data ?? []).map(x => ({ date: String(x.date), spend: Number(x.spend) })) });
    }).catch(e => { if (on) setErr(msg(e)); });
    return () => { on = false; };
  }, [week]);
  return { data: data?.week === week ? data : null, err };
}

export function WeekFinance({ week }: { week: string }) {
  const { data, err } = useWeek(week);
  const { edits } = useCall();
  if (err) return <p className="err">{err}</p>;
  if (!data) return <p className="mut">Загрузка…</p>;
  const end = addDays(week, 6), pw = addDays(week, -7), pe = addDays(week, -1), qw = addDays(week, -14), qe = addDays(week, -8);
  const s1 = `${dm(qw)}–${dm(qe)}`, s2 = `${dm(pw)}–${dm(pe)}`, s3 = `${dm(week)}–${dm(end)}`;
  const last = data.ops?.[0]?.[0] === 'last' ? data.ops[0][1] : '';
  // Исходные цифры площадки, на них накладываются ручные правки, маржа и прибыль считаются заново
  const raw = (w: string, mp: string) => ({ ...finance(data.ops ?? [], w, data.prods, mp), test: mp === 'WB' ? 0 : data.test.filter(r => r.date >= w && r.date <= addDays(w, 6)).reduce((a, r) => a - r.spend, 0) });
  const fixed = (w: string, mp: string) => {
    const r = raw(w, mp);
    for (const k of KEYS) { const e = edits[`${w}|${mp}|f.${k}`]; if (e) { r[k] = e.v; r.any = true; } }
    return r;
  };
  const f = (w: string, mp?: string) => {
    const list = mp ? [fixed(w, mp)] : [fixed(w, 'WB'), fixed(w, 'Ozon')];
    const t = { rev: 0, qty: 0, com: 0, log: 0, cogs: 0, ads: 0, test: 0, rvw: 0, sub: 0, noCost: new Set<string>(), any: false };
    for (const x of list) { for (const k of KEYS) t[k] += x[k]; x.noCost.forEach(n => t.noCost.add(n)); t.any = t.any || x.any; }
    const margin = t.rev + t.com + t.log + t.cogs;
    return { ...t, margin, profit: margin + t.ads + t.rvw + t.sub };
  };
  const W = f(week, 'WB'), O = f(week, 'Ozon'), T = f(week), P = f(pw), Q = f(qw), PW = f(pw, 'WB'), PO = f(pw, 'Ozon');
  const hasTest = T.test || P.test || Q.test;
  type F = typeof T;
  const rows: { t: string; g: (x: F) => N; fmt: (n: number) => string; strong?: boolean; k?: Key; cost?: boolean }[] = [
    { t: 'Выручка вместе с самовыкупами', g: x => x.rev, fmt: money, k: 'rev' }, { t: 'Продано, шт', g: x => x.qty, fmt: int, k: 'qty' }, { t: 'Средняя цена продажи', g: x => div(x.rev, x.qty), fmt: money },
    { t: 'Комиссия и эквайринг', g: x => x.com, fmt: money, k: 'com', cost: true }, { t: 'Логистика, хранение, штрафы, прочее', g: x => x.log, fmt: money, k: 'log', cost: true }, { t: 'Себестоимость', g: x => x.cogs, fmt: money, k: 'cogs', cost: true },
    { t: 'Маржа до рекламы', g: x => x.margin, fmt: money, strong: true }, { t: 'Реклама внутренняя', g: x => x.ads, fmt: money, k: 'ads', cost: true }, { t: 'в том числе тест Ozon', g: x => x.test, fmt: money, k: 'test', cost: true },
    { t: 'Отзывы', g: x => x.rvw, fmt: money, k: 'rvw' }, { t: 'Подписки', g: x => x.sub, fmt: money, k: 'sub', cost: true },
    { t: 'Прибыль до налога', g: x => x.profit, fmt: money, strong: true }, { t: 'Прибыль без теста Ozon', g: x => x.profit - x.test, fmt: money, strong: true }, { t: 'Рентабельность', g: x => div(x.profit, x.rev), fmt: n => pctOr(n, 1).replace('-', '−') }
  ];
  const now = { WB: raw(week, 'WB'), Ozon: raw(week, 'Ozon') };
  const cell = (x: F, g: (x: F) => N, fmt: (n: number) => string) => (x.any ? show(g(x), fmt) : '—');
  const src = (mp: 'WB' | 'Ozon', k: Key | undefined, label: string, cost?: boolean): Cell | undefined => k && (k !== 'test' || mp === 'Ozon') ? { k: `${week}|${mp}|f.${k}`, label: `${label}, ${mp}, ${s3}`, raw: now[mp][k], cost } : undefined;
  const S = (a: string, b: string, mp?: string) => {
    const net = total(data.sales, r => r.d >= a && r.d <= b && (!mp || r.mp === mp)), s = selfIn(data.self, a, b, mp);
    return { net: net.amount, netQ: net.qty, self: s.amount, selfQ: s.qty, all: net.amount + s.amount };
  };
  const cols = [S(qw, qe), S(pw, pe), S(week, end), S(week, end, 'WB'), S(week, end, 'Ozon')];
  const selfRows: [string, (x: (typeof cols)[0]) => string][] = [
    ['Заказы с самовыкупами', x => rub(x.all)], ['Самовыкупы', x => rub(x.self)], ['Самовыкупы, шт', x => String(Math.round(x.selfQ * 10) / 10).replace('.', ',')],
    ['Заказы без самовыкупов', x => rub(x.net)], ['Доля самовыкупов', x => pctOr(div(x.self, x.all), 1)]
  ];
  const noCost = [...T.noCost];
  return (
    <>
      <Sec id="s.fin" title="Финрезультат">
      {!data.ops ? <p className="note">Операции из Google таблицы ещё не пришли.</p> : <>
        {last && last < end && <p className="note">Операции в таблице по {dm(last)}, неделя неполная. Запусти «Обновить всё» в таблице SOWW.</p>}
        <div className="tw"><table className="tbl">
          <thead><tr><th>Показатель</th><th className="num">{s1}</th><th className="num">{s2}</th><th className="num ch">Изм.</th><th className="num">{s3}</th><th className="num ch">Изм.</th><th className="num">WB, {s3}</th><th className="num ch">Изм.</th><th className="num">Ozon, {s3}</th><th className="num ch">Изм.</th></tr></thead>
          <tbody>{rows.filter(r => hasTest || !r.t.includes('тест')).map(({ t, g, fmt, strong, k, cost }) => {
            const step = (x: F, y: F) => {
              const a = g(x), b = g(y); const d = x.any && y.any && a != null && b != null ? a - b : null;
              const text = d == null ? '—' : !d ? '0' : t === 'Рентабельность' ? (d > 0 ? '+' : '−') + String(Math.abs(Math.round(d * 1000) / 10)).replace('.', ',') + ' п.п.' : (d > 0 ? '+' : '') + fmt(d).replace('-', '−');
              return <td className={'num ch ' + (strong && d ? (d > 0 ? 'pos' : 'neg') : '')}>{text}</td>;
            };
            return <Row key={t} id={'fin.' + t} name={t} className={strong ? 'wf-b' : ''}><td className="num mut">{cell(Q, g, fmt)}</td><td className="num">{cell(P, g, fmt)}</td>{step(P, Q)}<td className="num b">{cell(T, g, fmt)}</td>{step(T, P)}<Num c={src('WB', k, t, cost)} v={cell(W, g, fmt)} />{step(W, PW)}<Num c={src('Ozon', k, t, cost)} v={cell(O, g, fmt)} />{step(O, PO)}</Row>;
          })}</tbody>
        </table></div>
        <p className="note">По дате операции, из листа «Операции». Самовыкупы не вычтены. Без блогеров, фулфилмента, зарплат и налога.{noCost.length > 0 && ` Нет себестоимости: ${noCost.join(', ')}, прибыль чуть завышена.`}</p>
      </>}

      </Sec>
      <Sec id="s.self" title="Самовыкупы">
      <div className="tw"><table className="tbl">
        <thead><tr><th>Показатель</th><th className="num">{s1}</th><th className="num">{s2}</th><th className="num">{s3}</th><th className="num">WB, {s3}</th><th className="num">Ozon, {s3}</th></tr></thead>
        <tbody>{selfRows.map(([t, g]) => <tr key={t}><td>{t}</td>{cols.map((c, i) => <td key={i} className={'num' + (i === 2 ? ' b' : '')}>{g(c)}</td>)}</tr>)}</tbody>
      </table></div>
      </Sec>
    </>
  );
}

export function WeekBloggers({ week }: { week: string }) {
  const { data } = useWeek(week);
  if (!data) return null;
  const end = addDays(week, 6);
  // Период отчёта блогеров из заголовка «Отчет с 14.12 - 22.12», год берём от выбранной недели
  const blog = data.blog ?? [];
  const hd = blog.map(r => /с\s*(\d\d)\.(\d\d)\s*[-–—]\s*(\d\d)\.(\d\d)/.exec(r[0] ?? '')).find(Boolean);
  const y = Number(week.slice(0, 4));
  const iso = (dd: string, mm: string) => { const c = [y - 1, y, y + 1].map(v => `${v}-${mm}-${dd}`); return c.sort((a, b) => Math.abs(Date.parse(a) - Date.parse(week)) - Math.abs(Date.parse(b) - Date.parse(week)))[0]; };
  const from = hd ? iso(hd[1], hd[2]) : '', to = hd ? iso(hd[3], hd[4]) : '';
  const fits = !!hd && from <= end && to >= week;
  const paid = blog.filter(r => /коммер/i.test(r[3] ?? '') && r[2]).map(r => ({ name: r[2], fmt: r[4], cost: num(r[5]), views: num(r[6]), clicks: num(r[7]), carts: num(r[8]), orders: num(r[9]), buy: num(r[10]) }));
  const barter = blog.filter(r => /бартер/i.test(r[3] ?? '')).reduce((a, r) => { const n = /^(\d+)\s*шт/.exec((r[1] ?? '').trim()); return a + (n ? Number(n[1]) : 1); }, 0);
  const add = (k: 'cost' | 'views' | 'clicks' | 'carts' | 'orders' | 'buy') => paid.reduce((a, r) => a + r[k], 0);

  // Подменные артикулы: выгрузка WB без дат, поэтому показываем как накопленный итог
  const arts = (data.arts ?? []).map(r => ({ prod: r[0], creator: r[1] === 'Креатор', name: r[2], clicks: num(r[3]), carts: num(r[4]), orders: num(r[5]), buy: num(r[6]) }));
  const sum = (l: typeof arts) => l.reduce((a, r) => ({ clicks: a.clicks + r.clicks, carts: a.carts + r.carts, orders: a.orders + r.orders, buy: a.buy + r.buy }), { clicks: 0, carts: 0, orders: 0, buy: 0 });
  const cr = arts.filter(r => r.creator);
  const ids = [...new Set(arts.map(r => r.prod))];
  const line = (t: string, l: typeof arts, b = false) => { const s = sum(l); return <tr key={t} className={b ? 'wf-b' : ''}><td>{t}</td><td className="num">{int(s.clicks)}</td><td className="num">{int(s.carts)}</td><td className="num">{int(s.orders)}</td><td className="num">{int(s.buy)}</td><td className="num">{pctOr(div(s.orders, s.clicks), 1)}</td></tr>; };
  const active = new Set(cr.filter(r => r.clicks).map(r => r.name)).size;
  const top = [...new Set(cr.map(r => r.name))].map(n => ({ n, s: sum(cr.filter(r => r.name === n)) })).filter(x => x.s.orders).sort((a, b) => b.s.orders - a.s.orders || b.s.carts - a.s.carts).slice(0, 3);

  return (
    <>
      {fits && paid.length > 0 && <Sec id="s.blog" title="Блогеры">
        <p className="note">Отчёт из таблицы SOWW_PR new за {dm(from)}–{dm(to)}: {paid.length} платных публикаций, {barter} по бартеру.</p>
        <div className="tw"><table className="tbl">
          <thead><tr><th>Блогер</th><th>Формат</th><th className="num">Затраты</th><th className="num">Просмотры</th><th className="num">CPM</th><th className="num">Переходы</th><th className="num">Корзины</th><th className="num">Заказы</th><th className="num">Выкупы</th></tr></thead>
          <tbody>
            {paid.map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.fmt}</td><td className="num">{rub(r.cost)}</td><td className="num">{int(r.views)}</td><td className="num">{show(div(r.cost * 1000, r.views), rub)}</td><td className="num">{int(r.clicks)}</td><td className="num">{int(r.carts)}</td><td className="num">{int(r.orders)}</td><td className="num">{int(r.buy)}</td></tr>)}
            <tr className="wf-b"><td>Итого</td><td /><td className="num">{rub(add('cost'))}</td><td className="num">{int(add('views'))}</td><td className="num">{show(div(add('cost') * 1000, add('views')), rub)}</td><td className="num">{int(add('clicks'))}</td><td className="num">{int(add('carts'))}</td><td className="num">{int(add('orders'))}</td><td className="num">{int(add('buy'))}</td></tr>
          </tbody>
        </table></div>
      </Sec>}
      {arts.length > 0 && <Sec id="s.arts" title="Креаторы и подменные артикулы">
        <p className="note">Накопленный итог последней выгрузки WB, не за неделю: в выгрузке нет дат. Активных креаторов {active}.{top.length > 0 && ` Лидеры по заказам: ${top.map(x => `${x.n} (${x.s.orders})`).join(', ')}.`}</p>
        <div className="tw"><table className="tbl">
          <thead><tr><th>Источник</th><th className="num">Переходы</th><th className="num">Корзины</th><th className="num">Заказы</th><th className="num">Выкупы</th><th className="num">В заказ</th></tr></thead>
          <tbody>
            {line('Креаторы', cr)}{line('Блогеры и посевы', arts.filter(r => !r.creator))}{line('Итого', arts, true)}
            {ids.map(id => line(data.prods.find(p => p.id === id)?.name ?? id, arts.filter(r => r.prod === id)))}
          </tbody>
        </table></div>
      </Sec>}
      {data.at && <p className="note">Из Google таблиц, получено {new Date(data.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.</p>}
    </>
  );
}
