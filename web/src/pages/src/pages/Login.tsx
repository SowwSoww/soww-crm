import { useState, type FormEvent } from 'react';
import { db, msg } from '../db';
import { useSession } from '../session';

export default function Login() {
  const { reload } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => { const n = sessionStorage.getItem('crm_notice') || ''; sessionStorage.removeItem('crm_notice'); return n; });
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { error } = await db.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw error;
      await reload();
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
        <h1>Вход в CRM</h1>
        <label>Почта<input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Пароль<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></label>
        {error && <p className="err">{error}</p>}
        <button className="cta" disabled={busy}>{busy ? 'Вхожу…' : 'Войти'}</button>
        <p className="note">Забыли пароль? Попросите владельца прислать новую ссылку в разделе «Пользователи».</p>
      </form>
    </div>
  );
}
