import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { db, type Level, type Meta, type Profile } from './db';

interface Session {
  me: Profile | null;
  meta: Meta | null;
  loading: boolean;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
  level: (module: string) => Level;
  can: (flag: string) => boolean;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Profile | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [levels, setLevels] = useState<Record<string, Level>>({});
  const [flags, setFlags] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const { data: s } = await db.auth.getSession();
    const uid = s.session?.user.id;
    if (!uid) { setMe(null); setLoading(false); return; }
    const [p, perms, fl, mods, flagList, presets] = await Promise.all([
      db.from('profiles').select('*').eq('id', uid).maybeSingle(),
      db.from('permissions').select('module, level').eq('user_id', uid),
      db.from('user_flags').select('flag').eq('user_id', uid),
      db.from('modules').select('id, name, grp').order('sort'),
      db.from('flags').select('id, name').order('sort'),
      db.from('role_presets').select('role, name').order('sort')
    ]);
    if (p.error) {
      // База не отдала профиль: показываем причину, а не молча выходим
      sessionStorage.setItem('crm_notice', 'Не удалось загрузить профиль: ' + p.error.message);
      await db.auth.signOut(); setMe(null); setLoading(false); return;
    }
    const profile = p.data as Profile | null;
    if (!profile || !profile.is_active) {
      await db.auth.signOut();
      setMe(null);
      setLoading(false);
      if (profile && !profile.is_active) alertOnce('Доступ отключен. Обратись к владельцу.');
      return;
    }
    const lv: Record<string, Level> = {};
    (mods.data ?? []).forEach(m => (lv[m.id] = profile.is_owner ? 'edit' : 'none'));
    if (!profile.is_owner) (perms.data ?? []).forEach(r => (lv[r.module] = r.level as Level));
    setLevels(lv);
    setFlags(profile.is_owner ? (flagList.data ?? []).map(f => f.id) : (fl.data ?? []).map(f => f.flag));
    setMeta({ modules: mods.data ?? [], flags: flagList.data ?? [], presets: presets.data ?? [] });
    setMe(profile);
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
    const { data } = db.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') setMe(null); });
    return () => data.subscription.unsubscribe();
  }, [reload]);

  const logout = async () => { await db.auth.signOut(); setMe(null); };

  return (
    <Ctx.Provider value={{ me, meta, loading, reload, logout, level: m => levels[m] ?? 'none', can: f => flags.includes(f) }}>
      {children}
    </Ctx.Provider>
  );
}

let shown = false;
function alertOnce(text: string) { if (!shown) { shown = true; sessionStorage.setItem('crm_notice', text); } }

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession вне SessionProvider');
  return s;
}
