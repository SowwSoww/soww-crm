import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { db, invites, msg, siteBase, type Level } from '../db';
import { useSession } from '../session';

interface User {
  id: string; email: string; name: string; role: string;
  is_owner: boolean; is_active: boolean; pending: boolean;
}
interface Access { levels: Record<string, Level>; flags: string[] }

const LEVELS: [Level, string][] = [['none', 'нет'], ['view', 'смотрит'], ['edit', 'меняет']];

async function loadAccess(id: string): Promise<Access> {
  const [p, f] = await Promise.all([
    db.from('permissions').select('module, level').eq('user_id', id),
    db.from('user_flags').select('flag').eq('user_id', id)
  ]);
  if (p.error) throw p.error;
  if (f.error) throw f.error;
  return {
    levels: Object.fromEntries((p.data ?? []).map(r => [r.module, r.level as Level])),
    flags: (f.data ?? []).map(r => r.flag)
  };
}

export default function Users() {
  const { me, meta, level, can, reload: reloadMe } = useSession();
  const editable = level('users') === 'edit';
  const canInvite = editable && can('users_invite');
  const [users, setUsers] = useState<User[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [err, setErr] = useState('');
  const [link, setLink] = useState<{ name: string; url: string; days: number } | null>(null);
  const [inviting, setInviting] = useState(false);

  const loadUsers = useCallback(async () => {
    const { data, error } = await db.from('profiles').select('id, email, name, role, is_owner, is_active, pending')
      .order('is_owner', { ascending: false }).order('created_at');
    if (error) throw error;
    const list = (data ?? []) as User[];
    setUsers(list);
    setSel(s => s ?? list[0]?.id ?? null);
  }, []);

  useEffect(() => { loadUsers().catch(e => setErr(msg(e))); }, [loadUsers]);

  useEffect(() => {
    if (!sel) return;
    setAccess(null);
    loadAccess(sel).then(setAccess).catch(e => setErr(msg(e)));
  }, [sel]);

  const u = users.find(x => x.id === sel);
  const locked = !editable || !u || u.is_owner;

  const run = async (fn: () => Promise<unknown>) => {
    setErr('');
    try {
      await fn();
      if (sel) setAccess(await loadAccess(sel));
      await loadUsers();
      if (sel === me?.id) await reloadMe();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await db.rpc(fn, args);
    if (error) throw error;
  };

  const setLevel = (module: string, lv: Level) => {
    if (!access || !sel) return;
    setAccess({ ...access, levels: { ...access.levels, [module]: lv } });
    run(() => rpc('set_permission', { p_user: sel, p_module: module, p_level: lv }));
  };
  const setFlag = (flag: string, on: boolean) => {
    if (!access || !sel) return;
    setAccess({ ...access, flags: on ? [...access.flags, flag] : access.flags.filter(f => f !== flag) });
    run(() => rpc('set_flag', { p_user: sel, p_flag: flag, p_on: on }));
  };
  const setRole = (role: string) => sel && run(() => rpc('set_role', { p_user: sel, p_role: role }));
  const setActive = (active: boolean) => sel && run(() => rpc('set_active', { p_user: sel, p_active: active }));
  const newLink = async () => {
    if (!u) return;
    try {
      const r = await invites<{ link: string; days: number }>({ action: 'link', userId: u.id, base: siteBase() });
      setLink({ name: u.name, url: r.link, days: r.days });
    } catch (e) { setErr(msg(e)); }
  };

  const roleName = (r: string) => meta?.presets.find(p => p.role === r)?.name ?? r;

  return (
    <>
      <div className="head">
        <h2>Пользователи и доступы</h2>
        {canInvite && <button className="cta" onClick={() => { setInviting(true); setLink(null); }}>+ Пригласить</button>}
      </div>
      {err && <p className="err">{err}</p>}
      {inviting && <InviteForm presets={meta?.presets ?? []} onClose={() => setInviting(false)}
        onDone={async (name, url, days, id) => { setInviting(false); setLink({ name, url, days }); await loadUsers(); setSel(id); }} />}
      {link && <LinkBox {...link} onClose={() => setLink(null)} />}

      <div className="ug">
        <div className="ul">
          {users.map(x => (
            <button key={x.id} aria-pressed={x.id === sel} onClick={() => setSel(x.id)} className={x.is_active ? '' : 'off'}>
              <b>{x.name}</b>
              <small>{x.is_owner ? 'Владелец' : roleName(x.role)}{!x.is_active ? ' · отключен' : x.pending ? ' · не принял приглашение' : x.role === 'guest' ? ' · без доступа' : ''}</small>
            </button>
          ))}
        </div>

        {u && (
          <div className="card">
            <div className="row between">
              <div><h4 style={{ margin: 0 }}>{u.name}</h4><span className="note">{u.email}</span></div>
              {!u.is_owner && (
                <label className="note">Шаблон роли{' '}
                  <select value={u.role} disabled={locked} onChange={e => setRole(e.target.value)}>
                    {meta?.presets.filter(p => p.role !== 'owner' && p.role !== 'guest').map(p => <option key={p.role} value={p.role}>{p.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {u.is_owner && <p className="note">У владельца всегда полный доступ, его права не меняются.</p>}

            <h5 className="sub">Разделы</h5>
            {!access ? <p className="mut">Загрузка…</p> : meta?.modules.map(m => {
              const cur = u.is_owner ? 'edit' : (access.levels[m.id] ?? 'none');
              return (
                <div className="pr" key={m.id}>
                  <span>{m.name}</span>
                  <div className="seg" role="group" aria-label={m.name}>
                    {LEVELS.map(([v, l]) => (
                      <button key={v} aria-pressed={cur === v} disabled={locked} onClick={() => setLevel(m.id, v)}>{l}</button>
                    ))}
                  </div>
                </div>
              );
            })}

            <h5 className="sub">Отдельные права</h5>
            <div className="flg">
              {access && meta?.flags.map(f => (
                <label key={f.id}>
                  <input type="checkbox" disabled={locked} checked={u.is_owner || access.flags.includes(f.id)} onChange={e => setFlag(f.id, e.target.checked)} />
                  {f.name}
                </label>
              ))}
            </div>

            {!u.is_owner && editable && (
              <div className="row" style={{ marginTop: 16 }}>
                {canInvite && <button onClick={newLink}>{u.pending ? 'Новая ссылка-приглашение' : 'Ссылка для сброса пароля'}</button>}
                <button onClick={() => setActive(!u.is_active)}>{u.is_active ? 'Отключить доступ' : 'Включить доступ'}</button>
              </div>
            )}
            <p className="note">Изменения применяются сразу и пишутся в журнал.</p>
          </div>
        )}
      </div>
    </>
  );
}

function InviteForm({ presets, onClose, onDone }: {
  presets: { role: string; name: string }[];
  onClose: () => void;
  onDone: (name: string, url: string, days: number, id: string) => void;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('mgr');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const r = await invites<{ id: string; link: string; days: number }>({ action: 'create', email, name, role, base: siteBase() });
      onDone(name, r.link, r.days, r.id);
    } catch (e2) { setErr(msg(e2)); }
  };
  return (
    <form className="card inv" onSubmit={submit}>
      <h4>Новый сотрудник</h4>
      <div className="grid3">
        <label>Имя<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <label>Почта<input type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Роль<select value={role} onChange={e => setRole(e.target.value)}>
          {presets.filter(p => p.role !== 'owner' && p.role !== 'guest').map(p => <option key={p.role} value={p.role}>{p.name}</option>)}
        </select></label>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="row"><button className="cta">Создать ссылку</button><button type="button" onClick={onClose}>Отмена</button></div>
    </form>
  );
}

function LinkBox({ name, url, days, onClose }: { name: string; url: string; days: number; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <div className="card linkbox">
      <h4>Ссылка для {name}</h4>
      <p className="note">Отправь ее в мессенджер. По ссылке человек задаст пароль и войдет. Действует {days} дней, работает один раз.</p>
      <div className="row"><input readOnly value={url} onFocus={e => e.target.select()} aria-label="Ссылка" />
        <button className="cta" onClick={copy}>{copied ? 'Скопировано' : 'Копировать'}</button>
        <button onClick={onClose}>Готово</button></div>
    </div>
  );
}
