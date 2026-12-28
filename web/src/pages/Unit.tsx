import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { rub } from '../reports';
import UnitStart from '../components/UnitStart';

// Юнит-экономика: ставки берем из листа «Юнит-экономика» Google таблицы, цену и ДРР можно менять здесь, все пересчитывается сразу.
// Свои цены хранятся в этом браузере, кнопка «Как в таблице» возвращает исходные.
export type Row = { name: string; mp: string; price: number; cost: number; comm: number; acq: number; log: number; other: number; drr: number };
const KEY = 'soww-unit-edits';
const num = (s: string | undefined) => {
  const t = String(s ?? '').replace(/\s|\u00a0|₽/g, '').replace('−', '-').replace(',', '.');
  if (!t || t === '–' || t === '-') return 0;
  return t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t);
};
const pc = (n: number | null, d = 1) => n == null || !Number.isFinite(n) ? '—' : (n * 100).toFixed(d).replace('.', ',') + '%';

export function parse(rows: string[][]) {
  const txt = (r: string[]) => r.map(c => String(c).trim());
  const param = (label: string) => { const r = rows.find(r => txt(r).some(c => c.startsWith(label))); const v = r ? txt(r).filter(Boolean) : []; return v.length > 1 ? num(v[v.length - 1]) : 0; };
  const head = rows.map(txt).find(r => r.includes('Цена, ₽') && r.includes('Себестоимость, ₽')) ?? [];
  const col = (n: string) => head.findIndex(c => c.startsWith(n));
  const ix = { name: col('Товар'), mp: col('МП'), price: col('Цена, ₽'), cost: col('Себестоимость'), comm: col('Комиссия'), acq: col('Эквайринг'), log: col('Логистика'), other: col('Прочие'), drr: col('ДРР') };
  const list: Row[] = [];
  // Колонка МП в таблице скрыта: площадку берем из строк-разделителей WB / OZ / YM
  const SEC: Record<string, string> = { WB: 'WB', OZ: 'Ozon', YM: 'ЯМ FBY' };
  let sec = '';
  for (const r0 of rows) {
    const r = txt(r0); const nm = r[ix.name];
    if (!nm) continue;
    if (SEC[nm] && r[ix.price] === 'Цена, ₽') { sec = SEC[nm]; continue; }
    const mp = ix.mp >= 0 && r[ix.mp] ? r[ix.mp] : sec;
    if (!mp || !r[ix.price]?.includes('₽') || r[ix.price] === 'Цена, ₽') continue;
    list.push({ name: nm, mp, price: num(r[ix.price]), cost: num(r[ix.cost]), comm: num(r[ix.comm]), acq: num(r[ix.acq]), log: num(r[ix.log]), other: num(r[ix.other]), drr: num(r[ix.drr]) });
  }
  return { list, target: param('Целевая маржа'), tax: param('Налог УСН') };
}

export function calc(r: Row, tax: number, target: number) {
  const k = 1 - r.comm - r.acq - r.other - r.drr;
  const fixed = r.cost + r.log;
  const pre = r.price * k - fixed;
  const profit = pre - Math.max(pre, 0) * tax;
  const kAds = 1 - r.comm - r.acq - r.other;
  const tp = (1 - tax) * k - target;
  return {
    mpCost: r.price * (r.comm + r.acq + r.other) + r.log, ads: r.price * r.drr, taxRub: Math.max(pre, 0) * tax,
    profit, margin: r.price ? profit / r.price : null, marginPre: r.price ? (r.price * kAds - fixed) / r.price : null,
    breakeven: k > 0 ? fixed / k : null, targetPrice: tp > 0 ? (1 - tax) * fixed / tp : null
  };
}

