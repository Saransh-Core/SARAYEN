-- Retried client requests must return their original order, not reserve stock twice.
-- The original transaction remains intact behind an unexposed schema; the public
-- RPC validates and serializes requests before delegating to that transaction.
alter table public.orders
  add column idempotency_key uuid,
  add column request_fingerprint jsonb,
  add constraint orders_idempotency_pair_check check (
    (idempotency_key is null and request_fingerprint is null)
    or (idempotency_key is not null and request_fingerprint is not null)
  );

create unique index orders_idempotency_unique
  on public.orders (distributor_id, created_by, idempotency_key)
  where idempotency_key is not null;

alter function public.confirm_order(uuid, uuid, jsonb) set schema private;
revoke all on function private.confirm_order(uuid, uuid, jsonb) from public, anon, authenticated;

create function public.confirm_order(
  p_distributor_id uuid,
  p_retailer_id uuid,
  p_request_id uuid,
  p_lines jsonb
) returns uuid
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_order_id uuid;
  v_fingerprint jsonb;
  v_existing_fingerprint jsonb;
begin
  if v_user_id is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'An idempotency request ID is required.'; end if;
  select m.role into v_role from public.memberships m
    where m.distributor_id = p_distributor_id and m.user_id = v_user_id;
  if v_role is null or v_role not in ('distributor', 'salesman', 'retailer') then
    raise exception using errcode = '42501', message = 'Order confirmation is not allowed for this role or distributor.';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Provide an order lines array.';
  end if;
  if jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 100 then
    raise exception using errcode = '22023', message = 'Provide between 1 and 100 order lines.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) as item
    where jsonb_typeof(item -> 'product_id') is distinct from 'string'
      or jsonb_typeof(item -> 'quantity') is distinct from 'number'
      or coalesce(item ->> 'quantity', '') !~ '^[0-9]+$'
  ) then raise exception using errcode = '22023', message = 'Each order line needs a product UUID and a whole-number quantity.'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    where l.product_id is null or l.quantity is null or l.quantity <= 0 or l.quantity > 1000000
  ) then raise exception using errcode = '22023', message = 'Order quantities must be positive whole numbers within the allowed limit.'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    group by l.product_id having count(*) > 1
  ) then raise exception using errcode = '22023', message = 'Each product may appear only once in an order.'; end if;

  if v_role = 'retailer' and not exists (
    select 1 from public.memberships m where m.user_id = v_user_id and m.distributor_id = p_distributor_id and m.retailer_id = p_retailer_id
  ) then raise exception using errcode = '42501', message = 'Retailer membership does not match this order.'; end if;
  if v_role = 'salesman' and not exists (
    select 1 from public.retailers r where r.id = p_retailer_id and r.distributor_id = p_distributor_id and r.salesman_user_id = v_user_id
  ) then raise exception using errcode = '42501', message = 'This retailer is not assigned to the signed-in salesman.'; end if;

  select jsonb_build_object(
    'retailer_id', p_retailer_id,
    'lines', jsonb_agg(jsonb_build_object('product_id', l.product_id, 'quantity', l.quantity) order by l.product_id)
  ) into v_fingerprint
  from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer);

  -- Serialize only retries of the same user/request key; stock row locks still
  -- serialize competing requests with distinct keys in the underlying RPC.
  perform pg_advisory_xact_lock(hashtextextended(
    p_distributor_id::text || ':' || v_user_id::text || ':' || p_request_id::text, 0
  ));
  select o.id, o.request_fingerprint into v_order_id, v_existing_fingerprint
    from public.orders o
    where o.distributor_id = p_distributor_id and o.created_by = v_user_id and o.idempotency_key = p_request_id;
  if v_order_id is not null then
    if v_fingerprint is distinct from v_existing_fingerprint then
      raise exception using errcode = '23505', message = 'Idempotency key was already used for a different request.';
    end if;
    return v_order_id;
  end if;

  v_order_id := private.confirm_order(p_distributor_id, p_retailer_id, p_lines);
  update public.orders set idempotency_key = p_request_id, request_fingerprint = v_fingerprint where id = v_order_id;
  return v_order_id;
end;
$$;

revoke all on function public.confirm_order(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.confirm_order(uuid, uuid, uuid, jsonb) to authenticated;
