-- One delivery lifecycle per dispatched order. Orders already store exactly one
-- assigned_delivery_user_id; this migration preserves that cardinality and stock ledger.
alter table public.order_items add constraint order_items_id_distributor_unique unique(id, distributor_id);
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references public.distributors(id) on delete restrict,
  order_id uuid not null,
  assigned_user_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'assigned' check (status in ('assigned','in_progress','completed')),
  started_at timestamptz,
  completed_at timestamptz,
  completed_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_id), unique(id, distributor_id),
  foreign key (order_id, distributor_id) references public.orders(id, distributor_id) on delete restrict,
  check ((status = 'assigned' and started_at is null and completed_at is null and completed_by is null)
      or (status = 'in_progress' and started_at is not null and completed_at is null and completed_by is null)
      or (status = 'completed' and started_at is not null and completed_at is not null and completed_by is not null))
);
create table public.delivery_items (
  delivery_id uuid not null,
  distributor_id uuid not null,
  order_item_id uuid not null,
  assigned_quantity integer not null check (assigned_quantity > 0),
  delivered_quantity integer not null default 0 check (delivered_quantity >= 0),
  missing_quantity integer not null default 0 check (missing_quantity >= 0),
  damaged_quantity integer not null default 0 check (damaged_quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key(delivery_id, order_item_id),
  foreign key(delivery_id, distributor_id) references public.deliveries(id, distributor_id) on delete restrict,
  foreign key(order_item_id, distributor_id) references public.order_items(id, distributor_id) on delete restrict,
  check (delivered_quantity + missing_quantity + damaged_quantity <= assigned_quantity)
);
create table public.delivery_notes (
  id uuid primary key default gen_random_uuid(), delivery_id uuid not null, distributor_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 1000),
  actor_id uuid not null references public.profiles(id) on delete restrict, created_at timestamptz not null default now(),
  foreign key(delivery_id, distributor_id) references public.deliveries(id, distributor_id) on delete restrict
);
create table public.delivery_events (
  id uuid primary key default gen_random_uuid(), delivery_id uuid not null, distributor_id uuid not null,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  request_id uuid not null, event_type text not null check(event_type in ('initialized','started','quantity_updated','note_added','completed')),
  event_data jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(),
  foreign key(delivery_id, distributor_id) references public.deliveries(id, distributor_id) on delete restrict,
  unique(actor_id, request_id)
);
create index deliveries_assigned_status_idx on public.deliveries(distributor_id, assigned_user_id, status);
create index delivery_events_history_idx on public.delivery_events(delivery_id, created_at);

alter table public.deliveries enable row level security;
alter table public.delivery_items enable row level security;
alter table public.delivery_notes enable row level security;
alter table public.delivery_events enable row level security;
create policy deliveries_scoped_select on public.deliveries for select to authenticated
using (private.has_distributor_role(distributor_id, array['distributor']) or assigned_user_id = auth.uid());
create policy delivery_children_scoped_select on public.delivery_items for select to authenticated
using (exists(select 1 from public.deliveries d where d.id=delivery_id and d.distributor_id=delivery_items.distributor_id
  and (d.assigned_user_id=auth.uid() or private.has_distributor_role(d.distributor_id,array['distributor']))));
create policy delivery_notes_scoped_select on public.delivery_notes for select to authenticated
using (exists(select 1 from public.deliveries d where d.id=delivery_id and d.distributor_id=delivery_notes.distributor_id
  and (d.assigned_user_id=auth.uid() or private.has_distributor_role(d.distributor_id,array['distributor']))));
create policy delivery_events_scoped_select on public.delivery_events for select to authenticated
using (exists(select 1 from public.deliveries d where d.id=delivery_id and d.distributor_id=delivery_events.distributor_id
  and (d.assigned_user_id=auth.uid() or private.has_distributor_role(d.distributor_id,array['distributor']))));
grant select on public.deliveries, public.delivery_items, public.delivery_notes, public.delivery_events to authenticated;
revoke insert, update, delete on public.deliveries, public.delivery_items, public.delivery_notes, public.delivery_events from public, anon, authenticated;

