-- Отчёт на созвон: скрытые блоки (call_view) и ручные правки цифр (call_edits)
begin;
alter policy "settings_call" on public.settings with check (key in ('call_pr', 'call_view', 'call_edits') and can_edit('call'));
alter policy "settings_call_upd" on public.settings using (key in ('call_pr', 'call_view', 'call_edits') and can_edit('call')) with check (key in ('call_pr', 'call_view', 'call_edits') and can_edit('call'));
insert into public.settings (key, value) values
  ('call_view', '{"hidden": ["s.arts", "s.self", "s.exttable", "sales.Выкуплено", "ad.Показы", "ad.Клики", "ad.CTR", "ad.CPM"]}'),
  ('call_edits', '{}')
on conflict (key) do nothing;
commit;
