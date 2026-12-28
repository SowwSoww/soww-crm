import { db } from './db';
import { addDays } from './reports';

// История цены по заказам: цена до СПП, самая высокая за день (часть заказов бывает за полцены по промокоду).
export interface Zone { a: number; b: number; from: number; to: number; move: boolean }
export interface Order { d: string; price: number; product: string }

// product пустой: заказы по всем товарам
export async function loadPrices(product: string, mp: string, from: string): Promise<Order[]> {
  const out: Order[] = [];
  for (let i = 0; ; i += 1000) {
    let q = db.from('orders').select('created_at, amount, qty, product_id').eq('mp', mp);
    if (product) q = q.eq('product_id', product);
    const { data, error } = await q.gte('created_at', addDays(from, -7) + 'T00:00:00+03:00').gt('amount', 0).order('created_at').range(i, i + 999);
    if (error) throw error;
    for (const r of data ?? []) out.push({ d: new Date(Date.parse(r.created_at) + 3 * 3600_000).toISOString().slice(0, 10), price: Number(r.amount) / Math.max(1, Number(r.qty) || 1), product: String(r.product_id ?? '') });
    if ((data ?? []).length < 1000) return out;
  }
}

export function priceByDay(orders: Order[], days: string[]): (number | null)[] {
  const max = new Map<string, number>();
  for (const o of orders) max.set(o.d, Math.max(max.get(o.d) ?? 0, o.price));
  let prev: number | null = null;
  const all = [...new Set([...max.keys(), ...days])].sort(), by = new Map<string, number | null>();
  for (const d of all) {
    const p = max.get(d);
    // Весь день только заказы за полцены: полная цена не менялась
    if (p != null && !(prev && p / prev > 0.45 && p / prev < 0.55)) prev = p;
    by.set(d, prev);
  }
  return days.map(d => by.get(d) ?? null);
}

// Средняя цена по всем товарам. Набор товаров один и тот же на весь период (те, что продаются с его начала),
// иначе средняя прыгала бы от запуска новинок, а не от смены цен.
export function avgPriceByDay(orders: Order[], days: string[]): { prices: (number | null)[]; ids: string[] } {
  const ids: string[] = [], rows: number[][] = [];
  for (const id of [...new Set(orders.map(o => o.product))].filter(Boolean)) {
    const p = priceByDay(orders.filter(o => o.product === id), days), k = p.findIndex(v => v != null);
    if (k < 0 || k > 7) continue;
    ids.push(id); rows.push(p.map(v => v ?? p[k]!));
  }
  return { ids, prices: days.map((_, i) => (rows.length ? rows.reduce((a, r) => a + r[i], 0) / rows.length : null)) };
}

// Дни с одной ценой склеиваем в отрезки. Несколько коротких отрезков подряд это период, когда цену двигали.
export function zones(prices: (number | null)[]): Zone[] {
  const seg: { a: number; b: number; v: number[] }[] = [];
  const med = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)];
  prices.forEach((p, i) => {
    if (p == null) return;
    const l = seg[seg.length - 1];
    if (l && l.b === i - 1 && Math.abs(p / med(l.v) - 1) < 0.035) { l.b = i; l.v.push(p); } else seg.push({ a: i, b: i, v: [p] });
  });
  const out: Zone[] = [];
  for (let i = 0; i < seg.length; i++) {
    let j = i;
    while (j < seg.length && seg[j].b - seg[j].a < 3) j++;
    if (j - i >= 2) { out.push({ a: seg[i].a, b: seg[j - 1].b, from: med(seg[i].v), to: med(seg[j - 1].v), move: true }); i = j - 1; continue; }
    const p = med(seg[i].v);
    out.push({ a: seg[i].a, b: seg[i].b, from: p, to: p, move: false });
  }
  return out;
}
