#!/usr/bin/env bash
# ТЕСТ 4: одновременная выдача. Запускается после 10_business_tests.sql.
set -uo pipefail
DB=${DB:-wms_test}
P=${P:-psql -v ON_ERROR_STOP=1 -q}
SK=00000000-0000-0000-0000-00000000000c
AS_SK="set role authenticated; select set_config('request.jwt.claim.sub','$SK',false);"
TMP=$(mktemp -d)

$P -d "$DB" -Atc "
  set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',false);
  insert into products (sku, name_ru) values ('T-CON','Тест конкуренции'), ('T-MANY','Тест 20 потоков');
  select set_config('request.jwt.claim.sub','$SK',false);
  select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(), 'items', jsonb_build_array(
    jsonb_build_object('product_id', t_pid('T-CON'), 'quantity', 10),
    jsonb_build_object('product_id', t_pid('T-MANY'), 'quantity', 10))));" >/dev/null

issue() { # $1 sku, $2 qty, $3 request id, $4 sleep inside transaction
  $P -d "$DB" -Atc "$AS_SK begin;
    select post_issue(jsonb_build_object('client_request_id', '$3', 'company_id', t_company(),
      'recipient_name', 'Тест', 'items', jsonb_build_array(jsonb_build_object('product_id', t_pid('$1'), 'quantity', $2))));
    select pg_sleep($4); commit;" >/dev/null 2>&1 && echo ok || echo fail
}

# --- 1) два сотрудника одновременно выдают последние 10 единиц
issue T-CON 10 "$(cat /proc/sys/kernel/random/uuid)" 2 > "$TMP/a" &
issue T-CON 10 "$(cat /proc/sys/kernel/random/uuid)" 2 > "$TMP/b" &
wait
OKS=$(cat "$TMP/a" "$TMP/b" | grep -c ok)
LEFT=$($P -d "$DB" -Atc "select t_stock('T-CON')")
if [[ "$OKS" == 1 && "$LEFT" == "0.000" ]]; then echo "OK   ТЕСТ 4: из двух одновременных выдач по 10 прошла ровно одна, остаток 0";
else echo "FAIL ТЕСТ 4: успешных=$OKS, остаток=$LEFT"; exit 1; fi

# --- 2) 20 параллельных выдач по 1 шт при остатке 10
for i in $(seq 1 20); do issue T-MANY 1 "$(cat /proc/sys/kernel/random/uuid)" 0.2 > "$TMP/m$i" & done
wait
OKS=$(cat "$TMP"/m* | grep -c ok)
LEFT=$($P -d "$DB" -Atc "select t_stock('T-MANY')")
if [[ "$OKS" == 10 && "$LEFT" == "0.000" ]]; then echo "OK   20 параллельных выдач по 1 при остатке 10: прошло ровно 10, остаток 0";
else echo "FAIL 20 потоков: успешных=$OKS, остаток=$LEFT"; exit 1; fi

# --- 3) одна и та же операция отправлена дважды одновременно (повтор после обрыва связи)
$P -d "$DB" -Atc "$AS_SK select post_receipt(jsonb_build_object('client_request_id', gen_random_uuid(), 'items',
  jsonb_build_array(jsonb_build_object('product_id', t_pid('T-CON'), 'quantity', 5))))" >/dev/null
REQ=$(cat /proc/sys/kernel/random/uuid)
issue T-CON 1 "$REQ" 1 > "$TMP/d1" &
issue T-CON 1 "$REQ" 1 > "$TMP/d2" &
wait
CNT=$($P -d "$DB" -Atc "select count(*) from operations where client_request_id = '$REQ'")
LEFT=$($P -d "$DB" -Atc "select t_stock('T-CON')")
if [[ "$CNT" == 1 && "$LEFT" == "4.000" ]]; then echo "OK   Одновременный повтор одной операции: проведена один раз (остаток 5 → 4)";
else echo "FAIL дубль: операций=$CNT, остаток=$LEFT"; exit 1; fi
rm -rf "$TMP"
echo "ВСЕ ТЕСТЫ ПАРАЛЛЕЛЬНОСТИ ПРОЙДЕНЫ"
