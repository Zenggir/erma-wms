-- =====================================================================
-- Бизнес-логика: все изменения остатков — только здесь, транзакционно.
-- Внутренние функции лежат в схеме private (не доступна через API).
-- Публичные RPC — SECURITY DEFINER с явной проверкой роли.
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------------
-- Роли текущего пользователя
-- ---------------------------------------------------------------------
create or replace function public.app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and is_active
$$;

create or replace function public.has_role(variadic p_roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() = any (p_roles), false)
$$;

create or replace function private.require_role(p_roles text[]) returns uuid
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Требуется вход в систему' using errcode = '42501';
  end if;
  if not public.has_role(variadic p_roles) then
    raise exception 'Недостаточно прав для этого действия' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- Служебные функции
-- ---------------------------------------------------------------------
create or replace function private.audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default null)
returns void language sql set search_path = public as $$
  insert into audit_logs (user_id, action, entity, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_details)
$$;

create or replace function private.notify_roles(p_roles text[], p_type text, p_title text, p_body text,
                                                p_link text, p_exclude uuid default null)
returns void language sql set search_path = public as $$
  insert into notifications (recipient_id, type, title, body, link)
  select id, p_type, p_title, p_body, p_link
  from profiles
  where is_active and role = any (p_roles) and id is distinct from p_exclude
$$;

create or replace function private.notify_user(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language sql set search_path = public as $$
  insert into notifications (recipient_id, type, title, body, link)
  select id, p_type, p_title, p_body, p_link from profiles where id = p_user and is_active
$$;

create or replace function private.next_number(p_prefix text) returns text
language plpgsql set search_path = public as $$
declare
  v_year int := extract(year from (now() at time zone 'Asia/Almaty'))::int;
  v_val  int;
begin
  insert into operation_counters (prefix, year, last_value) values (p_prefix, v_year, 1)
  on conflict (prefix, year) do update set last_value = operation_counters.last_value + 1
  returning last_value into v_val;
  return p_prefix || '-' || v_year || '-' || lpad(v_val::text, 5, '0');
end $$;

create or replace function private.default_warehouse() returns uuid
language plpgsql stable set search_path = public as $$
declare v uuid;
begin
  select id into v from warehouses where is_default and is_active limit 1;
  if v is null then raise exception 'Не настроен склад по умолчанию'; end if;
  return v;
end $$;

create or replace function private.fmt(n numeric) returns text
language sql immutable as $$ select coalesce(trim_scale(n)::text, '0') $$;

create or replace function private.check_product(p_product uuid, p_allow_archived boolean default false)
returns products language plpgsql stable set search_path = public as $$
declare v products;
begin
  select * into v from products where id = p_product;
  if not found then raise exception 'Товар не найден (%)', p_product; end if;
  if v.is_archived and not p_allow_archived then
    raise exception 'Товар «%» находится в архиве', v.name_ru;
  end if;
  return v;
end $$;

create or replace function private.parse_qty(p_value text, p_line bigint) returns numeric
language plpgsql immutable as $$
declare v numeric;
begin
  begin
    v := replace(btrim(p_value), ',', '.')::numeric;
  exception when others then
    raise exception 'Строка %: неверное количество «%»', p_line, p_value;
  end;
  if v is null or v <= 0 then
    raise exception 'Строка %: количество должно быть больше нуля', p_line;
  end if;
  if v > 1000000000 then
    raise exception 'Строка %: слишком большое количество', p_line;
  end if;
  return round(v, 3);
end $$;

-- ---------------------------------------------------------------------
-- Атомарное изменение остатка (строка блокируется FOR UPDATE)
-- ---------------------------------------------------------------------
create or replace function private.apply_stock(p_product uuid, p_wh uuid, p_kind stock_kind, p_delta numeric,
                                               out o_before numeric, out o_after numeric)
language plpgsql set search_path = public as $$
declare
  v_name text; v_unit text; v_min numeric;
begin
  insert into stock_balances (product_id, warehouse_id) values (p_product, p_wh)
  on conflict do nothing;

  select case when p_kind = 'available' then qty_available else qty_damaged end
    into o_before
    from stock_balances
   where product_id = p_product and warehouse_id = p_wh
   for update;

  o_after := o_before + p_delta;

  if o_after < 0 then
    select name_ru, unit_code into v_name, v_unit from products where id = p_product;
    raise exception 'Недостаточно товара «%»: % % %, требуется % %',
      v_name,
      case when p_kind = 'available' then 'доступно' else 'в браке' end,
      private.fmt(o_before), v_unit, private.fmt(-p_delta), v_unit
      using errcode = 'P0001', hint = 'insufficient_stock';
  end if;

  if p_kind = 'available' then
    update stock_balances set qty_available = o_after, updated_at = now()
     where product_id = p_product and warehouse_id = p_wh;
  else
    update stock_balances set qty_damaged = o_after, updated_at = now()
     where product_id = p_product and warehouse_id = p_wh;
  end if;

  -- уведомления о низком остатке (только при пересечении порога)
  if p_kind = 'available' and p_delta < 0 then
    select name_ru, min_qty, unit_code into v_name, v_min, v_unit from products where id = p_product;
    if o_after = 0 then
      perform private.notify_roles(array['admin','manager','storekeeper'], 'out_of_stock',
        'Товар закончился', v_name, '/products/' || p_product);
    elsif v_min > 0 and o_after <= v_min and o_before > v_min then
      perform private.notify_roles(array['admin','manager','storekeeper'], 'low_stock',
        'Остаток ниже минимального',
        format('%s: осталось %s %s (минимум %s)', v_name, private.fmt(o_after), v_unit, private.fmt(v_min)),
        '/products/' || p_product);
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Создание шапки операции с защитой от дублей (client_request_id)
-- ---------------------------------------------------------------------
create or replace function private.begin_operation(p_type operation_type, p_prefix text, p jsonb, p_actor uuid,
                                                   p_status operation_status default 'posted',
                                                   out o_id uuid, out o_number text, out o_duplicate boolean)
language plpgsql set search_path = public as $$
declare
  v_req uuid;
  v_wh  uuid;
begin
  begin
    v_req := nullif(p->>'client_request_id', '')::uuid;
  exception when others then
    raise exception 'Неверный идентификатор операции';
  end;
  if v_req is null then
    raise exception 'Не передан идентификатор операции (client_request_id)';
  end if;

  select id, number into o_id, o_number from operations where client_request_id = v_req;
  if found then o_duplicate := true; return; end if;

  v_wh := coalesce(nullif(p->>'warehouse_id', '')::uuid, private.default_warehouse());

  begin
    o_number := private.next_number(p_prefix);
    insert into operations (number, type, status, warehouse_id, to_warehouse_id, supplier_id, company_id,
                            recipient_name, recipient_phone, basis, invoice_number, reason, comment,
                            related_operation_id, inventory_check_id, import_batch_id,
                            client_request_id, created_by, posted_at)
    values (o_number, p_type, p_status, v_wh,
            nullif(p->>'to_warehouse_id', '')::uuid,
            nullif(p->>'supplier_id', '')::uuid,
            nullif(p->>'company_id', '')::uuid,
            nullif(btrim(p->>'recipient_name'), ''),
            nullif(btrim(p->>'recipient_phone'), ''),
            nullif(btrim(p->>'basis'), ''),
            nullif(btrim(p->>'invoice_number'), ''),
            nullif(btrim(p->>'reason'), ''),
            nullif(btrim(p->>'comment'), ''),
            nullif(p->>'related_operation_id', '')::uuid,
            nullif(p->>'inventory_check_id', '')::uuid,
            nullif(p->>'import_batch_id', '')::uuid,
            v_req, p_actor,
            case when p_status = 'posted' then now() end)
    returning id into o_id;
  exception when unique_violation then
    -- параллельный повтор той же операции: возвращаем уже проведённую
    select id, number into o_id, o_number from operations where client_request_id = v_req;
    if found then o_duplicate := true; return; end if;
    raise;
  end;
  o_duplicate := false;
end $$;

create or replace function private.op_result(p_id uuid, p_number text, p_duplicate boolean)
returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'number', p_number, 'duplicate', p_duplicate)
$$;

