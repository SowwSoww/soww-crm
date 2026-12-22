import { useState, type FormEvent } from 'react';
import { plain, type Edit } from './CallEdit';
import { extKey, type ExtKey, type PromoSum } from './WeekPromo';

// Форма цифр внешней рекламы: три недели сразу. Пустое поле или цифра как в листе: берём из листа.
interface Saved { clicks: number | null; carts: number | null; orders: number | null; buyouts: number | null; note: string | null }
interface Wk { w: string; name: string; sheet: PromoSum | null; saved?: Saved }
export default function ExtForm({ weeks, metrics, edits, busy, onSave, onClose }: { weeks: Wk[]; metrics: [ExtKey, string][]; edits: Record<string, Edit>; busy: boolean; onSave: (set: Record<string, Edit | null>) => void; onClose: () => void }) {
  const cols = [...weeks].reverse();
  const fromSheet = (x: Wk, k: ExtKey) => x.sheet?.[k] ?? 0;
  const fill = (g: (x: Wk, k: ExtKey) => number | null | undefined) => Object.fromEntries(cols.flatMap(x => metrics.map(([k]) => { const v = g(x, k); return [extKey(x.w, k), v == null ? '' : String(v)]; })));
  const sheetVals = () => fill((x, k) => x.sheet?.[k]);
  const [v, setV] = useState<Record<string, string>>(() => fill((x, k) => edits[extKey(x.w, k)]?.v ?? x.sheet?.[k]));
  const [why, setWhy] = useState(() => cols.flatMap(x => metrics.map(([k]) => edits[extKey(x.w, k)]?.why)).find(Boolean) ?? '');
  const [err, setErr] = useState('');
  const deck = cols.some(x => x.saved?.clicks != null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const out: Record<string, Edit | null> = {};
    for (const x of cols) for (const [k, t] of metrics) {
      const id = extKey(x.w, k), s = v[id].replace(/\s/g, '');
      const n = Number(s);
      if (s && (!Number.isInteger(n) || n < 0)) return setErr('Нужны целые числа от нуля');
      out[id] = !s || (x.sheet && n === fromSheet(x, k)) ? null : { v: n, was: fromSheet(x, k), why: why.trim(), label: `Внешняя реклама, ${t.toLowerCase()} ${x.name}` };
    }
    onSave(out);
  };
  return (
    <form className="card ce-form ce-ext" onSubmit={submit}>
      <div className="tw"><table className="tbl">
        <thead><tr><th>Показатель</th>{cols.map(x => <th key={x.w} className="num">{x.name}</th>)}</tr></thead>
        <tbody>{metrics.map(([k, t]) => <tr key={k}><td>{t}</td>{cols.map(x => { const id = extKey(x.w, k); return (
          <td key={x.w} className="num"><input inputMode="numeric" value={v[id]} onChange={e => setV({ ...v, [id]: e.target.value })} aria-label={`${t}, ${x.name}`} /><small className="mut">в листе {x.sheet ? plain(fromSheet(x, k)) : '—'}</small></td>); })}</tr>)}</tbody>
      </table></div>
      <div className="row">
        <input value={why} onChange={e => setWhy(e.target.value)} placeholder="Комментарий, можно не писать" aria-label="Комментарий" />
        <button className="cta" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
        <button type="button" onClick={() => { setV(sheetVals()); setWhy(''); }}>Вернуть из листа</button>
        {deck && <button type="button" onClick={() => { setV({ ...v, ...Object.fromEntries(cols.filter(x => x.saved?.clicks != null).flatMap(x => metrics.map(([k]) => [extKey(x.w, k), String(x.saved![k] ?? '')]))) }); setWhy('цифры из презентации'); }}>Взять из презентации</button>}
        <button type="button" onClick={onClose}>Закрыть</button>
      </div>
      {err && <span className="err">{err}</span>}
    </form>
  );
}
