create table public.schemes (
 id uuid primary key default gen_random_uuid(), distributor_id uuid not null references public.distributors(id) on delete restrict,
 product_id uuid not null, retailer_id uuid,
 name text not null, description text not null default '', offer_type text not null check(offer_type in ('BUY_X_GET_Y_FREE','PERCENTAGE_DISCOUNT')),
 buy_quantity integer not null check(buy_quantity>0), free_quantity integer not null default 0 check(free_quantity>=0), discount_percent numeric(5,2) not null default 0 check(discount_percent between 0 and 100),
 active boolean not null default true, starts_at date not null, ends_at date not null, created_at timestamptz not null default now(),
 foreign key(product_id,distributor_id) references public.products(id,distributor_id) on delete restrict,
 foreign key(retailer_id,distributor_id) references public.retailers(id,distributor_id) on delete restrict,
 check(ends_at>=starts_at), check((offer_type='BUY_X_GET_Y_FREE' and free_quantity>0) or (offer_type='PERCENTAGE_DISCOUNT' and discount_percent>0))
);
create index schemes_tenant_product_active on public.schemes(distributor_id,product_id,active,starts_at,ends_at);
alter table public.schemes enable row level security;
create policy schemes_read_member on public.schemes for select to authenticated using (private.has_distributor_role(distributor_id,array['retailer','distributor']) and (retailer_id is null or exists(select 1 from public.memberships m where m.user_id=auth.uid() and m.distributor_id=schemes.distributor_id and m.role='retailer' and m.retailer_id=schemes.retailer_id)));
grant select on public.schemes to authenticated;
revoke insert,update,delete on public.schemes from public,anon,authenticated;
