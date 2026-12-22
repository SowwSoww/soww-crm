import { useEffect, useState } from 'react';
import { db } from '../db';
import { Sec, type Edit } from './CallEdit';
import { addDays, int, pctOr, rub } from '../reports';

// Внешняя реклама для созвона: публикации из «Рекламы и блогеров», туда их присылает лист «Внешнее продвижение».
// Неделя определяется по дате публикации, цифры это весь накопленный результат публикации.
type N = number | null;
export interface Post { id: number; date: string; blogger: string; product: string; status: string; cost: number; reach: N; clicks: N; carts: N; orders: N; buyouts: N; revenue: N }
export interface PromoSum { n: number; cost: number; reach: number; cpm: N; clicks: number; carts: number; orders: number; buyouts: number; revenue: number }

export function usePromo(week: string) {
  const [data, setData] = useState<{ week: string; posts: Post[] } | null>(null);
  useEffect(() => {
    let on = true;
    Promise.all([
      db.from('promo_posts').select('*').gte('date', addDays(week, -14)).lte('date', addDays(week, 6)).order('date'),
      db.from('products').select('id, name, cost')
    ]).then(([p, pr]) => {
      const prods = (pr.data ?? []) as { id: string; name: string; cost: number }[];
      const posts = ((p.data ?? []) as (Post & { product_id: string | null; fee: number; delivery: number; gift_rub: N; gift_qty: number })[]).map(r => {
        const prod = prods.find(x => x.id === r.product_id);
        return { ...r, product: prod?.name ?? '', revenue: r.revenue == null ? null : Number(r.revenue), cost: Number(r.fee) + Number(r.delivery) + (r.gift_rub != null ? Number(r.gift_rub) : r.gift_qty * Number(prod?.cost ?? 0)) };
      });
      if (on) setData({ week, posts });
    });
    return () => { on = false; };
  }, [week]);
  return data?.week === week ? data.posts : null;
}

const inWeek = (posts: Post[], w: string) => posts.filter(p => p.date >= w && p.date <= addDays(w, 6));
export function sumPromo(posts: Post[] | null, w: string): PromoSum | null {
  const l = inWeek(posts ?? [], w).filter(p => p.status === 'fact');
  if (!l.length) return null;
  const add = (k: 'cost' | 'reach' | 'clicks' | 'carts' | 'orders' | 'buyouts' | 'revenue', x = l) => x.reduce((a, p) => a + (p[k] ?? 0), 0);
  const seen = l.filter(p => p.reach); // CPM только по публикациям, где охват известен
  return { n: l.length, cost: add('cost'), reach: add('reach'), cpm: seen.length ? add('cost', seen) * 1000 / add('reach', seen) : null, clicks: add('clicks'), carts: add('carts'), orders: add('orders'), buyouts: add('buyouts'), revenue: add('revenue') };
}

// Ручные правки недельных итогов: главнее листа. Ключ: неделя|ext|показатель
export type ExtKey = 'clicks' | 'carts' | 'orders' | 'buyouts';
export const extKey = (w: string, k: ExtKey) => `${w}|ext|${k}`;
export function withEdits(s: PromoSum | null, w: string, edits: Record<string, Edit>): PromoSum | null {
  const own = (['clicks', 'carts', 'orders', 'buyouts'] as const).filter(k => edits[extKey(w, k)]);
  if (!own.length) return s;
  const r: PromoSum = { ...(s ?? { n: NaN, cost: NaN, reach: NaN, cpm: null, clicks: NaN, carts: NaN, orders: NaN, buyouts: NaN, revenue: NaN }) };
  own.forEach(k => { r[k] = edits[extKey(w, k)].v; });
  return r;
}

const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const show = (n: N | undefined, f: (n: number) => string) => (n == null || !Number.isFinite(n) ? '—' : f(n));
const div = (a: number, b: number): N => (b ? a / b : null);

