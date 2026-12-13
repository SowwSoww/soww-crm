import { Fragment, useEffect, useState } from 'react';
import { db, msg } from '../db';
import { addDays, int, loadProducts, loadSales, mskToday, type Product, type Sale } from '../reports';

interface Row { date: string; mp: string; warehouse: string; scheme: string; product_id: string; qty: number }
const COLS: [string, string, string][] = [['WB', 'FBO', 'WB склады WB'], ['WB', 'FBS', 'WB наш склад'], ['Ozon', 'FBO', 'Ozon склады Ozon'], ['Ozon', 'FBS', 'Ozon наш склад']];

export default function Stocks() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const today = mskToday();
    Promise.all([
      db.from('stocks_daily').select('*').gte('date', addDays(today, -7)).order('date', { ascending: false }).limit(5000),
      loadSales(addDays(today, -14), addDays(today, -1)),
      loadProducts()
    ]).then(([s, sl, pr]) => {
      if (s.error) throw s.error;
      const all = (s.data ?? []) as Row[];
      // Берем последнюю дату отдельно по каждому маркетплейсу
      const last: Record<string, string> = {};
      all.forEach(r => { if (!last[r.mp] || r.date > last[r.mp]) last[r.mp] = r.date; });
      setRows(all.filter(r => r.date === last[r.mp]));
      setSales(sl); setProducts(pr);
    }).catch(e => setErr(msg(e)));
  }, []);

  if (err) return <><div className="head"><h2>Остатки</h2></div><p className="err">{err}</p></>;
  if (!rows) return <p className="mut">Загрузка…</p>;

  const ids = [...new Set([...products.filter(p => p.is_active).map(p => p.id), ...rows.map(r => r.product_id)])];
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  const q = (id: string, mp?: string, sc?: string) => rows.filter(r => r.product_id === id && (!mp || r.mp === mp) && (!sc || r.scheme === sc)).reduce((a, r) => a + r.qty, 0);
  const perDay = (id: string) => sales.filter(s => s.product_id === id).reduce((a, s) => a + s.qty, 0) / 14;
  const dates = [...new Set(rows.map(r => `${r.mp} на ${new Date(r.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}`))];

  return (
    <>
      <div className="head"><h2>Остатки</h2><span className="mut">{dates.join(', ') || 'еще не загружались'}</span></div>
      {!rows.length && <div className="card empty"><p>Остатков пока нет.</p><p className="mut">Нажми «Обновить данные» слева. Остатки WB грузятся около минуты.</p></div>}
      {rows.length > 0 && (<>
        <div className="tw"><table className="tbl">
          <thead><tr><th>Товар</th>{COLS.map(c => <th key={c[2]} className="num">{c[2]}</th>)}<th className="num">Всего</th><th className="num">Заказов в день</th><th className="num">Хватит, дней</th></tr></thead>
          <tbody>
            {ids.map(id => {
              const all = q(id); const pd = perDay(id); const left = pd ? all / pd : Infinity;
              return (<Fragment key={id}>
                <tr className="click" onClick={() => setOpen(o => o === id ? null : id)}>
                  <td>{open === id ? '▾ ' : '▸ '}{name(id)}</td>
                  {COLS.map(([mp, sc]) => <td key={mp + sc} className="num">{int(q(id, mp, sc))}</td>)}
                  <td className="num b">{int(all)}</td><td className="num">{pd.toFixed(1).replace('.', ',')}</td>
                  <td className={'num ' + (left < 14 ? 'neg' : left < 30 ? 'warn' : '')}>{Number.isFinite(left) ? int(left) : '—'}</td>
                </tr>
                {open === id && rows.filter(r => r.product_id === id && r.qty).sort((a, b) => b.qty - a.qty).map(r => (
                  <tr key={id + r.mp + r.warehouse} className="sub"><td>{r.mp} · {r.warehouse}</td><td colSpan={4}></td><td className="num">{int(r.qty)}</td><td colSpan={2}></td></tr>
                ))}
              </Fragment>);
            })}
          </tbody>
        </table></div>
        <p className="note">«Хватит, дней» считается по среднему числу заказов за последние 14 дней. Красным меньше 14 дней, желтым меньше 30. Нажми на товар, чтобы увидеть склады.</p>
      </>)}
    </>
  );
}
