-- SOWW CRM для Supabase, этап 1.
-- Вставить целиком в Supabase: SQL Editor, New query, Run.

create extension if not exists pgcrypto;

-- ===== Доступ =====

create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null,
  name          text not null,
  role          text not null default 'mgr',
  is_owner      boolean not null default false,
  is_active     boolean not null default true,
  pending       boolean not null default false,   -- пригласили, но пароль еще не задан
  created_at    timestamptz not null default now()
);

create table public.modules (id text primary key, name text not null, grp text not null, sort int not null);
insert into public.modules (id, name, grp, sort) values
  ('sum','Сводка','Обзор',1), ('plan','План / факт продаж','Обзор',2),
  ('orders','Заказы','Операционка',3), ('stock','Остатки','Операционка',4),
  ('promo','Реклама и блогеры','Маркетинг',5),
  ('pay','Календарь оплат','Финансы',6), ('fin','P&L · ДДС · Баланс','Финансы',7), ('bank','Выписка банка','Финансы',8),
  ('ref','Справочники','Настройки',9), ('users','Пользователи','Настройки',10), ('api','Подключения','Настройки',11);

create table public.flags (id text primary key, name text not null, sort int not null);
insert into public.flags (id, name, sort) values
  ('plan_edit','Менять план продаж',1), ('fact_edit','Править факт продаж',2),
  ('fin_edit','Править цифры P&L, ДДС, Баланса',3), ('ledger_add','Добавлять статьи',4),
  ('bank_upload','Загружать выписку',5), ('payments_edit','Создавать и удалять платежи',6),
  ('money_view','Видеть деньги на счетах',7), ('users_invite','Приглашать пользователей',8);

create table public.permissions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  module  text not null references public.modules(id),
  level   text not null check (level in ('none','view','edit')),
  primary key (user_id, module)
);

create table public.user_flags (
  user_id uuid not null references public.profiles(id) on delete cascade,
  flag    text not null references public.flags(id),
  primary key (user_id, flag)
);

create table public.role_presets (role text primary key, name text not null, levels jsonb not null, flags text[] not null, sort int not null);
insert into public.role_presets (role, name, levels, flags, sort) values
 ('owner','Владелец','{"sum":"edit","plan":"edit","orders":"edit","stock":"edit","promo":"edit","pay":"edit","fin":"edit","bank":"edit","ref":"edit","users":"edit","api":"edit"}',
  array['plan_edit','fact_edit','fin_edit','ledger_add','bank_upload','payments_edit','money_view','users_invite'],1),
 ('head','Руководитель','{"sum":"edit","plan":"edit","orders":"view","stock":"view","promo":"edit","pay":"view","fin":"view","bank":"view","ref":"view","users":"view","api":"none"}',
  array['plan_edit','money_view'],2),
 ('fin','Финансист','{"sum":"view","plan":"none","orders":"none","stock":"view","promo":"none","pay":"edit","fin":"edit","bank":"edit","ref":"edit","users":"none","api":"none"}',
  array['fin_edit','ledger_add','bank_upload','payments_edit','money_view'],3),
 ('mgr','Менеджер МП','{"sum":"view","plan":"edit","orders":"edit","stock":"edit","promo":"edit","pay":"none","fin":"none","bank":"none","ref":"view","users":"none","api":"none"}',
  array['plan_edit','fact_edit'],4),
 ('wh','Склад','{"sum":"none","plan":"none","orders":"edit","stock":"edit","promo":"none","pay":"none","fin":"none","bank":"none","ref":"none","users":"none","api":"none"}',
  array[]::text[],5),
 ('mkt','Маркетолог','{"sum":"view","plan":"view","orders":"none","stock":"view","promo":"edit","pay":"none","fin":"none","bank":"none","ref":"none","users":"none","api":"none"}',
  array[]::text[],6),
 ('guest','Без доступа','{}',array[]::text[],99);