-- =====================================================================
-- ПРИХОД
-- =====================================================================
create or replace function public.post_receipt(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v       record;
  r       record;
  s       record;
  v_wh    uuid;
  v_qty   numeric;
  v_price numeric;
  v_n     int := 0;
begin
  if nullif(p->>'supplier_id', '') is not null
     and not exists (select 1 from suppliers where id = (p->>'supplier_id')::uuid) then
    raise exception 'Поставщик не найден';
  end if;

  select * into v from private.begin_operation('receipt', 'ПР', p, v_actor);
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;

  select warehouse_id into v_wh from operations where id = v.o_id;

  for r in
    select t.item, t.ord
      from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) with ordinality as t(item, ord)
     order by t.item->>'product_id', t.ord          -- единый порядок блокировок
  loop
    perform private.check_product((r.item->>'product_id')::uuid);
    v_qty   := private.parse_qty(r.item->>'quantity', r.ord);
    v_price := nullif(r.item->>'price', '')::numeric;
    select * into s from private.apply_stock((r.item->>'product_id')::uuid, v_wh, 'available', v_qty);
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta,
                                 stock_kind, price, stock_before, stock_after, comment)
    values (v.o_id, r.ord, (r.item->>'product_id')::uuid, v_wh, v_qty, v_qty,
            'available', v_price, s.o_before, s.o_after, nullif(btrim(r.item->>'comment'), ''));
    update products set last_receipt_at = now() where id = (r.item->>'product_id')::uuid;
    v_n := v_n + 1;
  end loop;

  if v_n = 0 then raise exception 'Добавьте хотя бы один товар'; end if;

  perform private.audit('operation.post', 'operation', v.o_id::text,
                        jsonb_build_object('type', 'receipt', 'number', v.o_number, 'lines', v_n));
  perform private.notify_roles(array['admin','manager'], 'receipt', 'Новое поступление',
    format('%s: %s поз.', v.o_number, v_n), '/operations/' || v.o_id, v_actor);
  return private.op_result(v.o_id, v.o_number, false);
end $$;

-- =====================================================================
-- ВЫДАЧА
-- =====================================================================
create or replace function public.post_issue(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v       record;
  r       record;
  s       record;
  v_wh    uuid;
  v_qty   numeric;
  v_n     int := 0;
  v_company text;
begin
  select name into v_company from companies
   where id = nullif(p->>'company_id', '')::uuid and is_active;
  if v_company is null then raise exception 'Выберите компанию-получателя'; end if;
  if coalesce(btrim(p->>'recipient_name'), '') = '' then
    raise exception 'Укажите ФИО получателя';
  end if;

  select * into v from private.begin_operation('issue', 'РС', p, v_actor);
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;

  select warehouse_id into v_wh from operations where id = v.o_id;

  for r in
    select t.item, t.ord
      from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) with ordinality as t(item, ord)
     order by t.item->>'product_id', t.ord
  loop
    perform private.check_product((r.item->>'product_id')::uuid);
    v_qty := private.parse_qty(r.item->>'quantity', r.ord);
    -- блокировка строки остатка + проверка «нельзя выдать больше, чем есть»
    select * into s from private.apply_stock((r.item->>'product_id')::uuid, v_wh, 'available', -v_qty);
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta,
                                 stock_kind, stock_before, stock_after, comment)
    values (v.o_id, r.ord, (r.item->>'product_id')::uuid, v_wh, v_qty, -v_qty,
            'available', s.o_before, s.o_after, nullif(btrim(r.item->>'comment'), ''));
    v_n := v_n + 1;
  end loop;

  if v_n = 0 then raise exception 'Добавьте хотя бы один товар'; end if;

  perform private.audit('operation.post', 'operation', v.o_id::text,
                        jsonb_build_object('type', 'issue', 'number', v.o_number, 'lines', v_n, 'company', v_company));
  perform private.notify_roles(array['admin','manager'], 'issue', 'Новая выдача',
    format('%s → %s: %s поз.', v.o_number, v_company, v_n), '/operations/' || v.o_id, v_actor);
  return private.op_result(v.o_id, v.o_number, false);
end $$;

-- Позиции выдачи, доступные для возврата
create or replace function public.get_returnable_items(p_issue_id uuid)
returns table (item_id uuid, product_id uuid, name_ru text, sku text, unit_code text,
               issued_qty numeric, returned_qty numeric, remaining_qty numeric)
