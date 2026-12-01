-- All writes here run as one PostgreSQL transaction per RPC call. No browser table writes.

create function public.confirm_order(p_distributor_id uuid, p_retailer_id uuid, p_lines jsonb)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_order_id uuid;
  v_count integer;
  v_expected integer;
  v_bad_product text;
begin
  if v_user_id is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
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

  if not exists (select 1 from public.retailers r where r.id = p_retailer_id and r.distributor_id = p_distributor_id) then
    raise exception using errcode = '22023', message = 'Retailer was not found in this distributor.';
  end if;
  if v_role = 'retailer' and not exists (
    select 1 from public.memberships m where m.user_id = v_user_id and m.distributor_id = p_distributor_id and m.retailer_id = p_retailer_id
  ) then raise exception using errcode = '42501', message = 'Retailer membership does not match this order.'; end if;
  if v_role = 'salesman' and not exists (
    select 1 from public.retailers r where r.id = p_retailer_id and r.distributor_id = p_distributor_id and r.salesman_user_id = v_user_id
  ) then raise exception using errcode = '42501', message = 'This retailer is not assigned to the signed-in salesman.'; end if;

  select count(*) into v_expected from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer);
  -- Lock all affected inventory in stable ID order. Concurrent confirmations serialize on these rows.
  perform i.id from public.inventory i
    join (select distinct l.product_id from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)) x on x.product_id = i.product_id
    where i.distributor_id = p_distributor_id order by i.product_id for update of i;
  select count(*) into v_count
    from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    join public.products p on p.id = l.product_id and p.distributor_id = p_distributor_id
    join public.inventory i on i.product_id = p.id and i.distributor_id = p_distributor_id;
  if v_count <> v_expected then
    raise exception using errcode = '22023', message = 'A product or its inventory record was not found in this distributor.';
  end if;
  select p.name into v_bad_product
    from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    join public.products p on p.id = l.product_id and p.distributor_id = p_distributor_id
    join public.inventory i on i.product_id = p.id and i.distributor_id = p_distributor_id
    where i.on_hand - i.reserved < l.quantity limit 1;
  if v_bad_product is not null then
    raise exception using errcode = '23514', message = format('Insufficient available stock for %s.', v_bad_product);
  end if;

  insert into public.orders (distributor_id, retailer_id, status, channel, created_by)
  values (p_distributor_id, p_retailer_id, 'confirmed', v_role, v_user_id)
  returning id into v_order_id;

  insert into public.order_items (distributor_id, order_id, product_id, quantity, free_quantity, unit_price)
  select p_distributor_id, v_order_id, p.id, l.quantity, 0, p.price_per_unit
    from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    join public.products p on p.id = l.product_id and p.distributor_id = p_distributor_id;

  update public.inventory i set reserved = i.reserved + l.quantity
    from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer)
    where i.distributor_id = p_distributor_id and i.product_id = l.product_id;

  insert into public.stock_movements (distributor_id, product_id, order_id, movement_type, reserved_delta, note, created_by)
  select p_distributor_id, l.product_id, v_order_id, 'reservation', l.quantity, 'Reserved on order confirmation', v_user_id
    from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer);

  update public.orders o set subtotal = coalesce((select sum(oi.line_total) from public.order_items oi where oi.order_id = v_order_id), 0)
    where o.id = v_order_id;
  return v_order_id;
end;
$$;

create function public.advance_order_stage(p_order_id uuid, p_stage text) returns void
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_distributor_role(v_order.distributor_id, array['distributor']) then
    raise exception using errcode = '42501', message = 'Order not found or distributor permission required.';
  end if;
  if (v_order.status = 'confirmed' and p_stage = 'packing') or (v_order.status = 'packing' and p_stage = 'ready') then
    update public.orders set status = p_stage where id = p_order_id;
  else
    raise exception using errcode = '23514', message = 'Invalid order stage transition.';
  end if;
end;
$$;

