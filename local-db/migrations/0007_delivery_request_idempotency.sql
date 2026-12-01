alter table public.delivery_events add column request_fingerprint jsonb;
update public.delivery_events set request_fingerprint=jsonb_build_object('delivery_id',delivery_id,'event_type',event_type,'event_data',event_data);
alter table public.delivery_events alter column request_fingerprint set not null;

create or replace function public.initialize_delivery(p_order_id uuid,p_request_id uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
declare o public.orders%rowtype; d uuid; uid uuid:=auth.uid(); fp jsonb:=jsonb_build_object('operation','initialize','order_id',p_order_id); prior public.delivery_events%rowtype;
begin
 if uid is null then raise exception using errcode='28000',message='Authentication required.'; end if;
 if p_request_id is null then raise exception using errcode='22023',message='Request ID required.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||p_request_id::text,0));
 select * into prior from public.delivery_events where actor_id=uid and request_id=p_request_id;
 if found then if prior.request_fingerprint<>fp then raise exception using errcode='23505',message='Idempotency key reused with different delivery request.'; end if; return prior.delivery_id; end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found or o.assigned_delivery_user_id is distinct from uid or o.status <> 'out_for_delivery' then raise exception using errcode='42501',message='Assigned dispatched order not found.'; end if;
 if not exists(select 1 from public.memberships where user_id=uid and distributor_id=o.distributor_id and role='delivery') then raise exception using errcode='42501',message='Delivery membership required.'; end if;
 select id into d from public.deliveries where order_id=o.id;
 if d is null then
  insert into public.deliveries(distributor_id,order_id,assigned_user_id) values(o.distributor_id,o.id,uid) returning id into d;
  insert into public.delivery_items(delivery_id,distributor_id,order_item_id,assigned_quantity)
   select d,o.distributor_id,oi.id,oi.quantity+oi.free_quantity from public.order_items oi where oi.order_id=o.id and oi.distributor_id=o.distributor_id;
  if not exists(select 1 from public.delivery_items where delivery_id=d) then raise exception using errcode='23514',message='Dispatched order has no items.'; end if;
 end if;
 insert into public.delivery_events(delivery_id,distributor_id,actor_id,request_id,event_type,event_data,request_fingerprint)
 values(d,o.distributor_id,uid,p_request_id,'initialized','{}',fp);
 return d;
end $$;

create or replace function public.mutate_delivery(p_delivery_id uuid,p_request_id uuid,p_action text,p_order_item_id uuid default null,p_quantity integer default null,p_note text default null) returns uuid
language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
declare d public.deliveries%rowtype; uid uuid:=auth.uid(); event_id uuid; prior_delivery uuid; fp jsonb; data jsonb;
begin
 if uid is null then raise exception using errcode='28000',message='Authentication required.'; end if;
 if p_request_id is null then raise exception using errcode='22023',message='Request ID required.'; end if;
 fp:=jsonb_build_object('delivery_id',p_delivery_id,'action',p_action,'order_item_id',p_order_item_id,'quantity',p_quantity,'note',p_note);
 perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||p_request_id::text,0));
 select * into d from public.deliveries where id=p_delivery_id for update;
 if not found or d.assigned_user_id is distinct from uid or not exists(select 1 from public.memberships m where m.user_id=uid and m.distributor_id=d.distributor_id and m.role='delivery') then raise exception using errcode='42501',message='Assigned delivery not found.'; end if;
 select id,delivery_id into event_id,prior_delivery from public.delivery_events where actor_id=uid and request_id=p_request_id;
 if event_id is not null then
  if (select request_fingerprint from public.delivery_events where id=event_id)<>fp then raise exception using errcode='23505',message='Idempotency key reused with different delivery mutation.'; end if;
  return event_id;
 end if;
 if d.status='completed' then raise exception using errcode='23514',message='Completed delivery is immutable.'; end if;
 if p_action='start' then
  if d.status<>'assigned' then raise exception using errcode='23514',message='Delivery can only start once.'; end if;
  update public.deliveries set status='in_progress',started_at=now(),updated_at=now() where id=d.id; data:='{}';
 elsif p_action in ('delivered','missing','damaged') then
  if d.status<>'in_progress' then raise exception using errcode='23514',message='Start delivery before recording quantities.'; end if;
  if p_quantity is null or p_quantity<0 then raise exception using errcode='22023',message='Quantity must be a non-negative integer.'; end if;
  perform 1 from public.delivery_items where delivery_id=d.id and order_item_id=p_order_item_id for update;
  if not found then raise exception using errcode='22023',message='Delivery item not found.'; end if;
  if p_action='delivered' then update public.delivery_items set delivered_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id;
  elsif p_action='missing' then update public.delivery_items set missing_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id;
  else update public.delivery_items set damaged_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id; end if;
  data:=jsonb_build_object('action',p_action,'quantity',p_quantity,'order_item_id',p_order_item_id);
 elsif p_action='note' then
  if d.status<>'in_progress' then raise exception using errcode='23514',message='Start delivery before adding notes.'; end if;
  if p_note is null or length(btrim(p_note)) not between 1 and 1000 then raise exception using errcode='22023',message='Note must contain 1 to 1000 characters.'; end if;
  insert into public.delivery_notes(delivery_id,distributor_id,body,actor_id) values(d.id,d.distributor_id,p_note,uid); data:=jsonb_build_object('note',p_note);
 elsif p_action='complete' then
  if d.status<>'in_progress' then raise exception using errcode='23514',message='Start delivery before completing it.'; end if;
  if exists(select 1 from public.delivery_items where delivery_id=d.id and delivered_quantity+missing_quantity+damaged_quantity<>assigned_quantity) then raise exception using errcode='23514',message='Account for every assigned unit before completion.'; end if;
  update public.deliveries set status='completed',completed_at=now(),completed_by=uid,updated_at=now() where id=d.id; data:='{}';
 else raise exception using errcode='22023',message='Unknown delivery action.'; end if;
 insert into public.delivery_events(delivery_id,distributor_id,actor_id,request_id,event_type,event_data,request_fingerprint)
 values(d.id,d.distributor_id,uid,p_request_id,case p_action when 'start' then 'started' when 'note' then 'note_added' when 'complete' then 'completed' else 'quantity_updated' end,data,fp) returning id into event_id;
 return event_id;
end $$;
