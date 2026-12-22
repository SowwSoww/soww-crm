import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';

// Настройка «Отчёта на созвон»: скрытые блоки и строки, ручные правки исходных цифр.
// Правка всегда помечена: жёлтая ячейка и строка «Исправлено вручную» с исходным значением и причиной.
export interface Edit { v: number; was: number; why: string; label: string }
export interface Cell { k: string; label: string; raw: number; cost?: boolean } // cost: расход хранится со знаком минус
interface Ctx { on: boolean; edits: Record<string, Edit>; hidden: string[]; toggle: (id: string) => void; pick: (c: Cell) => void }
export const CallCtx = createContext<Ctx>({ on: false, edits: {}, hidden: [], toggle: () => undefined, pick: () => undefined });
export const useCall = () => useContext(CallCtx);
export const plain = (n: number) => (Math.round(n * 100) / 100).toLocaleString('ru-RU').replace('-', '−');

function Hide({ id }: { id: string }) {
  const { on, hidden, toggle } = useCall();
  return on ? <button type="button" className="ce-hide" onClick={() => toggle(id)}>{hidden.includes(id) ? 'Вернуть' : 'Скрыть'}</button> : null;
}
export function Sec({ id, title, children }: { id: string; title?: string; children: ReactNode }) {
  const { on, hidden } = useCall(); const off = hidden.includes(id);
  if (off && !on) return null;
  return <>{title && <h3 className={'sec' + (off ? ' ce-off' : '')}>{title} <Hide id={id} /></h3>}{!off && children}</>;
}
export function Row({ id, name, className = '', children }: { id: string; name: string; className?: string; children: ReactNode }) {
  const { on, hidden } = useCall(); const off = hidden.includes(id);
  if (off && !on) return null;
  return <tr className={className + (off ? ' ce-off' : '')}><td>{name} <Hide id={id} /></td>{children}</tr>;
}
export function Num({ c, v, className = '' }: { c?: Cell; v: string; className?: string }) {
  const { on, edits, pick } = useCall(); const e = c ? edits[c.k] : undefined;
  return (
    <td className={'num ' + className + (e ? ' man' : '')} title={e && c ? 'Исправлено вручную. В данных ' + plain(c.raw) + '. ' + e.why : undefined}>
      {on && c ? <button type="button" className="ce-num" onClick={() => pick(c)}>{v}</button> : v}
    </td>
  );
}

export function EditForm({ cell, edit, busy, onSave, onReset, onClose }: { cell: Cell; edit?: Edit; busy: boolean; onSave: (e: Edit) => void; onReset: () => void; onClose: () => void }) {
  const show = (n: number) => String(Math.round((cell.cost ? Math.abs(n) : n) * 100) / 100).replace('.', ',');
  const [v, setV] = useState(show(edit?.v ?? cell.raw));
  const [why, setWhy] = useState(edit?.why ?? '');
  const [err, setErr] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(v.replace(/\s/g, '').replace('−', '-').replace(',', '.'));
    if (!v.trim() || !Number.isFinite(n)) return setErr('Нужно число');
    if (!why.trim()) return setErr('Напиши причину, она будет видна в отчёте');
    onSave({ v: cell.cost ? -Math.abs(n) : n, was: cell.raw, why: why.trim(), label: cell.label });
  };
  return (
    <form className="card ce-form" onSubmit={submit}>
      <b>{cell.label}</b><small className="mut">В данных: {show(cell.raw)}{cell.cost ? ', расход вводи без минуса' : ''}</small>
      <div className="row">
        <input inputMode="decimal" value={v} onChange={e => setV(e.target.value)} aria-label="Новое значение" autoFocus />
        <input value={why} onChange={e => setWhy(e.target.value)} placeholder="Причина правки" aria-label="Причина правки" />
        <button className="cta" disabled={busy}>Сохранить</button>
        {edit && <button type="button" disabled={busy} onClick={onReset}>Вернуть исходную</button>}
        <button type="button" onClick={onClose}>Закрыть</button>
      </div>
      {err && <span className="err">{err}</span>}
    </form>
  );
}
