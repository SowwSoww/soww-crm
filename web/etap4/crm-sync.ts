// SOWW CRM: ключи API и загрузка данных маркетплейсов.
// Деплой: Supabase, Edge Functions, Deploy a new function, Via editor, имя crm-sync.
// В настройках функции выключить «Verify JWT», проверка входа сделана внутри.
import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const fail = (error: string, status = 400) => json({ error }, status);

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });

// Поля ключа для каждого сервиса. Первое поле считается главным, по нему показываем последние 4 символа.
const FIELDS: Record<string, string[]> = {
  wb: ['token'],
  ozon_seller: ['api_key', 'client_id'],
  ozon_perf: ['client_secret', 'client_id']
};

// ===== Шифрование ключей (AES-GCM). Ключ шифрования выводится из серверного ключа проекта.
let aesKey: CryptoKey | null = null;
async function aes() {
  if (!aesKey) {
    const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('soww-crm-secrets:' + SERVICE));
    aesKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  return aesKey;
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function encrypt(text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(), new TextEncoder().encode(text)));
  return b64(iv) + '.' + b64(data);
}
async function decrypt(enc: string) {
  const [iv, data] = enc.split('.');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(), unb64(data));
  return new TextDecoder().decode(plain);
}
async function readKey(service: string): Promise<Record<string, string> | null> {
  const { data } = await admin.from('integration_secrets').select('secret_enc').eq('service', service).maybeSingle();
  if (!data) return null;
  try { return JSON.parse(await decrypt(data.secret_enc)); } catch { return null; }
}

// ===== Кто вызывает
async function caller(req: Request) {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  const client = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await client.auth.getUser();
  if (!u?.user) return null;
  const [{ data: api }, { data: active }] = await Promise.all([
    client.rpc('my_level', { p_module: 'api' }),
    client.rpc('my_active')
  ]);
  return { id: u.user.id, canKeys: api === 'edit', active: active === true };
}
async function isCron(req: Request) {
  const t = req.headers.get('x-cron');
  if (!t) return false;
  const { data } = await admin.from('integration_secrets').select('secret_enc').eq('service', 'cron').maybeSingle();
  return !!data && data.secret_enc === t;
}

// ===== Проверка ключей у маркетплейсов
async function check(service: string, k: Record<string, string>): Promise<string | null> {
  try {
    if (service === 'wb') {
      const r = await fetch('https://statistics-api.wildberries.ru/ping', { headers: { Authorization: k.token } });
      if (r.status === 401) return 'WB не принял токен. Проверь, что он скопирован целиком и не отозван.';
      if (!r.ok && r.status !== 429) return `WB ответил ошибкой ${r.status}`;
      return null;
    }
    if (service === 'ozon_seller') {
      const r = await fetch('https://api-seller.ozon.ru/v3/product/list', {
        method: 'POST', headers: { 'Client-Id': k.client_id, 'Api-Key': k.api_key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter: { visibility: 'ALL' }, last_id: '', limit: 1 })
      });
      if (r.status === 401 || r.status === 403) return 'Ozon не принял Client ID или API key.';
      if (!r.ok) return `Ozon ответил ошибкой ${r.status}`;
      return null;
    }
    if (service === 'ozon_perf') {
      const r = await fetch('https://api-performance.ozon.ru/api/client/token', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: k.client_id, client_secret: k.client_secret, grant_type: 'client_credentials' })
      });
      if (!r.ok) return 'Ozon Performance не принял client_id или client_secret.';
      return null;
    }
    return 'Неизвестный сервис';
  } catch (e) {
    return 'Нет связи с маркетплейсом: ' + (e as Error).message;
  }
}

async function setStatus(service: string, error: string | null, last4?: string) {
  const row: Record<string, unknown> = { service, status: error ? 'err' : 'ok', checked_at: new Date().toISOString(), error };
  if (last4 !== undefined) row.last4 = last4;
  await admin.from('integrations').upsert(row);
}

