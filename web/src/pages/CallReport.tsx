import WeekReport from '../components/WeekReport';
import { WeekBloggers, WeekFinance } from '../components/WeekFinance';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, int, mskToday } from '../reports';

// Отчёт на созвон: недельный отчёт WB + Ozon, внешняя реклама неделя к неделе и выполнение плана PR-рассылки.
// Неделя с понедельника по воскресенье (МСК). В понедельник сам открывается на только что закончившейся неделе.
interface Week { week_start: string; clicks: number | null; carts: number | null; orders: number | null; buyouts: number | null; pr_sent: number | null; note: string | null; next_plan: string | null }
interface Pr { plan: number; before: number }
type Key = 'clicks' | 'carts' | 'orders' | 'buyouts';
const METRICS: [Key, string, string][] = [['clicks', 'Переходы', 'Переходы'], ['carts', 'Корзины', 'Добавления в корзину'], ['orders', 'Заказы', 'Заказы'], ['buyouts', 'Выкупы', 'Выкупы']];
const FIELDS = ['clicks', 'carts', 'orders', 'buyouts', 'pr_sent'] as const;
const LABELS: Record<typeof FIELDS[number], string> = { clicks: 'Переходы', carts: 'Корзины', orders: 'Заказы', buyouts: 'Выкупы', pr_sent: 'PR-боксов отправлено за неделю' };

const monday = (d: string) => addDays(d, -((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7));
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const span = (w: string) => `${dm(w)}–${dm(addDays(w, 6))}`;
const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + int(Math.abs(n));
const tone = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : 'mut');
const share = (a: number, b: number) => (b ? signed(Math.round((a - b) / b * 100)) + '%' : '—');

function change(a: number, b: number) {
  if (a === b) return 'без изменений';
  if (!b) return `${int(a)}, неделей раньше было 0`;
  if (a / b < 2) return share(a, b);
  const x = Math.round(a / b * 10) / 10;
  return `рост в ${String(x).replace('.', ',')} ${Number.isInteger(x) && x >= 5 ? 'раз' : 'раза'}`;
}

