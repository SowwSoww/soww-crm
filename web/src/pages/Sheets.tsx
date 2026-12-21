import { useEffect, useState } from 'react';
import { db, msg } from '../db';

// Листы P&L, Баланс, ДДС и План платежей из Google таблицы, как они выглядят в таблице.
// Данные присылает скрипт в самой таблице (меню CRM, раз в час и по кнопке).
const ORDER = ['P&L', 'Баланс', 'ДДС', 'План платежей'];
type Sheet = { tab: string; rows: string[][]; updated_at: string };
// Веб-приложение скрипта в таблице: открытие адреса отправляет листы в CRM. Работает под Google аккаунтом владельца таблицы.
const PUSH_URL = 'https://script.google.com/macros/s/AKfycbwl0IDBcyYRMloOX4hJvz9oY7urYGOq58kTSPGbQh5DATqC-gi7osiacdLA2oLXydQ/exec';

const isNum = (s: string) => /^[−\-+]?\s?[\d\s\u00a0]+([.,]\d+)?\s?%?$/.test(s.trim()) || s.trim() === '–';
const isNeg = (s: string) => /^[−-]\s?\d/.test(s.trim());

export default function Sheets() {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [tab, setTab] = useState('P&L');
  const [err, setErr] = useState('');

  const [busy, setBusy] = useState('');
  const load = async () => {
    const { data, error } = await db.from('sheet_reports').select('tab, rows, updated_at');
    if (error) { setErr(msg(error)); return [] as Sheet[]; }
    const list = ((data ?? []) as Sheet[]).filter(s => s.tab !== 'Юнит-экономика'); // юнитка живет в своем разделе
    list.sort((a, b) => (ORDER.indexOf(a.tab) + 99) % 99 - (ORDER.indexOf(b.tab) + 99) % 99);
    setSheets(list);
    if (list.length && !list.some(s => s.tab === 'P&L')) setTab(list[0].tab);
    return list;
  };
  useEffect(() => { load(); }, []);

  // Открываем адрес скрипта в маленьком окне, ждем, пока листы обновятся, и закрываем окно
  const refresh = async () => {
    const before = Math.max(0, ...(sheets ?? []).map(s => Date.parse(s.updated_at)));
    const win = window.open(PUSH_URL, 'soww-sheet-push', 'width=420,height=260');
    if (!win) { setErr('Браузер заблокировал окно. Разреши всплывающие окна для этого сайта и нажми еще раз.'); return; }
    setErr(''); setBusy('Забираю листы из таблицы…');
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const list = await load();
      if (Math.max(0, ...list.map(s => Date.parse(s.updated_at))) > before) { setBusy(''); try { win.close(); } catch { /* окно уже закрыто */ } return; }
    }
    setBusy(''); setErr('Таблица не ответила за 90 секунд. Если в открывшемся окне ошибка, пришли ее текст.');
  };
  const btn = <button className="cta" disabled={!!busy} onClick={refresh}>{busy ? 'Обновляю…' : '↻ Обновить из таблицы'}</button>;

  const head = <div className="head"><h2>P&L, Баланс, ДДС</h2>{btn}</div>;
  if (err && !sheets) return <>{head}<p className="err">{err}</p></>;
  if (!sheets) return <>{head}<p className="mut">Загрузка…</p></>;
  if (!sheets.length) return <>{head}{busy && <p className="ok">{busy}</p>}{err && <p className="err">{err}</p>}<div className="card empty"><h4>Листы еще не пришли</h4><p className="mut">Нажми «Обновить из таблицы». Кнопка работает из браузера, где ты вошла в Google аккаунт владельца таблицы.</p></div></>;

  const cur = sheets.find(s => s.tab === tab) ?? sheets[0];
  // Убираем пустые строки и колонки, где пусто во всех строках
  const rows = cur.rows.filter(r => r.some(c => String(c).trim()));
  const width = Math.max(...rows.map(r => r.length), 0);
  const used = Array.from({ length: width }, (_, i) => rows.some(r => String(r[i] ?? '').trim()));
  const ncol = used.filter(Boolean).length;
  const head0 = rows.findIndex(r => r.filter(c => String(c).trim()).length >= 3);

  return (
    <>
      <div className="head">
        <h2>P&L, Баланс, ДДС</h2>
        <div className="row"><div className="seg">{sheets.map(s => <button key={s.tab} aria-pressed={s.tab === cur.tab} onClick={() => setTab(s.tab)}>{s.tab}</button>)}</div>{btn}</div>
      </div>
      {busy && <p className="ok">{busy}</p>}
      {err && <p className="err">{err}</p>}
      <p className="note">Обновлено {new Date(cur.updated_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Цифры как в Google таблице, править их нужно там. Обновляются по кнопке «Обновить из таблицы» или из меню CRM в самой таблице.</p>
      <div className="tw tall"><table className="tbl sheet">
        <tbody>
          {rows.map((r, i) => {
            const cells = r.map((c, j) => ({ c: String(c ?? ''), j })).filter(x => used[x.j]);
            const first = cells[0]?.c ?? '';
            const sub = /^\s{2,}/.test(first);
            const title = cells.slice(1).every(x => !x.c.trim());
            const isHead = i === head0;
            const bold = !sub && !title && first === first.toUpperCase() && /[A-ZА-ЯЁ]/.test(first);
            return (
              <tr key={i} className={(isHead ? 'sh-head' : '') + (bold ? ' sh-b' : '') + (title && !isHead ? ' sh-t' : '')}>
                {title && !isHead ? <td colSpan={ncol} className="sh-wrap">{first.trim()}</td> : cells.map(({ c, j }, k) => (
                  <td key={j} className={(k > 0 && isNum(c) ? 'num' : '') + (k > 0 && isNeg(c) ? ' neg' : '')} style={k === 0 && sub ? { paddingLeft: 28 } : undefined}>{k === 0 ? c.trim() : c}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </>
  );
}