language sql stable security invoker set search_path = public as $$
  select i.id, i.product_id, p.name_ru, p.sku, p.unit_code, i.quantity,
         coalesce(rt.qty, 0), i.quantity - coalesce(rt.qty, 0)
    from operation_items i
    join operations o on o.id = i.operation_id
    join products p   on p.id = i.product_id
    left join lateral (
      select sum(ri.quantity) qty
        from operation_items ri
        join operations ro on ro.id = ri.operation_id
       where ri.source_item_id = i.id and ro.status = 'posted' and ro.reversed_by_id is null
    ) rt on true
   where i.operation_id = p_issue_id and o.type = 'issue'
   order by i.line_no
$$;

-- =====================================================================
-- ВОЗВРАТ (исправный → доступный остаток, повреждённый → брак)
-- =====================================================================
create or replace function public.post_return(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor  uuid := private.require_role(array['admin','storekeeper']);
  v_issue  operations;
  v        record;
  r        record;
  s        record;
  src      operation_items;
  v_qty    numeric;
  v_done   numeric;
  v_cond   item_condition;
  v_n      int := 0;
  v_pname  text;
begin
  select * into v_issue from operations where id = nullif(p->>'issue_operation_id', '')::uuid for update;
  if not found or v_issue.type <> 'issue' then raise exception 'Исходная выдача не найдена'; end if;
  if v_issue.status <> 'posted' or v_issue.reversed_by_id is not null then
    raise exception 'Выдача % отменена — возврат по ней невозможен', v_issue.number;
  end if;
  if coalesce(btrim(p->>'reason'), '') = '' then raise exception 'Укажите причину возврата'; end if;

  select * into v from private.begin_operation('return', 'ВЗ',
      p || jsonb_build_object('company_id', v_issue.company_id,
                              'related_operation_id', v_issue.id,
                              'warehouse_id', v_issue.warehouse_id), v_actor);
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;

  for r in
    select t.item, t.ord
      from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) with ordinality as t(item, ord)
     order by t.item->>'source_item_id', t.ord
  loop
    select * into src from operation_items
     where id = nullif(r.item->>'source_item_id', '')::uuid and operation_id = v_issue.id
       for update;                                    -- сериализуем возвраты по строке
    if not found then raise exception 'Строка %: позиция не относится к выдаче %', r.ord, v_issue.number; end if;

    v_qty  := private.parse_qty(r.item->>'quantity', r.ord);
    v_cond := coalesce(nullif(r.item->>'condition', ''), 'good')::item_condition;

    select coalesce(sum(ri.quantity), 0) into v_done
      from operation_items ri join operations ro on ro.id = ri.operation_id
     where ri.source_item_id = src.id and ro.status = 'posted' and ro.reversed_by_id is null;

    if v_qty > src.quantity - v_done then
      select name_ru into v_pname from products where id = src.product_id;
      raise exception 'Нельзя вернуть больше, чем выдано: «%» выдано %, уже возвращено %, вы указали %',
        v_pname, private.fmt(src.quantity), private.fmt(v_done), private.fmt(v_qty);
    end if;

    select * into s from private.apply_stock(src.product_id, src.warehouse_id,
        case when v_cond = 'good' then 'available' else 'damaged' end::stock_kind, v_qty);

    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind,
                                 condition, stock_before, stock_after, source_item_id, comment)
    values (v.o_id, r.ord, src.product_id, src.warehouse_id, v_qty, v_qty,
            case when v_cond = 'good' then 'available' else 'damaged' end::stock_kind,
            v_cond, s.o_before, s.o_after, src.id, nullif(btrim(r.item->>'comment'), ''));
    v_n := v_n + 1;
  end loop;

  if v_n = 0 then raise exception 'Выберите хотя бы одну позицию для возврата'; end if;

  perform private.audit('operation.post', 'operation', v.o_id::text,
    jsonb_build_object('type', 'return', 'number', v.o_number, 'issue', v_issue.number, 'lines', v_n));
  perform private.notify_roles(array['admin','manager'], 'return', 'Возврат товара',
    format('%s по выдаче %s', v.o_number, v_issue.number), '/operations/' || v.o_id, v_actor);
  return private.op_result(v.o_id, v.o_number, false);
end $$;

-- =====================================================================
-- КОРРЕКТИРОВКА: запрос складчика → подтверждение руководителя/админа
-- =====================================================================
create or replace function public.request_adjustment(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v       record;
  r       record;
  v_wh    uuid;
  v_delta numeric;
  v_n     int := 0;
begin
  if coalesce(btrim(p->>'reason'), '') = '' then raise exception 'Укажите причину корректировки'; end if;

  select * into v from private.begin_operation('adjustment', 'КР', p, v_actor, 'pending');
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;
  select warehouse_id into v_wh from operations where id = v.o_id;

  for r in
    select t.item, t.ord from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) with ordinality as t(item, ord)
  loop
    perform private.check_product((r.item->>'product_id')::uuid, true);
    begin
      v_delta := round(replace(r.item->>'delta', ',', '.')::numeric, 3);
    exception when others then
      raise exception 'Строка %: неверное значение изменения', r.ord;
    end;
    if v_delta is null or v_delta = 0 then raise exception 'Строка %: изменение не может быть нулевым', r.ord; end if;
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind, comment)
    values (v.o_id, r.ord, (r.item->>'product_id')::uuid, v_wh, abs(v_delta), v_delta,
            coalesce(nullif(r.item->>'stock_kind', ''), 'available')::stock_kind,
            nullif(btrim(r.item->>'comment'), ''));
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Добавьте хотя бы один товар'; end if;

  perform private.audit('adjustment.request', 'operation', v.o_id::text,
                        jsonb_build_object('number', v.o_number, 'lines', v_n, 'reason', p->>'reason'));
  perform private.notify_roles(array['admin','manager'], 'adjustment_request', 'Запрос на корректировку',
    format('%s: %s', v.o_number, p->>'reason'), '/adjustments', v_actor);
  return private.op_result(v.o_id, v.o_number, false);
end $$;

create or replace function private.post_pending_items(p_op uuid) returns void
language plpgsql set search_path = public as $$
declare it record; s record;
begin
  perform set_config('wms.allow_item_update', 'on', true);
  for it in select * from operation_items where operation_id = p_op order by product_id, stock_kind, line_no loop
    select * into s from private.apply_stock(it.product_id, it.warehouse_id, it.stock_kind, it.delta);
    update operation_items set stock_before = s.o_before, stock_after = s.o_after where id = it.id;
  end loop;
  perform set_config('wms.allow_item_update', 'off', true);