export default function CallReport() {
  const { level } = useSession();
  const editable = level('call') === 'edit';
  const current = monday(mskToday());
  const [week, setWeek] = useState(addDays(current, -7));
  const [rows, setRows] = useState<Week[] | null>(null);
  const [pr, setPr] = useState<Pr>({ plan: 0, before: 0 });
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [w, s] = await Promise.all([
      db.from('call_weeks').select('*').order('week_start'),
      db.from('settings').select('value').eq('key', 'call_pr').maybeSingle()
    ]);
    if (w.error) throw w.error;
    if (s.error) throw s.error;
    setRows((w.data ?? []) as Week[]);
    const v = s.data?.value as Partial<Pr> | undefined;
    setPr({ plan: Number(v?.plan ?? 0), before: Number(v?.before ?? 0) });
  }, []);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  const prevWeek = addDays(week, -7), oldWeek = addDays(week, -14);
  const cur = rows?.find(r => r.week_start === week);
  const prev = rows?.find(r => r.week_start === prevWeek);
  const old = rows?.find(r => r.week_start === oldWeek);
  const oldest = rows?.[0]?.week_start;
  const weeks = [current];
  while (weeks.length < 12 || (oldest && weeks[weeks.length - 1] > oldest)) weeks.push(addDays(weeks[weeks.length - 1], -7));

  const open = () => setForm({ ...Object.fromEntries(FIELDS.map(k => [k, cur?.[k] == null ? '' : String(cur[k])])), note: cur?.note ?? '', next_plan: cur?.next_plan ?? '', plan: String(pr.plan) });
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!form) return; setErr('');
    const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\s/g, '')));
    const vals = Object.fromEntries(FIELDS.map(k => [k, num(form[k])]));
    const plan = num(form.plan) ?? 0;
    if ([...Object.values(vals), plan].some(v => v != null && (!Number.isInteger(v) || v < 0))) return setErr('Нужны целые числа от нуля');
    setBusy(true);
    try {
      const r = await db.from('call_weeks').upsert({ week_start: week, ...vals, note: form.note.trim() || null, next_plan: form.next_plan.trim() || null, updated_at: new Date().toISOString() });
      if (r.error) throw r.error;
      if (plan !== pr.plan) {
        const s = await db.from('settings').upsert({ key: 'call_pr', value: { ...pr, plan } });
        if (s.error) throw s.error;
      }
      setForm(null); await load();
    } catch (x) { setErr(msg(x)); } finally { setBusy(false); }
  };

  const head = (
    <div className="head">
      <h2>Отчёт на созвон</h2>
      <div className="row">
        <select value={week} onChange={e => { setWeek(e.target.value); setForm(null); }} aria-label="Неделя">
          {weeks.map(w => <option key={w} value={w}>{span(w)}{w === current ? ' (идёт сейчас)' : ''}</option>)}
        </select>
        {editable && rows && !form && <button className="cta" onClick={open}>{cur ? 'Изменить цифры' : 'Внести цифры'}</button>}
      </div>
    </div>
  );
  if (!rows) return <>{head}{err ? <p className="err">{err}</p> : <p className="mut">Загрузка…</p>}</>;

  const both = METRICS.filter(([k]) => cur?.[k] != null && prev?.[k] != null);
  const sent = pr.before + rows.filter(r => r.week_start <= week).reduce((a, r) => a + (r.pr_sent ?? 0), 0);
  const left = Math.max(0, pr.plan - sent);
  const done = pr.plan ? Math.round(sent / pr.plan * 100) : 0;

  return (
    <>
      {head}
      <p className="mut">Неделя {span(week)}, сравнение с {span(prevWeek)} и {span(oldWeek)}</p>
      {err && <p className="err">{err}</p>}

      {form && (
        <form className="card pf" onSubmit={save}>
          <h4>Цифры за {span(week)}</h4>
          <div className="grid3">
            {FIELDS.map(k => <label key={k}>{LABELS[k]}<input inputMode="numeric" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} /></label>)}
            <label>План PR-рассылки, всего<input inputMode="numeric" value={form.plan} onChange={e => setForm({ ...form, plan: e.target.value })} /></label>
          </div>
          <label>Примечание к отчёту<input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
          <label>План на следующую неделю, каждый пункт с новой строки<textarea rows={4} value={form.next_plan} onChange={e => setForm({ ...form, next_plan: e.target.value })} /></label>
          <div className="row"><button className="cta" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить'}</button><button type="button" onClick={() => setForm(null)}>Отмена</button></div>
        </form>
      )}

      <WeekReport week={week} ext={{ cur: cur?.orders ?? null, prev: prev?.orders ?? null }} />
      <WeekFinance week={week} />

      <h3 className="sec">Внешняя реклама</h3>
      {!cur && <p className="note">Цифры по внешней рекламе и PR за эту неделю ещё не внесены.</p>}
      <div className="tiles">
        {METRICS.map(([k, t]) => {
          const a = cur?.[k] ?? null, b = prev?.[k] ?? null;
          return (
            <div className="tile" key={k}><small>{t}</small>
              <div className="call-nums"><span>{b == null ? '—' : int(b)}</span><i>→</i><b>{a == null ? '—' : int(a)}</b></div>
              {a != null && b != null && <em className={'dl ' + tone(a - b)}>{b ? share(a, b) + ' к ' + span(prevWeek) : change(a, b)}</em>}
            </div>
          );
        })}
      </div>
      <div className="tw call-t"><table className="tbl">
        <thead><tr><th>Показатель</th><th className="num">{span(oldWeek)}</th><th className="num">{span(prevWeek)}</th><th className="num">Изм.</th><th className="num">{span(week)}</th><th className="num">Изм.</th></tr></thead>
        <tbody>{METRICS.map(([k, , t]) => {
          const a = cur?.[k] ?? null, b = prev?.[k] ?? null, c = old?.[k] ?? null;
          const step = (x: number | null, y: number | null) => x != null && y != null ? <td className={'num ' + tone(x - y)}>{signed(x - y)}{y ? `, ${share(x, y)}` : ''}</td> : <td className="num">—</td>;
          return <tr key={k}><td>{t}</td><td className="num mut">{c == null ? '—' : int(c)}</td><td className="num">{b == null ? '—' : int(b)}</td>{step(b, c)}<td className="num b">{a == null ? '—' : int(a)}</td>{step(a, b)}</tr>;
        })}</tbody>
      </table></div>
      {both.length > 0 && <div className="call-sum">{both.map(([k, t]) => <span key={k}><b>{t}</b> {change(cur![k]!, prev![k]!)}</span>)}</div>}
      {[prev, cur].map(r => r?.note && <p className="note" key={r.week_start}>{span(r.week_start)}: {r.note}</p>)}

      <WeekBloggers week={week} />

      <h3 className="sec">PR-рассылка</h3>
      <div className="tiles">
        <div className="tile"><small>Отправлено</small><b>{int(sent)} / {int(pr.plan)}</b><small>{done}% плана</small></div>
        <div className="tile"><small>За неделю {span(week)}</small><b>{cur?.pr_sent == null ? '—' : signed(cur.pr_sent)}</b>{prev?.pr_sent != null && <small>{span(prevWeek)}: {signed(prev.pr_sent)}</small>}</div>
        <div className="tile"><small>Осталось до плана</small><b>{int(left)}</b></div>
      </div>
      <div className="call-bar" role="img" aria-label={`Выполнено ${done}% плана`}><i style={{ width: Math.min(100, done) + '%' }} /></div>

      {cur?.next_plan && <><h3 className="sec">План на следующую неделю</h3><ul className="call-plan">{cur.next_plan.split('\n').filter(x => x.trim()).map((x, i) => <li key={i}>{x}</li>)}</ul></>}
    </>
  );
}