create function public.assign_order_delivery(p_order_id uuid, p_delivery_user_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_distributor_role(v_order.distributor_id, array['distributor']) then
    raise exception using errcode = '42501', message = 'Order not found or distributor permission required.';
  end if;
  if v_order.status not in ('packing', 'ready') then raise exception using errcode = '23514', message = 'Order cannot be assigned in its current status.'; end if;
  if not exists (select 1 from public.memberships m where m.user_id = p_delivery_user_id and m.distributor_id = v_order.distributor_id and m.role = 'delivery') then
    raise exception using errcode = '23514', message = 'The selected user is not a delivery member of this distributor.';
  end if;
  update public.orders set assigned_delivery_user_id = p_delivery_user_id where id = p_order_id;
end;
$$;

create function public.dispatch_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_order public.orders%rowtype;
  v_missing text;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_distributor_role(v_order.distributor_id, array['distributor']) then
    raise exception using errcode = '42501', message = 'Order not found or distributor permission required.';
  end if;
  if v_order.status <> 'ready' then raise exception using errcode = '23514', message = 'Only ready orders can be dispatched.'; end if;
  if v_order.assigned_delivery_user_id is null then raise exception using errcode = '23514', message = 'Assign a delivery member before dispatch.'; end if;

  perform i.id from public.inventory i join public.order_items oi on oi.product_id = i.product_id and oi.distributor_id = i.distributor_id
    where oi.order_id = p_order_id and i.distributor_id = v_order.distributor_id order by i.product_id for update of i;
  if (select count(*) from public.order_items oi where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id)
    <> (select count(*) from public.order_items oi join public.inventory i on i.product_id = oi.product_id and i.distributor_id = oi.distributor_id where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id) then
    raise exception using errcode = '23514', message = 'An inventory row is missing; dispatch stopped.';
  end if;
  select p.name into v_missing from public.order_items oi
    join public.products p on p.id = oi.product_id and p.distributor_id = oi.distributor_id
    join public.inventory i on i.product_id = oi.product_id and i.distributor_id = oi.distributor_id
    where oi.order_id = p_order_id and (i.reserved < oi.quantity + oi.free_quantity or i.on_hand < oi.quantity + oi.free_quantity) limit 1;
  if v_missing is not null then raise exception using errcode = '23514', message = format('Reserved stock is inconsistent for %s; dispatch stopped.', v_missing); end if;

  update public.inventory i
    set on_hand = i.on_hand - oi.quantity - oi.free_quantity,
        reserved = i.reserved - oi.quantity - oi.free_quantity
    from public.order_items oi
    where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id
      and i.product_id = oi.product_id and i.distributor_id = oi.distributor_id;
  insert into public.stock_movements (distributor_id, product_id, order_id, movement_type, on_hand_delta, reserved_delta, note, created_by)
  select v_order.distributor_id, oi.product_id, p_order_id, 'dispatch', -(oi.quantity + oi.free_quantity), -(oi.quantity + oi.free_quantity), 'Physical stock deducted on dispatch', auth.uid()
    from public.order_items oi where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id;
  update public.orders set status = 'out_for_delivery', dispatched_at = now() where id = p_order_id;
end;
$$;

create function public.cancel_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, public set row_security = off as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'Authentication required.'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not private.has_distributor_role(v_order.distributor_id, array['distributor']) then
    raise exception using errcode = '42501', message = 'Order not found or distributor permission required.';
  end if;
  if v_order.status not in ('confirmed', 'packing', 'ready') then raise exception using errcode = '23514', message = 'This order can no longer be cancelled.'; end if;
  perform i.id from public.inventory i join public.order_items oi on oi.product_id = i.product_id and oi.distributor_id = i.distributor_id
    where oi.order_id = p_order_id and i.distributor_id = v_order.distributor_id order by i.product_id for update of i;
  if (select count(*) from public.order_items oi where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id)
    <> (select count(*) from public.order_items oi join public.inventory i on i.product_id = oi.product_id and i.distributor_id = oi.distributor_id where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id) then
    raise exception using errcode = '23514', message = 'An inventory row is missing; cancellation stopped.';
  end if;
  if exists (
    select 1 from public.order_items oi join public.inventory i on i.product_id = oi.product_id and i.distributor_id = oi.distributor_id
    where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id and i.reserved < oi.quantity + oi.free_quantity
  ) then raise exception using errcode = '23514', message = 'Reserved stock is inconsistent; cancellation stopped.'; end if;

  update public.inventory i set reserved = i.reserved - oi.quantity - oi.free_quantity
    from public.order_items oi where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id
      and i.product_id = oi.product_id and i.distributor_id = oi.distributor_id;
  insert into public.stock_movements (distributor_id, product_id, order_id, movement_type, reserved_delta, note, created_by)
  select v_order.distributor_id, oi.product_id, p_order_id, 'release', -(oi.quantity + oi.free_quantity), 'Reservation released on order cancellation', auth.uid()
    from public.order_items oi where oi.order_id = p_order_id and oi.distributor_id = v_order.distributor_id;
  update public.orders set status = 'cancelled', cancelled_at = now() where id = p_order_id;
end;
$$;

revoke all on function public.confirm_order(uuid, uuid, jsonb) from public, anon;
revoke all on function public.advance_order_stage(uuid, text) from public, anon;
revoke all on function public.assign_order_delivery(uuid, uuid) from public, anon;
revoke all on function public.dispatch_order(uuid) from public, anon;
revoke all on function public.cancel_order(uuid) from public, anon;
grant execute on function public.confirm_order(uuid, uuid, jsonb) to authenticated;
grant execute on function public.advance_order_stage(uuid, text) to authenticated;
grant execute on function public.assign_order_delivery(uuid, uuid) to authenticated;
grant execute on function public.dispatch_order(uuid) to authenticated;
grant execute on function public.cancel_order(uuid) to authenticated;
