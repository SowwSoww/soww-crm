import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { db, invites, msg } from '../db';
import { useSession } from '../session';

export default function Invite() {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const { reload } = useSession();
  const [info, setInfo] = useState<{ email: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    invites<{ email: string; name: string }>({ action: 'check', token })
      .then(setInfo)
      .catch(e => setError(msg(e)));
  }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setError('Пароли не совпадают');
    setBusy(true);
    setError('');
    try {
      const r = await invites<{ email: string }>({ action: 'accept', token, password: pw });
      await db.auth.signOut();
      const { error: err } = await db.auth.signInWithPassword({ email: r.email, password: pw });
      if (err) throw err;
      await reload();
      nav('/', { replace: true });
    } catch (err) {
      setError(msg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand dark">SOWW</div>
        {!info && !error && <p>Проверяю ссылку…</p>}
        {!info && error && <><h1>Ссылка не работает</h1><p className="err">{error}</p></>}
        {info && (
          <>
            <h1>{info.name}, добро пожаловать</h1>
            <p className="mut">Придумай пароль для входа. Почта для входа {info.email}</p>
            <label>Пароль, от 8 символов<input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={e => setPw(e.target.value)} required /></label>
            <label>Еще раз<input type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={e => setPw2(e.target.value)} required /></label>
            {error && <p className="err">{error}</p>}
            <button className="cta" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить и войти'}</button>
          </>
        )}
      </form>
    </div>
  );
}