end $$;

create or replace function public.decide_adjustment(p_operation_id uuid, p_approve boolean, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','manager']);
  v_op    operations;
begin
  select * into v_op from operations where id = p_operation_id for update;
  if not found or v_op.type <> 'adjustment' then raise exception 'Запрос на корректировку не найден'; end if;
  if v_op.status <> 'pending' then raise exception 'Запрос % уже рассмотрен', v_op.number; end if;
  if not p_approve and coalesce(btrim(p_comment), '') = '' then
    raise exception 'Укажите причину отклонения';
  end if;

  if p_approve then
    perform private.post_pending_items(v_op.id);
  end if;

  perform set_config('wms.allow_op_update', 'on', true);
  update operations
     set status = case when p_approve then 'posted' else 'rejected' end::operation_status,
         posted_at = case when p_approve then now() end,
         decided_by = v_actor, decided_at = now(), decision_comment = nullif(btrim(p_comment), '')
   where id = v_op.id;
  perform set_config('wms.allow_op_update', 'off', true);

  perform private.audit(case when p_approve then 'adjustment.approve' else 'adjustment.reject' end,
                        'operation', v_op.id::text, jsonb_build_object('number', v_op.number, 'comment', p_comment));
  perform private.notify_user(v_op.created_by, 'adjustment_decided',
    case when p_approve then 'Корректировка подтверждена' else 'Корректировка отклонена' end,
    v_op.number || coalesce(': ' || p_comment, ''), '/operations/' || v_op.id);
  return private.op_result(v_op.id, v_op.number, false);
end $$;

-- =====================================================================
-- СТОРНО — отмена ошибочной операции обратными движениями (только админ)
-- =====================================================================
create or replace function public.reverse_operation(p_operation_id uuid, p_reason text, p_client_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin']);
  v_op    operations;
  v       record;
  it      record;
  s       record;
  v_n     int := 0;
begin
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Укажите причину сторнирования'; end if;

  -- повтор того же запроса
  select id, number into v from operations where client_request_id = p_client_request_id;
  if found then return private.op_result(v.id, v.number, true); end if;

  select * into v_op from operations where id = p_operation_id for update;
  if not found then raise exception 'Операция не найдена'; end if;
  if v_op.status <> 'posted' then raise exception 'Можно сторнировать только проведённую операцию'; end if;
  if v_op.type = 'reversal' then raise exception 'Сторнирующую операцию отменить нельзя'; end if;
  if v_op.reversed_by_id is not null then raise exception 'Операция % уже сторнирована', v_op.number; end if;
  if v_op.type = 'issue' and exists (
      select 1 from operations r where r.related_operation_id = v_op.id and r.type = 'return'
         and r.status = 'posted' and r.reversed_by_id is null) then
    raise exception 'По выдаче % есть возвраты — сначала сторнируйте их', v_op.number;
  end if;

  select * into v from private.begin_operation('reversal', 'СТ',
    jsonb_build_object('client_request_id', p_client_request_id, 'warehouse_id', v_op.warehouse_id,
                       'company_id', v_op.company_id, 'supplier_id', v_op.supplier_id,
                       'related_operation_id', v_op.id, 'reason', p_reason,
                       'comment', 'Сторно операции ' || v_op.number), v_actor);
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;

  for it in select * from operation_items where operation_id = v_op.id order by product_id, stock_kind, line_no loop
    select * into s from private.apply_stock(it.product_id, it.warehouse_id, it.stock_kind, -it.delta);
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind,
                                 condition, price, stock_before, stock_after, comment)
    values (v.o_id, it.line_no, it.product_id, it.warehouse_id, it.quantity, -it.delta, it.stock_kind,
            it.condition, it.price, s.o_before, s.o_after, 'Сторно строки ' || it.line_no);
    v_n := v_n + 1;
  end loop;

  perform set_config('wms.allow_op_update', 'on', true);
  update operations set reversed_by_id = v.o_id where id = v_op.id;
  perform set_config('wms.allow_op_update', 'off', true);

  perform private.audit('operation.reverse', 'operation', v_op.id::text,
    jsonb_build_object('number', v_op.number, 'reversal', v.o_number, 'reason', p_reason));
  perform private.notify_roles(array['admin','manager'], 'reversal', 'Операция сторнирована',
    format('%s отменена операцией %s: %s', v_op.number, v.o_number, p_reason), '/operations/' || v.o_id, v_actor);
  return private.op_result(v.o_id, v.o_number, false);
end $$;

-- =====================================================================
-- ПЕРЕМЕЩЕНИЕ между складами (для будущих складов)
-- =====================================================================
create or replace function public.post_transfer(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v record; r record; s record; v_from uuid; v_to uuid; v_qty numeric; v_n int := 0;
begin
  select * into v from private.begin_operation('transfer', 'ПМ', p, v_actor);
  if v.o_duplicate then return private.op_result(v.o_id, v.o_number, true); end if;
  select warehouse_id, to_warehouse_id into v_from, v_to from operations where id = v.o_id;

  for r in
    select t.item, t.ord from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) with ordinality as t(item, ord)
     order by t.item->>'product_id', t.ord
  loop
    perform private.check_product((r.item->>'product_id')::uuid);
    v_qty := private.parse_qty(r.item->>'quantity', r.ord);
    select * into s from private.apply_stock((r.item->>'product_id')::uuid, v_from, 'available', -v_qty);
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind, stock_before, stock_after)
    values (v.o_id, r.ord * 2 - 1, (r.item->>'product_id')::uuid, v_from, v_qty, -v_qty, 'available', s.o_before, s.o_after);
    select * into s from private.apply_stock((r.item->>'product_id')::uuid, v_to, 'available', v_qty);
    insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind, stock_before, stock_after)
    values (v.o_id, r.ord * 2, (r.item->>'product_id')::uuid, v_to, v_qty, v_qty, 'available', s.o_before, s.o_after);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'Добавьте хотя бы один товар'; end if;
  perform private.audit('operation.post', 'operation', v.o_id::text, jsonb_build_object('type', 'transfer', 'number', v.o_number));
  return private.op_result(v.o_id, v.o_number, false);
end $$;

