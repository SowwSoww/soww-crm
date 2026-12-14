import { useCallback, useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addMonths, monthName, monthStart, mskToday, rub } from '../reports';

interface Tx { id: number; date: string; counterparty: string | null; purpose: string | null; amount: number; ledger_id: number | null }
interface Rule { id: number; match_field: 'counterparty' | 'purpose'; pattern: string; ledger_id: number }
interface Ledger { id: number; name: string; grp: string }

// Разбор выписки в формате 1С (Модульбанк: «Выгрузка в 1С»)
function parse1C(text: string) {
  const own = new Set([...text.matchAll(/^РасчСчет=(\d+)/gm)].map(m => m[1]));
  const docs: { date: string; amount: number; counterparty: string; purpose: string; hash: string }[] = [];
  for (const block of text.split(/^СекцияДокумент=/m).slice(1)) {
    const body = block.split(/^КонецДокумента/m)[0];
    const f: Record<string, string> = {};
    for (const line of body.split(/\r?\n/)) { const i = line.indexOf('='); if (i > 0) f[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    const [d, mo, y] = (f['Дата'] ?? '').split('.');
    if (!y) continue;
    const sum = Number((f['Сумма'] ?? '0').replace(',', '.'));
    const incoming = own.has(f['ПолучательСчет'] ?? '') && !own.has(f['ПлательщикСчет'] ?? '');
    const cp = incoming ? (f['Плательщик1'] || f['Плательщик'] || '') : (f['Получатель1'] || f['Получатель'] || '');
    const purpose = f['НазначениеПлатежа'] ?? '';
    const date = `${y}-${mo}-${d}`;
    docs.push({ date, amount: incoming ? sum : -sum, counterparty: cp, purpose, hash: [date, f['Номер'], sum, incoming ? '+' : '-', cp, purpose.slice(0, 60)].join('|') });
  }
  return docs;
}

export default function Bank() {
  const { level, can } = useSession();
  const editable = level('bank') === 'edit';
  const canUpload = editable && can('bank_upload');
  const [month, setMonth] = useState(monthStart(mskToday()));
  const [tx, setTx] = useState<Tx[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [rule, setRule] = useState<{ match_field: 'counterparty' | 'purpose'; pattern: string; ledger_id: string }>({ match_field: 'counterparty', pattern: '', ledger_id: '' });

  const load = useCallback(async () => {
    const [t, r, l] = await Promise.all([
      db.from('bank_tx').select('id, date, counterparty, purpose, amount, ledger_id').gte('date', month).lt('date', addMonths(month, 1)).order('date', { ascending: false }),
      db.from('bank_rules').select('*').order('id'),
      db.from('ledger_items').select('id, name, grp').eq('report', 'dds').eq('is_active', true).order('sort')
    ]);
    if (t.error) throw t.error;
    setTx(((t.data ?? []) as Tx[]).map(x => ({ ...x, amount: Number(x.amount) })));
    setRules((r.data ?? []) as Rule[]); setLedger((l.data ?? []) as Ledger[]);
  }, [month]);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  const match = (t: { counterparty: string | null; purpose: string | null }, list = rules) =>
    list.find(r => (r.match_field === 'counterparty' ? t.counterparty : t.purpose)?.toLowerCase().includes(r.pattern.toLowerCase()))?.ledger_id ?? null;

  const upload = async (file: File) => {
    setErr(''); setNote('Читаю файл…');
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    if (!text.includes('1CClientBankExchange') || text.includes('�')) text = new TextDecoder('windows-1251').decode(buf);
    if (!text.includes('СекцияДокумент')) { setNote(''); return setErr('Это не выписка 1С. В Модульбанке выбери «Выгрузка в 1С» и загрузи файл .txt'); }
    const docs = parse1C(text).map(d => ({ ...d, ledger_id: match(d) }));
    let added = 0;
    for (let i = 0; i < docs.length; i += 300) {
      const { data, error } = await db.from('bank_tx').upsert(docs.slice(i, i + 300), { onConflict: 'hash', ignoreDuplicates: true }).select('id');
      if (error) { setNote(''); return setErr(msg(error)); }
      added += data?.length ?? 0;
    }
    setNote(`В файле ${docs.length} операций, новых ${added}, повторы пропущены.`);
    if (docs[0]) setMonth(monthStart(docs[0].date));
    load().catch(() => {});
  };
  const setLedgerFor = async (id: number, ledger_id: number | null) => {
    setTx(ts => ts.map(t => (t.id === id ? { ...t, ledger_id } : t)));
    const { error } = await db.from('bank_tx').update({ ledger_id }).eq('id', id);
    if (error) setErr(msg(error));
  };
  const applyRules = async () => {
    const todo = tx.filter(t => !t.ledger_id).map(t => ({ id: t.id, l: match(t) })).filter(x => x.l);
    for (const x of todo) await db.from('bank_tx').update({ ledger_id: x.l }).eq('id', x.id);
    setNote(`Разнесено по правилам: ${todo.length}`);
    load().catch(() => {});
  };
  const addRule = async () => {
    if (!rule.pattern.trim() || !rule.ledger_id) return setErr('Заполни текст и статью');
    const { error } = await db.from('bank_rules').insert({ match_field: rule.match_field, pattern: rule.pattern.trim(), ledger_id: Number(rule.ledger_id) });
    if (error) return setErr(msg(error));
    setRule({ ...rule, pattern: '' }); load().catch(() => {});
  };
  const delRule = async (id: number) => { await db.from('bank_rules').delete().eq('id', id); load().catch(() => {}); };

  const shown = onlyEmpty ? tx.filter(t => !t.ledger_id) : tx;
  const inc = tx.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0);
  const out = tx.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0);
  const name = (id: number) => ledger.find(l => l.id === id)?.name ?? '';

  return (
    <>
      <div className="head">
        <h2>Выписка банка</h2>
        <div className="row">
          <select value={month} onChange={e => setMonth(e.target.value)} aria-label="Месяц">
            {[-5, -4, -3, -2, -1, 0].map(n => { const m = addMonths(monthStart(mskToday()), n); return <option key={m} value={m}>{monthName(m)}</option>; })}
          </select>
          {canUpload && <label className="cta upl">Загрузить выписку<input type="file" accept=".txt" hidden onChange={e => e.target.files?.[0] && upload(e.target.files[0])} /></label>}
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      {note && <p className="ok">{note}</p>}
      <div className="tiles">
        <div className="tile"><small>Поступления</small><b className="pos">{rub(inc)}</b></div>
        <div className="tile"><small>Списания</small><b className="neg">{rub(Math.abs(out))}</b></div>
        <div className="tile"><small>Без статьи</small><b>{tx.filter(t => !t.ledger_id).length}</b></div>
      </div>
      <div className="row" style={{ margin: '12px 0' }}>
        <label className="chk"><input type="checkbox" checked={onlyEmpty} onChange={e => setOnlyEmpty(e.target.checked)} /> Только без статьи</label>
        {editable && <button onClick={applyRules}>Применить правила</button>}
      </div>
      <div className="tw tall"><table className="tbl">
        <thead><tr><th>Дата</th><th>Контрагент</th><th>Назначение</th><th className="num">Сумма</th><th>Статья ДДС</th></tr></thead>
        <tbody>
          {shown.map(t => (
            <tr key={t.id}>
              <td>{t.date.slice(8, 10)}.{t.date.slice(5, 7)}</td><td className="wrap">{t.counterparty}</td><td className="wrap mut">{t.purpose}</td>
              <td className={'num ' + (t.amount > 0 ? 'pos' : '')}>{t.amount > 0 ? '+' : '−'}{rub(Math.abs(t.amount))}</td>
              <td>{editable
                ? <select value={t.ledger_id ?? ''} onChange={e => setLedgerFor(t.id, Number(e.target.value) || null)} className={t.ledger_id ? '' : 'empty'}><option value="">—</option>{ledger.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                : (t.ledger_id ? name(t.ledger_id) : '—')}</td>
            </tr>
          ))}
          {!shown.length && <tr><td colSpan={5} className="mut">Операций нет. Загрузи выписку из Модульбанка в формате 1С.</td></tr>}
        </tbody>
      </table></div>

      <h4 className="sec">Правила разнесения</h4>
      <p className="note">Если контрагент или назначение содержит текст, операция сама попадает в статью. Правила применяются при загрузке и по кнопке.</p>
      {editable && (
        <div className="row">
          <select value={rule.match_field} onChange={e => setRule({ ...rule, match_field: e.target.value as 'purpose' })}><option value="counterparty">Контрагент содержит</option><option value="purpose">Назначение содержит</option></select>
          <input value={rule.pattern} placeholder="Вайлдберриз" onChange={e => setRule({ ...rule, pattern: e.target.value })} />
          <select value={rule.ledger_id} onChange={e => setRule({ ...rule, ledger_id: e.target.value })}><option value="">Статья</option>{ledger.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <button className="cta" onClick={addRule}>Добавить</button>
        </div>
      )}
      <div className="tw" style={{ marginTop: 10 }}><table className="tbl">
        <tbody>{rules.map(r => <tr key={r.id}><td>{r.match_field === 'counterparty' ? 'Контрагент' : 'Назначение'} содержит «{r.pattern}»</td><td>{name(r.ledger_id)}</td><td>{editable && <button className="link" onClick={() => delRule(r.id)}>Удалить</button>}</td></tr>)}
          {!rules.length && <tr><td className="mut">Правил пока нет.</td></tr>}</tbody>
      </table></div>
    </>
  );
}
