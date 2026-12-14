import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addMonths, monthName, monthStart, mskToday, rub } from '../reports';

interface Pay { id: number; date: string; title: string; amount: number; ledger_id: number | null; status: 'plan' | 'paid' }
interface Ledger { id: number; name: string; grp: string }

export default function Payments() {
  const { level, can } = useSession();
  const editable = level('pay') === 'edit';
  const canAdd = editable && can('payments_edit');
  const [month, setMonth] = useState(monthStart(mskToday()));
  const [pays, setPays] = useState<Pay[]>([]);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [start, setStart] = useState<{ date: string; amount: number }>({ date: monthStart(mskToday()), amount: 0 });
  const [form, setForm] = useState<Partial<Pay> & { sign?: '+' | '-' } | null>(null);
  const [err, setErr] = useState('');
  const [over, setOver] = useState('');
  const drag = useRef<number | null>(null);

  const load = useCallback(async () => {
    const [p, l, s] = await Promise.all([
      db.from('payments').select('id, date, title, amount, ledger_id, status').lt('date', addMonths(month, 1)).order('date'),
      db.from('ledger_items').select('id, name, grp').eq('report', 'dds').eq('is_active', true).order('sort'),
      db.from('settings').select('value').eq('key', 'pay_start').maybeSingle()
    ]);
    if (p.error) throw p.error;
    setPays(((p.data ?? []) as Pay[]).map(x => ({ ...x, amount: Number(x.amount) })));
    setLedger((l.data ?? []) as Ledger[]);
    if (s.data?.value) setStart(s.data.value as { date: string; amount: number });
  }, [month]);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  const move = async (id: number, date: string) => {
    setPays(ps => ps.map(p => (p.id === id ? { ...p, date } : p)));
    const { error } = await db.from('payments').update({ date }).eq('id', id);
    if (error) { setErr(msg(error)); load().catch(() => {}); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!form) return; setErr('');
    const abs = Math.abs(Number(String(form.amount ?? '').replace(/\s/g, '').replace(',', '.')));
    if (!abs) return setErr('Укажи сумму');
    const row = { date: form.date, title: form.title, amount: form.sign === '+' ? abs : -abs, ledger_id: form.ledger_id || null, status: form.status ?? 'plan' };
    const { error } = form.id ? await db.from('payments').update(row).eq('id', form.id) : await db.from('payments').insert(row);
    if (error) return setErr(msg(error));
    setForm(null); load().catch(() => {});
  };
  const remove = async () => {
    if (!form?.id || !confirm('Удалить платеж?')) return;
    const { error } = await db.from('payments').delete().eq('id', form.id);
    if (error) return setErr(msg(error));
    setForm(null); load().catch(() => {});
  };
  const saveStart = async (v: { date: string; amount: number }) => {
    setStart(v);
    const { error } = await db.from('settings').upsert({ key: 'pay_start', value: v });
    if (error) setErr(msg(error));
  };

  const first = new Date(month + 'T00:00:00Z'); const shift = (first.getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((shift + dim) / 7) * 7 }, (_, i) => i - shift + 1);
  // Остаток на конец дня: стартовый остаток плюс все платежи с даты старта по этот день
  const balance = (date: string) => start.amount + pays.filter(p => p.date >= start.date && p.date <= date).reduce((a, p) => a + p.amount, 0);
  const inMonth = pays.filter(p => p.date >= month);

  return (
    <>
      <div className="head">
        <h2>Календарь оплат</h2>
        <div className="row">
          <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Месяц">
            {[-2, -1, 0, 1, 2, 3].map(n => { const m = addMonths(monthStart(mskToday()), n); return <option key={m} value={m}>{monthName(m)}</option>; })}
          </select>
          {canAdd && <button className="cta" onClick={() => setForm({ date: mskToday(), title: '', sign: '-', status: 'plan' })}>+ Платеж</button>}
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="row start-row">
        <span className="mut">Остаток на счетах на</span>
        <input type="date" value={start.date} disabled={!editable} onChange={e => saveStart({ ...start, date: e.target.value })} />
        <input inputMode="decimal" defaultValue={start.amount || ''} key={start.amount} disabled={!editable} placeholder="0" onBlur={e => saveStart({ ...start, amount: Number(e.target.value.replace(/\s/g, '').replace(',', '.')) || 0 })} />
        <span className="mut">₽. Поступления в плюс, платежи в минус. Платеж можно перетащить на другой день.</span>
      </div>

      {form && (
        <form className="card pf" onSubmit={save}>
          <h4>{form.id ? 'Платеж' : 'Новый платеж'}</h4>
          <div className="grid3">
            <label>Дата<input type="date" required value={form.date ?? ''} onChange={e => setForm(f => f && { ...f, date: e.target.value })} /></label>
            <label>Название<input required value={form.title ?? ''} onChange={e => setForm(f => f && { ...f, title: e.target.value })} /></label>
            <label>Тип<select value={form.sign} onChange={e => setForm(f => f && { ...f, sign: e.target.value as '+' })}><option value="-">Платеж</option><option value="+">Поступление</option></select></label>
            <label>Сумма, ₽<input inputMode="decimal" required value={form.amount == null ? '' : String(Math.abs(Number(form.amount)) || form.amount)} onChange={e => setForm(f => f && { ...f, amount: e.target.value as unknown as number })} /></label>
            <label>Статья<select value={form.ledger_id ?? ''} onChange={e => setForm(f => f && { ...f, ledger_id: Number(e.target.value) || null })}><option value="">—</option>{ledger.map(l => <option key={l.id} value={l.id}>{l.grp} · {l.name}</option>)}</select></label>
            <label>Статус<select value={form.status} onChange={e => setForm(f => f && { ...f, status: e.target.value as 'plan' })}><option value="plan">План</option><option value="paid">Оплачен</option></select></label>
          </div>
          <div className="row"><button className="cta">Сохранить</button><button type="button" onClick={() => setForm(null)}>Отмена</button>{form.id && can('payments_edit') && <button type="button" className="link" onClick={remove}>Удалить</button>}</div>
        </form>
      )}

      <div className="cal pay">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(d => <div key={d} className="cal-h">{d}</div>)}
        {cells.map((d, i) => {
          const date = d >= 1 && d <= dim ? `${month.slice(0, 8)}${String(d).padStart(2, '0')}` : '';
          const bal = date ? balance(date) : 0;
          return (
            <div key={i} className={'cal-d' + (date ? '' : ' off') + (date === mskToday() ? ' today' : '') + (over === date ? ' over' : '')}
              onDragOver={e => { if (date && editable) { e.preventDefault(); setOver(date); } }} onDragLeave={() => setOver('')}
              onDrop={e => { e.preventDefault(); setOver(''); if (drag.current && date) move(drag.current, date); drag.current = null; }}
              onDoubleClick={() => canAdd && date && setForm({ date, title: '', sign: '-', status: 'plan' })}>
              {date && <small>{d}</small>}
              {inMonth.filter(p => p.date === date).map(p => (
                <button key={p.id} draggable={editable} onDragStart={() => (drag.current = p.id)} onClick={() => editable && setForm({ ...p, sign: p.amount >= 0 ? '+' : '-' })}
                  className={'chip ' + (p.amount >= 0 ? 'in' : 'out') + (p.status === 'paid' ? ' paid' : '')} title={p.title}>
                  <span>{p.title}</span><b>{p.amount >= 0 ? '+' : '−'}{rub(Math.abs(p.amount))}</b>
                </button>
              ))}
              {date && date >= start.date && <em className={bal < 0 ? 'neg' : ''}>{rub(bal)}</em>}
            </div>
          );
        })}
      </div>
    </>
  );
}
