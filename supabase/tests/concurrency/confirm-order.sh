#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL to a disposable Supabase test database connection string.}"
PSQL_CMD=()
if [[ -n "${SUPABASE_PSQL_DOCKER_CONTAINER:-}" ]]; then
  command -v docker >/dev/null || { echo "docker is required for container-backed psql." >&2; exit 2; }
  PSQL_CMD=(docker exec -i "$SUPABASE_PSQL_DOCKER_CONTAINER" psql)
else
  command -v psql >/dev/null || { echo "psql is required, or set SUPABASE_PSQL_DOCKER_CONTAINER to a local Supabase database container." >&2; exit 2; }
  PSQL_CMD=(psql)
fi

uuid() { uuidgen | tr '[:upper:]' '[:lower:]'; }
DIST_ID="$(uuid)"
USER_ID="$(uuid)"
RETAILER_ID="$(uuid)"
PRODUCT_ID="$(uuid)"
REQUEST_ID_A="$(uuid)"
REQUEST_ID_B="$(uuid)"
SLUG="sutr-concurrency-${DIST_ID:0:8}"
TMP_DIR="$(mktemp -d)"

cleanup() {
  "${PSQL_CMD[@]}" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v d="$DIST_ID" -v u="$USER_ID" <<'SQL' >/dev/null || true
delete from public.stock_movements where distributor_id = :'d';
delete from public.order_items where distributor_id = :'d';
delete from public.orders where distributor_id = :'d';
delete from public.inventory where distributor_id = :'d';
delete from public.products where distributor_id = :'d';
delete from public.retailers where distributor_id = :'d';
delete from auth.users where id = :'u';
delete from public.distributors where id = :'d';
SQL
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

"${PSQL_CMD[@]}" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v d="$DIST_ID" -v u="$USER_ID" -v r="$RETAILER_ID" -v p="$PRODUCT_ID" -v slug="$SLUG" <<'SQL' >/dev/null
insert into public.distributors (id, name, slug) values (:'d', 'Concurrency test distributor', :'slug');
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values (:'u', null, 'authenticated', 'authenticated', :'u' || '@concurrency.sutr.invalid', '', now(), '{}', '{}', now(), now());
insert into public.memberships (user_id, distributor_id, role) values (:'u', :'d', 'distributor');
insert into public.retailers (id, distributor_id, name, city) values (:'r', :'d', 'Concurrency test shop', 'Jaipur');
insert into public.products (id, distributor_id, sku, name, unit, price_per_unit) values (:'p', :'d', 'CONCURRENCY-1', 'Concurrency test item', 'carton', 10);
insert into public.inventory (distributor_id, product_id, on_hand, reserved) values (:'d', :'p', 1, 0);
SQL

confirm_sql_a="select public.confirm_order('$DIST_ID'::uuid, '$RETAILER_ID'::uuid, '$REQUEST_ID_A'::uuid, jsonb_build_array(jsonb_build_object('product_id', '$PRODUCT_ID'::uuid, 'quantity', 1)));"
confirm_sql_b="select public.confirm_order('$DIST_ID'::uuid, '$RETAILER_ID'::uuid, '$REQUEST_ID_B'::uuid, jsonb_build_array(jsonb_build_object('product_id', '$PRODUCT_ID'::uuid, 'quantity', 1)));"
"${PSQL_CMD[@]}" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v d="$DIST_ID" -v u="$USER_ID" -v r="$RETAILER_ID" -v p="$PRODUCT_ID" \
  -c "select set_config('request.jwt.claim.sub', '$USER_ID', false); begin; select id from public.inventory where distributor_id = '$DIST_ID' and product_id = '$PRODUCT_ID' for update; select pg_sleep(1); $confirm_sql_a commit;" >"$TMP_DIR/one.log" 2>&1 &
first_pid=$!
sleep 0.2
set +e
"${PSQL_CMD[@]}" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v d="$DIST_ID" -v u="$USER_ID" -v r="$RETAILER_ID" -v p="$PRODUCT_ID" \
  -c "select set_config('request.jwt.claim.sub', '$USER_ID', false); $confirm_sql_b" >"$TMP_DIR/two.log" 2>&1
second_status=$?
wait "$first_pid"
first_status=$?
set -e

if [[ $first_status -eq 0 && $second_status -ne 0 ]]; then
  echo "PASS: one concurrent order reserved the single available unit; the other was rejected."
else
  cat "$TMP_DIR/one.log" "$TMP_DIR/two.log" >&2
  echo "FAIL: expected exactly one successful confirmation (first=$first_status second=$second_status)." >&2
  exit 1
fi

"${PSQL_CMD[@]}" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -v d="$DIST_ID" -v p="$PRODUCT_ID" -c \
  "do \$\$ begin if (select reserved from public.inventory where distributor_id = '$DIST_ID' and product_id = '$PRODUCT_ID') <> 1 then raise exception 'reservation invariant failed'; end if; if (select count(*) from public.orders where distributor_id = '$DIST_ID') <> 1 then raise exception 'order count invariant failed'; end if; end \$\$;" >/dev/null
echo "PASS: final inventory has exactly one reserved unit and one confirmed order."