-- Приглашения: хранится только хэш токена, доступ к таблице только у серверной функции
create table public.invites (
  token_hash text primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id),
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table public.audit_log (
  id bigserial primary key, at timestamptz not null default now(),
  user_id uuid, action text not null, entity text, entity_id text, before jsonb, after jsonb
);

create table public.settings (key text primary key, value jsonb not null);
insert into public.settings (key, value) values ('sync_time', '"04:00"');

-- ===== Функции доступа =====

-- Уровень текущего пользователя в разделе. Владелец всегда edit, отключенный всегда none.
create or replace function public.my_level(p_module text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.id is null or not p.is_active then 'none'
    when p.is_owner then 'edit'
    else coalesce((select level from permissions where user_id = p.id and module = p_module), 'none')
  end
  from (select 1) x left join profiles p on p.id = auth.uid()
$$;

create or replace function public.my_flag(p_flag text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_active and (is_owner or exists (select 1 from user_flags where user_id = auth.uid() and flag = p_flag))
                   from profiles where id = auth.uid()), false)
$$;

create or replace function public.my_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_active from profiles where id = auth.uid()), false)
$$;

create or replace function public.can_view(p_module text) returns boolean
language sql stable as $$ select public.my_level(p_module) in ('view','edit') $$;

create or replace function public.can_edit(p_module text) returns boolean
language sql stable as $$ select public.my_level(p_module) = 'edit' $$;

create or replace function public.apply_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare r role_presets;
begin
  select * into r from role_presets where role = p_role;
  if not found then raise exception 'Нет роли %', p_role; end if;
  update profiles set role = p_role where id = p_user;
  delete from permissions where user_id = p_user;
  insert into permissions (user_id, module, level) select p_user, m.id, coalesce(r.levels->>m.id, 'none') from modules m;
  delete from user_flags where user_id = p_user;
  insert into user_flags (user_id, flag) select p_user, unnest(r.flags);
end $$;
revoke execute on function public.apply_role(uuid, text) from public, anon, authenticated;

-- Новый пользователь в Supabase Auth: создаем профиль.
-- Самый первый пользователь становится владельцем.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first boolean; r text;
begin
  select not exists (select 1 from profiles) into first;
  -- Роль берем только из app_metadata: ее может задать лишь серверная функция приглашений.
  -- Кто зарегистрировался сам в обход приглашения, получает роль без доступа.
  r := case when first then 'owner' else coalesce(nullif(new.raw_app_meta_data->>'crm_role',''), 'guest') end;
  if r = 'owner' and not first then r := 'guest'; end if;
  if not exists (select 1 from role_presets where role = r) then r := 'guest'; end if;
  insert into profiles (id, email, name, role, is_owner, pending)
  values (new.id, new.email, coalesce(nullif(new.raw_app_meta_data->>'crm_name',''), split_part(new.email, '@', 1)), r, first,
          coalesce((new.raw_app_meta_data->>'crm_pending')::boolean, false));
  perform apply_role(new.id, r);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Проверка перед изменением чужих прав
create or replace function public.assert_manage(p_target uuid) returns profiles
language plpgsql security definer set search_path = public as $$
declare t profiles;
begin
  if my_level('users') <> 'edit' then raise exception 'Нет доступа'; end if;
  select * into t from profiles where id = p_target;
  if not found then raise exception 'Пользователь не найден'; end if;
  if t.is_owner then raise exception 'Права владельца не меняются'; end if;
  return t;
end $$;
revoke execute on function public.assert_manage(uuid) from public, anon, authenticated;

