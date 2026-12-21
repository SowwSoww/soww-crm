import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, fnTotal, int, loadFunnel, loadProducts, mskToday, pctOr, type Fn, type Product } from '../reports';
import { Legend, LineChart, type Bucket } from '../components/Charts';

// Позиции в поиске (ручной ввод) и таблица обложек с фото и CTR рекламы WB, Ozon и общим
type Pos = { id: number; date: string; product_id: string; query: string; position: number };
type Test = { id: number; product_id: string; title: string | null; a_from: string; a_to: string; b_from: string; b_to: string; a_photo: string | null; b_photo: string | null; note: string | null; created_at: string };
const COLORS = ['#00a86b', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899', '#64748b'];
const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);
const days = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400_000) + 1;

export default function Cards() {
  const { level } = useSession();
  const edit = level('cards') === 'edit';
  const today = mskToday();
  const [tab, setTab] = useState<'ab' | 'pos'>('ab');
  const [products, setProducts] = useState<Product[]>([]);
  const [funnel, setFunnel] = useState<Fn[]>([]);
  const [tests, setTests] = useState<Test[] | null>(null);
  const [pos, setPos] = useState<Pos[]>([]);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const [p, f, t, ps] = await Promise.all([
        loadProducts(), loadFunnel(addDays(today, -180), today),
        db.from('ab_tests').select('*').order('created_at', { ascending: false }),
        db.from('search_positions').select('*').gte('date', addDays(today, -120)).order('date')
      ]);
      if (t.error) throw t.error; if (ps.error) throw ps.error;
      setProducts(p); setFunnel(f); setTests((t.data ?? []) as Test[]); setPos((ps.data ?? []) as Pos[]);
    } catch (e) { setErr(msg(e)); }
  };
  useEffect(() => { load(); }, []);

  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  return (
    <>
      <div className="head">
        <h2>Позиции и A/B обложек</h2>
        <div className="seg">{([['ab', 'A/B тест обложек'], ['pos', 'Позиции в поиске']] as const).map(([v, t]) => <button key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>{t}</button>)}</div>
      </div>
      {err && <p className="err">{err}</p>}
      {!tests ? <p className="mut">Загрузка…</p> : tab === 'ab'
        ? <AB products={products} funnel={funnel} edit={edit} name={name} setErr={setErr} />
        : <Positions pos={pos} products={products} edit={edit} name={name} reload={load} setErr={setErr} today={today} />}
    </>
  );
}

type Cover = { id: number; product_id: string; date_from: string; photo: string | null; result: string | null };

