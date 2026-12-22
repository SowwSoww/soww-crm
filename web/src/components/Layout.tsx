import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../session';
import { db, msg, syncFn } from '../db';
import { SELF_ON } from '../reports';

const fmtTime = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export default function Layout() {
  const { me, meta, level, logout } = useSession();
  const [sync, setSync] = useState<{ lastSync: string | null; partial: boolean }>({ lastSync: null, partial: false });
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  // Показываем последний завершённый запуск, который действительно сохранил данные.
  const loadSync = async () => {
    const { data, error } = await db.from('sync_log').select('finished_at, error, rows')
      .not('finished_at', 'is', null).or('error.is.null,rows.gt.0')
      .order('finished_at', { ascending: false }).limit(1);
    if (error) throw error;
    setSync({ lastSync: data?.[0]?.finished_at ?? null, partial: Boolean(data?.[0]?.error) });
  };
  useEffect(() => { void loadSync().catch(e => setSyncMsg('Не удалось прочитать дату обновления: ' + msg(e))); }, []);

  const refresh = async () => {
    setBusy(true); setSyncMsg('');
    try {
      const r = await syncFn<{ rows: number; partial?: boolean; warnings?: string[] }>({ action: 'sync' });
      // Новый ключ перемонтирует активный раздел, чтобы он заново запросил данные.
      setRefreshVersion(v => v + 1);
      setSyncMsg(r.partial ? `Обновлено частично: ${r.rows} строк. ${r.warnings?.join('; ') ?? ''}` : `Готово: ${r.rows} строк. Раздел обновлён.`);
      try { await loadSync(); } catch (e) {
        setSyncMsg(old => old + ' Не удалось прочитать дату обновления: ' + msg(e));
      }
    } catch (e) { setSyncMsg(msg(e)); } finally { setBusy(false); }
  };

  const visible = meta?.modules.filter(m => level(m.id) !== 'none' && (SELF_ON || m.id !== 'self')) ?? [];
  let group = '';

  return (
    <div className="app">
      <nav className="side" aria-label="Меню">
        <div className="brand">SOWW</div>
        {visible.map(m => {
          const head = m.grp !== group ? <div className="grp" key={'g' + m.grp}>{(group = m.grp)}</div> : null;
          return [
            head,
            <NavLink key={m.id} to={`/${m.id}`} className="nav">
              <span>{m.name}</span>
              {level(m.id) === 'view' && <span className="lock">просмотр</span>}
            </NavLink>
          ];
        })}
        <div className="sync">
          <small>{sync.lastSync ? `${sync.partial ? 'Частично обновлено' : 'Данные на'} ${fmtTime(sync.lastSync)}` : 'Данные еще не загружались'}</small>
          <button disabled={busy} onClick={refresh}>{busy ? 'Обновляю…' : '↻ Обновить данные'}</button>
          {syncMsg && <small>{syncMsg}</small>}
          <small>Сами обновляются раз в день ночью</small>
        </div>
        <div className="me">
          <NavLink to="/account" className="nav"><span>{me?.name}</span></NavLink>
          <button className="link" onClick={logout}>Выйти</button>
        </div>
      </nav>
      <main className="main">
        <Outlet key={refreshVersion} />
      </main>
    </div>
  );
}