-- =====================================================================
-- ИНВЕНТАРИЗАЦИЯ
-- =====================================================================
create or replace function public.inventory_start(p_warehouse_id uuid default null, p_comment text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v_wh uuid := coalesce(p_warehouse_id, private.default_warehouse());
  v_id uuid;
  v_num text;
begin
  if exists (select 1 from inventory_checks where warehouse_id = v_wh and status in ('in_progress','submitted')) then
    raise exception 'На складе уже идёт инвентаризация — завершите её';
  end if;
  v_num := private.next_number('ИНВ');
  insert into inventory_checks (number, warehouse_id, comment, started_by)
  values (v_num, v_wh, nullif(btrim(p_comment), ''), v_actor) returning id into v_id;

  insert into inventory_items (check_id, product_id, system_qty)
  select v_id, p.id, coalesce(b.qty_available, 0)
    from products p
    left join stock_balances b on b.product_id = p.id and b.warehouse_id = v_wh
   where not p.is_archived;

  perform private.audit('inventory.start', 'inventory_check', v_id::text, jsonb_build_object('number', v_num));
  return v_id;
end $$;

create or replace function public.inventory_count(p_item_id uuid, p_counted numeric, p_reason text default null,
                                                  p_comment text default null)
returns inventory_items language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v_item  inventory_items;
  v_check inventory_checks;
  v_sys   numeric;
begin
  select * into v_item from inventory_items where id = p_item_id for update;
  if not found then raise exception 'Позиция инвентаризации не найдена'; end if;
  select * into v_check from inventory_checks where id = v_item.check_id;
  if v_check.status <> 'in_progress' then raise exception 'Инвентаризация % не в работе', v_check.number; end if;
  if p_counted is not null and p_counted < 0 then raise exception 'Фактический остаток не может быть отрицательным'; end if;

  -- учётный остаток фиксируется в момент пересчёта позиции
  select coalesce(qty_available, 0) into v_sys from stock_balances
   where product_id = v_item.product_id and warehouse_id = v_check.warehouse_id;

  update inventory_items
     set counted_qty = round(p_counted, 3),
         system_qty  = coalesce(v_sys, 0),
         reason      = nullif(btrim(p_reason), ''),
         comment     = nullif(btrim(p_comment), ''),
         counted_by  = case when p_counted is null then null else v_actor end,
         counted_at  = case when p_counted is null then null else now() end
   where id = p_item_id
  returning * into v_item;
  return v_item;
end $$;

create or replace function public.inventory_submit(p_check_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v_check inventory_checks;
  v_missing int;
begin
  select * into v_check from inventory_checks where id = p_check_id for update;
  if not found or v_check.status <> 'in_progress' then raise exception 'Инвентаризация не в работе'; end if;
  select count(*) into v_missing from inventory_items
   where check_id = p_check_id and counted_qty is not null and diff <> 0 and coalesce(btrim(reason), '') = '';
  if v_missing > 0 then
    raise exception 'Укажите причину расхождения для всех позиций с разницей (осталось: %)', v_missing;
  end if;
  if not exists (select 1 from inventory_items where check_id = p_check_id and counted_qty is not null) then
    raise exception 'Не пересчитано ни одной позиции';
  end if;
  update inventory_checks set status = 'submitted', submitted_at = now() where id = p_check_id;
  perform private.audit('inventory.submit', 'inventory_check', p_check_id::text, jsonb_build_object('number', v_check.number));
  perform private.notify_roles(array['admin','manager'], 'inventory_submitted', 'Инвентаризация завершена',
    v_check.number || ' ожидает подтверждения', '/inventory/' || p_check_id, v_actor);
end $$;

create or replace function public.inventory_decide(p_check_id uuid, p_approve boolean, p_comment text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','manager']);
  v_check inventory_checks;
  v       record;
  it      record;
  s       record;
  v_n     int := 0;
  v_op_id uuid;
  v_op_no text;
begin
  select * into v_check from inventory_checks where id = p_check_id for update;
  if not found or v_check.status <> 'submitted' then raise exception 'Инвентаризация не ожидает подтверждения'; end if;

  if not p_approve then
    if coalesce(btrim(p_comment), '') = '' then raise exception 'Укажите, что нужно исправить'; end if;
    update inventory_checks set status = 'in_progress', decision_comment = p_comment,
           decided_by = v_actor, decided_at = now() where id = p_check_id;
    perform private.audit('inventory.return_to_work', 'inventory_check', p_check_id::text, jsonb_build_object('comment', p_comment));
    perform private.notify_user(v_check.started_by, 'inventory_returned', 'Инвентаризация возвращена на доработку',
      v_check.number || ': ' || p_comment, '/inventory/' || p_check_id);
    return jsonb_build_object('status', 'in_progress');
  end if;

  if exists (select 1 from inventory_items where check_id = p_check_id and counted_qty is not null and diff <> 0) then
    select * into v from private.begin_operation('adjustment', 'КР',
      jsonb_build_object('client_request_id', p_check_id, 'warehouse_id', v_check.warehouse_id,
                         'inventory_check_id', p_check_id,
                         'reason', 'Инвентаризация ' || v_check.number,
                         'comment', p_comment), v_actor);
    v_op_id := v.o_id; v_op_no := v.o_number;
    for it in select * from inventory_items
               where check_id = p_check_id and counted_qty is not null and diff <> 0
               order by product_id loop
      v_n := v_n + 1;
      select * into s from private.apply_stock(it.product_id, v_check.warehouse_id, 'available', it.diff);
      insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind,
                                   stock_before, stock_after, comment)
      values (v_op_id, v_n, it.product_id, v_check.warehouse_id, abs(it.diff), it.diff, 'available',
              s.o_before, s.o_after, it.reason);
    end loop;
    perform set_config('wms.allow_op_update', 'on', true);
    update operations set decided_by = v_actor, decided_at = now() where id = v_op_id;
    perform set_config('wms.allow_op_update', 'off', true);
  end if;

  update inventory_checks set status = 'approved', decided_by = v_actor, decided_at = now(),
         decision_comment = nullif(btrim(p_comment), ''), adjustment_operation_id = v_op_id
   where id = p_check_id;

  perform private.audit('inventory.approve', 'inventory_check', p_check_id::text,
    jsonb_build_object('number', v_check.number, 'adjustment', v_op_no, 'lines', v_n));
  perform private.notify_user(v_check.started_by, 'inventory_approved', 'Инвентаризация подтверждена',
    v_check.number || case when v_n > 0 then ', корректировка ' || v_op_no else ', расхождений нет' end,
    '/inventory/' || p_check_id);
  return jsonb_build_object('status', 'approved', 'operation_id', v_op_id, 'number', v_op_no, 'lines', v_n);
end $$;

create or replace function public.inventory_cancel(p_check_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_actor uuid := private.require_role(array['admin','storekeeper']);
begin
  update inventory_checks set status = 'cancelled', decided_by = v_actor, decided_at = now()
   where id = p_check_id and status in ('in_progress', 'submitted');
  if not found then raise exception 'Инвентаризацию нельзя отменить'; end if;
  perform private.audit('inventory.cancel', 'inventory_check', p_check_id::text, null);
end $$;

-- =====================================================================
-- ИМПОРТ КАТАЛОГА (подтверждённые строки из предпросмотра)
-- rows: [{line, action:'create'|'merge'|'skip', product_id?, name_ru, name_zh, sku,
--         quantity, unit, category, location, description, comment}]
-- =====================================================================
create or replace function public.import_commit(p_batch_id uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin']);
  v_batch import_batches;
  r       record;
  v       record;
  s       record;
  v_name  text;
  v_sku   text;
  v_qty   numeric;
  v_unit  text;
  v_cat   uuid;
  v_loc   uuid;
  v_pid   uuid;
  v_dup   text;
  v_created int := 0; v_merged int := 0; v_skipped int := 0; v_line int := 0;
  v_op    uuid;
  v_opnum text;
begin
  select * into v_batch from import_batches where id = p_batch_id for update;
  if not found then raise exception 'Импорт не найден'; end if;
  if v_batch.status <> 'preview' then raise exception 'Этот импорт уже %',
    case v_batch.status when 'committed' then 'загружен' when 'cancelled' then 'отменён' else 'завершён с ошибкой' end;
  end if;

  for r in select t.item, t.ord from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as t(item, ord) loop
    if coalesce(r.item->>'action', 'create') = 'skip' then
      v_skipped := v_skipped + 1; continue;
    end if;

    v_name := nullif(btrim(regexp_replace(coalesce(r.item->>'name_ru', ''), '\s+', ' ', 'g')), '');
    v_sku  := nullif(btrim(r.item->>'sku'), '');
    if v_name is null and coalesce(r.item->>'action', 'create') = 'create' then
      raise exception 'Строка %: пустое наименование', coalesce(r.item->>'line', r.ord::text);
    end if;

    v_qty := 0;
    if nullif(btrim(r.item->>'quantity'), '') is not null then
      begin
        v_qty := round(replace(btrim(r.item->>'quantity'), ',', '.')::numeric, 3);
      exception when others then
        raise exception 'Строка %: неверное количество «%»', coalesce(r.item->>'line', r.ord::text), r.item->>'quantity';
      end;
      if v_qty < 0 then raise exception 'Строка %: отрицательное количество', coalesce(r.item->>'line', r.ord::text); end if;
    end if;

    if r.item->>'action' = 'merge' then
      v_pid := nullif(r.item->>'product_id', '')::uuid;
      if v_pid is null or not exists (select 1 from products where id = v_pid) then
        raise exception 'Строка %: не выбран существующий товар для объединения', coalesce(r.item->>'line', r.ord::text);
      end if;
      v_merged := v_merged + 1;
    else
      -- защита от дублей на сервере
      if v_sku is not null then
        select name_ru into v_dup from products where lower(btrim(sku)) = lower(v_sku);
        if found then
          raise exception 'Строка %: артикул «%» уже есть у товара «%» — выберите «Объединить» или «Пропустить»',
            coalesce(r.item->>'line', r.ord::text), v_sku, v_dup;
        end if;
      end if;
      if exists (select 1 from products where lower(btrim(name_ru)) = lower(v_name) and not is_archived) then
        raise exception 'Строка %: товар «%» уже есть в каталоге — выберите «Объединить» или «Пропустить»',
          coalesce(r.item->>'line', r.ord::text), v_name;
      end if;

      v_unit := coalesce(nullif(btrim(r.item->>'unit'), ''), 'шт');
      insert into units (code, name) values (v_unit, v_unit) on conflict do nothing;

      v_cat := null;
      if nullif(btrim(r.item->>'category'), '') is not null then
        insert into categories (name) values (btrim(r.item->>'category')) on conflict do nothing;
        select id into v_cat from categories where lower(name) = lower(btrim(r.item->>'category'));
      end if;

      v_loc := null;
      if nullif(btrim(r.item->>'location'), '') is not null then
        insert into storage_locations (warehouse_id, name) values (v_batch.warehouse_id, btrim(r.item->>'location'))
        on conflict do nothing;
        select id into v_loc from storage_locations
         where warehouse_id = v_batch.warehouse_id and name = btrim(r.item->>'location');
      end if;

      insert into products (sku, name_ru, name_zh, name_extra, category_id, equipment_type, unit_code,
                            location_id, description, specs, created_by)
      values (v_sku, v_name, nullif(btrim(r.item->>'name_zh'), ''), nullif(btrim(r.item->>'name_extra'), ''),
              v_cat, nullif(r.item->>'equipment_type', ''), v_unit, v_loc,
              nullif(btrim(r.item->>'description'), ''), nullif(btrim(r.item->>'specs'), ''), v_actor)
      returning id into v_pid;
      v_created := v_created + 1;
    end if;

    if v_qty > 0 then
      if v_op is null then
        select * into v from private.begin_operation('opening', 'НО',
          jsonb_build_object('client_request_id', p_batch_id, 'warehouse_id', v_batch.warehouse_id,
                             'import_batch_id', p_batch_id,
                             'comment', 'Импорт файла «' || v_batch.file_name || '»'), v_actor);
        v_op := v.o_id; v_opnum := v.o_number;
      end if;
      v_line := v_line + 1;
      select * into s from private.apply_stock(v_pid, v_batch.warehouse_id, 'available', v_qty);
      insert into operation_items (operation_id, line_no, product_id, warehouse_id, quantity, delta, stock_kind,
                                   stock_before, stock_after, comment)
      values (v_op, v_line, v_pid, v_batch.warehouse_id, v_qty, v_qty, 'available', s.o_before, s.o_after,
              nullif(btrim(r.item->>'comment'), ''));
    end if;
  end loop;

  update import_batches
     set status = 'committed', finished_at = now(), operation_id = v_op,
         rows_total = jsonb_array_length(coalesce(p_rows, '[]'::jsonb)),
         rows_created = v_created, rows_merged = v_merged, rows_skipped = v_skipped,
         result = jsonb_build_object('operation_number', v_opnum, 'stock_lines', v_line)
   where id = p_batch_id;

  perform private.audit('import.commit', 'import_batch', p_batch_id::text,
    jsonb_build_object('file', v_batch.file_name, 'created', v_created, 'merged', v_merged,
                       'skipped', v_skipped, 'operation', v_opnum));
  return jsonb_build_object('created', v_created, 'merged', v_merged, 'skipped', v_skipped,
                            'operation_id', v_op, 'operation_number', v_opnum);
end $$;

create or replace function public.import_cancel(p_batch_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_actor uuid := private.require_role(array['admin']);
begin
  update import_batches set status = 'cancelled', finished_at = now()
   where id = p_batch_id and status = 'preview';
  if not found then raise exception 'Импорт нельзя отменить'; end if;
  perform private.audit('import.cancel', 'import_batch', p_batch_id::text, null);
end $$;

-- =====================================================================
-- Вложения: мягкое удаление (файл остаётся для истории)
-- =====================================================================
create or replace function public.delete_attachment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := private.require_role(array['admin','storekeeper']);
  v_att attachments;
begin
  select * into v_att from attachments where id = p_id and deleted_at is null for update;
  if not found then raise exception 'Файл не найден'; end if;
  if not public.has_role('admin')
     and not (v_att.uploaded_by = v_actor and v_att.created_at > now() - interval '24 hours') then
    raise exception 'Удалить файл может только администратор или автор в течение 24 часов';
  end if;
  update attachments set deleted_at = now(), deleted_by = v_actor where id = p_id;
  perform private.audit('attachment.delete', 'attachment', p_id::text,
    jsonb_build_object('file', v_att.file_name, 'operation_id', v_att.operation_id));
end $$;

-- =====================================================================
-- Отметка уведомлений прочитанными
-- =====================================================================
create or replace function public.mark_notifications_read(p_ids bigint[] default null) returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now()
   where recipient_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids))
$$;

-- =====================================================================
-- Главная: показатели из базы
-- =====================================================================
create or replace function public.dashboard_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month_start timestamptz := date_trunc('month', now() at time zone 'Asia/Almaty') at time zone 'Asia/Almaty';
  v_result jsonb;
begin
  perform private.require_role(array['admin','manager','storekeeper']);
  with st as (
    select p.id, p.min_qty, coalesce(sum(b.qty_available), 0) qty
      from products p left join stock_balances b on b.product_id = p.id
     where not p.is_archived group by p.id, p.min_qty
  )
  select jsonb_build_object(
    'products_count', (select count(*) from st),
    'units_total',    (select coalesce(sum(qty), 0) from st),
    'low_stock',      (select count(*) from st where min_qty > 0 and qty > 0 and qty <= min_qty),
    'out_of_stock',   (select count(*) from st where qty = 0),
    'receipts_month', (select count(*) from operations where type = 'receipt' and status = 'posted'
                         and reversed_by_id is null and occurred_at >= v_month_start),
    'issues_month',   (select count(*) from operations where type = 'issue' and status = 'posted'
                         and reversed_by_id is null and occurred_at >= v_month_start),
    'pending_adjustments', (select count(*) from operations where type = 'adjustment' and status = 'pending'),
    'chart', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'receipts', coalesce(x.rc, 0), 'issues', coalesce(x.ic, 0)) order by d), '[]'::jsonb)
        from generate_series((now() at time zone 'Asia/Almaty')::date - 29, (now() at time zone 'Asia/Almaty')::date, interval '1 day') d
        left join (
          select (occurred_at at time zone 'Asia/Almaty')::date dd,
                 count(*) filter (where type = 'receipt') rc,
                 count(*) filter (where type = 'issue') ic
            from operations
           where status = 'posted' and reversed_by_id is null
             and occurred_at >= now() - interval '31 days'
           group by 1
        ) x on x.dd = d::date
    ),
    'staff', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
        select pr.full_name, pr.role,
               count(o.id) filter (where o.type = 'receipt') receipts,
               count(o.id) filter (where o.type = 'issue')   issues,
               count(o.id) filter (where o.type = 'return')  returns,
               count(o.id) total,
               max(o.occurred_at) last_at
          from profiles pr
          left join operations o on o.created_by = pr.id and o.occurred_at >= v_month_start
         where pr.is_active
         group by pr.id, pr.full_name, pr.role
         order by count(o.id) desc
      ) t
    )
  ) into v_result;
  return v_result;