// ===== Справочник товаров: артикулы маркетплейсов в наш артикул
async function productMaps() {
  const { data } = await admin.from('products').select('id, wb_nm_id, ozon_sku');
  const wb = new Map<string, string>(); const oz = new Map<string, string>();
  for (const p of data ?? []) {
    if (p.wb_nm_id) wb.set(String(p.wb_nm_id), p.id);
    if (p.ozon_sku) oz.set(String(p.ozon_sku), p.id);
  }
  return { wb, oz };
}

// ===== Загрузка заказов WB (FBO и FBS). Лимит WB: 1 запрос в минуту.
async function syncWb(maps: { wb: Map<string, string> }): Promise<number> {
  const k = await readKey('wb');
  if (!k) return 0;
  const { count } = await admin.from('orders').select('id', { count: 'exact', head: true }).eq('mp', 'WB');
  const days = count ? 30 : 60;
  const from = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  const r = await fetch(`https://statistics-api.wildberries.ru/api/v1/supplier/orders?dateFrom=${from}&flag=0`, {
    headers: { Authorization: k.token }
  });
  if (r.status === 401) { await setStatus('wb', 'WB не принял токен'); throw new Error('WB не принял токен'); }
  if (r.status === 429) throw new Error('WB просит подождать минуту, попробуй обновить чуть позже');
  if (!r.ok) throw new Error(`WB заказы: ошибка ${r.status}`);
  const list = await r.json() as Record<string, unknown>[];
  const rows = list.map(o => ({
    mp: 'WB',
    scheme: String(o.warehouseType ?? '').includes('продавца') ? 'FBS' : 'FBO',
    order_no: String(o.srid ?? o.gNumber),
    created_at: new Date(String(o.date) + '+03:00').toISOString(),
    product_id: maps.wb.get(String(o.nmId)) ?? String(o.supplierArticle ?? o.nmId ?? ''),
    qty: 1,
    amount: Number(o.priceWithDisc ?? o.totalPrice ?? 0),
    warehouse: String(o.warehouseName ?? ''),
    status: o.isCancel ? 'Отменен' : 'Заказан'
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from('orders').upsert(rows.slice(i, i + 500), { onConflict: 'mp,order_no' });
    if (error) throw new Error('Запись заказов: ' + error.message);
  }
  await setStatus('wb', null);
  return rows.length;
}

// ===== Загрузка заказов Ozon FBO и FBS за 30 дней
async function ozonPost(k: Record<string, string>, path: string, body: unknown) {
  const r = await fetch('https://api-seller.ozon.ru' + path, {
    method: 'POST', headers: { 'Client-Id': k.client_id, 'Api-Key': k.api_key, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (r.status === 401 || r.status === 403) { await setStatus('ozon_seller', 'Ozon не принял ключ'); throw new Error('Ozon не принял ключ'); }
  if (!r.ok) throw new Error(`Ozon ${path}: ошибка ${r.status} ${(await r.text()).slice(0, 200)}`);
  return await r.json();
}
async function syncOzon(maps: { oz: Map<string, string> }): Promise<number> {
  const k = await readKey('ozon_seller');
  if (!k) return 0;
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const to = new Date().toISOString();
  const rows: Record<string, unknown>[] = [];
  const add = (scheme: string, p: Record<string, any>, created: string, warehouse: string) => {
    for (const it of p.products ?? []) {
      rows.push({
        mp: 'Ozon', scheme,
        order_no: `${p.posting_number}:${it.sku}`,
        created_at: created,
        product_id: maps.oz.get(String(it.sku)) ?? String(it.offer_id ?? it.sku),
        qty: Number(it.quantity ?? 1),
        amount: Number(typeof it.price === 'object' ? it.price?.amount : it.price ?? 0) * Number(it.quantity ?? 1),
        warehouse,
        status: p.status === 'cancelled' ? 'Отменен' : 'Заказан'
      });
    }
  };
  // Методы нового поколения: курсор вместо offset, не больше 100 за раз
  const list = async (path: string, scheme: string, created: (p: Record<string, any>) => string, wh: (p: Record<string, any>) => string) => {
    let cursor = '';
    for (let page = 0; page < 100; page++) {
      const j = await ozonPost(k, path, { cursor, filter: { since, to }, limit: 100, sort_dir: 'ASC' });
      const res = j.result ?? j;
      const posts = (res.postings ?? (Array.isArray(res) ? res : [])) as Record<string, any>[];
      posts.forEach(p => add(scheme, p, created(p), wh(p)));
      if (!res.has_next || !res.cursor || res.cursor === cursor) break;
      cursor = res.cursor;
    }
  };
  await list('/v3/posting/fbo/list', 'FBO', p => p.created_at ?? p.in_process_at, p => p.analytics_data?.warehouse_name ?? p.warehouse_name ?? '');
  await list('/v4/posting/fbs/list', 'FBS', p => p.in_process_at ?? p.created_at, p => p.delivery_method?.warehouse ?? p.analytics_data?.warehouse_name ?? '');
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from('orders').upsert(rows.slice(i, i + 500), { onConflict: 'mp,order_no' });
    if (error) throw new Error('Запись заказов Ozon: ' + error.message);
  }
  await setStatus('ozon_seller', null);
  return rows.length;
}

// ===== Остатки на сегодня: WB склады WB и склады продавца, Ozon FBO и FBS
const arr = (j: any): Record<string, any>[] => {
  if (Array.isArray(j)) return j;
  for (const k of ['items', 'data', 'result', 'stocks', 'rows']) if (j?.[k] !== undefined) { const v = arr(j[k]); if (v.length) return v; }
  return [];
};
async function saveStocks(mp: string, rows: { warehouse: string; scheme: string; product_id: string; qty: number }[]) {
  const date = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const sum = new Map<string, { warehouse: string; scheme: string; product_id: string; qty: number }>();
  for (const r of rows) {
    const key = r.warehouse + '|' + r.product_id;
    const cur = sum.get(key);
    if (cur) cur.qty += r.qty; else sum.set(key, { ...r });
  }
  await admin.from('stocks_daily').delete().eq('date', date).eq('mp', mp);
  const list = [...sum.values()].map(r => ({ date, mp, ...r }));
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await admin.from('stocks_daily').insert(list.slice(i, i + 500));
    if (error) throw new Error('Запись остатков: ' + error.message);
  }
  return list.length;
}
async function syncWbStocks(maps: { wb: Map<string, string> }): Promise<number> {
  const k = await readKey('wb');
  if (!k) return 0;
  const rows: { warehouse: string; scheme: string; product_id: string; qty: number }[] = [];
  for (const [path, scheme] of [['wb-warehouses', 'FBO'], ['seller-warehouses', 'FBS']] as const) {
    const r = await fetch(`https://seller-analytics-api.wildberries.ru/api/analytics/v1/stocks-report/${path}`, {
      method: 'POST', headers: { Authorization: k.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ limit: 250000, offset: 0 })
    });
    if (r.status === 401) throw new Error('WB остатки: токену не хватает категории Аналитика');
    if (!r.ok) { if (scheme === 'FBS') continue; throw new Error(`WB остатки: ошибка ${r.status} ${(await r.text()).slice(0, 150)}`); }
    for (const it of arr(await r.json())) {
      const nm = String(it.nmId ?? it.nmID ?? '');
      rows.push({ warehouse: String(it.warehouseName ?? (scheme === 'FBO' ? 'Склад WB' : 'Склад продавца')), scheme,
        product_id: maps.wb.get(nm) ?? nm, qty: Number(it.quantity ?? it.amount ?? 0) });
    }
    if (scheme === 'FBO') await new Promise(res => setTimeout(res, 21_000)); // лимит WB 1 запрос в 20 секунд
  }
  return await saveStocks('WB', rows);
}
async function syncOzonStocks(maps: { oz: Map<string, string> }): Promise<number> {
  const k = await readKey('ozon_seller');
  if (!k) return 0;
  const rows: { warehouse: string; scheme: string; product_id: string; qty: number }[] = [];
  let cursor = '';
  for (let page = 0; page < 50; page++) {
    const j = await ozonPost(k, '/v4/product/info/stocks', { filter: { visibility: 'ALL' }, limit: 1000, cursor });
    const items = (j.items ?? j.result?.items ?? []) as Record<string, any>[];
    for (const it of items) {
      for (const st of it.stocks ?? []) {
        const scheme = String(st.type ?? '').toLowerCase() === 'fbo' ? 'FBO' : 'FBS';
        rows.push({ warehouse: scheme === 'FBO' ? 'Склады Ozon' : 'Наш склад', scheme,
          product_id: maps.oz.get(String(st.sku)) ?? String(it.offer_id ?? st.sku), qty: Number(st.present ?? 0) - Number(st.reserved ?? 0) });
      }
    }
    const next = j.cursor ?? j.result?.cursor;
    if (!items.length || !next || next === cursor) break;
    cursor = next;
  }
  return await saveStocks('Ozon', rows);
}

async function runSync() {
  const { data: last } = await admin.from('sync_log').select('started_at').order('started_at', { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - new Date(last.started_at).getTime() < 70_000) throw new Error('Обновление уже шло меньше минуты назад, подожди немного');
  const { data: log } = await admin.from('sync_log').insert({ source: 'all' }).select('id').single();
  let rows = 0; const errs: string[] = [];
  const maps = await productMaps();
  try { rows += await syncWb(maps); } catch (e) { errs.push((e as Error).message); }
  try { rows += await syncOzon(maps); } catch (e) { errs.push((e as Error).message); }
  try { rows += await syncOzonStocks(maps); } catch (e) { errs.push('Остатки Ozon: ' + (e as Error).message); }
  try { rows += await syncWbStocks(maps); } catch (e) { errs.push((e as Error).message); }
  const err = errs.length ? errs.join('; ') : null;
  await admin.from('sync_log').update({ finished_at: new Date().toISOString(), rows, error: err }).eq('id', log!.id);
  if (err) throw new Error(err);
  return rows;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* пусто */ }
  const action = String(body.action ?? '');
  try {
    if (action === 'sync' && await isCron(req)) return json({ rows: await runSync() });

    const me = await caller(req);
    if (!me || !me.active) return fail('Нужно войти', 401);

    if (action === 'sync') return json({ rows: await runSync() });

    if (action === 'save' || action === 'remove') {
      if (!me.canKeys) return fail('Нет прав менять подключения', 403);
      const service = String(body.service ?? '');
      const fields = FIELDS[service];
      if (!fields) return fail('Неизвестный сервис');
      if (action === 'remove') {
        await admin.from('integration_secrets').delete().eq('service', service);
        await admin.from('integrations').upsert({ service, status: 'off', last4: null, error: null, checked_at: null });
        return json({ ok: true });
      }
      const k: Record<string, string> = {};
      for (const f of fields) {
        const v = String((body.values as Record<string, unknown> | undefined)?.[f] ?? '').trim();
        if (!v) return fail('Заполни все поля');
        k[f] = v;
      }
      const error = await check(service, k);
      if (error) { await setStatus(service, error); return fail(error); }
      await admin.from('integration_secrets').upsert({ service, secret_enc: await encrypt(JSON.stringify(k)) });
      await setStatus(service, null, k[fields[0]].slice(-4));
      return json({ ok: true });
    }

    if (action === 'check') {
      const service = String(body.service ?? '');
      const k = await readKey(service);
      if (!k) return fail('Ключ не сохранен');
      const error = await check(service, k);
      await setStatus(service, error);
      return error ? fail(error) : json({ ok: true });
    }

    return fail('Неизвестное действие');
  } catch (e) {
    return fail((e as Error).message, 500);
  }
});
