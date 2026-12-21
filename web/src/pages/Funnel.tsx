import SelfNote from '../components/SelfNote';
import { useEffect, useState } from 'react';
import { msg } from '../db';
import { LineChart, Legend, type Bucket } from '../components/Charts';
import { addDays, fnTotal, int, loadFunnel, loadProducts, loadSales, mskToday, pctOr, rub, total, type Fn, type Product, type Sale } from '../reports';

// Воронка WB и Ozon по товарам: переходы, корзины, заказы, выкупы и реклама за период и сравнение с предыдущим таким же периодом.
// Переходы и корзины есть только у WB: Ozon отдает их по API лишь с подпиской Premium. У Ozon считаем показы и клики рекламы, заказы и выкупы.
export default function Funnel() {
  const today = mskToday();
  const end = addDays(today, -1);
  const [days, setDays] = useState(7);
  const [prod, setProd] = useState('all');
  const [mp, setMp] = useState<'all' | 'WB' | 'Ozon'>('all');
  const [funnel, setFunnel] = useState<Fn[] | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState('');
  const from = addDays(end, -days + 1);
  const pFrom = addDays(from, -days); const pTo = addDays(from, -1);

  useEffect(() => {
    setFunnel(null);
    Promise.all([loadFunnel(pFrom, end), loadSales(pFrom, end), loadProducts()])
      .then(([f, s, p]) => { setFunnel(f); setSales(s); setProducts(p); })
      .catch(e => setErr(msg(e)));
  }, [pFrom, end]);

  const head = (<>
    <div className="head">
      <h2>Воронка</h2>
      <div className="row">
        <div className="seg">{([['all', 'WB + Ozon'], ['WB', 'WB'], ['Ozon', 'Ozon']] as const).map(([v, t]) => <button key={v} aria-pressed={mp === v} onClick={() => setMp(v)}>{t}</button>)}</div>
        <div className="seg">{[7, 14, 30].map(v => <button key={v} aria-pressed={days === v} onClick={() => setDays(v)}>{v} дн.</button>)}</div>
        <select value={prod} onChange={e => setProd(e.target.value)} aria-label="Товар"><option value="all">Все товары</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </div>
    </div>
    <SelfNote from={from} to={end} mp={mp} product={prod} />
  </>);
  if (err) return <>{head}<p className="err">{err}</p></>;
  if (!funnel) return <>{head}<p className="mut">Загрузка…</p></>;

  const okMp = (m: string) => mp === 'all' || m === mp;
  const wb = (a: string, b: string, id?: string) => {
    const okS = (r: Sale) => okMp(r.mp) && r.d >= a && r.d <= b && (!id || r.product_id === id);
    const s = total(sales, okS);
    const wbCancels = total(sales, r => okS(r) && r.mp === 'WB').cancelled;
    const f = fnTotal(funnel, r => okMp(r.mp) && r.d >= a && r.d <= b && (!id || r.product_id === id), mp === 'Ozon' ? null : wbCancels);
    // Заказы: в режиме WB как в кабинете WB (воронка), иначе по заказам обеих площадок; выкупы WB считаем % по формуле WB
    const ord = mp === 'WB' ? f.wbOrders : s.qty;
    const adCr = f.ad_clicks ? ord / f.ad_clicks : null;
    return { ...f, ord, adCr, amount: s.amount, drr: s.amount && f.ad_spend ? f.ad_spend / s.amount : null };
  };
  const ids = prod === 'all' ? products.map(p => p.id) : [prod];
  const name = (id: string) => products.find(p => p.id === id)?.name ?? id;
  const cur = wb(from, end, prod === 'all' ? undefined : prod);
  const prev = wb(pFrom, pTo, prod === 'all' ? undefined : prod);
  const dm = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7);

  type Step = { t: string; v: number; p: number; c?: number | null; pc?: number | null };
  const steps: Step[] = mp === 'Ozon' ? [
    { t: 'Показы рекламы', v: cur.ad_views, p: prev.ad_views },
    { t: 'Клики по рекламе', v: cur.ad_clicks, p: prev.ad_clicks, c: cur.adCtr, pc: prev.adCtr },
    { t: 'Заказали', v: cur.ord, p: prev.ord, c: cur.adCr, pc: prev.adCr },
    { t: 'Выкупили', v: cur.buyouts, p: prev.buyouts }
  ] : [
    { t: mp === 'all' ? 'Переходы в карточку (WB)' : 'Переходы в карточку', v: cur.clicks, p: prev.clicks },
    { t: mp === 'all' ? 'Положили в корзину (WB)' : 'Положили в корзину', v: cur.carts, p: prev.carts, c: cur.toCart, pc: prev.toCart },
    { t: mp === 'all' ? 'Заказали, WB + Ozon' : 'Заказали', v: cur.ord, p: prev.ord, c: cur.toOrder, pc: prev.toOrder },
    { t: 'Выкупили', v: cur.buyouts, p: prev.buyouts, c: cur.buyoutRate, pc: prev.buyoutRate }
  ];
  const top = Math.max(...steps.map(s => s.v), 1);
  const both = mp === 'all' ? { wb: total(sales, r => r.mp === 'WB' && r.d >= from && r.d <= end && (prod === 'all' || r.product_id === prod)), oz: total(sales, r => r.mp === 'Ozon' && r.d >= from && r.d <= end && (prod === 'all' || r.product_id === prod)) } : null;
  const pid = prod === 'all' ? undefined : prod;
  const dayB: Bucket[] = Array.from({ length: days }, (_, i) => addDays(from, i)).map(d => ({ from: d, to: d, label: dm(d) }));
  const daily = dayB.map(b => wb(b.from, b.to, pid));
  const cntS = [
    { id: 'c', name: 'Переходы', color: '#3b82f6', vals: daily.map(x => x.clicks || null) },
    { id: 'k', name: 'Корзины', color: '#f59e0b', vals: daily.map(x => x.carts || null) },
    { id: 'o', name: 'Заказы', color: '#00a86b', vals: daily.map(x => x.ord || null) },
    { id: 'b', name: 'Выкупы', color: '#8b5cf6', vals: daily.map(x => x.buyouts || null) }
  ];
  const cvS = [
    { id: 'tc', name: 'В корзину', color: '#f59e0b', vals: daily.map(x => x.toCart) },
    { id: 'to', name: 'В заказ', color: '#00a86b', vals: daily.map(x => x.toOrder) },
    { id: 'ctr', name: 'CTR рекламы', color: '#ef4444', vals: daily.map(x => x.adCtr) }
  ];

  return (
    <>
      {head}
      <p className="mut">{dm(from)}–{dm(end)}, сравнение с {dm(pFrom)}–{dm(pTo)}</p>
      {mp !== 'WB' && <p className="note">У Ozon нет переходов и корзин: Ozon отдает их по API только с подпиской Premium. Поэтому {mp === 'Ozon' ? 'воронка Ozon начинается с показов рекламы' : 'переходы, корзины и конверсии считаются по WB, а заказы и реклама по обеим площадкам'}.</p>}
      <div className="card fun">
        {steps.map(s => (
          <div key={s.t} className="fun-row">
            <div className="fun-lbl"><b>{int(s.v)}</b><small>{s.t}</small><D a={s.v} b={s.p} /></div>
            <div className="fun-bar"><i style={{ width: Math.max(s.v / top * 100, s.v ? 1.5 : 0) + '%' }} /></div>
            <div className="fun-cv">{s.c !== undefined ? <><b>{pctOr(s.c ?? null, 1)}</b><small>было {pctOr(s.pc ?? null, 1)}</small></> : null}</div>
          </div>
        ))}
      </div>

      <div className="tiles">
        <div className="tile"><small>Заказы{mp === 'all' ? '' : ' ' + mp}, ₽</small><b>{rub(cur.amount)}</b><D a={cur.amount} b={prev.amount} />{both && <small>WB {rub(both.wb.amount)} · Ozon {rub(both.oz.amount)}</small>}</div>
        <div className="tile"><small>Расход на рекламу{mp === 'all' ? '' : ' ' + mp}</small><b>{rub(cur.ad_spend)}</b><D a={cur.ad_spend} b={prev.ad_spend} inv /></div>
        <div className="tile"><small>ДРР{mp === 'all' ? '' : ' ' + mp}</small><b>{pctOr(cur.drr, 1)}</b><small>было {pctOr(prev.drr, 1)}</small></div>
        <div className="tile"><small>CTR рекламы</small><b>{pctOr(cur.adCtr, 1)}</b><small>было {pctOr(prev.adCtr, 1)}</small></div>
      </div>

      <div className="ab-grid">
        <div className="card chart-card">
          <h4>Переходы и корзины по дням</h4>
          <LineChart buckets={dayB} series={cntS.slice(0, 2)} fmt={int} height={300} />
          <Legend series={cntS.slice(0, 2)} />
        </div>
        <div className="card chart-card">
          <h4>Заказы и выкупы по дням</h4>
          <LineChart buckets={dayB} series={cntS.slice(2)} fmt={int} height={300} />
          <Legend series={cntS.slice(2)} />
        </div>
      </div>
      <div className="card chart-card">
        <h4>Конверсии и CTR рекламы по дням</h4>
        <LineChart buckets={dayB} series={cvS} fmt={n => pctOr(n, 1)} />
        <Legend series={cvS} />
      </div>

      <h4 className="sec">По товарам</h4>
      <div className="tw"><table className="tbl">
        <thead><tr><th>Товар</th><th className="num">Переходы</th><th className="num">Корзины</th><th className="num">В корзину</th><th className="num">Заказы</th><th className="num">В заказ</th><th className="num">Выкупы</th><th className="num">% выкупа</th><th className="num">Заказы, ₽</th><th className="num">Реклама</th><th className="num">ДРР</th><th className="num">CTR рекл.</th></tr></thead>
        <tbody>
          {ids.map(id => ({ id, c: wb(from, end, id), p: wb(pFrom, pTo, id) })).sort((a, b) => b.c.amount - a.c.amount).map(({ id, c, p }) => (
            <tr key={id}>
              <td>{name(id)}</td>
              <td className="num">{int(c.clicks)} <D a={c.clicks} b={p.clicks} /></td>
              <td className="num">{int(c.carts)}</td>
              <td className="num">{pctOr(c.toCart, 1)}</td>
              <td className="num">{int(c.ord)} <D a={c.ord} b={p.ord} /></td>
              <td className="num">{pctOr(c.toOrder, 1)}</td>
              <td className="num">{int(c.buyouts)}</td>
              <td className="num">{pctOr(c.buyoutRate)}</td>
              <td className="num b">{rub(c.amount)}</td>
              <td className="num">{c.ad_spend ? rub(c.ad_spend) : '—'}</td>
              <td className="num">{pctOr(c.drr, 1)}</td>
              <td className="num">{pctOr(c.adCtr, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <h4 className="sec">По дням{prod !== 'all' ? `: ${name(prod)}` : ''}</h4>
      <div className="tw"><table className="tbl">
        <thead><tr><th>День</th><th className="num">Переходы</th><th className="num">Корзины</th><th className="num">В корзину</th><th className="num">Заказы</th><th className="num">В заказ</th><th className="num">Выкупы</th><th className="num">% выкупа</th><th className="num">Реклама</th><th className="num">CTR рекл.</th></tr></thead>
        <tbody>
          {Array.from({ length: days }, (_, i) => addDays(end, -i)).map(d => {
            const c = wb(d, d, prod === 'all' ? undefined : prod);
            return <tr key={d}><td>{new Date(d + 'T00:00:00Z').toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', weekday: 'short', timeZone: 'UTC' })}</td>
              <td className="num">{c.clicks ? int(c.clicks) : '—'}</td><td className="num">{c.carts ? int(c.carts) : '—'}</td><td className="num">{pctOr(c.toCart, 1)}</td>
              <td className="num">{int(c.ord)}</td><td className="num">{pctOr(c.toOrder, 1)}</td>
              <td className="num">{c.buyouts ? int(c.buyouts) : '—'}</td><td className="num">{pctOr(c.buyoutRate)}</td>
              <td className="num">{c.ad_spend ? rub(c.ad_spend) : '—'}</td><td className="num">{pctOr(c.adCtr, 1)}</td></tr>;
          })}
        </tbody>
      </table></div>
      <p className="note">Переходы, корзины и конверсии только по WB. Формулы как в кабинете WB: в корзину = корзины ÷ переходы, в заказ = заказы ÷ корзины, % выкупа = выкупы ÷ (выкупы + отмены). Выкупы считаются на дату заказа и догружаются до двух недель, поэтому за последние дни они неполные.</p>
    </>
  );
}

// Изменение к прошлому периоду. inv: рост это плохо (расходы)
function D({ a, b, inv }: { a: number; b: number; inv?: boolean }) {
  if (!a && !b) return null;
  const p = b ? Math.round((a - b) / b * 100) : 100;
  const good = inv ? p < 0 : p > 0;
  return <em className={'dl ' + (p === 0 ? '' : good ? 'pos' : 'neg')}>{p > 0 ? '+' : ''}{p}%</em>;
}
