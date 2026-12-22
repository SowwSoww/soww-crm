import { db } from './db';

// Самовыкупы временно выключены (22.12.2026): из заказов не вычитаются, плашки, колонки и раздел скрыты.
// Чтобы вернуть всё, поставь true. Записи в self_buyouts не удалены.
export const SELF_ON: boolean = false;

export interface Sale { d: string; mp: string; product_id: string; qty: number; amount: number; cancelled: number; rawQty?: number; rawAmount?: number }
export interface Product { id: string; name: string; is_active: boolean }

// Даты считаем по Москве, как в кабинетах маркетплейсов
export const mskToday = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const monthStart = (s: string) => s.slice(0, 8) + '01';
export const daysInMonth = (s: string) => { const [y, m] = s.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const addMonths = (s: string, n: number) => { const [y, m] = s.split('-').map(Number); return iso(new Date(Date.UTC(y, m - 1 + n, 1))); };
export const monthName = (s: string) => new Date(s + 'T00:00:00Z').toLocaleString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const rub = (n: number) => Math.round(n).toLocaleString('ru-RU') + ' ₽';
export const int = (n: number) => Math.round(n).toLocaleString('ru-RU');
export const pct = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) : 0) + '%';
export const delta = (a: number, b: number) => (b ? (a - b) / b : 0);
export const sign = (n: number) => (n > 0 ? '+' : '') + Math.round(n * 100) + '%';

export async function loadSales(from: string, to: string): Promise<Sale[]> {
  const { data, error } = await db.rpc('sales_daily', { p_from: from, p_to: to });
  if (error) throw error;
  const rows = ((data ?? []) as Sale[]).map(r => ({ ...r, qty: Number(r.qty), amount: Number(r.amount), cancelled: Number(r.cancelled), rawQty: Number(r.qty), rawAmount: Number(r.amount) }));
  // rawQty и rawAmount: до вычета самовыкупов, нужны для средней цены
  if (!SELF_ON) return rows;
  // Самовыкупы вычитаем из заказов: в отчетах только настоящие продажи, самовыкупы показываем отдельно.
  // Строка «за месяц» (из финотчета, без дат) раскладывается поровну на все дни месяца.
  const self = await loadSelf(monthStart(from), to).catch(() => [] as SelfBuy[]);
  for (const s of self) {
    if (s.whole_month) {
      const dim = daysInMonth(s.date), m = s.date.slice(0, 7);
      for (const r of rows.filter(r => r.d.slice(0, 7) === m && r.mp === s.mp && r.product_id === s.product_id)) {
        r.qty = Math.max(0, r.qty - s.qty / dim); r.amount = Math.max(0, r.amount - s.amount / dim);
      }
      continue;
    }
    const r = rows.find(r => r.d === s.date && r.mp === s.mp && r.product_id === s.product_id);
    if (r) { r.qty = Math.max(0, r.qty - s.qty); r.amount = Math.max(0, r.amount - s.amount); }
  }
  return rows;
}
export interface SelfBuy { id: number; date: string; product_id: string; mp: string; qty: number; amount: number; note: string | null; whole_month: boolean }
export async function loadSelf(from: string, to: string): Promise<SelfBuy[]> {
  const { data, error } = await db.from('self_buyouts').select('*').gte('date', from).lte('date', to).order('date', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as SelfBuy[]).map(r => ({ ...r, qty: Number(r.qty), amount: Number(r.amount) }));
}
export async function loadProducts(): Promise<Product[]> {
  const { data, error } = await db.from('products').select('id, name, is_active').order('name');
  if (error) throw error;
  return (data ?? []) as Product[];
}
// План продаж. Два вида строк: по дням (дата, товар, МП) и общий на месяц (первое число месяца, mp = '*').
export interface PlanRow { date: string; product_id: string; mp: string; amount: number }
export async function loadPlanRows(month: string): Promise<PlanRow[]> {
  const end = addDays(addMonths(month, 1), -1);
  const { data, error } = await db.from('sales_plan').select('date, product_id, mp, amount').gte('date', month).lte('date', end).limit(5000);
  if (error) throw error;
  return ((data ?? []) as PlanRow[]).map(r => ({ ...r, amount: Number(r.amount) }));
}
// План на месяц по товарам: { collagen: 500000, ... }
export async function loadPlan(month: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const r of await loadPlanRows(month)) out[r.product_id] = (out[r.product_id] ?? 0) + r.amount;
  return out;
}
// План за отрезок дней: дневные строки как есть, общий месячный план равномерно по дням
export function planIn(rows: PlanRow[], from: string, to: string, f: (r: PlanRow) => boolean = () => true) {
  let sum = 0;
  for (const r of rows.filter(f)) {
    if (r.mp === '*') {
      const dim = daysInMonth(r.date);
      const a = from > r.date ? from : r.date; const lastDay = addDays(addMonths(r.date, 1), -1); const b = to < lastDay ? to : lastDay;
      const n = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400_000) + 1;
      if (n > 0) sum += r.amount / dim * n;
    } else if (r.date >= from && r.date <= to) sum += r.amount;
  }
  return sum;
}
export const total = (rows: Sale[], f: (r: Sale) => boolean = () => true) =>
  rows.filter(f).reduce((a, r) => ({ qty: a.qty + r.qty, amount: a.amount + r.amount, cancelled: a.cancelled + r.cancelled }), { qty: 0, amount: 0, cancelled: 0 });

