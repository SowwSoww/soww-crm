import { useCallback, useEffect, useMemo, useState } from 'react';
import { db, kizFn, msg } from '../db';
import { useSession } from '../session';
import { int, rub } from '../reports';
import { certs, sign, type Cert } from '../rutoken';

interface Code { id: number; order_id: string; cis: string; article: string | null; order_date: string | null; order_status: string | null; price_kop: number | null; cz_status: string | null; owner_inn: string | null; cz_checked_at: string | null; doc_id: number | null }
interface Doc { id: number; created_at: string; created_by: string | null; codes_count: number; sum_kop: number; status: 'draft' | 'sending' | 'sent' | 'done' | 'error'; cz_doc_id: string | null; note: string | null; submitted_at: string | null; submitted_by: string | null }
type Bucket = 'todo' | 'doc' | 'done' | 'new' | 'nocode' | 'odd' | 'wait' | 'cancel';

const INN = '1675006518';
const B: Record<Bucket, [string, string]> = {
  todo: ['Не отправлены', 'Продано, код еще в обороте. Их нужно вывести.'],
  doc: ['В документе', 'Лежат в черновике или уже отправлены и ждут ответа Честного знака.'],
  done: ['Выведены', 'Честный знак подтвердил: код выбыл.'],
  new: ['Не сверены', 'Продано, но статус кода еще не запрашивали. Нажми «Сверить с Честным знаком».'],
  nocode: ['Проданы без КИЗа', 'В заказе WB нет кода. Вывести отсюда нельзя, код нужно найти на складе.'],
  odd: ['Проверить', 'Код отменённого заказа уже выведен, владелец кода не СОУ, нет цены в рублях или другой статус в ЧЗ.'],
  wait: ['Еще не выкуплены', 'Заказ собирается или едет к покупателю. Выводить рано.'],
  cancel: ['Отменены', 'Заказ отменён, код остается в обороте.']
};
const ORDER: Bucket[] = ['todo', 'doc', 'done', 'new', 'nocode', 'odd', 'wait', 'cancel'];
const DOC = { draft: 'Черновик', sending: 'Отправляется', sent: 'Ждет ответа ЧЗ', done: 'Выведено', error: 'ЧЗ отклонил' };
const CZS: Record<string, string> = { INTRODUCED: 'В обороте', RETIRED: 'Выбыл', APPLIED: 'Нанесён', EMITTED: 'Выпущен', WRITTEN_OFF: 'Списан', DISAGGREGATION: 'Расформирован' };

function bucket(c: Code, docs: Map<number, Doc>): Bucket {
  const live = c.doc_id != null && ['draft', 'sending', 'sent'].includes(docs.get(c.doc_id)?.status ?? '');
  if (live && c.cz_status !== 'RETIRED') return 'doc';
  if (c.order_status === 'Выкуплен') {
    if (!c.cis) return 'nocode';
    if (!c.cz_status) return 'new';
    if (c.cz_status === 'RETIRED') return 'done';
    return c.cz_status === 'INTRODUCED' && c.owner_inn === INN && c.price_kop && c.doc_id == null ? 'todo' : 'odd';
  }
  if (c.order_status === 'Отменён' || c.order_status === 'Брак') return c.cz_status === 'RETIRED' ? 'odd' : 'cancel';
  return 'wait';
}

const time = (s: string | number) => new Date(s).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (s: string | null) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '');
const num = (n: number) => 'ВЫВ-' + String(n).padStart(5, '0');
const PAGE = 200;

async function loadCodes(): Promise<Code[]> {
  const out: Code[] = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('kiz_codes').select('id, order_id, cis, article, order_date, order_status, price_kop, cz_status, owner_inn, cz_checked_at, doc_id')
      .order('order_date', { ascending: false }).order('id').range(i, i + 999);
    if (error) throw error;
    out.push(...(data as Code[]));
    if (data.length < 1000) return out;
  }
}

