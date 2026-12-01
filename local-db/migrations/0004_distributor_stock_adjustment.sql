-- Audited, idempotent stock adjustment. All inventory writes remain server/RPC only.
alter table public.stock_movements add column idempotency_key uuid;
alter table public.stock_movements add column request_fingerprint jsonb;
create unique index stock_movements_adjustment_idempotency_idx
  on public.stock_movements (distributor_id, created_by, idempotency_key)
  where movement_type = 'adjustment' and idempotency_key is not null;

create function public.adjust_inventory_stock(
  p_distributor_id uuid,
  p_product_id uuid,
  p_delta integer,
  p_reason text,
  p_request_id uuid
) returns table(on_hand integer, reserved integer)
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_on_hand integer;
  v_reserved integer;
  v_fingerprint jsonb := jsonb_build_object('product_id', p_product_id::text, 'delta', p_delta, 'reason', btrim(p_reason));
  v_existing_fingerprint jsonb;
begin
  if v_user_id is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  select m.role into v_role from public.memberships m
    where m.distributor_id = p_distributor_id and m.user_id = v_user_id;
  if v_role is distinct from 'distributor' then
    raise exception using errcode = '42501', message = 'Only a distributor can adjust stock.';
  end if;
  if p_delta is null or p_delta = 0 or p_delta < -100000 or p_delta > 100000 then
    raise exception using errcode = '22023', message = 'Stock adjustment must be a non-zero whole number within 100,000 units.';
  end if;
  if p_request_id is null then raise exception using errcode = '22023', message = 'An idempotency request ID is required.'; end if;
  if p_reason is null or length(btrim(p_reason)) < 1 or length(p_reason) > 120 then
    raise exception using errcode = '22023', message = 'A stock adjustment reason of 1–120 characters is required.';
  end if;

  -- Serialize retries of the same action, then serialize stock changes per product.
  perform pg_advisory_xact_lock(hashtext('stock-adjust:' || p_distributor_id::text || ':' || v_user_id::text || ':' || p_request_id::text));
  select i.on_hand, i.reserved into v_on_hand, v_reserved
    from public.inventory i
    where i.distributor_id = p_distributor_id and i.product_id = p_product_id
    for update;
  if not found then raise exception using errcode = 'P0002', message = 'Inventory item was not found.'; end if;

  select sm.request_fingerprint into v_existing_fingerprint from public.stock_movements sm
      where sm.distributor_id = p_distributor_id and sm.created_by = v_user_id
        and sm.movement_type = 'adjustment' and sm.idempotency_key = p_request_id;
  if found then
    if v_existing_fingerprint is distinct from v_fingerprint then
      raise exception using errcode = '22023', message = 'The stock adjustment request ID was already used with different data.';
    end if;
    return query select v_on_hand, v_reserved;
    return;
  end if;
  if v_on_hand + p_delta < v_reserved then
    raise exception using errcode = '23514', message = 'Stock cannot be reduced below the quantity reserved for confirmed orders.';
  end if;

  update public.inventory i set on_hand = i.on_hand + p_delta, updated_at = now()
    where i.distributor_id = p_distributor_id and i.product_id = p_product_id
    returning i.on_hand, i.reserved into v_on_hand, v_reserved;
  insert into public.stock_movements (distributor_id, product_id, movement_type, on_hand_delta, reserved_delta, note, created_by, idempotency_key, request_fingerprint)
    values (p_distributor_id, p_product_id, 'adjustment', p_delta, 0, btrim(p_reason), v_user_id, p_request_id, v_fingerprint);
  return query select v_on_hand, v_reserved;
end;
$$;

revoke all on function public.adjust_inventory_stock(uuid, uuid, integer, text, uuid) from public, anon;
grant execute on function public.adjust_inventory_stock(uuid, uuid, integer, text, uuid) to authenticated;