create function public.initialize_delivery(p_order_id uuid, p_request_id uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
declare o public.orders%rowtype; d uuid; uid uuid:=auth.uid();
begin
 if uid is null then raise exception using errcode='28000',message='Authentication required.'; end if;
 if p_request_id is null then raise exception using errcode='22023',message='Request ID required.'; end if;
 select * into o from public.orders where id=p_order_id for update;
 if not found or o.assigned_delivery_user_id is distinct from uid or o.status <> 'out_for_delivery' then raise exception using errcode='42501',message='Assigned dispatched order not found.'; end if;
 perform 1 from public.memberships where user_id=uid and distributor_id=o.distributor_id and role='delivery';
 if not found then raise exception using errcode='42501',message='Delivery membership required.'; end if;
 select id into d from public.deliveries where order_id=o.id;
 if d is not null then return d; end if;
 insert into public.deliveries(distributor_id,order_id,assigned_user_id) values(o.distributor_id,o.id,uid) returning id into d;
 insert into public.delivery_items(delivery_id,distributor_id,order_item_id,assigned_quantity)
 select d,o.distributor_id,oi.id,oi.quantity+oi.free_quantity from public.order_items oi where oi.order_id=o.id and oi.distributor_id=o.distributor_id;
 if not exists(select 1 from public.delivery_items where delivery_id=d) then raise exception using errcode='23514',message='Dispatched order has no items.'; end if;
 insert into public.delivery_events(delivery_id,distributor_id,actor_id,request_id,event_type) values(d,o.distributor_id,uid,p_request_id,'initialized') on conflict(actor_id,request_id) do nothing;
 return d;
end $$;

create function public.mutate_delivery(p_delivery_id uuid,p_request_id uuid,p_action text,p_order_item_id uuid default null,p_quantity integer default null,p_note text default null) returns uuid
language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
declare d public.deliveries%rowtype; uid uuid:=auth.uid(); old jsonb; data jsonb;
begin
 if uid is null then raise exception using errcode='28000',message='Authentication required.'; end if;
 if p_request_id is null then raise exception using errcode='22023',message='Request ID required.'; end if;
 select * into d from public.deliveries where id=p_delivery_id for update;
 if not found or d.assigned_user_id is distinct from uid or not exists(select 1 from public.memberships m where m.user_id=uid and m.distributor_id=d.distributor_id and m.role='delivery') then raise exception using errcode='42501',message='Assigned delivery not found.'; end if;
 select id into old from public.delivery_events where actor_id=uid and request_id=p_request_id;
 if old is not null then return old::text::uuid; end if;
 if d.status='completed' then raise exception using errcode='23514',message='Completed delivery is immutable.'; end if;
 if p_action='start' then
   if d.status <> 'assigned' then raise exception using errcode='23514',message='Delivery can only start once.'; end if;
   update public.deliveries set status='in_progress',started_at=now(),updated_at=now() where id=d.id;
   data:='{}'::jsonb;
 elsif p_action in ('delivered','missing','damaged') then
   if d.status <> 'in_progress' then raise exception using errcode='23514',message='Start delivery before recording quantities.'; end if;
   if p_quantity is null or p_quantity<0 then raise exception using errcode='22023',message='Quantity must be a non-negative integer.'; end if;
   select to_jsonb(i) into data from public.delivery_items i where i.delivery_id=d.id and i.order_item_id=p_order_item_id for update;
   if data is null then raise exception using errcode='22023',message='Delivery item not found.'; end if;
   if p_action='delivered' then update public.delivery_items set delivered_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id;
   elsif p_action='missing' then update public.delivery_items set missing_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id;
   else update public.delivery_items set damaged_quantity=p_quantity where delivery_id=d.id and order_item_id=p_order_item_id; end if;
   data:=jsonb_build_object('action',p_action,'quantity',p_quantity,'order_item_id',p_order_item_id);
 elsif p_action='note' then
   if d.status <> 'in_progress' then raise exception using errcode='23514',message='Start delivery before adding notes.'; end if;
   insert into public.delivery_notes(delivery_id,distributor_id,body,actor_id) values(d.id,d.distributor_id,p_note,uid);
   data:=jsonb_build_object('note',p_note);
 elsif p_action='complete' then
   if d.status <> 'in_progress' then raise exception using errcode='23514',message='Start delivery before completing it.'; end if;
   if exists(select 1 from public.delivery_items where delivery_id=d.id and delivered_quantity+missing_quantity+damaged_quantity <> assigned_quantity) then raise exception using errcode='23514',message='Account for every assigned unit before completion.'; end if;
   update public.deliveries set status='completed',completed_at=now(),completed_by=uid,updated_at=now() where id=d.id;
   data:='{}'::jsonb;
 else raise exception using errcode='22023',message='Unknown delivery action.';
 end if;
 insert into public.delivery_events(delivery_id,distributor_id,actor_id,request_id,event_type,event_data)
 values(d.id,d.distributor_id,uid,p_request_id,case p_action when 'start' then 'started' when 'note' then 'note_added' when 'complete' then 'completed' else 'quantity_updated' end,data)
 returning id into old;
 return old::text::uuid;
end $$;

revoke all on function public.initialize_delivery(uuid,uuid) from public,anon;
revoke all on function public.mutate_delivery(uuid,uuid,text,uuid,integer,text) from public,anon;
grant execute on function public.initialize_delivery(uuid,uuid) to authenticated;
grant execute on function public.mutate_delivery(uuid,uuid,text,uuid,integer,text) to authenticated;
