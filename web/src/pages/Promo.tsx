import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addMonths, int, monthName, monthStart, mskToday, rub } from '../reports';

interface Post { id: number; date: string; blogger: string; platform: string | null; product_id: string | null; status: 'plan' | 'fact'; fee: number; gift_qty: number; gift_rub: number | null; delivery: number; subscribers: number | null; views: number | null; reach: number | null; clicks: number | null; carts: number | null; orders: number | null; buyouts: number | null; revenue: number | null }
interface Prod { id: string; name: string; cost: number }
const NUMS: [keyof Post, string][] = [['fee', 'Гонорар, ₽'], ['gift_qty', 'Товар блогеру, шт'], ['gift_rub', 'Товар блогеру, ₽'], ['delivery', 'Доставка, ₽'], ['subscribers', 'Подписчики'], ['views', 'Просмотры'], ['reach', 'Охват'], ['clicks', 'Переходы'], ['carts', 'Корзины'], ['orders', 'Заказы'], ['buyouts', 'Выкупы'], ['revenue', 'Выручка, ₽']];
const empty = (date: string): Partial<Post> => ({ date, blogger: '', platform: '', product_id: '', status: 'plan', fee: 0, gift_qty: 0, delivery: 0 });

export default function Promo() {
  const { level } = useSession();
  const editable = level('promo') === 'edit';
  const [month, setMonth] = useState(monthStart(mskToday()));
  const [posts, setPosts] = useState<Post[]>([]);
  const [prods, setProds] = useState<Prod[]>([]);
  const [form, setForm] = useState<Partial<Post> | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [p, pr] = await Promise.all([
      db.from('promo_posts').select('*').gte('date', month).lt('date', addMonths(month, 1)).order('date'),
      db.from('products').select('id, name, cost').order('name')
    ]);
    if (p.error) throw p.error;
    setPosts((p.data ?? []) as Post[]); setProds((pr.data ?? []) as Prod[]);
  }, [month]);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  // Товар блогеру: сумма в рублях, если указана, иначе штуки по себестоимости
  const cost = (p: Partial<Post>) => Number(p.fee ?? 0) + Number(p.delivery ?? 0) +
    (p.gift_rub != null && String(p.gift_rub) !== '' ? Number(p.gift_rub) : Number(p.gift_qty ?? 0) * (prods.find(x => x.id === p.product_id)?.cost ?? 0));
  const fact = posts.filter(p => p.status === 'fact');
  const sum = (k: keyof Post) => fact.reduce((a, p) => a + Number(p[k] ?? 0), 0);
  const spent = fact.reduce((a, p) => a + cost(p), 0);
  const revenue = sum('revenue');

  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!form) return; setErr('');
    const row: Record<string, unknown> = { ...form, product_id: form.product_id || null, platform: form.platform || null };
    for (const [k] of NUMS) row[k] = row[k] === '' || row[k] == null ? (['fee', 'gift_qty', 'delivery'].includes(k) ? 0 : null) : Number(String(row[k]).replace(',', '.'));
    const { error } = form.id ? await db.from('promo_posts').update(row).eq('id', form.id) : await db.from('promo_posts').insert(row);
    if (error) return setErr(msg(error));
    setForm(null); load().catch(e2 => setErr(msg(e2)));
  };
  const remove = async () => {
    if (!form?.id || !confirm('Удалить публикацию?')) return;
    const { error } = await db.from('promo_posts').delete().eq('id', form.id);
    if (error) return setErr(msg(error));
    setForm(null); load().catch(() => {});
  };

  // Календарь месяца
  const first = new Date(month + 'T00:00:00Z'); const shift = (first.getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((shift + dim) / 7) * 7 }, (_, i) => i - shift + 1);

  return (
    <>
      <div className="head">
        <h2>Реклама и блогеры</h2>
        <div className="row">
          <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Месяц">
            {[-3, -2, -1, 0, 1, 2].map(n => { const m = addMonths(monthStart(mskToday()), n); return <option key={m} value={m}>{monthName(m)}</option>; })}
          </select>
          {editable && <button className="cta" onClick={() => setForm(empty(mskToday()))}>+ Публикация</button>}
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="tiles">
        <div className="tile"><small>Публикаций, факт / план</small><b>{fact.length} / {posts.length - fact.length}</b></div>
        <div className="tile"><small>Затраты (гонорар + товар + доставка)</small><b>{rub(spent)}</b></div>
        <div className="tile"><small>Охват</small><b>{int(sum('reach'))}</b></div>
        <div className="tile"><small>Переходы</small><b>{int(sum('clicks'))}</b></div>
        <div className="tile"><small>Заказы / выкупы</small><b>{int(sum('orders'))} / {int(sum('buyouts'))}</b></div>
        <div className="tile"><small>Окупаемость</small><b className={revenue && revenue < spent ? 'neg' : 'pos'}>{spent && revenue ? Math.round(revenue / spent * 100) + '%' : '—'}</b></div>
      </div>

      {form && (
        <form className="card pf" onSubmit={save}>
          <h4>{form.id ? form.blogger : 'Новая публикация'}</h4>
          <div className="grid3">
            <label>Дата<input type="date" required value={form.date ?? ''} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} /></label>
            <label>Блогер<input required value={form.blogger ?? ''} onChange={e => setForm(f => ({ ...f, blogger: e.target.value }))} /></label>
            <label>Площадка<input value={form.platform ?? ''} placeholder="Instagram, Telegram…" onChange={e => setForm(f => ({ ...f, platform: e.target.value }))} /></label>
            <label>Товар<select value={form.product_id ?? ''} onChange={e => setForm(f => ({ ...f, product_id: e.target.value }))}><option value="">—</option>{prods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Статус<select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as 'plan' }))}><option value="plan">План</option><option value="fact">Вышла</option></select></label>
            {NUMS.map(([k, l]) => <label key={k}>{l}<input inputMode="decimal" value={form[k] == null ? '' : String(form[k])} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} /></label>)}
          </div>
          <p className="note">Затраты {rub(cost(form))}: гонорар, плюс товар (сумма в рублях или штуки по себестоимости), плюс доставка.</p>
          <div className="row"><button className="cta">Сохранить</button><button type="button" onClick={() => setForm(null)}>Отмена</button>{form.id && <button type="button" className="link" onClick={remove}>Удалить</button>}</div>
        </form>
      )}

      <div className="cal">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => <div key={d} className="cal-h">{d}</div>)}
        {cells.map((d, i) => {
          const date = d >= 1 && d <= dim ? `${month.slice(0, 8)}${String(d).padStart(2, '0')}` : '';
          return (
            <div key={i} className={'cal-d' + (date ? '' : ' off') + (date === mskToday() ? ' today' : '')} onDoubleClick={() => editable && date && setForm(empty(date))}>
              {date && <small>{d}</small>}
              {posts.filter(p => p.date === date).map(p => (
                <button key={p.id} className={'chip ' + (p.status === 'fact' ? 'in' : 'plan')} onClick={() => editable && setForm(p)}>{p.blogger}</button>
              ))}
            </div>
          );
        })}
      </div>

      <h4 className="sec">Все публикации месяца</h4>
      <div className="tw"><table className="tbl">
        <thead><tr><th>Дата</th><th>Блогер</th><th>Товар</th><th>Статус</th><th className="num">Затраты</th><th className="num">Охват</th><th className="num">Переходы</th><th className="num">Заказы</th><th className="num">Выручка</th><th className="num">Окуп.</th></tr></thead>
        <tbody>
          {posts.map(p => (
            <tr key={p.id} className="click" onClick={() => editable && setForm(p)}>
              <td>{p.date.slice(8, 10)}.{p.date.slice(5, 7)}</td><td>{p.blogger}{p.platform ? ` · ${p.platform}` : ''}</td>
              <td>{prods.find(x => x.id === p.product_id)?.name ?? ''}</td><td>{p.status === 'fact' ? 'вышла' : 'план'}</td>
              <td className="num">{rub(cost(p))}</td><td className="num">{p.reach != null ? int(p.reach) : '—'}</td><td className="num">{p.clicks != null ? int(p.clicks) : '—'}</td>
              <td className="num">{p.orders != null ? int(p.orders) : '—'}</td><td className="num">{p.revenue != null ? rub(Number(p.revenue)) : '—'}</td>
              <td className="num">{p.revenue && cost(p) ? Math.round(Number(p.revenue) / cost(p) * 100) + '%' : '—'}</td>
            </tr>
          ))}
          {!posts.length && <tr><td colSpan={10} className="mut">Публикаций в этом месяце нет. Нажми «+ Публикация» или дважды по дню в календаре.</td></tr>}
        </tbody>
      </table></div>
    </>
  );
}