end $$;

-- =====================================================================
-- Представления (с правами вызывающего — RLS действует)
-- =====================================================================
create or replace view public.v_stock with (security_invoker = true) as
select p.id, p.sku, p.name_ru, p.name_zh, p.name_extra, p.category_id, c.name as category_name,
       p.equipment_type, et.name as equipment_name, p.unit_code, p.min_qty,
       p.location_id, l.name as location_name, p.location_note, p.specs, p.description,
       p.is_archived, p.created_at, p.updated_at, p.last_receipt_at, p.qr_token,
       coalesce(b.qty_available, 0) as qty_available,
       coalesce(b.qty_damaged, 0)   as qty_damaged,
       case when coalesce(b.qty_available, 0) = 0 then 'out'
            when p.min_qty > 0 and coalesce(b.qty_available, 0) <= p.min_qty then 'low'
            else 'ok' end as stock_status,
       (select a.path from attachments a
         where a.product_id = p.id and a.kind = 'product_photo' and a.deleted_at is null
         order by a.created_at limit 1) as photo_path
  from products p
  left join (select product_id, sum(qty_available) qty_available, sum(qty_damaged) qty_damaged
               from stock_balances group by product_id) b on b.product_id = p.id
  left join categories c         on c.id = p.category_id
  left join equipment_types et   on et.code = p.equipment_type
  left join storage_locations l  on l.id = p.location_id;

