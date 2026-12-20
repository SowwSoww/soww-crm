import { useEffect, useState } from 'react';
import { db, msg } from '../db';

// Листы P&L, Баланс, ДДС и План платежей из Google таблицы, как они выглядят в таблице.
// Данные присылает скрипт в самой таблице (меню CRM, раз в час и по кнопке).
const ORDER = ['P&L', 'Баланс', 'ДДС', 'План платежей'];
type Sheet = { tab: string; rows: string[][]; updated_at: string };

const isNum = (s: string) => /^[−\-+]?\s?[\d\s\u00a0]+([.,]\d+)?\s?%?$/.test(s.trim()) || s.trim() === '–';
const isNeg = (s: string) => /^[−-]\s?\d/.test(s.trim());

export default function Sheets() {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [tab, setTab] = useState('P&L');
  const [err, setErr] = useState('');

  useEffect(() => {
    db.from('sheet_reports').select('tab, rows, updated_at').then(({ data, error }) => {
      if (error) return setErr(msg(error));
      const list = (data ?? []) as Sheet[];
      list.sort((a, b) => (ORDER.indexOf(a.tab) + 99) % 99 - (ORDER.indexOf(b.tab) + 99) % 99);
      setSheets(list);
      if (list.length && !list.some(s => s.tab === 'P&L')) setTab(list[0].tab);
    });
  }, []);

  const head = <div className="head"><h2>P&L из таблицы</h2></div>;
  if (err) return <>{head}<p className="err">{err}</p></>;
  if (!sheets) return <>{head}<p className="mut">Загрузка…</p></>;
  if (!sheets.length) return <>{head}<div className="card empty"><h4>Листы еще не пришли</h4><p className="mut">Открой Google таблицу и нажми в меню CRM, затем «Отправить в CRM». Дальше листы будут приходить сами раз в час.</p></div></>;

  const cur = sheets.find(s => s.tab === tab) ?? sheets[0];
  // Убираем пустые строки и колонки, где пусто во всех строках
  const rows = cur.rows.filter(r => r.some(c => String(c).trim()));
  const width = Math.max(...rows.map(r => r.length), 0);
  const used = Array.from({ length: width }, (_, i) => rows.some(r => String(r[i] ?? '').trim()));
  const head0 = rows.findIndex(r => r.filter(c => String(c).trim()).length >= 3);

  return (
    <>
      <div className="head">
        <h2>P&L из таблицы</h2>
        <div className="seg">{sheets.map(s => <button key={s.tab} aria-pressed={s.tab === cur.tab} onClick={() => setTab(s.tab)}>{s.tab}</button>)}</div>
      </div>
      <p className="note">Обновлено {new Date(cur.updated_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Цифры как в Google таблице, править их нужно там. Таблица сама отправляет листы раз в час, срочно можно через меню CRM в таблице.</p>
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
                {cells.map(({ c, j }, k) => (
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
