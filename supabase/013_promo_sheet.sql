-- Лист «Внешнее продвижение» → «Реклама и блогеры» и «Отчёт на созвон».
-- Скрипт таблицы присылает вкладку «Неделя: внешнее», триггер раскладывает её по promo_posts.
-- Строка: ключ, дата, блогер, площадка, товар, гонорар, товар ₽, доплата, подписчики, охват, переходы, корзины, заказы, выкупы, выручка.
-- Главный источник это лист: его цифры заменяют цифры CRM, пустая ячейка ничего не стирает. Публикации здесь никогда не удаляются.
alter table public.promo_posts add column if not exists src text unique;

create or replace function public.promo_from_sheet() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; k text; d date; pid int;
  today date := (now() at time zone 'Europe/Moscow')::date;
begin
  for r in select value from jsonb_array_elements(new.rows) loop
    k := r->>0; d := nullif(r->>1, '')::date;
    continue when coalesce(k, '') = '' or d is null; -- без даты ставить некуда
    select id into pid from promo_posts where src = k;
    if pid is null then -- то, что внесли руками раньше
      select id into pid from promo_posts
       where src is null and date = d and lower(ltrim(blogger, '@')) = split_part(k, '#', 1)
       order by id limit 1;
    end if;
    if pid is null then
      insert into promo_posts (date, blogger) values (d, r->>2) returning id into pid;
    end if;
    update promo_posts p set
      src = k, date = d, blogger = r->>2,
      status = case when d <= today then 'fact' else 'plan' end,
      platform = coalesce(nullif(r->>3, ''), p.platform), product_id = coalesce(nullif(r->>4, ''), p.product_id),
      fee = coalesce(nullif(r->>5, '')::numeric, p.fee), gift_rub = coalesce(nullif(r->>6, '')::numeric, p.gift_rub),
      delivery = coalesce(nullif(r->>7, '')::numeric, p.delivery),
      subscribers = coalesce(nullif(r->>8, '')::numeric::int, p.subscribers), reach = coalesce(nullif(r->>9, '')::numeric::int, p.reach),
      clicks = coalesce(nullif(r->>10, '')::numeric::int, p.clicks), carts = coalesce(nullif(r->>11, '')::numeric::int, p.carts),
      orders = coalesce(nullif(r->>12, '')::numeric::int, p.orders), buyouts = coalesce(nullif(r->>13, '')::numeric::int, p.buyouts),
      revenue = coalesce(nullif(r->>14, '')::numeric, p.revenue)
    where p.id = pid;
  end loop;
  return new;
exception when others then -- ошибка в листе не должна ломать отправку остальных вкладок
  raise warning 'promo_from_sheet: %', sqlerrm;
  return new;
end $$;
revoke execute on function public.promo_from_sheet() from public, anon, authenticated;

drop trigger if exists promo_from_sheet on public.sheet_reports;
create trigger promo_from_sheet after insert or update on public.sheet_reports
  for each row when (new.tab = 'Неделя: внешнее') execute function public.promo_from_sheet();