create or replace view public.v_operations with (security_invoker = true) as
select o.*,
       w.name  as warehouse_name,
       s.name  as supplier_name,
       c.name  as company_name, c.bin as company_bin,
       cp.full_name as created_by_name,
       dp.full_name as decided_by_name,
       ro.number as related_number,
       rv.number as reversed_by_number,
       (select count(*)  from operation_items i where i.operation_id = o.id) as items_count,
       (select coalesce(sum(i.quantity), 0) from operation_items i where i.operation_id = o.id) as total_qty,
       (select count(*)  from attachments a where a.operation_id = o.id and a.deleted_at is null) as attachments_count
  from operations o
  join warehouses w      on w.id = o.warehouse_id
  left join suppliers s  on s.id = o.supplier_id
  left join companies c  on c.id = o.company_id
  left join profiles cp  on cp.id = o.created_by
  left join profiles dp  on dp.id = o.decided_by
  left join operations ro on ro.id = o.related_operation_id
  left join operations rv on rv.id = o.reversed_by_id;

create or replace view public.v_operation_items with (security_invoker = true) as
select i.*,
       o.number, o.type, o.status, o.occurred_at, o.company_id, c.name as company_name,
       o.supplier_id, s.name as supplier_name, o.created_by, cp.full_name as created_by_name,
       o.reversed_by_id, o.invoice_number, o.recipient_name, o.basis, o.reason, o.related_operation_id,
       p.name_ru, p.name_zh, p.sku, p.unit_code
  from operation_items i
  join operations o     on o.id = i.operation_id
  join products p       on p.id = i.product_id
  left join companies c on c.id = o.company_id
  left join suppliers s on s.id = o.supplier_id
  left join profiles cp on cp.id = o.created_by;

