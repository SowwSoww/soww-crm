-- Отчёт на созвон: недельные итоги внешней рекламы и PR-рассылки
begin;
create table public.call_weeks (
  week_start date primary key check (extract(isodow from week_start) = 1),
  clicks int check (clicks >= 0), carts int check (carts >= 0), orders int check (orders >= 0),
  buyouts int check (buyouts >= 0), pr_sent int check (pr_sent >= 0),
  note text, updated_at timestamptz not null default now()
);
alter table public.call_weeks enable row level security;
revoke all on public.call_weeks from anon;
grant select, insert, update on public.call_weeks to authenticated;
create policy "call_read" on public.call_weeks for select to authenticated using (can_view('call'));
create policy "call_insert" on public.call_weeks for insert to authenticated with check (can_edit('call'));
create policy "call_update" on public.call_weeks for update to authenticated using (can_edit('call')) with check (can_edit('call'));
create policy "settings_call" on public.settings for insert to authenticated with check (key = 'call_pr' and can_edit('call'));
create policy "settings_call_upd" on public.settings for update to authenticated using (key = 'call_pr' and can_edit('call')) with check (key = 'call_pr' and can_edit('call'));
insert into public.modules (id, name, grp, sort) values ('call', 'Отчёт на созвон', 'Обзор', 27);
-- Доступ у ролей такой же, как к разделу «Реклама и блогеры»
update public.role_presets set levels = levels || jsonb_build_object('call', levels->'promo') where levels ? 'promo';
-- Стартовые цифры из презентации SOWW за 22.12.2026
insert into public.settings (key, value) values ('call_pr', '{"plan": 100, "before": 35}');
insert into public.call_weeks (week_start, clicks, carts, orders, buyouts, pr_sent, note) values
  ('2026-12-07', 46, 19, 7, 7, null, 'цифры из предыдущей недельной презентации'),
  ('2026-12-14', 214, 69, 16, 16, 16, 'цифры из презентации, выгрузка WB за 13–22.12.2026');
commit;
