import { useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';

export default function Account() {
  const { me, reload } = useSession();
  const [name, setName] = useState(me?.name ?? '');
  const [nameMsg, setNameMsg] = useState('');
  const [oldPassword, setOld] = useState('');
  const [newPassword, setNew] = useState('');
  const [ok, setOk] = useState('');
  const [err, setErr] = useState('');

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const { error } = await db.rpc('set_my_name', { p_name: name });
    setNameMsg(error ? msg(error) : 'Имя сохранено');
    if (!error) await reload();
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    setOk(''); setErr('');
    if (newPassword.length < 8) return setErr('Новый пароль от 8 символов');
    try {
      // Проверяем текущий пароль повторным входом
      const check = await db.auth.signInWithPassword({ email: me!.email, password: oldPassword });
      if (check.error) throw new Error('Текущий пароль неверный');
      const { error } = await db.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setOk('Пароль изменен');
      setOld(''); setNew('');
    } catch (e2) {
      setErr(msg(e2));
    }
  };

  return (
    <>
      <div className="head"><h2>Мой профиль</h2></div>
      <p className="mut">{me?.email}</p>
      <div className="row" style={{ alignItems: 'start' }}>
        <form className="card narrow" onSubmit={saveName}>
          <h4>Имя</h4>
          <label>Как тебя видят коллеги<input value={name} onChange={e => setName(e.target.value)} maxLength={100} required /></label>
          {nameMsg && <p className="note">{nameMsg}</p>}
          <button className="cta">Сохранить</button>
        </form>
        <form className="card narrow" onSubmit={savePassword}>
          <h4>Сменить пароль</h4>
          <label>Текущий пароль<input type="password" autoComplete="current-password" value={oldPassword} onChange={e => setOld(e.target.value)} required /></label>
          <label>Новый пароль, от 8 символов<input type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={e => setNew(e.target.value)} required /></label>
          {err && <p className="err">{err}</p>}
          {ok && <p className="ok">{ok}</p>}
          <button className="cta">Сохранить</button>
        </form>
      </div>
    </>
  );
}
