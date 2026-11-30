#!/usr/bin/env bash
# Ручная резервная копия и проверка восстановления.
#   SUPABASE_DB_URL='postgresql://postgres.xxx:ПАРОЛЬ@aws-0-...pooler.supabase.com:5432/postgres' ./scripts/backup.sh
# Проверка восстановления в локальную БД (нужен PostgreSQL 15+):
#   ./scripts/backup.sh restore-test backups/wms_2026-11-30.dump
set -euo pipefail
mkdir -p backups

if [[ "${1:-}" == "restore-test" ]]; then
  FILE=${2:?укажите файл дампа}
  dropdb --if-exists wms_restore_test && createdb wms_restore_test
  pg_restore --no-owner --no-privileges -d wms_restore_test --schema=public --schema=private "$FILE" || true
  psql -d wms_restore_test -Atc "select 'товаров: '||count(*) from public.products union all
                                select 'операций: '||count(*) from public.operations union all
                                select 'сумма остатков: '||coalesce(sum(qty_available),0) from public.stock_balances"
  echo "Сравните эти числа с данными на сайте (Главная, Отчёт «Остатки»)."
  exit 0
fi

: "${SUPABASE_DB_URL:?задайте SUPABASE_DB_URL}"
FILE="backups/wms_$(date +%Y-%m-%d_%H%M).dump"
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=private --schema=auth --schema=storage -f "$FILE"
echo "Готово: $FILE ($(du -h "$FILE" | cut -f1))"