create or replace function public.set_permission(p_user uuid, p_module text, p_level text) returns void
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  perform assert_manage(p_user);
  if p_level not in ('none','view','edit') then raise exception 'Неверный уровень'; end if;
  select level into old from permissions where user_id = p_user and module = p_module;
  insert into permissions (user_id, module, level) values (p_user, p_module, p_level)
    on conflict (user_id, module) do update set level = excluded.level;
  insert into audit_log (user_id, action, entity, entity_id, before, after)
    values (auth.uid(), 'permission', 'user', p_user, jsonb_build_object('module', p_module, 'level', coalesce(old,'none')), jsonb_build_object('module', p_module, 'level', p_level));
end $$;

create or replace function public.set_flag(p_user uuid, p_flag text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_manage(p_user);
  if p_on then insert into user_flags (user_id, flag) values (p_user, p_flag) on conflict do nothing;
  else delete from user_flags where user_id = p_user and flag = p_flag; end if;
  insert into audit_log (user_id, action, entity, entity_id, after) values (auth.uid(), 'flag', 'user', p_user, jsonb_build_object('flag', p_flag, 'on', p_on));
end $$;

create or replace function public.set_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare t profiles;
begin
  t := assert_manage(p_user);
  if p_role = 'owner' then raise exception 'Владелец может быть только один'; end if;
  perform apply_role(p_user, p_role);
  insert into audit_log (user_id, action, entity, entity_id, before, after) values (auth.uid(), 'role', 'user', p_user, jsonb_build_object('role', t.role), jsonb_build_object('role', p_role));
end $$;

create or replace function public.set_active(p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform assert_manage(p_user);
  update profiles set is_active = p_active where id = p_user;
  if not p_active then update invites set expires_at = now() where user_id = p_user and used_at is null; end if;
  insert into audit_log (user_id, action, entity, entity_id) values (auth.uid(), case when p_active then 'enable' else 'disable' end, 'user', p_user);
end $$;

-- ===== RLS для таблиц доступа =====

alter table public.profiles     enable row level security;
alter table public.modules      enable row level security;
alter table public.flags        enable row level security;
alter table public.permissions  enable row level security;
alter table public.user_flags   enable row level security;
alter table public.role_presets enable row level security;
alter table public.invites      enable row level security;
alter table public.audit_log    enable row level security;
alter table public.settings     enable row level security;

create policy "profiles_read" on public.profiles for select to authenticated
  using (id = auth.uid() or can_view('users'));
create policy "modules_read" on public.modules for select to authenticated using (true);
create policy "flag_list_read" on public.flags for select to authenticated using (true);
create policy "presets_read" on public.role_presets for select to authenticated using (true);
create policy "permissions_read" on public.permissions for select to authenticated
  using (user_id = auth.uid() or can_view('users'));
create policy "flags_read" on public.user_flags for select to authenticated
  using (user_id = auth.uid() or can_view('users'));
create policy "audit_owner_read" on public.audit_log for select to authenticated
  using (exists (select 1 from profiles where id = auth.uid() and is_owner));
create policy "settings_read" on public.settings for select to authenticated using (my_active());
-- invites: политик нет, значит из браузера таблица недоступна вовсе

-- ===== Справочники =====

create table products (
  id         text primary key,            -- артикул: collagen, chlorophyll ...
  name       text not null,
  short_name text,
  cost       numeric(12,2) not null default 0,  -- себестоимость за штуку
  wb_nm_id   bigint,
  ozon_sku   bigint,
  gtin       text,
  is_active  boolean not null default true
);

create table ledger_items (
  id         serial primary key,
  name       text not null,
  report     text not null check (report in ('pl','dds','bal')),
  grp        text not null,                -- группа в отчете
  sort       int  not null default 0,
  source     text not null default 'manual' check (source in ('api','bank','diadoc','manual','formula','promo')),
  is_active  boolean not null default true
);

-- Какая операция маркетплейса в какую статью свода идет
create table operation_map (
  id          serial primary key,
  mp          text not null check (mp in ('WB','Ozon')),
  operation   text not null,
  article     text not null,               -- статья свода (как на листе «Справочники»)
  grp         text,
  unique (mp, operation)
);

-- ===== Данные маркетплейсов =====

create table operations (
  id          bigserial primary key,
  date        date not null,
  mp          text not null check (mp in ('WB','Ozon')),
  product_id  text,
  operation   text not null,
  amount      numeric(14,2) not null,
  qty         int,
  article     text,
  self_buyout boolean not null default false,
  ext_key     text,                         -- уникальный ключ из API, защита от дублей
  unique (mp, ext_key)
);
create index on operations (date);
create index on operations (article);

create table orders (
  id          bigserial primary key,
  mp          text not null,
  scheme      text not null check (scheme in ('FBS','FBO')),
  order_no    text not null,
  created_at  timestamptz not null,
  product_id  text,
  qty         int not null default 1,
  amount      numeric(12,2),
  warehouse   text,
  ship_by     timestamptz,
  status      text,
  unique (mp, order_no)
);
create index on orders (created_at);

create table funnel_daily (
  date        date not null,
  mp          text not null,
  product_id  text not null,
  views       int, clicks int, carts int, orders int, orders_sum numeric(14,2),
  buyouts     int, buyouts_sum numeric(14,2), spp numeric(6,4),
  primary key (date, mp, product_id)
);

create table ads_daily (
  date        date not null,
  mp          text not null,
  campaign_id text not null,
  product_id  text,
  spend       numeric(12,2), views int, clicks int, orders int,
  primary key (date, mp, campaign_id, product_id)
);

create table stocks_daily (
  date        date not null,
  mp          text not null,
  warehouse   text not null,
  scheme      text not null check (scheme in ('FBS','FBO')),
  product_id  text not null,
  qty         int not null,
  primary key (date, mp, warehouse, product_id)
);

create table sales_plan (
  date        date not null,
  product_id  text not null default '*',
  mp          text not null default '*',
  amount      numeric(14,2) not null,
  primary key (date, product_id, mp)
);

create table fact_overrides (
  date        date not null,
  product_id  text not null default '*',
  mp          text not null default '*',
  metric      text not null,
  value       numeric(14,2) not null,
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  primary key (date, product_id, mp, metric)
);

-- ===== Маркетинг =====

create table promo_posts (
  id          serial primary key,
  date        date not null,
  blogger     text not null,
  platform    text,
  product_id  text,
  status      text not null default 'plan' check (status in ('plan','fact')),
  fee         numeric(12,2) not null default 0,
  gift_qty    int not null default 0,
  delivery    numeric(12,2) not null default 0,
  subscribers int, views int, reach int, clicks int, carts int,
  orders      int, buyouts int, revenue numeric(12,2),
  wb_sub_article bigint
);

-- ===== Финансы =====

create table payments (
  id          serial primary key,
  date        date not null,
  title       text not null,
  amount      numeric(14,2) not null,       -- + поступление, − платеж
  ledger_id   int references ledger_items(id),
  status      text not null default 'plan' check (status in ('plan','paid')),
  bank_tx_id  bigint,
  document_id int,
  created_by  uuid references auth.users(id),
  created_at  timestamptz not null default now()
);

create table bank_tx (
  id          bigserial primary key,
  date        date not null,
  account     text,
  counterparty text,
  purpose     text,
  amount      numeric(14,2) not null,
  ledger_id   int references ledger_items(id),
  hash        text unique,                  -- защита от дублей при повторной загрузке
  loaded_at   timestamptz not null default now()
);

create table bank_rules (
  id          serial primary key,
  match_field text not null check (match_field in ('counterparty','purpose')),
  pattern     text not null,
  ledger_id   int not null references ledger_items(id)
);

create table documents (
  id          serial primary key,
  date        date not null,
  counterparty text,
  doc_name    text,
  amount      numeric(14,2),
  ledger_id   int references ledger_items(id),
  is_paid     boolean not null default false
);

create table report_overrides (
  report      text not null,
  ledger_id   int not null references ledger_items(id),
  month       date not null,
  value       numeric(14,2) not null,
  updated_by  uuid references auth.users(id),
  updated_at  timestamptz not null default now(),
  primary key (report, ledger_id, month)
);

-- ===== Подключения и загрузки =====

-- Сами ключи лежат отдельно, из браузера недоступны. Пишет и читает только серверная функция.
create table integration_secrets (
  service    text primary key,
  secret_enc text not null
);

create table integrations (
  service     text primary key,             -- wb, ozon_seller, ozon_perf, diadoc, mpstats, modulbank
  last4       text,
  status      text not null default 'off' check (status in ('off','ok','err')),
  checked_at  timestamptz,
  expires_at  date,
  error       text
);

create table sync_log (
  id          bigserial primary key,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  source      text not null,
  rows        int,
  error       text
);

-- ===== RLS для данных: читать по правам раздела. Запись добавим на следующих этапах. =====

alter table public.products enable row level security;
create policy "read_by_module" on public.products for select to authenticated using (my_active());
alter table public.ledger_items enable row level security;
create policy "read_by_module" on public.ledger_items for select to authenticated using (my_active());
alter table public.operation_map enable row level security;
create policy "read_by_module" on public.operation_map for select to authenticated using (my_active());
alter table public.sync_log enable row level security;
create policy "read_by_module" on public.sync_log for select to authenticated using (my_active());
alter table public.operations enable row level security;
create policy "read_by_module" on public.operations for select to authenticated using (can_view('sum') or can_view('plan') or can_view('fin'));
alter table public.orders enable row level security;
create policy "read_by_module" on public.orders for select to authenticated using (can_view('orders') or can_view('plan'));
alter table public.funnel_daily enable row level security;
create policy "read_by_module" on public.funnel_daily for select to authenticated using (can_view('sum') or can_view('plan') or can_view('promo'));
alter table public.ads_daily enable row level security;
create policy "read_by_module" on public.ads_daily for select to authenticated using (can_view('sum') or can_view('plan') or can_view('promo'));
alter table public.stocks_daily enable row level security;
create policy "read_by_module" on public.stocks_daily for select to authenticated using (can_view('stock') or can_view('plan') or can_view('sum'));
alter table public.sales_plan enable row level security;
create policy "read_by_module" on public.sales_plan for select to authenticated using (can_view('plan') or can_view('sum'));
alter table public.fact_overrides enable row level security;
create policy "read_by_module" on public.fact_overrides for select to authenticated using (can_view('plan') or can_view('sum'));
alter table public.promo_posts enable row level security;
create policy "read_by_module" on public.promo_posts for select to authenticated using (can_view('promo'));
alter table public.payments enable row level security;
create policy "read_by_module" on public.payments for select to authenticated using (can_view('pay'));
alter table public.bank_tx enable row level security;
create policy "read_by_module" on public.bank_tx for select to authenticated using (can_view('bank') or can_view('fin'));
alter table public.bank_rules enable row level security;
create policy "read_by_module" on public.bank_rules for select to authenticated using (can_view('bank'));
alter table public.documents enable row level security;
create policy "read_by_module" on public.documents for select to authenticated using (can_view('fin') or can_view('pay'));
alter table public.report_overrides enable row level security;
create policy "read_by_module" on public.report_overrides for select to authenticated using (can_view('fin'));
alter table public.integrations enable row level security;
create policy "read_by_module" on public.integrations for select to authenticated using (can_view('api'));
alter table public.integration_secrets enable row level security;
-- integration_secrets: политик нет, из браузера недоступна

-- Сменить свое имя (страница «Мой профиль»)
create or replace function public.set_my_name(p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(trim(p_name)) = 0 or length(p_name) > 100 then raise exception 'Имя от 1 до 100 символов'; end if;
  update profiles set name = trim(p_name) where id = auth.uid();
end $$;
