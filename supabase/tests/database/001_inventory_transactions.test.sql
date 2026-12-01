begin;
create extension if not exists pgtap with schema extensions;

-- Isolated, fictional fixtures. The test transaction rolls back.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', null, 'authenticated', 'authenticated', 'dbtest-distributor@sutr.invalid', '', now(), '{}', '{}', now(), now()),
  ('10000000-0000-4000-8000-000000000002', null, 'authenticated', 'authenticated', 'dbtest-delivery@sutr.invalid', '', now(), '{}', '{}', now(), now()),
  ('10000000-0000-4000-8000-000000000003', null, 'authenticated', 'authenticated', 'dbtest-retailer@sutr.invalid', '', now(), '{}', '{}', now(), now()),
  ('10000000-0000-4000-8000-000000000004', null, 'authenticated', 'authenticated', 'dbtest-salesman@sutr.invalid', '', now(), '{}', '{}', now(), now());
insert into public.distributors (id, name, slug) values ('20000000-0000-4000-8000-000000000002', 'Foreign Test Tenant', 'dbtest-foreign');
insert into public.memberships (user_id, distributor_id, role)
select '10000000-0000-4000-8000-000000000001', d.id, 'distributor' from public.distributors d where d.slug = 'sutr-primary';
insert into public.memberships (user_id, distributor_id, role)
select '10000000-0000-4000-8000-000000000002', d.id, 'delivery' from public.distributors d where d.slug = 'sutr-primary';
insert into public.memberships (user_id, distributor_id, role)
select '10000000-0000-4000-8000-000000000004', d.id, 'salesman' from public.distributors d where d.slug = 'sutr-primary';
insert into public.retailers (id, distributor_id, name, city)
select '30000000-0000-4000-8000-000000000001', d.id, 'Database Test Shop', 'Jaipur' from public.distributors d where d.slug = 'sutr-primary';
insert into public.retailers (id, distributor_id, name, city)
select '30000000-0000-4000-8000-000000000002', d.id, 'Other Test Shop', 'Jaipur' from public.distributors d where d.slug = 'sutr-primary';
insert into public.memberships (user_id, distributor_id, role, retailer_id)
select '10000000-0000-4000-8000-000000000003', d.id, 'retailer', '30000000-0000-4000-8000-000000000001' from public.distributors d where d.slug = 'sutr-primary';
update public.retailers set salesman_user_id = '10000000-0000-4000-8000-000000000004' where id = '30000000-0000-4000-8000-000000000001';
insert into public.products (id, distributor_id, sku, name, unit, price_per_unit)
select '40000000-0000-4000-8000-000000000001', d.id, 'DBTEST-1', 'Database Test Product', 'carton', 100 from public.distributors d where d.slug = 'sutr-primary';
insert into public.inventory (distributor_id, product_id, on_hand, reserved)
select d.id, '40000000-0000-4000-8000-000000000001', 5, 0 from public.distributors d where d.slug = 'sutr-primary';

select plan(41);
select ok((select count(*) = 9 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('distributors','profiles','memberships','retailers','products','inventory','stock_movements','orders','order_items') and c.relrowsecurity), 'RLS is enabled on all nine foundation tables');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

