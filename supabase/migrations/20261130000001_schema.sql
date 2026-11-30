-- =====================================================================
-- WMS «Склад запчастей» — схема базы данных
-- Время хранится в UTC (timestamptz), отображается в Asia/Almaty.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------
-- Типы
-- ---------------------------------------------------------------------
create type operation_type as enum (
  'receipt',     -- приход
  'issue',       -- выдача (расход)
  'return',      -- возврат от компании
  'adjustment',  -- корректировка (в т.ч. по инвентаризации)
  'transfer',    -- перемещение между складами
  'reversal',    -- сторно (отмена ошибочной операции)
  'opening'      -- начальный остаток (импорт каталога)
);

create type operation_status as enum ('pending', 'posted', 'rejected');
create type stock_kind as enum ('available', 'damaged');
create type item_condition as enum ('good', 'damaged');

-- ---------------------------------------------------------------------
-- Роли и пользователи
-- ---------------------------------------------------------------------
create table roles (
  code text primary key check (code in ('admin', 'manager', 'storekeeper')),
  name text not null
);

create table profiles (
  id          uuid primary key references auth.users (id) on delete restrict,
  full_name   text not null,
  login       text unique,
  role        text not null references roles (code),
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Склады и места хранения
-- ---------------------------------------------------------------------
create table warehouses (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  address     text,
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index warehouses_one_default on warehouses (is_default) where is_default;

create table storage_locations (
  id            uuid primary key default gen_random_uuid(),
  warehouse_id  uuid not null references warehouses (id),
  name          text not null,
  comment       text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (warehouse_id, name)
);

-- ---------------------------------------------------------------------
-- Справочники
-- ---------------------------------------------------------------------
create table categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  parent_id   uuid references categories (id),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index categories_name_uq on categories (lower(name));

create table equipment_types (
  code       text primary key,
  name       text not null,
  sort_order int not null default 100,
  is_active  boolean not null default true
);

create table units (
  code       text primary key,       -- 'шт', 'м', 'комп' ...
  name       text not null,
  is_active  boolean not null default true
);

create table suppliers (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  bin             text,
  country         text,
  contact_person  text,
  phone           text,
  address         text,
  comment         text,
  is_active       boolean not null default true,
  created_by      uuid references profiles (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint suppliers_bin_format check (bin is null or bin ~ '^[0-9]{12}$')
);
create unique index suppliers_name_uq on suppliers (lower(btrim(name)));

create table companies (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  bin             text,
  contact_person  text,
  phone           text,
  address         text,
  comment         text,
  is_active       boolean not null default true,
  created_by      uuid references profiles (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint companies_bin_format check (bin is null or bin ~ '^[0-9]{12}$')
);
create unique index companies_bin_uq on companies (bin) where bin is not null;
create unique index companies_name_uq on companies (lower(btrim(name)));
create index companies_name_trgm on companies using gin (name gin_trgm_ops);

-- ---------------------------------------------------------------------
-- Товары
-- ---------------------------------------------------------------------
create table products (
  id                uuid primary key default gen_random_uuid(),
  sku               text,
  name_ru           text not null check (btrim(name_ru) <> ''),
  name_zh           text,
  name_extra        text,
  category_id       uuid references categories (id),
  equipment_type    text references equipment_types (code),
  unit_code         text not null default 'шт' references units (code),
  min_qty           numeric(14,3) not null default 0 check (min_qty >= 0),
  location_id       uuid references storage_locations (id),
  location_note     text,                  -- полка/стеллаж
  specs             text,
  description       text,
  qr_token          uuid not null unique default gen_random_uuid(),
  is_archived       boolean not null default false,
  last_receipt_at   timestamptz,
  created_by        uuid references profiles (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index products_sku_uq on products (lower(btrim(sku))) where sku is not null and btrim(sku) <> '';
create index products_name_trgm  on products using gin (name_ru gin_trgm_ops);
create index products_zh_trgm    on products using gin (name_zh gin_trgm_ops);
create index products_extra_trgm on products using gin (name_extra gin_trgm_ops);
create index products_sku_trgm   on products using gin (sku gin_trgm_ops);
create index products_category   on products (category_id);
create index products_archived   on products (is_archived);

-- Остатки: одна строка на товар и склад. Отрицательные остатки запрещены
-- на уровне ограничений базы (последний рубеж защиты).
create table stock_balances (
  product_id     uuid not null references products (id),
  warehouse_id   uuid not null references warehouses (id),
  qty_available  numeric(14,3) not null default 0 check (qty_available >= 0),
  qty_damaged    numeric(14,3) not null default 0 check (qty_damaged >= 0),
  updated_at     timestamptz not null default now(),
  primary key (product_id, warehouse_id)
);
create index stock_balances_wh on stock_balances (warehouse_id);

-- ---------------------------------------------------------------------
-- Операции (неизменяемые после проведения)
-- ---------------------------------------------------------------------
create table operation_counters (
  prefix      text not null,
  year        int  not null,
  last_value  int  not null default 0,
  primary key (prefix, year)
);

create table operations (
  id                      uuid primary key default gen_random_uuid(),
  number                  text not null unique,
  type                    operation_type not null,
  status                  operation_status not null default 'posted',
  warehouse_id            uuid not null references warehouses (id),
  to_warehouse_id         uuid references warehouses (id),      -- для перемещения
  occurred_at             timestamptz not null default now(),
  supplier_id             uuid references suppliers (id),
  company_id              uuid references companies (id),
  recipient_name          text,
  recipient_phone         text,
  basis                   text,          -- основание выдачи
  invoice_number          text,
  reason                  text,          -- причина возврата/корректировки/сторно
  comment                 text,
  related_operation_id    uuid references operations (id),  -- возврат→выдача, сторно→исходная
  reversed_by_id          uuid references operations (id),
  inventory_check_id      uuid,
  import_batch_id         uuid,
  client_request_id       uuid not null unique,              -- защита от дублей
  created_by              uuid not null references profiles (id),
  created_at              timestamptz not null default now(),
  posted_at               timestamptz,
  decided_by              uuid references profiles (id),
  decided_at              timestamptz,
  decision_comment        text,
  constraint op_issue_company check (type <> 'issue' or company_id is not null),
  constraint op_return_link   check (type <> 'return' or (company_id is not null and related_operation_id is not null)),
  constraint op_reversal_link check (type <> 'reversal' or related_operation_id is not null),
  constraint op_reason_needed check (type not in ('adjustment', 'reversal', 'return') or coalesce(btrim(reason), '') <> ''),
  constraint op_transfer_wh   check (type <> 'transfer' or (to_warehouse_id is not null and to_warehouse_id <> warehouse_id))
);
create index operations_type_date on operations (type, occurred_at desc);
create index operations_date      on operations (occurred_at desc);
create index operations_company   on operations (company_id, occurred_at desc);
create index operations_supplier  on operations (supplier_id, occurred_at desc);
create index operations_creator   on operations (created_by, occurred_at desc);
create index operations_status    on operations (status) where status = 'pending';
create index operations_related   on operations (related_operation_id);

create table operation_items (
  id                 uuid primary key default gen_random_uuid(),
  operation_id       uuid not null references operations (id),
  line_no            int not null,
  product_id         uuid not null references products (id),
  warehouse_id       uuid not null references warehouses (id),
  quantity           numeric(14,3) not null check (quantity > 0),
  delta              numeric(14,3) not null check (delta <> 0),  -- изменение остатка со знаком
  stock_kind         stock_kind not null default 'available',
  condition          item_condition,                           -- для возвратов
  price              numeric(14,2) check (price is null or price >= 0),
  stock_before       numeric(14,3),   -- заполняется при проведении
  stock_after        numeric(14,3),
  source_item_id     uuid references operation_items (id),     -- возврат → строка выдачи
  comment            text,
  unique (operation_id, line_no)
);
create index operation_items_product on operation_items (product_id);
create index operation_items_op      on operation_items (operation_id);
create index operation_items_source  on operation_items (source_item_id);

-- ---------------------------------------------------------------------
-- Вложения (файлы в Supabase Storage, здесь — ссылки и метаданные)
-- ---------------------------------------------------------------------
create table attachments (
  id                  uuid primary key default gen_random_uuid(),
  bucket              text not null default 'wms-files',
  path                text not null unique,
  file_name           text not null,
  mime_type           text not null,
  size_bytes          bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  kind                text not null default 'photo' check (kind in ('product_photo', 'photo', 'invoice', 'document')),
  operation_id        uuid references operations (id),
  product_id          uuid references products (id),
  company_id          uuid references companies (id),
  inventory_check_id  uuid,
  uploaded_by         uuid not null references profiles (id),
  created_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  deleted_by          uuid references profiles (id),
  constraint attachments_mime check (mime_type in (
    'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'))
);
create index attachments_op      on attachments (operation_id) where deleted_at is null;
create index attachments_product on attachments (product_id)   where deleted_at is null;
create index attachments_company on attachments (company_id)   where deleted_at is null;

-- ---------------------------------------------------------------------
-- Инвентаризация
-- ---------------------------------------------------------------------
create table inventory_checks (
  id                 uuid primary key default gen_random_uuid(),
  number             text not null unique,
  warehouse_id       uuid not null references warehouses (id),
  status             text not null default 'in_progress'
                     check (status in ('in_progress', 'submitted', 'approved', 'rejected', 'cancelled')),
  comment            text,
  started_by         uuid not null references profiles (id),
  started_at         timestamptz not null default now(),
  submitted_at       timestamptz,
  decided_by         uuid references profiles (id),
  decided_at         timestamptz,
  decision_comment   text,
  adjustment_operation_id uuid references operations (id)
);
create unique index inventory_one_open on inventory_checks (warehouse_id)
  where status in ('in_progress', 'submitted');

create table inventory_items (
  id            uuid primary key default gen_random_uuid(),
  check_id      uuid not null references inventory_checks (id),
  product_id    uuid not null references products (id),
  system_qty    numeric(14,3) not null,       -- учётный остаток на момент пересчёта
  counted_qty   numeric(14,3) check (counted_qty is null or counted_qty >= 0),
  diff          numeric(14,3) generated always as (counted_qty - system_qty) stored,
  reason        text,
  comment       text,
  counted_by    uuid references profiles (id),
  counted_at    timestamptz,
  unique (check_id, product_id)
);
create index inventory_items_check on inventory_items (check_id);

alter table operations  add constraint operations_inventory_fk foreign key (inventory_check_id) references inventory_checks (id);
alter table attachments add constraint attachments_inventory_fk foreign key (inventory_check_id) references inventory_checks (id);

-- ---------------------------------------------------------------------
-- Импорт
-- ---------------------------------------------------------------------
create table import_batches (
  id              uuid primary key default gen_random_uuid(),
  file_name       text not null,
  file_type       text not null check (file_type in ('docx', 'xlsx', 'csv')),
  source_path     text,              -- оригинал в Storage (не изменяется)
  status          text not null default 'preview'
                  check (status in ('preview', 'committed', 'cancelled', 'failed')),
  warehouse_id    uuid not null references warehouses (id),
  rows_total      int not null default 0,
  rows_created    int not null default 0,
  rows_merged     int not null default 0,
  rows_skipped    int not null default 0,
  parse_warnings  jsonb not null default '[]'::jsonb,
  result          jsonb,
  operation_id    uuid references operations (id),
  created_by      uuid not null references profiles (id),
  created_at      timestamptz not null default now(),
  finished_at     timestamptz
);
alter table operations add constraint operations_import_fk foreign key (import_batch_id) references import_batches (id);

-- ---------------------------------------------------------------------
-- Журнал действий, уведомления, настройки
-- ---------------------------------------------------------------------
create table audit_logs (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     uuid,
  action      text not null,
  entity      text not null,
  entity_id   text,
  details     jsonb
);
create index audit_logs_at     on audit_logs (at desc);
create index audit_logs_entity on audit_logs (entity, entity_id);
create index audit_logs_user   on audit_logs (user_id, at desc);

create table notifications (
  id            bigint generated always as identity primary key,
  recipient_id  uuid not null references profiles (id),
  type          text not null,
  title         text not null,
  body          text,
  link          text,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  telegram_sent_at timestamptz          -- для будущей интеграции с Telegram
);
create index notifications_recipient on notifications (recipient_id, created_at desc);
create index notifications_unread    on notifications (recipient_id) where read_at is null;

create table settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references profiles (id),
  updated_at  timestamptz not null default now()
);
