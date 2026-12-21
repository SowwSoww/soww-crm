import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, int, loadProducts, loadSelf, monthStart, mskToday, rub, type Product, type SelfBuy } from '../reports';

// Самовыкупы вносятся вручную. Во всех отчетах CRM они вычитаются из заказов и выручки и показываются отдельно.
export default function SelfBuyPage() {
  const { level } = useSession();
  const edit = level('self') === 'edit';
  const today = mskToday();
  const [rows, setRows] = useState<SelfBuy[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [f, setF] = useState({ date: addDays(today, -1), product_id: '', mp: 'WB', qty: '1', amount: '', note: '' });
  const [err, setErr] = useState('');
  const load = async () => {
    try {
      const [s, p] = await Promise.all([loadSelf(addDays(today, -120), today), loadProducts()]);
      setRows(s); setProducts(p.filter(x => x.is_active));
      setF(v => v.product_id ? v : { ...v, product_id: p.find(x => x.is_active)?.id ?? '' });
    } catch (e) { setErr(msg(e)); }
  };
  useEffect(() => { load(); }, []);
  const add = async () => {
    const qty = Number(f.qty), amount = Number(f.amount.replace(/\s/g, '').replace(',', '.'));
    if (!f.product_id || !(qty > 0) || !(amount >= 0) || !f.amount) return setErr('Заполни товар, количество и сумму заказа');
    setErr('');
    const { error } = await db.from('self_buyouts').insert({ date: f.date, product_id: f.product_id, mp: f.mp, qty, amount, note: f.note || null });
    if (error) return setErr(msg(error));
    setF({ ...f, amount: '', note: '' }); load();
  };
  const remove = async (id: number) => { const { error } = await db.from('self_buyouts').delete().eq('id', id); if (error) return setErr(msg(error)); load(); };
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  const month = monthStart(today);
  const m = (rows ?? []).filter(r => r.date >= month);

  return (
    <>
      <div className="head"><h2>Самовыкупы</h2></div>
      <p className="mut">Каждый самовыкуп вносится здесь строкой. Во всех отчетах CRM (Сводка, План / факт, Динамика, Воронка) он вычитается из заказов и выручки, а в Сводке показывается отдельно.</p>
      {err && <p className="err">{err}</p>}
      <div className="tiles">
        <div className="tile"><small>Самовыкупы за месяц</small><b>{int(m.reduce((a, r) => a + r.qty, 0))} шт</b></div>
        <div className="tile"><small>На сумму</small><b>{rub(m.reduce((a, r) => a + r.amount, 0))}</b></div>
      </div>
      {edit && (
        <div className="card pos-form">
          <input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} aria-label="Дата заказа" />
          <select value={f.product_id} onChange={e => setF({ ...f, product_id: e.target.value })} aria-label="Товар">{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <select value={f.mp} onChange={e => setF({ ...f, mp: e.target.value })} aria-label="Маркетплейс"><option>WB</option><option>Ozon</option></select>
          <input inputMode="numeric" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} placeholder="Шт" aria-label="Количество" style={{ width: 70 }} />
          <input inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} placeholder="Сумма заказа, ₽" aria-label="Сумма заказа" />
          <input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="Заметка" aria-label="Заметка" onKeyDown={e => e.key === 'Enter' && add()} />
          <button className="cta" onClick={add}>Добавить</button>
        </div>
      )}
      {!rows ? <p className="mut">Загрузка…</p> : !rows.length ? <div className="card empty"><p className="mut">Самовыкупов пока нет.</p></div> : (
        <div className="tw"><table className="tbl">
          <thead><tr><th>Дата</th><th>Товар</th><th>МП</th><th className="num">Шт</th><th className="num">Сумма</th><th>Заметка</th><th></th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}><td>{r.whole_month ? 'весь ' + new Date(r.date + 'T00:00:00Z').toLocaleString('ru-RU', { month: 'short', timeZone: 'UTC' }) : r.date.slice(8, 10) + '.' + r.date.slice(5, 7)}</td><td>{name(r.product_id)}</td><td>{r.mp}</td><td className="num">{int(r.qty)}</td><td className="num">{rub(r.amount)}</td><td>{r.note}</td><td>{edit && <button className="link dark" onClick={() => remove(r.id)}>Удалить</button>}</td></tr>)}</tbody>
        </table></div>
      )}
      <p className="note">Дата это дата заказа, как в кабинете маркетплейса. Сумма это сумма заказа, по которой он попал в отчет. Строки «весь месяц» пришли из финотчетов без дат, их сумма вычитается поровну по дням месяца.</p>
    </>
  );
}