// Обложки: строка на каждую обложку. Ставишь дату, с которой она стоит, CTR рекламы считается сам до даты следующей обложки
function AB({ products, funnel, edit, name, setErr }: { products: Product[]; funnel: Fn[]; edit: boolean; name: (id: string) => string; setErr: (s: string) => void }) {
  const today = mskToday(); const yest = addDays(today, -1);
  const [rows, setRows] = useState<Cover[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const load = async () => {
    const { data, error } = await db.from('cover_tests').select('*').order('date_from');
    if (error) return setErr(msg(error));
    setRows((data ?? []) as Cover[]);
  };
  useEffect(() => { load(); }, []);
  const patch = async (id: number, v: Partial<Cover>) => {
    setRows(r => r && r.map(x => x.id === id ? { ...x, ...v } : x));
    const { error } = await db.from('cover_tests').update(v).eq('id', id);
    if (error) { setErr(msg(error)); load(); }
  };
  const add = async (pid: string) => {
    const { error } = await db.from('cover_tests').insert({ product_id: pid, date_from: today });
    if (error) return setErr(msg(error)); load();
  };
  const remove = async (id: number) => {
    if (!confirm('Удалить строку с обложкой?')) return;
    const { error } = await db.from('cover_tests').delete().eq('id', id);
    if (error) return setErr(msg(error)); load();
  };
  const upload = async (c: Cover, file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return setErr('Это не картинка. Скопируй фото и вставь Ctrl+V в ячейку.');
    setBusy(c.id); setErr('');
    try {
      const path = `${c.product_id}/${Date.now()}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      const { error } = await db.storage.from('covers').upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      await patch(c.id, { photo: db.storage.from('covers').getPublicUrl(path).data.publicUrl });
    } catch (e) { setErr(msg(e)); } finally { setBusy(null); }
  };
  const ctr = (pid: string, a: string, b: string, mp?: string) => {
    const t = fnTotal(funnel, r => r.product_id === pid && r.d >= a && r.d <= b && (!mp || r.mp === mp));
    return { v: t.adCtr, n: t.ad_views };
  };
  if (!rows) return <p className="mut">Загрузка…</p>;
  const used = [...new Set(rows.map(r => r.product_id))];
  const order = [...used, ...products.filter(p => !used.includes(p.id)).map(p => p.id)];
  const cell = (x: { v: number | null; n: number }) => <td className="num">{pctOr(x.v, 1)}{x.n > 0 && x.n < 500 && <i className="ab-few" title={`Мало показов: ${int(x.n)}`}>мало</i>}</td>;

  return (
    <>
      <p className="mut">Одна строка на обложку. Ставишь дату, с которой обложка стоит, и вставляешь фото: кликни ячейку и нажми Ctrl+V (или выбери файл). CTR рекламы считается сам с этой даты по день перед следующей обложкой или по вчера.</p>
      <div className="tw"><table className="tbl ab-t">
        <thead><tr><th>Товар</th><th>Обложка</th><th>С даты</th><th>По</th><th className="num">Дней</th><th className="num">CTR WB</th><th className="num">CTR Ozon</th><th className="num">CTR общий</th><th className="num">К прошлой</th><th>Результат</th><th></th></tr></thead>
        <tbody>
          {order.map(pid => {
            const list = rows.filter(r => r.product_id === pid).sort((a, b) => a.date_from.localeCompare(b.date_from));
            if (!list.length) return edit ? <tr key={pid} className="ab-empty"><td>{name(pid)}</td><td colSpan={10}><button className="link dark" onClick={() => add(pid)}>+ обложка</button></td></tr> : null;
            let prev: number | null = null;
            return list.map((c, i) => {
              const to0 = list[i + 1] ? addDays(list[i + 1].date_from, -1) : yest;
              const to = to0 < c.date_from ? c.date_from : to0;
              const future = c.date_from > yest;
              const wb = ctr(pid, c.date_from, to, 'WB'), oz = ctr(pid, c.date_from, to, 'Ozon'), all = ctr(pid, c.date_from, to);
              const d = !future && prev != null && all.v != null && prev ? (all.v - prev) / prev : null;
              if (!future) prev = all.v;
              return (
                <tr key={c.id} className={i === list.length - 1 ? 'ab-last' : ''}>
                  <td>{i === 0 && <b>{name(pid)}</b>}{i === list.length - 1 && edit && <div><button className="link dark" onClick={() => add(pid)}>+ обложка</button></div>}</td>
                  <td>
                    <div className="ab-ph" tabIndex={edit ? 0 : -1} onPaste={e => { if (!edit) return; e.preventDefault(); upload(c, e.clipboardData.files[0]); }}
                      onClick={e => { if (edit && (e.target as HTMLElement).tagName !== 'INPUT') (e.currentTarget.querySelector('input') as HTMLInputElement)?.click(); }}>
                      {busy === c.id ? <span>…</span> : c.photo ? <img src={c.photo} alt={'Обложка ' + name(pid)} /> : <span>{edit ? 'Ctrl+V' : 'нет'}</span>}
                      {edit && <input type="file" accept="image/*" hidden onChange={e => upload(c, e.target.files?.[0])} />}
                    </div>
                  </td>
                  <td>{edit ? <input type="date" value={c.date_from} onChange={e => e.target.value && patch(c.id, { date_from: e.target.value })} aria-label="С даты" /> : dm(c.date_from)}</td>
                  <td>{future ? 'с ' + dm(c.date_from) : i === list.length - 1 ? 'сейчас' : dm(to)}</td>
                  <td className="num">{future ? '—' : days(c.date_from, to)}</td>
                  {future ? <><td className="num">—</td><td className="num">—</td><td className="num">—</td></> : <>{cell(wb)}{cell(oz)}{cell(all)}</>}
                  <td className={'num ' + (d == null ? '' : d > 0 ? 'pos' : d < 0 ? 'neg' : '')}>{d == null ? '—' : (d > 0 ? '+' : '') + Math.round(d * 100) + '%'}</td>
                  <td>{edit ? <input className="ab-res" defaultValue={c.result ?? ''} placeholder="Вывод" onBlur={e => e.target.value !== (c.result ?? '') && patch(c.id, { result: e.target.value || null })} aria-label="Результат" /> : c.result}</td>
                  <td>{edit && <button className="link dark" onClick={() => remove(c.id)} aria-label="Удалить">✕</button>}</td>
                </tr>
              );
            });
          })}
        </tbody>
      </table></div>
      <p className="note">CTR рекламы = клики ÷ показы рекламы за период. «Мало» значит меньше 500 показов, вывод может быть случайным. «К прошлой» сравнивает общий CTR с предыдущей обложкой товара.</p>
    </>
  );
}

function Positions({ pos, products, edit, name, reload, setErr, today }: { pos: Pos[]; products: Product[]; edit: boolean; name: (id: string) => string; reload: () => Promise<void>; setErr: (s: string) => void; today: string }) {
  const [prod, setProd] = useState(products[0]?.id ?? '');
  const [f, setF] = useState({ date: today, query: '', position: '' });
  const [range, setRange] = useState(30);
  const queries = [...new Set(pos.filter(p => p.product_id === prod).map(p => p.query))];
  const add = async () => {
    const n = Number(f.position);
    if (!prod || !f.query.trim() || !Number.isFinite(n) || n < 1) return setErr('Заполни запрос и позицию (число от 1)');
    setErr('');
    const { error } = await db.from('search_positions').upsert({ date: f.date, product_id: prod, query: f.query.trim().toLowerCase(), position: Math.round(n) }, { onConflict: 'date,product_id,query' });
    if (error) return setErr(msg(error));
    setF({ ...f, position: '' }); await reload();
  };
  const remove = async (id: number) => { const { error } = await db.from('search_positions').delete().eq('id', id); if (error) return setErr(msg(error)); await reload(); };

  const buckets: Bucket[] = Array.from({ length: range }, (_, i) => addDays(today, -range + 1 + i)).map(d => ({ from: d, to: d, label: dm(d) }));
  const series = queries.map((q, i) => ({ id: q, name: q, color: COLORS[i % COLORS.length], vals: buckets.map(b => pos.find(p => p.product_id === prod && p.query === q && p.date === b.from)?.position ?? null) }));
  const recent = pos.filter(p => p.product_id === prod).slice().reverse().slice(0, 30);

  return (
    <>
      <p className="mut">WB отдает позиции по API только с подпиской Джем. Пока ее нет, позиции вносятся вручную: раз в день или раз в несколько дней смотришь место товара по ключевым запросам (в поиске WB или в MPStats) и записываешь сюда. График и раздел «Динамика товаров» построятся сами.</p>
      <div className="row"><select value={prod} onChange={e => setProd(e.target.value)} aria-label="Товар">{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <div className="seg">{[14, 30, 60, 90].map(v => <button key={v} aria-pressed={range === v} onClick={() => setRange(v)}>{v} дн.</button>)}</div></div>
      {edit && (
        <div className="card pos-form">
          <input type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} aria-label="Дата" />
          <input list="pos-q" value={f.query} placeholder="Запрос, например коллаген порошок" onChange={e => setF({ ...f, query: e.target.value })} aria-label="Запрос" />
          <datalist id="pos-q">{queries.map(q => <option key={q} value={q} />)}</datalist>
          <input inputMode="numeric" value={f.position} placeholder="Место" onChange={e => setF({ ...f, position: e.target.value })} onKeyDown={e => e.key === 'Enter' && add()} aria-label="Позиция" />
          <button className="cta" onClick={add}>Записать</button>
        </div>
      )}
      <div className="card chart-card">
        <h4>{name(prod)}: место в поиске по запросам</h4>
        {series.length ? <><LineChart buckets={buckets} series={series} fmt={n => Math.round(n) + ' место'} invert /><Legend series={series} /></> : <p className="mut">По этому товару позиций пока нет.</p>}
        <p className="note">Чем выше линия, тем выше товар в выдаче.</p>
      </div>
      {recent.length > 0 && <div className="tw"><table className="tbl">
        <thead><tr><th>Дата</th><th>Запрос</th><th className="num">Место</th><th></th></tr></thead>
        <tbody>{recent.map(p => <tr key={p.id}><td>{dm(p.date)}</td><td>{p.query}</td><td className="num b">{p.position}</td><td>{edit && <button className="link dark" onClick={() => remove(p.id)}>Удалить</button>}</td></tr>)}</tbody>
      </table></div>}
    </>
  );
}
