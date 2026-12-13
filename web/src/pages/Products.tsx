import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';

interface Product { id: string; name: string; cost: number; wb_nm_id: number | null; ozon_sku: number | null; is_active: boolean }
type Form = { id: string; name: string; cost: string; wb_nm_id: string; ozon_sku: string; is_active: boolean };

const empty: Form = { id: '', name: '', cost: '', wb_nm_id: '', ozon_sku: '', is_active: true };
const toForm = (p: Product): Form => ({ id: p.id, name: p.name, cost: String(p.cost).replace('.', ','), wb_nm_id: p.wb_nm_id ? String(p.wb_nm_id) : '', ozon_sku: p.ozon_sku ? String(p.ozon_sku) : '', is_active: p.is_active });
const num = (s: string) => { const n = Number(s.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

export default function Products() {
  const { level } = useSession();
  const editable = level('ref') === 'edit';
  const [list, setList] = useState<Product[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await db.from('products').select('*').order('is_active', { ascending: false }).order('name');
    if (error) throw error;
    setList((data ?? []) as Product[]);
  }, []);
  useEffect(() => { load().catch(e => setErr(msg(e))); }, [load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setErr('');
    const id = form.id.trim().toLowerCase();
    const cost = num(form.cost || '0');
    if (!/^[a-z0-9_-]+$/.test(id)) return setErr('Артикул латиницей без пробелов, например collagen');
    if (Number.isNaN(cost)) return setErr('Себестоимость должна быть числом');
    const row = {
      id, name: form.name.trim(), cost,
      wb_nm_id: form.wb_nm_id.trim() ? Number(form.wb_nm_id.trim()) : null,
      ozon_sku: form.ozon_sku.trim() ? Number(form.ozon_sku.trim()) : null,
      is_active: form.is_active
    };
    setBusy(true);
    const { error } = isNew ? await db.from('products').insert(row) : await db.from('products').update(row).eq('id', id);
    setBusy(false);
    if (error) return setErr(/duplicate/i.test(error.message) ? 'Такой артикул уже есть' : msg(error));
    setForm(null);
    load().catch(e2 => setErr(msg(e2)));
  };

  const f = (k: keyof Form, label: string, props: Record<string, unknown> = {}) => (
    <label>{label}<input value={String(form?.[k] ?? '')} onChange={e => setForm(v => v && { ...v, [k]: e.target.value })} {...props} /></label>
  );

  return (
    <>
      <div className="head">
        <h2>Справочник товаров</h2>
        {editable && !form && <button className="cta" onClick={() => { setForm(empty); setIsNew(true); setErr(''); }}>+ Добавить товар</button>}
      </div>
      <p className="mut">По артикулам WB и Ozon заказы, остатки и реклама сводятся в один товар. Себестоимость идет в P&L и стоимость товара блогерам.</p>
      {err && <p className="err">{err}</p>}
      {form && (
        <form className="card pf" onSubmit={save}>
          <h4>{isNew ? 'Новый товар' : form.name}</h4>
          <div className="grid3">
            {f('id', 'Артикул (латиницей)', { required: true, disabled: !isNew, placeholder: 'collagen' })}
            {f('name', 'Название', { required: true, placeholder: 'Коллаген' })}
            {f('cost', 'Себестоимость, ₽', { inputMode: 'decimal', placeholder: '383,33' })}
            {f('wb_nm_id', 'Артикул WB (nmID)', { inputMode: 'numeric' })}
            {f('ozon_sku', 'SKU Ozon', { inputMode: 'numeric' })}
          </div>
          <label className="chk"><input type="checkbox" checked={form.is_active} onChange={e => setForm(v => v && { ...v, is_active: e.target.checked })} /> Товар в продаже</label>
          <div className="row">
            <button className="cta" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
            <button type="button" onClick={() => setForm(null)}>Отмена</button>
          </div>
        </form>
      )}
      <div className="tw">
        <table className="tbl">
          <thead><tr><th>Артикул</th><th>Товар</th><th className="num">Себестоимость</th><th>WB</th><th>Ozon</th><th></th></tr></thead>
          <tbody>
            {list.map(p => (
              <tr key={p.id} className={p.is_active ? '' : 'dim'}>
                <td>{p.id}</td><td>{p.name}{p.is_active ? '' : ' (снят)'}</td>
                <td className="num">{Number(p.cost).toLocaleString('ru-RU', { minimumFractionDigits: 2 })} ₽</td>
                <td>{p.wb_nm_id ?? ''}</td><td>{p.ozon_sku ?? ''}</td>
                <td>{editable && <button className="link" onClick={() => { setForm(toForm(p)); setIsNew(false); setErr(''); window.scrollTo(0, 0); }}>Изменить</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
