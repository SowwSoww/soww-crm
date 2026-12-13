import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../session';
import { db, msg, syncFn } from '../db';

const fmtTime = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export default function Layout() {
  const { me, meta, level, logout } = useSession();
  const [sync, setSync] = useState<{ lastSync: string | null }>({ lastSync: null });
  const [busy, setBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const loadSync = () => db.from('sync_log').select('finished_at').not('finished_at', 'is', null).is('error', null)
    .order('finished_at', { ascending: false }).limit(1)
    .then(({ data }) => setSync({ lastSync: data?.[0]?.finished_at ?? null }));
  useEffect(() => { loadSync(); }, []);

  const refresh = async () => {
    setBusy(true); setSyncMsg('');
    try {
      const r = await syncFn<{ rows: number }>({ action: 'sync' });
      setSyncMsg(`Готово, строк ${r.rows}. Обнови раздел.`);
      loadSync();
    } catch (e) { setSyncMsg(msg(e)); } finally { setBusy(false); }
  };

  const visible = meta?.modules.filter(m => level(m.id) !== 'none') ?? [];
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
          <small>{sync.lastSync ? `Данные на ${fmtTime(sync.lastSync)}` : 'Данные еще не загружались'}</small>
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
        <Outlet />
      </main>
    </div>
  );
}
