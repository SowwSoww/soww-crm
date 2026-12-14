import { useCallback, useEffect, useState } from 'react';
import { db, msg, syncFn } from '../db';
import { useSession } from '../session';

interface Row { service: string; last4: string | null; status: 'off' | 'ok' | 'err'; checked_at: string | null; error: string | null }

const SERVICES: { id: string; name: string; hint: string; fields: [string, string][] }[] = [
  { id: 'wb', name: 'Wildberries', hint: 'Кабинет WB, Настройки, Доступ к API. Тип «Только на чтение».', fields: [['token', 'Токен']] },
  { id: 'ozon_seller', name: 'Ozon Seller', hint: 'Кабинет Ozon, Настройки, API ключи.', fields: [['client_id', 'Client ID'], ['api_key', 'API key']] },
  { id: 'ozon_perf', name: 'Ozon реклама', hint: 'performance.ozon.ru, Настройки, API.', fields: [['client_id', 'client_id'], ['client_secret', 'client_secret']] }
];
const STATUS = { off: 'не подключен', ok: 'работает', err: 'ошибка' };

export default function Connections() {
  const { level } = useSession();
  const editable = level('api') === 'edit';
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [probe, setProbe] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await db.from('integrations').select('*');
    if (error) throw error;
    setRows(Object.fromEntries((data ?? []).map(r => [r.service, r as Row])));
  }, []);
  useEffect(() => { load().catch(e => setNote({ id: '', ok: false, text: msg(e) })); }, [load]);

  const act = async (id: string, body: Record<string, unknown>, okText: string) => {
    setBusy(id); setNote(null);
    try {
      await syncFn({ service: id, ...body });
      setNote({ id, ok: true, text: okText });
      setOpen(null); setVals({});
    } catch (e) {
      setNote({ id, ok: false, text: msg(e) });
    } finally {
      setBusy(''); load().catch(() => {});
    }
  };

  return (
    <>
      <div className="head"><h2>Подключения</h2></div>
      <p className="mut">Ключи хранятся зашифрованными на сервере. После сохранения их не видно никому, даже владельцу.</p>
      {note && !note.id && <p className="err">{note.text}</p>}
      <div className="conn">
        {SERVICES.map(s => {
          const r = rows[s.id];
          const st = r?.status ?? 'off';
          return (
            <div className="card" key={s.id}>
              <div className="row between">
                <h4>{s.name}</h4>
                <span className={'pill ' + st}>{STATUS[st]}</span>
              </div>
              {r?.last4 && <p className="note">Ключ …{r.last4}{r.checked_at ? `, проверен ${new Date(r.checked_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p>}
              {st === 'err' && r?.error && <p className="err">{r.error}</p>}
              {open === s.id ? (
                <form className="kf" onSubmit={e => { e.preventDefault(); act(s.id, { action: 'save', values: vals }, 'Ключ сохранен и работает'); }}>
                  <p className="note">{s.hint}</p>
                  {s.fields.map(([f, label]) => (
                    <label key={f}>{label}<input value={vals[f] ?? ''} onChange={e => setVals(v => ({ ...v, [f]: e.target.value }))} autoComplete="off" spellCheck={false} required /></label>
                  ))}
                  <div className="row">
                    <button className="cta" disabled={busy === s.id}>{busy === s.id ? 'Проверяю…' : 'Сохранить'}</button>
                    <button type="button" onClick={() => { setOpen(null); setVals({}); }}>Отмена</button>
                  </div>
                </form>
              ) : editable && (
                <div className="row">
                  <button className={r?.last4 ? '' : 'cta'} onClick={() => { setOpen(s.id); setVals({}); setNote(null); }}>{r?.last4 ? 'Заменить ключ' : 'Вставить ключ'}</button>
                  {r?.last4 && <button disabled={busy === s.id} onClick={() => act(s.id, { action: 'check' }, 'Ключ работает')}>Проверить</button>}
                  {r?.last4 && <button className="link" disabled={busy === s.id} onClick={() => confirm(`Удалить ключ ${s.name}?`) && act(s.id, { action: 'remove' }, 'Ключ удален')}>Удалить</button>}
                </div>
              )}
              {note?.id === s.id && <p className={note.ok ? 'ok' : 'err'}>{note.text}</p>}
            </div>
          );
        })}
      </div>
      {editable && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="row between"><h4>Проверка финотчетов</h4>
            <button disabled={busy === 'probe'} onClick={async () => { setBusy('probe'); setProbe(''); try { setProbe(JSON.stringify(await syncFn({ action: 'probe' }), null, 1)); } catch (e) { setProbe(msg(e)); } finally { setBusy(''); } }}>{busy === 'probe' ? 'Запрашиваю…' : 'Проверить'}</button>
          </div>
          <p className="note">Нужно для автоматического P&L. Нажми, скопируй ответ целиком и пришли в чат. Ключей в ответе нет.</p>
          {probe && <><textarea readOnly value={probe} rows={10} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }} /><button onClick={() => navigator.clipboard.writeText(probe)}>Скопировать</button></>}
        </div>
      )}
      <p className="note">Сейчас загружаются заказы WB и Ozon. Остатки, воронка и реклама подключатся на следующих этапах.</p>
    </>
  );
}