-- =====================================================================
-- Триггеры: неизменяемость операций, updated_at, журнал, профили
-- =====================================================================
create or replace function private.guard_operations() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Удаление операций запрещено. Используйте сторно.';
  end if;
  if coalesce(current_setting('wms.allow_op_update', true), 'off') <> 'on' then
    raise exception 'Проведённые операции нельзя изменять. Используйте сторно или возврат.';
  end if;
  -- разрешены только служебные поля
  if (to_jsonb(new) - array['status','posted_at','decided_by','decided_at','decision_comment','reversed_by_id'])
     is distinct from
     (to_jsonb(old) - array['status','posted_at','decided_by','decided_at','decision_comment','reversed_by_id']) then
    raise exception 'Изменение данных операции запрещено';
  end if;
  if old.status <> 'pending' and new.status <> old.status then
    raise exception 'Статус проведённой операции изменить нельзя';
  end if;
  if old.reversed_by_id is not null and new.reversed_by_id is distinct from old.reversed_by_id then
    raise exception 'Операция уже сторнирована';
  end if;
  return new;
end $$;

create trigger operations_guard before update or delete on operations
  for each row execute function private.guard_operations();

create or replace function private.guard_operation_items() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Удаление строк операций запрещено'; end if;
  if coalesce(current_setting('wms.allow_item_update', true), 'off') <> 'on'
     or (select status from operations where id = old.operation_id) <> 'pending'
     or (to_jsonb(new) - array['stock_before','stock_after']) is distinct from (to_jsonb(old) - array['stock_before','stock_after'])
  then
    raise exception 'Строки проведённых операций изменять нельзя';
  end if;
  return new;
end $$;

create trigger operation_items_guard before update or delete on operation_items
  for each row execute function private.guard_operation_items();

create or replace function private.guard_audit() returns trigger language plpgsql as $$
begin raise exception 'Журнал действий нельзя изменять'; end $$;
create trigger audit_logs_guard before update or delete on audit_logs
  for each row execute function private.guard_audit();

create or replace function private.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger products_touch  before update on products  for each row execute function private.touch_updated_at();
create trigger companies_touch before update on companies for each row execute function private.touch_updated_at();
create trigger suppliers_touch before update on suppliers for each row execute function private.touch_updated_at();
create trigger profiles_touch  before update on profiles  for each row execute function private.touch_updated_at();

create or replace function private.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_id  text  := coalesce(v_new->>'id', v_old->>'id', v_new->>'code', v_old->>'code', v_new->>'key', v_old->>'key');
begin
  if tg_op = 'UPDATE'
     and (v_old - array['updated_at','last_receipt_at']) = (v_new - array['updated_at','last_receipt_at']) then
    return new;
  end if;
  insert into audit_logs (user_id, action, entity, entity_id, details)
  values (auth.uid(), lower(tg_op), tg_table_name, v_id,
          case tg_op
            when 'INSERT' then jsonb_build_object('new', v_new)
            when 'DELETE' then jsonb_build_object('old', v_old)
            else jsonb_build_object('old', v_old, 'new', v_new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['products','categories','companies','suppliers','profiles','storage_locations',
                           'units','equipment_types','warehouses','settings','attachments'] loop
    execute format('create trigger %I after insert or update or delete on %I for each row execute function private.audit_row()',
                   t || '_audit', t);
  end loop;
end $$;

-- Профиль создаётся при создании пользователя администратором.
-- Роль берётся только из app_metadata (её может задать лишь сервер).
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.raw_app_meta_data ? 'role'
     and new.raw_app_meta_data->>'role' in ('admin', 'manager', 'storekeeper') then
    insert into profiles (id, full_name, login, role)
    values (new.id,
            coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email),
            coalesce(nullif(new.raw_user_meta_data->>'login', ''), split_part(new.email, '@', 1)),
            new.raw_app_meta_data->>'role')
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Должен оставаться хотя бы один активный администратор
create or replace function private.keep_one_admin() returns trigger language plpgsql as $$
begin
  if old.role = 'admin' and old.is_active and (new.role <> 'admin' or not new.is_active)
     and not exists (select 1 from profiles where role = 'admin' and is_active and id <> old.id) then
    raise exception 'Нельзя отключить последнего администратора';
  end if;
  return new;
end $$;
create trigger profiles_keep_admin before update on profiles for each row execute function private.keep_one_admin();

-- Пользователь не может сам себе менять роль/активность (кроме админа через RLS)
create or replace function private.protect_profile_fields() returns trigger language plpgsql as $$
begin
  if not public.has_role('admin') and auth.uid() is not null
     and (new.role is distinct from old.role or new.is_active is distinct from old.is_active
          or new.login is distinct from old.login) then
    raise exception 'Недостаточно прав';
  end if;
  return new;
end $$;
create trigger profiles_protect before update on profiles for each row execute function private.protect_profile_fields();
