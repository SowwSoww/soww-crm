import { useEffect, useState } from 'react';
import { db, msg } from '../db';

// Листы P&L, Баланс, ДДС и План платежей из Google таблицы, как они выглядят в таблице.
// Данные присылает скрипт в самой таблице (меню CRM, раз в час и по кнопке).
const ORDER = ['P&L', 'P&L по периодам', 'Баланс', 'ДДС', 'План платежей'];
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
  const [open, setOpen] = useState<Set<string>>(new Set()); // раскрытые строки: 'лист:номер'
  const load = async () => {
    const { data, error } = await db.from('sheet_reports').select('tab, rows, updated_at');
    if (error) { setErr(msg(error)); return [] as Sheet[]; }
    const list = ((data ?? []) as Sheet[]).filter(s => s.tab !== 'Юнит-экономика' && !s.tab.startsWith('Неделя:')); // юнитка живет в своем разделе, недельные данные в «Отчёте на созвон»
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
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 3000));
      const list = await load();
      if (Math.max(0, ...list.map(s => Date.parse(s.updated_at))) > before) { setBusy(''); try { win.close(); } catch { /* окно уже закрыто */ } return; }
    }
    setBusy(''); setErr('Таблица не ответила за 3 минуты. Если в открывшемся окне ошибка, пришли ее текст.');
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

  // Структура строк: уровень по отступу в названии, заголовки блоков (WB, Ozon) и итоговые строки КАПСОМ
  const info = rows.map((r, i) => {
    const cells = r.map((c, j) => ({ c: String(c ?? ''), j })).filter(x => used[x.j]);
    const first = cells[0]?.c ?? '';
    const sp = (first.match(/^\s*/)?.[0].length ?? 0);
    const title = i !== head0 && cells.slice(1).every(x => !x.c.trim());
    const lead = first.split('(')[0].trim(); // «ВЫРУЧКА (вместе с самовыкупами)»: смотрим на слова до скобки
    const caps = !title && sp === 0 && lead === lead.toUpperCase() && /[A-ZА-ЯЁ]{3}/.test(lead);
    const pct = cells.slice(1).some(x => x.c.trim().endsWith('%')) && /маржинальн|рентабельн/i.test(first);
    return { cells, first, lvl: sp >= 7 ? 2 : sp >= 2 ? 1 : 0, title, caps, pct };
  });
  const key = (i: number) => cur.tab + ':' + i;
  // Итоговые строки КАПСОМ раскрыты сразу (видно WB / Ozon и самовыкупы справочно), остальные свернуты
  const isOpen = (i: number) => open.has(key(i)) !== info[i].caps;
  const hasKids = (i: number) => i > head0 && i + 1 < info.length && !info[i].title && info[i + 1].lvl > info[i].lvl;
  const parents = info.map((_, i) => i).filter(hasKids);
  // Строка скрыта, если ее ближайший родитель с меньшим отступом свернут
  const hidden = info.map((x, i) => {
    if (i <= head0 || x.lvl === 0) return false;
    let need = x.lvl;
    for (let k = i - 1; k > head0; k--) {
      if (info[k].lvl < need) { if (!isOpen(k)) return true; need = info[k].lvl; if (need === 0) break; }
    }
    return false;
  });
  const toggle = (i: number) => setOpen(o => { const n = new Set(o); n.has(key(i)) ? n.delete(key(i)) : n.add(key(i)); return n; });
  const allOpen = parents.length > 0 && parents.every(isOpen);
  const setAll = (v: boolean) => setOpen(o => { const n = new Set(o); parents.forEach(i => (v !== info[i].caps) ? n.add(key(i)) : n.delete(key(i))); return n; });

  return (
    <>
      <div className="head">
        <h2>P&L, Баланс, ДДС</h2>
        <div className="row"><div className="seg">{sheets.map(s => <button key={s.tab} aria-pressed={s.tab === cur.tab} onClick={() => setTab(s.tab)}>{s.tab}</button>)}</div>{btn}</div>
      </div>
      {busy && <p className="ok">{busy}</p>}
      {err && <p className="err">{err}</p>}
      <div className="row sh-bar">
        <p className="note">Обновлено {new Date(cur.updated_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Цифры как в Google таблице, править их нужно там. Строки со стрелкой раскрываются кликом.</p>
        {parents.length > 0 && <button onClick={() => setAll(!allOpen)}>{allOpen ? 'Свернуть всё' : 'Развернуть всё'}</button>}
      </div>
      <div className="tw tall"><table className="tbl sheet">
        <tbody>
          {info.map((x, i) => {
            if (hidden[i]) return null;
            const isHead = i === head0;
            const kids = hasKids(i);
            const cls = [isHead ? 'sh-head' : '', x.title && !isHead ? (i > head0 ? 'sh-t' : 'sh-top') : '', x.caps ? 'sh-cap' : '', 'sh-l' + x.lvl, kids ? 'sh-p' : '', x.pct ? 'sh-pct' : ''].join(' ');
            return (
              <tr key={i} className={cls} onClick={kids ? () => toggle(i) : undefined}>
                {x.title && !isHead ? <td colSpan={ncol} className="sh-wrap">{x.first.trim()}</td> : x.cells.map(({ c, j }, k) => (
                  <td key={j} className={(k > 0 && isNum(c) ? 'num' : '') + (k > 0 && isNeg(c) ? ' neg' : '') + (k > 0 && (x.caps || /^маржа/i.test(x.first.trim())) && isNum(c) && !isNeg(c) && c.trim() !== '–' ? ' pos' : '')}
                    style={k === 0 ? { paddingLeft: 12 + x.lvl * 18 } : undefined}>
                    {k === 0 ? <>{kids ? <span className="sh-arr">{isOpen(i) ? '▾' : '▸'}</span> : null}{c.trim()}</> : c}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </>
  );
}