export default function Unit() {
  const [data, setData] = useState<{ list: Row[]; target: number; tax: number; at: string } | null>(null);
  const [err, setErr] = useState('');
  const [edits, setEdits] = useState<Record<string, { price?: number; drr?: number }>>(() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } });
  const [mp, setMp] = useState('Все');
  const [view, setView] = useState<'old' | 'calc' | 'cmp'>('old');
  useEffect(() => {
    db.from('sheet_reports').select('rows, updated_at').eq('tab', 'Юнит-экономика').maybeSingle().then(({ data, error }) => {
      if (error) return setErr(msg(error));
      if (!data) return setErr('Лист «Юнит-экономика» еще не пришел. Нажми «Обновить из таблицы» в разделе «P&L, Баланс, ДДС».');
      setData({ ...parse(data.rows as string[][]), at: data.updated_at });
    });
  }, []);
  const save = (e: typeof edits) => { setEdits(e); try { localStorage.setItem(KEY, JSON.stringify(e)); } catch { /* хранилище недоступно */ } };
  const set = (id: string, f: 'price' | 'drr', v: string) => {
    const n = num(v.includes('%') || f !== 'drr' ? v : v + '%');
    save({ ...edits, [id]: { ...edits[id], [f]: Number.isFinite(n) ? n : undefined } });
  };

  if (err) return <><div className="head"><h2>Юнит-экономика</h2></div><p className="err">{err}</p></>;
  if (!data) return <p className="mut">Загрузка…</p>;
  const mps = ['Все', ...new Set(data.list.map(r => r.mp))];
  const rows = data.list.filter(r => mp === 'Все' || r.mp === mp);
  const changed = Object.keys(edits).length > 0;
  const tabs = <div className="seg">{([['old', 'Прежняя'], ['calc', 'Ozon «Стартовый»'], ['cmp', 'Было и стало']] as const).map(([k, t]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{t}</button>)}</div>;
  if (view !== 'old') return <><div className="head"><h2>Юнит-экономика</h2><div className="row">{tabs}</div></div><UnitStart list={data.list} tax={data.tax} target={data.target} view={view} /></>;

  return (
    <>
      <div className="head"><h2>Юнит-экономика</h2>
        <div className="row">{tabs}<div className="seg">{mps.map(m => <button key={m} aria-pressed={mp === m} onClick={() => setMp(m)}>{m}</button>)}</div>
          {changed && <button onClick={() => save({})}>Как в таблице</button>}</div></div>
      <p className="note">Цену и ДРР можно менять прямо в таблице, все остальное пересчитается. Ставки и себестоимость из Google таблицы на {new Date(data.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Налог УСН {pc(data.tax, 0)} от прибыли, целевая маржа после налога {pc(data.target, 0)}.</p>
      <div className="tw"><table className="tbl unit">
        <thead><tr><th>Товар</th><th>МП</th><th className="num">Цена</th><th className="num">ДРР</th><th className="num">Себест.</th><th className="num">МП: комиссия, логистика</th><th className="num">Реклама</th><th className="num">Налог</th><th className="num">Прибыль на шт</th><th className="num">Маржа</th><th className="num">До рекламы</th><th className="num">Цена без убытка</th><th className="num">Цена под {pc(data.target, 0)}</th></tr></thead>
        <tbody>
          {rows.map(r0 => {
            const id = r0.name + '|' + r0.mp; const e = edits[id] ?? {};
            const r = { ...r0, price: e.price ?? r0.price, drr: e.drr ?? r0.drr };
            const c = calc(r, data.tax, data.target);
            return (
              <tr key={id} className={c.profit < 0 ? 'u-neg' : ''}>
                <td>{r.name}</td><td>{r.mp}</td>
                <td className="num"><input className={'u-in' + (e.price != null ? ' u-ch' : '')} key={'p' + r.price} defaultValue={Math.round(r.price)} inputMode="numeric" onBlur={ev => set(id, 'price', ev.target.value)} onKeyDown={ev => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()} aria-label={'Цена ' + r.name + ' ' + r.mp} /></td>
                <td className="num"><input className={'u-in sm' + (e.drr != null ? ' u-ch' : '')} key={'d' + r.drr} defaultValue={pc(r.drr, 0)} onBlur={ev => set(id, 'drr', ev.target.value)} onKeyDown={ev => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()} aria-label={'ДРР ' + r.name + ' ' + r.mp} /></td>
                <td className="num">{rub(r.cost)}</td>
                <td className="num">{rub(c.mpCost)}</td>
                <td className="num">{rub(c.ads)}</td>
                <td className="num">{rub(c.taxRub)}</td>
                <td className={'num b ' + (c.profit < 0 ? 'neg' : 'pos')}>{rub(c.profit)}</td>
                <td className={'num ' + ((c.margin ?? 0) < data.target ? 'neg' : 'pos')}>{pc(c.margin)}</td>
                <td className="num">{pc(c.marginPre)}</td>
                <td className="num">{c.breakeven ? rub(c.breakeven) : '—'}</td>
                <td className="num">{c.targetPrice ? rub(c.targetPrice) : 'недостижимо'}</td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <p className="note">Прибыль на шт = цена − себестоимость − комиссия, эквайринг и прочие МП − логистика − реклама (ДРР × цена) − налог. Маржа зеленая, если не ниже целевой. Измененные цены подсвечены и хранятся в этом браузере.</p>
    </>
  );
}
