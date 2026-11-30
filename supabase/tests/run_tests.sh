#!/usr/bin/env bash
# Полный прогон: чистая БД → миграции → тесты. Использование: PGURL=postgres://... ./run_tests.sh
set -euo pipefail
cd "$(dirname "$0")"
P="psql ${PGURL:-} -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists wms_test" -c "create database wms_test" >/dev/null
for f in 00_supabase_stub.sql ../migrations/*.sql; do $P -d wms_test -f "$f" >/dev/null; done
$P -d wms_test -f 10_business_tests.sql 2>&1 | grep -E "OK|FAIL|ERROR|ПРОЙДЕН" | sed 's/^.*NOTICE:  //'
DB=wms_test P="$P" ./20_concurrency_test.sh
