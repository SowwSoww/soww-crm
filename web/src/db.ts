import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
if (!url || !key) {
  document.body.innerHTML = '<p style="font:16px sans-serif;padding:24px">Не заданы VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY. Смотри инструкцию, шаг про переменные GitHub.</p>';
  throw new Error('Supabase env missing');
}

// detectSessionInUrl выключен: вход только по почте и паролю, адрес страницы под ключи не используем
export const db = createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: false } });

export type Level = 'none' | 'view' | 'edit';

export interface Profile { id: string; email: string; name: string; role: string; is_owner: boolean; is_active: boolean; pending: boolean }
export interface Meta {
  modules: { id: string; name: string; grp: string }[];
  flags: { id: string; name: string }[];
  presets: { role: string; name: string }[];
}

// Ошибка из базы или функции в понятный текст
export function msg(e: unknown): string {
  const m = (e as { message?: string })?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Неверная почта или пароль';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Нет связи с сервером. Проверь интернет или VPN.';
  return m;
}

// Вызов функции приглашений с понятной ошибкой
export const invites = <T,>(body: Record<string, unknown>) => callFn<T>('crm-invites', body);
export const syncFn = <T,>(body: Record<string, unknown>) => callFn<T>('crm-sync', body);
export const kizFn = <T,>(body: Record<string, unknown>) => callFn<T>('crm-kiz', body);

async function callFn<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.functions.invoke(name, { body });
  if (error) {
    let text = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try { text = (await ctx.json()).error || text; } catch { /* оставляем как есть */ }
    }
    throw new Error(text);
  }
  return data as T;
}

// Адрес сайта для ссылок-приглашений: текущая страница без части после #
export const siteBase = () => window.location.href.replace(/#.*$/, '');