export default function Kiz() {
  const { level } = useSession();
  const edit = level('kiz') === 'edit';
  const [codes, setCodes] = useState<Code[] | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [synced, setSynced] = useState<string | null>(null);
  const [exp, setExp] = useState<number | null>(null);
  const [tab, setTab] = useState<'orders' | 'docs'>('orders');
  const [b, setB] = useState<Bucket>('todo');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pick, setPick] = useState<{ list: Cert[]; go: (t: string | null) => void } | null>(null);

  const load = useCallback(async () => {
    const [c, d, p, s] = await Promise.all([
      loadCodes(),
      db.from('kiz_docs').select('id, created_at, created_by, codes_count, sum_kop, status, cz_doc_id, note, submitted_at, submitted_by').order('id', { ascending: false }),
      db.from('products').select('id, name'),
      db.from('settings').select('value').eq('key', 'kiz_sync').maybeSingle()
    ]);
    if (d.error) throw d.error;
    setCodes(c); setDocs(d.data as Doc[]);
    setNames(Object.fromEntries((p.data ?? []).map(x => [x.id, x.name])));
    setSynced((s.data?.value as { at?: string } | undefined)?.at ?? null);
  }, []);
  const refreshKey = async () => setExp((await kizFn<{ exp: number | null }>({ action: 'status' })).exp);
  useEffect(() => {
    load().catch(e => setNote({ ok: false, text: msg(e) }));
    refreshKey().catch(() => {});
  }, [load]);

  const run = async (label: string, f: () => Promise<string | void>) => {
    setBusy(label); setNote(null);
    try { const t = await f(); if (t) setNote({ ok: true, text: t }); }
    catch (e) { setNote({ ok: false, text: msg(e) }); }
    finally { await Promise.all([load(), refreshKey()]).catch(() => {}); setBusy(''); }
  };

  const docMap = useMemo(() => new Map(docs.map(d => [d.id, d])), [docs]);
  const by = useMemo(() => {
    const m = Object.fromEntries(ORDER.map(k => [k, [] as Code[]])) as Record<Bucket, Code[]>;
    (codes ?? []).forEach(c => m[bucket(c, docMap)].push(c));
    return m;
  }, [codes, docMap]);
  const name = (a: string | null) => names[a ?? ''] ?? a ?? '';
  const s = q.trim().toLowerCase();
  const list = by[b].filter(c => !s || c.order_id.includes(s) || c.cis.toLowerCase().includes(s) || name(c.article).toLowerCase().includes(s));
  const picked = by.todo.filter(c => sel.has(c.id));
  const sum = (x: Code[]) => x.reduce((a, c) => a + Number(c.price_kop ?? 0), 0) / 100;
  const keyOk = exp != null && exp > Date.now();
  const checked = (codes ?? []).reduce<string | null>((a, c) => (c.cz_checked_at && (!a || c.cz_checked_at > a) ? c.cz_checked_at : a), null);

  // Один сертификат берем сразу, из нескольких даем выбрать
  const cert = async () => {
    const l = await certs();
    if (l.length === 1) return l[0].thumb;
    const t = await new Promise<string | null>(go => setPick({ list: l, go }));
    setPick(null);
    if (!t) throw new Error('Сертификат не выбран');
    return t;
  };
  const login = async (thumb: string) => {
    const k = await kizFn<{ uuid: string; data: string }>({ action: 'cz_key' });
    const r = await kizFn<{ exp: number }>({ action: 'cz_login', uuid: k.uuid, signature: await sign(thumb, k.data, false) });
    setExp(r.exp);
  };
  const check = async () => { const r = await kizFn<{ checked: number; found: number }>({ action: 'check' }); return `Сверено с Честным знаком: ${int(r.found)} из ${int(r.checked)} кодов.`; };

  const doKey = () => run('key', async () => { await login(await cert()); return 'Ключ обновлен. ' + await check(); });
  const doSync = () => run('sync', async () => {
    const r = await kizFn<{ orders: number; codes: number }>({ action: 'sync' });
    return `WB: заказов FBS ${int(r.orders)}, кодов ${int(r.codes)}. ` + (keyOk ? await check() : 'Статусы кодов не сверены: обнови ключ с Рутокена.');
  });
  const doCheck = () => run('check', check);
  const create = () => run('create', async () => {
    const r = await kizFn<{ id: number }>({ action: 'create', ids: picked.map(c => c.id) });
    setSel(new Set()); setTab('docs'); setOpen(r.id);
    return `Документ ${num(r.id)} собран. Проверь и нажми «Подписать и отправить».`;
  });
  const send = (d: Doc) => run('send' + d.id, async () => {
    const thumb = await cert();
    if (!keyOk) await login(thumb);
    const p = await kizFn<{ document: string; codes: number; sum_kop: number; removed: number }>({ action: 'prepare', id: d.id });
    const cut = p.removed ? `\n\nУбрано из документа: ${p.removed}. Эти коды уже выведены или не подходят.` : '';
    if (!confirm(`Вывести из оборота ${p.codes} кодов на ${rub(p.sum_kop / 100)}?${cut}\n\nДокумент сразу уйдет в Честный знак.`)) return 'Отправка отменена, черновик остался.';
    await kizFn({ action: 'submit', id: d.id, document: p.document, signature: await sign(thumb, p.document, true) });
    await new Promise(r => setTimeout(r, 4000));
    await kizFn({ action: 'poll' }).catch(() => {});
const st = (await db.from('kiz_docs').select('status, note').eq('id', d.id).maybeSingle()).data;
    if (st?.status === 'error') throw new Error(`Честный знак отклонил ${num(d.id)}: ${st.note ?? 'причина не указана'}. Коды вернулись в «Не отправлены».`);
    if (st?.status === 'done') return `Готово: ${num(d.id)} принят, коды выведены из оборота.`;
    return `Документ ${num(d.id)} отправлен, Честный знак его обрабатывает. Через пару минут нажми «Сверить с Честным знаком».`;
  });
  const remove = (d: Doc) => { if (confirm(`Удалить черновик ${num(d.id)}? Коды вернутся в «Не отправлены».`)) run('del' + d.id, async () => { await kizFn({ action: 'delete', id: d.id }); }); };
  const go = (k: Bucket) => { setTab('orders'); setB(k); setShown(PAGE); };
  const codeCell = (c: Code) => <td className="cis">{c.cis || <span className="mut">нет кода</span>}</td>;

  return (
    <>
      <div className="head">
        <h2>КИЗы</h2>
        {edit && <div className="row">
          <button disabled={!!busy} onClick={doSync}>{busy === 'sync' ? 'Загружаю, до двух минут…' : 'Загрузить заказы WB'}</button>
          <button disabled={!!busy || !keyOk} onClick={doCheck}>{busy === 'check' ? 'Сверяю…' : 'Сверить с Честным знаком'}</button>
          <button className={keyOk ? '' : 'cta'} disabled={!!busy} onClick={doKey}>{busy === 'key' ? 'Подписываю…' : 'Обновить ключ с Рутокена'}</button>
        </div>}
      </div>
      <p className="note">
        {keyOk ? <span className="pos">Вход в Честный знак действует до {time(exp!)}.</span> : <span className="neg">Нет входа в Честный знак.</span>}
        {' '}Заказы WB: {synced ? time(synced) : 'еще не загружены'}. Сверка кодов: {checked ? time(checked) : 'еще не было'}.
      </p>
      {note && <p className={note.ok ? 'ok' : 'err'} role="status">{note.text}</p>}
      {pick && <div className="card pick"><b>Какой подписью подписать?</b>
        {pick.list.map(c => <button key={c.thumb} onClick={() => pick.go(c.thumb)}>{c.name}, до {c.till}</button>)}
        <button className="link dark" onClick={() => pick.go(null)}>Отмена</button></div>}

      <div className="tiles kiz-tiles">
        {ORDER.slice(0, 4).map(k => <button key={k} className="tile" aria-pressed={tab === 'orders' && b === k} onClick={() => go(k)}>
          <small>{B[k][0]}</small><b className={k === 'todo' && by[k].length ? 'neg' : ''}>{int(by[k].length)}</b><small>{rub(sum(by[k]))}</small></button>)}
      </div>

      <div className="row between kiz-bar">
        <div className="seg">
          <button aria-pressed={tab === 'orders'} onClick={() => setTab('orders')}>Заказы и коды</button>
          <button aria-pressed={tab === 'docs'} onClick={() => setTab('docs')}>Документы{docs.length ? ` (${docs.length})` : ''}</button>
        </div>
        {tab === 'orders' && <input type="search" value={q} onChange={e => { setQ(e.target.value); setShown(PAGE); }} placeholder="Заказ, КИЗ или товар" aria-label="Поиск" />}
      </div>

      {!codes ? <p className="mut">Загрузка…</p> : tab === 'orders' ? <>
        <div className="chips">{ORDER.map(k => <button key={k} aria-pressed={b === k} onClick={() => go(k)}>{B[k][0]} {by[k].length}</button>)}</div>
        <p className="note">{B[b][1]}</p>
        {b === 'todo' && edit && list.length > 0 && <div className="row kiz-act">
          <button className="cta" disabled={!!busy || !picked.length} onClick={create}>{busy === 'create' ? 'Собираю…' : picked.length ? `Сформировать документ: ${picked.length} на ${rub(sum(picked))}` : 'Отметь заказы'}</button>
          <button disabled={!!busy} onClick={() => setSel(new Set(list.slice(0, 1000).map(c => c.id)))}>Выбрать все ({Math.min(list.length, 1000)})</button>
          {picked.length > 0 && <button className="link dark" onClick={() => setSel(new Set())}>Сбросить</button>}
        </div>}
        {!list.length ? <div className="card empty"><p className="mut">{!codes.length ? 'Нажми «Загрузить заказы WB».' : s ? 'Ничего не найдено.' : 'Здесь пусто.'}</p></div> : <div className="tw"><table className="tbl">
          <thead><tr>{b === 'todo' && edit && <th></th>}<th>Дата</th><th>Заказ WB</th><th>Товар</th><th>КИЗ</th><th className="num">Цена</th><th>Заказ</th><th>Честный знак</th><th>Документ</th></tr></thead>
          <tbody>{list.slice(0, shown).map(c => <tr key={c.id}>
            {b === 'todo' && edit && <td><input type="checkbox" checked={sel.has(c.id)} aria-label={'Заказ ' + c.order_id} onChange={() => setSel(p => { const n = new Set(p); if (!n.delete(c.id)) n.add(c.id); return n; })} /></td>}
            <td>{day(c.order_date)}</td><td>{c.order_id}</td><td>{name(c.article)}</td>{codeCell(c)}
            <td className="num">{c.price_kop ? rub(c.price_kop / 100) : '—'}</td><td>{c.order_status}</td>
            <td>{c.cz_status ? CZS[c.cz_status] ?? c.cz_status : '—'}{c.owner_inn && c.owner_inn !== INN && c.cz_status !== 'RETIRED' ? ', чужой' : ''}</td>
            <td>{c.doc_id ? <button className="link dark" onClick={() => { setTab('docs'); setOpen(c.doc_id); }}>{num(c.doc_id)}</button> : ''}</td>
          </tr>)}</tbody>
        </table></div>}
        {list.length > shown && <button onClick={() => setShown(shown + PAGE)}>Показать еще, всего {int(list.length)}</button>}
      </> : !docs.length ? <div className="card empty"><p className="mut">Документов пока нет. Отметь заказы в «Не отправлены» и сформируй первый.</p></div>
        : <div className="kiz-docs">{docs.map(d => {
          const mine = codes.filter(c => c.doc_id === d.id);
          return <div className="card" key={d.id}>
            <div className="row between">
              <div><b>{num(d.id)}</b> <span className={'pill ' + (d.status === 'done' ? 'ok' : d.status === 'error' ? 'err' : '')}>{DOC[d.status]}</span>
                <div className="note">{int(d.codes_count)} кодов на {rub(d.sum_kop / 100)}. {d.submitted_at && d.status !== 'draft' ? `Отправлен ${time(d.submitted_at)}, ${d.submitted_by}` : `Создан ${time(d.created_at)}, ${d.created_by}`}</div></div>
              <div className="row">
                {edit && d.status === 'draft' && <button className="cta" disabled={!!busy} onClick={() => send(d)}>{busy === 'send' + d.id ? 'Подписываю…' : 'Подписать и отправить'}</button>}
                {edit && d.status === 'draft' && <button disabled={!!busy} onClick={() => remove(d)}>Удалить</button>}
                <button onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? 'Скрыть коды' : 'Коды'}</button>
              </div>
            </div>
            {d.note && <p className="err">{d.note}</p>}
            {open === d.id && <div className="tw"><table className="tbl"><thead><tr><th>Заказ WB</th><th>Товар</th><th>КИЗ</th><th className="num">Цена</th><th>Честный знак</th></tr></thead>
              <tbody>{mine.map(c => <tr key={c.id}><td>{c.order_id}</td><td>{name(c.article)}</td>{codeCell(c)}<td className="num">{rub(Number(c.price_kop ?? 0) / 100)}</td><td>{c.cz_status ? CZS[c.cz_status] ?? c.cz_status : '—'}</td></tr>)}</tbody></table></div>}
          </div>;
        })}</div>}
    </>
  );
}
