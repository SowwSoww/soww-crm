-- Этап 4: продажи по дням для Сводки и План/факт, редактирование плана.
create or replace function public.sales_daily(p_from date, p_to date)
returns table (d date, mp text, product_id text, qty bigint, amount numeric, cancelled bigint)
language sql stable security definer set search_path = public as $$
  select (o.created_at at time zone 'Europe/Moscow')::date, o.mp, coalesce(o.product_id, ''),
         coalesce(sum(o.qty) filter (where o.status is distinct from 'Отменен'), 0),
         coalesce(sum(o.amount) filter (where o.status is distinct from 'Отменен'), 0),
         count(*) filter (where o.status = 'Отменен')
  from orders o
  where (can_view('sum') or can_view('plan') or can_view('orders'))
    and o.created_at >= (p_from::timestamp at time zone 'Europe/Moscow')
    and o.created_at <  ((p_to + 1)::timestamp at time zone 'Europe/Moscow')
  group by 1, 2, 3
$$;
revoke execute on function public.sales_daily(date, date) from public, anon;
grant execute on function public.sales_daily(date, date) to authenticated;

-- План продаж: сумма на месяц по товару. date = первое число месяца, mp = '*'.
grant insert, update, delete on public.sales_plan to authenticated;
create policy "plan_insert" on public.sales_plan for insert to authenticated with check (can_edit('plan'));
create policy "plan_update" on public.sales_plan for update to authenticated using (can_edit('plan')) with check (can_edit('plan'));
create policy "plan_delete" on public.sales_plan for delete to authenticated using (can_edit('plan'));
