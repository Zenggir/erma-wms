-- Обязательные сценарии из ТЗ + проверки безопасности.
-- Запуск: psql -v ON_ERROR_STOP=1 -f 10_business_tests.sql (на тестовой БД после миграций)
\set ON_ERROR_STOP 1
\set QUIET 1

-- ---------- служебные функции тестов ----------
create or replace function t_ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAIL: %', msg; end if;
  raise notice 'OK   %', msg;
end $$;
create or replace function t_stock(p_sku text) returns numeric language sql security definer as
$$ select coalesce(sum(b.qty_available), 0) from stock_balances b join products p on p.id = b.product_id where p.sku = p_sku $$;
create or replace function t_damaged(p_sku text) returns numeric language sql security definer as
$$ select coalesce(sum(b.qty_damaged), 0) from stock_balances b join products p on p.id = b.product_id where p.sku = p_sku $$;
create or replace function t_pid(p_sku text) returns uuid language sql security definer as
$$ select id from products where sku = p_sku $$;
create or replace function t_company() returns uuid language sql security definer as
$$ select id from companies where name = 'ТОО Тест-Строй' $$;
create or replace function t_expect_error(p_sql text, p_like text, msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FAIL: % — ожидалась ошибка, но операция прошла', msg;
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  if p_like is not null and sqlerrm not ilike p_like then
    raise exception 'FAIL: % — неожиданная ошибка: %', msg, sqlerrm;
  end if;
  raise notice 'OK   % → «%»', msg, sqlerrm;
end $$;
grant execute on all functions in schema public to authenticated;

-- ---------- пользователи (как при создании через Admin API) ----------
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'admin@sklad.local',  '{"role":"admin"}',       '{"full_name":"Администратор"}'),
 ('00000000-0000-0000-0000-00000000000b', 'boss@sklad.local',   '{"role":"manager"}',     '{"full_name":"Руководитель"}'),
 ('00000000-0000-0000-0000-00000000000c', 'sklad@sklad.local',  '{"role":"storekeeper"}', '{"full_name":"Складчик"}'),
 ('00000000-0000-0000-0000-00000000000d', 'hacker@sklad.local', '{}',                     '{"full_name":"Без роли"}');

select t_ok((select count(*) from profiles) = 3, 'Профили созданы только для пользователей с ролью');

-- ---------- админ создаёт товары и компанию ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into products (sku, name_ru, name_zh, unit_code, min_qty) values
  ('T-100', 'Ролик 270мм ø89', '托辊 270', 'шт', 20),
  ('T-010', 'Подшипник 312', null, 'шт', 0),
  ('T-RET', 'Плита щековая PE 600х900', null, 'шт', 0);
insert into companies (name, bin, created_by) values ('ТОО Тест-Строй', '123456789012', auth.uid());

-- ---------- складчик ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);

select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(),
  'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'quantity', 100))));
select t_ok(t_stock('T-100') = 100, 'Исходный приход 100');

-- ТЕСТ 1
select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(), 'invoice_number', 'НК-1',
  'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'quantity', 50, 'price', 1200))));
select t_ok(t_stock('T-100') = 150, 'ТЕСТ 1: 100 + приход 50 = 150');

-- ТЕСТ 2
select post_issue(jsonb_build_object('client_request_id', gen_random_uuid(), 'company_id', t_company(),
  'recipient_name', 'Иванов И.И.', 'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'quantity', 30))));
select t_ok(t_stock('T-100') = 120, 'ТЕСТ 2: 150 − выдача 30 = 120');

-- История: остаток до/после
select t_ok((select stock_before = 150 and stock_after = 120 from v_operation_items
              where type = 'issue' and sku = 'T-100' order by occurred_at desc limit 1),
            'История хранит остаток до (150) и после (120)');

-- ТЕСТ 3
select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(),
  'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-010'), 'quantity', 10))));
select t_expect_error(format($q$select post_issue(jsonb_build_object('client_request_id', gen_random_uuid(),
  'company_id', %L::uuid, 'recipient_name', 'Петров', 'items',
  jsonb_build_array(jsonb_build_object('product_id', %L::uuid, 'quantity', 15))))$q$, t_company(), t_pid('T-010')),
  '%Недостаточно%', 'ТЕСТ 3: выдать 15 при остатке 10 — запрещено');
