-- Отчёт на созвон: свободная доска недели (текст и фото)
begin;
create table public.call_board (
  id uuid primary key default gen_random_uuid(),
  week_start date not null check (extract(isodow from week_start) = 1),
  kind text not null check (kind in ('text', 'photo')),
  body text not null default '' check (length(body) <= 20000),
  path text,
  color text not null default 'yellow',
  x int not null default 0, y int not null default 0,
  w int not null default 280, h int not null default 180, z int not null default 0,
  created_at timestamptz not null default now(),
  check ((kind = 'photo') = (path is not null))
);
create index call_board_week on public.call_board (week_start);
alter table public.call_board enable row level security;
revoke all on public.call_board from anon;
grant select, insert, update, delete on public.call_board to authenticated;
create policy "board_read" on public.call_board for select to authenticated using (can_view('call'));
create policy "board_insert" on public.call_board for insert to authenticated with check (can_edit('call'));
create policy "board_update" on public.call_board for update to authenticated using (can_edit('call')) with check (can_edit('call'));
create policy "board_delete" on public.call_board for delete to authenticated using (can_edit('call'));
-- Фото в закрытом хранилище: открываются только по временной ссылке тем, у кого есть доступ к разделу
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('call-board', 'call-board', false, 10485760, array['image/webp', 'image/png', 'image/jpeg']);
create policy "call_board_read" on storage.objects for select to authenticated using (bucket_id = 'call-board' and public.can_view('call'));
create policy "call_board_insert" on storage.objects for insert to authenticated with check (bucket_id = 'call-board' and public.can_edit('call'));
create policy "call_board_delete" on storage.objects for delete to authenticated using (bucket_id = 'call-board' and public.can_edit('call'));
commit;
