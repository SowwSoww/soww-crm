-- Этап 3: справочник товаров и его редактирование с сайта.
insert into public.products (id, name, cost, wb_nm_id, ozon_sku) values
  ('collagen', 'Коллаген', 383.33, 1504576448, 5680342442),
  ('chlorophyll', 'Хлорофилл', 371.17, 1504498838, 5680286314),
  ('inositol', 'Инозитол', 277.36, 1842343525, 5970501026),
  ('magncomplex', 'Комплекс магния', 281.76, 1934548058, 6113251775),
  ('multivitamin', 'Мультивитамины', 238.30, 2235706738, 6320640657),
  ('chrompicolinat', 'Пиколинат Хрома', 169.49, 2237994804, 6320640783)
on conflict (id) do update set name = excluded.name, cost = excluded.cost,
  wb_nm_id = excluded.wb_nm_id, ozon_sku = excluded.ozon_sku;

grant insert, update on public.products to authenticated;
create policy "products_insert" on public.products for insert to authenticated with check (can_edit('ref'));
create policy "products_update" on public.products for update to authenticated using (can_edit('ref')) with check (can_edit('ref'));