select t_ok(t_stock('T-010') = 10, 'ТЕСТ 3: остаток не изменился (10)');

-- Две строки одного товара в одной выдаче не обходят проверку
select t_expect_error(format($q$select post_issue(jsonb_build_object('client_request_id', gen_random_uuid(),
  'company_id', %1$L::uuid, 'recipient_name', 'Петров', 'items', jsonb_build_array(
   jsonb_build_object('product_id', %2$L::uuid, 'quantity', 6), jsonb_build_object('product_id', %2$L::uuid, 'quantity', 6))))$q$,
   t_company(), t_pid('T-010')),
  '%Недостаточно%', 'Две строки по 6 при остатке 10 — запрещено');

-- Защита от дубля: повтор с тем же client_request_id
do $$
declare r1 jsonb; r2 jsonb; req uuid := gen_random_uuid();
begin
  r1 := post_receipt(jsonb_build_object('client_request_id', req, 'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'quantity', 5))));
  r2 := post_receipt(jsonb_build_object('client_request_id', req, 'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'quantity', 5))));
  perform t_ok((r2->>'duplicate')::boolean and r1->>'id' = r2->>'id' and t_stock('T-100') = 125,
               'Повторная отправка той же операции не проводит её второй раз');
end $$;

-- ТЕСТ 5: возврат
do $$
declare v_issue uuid; v_item uuid;
begin
  select operation_id, id into v_issue, v_item from v_operation_items where type = 'issue' and sku = 'T-100' limit 1;
  perform post_return(jsonb_build_object('client_request_id', gen_random_uuid(), 'issue_operation_id', v_issue,
     'reason', 'Не подошёл размер', 'items', jsonb_build_array(jsonb_build_object('source_item_id', v_item, 'quantity', 5, 'condition', 'good'))));
  perform t_ok(t_stock('T-100') = 130, 'ТЕСТ 5: возврат 5 исправных → остаток +5 (125 → 130)');

  perform post_return(jsonb_build_object('client_request_id', gen_random_uuid(), 'issue_operation_id', v_issue,
     'reason', 'Брак', 'items', jsonb_build_array(jsonb_build_object('source_item_id', v_item, 'quantity', 3, 'condition', 'damaged'))));
  perform t_ok(t_stock('T-100') = 130 and t_damaged('T-100') = 3,
               'Повреждённый возврат идёт в брак, доступный остаток не растёт');
  perform t_expect_error(format($q$select post_return(jsonb_build_object('client_request_id', gen_random_uuid(),
     'issue_operation_id', %L::uuid, 'reason', 'x', 'items', jsonb_build_array(jsonb_build_object('source_item_id', %L::uuid, 'quantity', 23))))$q$,
     v_issue, v_item), '%больше, чем выдано%', 'Вернуть больше, чем выдано (30−8=22) — запрещено');
  perform t_ok((select count(*) = 1 from get_returnable_items(v_issue) where remaining_qty = 22), 'Остаток к возврату по строке = 22');
end $$;

-- ---------- ТЕСТ 10: права ----------
select t_expect_error($q$update stock_balances set qty_available = 9999$q$, '%permission denied%',
  'ТЕСТ 10: складчик не может напрямую менять остаток');
select t_expect_error($q$insert into operations (number, type, warehouse_id, client_request_id, created_by)
  select 'X', 'receipt', id, gen_random_uuid(), auth.uid() from warehouses limit 1$q$, '%permission denied%',
  'Складчик не может вставить операцию в обход функций');
select t_expect_error($q$delete from operations$q$, '%permission denied%', 'Складчик не может удалить операцию');
update products set name_ru = 'взлом' where sku = 'T-100';   -- RLS: 0 строк
select t_ok((select name_ru from products where sku = 'T-100') <> 'взлом', 'Складчик не может редактировать карточку товара (RLS)');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);  -- руководитель
select t_expect_error(format($q$select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(),
  'items', jsonb_build_array(jsonb_build_object('product_id', %L::uuid, 'quantity', 1))))$q$, t_pid('T-100')),
  '%Недостаточно прав%', 'ТЕСТ 10: руководитель не может провести приход (защита от случайных изменений)');
select t_expect_error(format($q$select post_issue(jsonb_build_object('client_request_id', gen_random_uuid(),
  'company_id', %L::uuid, 'recipient_name', 'x', 'items', jsonb_build_array(jsonb_build_object('product_id', %L::uuid, 'quantity', 1))))$q$,
  t_company(), t_pid('T-100')), '%Недостаточно прав%', 'Руководитель не может оформить выдачу');
select t_ok((select count(*) from v_stock) = 3, 'Руководитель видит весь каталог');
select t_ok((select count(*) from audit_logs) > 0, 'Руководитель видит журнал действий');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);  -- без роли
select t_ok((select count(*) from products) = 0, 'Пользователь без роли не видит данные');
select t_expect_error($q$select dashboard_summary()$q$, '%Недостаточно прав%', 'Пользователь без роли не получает сводку');

