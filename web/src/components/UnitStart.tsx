import { useState } from 'react';
import { rub } from '../reports';
import { calc, type Row } from '../pages/Unit';

// Ozon, тариф «Стартовый»: комиссия от предельной цены в кабинете. Прежняя юнитка (51%) остается на своей вкладке.
// Цены из раздела Ozon «Цены на товары» 28.12.2026. Логистика на штуку: факт декабря по начислениям Ozon.
// was: предельная цена до тарифа, восстановлена из декабрьских начислений.
type P = { price: number; site: number; log: number; was?: number };
const P0: Record<string, P> = {
  'Коллаген': { price: 1508, site: 1149, log: 149, was: 2565 },
  'Хлорофилл': { price: 1430, site: 1049, log: 203, was: 2410 },
  'Инозитол': { price: 1471, site: 1100, log: 131, was: 2539 },
  'Магний': { price: 1481, site: 1099, log: 105, was: 2559 },
  'Пиколинат хрома': { price: 1197, site: 1149, log: 134 },
  'Набор She': { price: 3948, site: 3699, log: 205, was: 7000 },
  'Мультивитамины': { price: 1505, site: 1149, log: 127, was: 2637 },
  'Пробиотик': { price: 1533, site: 1472, log: 134 }
};
const ACQ = 0.0159;  // эквайринг, доля от выплаты, факт декабря
const STAR = 0.0311; // «Звездные товары», доля от выплаты, факт декабря
const SUPPLY = 57;   // поставка на склад Ozon, ₽ на штуку, среднее за сентябрь – декабрь
const OLD = 0.51;    // комиссия до тарифа
const KEY = 'soww-unit-start';

type Edits = { comm?: number; drr?: number; price: Record<string, number> };
const read = (): Edits => { try { const e = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...e, price: e.price ?? {} }; } catch { return { price: {} }; } };
const toNum = (s: string) => { const n = Number(s.replace(/[^\d.,]/g, '').replace(',', '.')); return s.trim() && Number.isFinite(n) && n > 0 ? n : undefined; };
const pc = (n: number | null, d = 1) => n == null || !Number.isFinite(n) ? '—' : (n * 100).toFixed(d).replace('.', ',') + '%';
const sign = (n: number) => (n > 0 ? '+' : '') + rub(n);
const enter = (ev: React.KeyboardEvent) => { if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur(); };