select lives_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":3}]'::jsonb)$$, 'confirmation creates an order');
select is((select reserved from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 3, 'confirmation reserves requested units');
select is((select on_hand from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 5, 'confirmation does not deduct physical stock');
select is((select count(*)::integer from public.stock_movements where movement_type = 'reservation'), 1, 'confirmation writes a reservation movement');
select is(public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":3}]'::jsonb), (select id from public.orders limit 1), 'same request key returns the original order');
select is((select reserved from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 3, 'idempotent retry does not reserve stock twice');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb)$$, '23505', 'Idempotency key was already used for a different request.', 'request key cannot be reused with a different order');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":0}]'::jsonb)$$, '22023', 'Order quantities must be positive whole numbers within the allowed limit.', 'zero quantity is rejected');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":1.5}]'::jsonb)$$, '22023', 'Each order line needs a product UUID and a whole-number quantity.', 'fractional quantity is rejected');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000004', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":6}]'::jsonb)$$, '23514', 'Insufficient available stock for Database Test Product.', 'insufficient available stock is rejected');
select is((select count(*)::integer from public.orders), 1, 'failed confirmation leaves no partial order');
select throws_ok($$select public.confirm_order('20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000005', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb)$$, '42501', 'Order confirmation is not allowed for this role or distributor.', 'another distributor tenant is rejected');
select is((select count(*)::integer from public.distributors where id = '20000000-0000-4000-8000-000000000002'), 0, 'RLS hides a distributor with no membership');
select throws_ok($$update public.memberships set role = 'distributor' where user_id = auth.uid()$$, '42501', 'permission denied for table memberships', 'authenticated users cannot update their own role');
select lives_ok($$select public.cancel_order((select id from public.orders where retailer_id = '30000000-0000-4000-8000-000000000001' order by created_at desc limit 1))$$, 'cancellation releases an un-dispatched reservation');
select is((select reserved from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 0, 'cancellation releases reserved units');
select is((select count(*)::integer from public.order_items), 1, 'cancellation preserves historical order items');
select is((select count(*)::integer from public.stock_movements where movement_type = 'release'), 1, 'cancellation records a release movement');
select lives_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000006', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":2}]'::jsonb)$$, 'second order can reserve released stock');
select lives_ok($$select public.advance_order_stage((select id from public.orders where status = 'confirmed' and retailer_id = '30000000-0000-4000-8000-000000000001' order by created_at desc limit 1), 'packing')$$, 'distributor can advance a confirmed order to packing');
select lives_ok($$select public.advance_order_stage((select id from public.orders where status = 'packing' and retailer_id = '30000000-0000-4000-8000-000000000001' order by created_at desc limit 1), 'ready')$$, 'distributor can mark a packing order ready');
select lives_ok($$select public.assign_order_delivery((select id from public.orders where status = 'ready' and retailer_id = '30000000-0000-4000-8000-000000000001' order by created_at desc limit 1), '10000000-0000-4000-8000-000000000002')$$, 'only a same-tenant delivery member can be assigned');
select lives_ok($$select public.dispatch_order((select id from public.orders where status = 'ready' and retailer_id = '30000000-0000-4000-8000-000000000001' order by created_at desc limit 1))$$, 'dispatch commits for a ready order with an assignee');
select is((select on_hand from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 3, 'dispatch deducts physical stock');
select is((select reserved from public.inventory where product_id = '40000000-0000-4000-8000-000000000001'), 0, 'dispatch releases the reservation');
select is((select count(*)::integer from public.stock_movements where movement_type = 'dispatch'), 1, 'dispatch is recorded in the stock ledger');
select lives_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000007', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb)$$, 'distributor can create order for another retailer in the same tenant');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
select is((select count(*)::integer from public.orders where retailer_id = '30000000-0000-4000-8000-000000000001'), 2, 'salesman sees orders for assigned retailer');
select is((select count(*)::integer from public.orders where retailer_id = '30000000-0000-4000-8000-000000000002'), 0, 'salesman cannot see unassigned retailer orders');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000008', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb)$$, '42501', 'This retailer is not assigned to the signed-in salesman.', 'salesman cannot order for unassigned retailer');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select is((select count(*)::integer from public.orders where retailer_id = '30000000-0000-4000-8000-000000000001'), 2, 'retailer sees own orders');
select is((select count(*)::integer from public.orders where retailer_id = '30000000-0000-4000-8000-000000000002'), 0, 'retailer cannot see another retailer orders');
select is((select count(*)::integer from public.retailers where id = '30000000-0000-4000-8000-000000000002'), 0, 'retailer cannot see another retailer record');
select throws_ok($$select public.confirm_order((select id from public.distributors where slug = 'sutr-primary'), '30000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000010', '[{"product_id":"40000000-0000-4000-8000-000000000001","quantity":1}]'::jsonb)$$, '42501', 'Retailer membership does not match this order.', 'retailer cannot place an order for another retailer');
select is((select count(*)::integer from public.orders where retailer_id = '30000000-0000-4000-8000-000000000002'), 0, 'unauthorized retailer order creates no rows');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select is((select count(*)::integer from public.orders where assigned_delivery_user_id = auth.uid()), 1, 'delivery sees only assigned orders');
select throws_ok($$update public.orders set subtotal = 0 where assigned_delivery_user_id = auth.uid()$$, '42501', 'permission denied for table orders', 'delivery cannot modify order/payment-related fields');
select throws_ok($$update public.memberships set role = 'distributor' where user_id = auth.uid()$$, '42501', 'permission denied for table memberships', 'delivery cannot modify own membership');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.orders$$, '42501', 'permission denied for table orders', 'unauthenticated users cannot read orders');
select throws_ok($$select public.confirm_order('20000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009', '[]'::jsonb)$$, '42501', 'permission denied for function confirm_order', 'unauthenticated users cannot call order mutation RPC');
select * from finish();
rollback;