export default function WeekPromo({ week, posts, sums }: { week: string; posts: Post[] | null; sums: (PromoSum | null)[] }) {
  if (!posts) return null;
  const w1 = addDays(week, -14), w2 = addDays(week, -7);
  const span = (w: string) => `${dm(w)}–${dm(addDays(w, 6))}`;
  const [T, P, Q] = sums;
  const list = inWeek(posts, week);
  if (!Q && !P && !T && !list.length) return null;
  const pct = (n: number) => pctOr(n, 1);
  // good: рост это хорошо, false: рост это плохо, без значения: просто расход
  const rows: [string, (x: PromoSum) => N, (n: number) => string, boolean?][] = [
    ['Публикаций', x => x.n, int], ['Затраты с товаром', x => x.cost, rub], ['Охват', x => x.reach, int, true], ['CPM, цена 1000 просмотров', x => x.cpm, rub, false],
    ['Переходы', x => x.clicks, int, true], ['Цена перехода', x => div(x.cost, x.clicks), rub, false], ['Корзины', x => x.carts, int, true], ['Из перехода в корзину', x => div(x.carts, x.clicks), pct, true],
    ['Заказы', x => x.orders, int, true], ['CPO, цена одного заказа', x => div(x.cost, x.orders), rub, false], ['Выкупы', x => x.buyouts, int, true], ['Сумма заказов', x => x.revenue, rub, true]
  ];
  const step = (a: PromoSum | null, b: PromoSum | null, g: (x: PromoSum) => N, f: (n: number) => string, good?: boolean) => {
    const x = a && g(a), y = b && g(b);
    if (x == null || !y || !Number.isFinite(x)) return <td className="num ch">—</td>;
    const d = f === pct ? Math.round((x - y) * 1000) / 10 : Math.round((x - y) / y * 100);
    const text = (d > 0 ? '+' : d < 0 ? '−' : '') + String(Math.abs(d)).replace('.', ',') + (f === pct ? ' п.п.' : '%');
    return <td className={'num ch ' + (good === undefined || !d ? '' : d > 0 === good ? 'pos' : 'neg')}>{text}</td>;
  };
  return (
    <Sec id="s.blog" title="Блогеры">
      <div className="tw"><table className="tbl">
        <thead><tr><th>Показатель</th><th className="num">{span(w1)}</th><th className="num">{span(w2)}</th><th className="num ch">Изм.</th><th className="num">{span(week)}</th><th className="num ch">Изм.</th></tr></thead>
        <tbody>{rows.map(([t, g, f, good]) => (
          <tr key={t}><td>{t}</td><td className="num mut">{show(Q && g(Q), f)}</td><td className="num">{show(P && g(P), f)}</td>{step(P, Q, g, f, good)}<td className="num b">{show(T && g(T), f)}</td>{step(T, P, g, f, good)}</tr>
        ))}</tbody>
      </table></div>
      <p className="note">По дате публикации. У свежих публикаций переходы и заказы ещё набираются.</p>
      {list.length > 0 && <div className="tw"><table className="tbl">
        <thead><tr><th>Дата</th><th>Блогер</th><th>Товар</th><th className="num">Затраты</th><th className="num">Охват</th><th className="num">Переходы</th><th className="num">Корзины</th><th className="num">Заказы</th><th className="num">Выкупы</th><th className="num">Сумма заказов</th></tr></thead>
        <tbody>{list.map(p => (
          <tr key={p.id} className={p.status === 'plan' ? 'dim' : ''}><td>{dm(p.date)}</td><td>{p.blogger}{p.status === 'plan' ? ', план' : ''}</td><td>{p.product}</td><td className="num">{rub(p.cost)}</td><td className="num">{show(p.reach, int)}</td>
            <td className="num">{show(p.clicks, int)}</td><td className="num">{show(p.carts, int)}</td><td className="num">{show(p.orders, int)}</td><td className="num">{show(p.buyouts, int)}</td><td className="num">{show(p.revenue, rub)}</td></tr>
        ))}</tbody>
      </table></div>}
    </Sec>
  );
}
