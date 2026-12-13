import { useEffect, useState } from 'react';
import { db, msg } from '../db';

interface Order { id: number; mp: string; scheme: string; order_no: string; created_at: string; product_id: string | null; amount: number | null; warehouse: string | null; status: string | null }

const rub = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) + ' ₽';

export default function Orders() {
  const [scheme, setScheme] = useState<'FBO' | 'FBS'>('FBO');
  const [mp, setMp] = useState<'all' | 'WB' | 'Ozon'>('all');
  const [days, setDays] = useState(7);
  const [list, setList] = useState<Order[] | null>(null);
  const [err, setErr] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => { db.from('products').select('id, name').then(({ data }) => setNames(Object.fromEntries((data ?? []).map(p => [p.id, p.name])))); }, []);

  useEffect(() => {
    setList(null); setErr('');
    let q = db.from('orders').select('id, mp, scheme, order_no, created_at, product_id, amount, warehouse, status')
      .eq('scheme', scheme).gte('created_at', new Date(Date.now() - days * 86400_000).toISOString())
      .order('created_at', { ascending: false }).limit(1000);
    if (mp !== 'all') q = q.eq('mp', mp);
    q.then(({ data, error }) => { if (error) setErr(msg(error)); else setList((data ?? []) as Order[]); });
  }, [scheme, mp, days]);

  return (
    <>
      <div className="head">
        <h2>Заказы</h2>
        <div className="row">
          <div className="seg">{(['FBO', 'FBS'] as const).map(s => <button key={s} aria-pressed={scheme === s} onClick={() => setScheme(s)}>{s}</button>)}</div>
          <div className="seg">{([['all', 'Все'], ['WB', 'WB'], ['Ozon', 'Ozon']] as const).map(([v, t]) => <button key={v} aria-pressed={mp === v} onClick={() => setMp(v)}>{t}</button>)}</div>
          <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Период">
            <option value={1}>Сутки</option><option value={7}>7 дней</option><option value={30}>30 дней</option>
          </select>
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      {!list && !err && <p className="mut">Загрузка…</p>}
      {list && list.length === 0 && <div className="card empty"><p>Заказов нет.</p><p className="mut">Если ключ WB уже вставлен, нажми «Обновить данные» слева.</p></div>}
      {list && list.length > 0 && (
        <div className="tw">
          <table className="tbl">
            <thead><tr><th>Дата</th><th>МП</th><th>Товар</th><th>Склад</th><th className="num">Сумма</th><th>Статус</th></tr></thead>
            <tbody>
              {list.map(o => (
                <tr key={o.id} className={o.status === 'Отменен' ? 'off' : ''}>
                  <td>{new Date(o.created_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{o.mp}</td><td>{names[o.product_id ?? ''] ?? o.product_id}</td><td>{o.warehouse}</td>
                  <td className="num">{o.amount != null ? rub(Number(o.amount)) : ''}</td><td>{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list && list.length > 0 && <p className="note">{list.length} заказов, {rub(list.filter(o => o.status !== 'Отменен').reduce((a, o) => a + Number(o.amount ?? 0), 0))} без отмен</p>}
    </>
  );
}
