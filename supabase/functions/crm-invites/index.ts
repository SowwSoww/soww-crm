// SOWW CRM: приглашения сотрудников ссылкой.
// Деплой: Supabase, Edge Functions, Deploy a new function, Via editor, имя crm-invites.
// В настройках функции выключить «Verify JWT», проверка входа сделана внутри.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const INVITE_DAYS = 7;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => json({ error }, status);

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Кто вызывает и может ли он приглашать
async function caller(req: Request) {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  const client = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await client.auth.getUser();
  if (!u?.user) return null;
  const [{ data: level }, { data: flag }] = await Promise.all([
    client.rpc('my_level', { p_module: 'users' }),
    client.rpc('my_flag', { p_flag: 'users_invite' })
  ]);
  return { id: u.user.id, canInvite: level === 'edit' && flag === true };
}

async function makeLink(userId: string, byId: string, base: string) {
  await admin.from('invites').update({ expires_at: new Date().toISOString() }).eq('user_id', userId).is('used_at', null);
  const token = newToken();
  const expires = new Date(Date.now() + INVITE_DAYS * 86400_000).toISOString();
  const { error } = await admin.from('invites').insert({ token_hash: await sha256(token), user_id: userId, created_by: byId, expires_at: expires });
  if (error) throw error;
  return `${base.replace(/#.*$/, '').replace(/\/?$/, '/')}#/invite/${token}`;
}

async function findInvite(token: string) {
  if (typeof token !== 'string' || token.length < 20) return null;
  const { data } = await admin.from('invites').select('user_id, expires_at, used_at').eq('token_hash', await sha256(token)).maybeSingle();
  if (!data || data.used_at || new Date(data.expires_at) < new Date()) return null;
  const { data: p } = await admin.from('profiles').select('id, email, name, is_active').eq('id', data.user_id).maybeSingle();
  if (!p || !p.is_active) return null;
  return p;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return fail('Только POST', 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail('Неверный запрос'); }

  try {
    switch (body.action) {
      case 'check': {
        const p = await findInvite(String(body.token ?? ''));
        if (!p) return fail('Ссылка недействительна или устарела. Попроси новую.', 404);
        return json({ email: p.email, name: p.name });
      }

      case 'accept': {
        const password = String(body.password ?? '');
        if (password.length < 8 || password.length > 200) return fail('Пароль от 8 символов');
        const token = String(body.token ?? '');
        const p = await findInvite(token);
        if (!p) return fail('Ссылка недействительна или устарела. Попроси новую.', 404);
        const { data: used } = await admin.from('invites').update({ used_at: new Date().toISOString() })
          .eq('token_hash', await sha256(token)).is('used_at', null).select('user_id');
        if (!used?.length) return fail('Ссылка уже использована', 404);
        const { error } = await admin.auth.admin.updateUserById(p.id, { password, email_confirm: true });
        if (error) return fail('Не удалось сохранить пароль: ' + error.message, 500);
        await admin.from('profiles').update({ pending: false }).eq('id', p.id);
        await admin.from('audit_log').insert({ user_id: p.id, action: 'invite_accept', entity: 'user', entity_id: p.id });
        return json({ email: p.email });
      }

      case 'create': {
        const me = await caller(req);
        if (!me) return fail('Нужно войти', 401);
        if (!me.canInvite) return fail('Нет права приглашать пользователей', 403);
        const email = String(body.email ?? '').trim().toLowerCase();
        const name = String(body.name ?? '').trim().slice(0, 100);
        const role = String(body.role ?? '');
        const base = String(body.base ?? '');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Проверь почту');
        if (!name) return fail('Укажи имя');
        if (role === 'owner' || role === 'guest') return fail('Эту роль выдать нельзя');
        const { data: preset } = await admin.from('role_presets').select('role').eq('role', role).maybeSingle();
        if (!preset) return fail('Нет такой роли');
        if (!/^https?:\/\//.test(base)) return fail('Неверный адрес сайта');
        const { data: exists } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
        if (exists) return fail('Такая почта уже есть');
        const { data: created, error } = await admin.auth.admin.createUser({
          email,
          email_confirm: true,
          password: newToken(), // временный случайный пароль, человек задаст свой по ссылке
          app_metadata: { crm_role: role, crm_name: name, crm_pending: true }
        });
        if (error || !created.user) return fail('Не удалось создать пользователя: ' + (error?.message ?? ''), 500);
        const link = await makeLink(created.user.id, me.id, base);
        await admin.from('audit_log').insert({ user_id: me.id, action: 'invite', entity: 'user', entity_id: created.user.id, after: { email, role } });
        return json({ id: created.user.id, link, days: INVITE_DAYS });
      }

      case 'link': {
        const me = await caller(req);
        if (!me) return fail('Нужно войти', 401);
        if (!me.canInvite) return fail('Нет права приглашать пользователей', 403);
        const userId = String(body.userId ?? '');
        const base = String(body.base ?? '');
        if (!/^https?:\/\//.test(base)) return fail('Неверный адрес сайта');
        const { data: t } = await admin.from('profiles').select('id, is_owner').eq('id', userId).maybeSingle();
        if (!t) return fail('Пользователь не найден', 404);
        if (t.is_owner) return fail('Для владельца ссылка не делается');
        const link = await makeLink(userId, me.id, base);
        await admin.from('audit_log').insert({ user_id: me.id, action: 'new_link', entity: 'user', entity_id: userId });
        return json({ link, days: INVITE_DAYS });
      }

      default:
        return fail('Неизвестное действие');
    }
  } catch (e) {
    console.error(e);
    return fail('Ошибка на сервере', 500);
  }
});