export default function UnitStart({ list, tax, target, view }: { list: Row[]; tax: number; target: number; view: 'calc' | 'cmp' }) {
  const [e, setE] = useState<Edits>(read);
  const save = (n: Edits) => { setE(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* хранилище недоступно */ } };
  const comm = e.comm ?? 0.15, drr = e.drr ?? 0.15;
  // Эквайринг и «Звездные» считаются от выплаты, поэтому доля от цены зависит от комиссии
  const make = (o: Row, p: P, price: number, k: number): Row => ({ name: o.name, mp: 'Ozon', price, cost: o.cost, comm: k, acq: (1 - k) * ACQ, other: (1 - k) * STAR, log: p.log + SUPPLY, drr });
  const rows = list.filter(r => r.mp === 'Ozon' && P0[r.name]).map(o => {
    const p = P0[o.name], price = e.price[o.name] ?? p.price;
    const row = make(o, p, price, comm);
    // Та же реклама в рублях, те же расходы, меняются только комиссия и цена
    const same = p.was ? make(o, p, p.was, OLD) : null;
    const before = same ? calc({ ...same, drr: drr * price / p.was! }, tax, target).profit : null;
    return { o, p, row, c: calc(row, tax, target), old: calc(o, tax, target), before };
  });
  const changed = e.comm != null || e.drr != null || Object.keys(e.price).length > 0;
  const setPrice = (n: string, v: string) => { const x = toNum(v), price = { ...e.price }; if (x == null || x === P0[n].price) delete price[n]; else price[n] = x; save({ ...e, price }); };
  const setPart = (f: 'comm' | 'drr', v: string) => { const x = toNum(v); save({ ...e, [f]: x == null || x === 15 ? undefined : x / 100 }); };

  return (
    <>
      <div className="row">
        <label className="note">Комиссия Ozon <input className={'u-in sm' + (e.comm != null ? ' u-ch' : '')} key={'c' + comm} defaultValue={pc(comm, 0)} onBlur={ev => setPart('comm', ev.target.value)} onKeyDown={enter} /></label>
        <label className="note">ДРР <input className={'u-in sm' + (e.drr != null ? ' u-ch' : '')} key={'d' + drr} defaultValue={pc(drr, 0)} onBlur={ev => setPart('drr', ev.target.value)} onKeyDown={enter} /></label>
        {changed && <button onClick={() => save({ price: {} })}>Вернуть исходные</button>}
      </div>
      {view === 'calc' ? <>
        <div className="tw"><table className="tbl unit">
          <thead><tr><th>Товар</th><th className="num">Цена в кабинете</th><th className="num">Прибыль на шт</th><th className="num">Маржа</th><th className="num">Цена без убытка</th><th className="num">Цена под {pc(target, 0)}</th><th className="num">ДРР в ноль</th><th className="num">Ozon платит</th><th className="num">Себест.</th><th className="num">Логистика и поставка</th><th className="num">Эквайринг, «Звёздные»</th><th className="num">Реклама</th><th className="num">Налог</th><th className="num">На сайте 28.12</th></tr></thead>
          <tbody>{rows.map(({ p, row: r, c }) => (
            <tr key={r.name} className={c.profit < 0 ? 'u-neg' : ''}>
              <td>{r.name}</td>
              <td className="num"><input className={'u-in' + (e.price[r.name] != null ? ' u-ch' : '')} key={'p' + r.price} defaultValue={Math.round(r.price)} inputMode="numeric" onBlur={ev => setPrice(r.name, ev.target.value)} onKeyDown={enter} aria-label={'Цена ' + r.name} /></td>
              <td className={'num b ' + (c.profit < 0 ? 'neg' : 'pos')}>{rub(c.profit)}</td>
              <td className={'num ' + ((c.margin ?? 0) < target ? 'neg' : 'pos')}>{pc(c.margin)}</td>
              <td className="num">{c.breakeven ? rub(c.breakeven) : '—'}</td>
              <td className="num">{c.targetPrice ? rub(c.targetPrice) : 'недостижимо'}</td>
              <td className="num">{pc(c.marginPre)}</td>
              <td className="num">{rub(r.price * (1 - r.comm))}</td>
              <td className="num">{rub(r.cost)}</td>
              <td className="num">{rub(r.log)}</td>
              <td className="num">{rub(r.price * (r.acq + r.other))}</td>
              <td className="num">{rub(c.ads)}</td>
              <td className="num">{rub(c.taxRub)}</td>
              <td className="num">{rub(p.site)}</td>
            </tr>))}</tbody>
        </table></div>
        <p className="note">Цена в кабинете без скидки Ozon. Ozon платит цену минус комиссию, скидку покупателю сверх этого он возвращает. Себестоимость из прежней юнитки, расходы по факту декабря. Подписки Ozon в расчет не входят. Цена, комиссия и ДРР меняются только здесь, в кабинет Ozon ничего не отправляется.</p>
      </> : <>
        <div className="tw"><table className="tbl unit">
          <thead><tr><th>Товар</th><th className="num">Цена, было</th><th className="num">Цена, стало</th><th className="num">Прибыль, было</th><th className="num">Прибыль, стало</th><th className="num">Разница</th><th className="num">Маржа, было</th><th className="num">Маржа, стало</th><th className="num">Без убытка, было</th><th className="num">Без убытка, стало</th><th className="num">Под {pc(target, 0)}, было</th><th className="num">Под {pc(target, 0)}, стало</th><th className="num">Эффект самого тарифа</th></tr></thead>
          <tbody>{rows.map(({ o, row: r, c, old, before }) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className="num">{rub(o.price)}</td><td className="num">{rub(r.price)}</td>
              <td className={'num ' + (old.profit < 0 ? 'neg' : '')}>{rub(old.profit)}</td><td className={'num ' + (c.profit < 0 ? 'neg' : '')}>{rub(c.profit)}</td>
              <td className={'num b ' + (c.profit < old.profit ? 'neg' : 'pos')}>{sign(c.profit - old.profit)}</td>
              <td className="num">{pc(old.margin)}</td><td className={'num ' + ((c.margin ?? 0) < target ? 'neg' : 'pos')}>{pc(c.margin)}</td>
              <td className="num">{old.breakeven ? rub(old.breakeven) : '—'}</td><td className="num">{c.breakeven ? rub(c.breakeven) : '—'}</td>
              <td className="num">{old.targetPrice ? rub(old.targetPrice) : 'недостижимо'}</td><td className="num">{c.targetPrice ? rub(c.targetPrice) : 'недостижимо'}</td>
              <td className={'num b ' + (before == null ? '' : c.profit < before ? 'neg' : 'pos')}>{before == null ? 'нет данных' : sign(c.profit - before)}</td>
            </tr>))}</tbody>
        </table></div>
        <p className="note">Было: прежняя юнитка с комиссией 51%, цены как в таблице. Стало: тариф «Стартовый». Эффект самого тарифа: сколько меняется на штуке, если расходы и реклама в рублях одинаковые, а меняются только комиссия и предельная цена, которую Ozon пересчитал при подключении.</p>
      </>}
    </>
  );
}
