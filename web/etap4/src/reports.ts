import { db } from './db';

export interface Sale { d: string; mp: string; product_id: string; qty: number; amount: number; cancelled: number }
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
  return ((data ?? []) as Sale[]).map(r => ({ ...r, qty: Number(r.qty), amount: Number(r.amount), cancelled: Number(r.cancelled) }));
}
export async function loadProducts(): Promise<Product[]> {
  const { data, error } = await db.from('products').select('id, name, is_active').order('name');
  if (error) throw error;
  return (data ?? []) as Product[];
}
// План на месяц по товарам: { collagen: 500000, ... }
export async function loadPlan(month: string): Promise<Record<string, number>> {
  const { data, error } = await db.from('sales_plan').select('product_id, amount').eq('date', month).eq('mp', '*');
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(r => [r.product_id, Number(r.amount)]));
}
export const total = (rows: Sale[], f: (r: Sale) => boolean = () => true) =>
  rows.filter(f).reduce((a, r) => ({ qty: a.qty + r.qty, amount: a.amount + r.amount, cancelled: a.cancelled + r.cancelled }), { qty: 0, amount: 0, cancelled: 0 });
