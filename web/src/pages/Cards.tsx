import { useEffect, useState } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';
import { addDays, fnTotal, int, loadFunnel, loadProducts, mskToday, pctOr, type Fn, type Product } from '../reports';
import { Legend, LineChart, type Bucket } from '../components/Charts';

// Позиции в поиске (ручной ввод) и A/B тесты обложек с фото и сравнением периодов по воронке WB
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
        ? <AB tests={tests} products={products} funnel={funnel} edit={edit} name={name} reload={load} setErr={setErr} />
        : <Positions pos={pos} products={products} edit={edit} name={name} reload={load} setErr={setErr} today={today} />}
    </>
  );
}

function AB({ tests, products, funnel, edit, name, reload, setErr }: { tests: Test[]; products: Product[]; funnel: Fn[]; edit: boolean; name: (id: string) => string; reload: () => Promise<void>; setErr: (s: string) => void }) {
  const today = mskToday();
  const blank = { product_id: products[0]?.id ?? '', title: '', a_from: addDays(today, -14), a_to: addDays(today, -8), b_from: addDays(today, -7), b_to: addDays(today, -1), note: '' };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [files, setFiles] = useState<{ a?: File; b?: File }>({});
  const [busy, setBusy] = useState(false);

  const upload = async (file: File | undefined, tag: string) => {
    if (!file) return null;
    const path = `${f.product_id}/${Date.now()}-${tag}.${(file.name.split('.').pop() || 'jpg').toLowerCase()}`;
    const { error } = await db.storage.from('covers').upload(path, file, { upsert: true, contentType: file.type });
    if (error) throw error;
    return db.storage.from('covers').getPublicUrl(path).data.publicUrl;
  };
  const save = async () => {
    if (!f.product_id) return setErr('Выбери товар');
    if (f.a_from > f.a_to || f.b_from > f.b_to) return setErr('Проверь даты периодов');
    setBusy(true); setErr('');
    try {
      const [a, b] = await Promise.all([upload(files.a, 'A'), upload(files.b, 'B')]);
      const { error } = await db.from('ab_tests').insert({ ...f, title: f.title || null, note: f.note || null, a_photo: a, b_photo: b });
      if (error) throw error;
      setOpen(false); setF(blank); setFiles({}); await reload();
    } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const remove = async (id: number) => {
    if (!confirm('Удалить тест? Фото останутся в хранилище.')) return;
    const { error } = await db.from('ab_tests').delete().eq('id', id);
    if (error) return setErr(msg(error));
    await reload();
  };

  const stat = (pid: string, a: string, b: string) => {
    const t = fnTotal(funnel, r => r.mp === 'WB' && r.product_id === pid && r.d >= a && r.d <= b);
    const n = days(a, b);
    return { clicksDay: t.clicks / n, ordersDay: t.wbOrders / n, toCart: t.toCart, toOrder: t.toOrder, adCtr: t.adCtr, adViews: t.ad_views };
  };

  return (
    <>
      <p className="mut">Ставишь обложку A на один период и обложку B на другой. CRM сравнивает периоды по воронке WB: CTR рекламы показывает, как обложка цепляет в выдаче, переходы и конверсии показывают, как она продает. Сравнивай периоды одинаковой длины и без больших изменений цены и рекламы.</p>
      {edit && !open && <button className="cta" onClick={() => setOpen(true)}>+ Новый тест</button>}
      {open && (
        <div className="card ab-form">
          <div className="ab-grid">
            <label>Товар<select value={f.product_id} onChange={e => setF({ ...f, product_id: e.target.value })}>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Название теста<input value={f.title} placeholder="Например, зеленый фон против белого" onChange={e => setF({ ...f, title: e.target.value })} /></label>
          </div>
          <div className="ab-grid">
            <fieldset><legend>Обложка A</legend>
              <div className="row"><input type="date" value={f.a_from} onChange={e => setF({ ...f, a_from: e.target.value })} aria-label="A с" /><input type="date" value={f.a_to} onChange={e => setF({ ...f, a_to: e.target.value })} aria-label="A по" /></div>
              <input type="file" accept="image/*" onChange={e => setFiles({ ...files, a: e.target.files?.[0] })} />
              {files.a && <img className="ab-prev" src={URL.createObjectURL(files.a)} alt="Обложка A" />}
            </fieldset>
            <fieldset><legend>Обложка B</legend>
              <div className="row"><input type="date" value={f.b_from} onChange={e => setF({ ...f, b_from: e.target.value })} aria-label="B с" /><input type="date" value={f.b_to} onChange={e => setF({ ...f, b_to: e.target.value })} aria-label="B по" /></div>
              <input type="file" accept="image/*" onChange={e => setFiles({ ...files, b: e.target.files?.[0] })} />
              {files.b && <img className="ab-prev" src={URL.createObjectURL(files.b)} alt="Обложка B" />}
            </fieldset>
          </div>
          <label>Заметка<input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
          <div className="row"><button className="cta" disabled={busy} onClick={save}>{busy ? 'Сохраняю…' : 'Сохранить тест'}</button><button onClick={() => { setOpen(false); setFiles({}); }}>Отмена</button></div>
        </div>
      )}
      {!tests.length && !open && <div className="card empty"><p className="mut">Тестов пока нет.</p></div>}
      <div className="ab-list">
        {tests.map(t => {
          const A = stat(t.product_id, t.a_from, t.a_to), B = stat(t.product_id, t.b_from, t.b_to);
          const rows: [string, number | null, number | null, (n: number | null) => string][] = [
            ['CTR рекламы', A.adCtr, B.adCtr, n => pctOr(n, 1)],
            ['Переходы в день', A.clicksDay, B.clicksDay, n => (n == null ? '—' : int(n))],
            ['Конверсия в корзину', A.toCart, B.toCart, n => pctOr(n, 1)],
            ['Конверсия в заказ', A.toOrder, B.toOrder, n => pctOr(n, 1)],
            ['Заказы в день', A.ordersDay, B.ordersDay, n => (n == null ? '—' : String(Math.round(n * 10) / 10).replace('.', ','))]
          ];
          const score = rows.reduce((s, [, a, b]) => s + (a != null && b != null && a !== b ? (b > a ? 1 : -1) : 0), 0);
          const running = t.b_to >= today;
          return (
            <div key={t.id} className="card ab-card">
              <div className="row between"><div><b>{name(t.product_id)}</b>{t.title && <span className="mut"> · {t.title}</span>}</div>
                <div className="row">{running ? <span className="badge">идет</span> : <span className={'badge ' + (score > 0 ? 'win' : score < 0 ? 'lose' : '')}>{score > 0 ? 'B лучше' : score < 0 ? 'A лучше' : 'без разницы'}</span>}{edit && <button className="link dark" onClick={() => remove(t.id)}>Удалить</button>}</div></div>
              <div className="ab-pics">
                {(['a', 'b'] as const).map(k => (
                  <figure key={k}>{(k === 'a' ? t.a_photo : t.b_photo) ? <img src={(k === 'a' ? t.a_photo : t.b_photo)!} alt={'Обложка ' + k.toUpperCase()} /> : <div className="ab-none">нет фото</div>}
                    <figcaption><b>{k.toUpperCase()}</b> {dm(k === 'a' ? t.a_from : t.b_from)}–{dm(k === 'a' ? t.a_to : t.b_to)}</figcaption></figure>
                ))}
              </div>
              <table className="tbl ab-tbl"><thead><tr><th></th><th className="num">A</th><th className="num">B</th><th className="num">B к A</th></tr></thead>
                <tbody>{rows.map(([l, a, b, fm]) => {
                  const d = a != null && b != null && a ? (b - a) / a : null;
                  return <tr key={l}><td>{l}</td><td className={'num' + (a != null && b != null && a > b ? ' b' : '')}>{fm(a)}</td><td className={'num' + (a != null && b != null && b > a ? ' b' : '')}>{fm(b)}</td>
                    <td className={'num ' + (d == null ? '' : d > 0 ? 'pos' : d < 0 ? 'neg' : '')}>{d == null ? '—' : (d > 0 ? '+' : '') + Math.round(d * 100) + '%'}</td></tr>;
                })}</tbody></table>
              {t.note && <p className="note">{t.note}</p>}
              {A.adViews < 500 || B.adViews < 500 ? <p className="note">Мало показов рекламы (меньше 500 в одном из периодов), вывод может быть случайным.</p> : null}
            </div>
          );
        })}
      </div>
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