reset role;
set role anon;
select t_expect_error($q$select * from products$q$, '%permission denied%', 'Анонимный доступ к таблицам закрыт');
select t_expect_error($q$select post_receipt('{}'::jsonb)$q$, '%permission denied%', 'Анонимный вызов функций закрыт');
reset role;

-- Даже суперпользователь не может бесследно удалить/изменить проведённую операцию
select t_expect_error($q$delete from operations$q$, '%запрещено%', 'Удаление операции запрещено триггером (даже для владельца БД)');
select t_expect_error($q$update operations set comment = 'исправил' $q$, '%нельзя изменять%', 'Изменение операции запрещено триггером');
select t_expect_error($q$update operation_items set quantity = 1$q$, '%нельзя%', 'Изменение строк операции запрещено');
select t_expect_error($q$delete from audit_logs$q$, '%нельзя%', 'Журнал действий нельзя удалить');
select t_expect_error($q$update stock_balances set qty_available = -1$q$, '%check%', 'Отрицательный остаток запрещён ограничением БД');

-- ---------- корректировка: запрос → подтверждение ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select set_config('t.adj', (request_adjustment(jsonb_build_object('client_request_id', gen_random_uuid(),
  'reason', 'Пересчёт: недостача', 'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('T-100'), 'delta', -10))))->>'id'), false);
select t_ok(t_stock('T-100') = 130, 'Запрос корректировки не меняет остаток до подтверждения');
select t_expect_error($q$select decide_adjustment(current_setting('t.adj')::uuid, true)$q$, '%Недостаточно прав%',
  'Складчик не может сам подтвердить корректировку');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select decide_adjustment(current_setting('t.adj')::uuid, true, 'Согласовано');
select t_ok(t_stock('T-100') = 120, 'Руководитель подтвердил корректировку −10 → 120');
select t_expect_error($q$select decide_adjustment(current_setting('t.adj')::uuid, true)$q$, '%уже рассмотрен%',
  'Повторно подтвердить нельзя');
select t_ok((select count(*) > 0 from notifications where type = 'adjustment_request'), 'Руководитель получил уведомление о запросе');

-- ---------- сторно ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
declare v_rc uuid; r jsonb;
begin
  select id into v_rc from operations where type = 'receipt' and invoice_number = 'НК-1';
  r := reverse_operation(v_rc, 'Ошибочно введено количество', gen_random_uuid());
  perform t_ok(t_stock('T-100') = 70, 'Сторно прихода 50: 120 → 70');
  perform t_ok((select reversed_by_id is not null from operations where id = v_rc), 'Исходная операция помечена как сторнированная');
  perform t_expect_error(format('select reverse_operation(%L::uuid, %L, gen_random_uuid())', v_rc, 'ещё раз'),
    '%уже сторнирована%', 'Двойное сторно запрещено');
end $$;
-- сторно выдачи с возвратами запрещено
select t_expect_error(format($q$select reverse_operation((select operation_id from v_operation_items where type='issue' and sku='T-100' limit 1),
  'x', gen_random_uuid())$q$), '%возвраты%', 'Сторно выдачи, по которой есть возвраты — запрещено');

-- ---------- инвентаризация ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select set_config('t.inv', inventory_start(null, 'Годовая')::text, false);
select inventory_count((select id from inventory_items where check_id = current_setting('t.inv')::uuid and product_id = t_pid('T-100')), 68, null, null);
select t_expect_error($q$select inventory_submit(current_setting('t.inv')::uuid)$q$, '%причину%', 'Без причины расхождения отправить нельзя');
select inventory_count((select id from inventory_items where check_id = current_setting('t.inv')::uuid and product_id = t_pid('T-100')), 68, 'Недостача 2 шт', null);
select inventory_count((select id from inventory_items where check_id = current_setting('t.inv')::uuid and product_id = t_pid('T-010')), 10, null, null);
select inventory_submit(current_setting('t.inv')::uuid);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select inventory_decide(current_setting('t.inv')::uuid, true, null);
select t_ok(t_stock('T-100') = 68 and t_stock('T-010') = 10, 'Инвентаризация: корректировка проведена только по расхождениям (70 → 68)');
select t_ok((select count(*) = 1 from operation_items i join inventory_checks c on c.adjustment_operation_id = i.operation_id
             where c.id = current_setting('t.inv')::uuid), 'Корректировка по инвентаризации содержит 1 строку');

-- ---------- ТЕСТ 8: импорт ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into import_batches (file_name, file_type, warehouse_id, created_by)
  select 'Склад 14.11.2026.docx', 'docx', id, auth.uid() from warehouses where is_default;
select set_config('t.batch', (select id::text from import_batches order by created_at desc limit 1), false);
select t_expect_error($q$select import_commit(current_setting('t.batch')::uuid, '[
   {"line":1,"action":"create","name_ru":"Ролик 270мм ø89","quantity":"5","unit":"шт"}]'::jsonb)$q$,
   '%уже есть в каталоге%', 'ТЕСТ 8: импорт не создаёт дубликат существующего товара');
select import_commit(current_setting('t.batch')::uuid, replace('[
   {"line":1,"action":"merge","product_id":"__PID__","name_ru":"Ролик 270мм ø89","quantity":"5","unit":"шт"},
   {"line":2,"action":"create","name_ru":"Лента транспортерная 1000мм","quantity":"1","unit":"рулон","location":"Склад Канат","comment":"1 рулон (100 м)"},
   {"line":3,"action":"create","name_ru":"Кирпич для ротора PF1214","quantity":"160","unit":"шт","location":"Склад Канат"},
   {"line":4,"action":"create","name_ru":"Звездочка двойная","quantity":"1","unit":"комп","location":"Ремдор контейнер"},
   {"line":5,"action":"skip","name_ru":"АБЗ LONGLI"},
   {"line":6,"action":"create","name_ru":"Подшипник 6312","quantity":"","unit":"шт"}
 ]', '__PID__', t_pid('T-100')::text)::jsonb);
select t_ok(true, 'Импорт с объединением/созданием/пропуском выполнен');
select t_ok((select count(*) from products) = 7, 'Создано ровно 4 новых товара (3 + 4 = 7)');
select t_ok((select qty_available from v_stock where name_ru = 'Кирпич для ротора PF1214') = 160, 'Количество 160 сохранено');
select t_ok((select qty_available from v_stock where name_ru = 'Лента транспортерная 1000мм') = 1
             and (select unit_code from products where name_ru = 'Лента транспортерная 1000мм') = 'рулон', 'Единица «рулон» сохранена');
select t_ok((select l.name from products p join storage_locations l on l.id = p.location_id where p.name_ru = 'Звездочка двойная') = 'Ремдор контейнер',
            'Место хранения «Ремдор контейнер» привязано');
select t_ok((select rows_created = 4 and rows_merged = 1 and rows_skipped = 1 and status = 'committed'
             from import_batches where id = current_setting('t.batch')::uuid), 'Журнал импорта сохранён');
select t_expect_error($q$select import_commit(current_setting('t.batch')::uuid, '[]'::jsonb)$q$, '%уже загружен%',
  'Повторная загрузка того же импорта запрещена');

select t_ok((dashboard_summary()->>'products_count')::int = 7, 'Главная: количество наименований из БД');
select t_ok(jsonb_array_length(dashboard_summary()->'chart') = 30, 'Главная: график за 30 дней');
select t_ok((select count(*) from v_operations) >= 10, 'История операций доступна');
reset role;
\echo 'ВСЕ ПОСЛЕДОВАТЕЛЬНЫЕ ТЕСТЫ ПРОЙДЕНЫ'
