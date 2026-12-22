import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { SELF_ON, daysInMonth, int, loadProducts, loadSelf, monthStart, rub, type Product, type SelfBuy } from '../reports';

// Плашка «Самовыкупы за период»: показывает, сколько самовыкупов уже вычтено из цифр на странице.
// Строки «весь месяц» считаются пропорционально дням месяца, попавшим в период.
export default function SelfNote({ from, to, mp = 'all', product = 'all' }: { from: string; to: string; mp?: string; product?: string }) {
  const [rows, setRows] = useState<SelfBuy[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  useEffect(() => {
    let on = true;
    Promise.all([loadSelf(monthStart(from), to), loadProducts()]).then(([s, p]) => { if (on) { setRows(s); setProducts(p); } }).catch(() => undefined);
    return () => { on = false; };
  }, [from, to]);
  const by = new Map<string, { qty: number; amount: number }>();
  for (const s of rows) {
    if ((mp !== 'all' && s.mp !== mp) || (product !== 'all' && s.product_id !== product)) continue;
    let k = 0;
    if (s.whole_month) {
      const dim = daysInMonth(s.date); const last = s.date.slice(0, 8) + String(dim).padStart(2, '0');
      const a = from > s.date ? from : s.date; const b = to < last ? to : last;
      const n = Math.round((Date.parse(b) - Date.parse(a)) / 86400_000) + 1;
      k = n > 0 ? n / dim : 0;
    } else k = s.date >= from && s.date <= to ? 1 : 0;
    if (!k) continue;
    const t = by.get(s.product_id) ?? { qty: 0, amount: 0 };
    t.qty += s.qty * k; t.amount += s.amount * k; by.set(s.product_id, t);
  }
  const list = [...by.entries()].sort((a, b) => b[1].amount - a[1].amount);
  const qty = list.reduce((a, [, t]) => a + t.qty, 0), amount = list.reduce((a, [, t]) => a + t.amount, 0);
  if (!SELF_ON || !list.length) return null;
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  return (
    <div className="selfnote">
      <b>Самовыкупы за период: {int(qty)} шт · {rub(amount)}</b> <span>уже вычтены из цифр на странице</span>
      <small>{list.map(([id, t]) => `${name(id)} ${int(t.qty)} шт · ${rub(t.amount)}`).join('  ·  ')} <Link to="/self">Все самовыкупы</Link></small>
    </div>
  );
}
