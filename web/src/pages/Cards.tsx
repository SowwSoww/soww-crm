import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, fnTotal, loadFunnel, loadProducts, mskToday, pctOr, type Fn, type Product } from '../reports';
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

type Wave = { id: number; name: string; date_from: string; date_to: string | null; result: string | null };
type Cover = { id: number; wave_id: number; product_id: string; photo: string | null };

// Обложки волнами: стиль 1 стоит на всех товарах с одной даты, потом стиль 2. Столбец на стиль, строка на товар
function AB({ products, funnel, edit, name, setErr }: { products: Product[]; funnel: Fn[]; edit: boolean; name: (id: string) => string; setErr: (s: string) => void }) {
  const today = mskToday(); const yest = addDays(today, -1);
  const [waves, setWaves] = useState<Wave[] | null>(null);
  const [covers, setCovers] = useState<Cover[]>([]);
  const [busy, setBusy] = useState('');
  const [mp, setMp] = useState<'' | 'WB' | 'Ozon'>(''); // площадка, по которой считаем CTR: пусто это WB и Ozon вместе
  const [zoom, setZoom] = useState<{ w: Wave; pid: string } | null>(null);
  const load = async () => {
    const [w, c] = await Promise.all([db.from('cover_waves').select('*').order('date_from'), db.from('cover_tests').select('id,wave_id,product_id,photo').not('wave_id', 'is', null)]);
    if (w.error) return setErr(msg(w.error)); if (c.error) return setErr(msg(c.error));
    setWaves((w.data ?? []) as Wave[]); setCovers((c.data ?? []) as Cover[]);
  };
  useEffect(() => { load(); }, []);
  const patchWave = async (id: number, v: Partial<Wave>) => {
    setWaves(r => r && r.map(x => x.id === id ? { ...x, ...v } : x).sort((a, b) => a.date_from.localeCompare(b.date_from)));
    const { error } = await db.from('cover_waves').update(v).eq('id', id);
    if (error) { setErr(msg(error)); load(); }
  };
  const addWave = async () => {
    const { error } = await db.from('cover_waves').insert({ name: 'Стиль ' + ((waves?.length ?? 0) + 1), date_from: today });
    if (error) return setErr(msg(error)); load();
  };
  const removeWave = async (w: Wave) => {
    if (!confirm(`Удалить «${w.name}» со всеми фото в нём?`)) return;
    const { error } = await db.from('cover_waves').delete().eq('id', w.id);
    if (error) return setErr(msg(error)); load();
  };
  const upload = async (w: Wave, pid: string, file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return setErr('Это не картинка. Скопируй фото и вставь Ctrl+V в ячейку.');
    setBusy(w.id + pid); setErr('');
    try {
      const path = `${pid}/${Date.now()}.${(file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
      const up = await db.storage.from('covers').upload(path, file, { upsert: true, contentType: file.type });
      if (up.error) throw up.error;
      const photo = db.storage.from('covers').getPublicUrl(path).data.publicUrl;
      const ex = covers.find(c => c.wave_id === w.id && c.product_id === pid);
      const { error } = ex ? await db.from('cover_tests').update({ photo }).eq('id', ex.id) : await db.from('cover_tests').insert({ wave_id: w.id, product_id: pid, photo, date_from: w.date_from });
      if (error) throw error;
      await load();
    } catch (e) { setErr(msg(e)); } finally { setBusy(''); }
  };
  const ctr = (a: string, b: string, pid?: string, m: string = mp) => {
    const t = fnTotal(funnel, r => (!pid || r.product_id === pid) && r.d >= a && r.d <= b && (!m || r.mp === m));
    return { v: t.adCtr, n: t.ad_views };
  };
  if (!waves) return <p className="mut">Загрузка…</p>;
  const zoomPhoto = zoom && covers.find(c => c.wave_id === zoom.w.id && c.product_id === zoom.pid)?.photo;
  const per = waves.map((w, i) => {
    // Конец стиля: своя дата «по», иначе день перед следующим стилем, иначе вчера
    const to1 = w.date_to ?? (waves[i + 1] ? addDays(waves[i + 1].date_from, -1) : yest);
    const to0 = to1 > yest ? yest : to1;
    return { w, to: to0 < w.date_from ? w.date_from : to0, future: w.date_from > yest };
  });
  const dlt = (v: number | null, p: number | null) => v != null && p ? <span className={v >= p ? 'pos' : 'neg'}> {(v >= p ? '+' : '') + Math.round((v - p) / p * 100)}%</span> : null;
  const stats = (x: typeof per[number], i: number, pid?: string) => {
    if (x.future) return <div className="ab-st mut">с {dm(x.w.date_from)}</div>;
    const all = ctr(x.w.date_from, x.to, pid), wb = ctr(x.w.date_from, x.to, pid, 'WB'), oz = ctr(x.w.date_from, x.to, pid, 'Ozon');
    const pv = i > 0 && !per[i - 1].future ? ctr(per[i - 1].w.date_from, per[i - 1].to, pid).v : null;
    return <div className="ab-st"><b>{pctOr(all.v, 1)}</b>{dlt(all.v, pv)}{all.n > 0 && all.n < 500 && <i className="ab-few">мало</i>}{!mp && <small>WB {pctOr(wb.v, 1)} · Oz {pctOr(oz.v, 1)}</small>}</div>;
  };

  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="seg">{([['', 'Все'], ['WB', 'WB'], ['Ozon', 'Ozon']] as const).map(([v, t]) => <button key={t} aria-pressed={mp === v} onClick={() => setMp(v)}>{t}</button>)}</div>
        {edit && <button className="cta" onClick={addWave}>+ Новый стиль</button>}
      </div>
      {!waves.length ? <div className="card empty"><p className="mut">Стилей пока нет.</p></div> : (
        <div className="tw"><table className="tbl ab-t">
          <thead><tr><th>Товар</th>{per.map(x => (
            <th key={x.w.id} className="ab-wh">
              {edit ? <input className="ab-name" defaultValue={x.w.name} onBlur={e => e.target.value && e.target.value !== x.w.name && patchWave(x.w.id, { name: e.target.value })} aria-label="Название стиля" /> : <b>{x.w.name}</b>}
              {edit ? <div className="ab-dates"><label>с<input type="date" value={x.w.date_from} onChange={e => e.target.value && patchWave(x.w.id, { date_from: e.target.value })} aria-label="С даты" /></label>
                <label>по<input type="date" value={x.w.date_to ?? ''} onChange={e => patchWave(x.w.id, { date_to: e.target.value || null })} aria-label="По дату" /></label></div> : <small>с {dm(x.w.date_from)}{x.w.date_to ? ' по ' + dm(x.w.date_to) : ''}</small>}
              <small>{x.future ? 'ещё не начался' : `${dm(x.w.date_from)}–${dm(x.to)}, ${days(x.w.date_from, x.to)} дн.`}{edit && <button className="link dark" onClick={() => removeWave(x.w)} aria-label="Удалить стиль"> ✕</button>}</small>
            </th>))}</tr></thead>
          <tbody>
            <tr className="ab-tot"><td><b>Все товары</b></td>{per.map((x, i) => <td key={x.w.id}>{stats(x, i)}</td>)}</tr>
            {products.map(p => (
              <tr key={p.id}><td>{name(p.id)}</td>{per.map((x, i) => {
                const c = covers.find(c => c.wave_id === x.w.id && c.product_id === p.id);
                return <td key={x.w.id}><div className="ab-cell">
                  <div className="ab-ph" tabIndex={edit ? 0 : -1} onPaste={e => { if (!edit) return; e.preventDefault(); upload(x.w, p.id, e.clipboardData.files[0]); }}
                    onClick={() => c?.photo && setZoom({ w: x.w, pid: p.id })}
                    onDoubleClick={e => { if (edit && !c?.photo && (e.target as HTMLElement).tagName !== 'INPUT') (e.currentTarget.querySelector('input') as HTMLInputElement)?.click(); }}
                    title={c?.photo ? 'Открыть крупно' : edit ? 'Кликни и нажми Ctrl+V. Двойной клик: выбрать файл' : undefined}>
                    {busy === x.w.id + p.id ? <span>…</span> : c?.photo ? <img src={c.photo} alt={'Обложка ' + name(p.id)} /> : <span>{edit ? <>Ctrl+V<br />или 2 клика</> : 'нет'}</span>}
                    {edit && <input type="file" accept="image/*" hidden onChange={e => upload(x.w, p.id, e.target.files?.[0])} />}
                  </div>{stats(x, i, p.id)}</div></td>;
              })}</tr>
            ))}
            <tr><td>Вывод</td>{per.map(x => <td key={x.w.id}>{edit ? <input className="ab-res" defaultValue={x.w.result ?? ''} placeholder="Вывод" onBlur={e => e.target.value !== (x.w.result ?? '') && patchWave(x.w.id, { result: e.target.value || null })} aria-label="Вывод" /> : x.w.result}</td>)}</tr>
          </tbody>
        </table></div>
      )}
      {zoom && zoomPhoto && (
        <dialog className="ab-zoom" ref={d => { if (d && !d.open) d.showModal(); }} onClose={() => setZoom(null)}
          onClick={e => e.detail < 2 && e.target === e.currentTarget && setZoom(null)}
          onPaste={e => { if (!edit) return; e.preventDefault(); upload(zoom.w, zoom.pid, e.clipboardData.files[0]); }}>
          <div className="ab-zoom-h"><b>{name(zoom.pid)}, {zoom.w.name}</b>
            {edit && <label className="ab-zoom-r">{busy ? 'Загрузка…' : 'Заменить фото'}<input type="file" accept="image/*" hidden onChange={e => upload(zoom.w, zoom.pid, e.target.files?.[0])} /></label>}
            <button className="link dark" onClick={() => setZoom(null)} aria-label="Закрыть">✕</button></div>
          <img src={zoomPhoto} alt={'Обложка ' + name(zoom.pid)} />
        </dialog>
      )}
      <p className="note">CTR рекламы = клики ÷ показы рекламы. {mp ? `Сейчас только ${mp}.` : 'Крупно общий по WB и Ozon, ниже отдельно.'} «Мало» значит меньше 500 показов, вывод может быть случайным.</p>
      {waves.length > 0 && (
        // Мини-таблица для скриншота: фото, общий CTR и даты; самый новый стиль подсвечен
        <div className="ab-mw"><table className="ab-m">
          <thead><tr><th>CTR обложек{mp && `, ${mp}`}</th>{per.map((x, i) => (
            <th key={x.w.id} className={i === per.length - 1 ? 'ab-new' : undefined}>
              <span title={x.w.name}>{x.w.name}</span>
              <small>{x.future ? (x.w.date_to ? `${dm(x.w.date_from)}–${dm(x.w.date_to)}` : `с ${dm(x.w.date_from)}`) : `${dm(x.w.date_from)}–${dm(x.to)}`}</small>
            </th>))}</tr></thead>
          <tbody>
            {[null, ...products].map(p => (
              <tr key={p?.id ?? 'all'}><td>{p ? p.name : <b>Все товары</b>}</td>{per.map((x, i) => {
                const photo = p && covers.find(c => c.wave_id === x.w.id && c.product_id === p.id)?.photo;
                const r = x.future ? null : ctr(x.w.date_from, x.to, p?.id);
                const pv = r && i > 0 ? ctr(per[i - 1].w.date_from, per[i - 1].to, p?.id).v : null;
                return <td key={x.w.id} className={i === per.length - 1 ? 'ab-new' : undefined}><div>
                  {p && (photo ? <img src={photo} alt={`${p.name}, ${x.w.name}`} /> : <i />)}
                  <span><b>{r ? pctOr(r.v, 1) : '—'}</b>{r && (r.n > 0 && r.n < 500 ? <small className="mut">мало</small> : dlt(r.v, pv))}</span>
                </div></td>;
              })}</tr>
            ))}
          </tbody>
        </table></div>
      )}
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
