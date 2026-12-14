import { useCallback, useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { mskToday, rub } from '../reports';

interface Item { id: number; name: string; report: 'pl' | 'dds' | 'bal'; grp: string; sort: number; source: string; is_active: boolean }
const REPORTS: { id: Item['report']; title: string; total: string }[] = [
  { id: 'pl', title: 'P&L', total: 'Чистая прибыль' },
  { id: 'dds', title: 'ДДС', total: 'Чистый денежный поток' },
  { id: 'bal', title: 'Баланс', total: 'Капитал' }
];
const key = (id: number, m: string) => id + '|' + m;

export default function Finance() {
  const { level, can } = useSession();
  const canEdit = level('fin') === 'edit' && can('fin_edit');
  const canAdd = level('fin') === 'edit' && can('ledger_add');
  const [year, setYear] = useState(Number(mskToday().slice(0, 4)));
  const [items, setItems] = useState<Item[]>([]);
  const [manual, setManual] = useState<Record<string, number>>({});
  const [auto, setAuto] = useState<Record<string, number>>({});
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<{ r: string; id: number; m: string; v: string } | null>(null);
  const [plMode, setPlMode] = useState<'pl' | 'pl_plan' | 'diff'>('pl');
  const [err, setErr] = useState('');
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-01`);

  const load = useCallback(async () => {
    const [it, ov, au] = await Promise.all([
      db.from('ledger_items').select('*').eq('is_active', true).order('sort').order('id'),
      db.from('report_overrides').select('report, ledger_id, month, value').gte('month', `${year}-01-01`).lte('month', `${year}-12-01`),
      db.rpc('ledger_auto', { p_from: `${year}-01-01`, p_to: `${year}-12-31` })
    ]);
    if (it.error) throw it.error;
    setItems((it.data ?? []) as Item[]);
    setManual(Object.fromEntries((ov.data ?? []).map(r => [r.report + '|' + key(r.ledger_id, r.month), Number(r.value)])));
    const a: Record<string, number> = {};
    for (const r of (au.data ?? []) as { ledger_id: number; month: string; amount: number }[]) a[key(r.ledger_id, r.month)] = (a[key(r.ledger_id, r.month)] ?? 0) + Number(r.amount);
    setAuto(a);
  }, [year]);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  // Доходы со знаком плюс, расходы со знаком минус. План берется только из ручного ввода.
  const val = (r: string, id: number, m: string): number => {
    if (r === 'diff') return val('pl', id, m) - val('pl_plan', id, m);
    if (r === 'pl_plan') return manual[r + '|' + key(id, m)] ?? 0;
    return manual[r + '|' + key(id, m)] ?? auto[key(id, m)] ?? 0;
  };
  const isManual = (r: string, id: number, m: string) => manual[r + '|' + key(id, m)] !== undefined;

  const saveCell = async () => {
    if (!edit) return;
    const { r, id, m, v } = edit; setEdit(null); setErr('');
    const num = v.trim() === '' ? null : Number(v.replace(/\s/g, '').replace(',', '.'));
    if (num !== null && !Number.isFinite(num)) return setErr('Нужно число');
    const res = num === null
      ? await db.from('report_overrides').delete().eq('report', r).eq('ledger_id', id).eq('month', m)
      : await db.from('report_overrides').upsert({ report: r, ledger_id: id, month: m, value: num });
    if (res.error) return setErr(msg(res.error));
    setManual(o => { const n = { ...o }; const k = r + '|' + key(id, m); if (num === null) delete n[k]; else n[k] = num; return n; });
  };
  const addItem = async (report: string, grp: string) => {
    const name = prompt(`Новая статья в группе «${grp}»`);
    if (!name?.trim()) return;
    const sort = Math.max(0, ...items.filter(i => i.report === report && i.grp === grp).map(i => i.sort)) + 1;
    const { error } = await db.from('ledger_items').insert({ name: name.trim(), report, grp, sort, source: report === 'dds' ? 'bank' : 'manual' });
    if (error) return setErr(msg(error));
    load().catch(() => {});
  };

  return (
    <>
      <div className="head">
        <h2>P&L · ДДС · Баланс</h2>
        <div className="row">
          <div className="seg">{([['pl', 'Факт'], ['pl_plan', 'План'], ['diff', 'Факт − план']] as const).map(([v, t]) => <button key={v} aria-pressed={plMode === v} onClick={() => setPlMode(v)}>{t}</button>)}</div>
          <select value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Год">{[year - 1, year, year + 1].map(y => <option key={y}>{y}</option>)}</select>
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <p className="note">Доходы со знаком плюс, расходы со знаком минус. Желтые ячейки введены вручную, остальные посчитаны сами: ДДС из выписки банка, блогеры из раздела Реклама и блогеры. Чтобы изменить цифру, нажми на ячейку. Пустое значение вернет автоматический расчет. Переключатель Факт / План / Факт − план меняет только P&L.</p>
      {REPORTS.map(rep0 => {
        const rid = rep0.id === 'pl' ? plMode : rep0.id;
        const rep = { ...rep0, id: rid, title: rep0.id === 'pl' ? (plMode === 'pl' ? 'P&L, факт' : plMode === 'pl_plan' ? 'P&L, план' : 'P&L, факт минус план') : rep0.title };
        const its = items.filter(i => i.report === rep0.id);
        const groups = [...new Set(its.map(i => i.grp))];
        const grpSum = (g: string, m: string) => its.filter(i => i.grp === g).reduce((a, i) => a + val(rep.id, i.id, m), 0);
        const isBal = rep0.id === 'bal';
        const side = (p: string) => (m: string) => groups.filter(g => g.startsWith(p)).reduce((a, g) => a + grpSum(g, m), 0);
        const tot = (m: string) => (isBal ? side('А')(m) - side('П')(m) : groups.reduce((a, g) => a + grpSum(g, m), 0));
        const yearVal = (f: (m: string) => number) => (isBal ? f(months.filter(m => m <= mskToday()).at(-1) ?? months[0]) : months.reduce((a, m) => a + f(m), 0));
        const editable = canEdit && rep.id !== 'diff';
        return (
          <section key={rep.id} className="fin">
            <h3>{rep.title}</h3>
            <div className="tw"><table className="tbl fin-t">
              <thead><tr><th>Статья</th>{months.map(m => <th key={m} className="num">{new Date(m + 'T00:00:00Z').toLocaleString('ru-RU', { month: 'short', timeZone: 'UTC' })}</th>)}<th className="num">{rep.id === 'bal' ? 'Сейчас' : 'Год'}</th></tr></thead>
              <tbody>
                {groups.map(g => {
                  const ck = rep.id + g;
                  return [
                    <tr key={ck} className="grp-line" onClick={() => setClosed(c => ({ ...c, [ck]: !c[ck] }))}>
                      <td>{closed[ck] ? '▸' : '▾'} {g.replace(/^[АП] · /, '')}</td>{months.map(m => <td key={m} className="num">{rub(grpSum(g, m))}</td>)}<td className="num b">{rub(yearVal(m => grpSum(g, m)))}</td>
                    </tr>,
                    ...(closed[ck] ? [] : its.filter(i => i.grp === g).map(i => (
                      <tr key={i.id}>
                        <td className="item">{i.name}</td>
                        {months.map(m => {
                          const ed = edit && edit.r === rep.id && edit.id === i.id && edit.m === m;
                          return (
                            <td key={m} className={'num cell' + (isManual(rep.id, i.id, m) ? ' man' : '')} onClick={() => editable && !ed && setEdit({ r: rep.id, id: i.id, m, v: isManual(rep.id, i.id, m) ? String(val(rep.id, i.id, m)) : '' })}>
                              {ed ? <input autoFocus value={edit.v} onChange={e => setEdit({ ...edit, v: e.target.value })} onBlur={saveCell} onKeyDown={e => { if (e.key === 'Enter') saveCell(); if (e.key === 'Escape') setEdit(null); }} />
                                : val(rep.id, i.id, m) ? rub(val(rep.id, i.id, m)) : ''}
                            </td>
                          );
                        })}
                        <td className="num">{rub(yearVal(m => val(rep.id, i.id, m)))}</td>
                      </tr>
                    ))),
                    ...(!closed[ck] && canAdd && rep.id !== 'diff' ? [<tr key={ck + '+'}><td colSpan={14}><button className="link" onClick={() => addItem(rep0.id, g)}>+ статья</button></td></tr>] : [])
                  ];
                })}
                {isBal && [['Итого активы', side('А')], ['Итого пассивы', side('П')]].map(([t, f]) => (
                  <tr key={t as string} className="grp-line"><td>{t as string}</td>{months.map(m => <td key={m} className="num">{rub((f as (m: string) => number)(m))}</td>)}<td className="num">{rub(yearVal(f as (m: string) => number))}</td></tr>
                ))}
                <tr className="tot-line"><td>{isBal ? 'Проверка: активы − пассивы' : rep.total}</td>{months.map(m => <td key={m} className={'num ' + (tot(m) < 0 ? 'neg' : '')}>{rub(tot(m))}</td>)}<td className="num">{rub(yearVal(tot))}</td></tr>
              </tbody>
            </table></div>
          </section>
        );
      })}
    </>
  );
}
