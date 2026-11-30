-- =====================================================================
-- Row Level Security и права доступа
-- Чтение — любому активному пользователю системы.
-- Изменение остатков и операций — ТОЛЬКО через RPC-функции (прямых прав нет).
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array['roles','profiles','warehouses','storage_locations','categories','equipment_types',
    'units','suppliers','companies','products','stock_balances','operation_counters','operations',
    'operation_items','attachments','inventory_checks','inventory_items','import_batches','audit_logs',
    'notifications','settings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

-- Чтение для всех активных пользователей
do $$
declare t text;
begin
  foreach t in array array['roles','profiles','warehouses','storage_locations','categories','equipment_types',
    'units','suppliers','companies','products','stock_balances','operations','operation_items',
    'attachments','inventory_checks','inventory_items','settings'] loop
    execute format('create policy %I on %I for select to authenticated using (public.app_role() is not null)',
                   t || '_read', t);
  end loop;
end $$;

-- Справочники: изменяет администратор
do $$
declare t text;
begin
  foreach t in array array['warehouses','storage_locations','categories','equipment_types','units','products','settings'] loop
    execute format('create policy %I on %I for insert to authenticated with check (public.has_role(''admin''))', t || '_admin_ins', t);
    execute format('create policy %I on %I for update to authenticated using (public.has_role(''admin'')) with check (public.has_role(''admin''))', t || '_admin_upd', t);
  end loop;
end $$;

-- Компании и поставщики: складчик может добавить прямо из формы, редактирует админ
create policy companies_ins on companies for insert to authenticated
  with check (public.has_role('admin','storekeeper') and created_by = auth.uid());
create policy companies_upd on companies for update to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));
create policy suppliers_ins on suppliers for insert to authenticated
  with check (public.has_role('admin','storekeeper') and created_by = auth.uid());
create policy suppliers_upd on suppliers for update to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- Профили: правит администратор (создание — через серверный API с service key)
create policy profiles_admin_upd on profiles for update to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- Вложения: загружают складчик и админ, удаление — функция delete_attachment
create policy attachments_ins on attachments for insert to authenticated
  with check (public.has_role('admin','storekeeper') and uploaded_by = auth.uid() and deleted_at is null);

-- Импорт: только администратор
create policy import_read on import_batches for select to authenticated using (public.has_role('admin','manager'));
create policy import_ins on import_batches for insert to authenticated
  with check (public.has_role('admin') and created_by = auth.uid() and status = 'preview');

-- Журнал действий: администратор и руководитель
create policy audit_read on audit_logs for select to authenticated using (public.has_role('admin','manager'));

-- Уведомления: только свои
create policy notifications_own on notifications for select to authenticated
  using (recipient_id = auth.uid());

-- Защита в глубину: прямые изменения критичных таблиц запрещены всем клиентам
revoke insert, update, delete, truncate on stock_balances, operations, operation_items, operation_counters,
  inventory_checks, inventory_items, audit_logs, notifications from authenticated;
revoke update, delete, truncate on attachments, import_batches from authenticated;
revoke delete, truncate on products, companies, suppliers, categories, units, equipment_types,
  storage_locations, warehouses, profiles, roles, settings from authenticated;
revoke insert, update on roles from authenticated;

-- Функции: только для вошедших пользователей
do $$
declare f text;
begin
  foreach f in array array[
    'post_receipt(jsonb)', 'post_issue(jsonb)', 'post_return(jsonb)', 'post_transfer(jsonb)',
    'request_adjustment(jsonb)', 'decide_adjustment(uuid, boolean, text)',
    'reverse_operation(uuid, text, uuid)', 'get_returnable_items(uuid)',
    'inventory_start(uuid, text)', 'inventory_count(uuid, numeric, text, text)', 'inventory_submit(uuid)',
    'inventory_decide(uuid, boolean, text)', 'inventory_cancel(uuid)',
    'import_commit(uuid, jsonb)', 'import_cancel(uuid)', 'delete_attachment(uuid)',
    'mark_notifications_read(bigint[])', 'dashboard_summary()', 'app_role()', 'has_role(text[])'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke all on all functions in schema private from public;

-- =====================================================================
-- Supabase Storage: приватный бакет для фото и документов
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wms-files', 'wms-files', false, 20971520,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy wms_files_read on storage.objects for select to authenticated
  using (bucket_id = 'wms-files' and public.app_role() is not null);
create policy wms_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'wms-files' and public.has_role('admin','storekeeper'));
create policy wms_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'wms-files' and public.has_role('admin'));
