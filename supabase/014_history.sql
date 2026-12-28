-- История: действия на графике (settings, ключ history_events). Менять могут те, у кого правка «Динамики товаров» или «Отчёта на созвон».
drop policy if exists "settings_history" on public.settings;
drop policy if exists "settings_history_upd" on public.settings;
create policy "settings_history" on public.settings for insert to authenticated with check (key = 'history_events' and (can_edit('dyn') or can_edit('call')));
create policy "settings_history_upd" on public.settings for update to authenticated using (key = 'history_events' and (can_edit('dyn') or can_edit('call'))) with check (key = 'history_events' and (can_edit('dyn') or can_edit('call')));
insert into public.settings (key, value) values ('history_events', '[]') on conflict (key) do nothing;