// Воронка, реклама и СПП по дням
export interface Fn { d: string; mp: string; product_id: string; views: number | null; clicks: number; carts: number; orders: number; orders_sum: number; buyouts: number; buyouts_sum: number; ad_spend: number; ad_views: number; ad_clicks: number; ad_orders: number; spp: number | null }
export async function loadFunnel(from: string, to: string): Promise<Fn[]> {
  const { data, error } = await db.rpc('funnel_ads_daily', { p_from: from, p_to: to });
  if (error) throw error;
  const n = (v: unknown) => (v == null ? 0 : Number(v));
  return ((data ?? []) as Record<string, unknown>[]).map(r => ({
    d: String(r.d), mp: String(r.mp), product_id: String(r.product_id),
    views: r.views == null ? null : Number(r.views), clicks: n(r.clicks), carts: n(r.carts), orders: n(r.orders), orders_sum: n(r.orders_sum),
    buyouts: n(r.buyouts), buyouts_sum: n(r.buyouts_sum), ad_spend: n(r.ad_spend), ad_views: n(r.ad_views), ad_clicks: n(r.ad_clicks), ad_orders: n(r.ad_orders),
    spp: r.spp == null ? null : Number(r.spp)
  }));
}
// cancels: отмены WB за тот же отрезок (из заказов), нужны для % выкупа по формуле WB
export function fnTotal(rows: Fn[], f: (r: Fn) => boolean = () => true, cancels: number | null = null) {
  const t = { views: 0, viewsClicks: 0, clicks: 0, carts: 0, orders: 0, wbOrders: 0, orders_sum: 0, buyouts: 0, buyouts_sum: 0, ad_spend: 0, ad_views: 0, ad_clicks: 0, sppSum: 0, sppN: 0 };
  for (const r of rows.filter(f)) {
    if (r.views != null) { t.views += r.views; t.viewsClicks += r.clicks; }
    t.clicks += r.clicks; t.carts += r.carts; t.orders += r.orders; if (r.mp === 'WB') t.wbOrders += r.orders; t.orders_sum += r.orders_sum;
    t.buyouts += r.buyouts; t.buyouts_sum += r.buyouts_sum; t.ad_spend += r.ad_spend; t.ad_views += r.ad_views; t.ad_clicks += r.ad_clicks;
    if (r.spp != null) { t.sppSum += r.spp; t.sppN++; }
  }
  return {
    ...t,
    ctr: t.views ? t.viewsClicks / t.views : null,          // CTR карточки, только где маркетплейс отдает показы (Ozon)
    toCart: t.clicks ? t.carts / t.clicks : null,
    // Как в кабинете WB: заказы ÷ корзины (корзины есть только у WB, поэтому и заказы берем WB)
    toOrder: t.carts ? t.wbOrders / t.carts : null,
    // Как в кабинете WB: выкупы ÷ (выкупы + отмены), заказы в пути не учитываем
    buyoutRate: cancels != null ? (t.buyouts + cancels ? t.buyouts / (t.buyouts + cancels) : null) : null,
    adCtr: t.ad_views ? t.ad_clicks / t.ad_views : null,
    spp: t.sppN ? t.sppSum / t.sppN / 100 : null
  };
}
export const pctOr = (n: number | null, digits = 0) => (n == null || !Number.isFinite(n) ? '—' : (n * 100).toFixed(digits).replace('.', ',') + '%');
