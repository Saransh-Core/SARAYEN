import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { authenticateLocalUser, createLocalSession, registerLocalUser, resolveLocalSession, revokeLocalSession, withLocalUser } from '../../lib/local-auth/sessions';
import { createPostgresOrderRepository } from '../../lib/persistence/postgresOrderRepository';
import { POST as signUpPost } from '../../app/api/local/auth/sign-up/route';
import { POST as signInPost } from '../../app/api/local/auth/sign-in/route';
import { POST as signOutPost } from '../../app/api/local/auth/sign-out/route';
import { GET as localSessionGet } from '../../app/api/local/session/route';
import { POST as confirmOrderPost } from '../../app/api/local/orders/confirm/route';
import { NextRequest } from 'next/server';
import { GET as distributionDataGet } from '../../app/api/local/distribution/route';
import { POST as adjustInventoryPost } from '../../app/api/local/inventory/adjust/route';

const databaseUrl = process.env.DATABASE_URL;
const adminUrl = process.env.LOCAL_ADMIN_DATABASE_URL;
const enabled = Boolean(databaseUrl && adminUrl);
if (process.env.LOCAL_POSTGRES_REQUIRED === '1' && !enabled) {
  throw new Error('Set DATABASE_URL and LOCAL_ADMIN_DATABASE_URL to run local PostgreSQL integration tests.');
}

describe.skipIf(!enabled)('local PostgreSQL auth, authorization and inventory integration', () => {
  const appPool = new Pool({ connectionString: databaseUrl, max: 10 });
  const adminPool = new Pool({ connectionString: adminUrl, max: 2 });
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const emails = {
    distributor: `local-db-dist-${suffix}@sutr.invalid`,
    salesman: `local-db-sales-${suffix}@sutr.invalid`,
    retailer: `local-db-retail-${suffix}@sutr.invalid`,
    delivery: `local-db-delivery-${suffix}@sutr.invalid`,
  };
  const ids: Record<string, string> = {};
  let distributorId = '';
  let foreignDistributorId = '';
  let foreignRetailerId = '';
  let foreignProductId = '';
  let retailerOne = '';
  let retailerTwo = '';
  let productId = '';
  let raceProductId = '';
  let duplicateProductId = '';
  let adjustProductId = '';

  beforeAll(async () => {
    const registered = await Promise.all(Object.entries(emails).map(async ([role, email]) => {
      const user = await registerLocalUser({ email, password: 'LocalTest-Password-2026!' }, appPool);
      ids[role] = user.id;
      return user;
    }));
    expect(registered).toHaveLength(4);
    const { rows: [distributor] } = await adminPool.query<{ id: string }>(
      "insert into public.distributors (name, slug) values ($1, $2) returning id", [`Local integration ${suffix}`, `local-db-${suffix}`],
    );
    distributorId = distributor.id;
    const { rows: [foreignDistributor] } = await adminPool.query<{ id: string }>(
      'insert into public.distributors (name, slug) values ($1, $2) returning id', [`Foreign tenant ${suffix}`, `foreign-${suffix}`],
    );
    foreignDistributorId = foreignDistributor.id;
    const { rows: [foreignRetailer] } = await adminPool.query<{ id: string }>(
      'insert into public.retailers (distributor_id, name, city) values ($1, $2, $3) returning id', [foreignDistributorId, `Foreign shop ${suffix}`, 'Jaipur'],
    );
    foreignRetailerId = foreignRetailer.id;
    const { rows: [r1, r2] } = await adminPool.query<{ id: string }>(
      `insert into public.retailers (distributor_id, name, city, salesman_user_id)
       values ($1, $2, 'Jaipur', $3), ($1, $4, 'Jaipur', null) returning id`,
      [distributorId, `Assigned shop ${suffix}`, ids.salesman, `Unassigned shop ${suffix}`],
    );
    retailerOne = r1.id; retailerTwo = r2.id;
    await adminPool.query(
      `insert into public.memberships (user_id, distributor_id, role, retailer_id)
       values ($1, $2, 'distributor', null), ($3, $2, 'salesman', null), ($4, $2, 'retailer', $5), ($6, $2, 'delivery', null)`,
      [ids.distributor, distributorId, ids.salesman, ids.retailer, retailerOne, ids.delivery],
    );
    const { rows: [product] } = await adminPool.query<{ id: string }>(
      `insert into public.products (distributor_id, sku, name, unit, price_per_unit) values ($1, $2, 'Test rice', 'bag', 1200) returning id`,
      [distributorId, `LOCAL-${suffix}`],
    );
    productId = product.id;
    const { rows: [foreignProduct] } = await adminPool.query<{ id: string }>(
      `insert into public.products (distributor_id, sku, name, unit, price_per_unit) values ($1, $2, 'Foreign rice', 'bag', 1200) returning id`,
      [foreignDistributorId, `FOREIGN-${suffix}`],
    );
    foreignProductId = foreignProduct.id;
    const products = await adminPool.query<{ id: string }>(
      `insert into public.products (distributor_id, sku, name, unit, price_per_unit)
       values ($1, $2, 'Race rice', 'bag', 1200), ($1, $3, 'Retry rice', 'bag', 1200) returning id`,
      [distributorId, `RACE-${suffix}`, `RETRY-${suffix}`],
    );
    raceProductId = products.rows[0].id;
    duplicateProductId = products.rows[1].id;
    const { rows: [adjustProduct] } = await adminPool.query<{ id: string }>(
      `insert into public.products (distributor_id, sku, name, unit, price_per_unit) values ($1, $2, 'Adjustment rice', 'bag', 1200) returning id`,
      [distributorId, `ADJUST-${suffix}`],
    );
    adjustProductId = adjustProduct.id;
    await adminPool.query(
      `insert into public.inventory (distributor_id, product_id, on_hand, reserved)
       values ($1, $2, 20, 0), ($1, $3, 1, 0), ($1, $4, 2, 0), ($1, $5, 10, 2)`,
      [distributorId, productId, raceProductId, duplicateProductId, adjustProductId],
    );
  }, 30_000);

  afterAll(async () => {
    if (distributorId) {
      await adminPool.query('delete from public.stock_movements where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.order_items where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.orders where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.inventory where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.products where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.memberships where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.retailers where distributor_id = $1', [distributorId]);
      await adminPool.query('delete from public.distributors where id = $1', [distributorId]);
    }
    if (foreignDistributorId) await adminPool.query('delete from public.products where distributor_id = $1', [foreignDistributorId]);
    if (foreignDistributorId && foreignRetailerId) await adminPool.query('delete from public.retailers where id = $1', [foreignRetailerId]);
    if (foreignDistributorId) await adminPool.query('delete from public.distributors where id = $1', [foreignDistributorId]);
    await adminPool.query('delete from public.users where id = any($1::uuid[])', [Object.values(ids)]);
    await Promise.all([appPool.end(), adminPool.end()]);
  }, 30_000);

  it('applies every migration and exposes the expected PostgreSQL constraints and indexes', async () => {
    const { rows: [catalog] } = await adminPool.query<{ migrations: string[]; rls: number; foreign_keys: number; checks: number; idempotency_index: boolean; adjustment_index: boolean; adjustment_rpc: boolean }>(
      `select
        (select array_agg(version order by version) from public.local_schema_migrations) as migrations,
        (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relname = any($1::text[]) and c.relrowsecurity) as rls,
        (select count(*)::int from pg_constraint where connamespace = 'public'::regnamespace and contype = 'f') as foreign_keys,
        (select count(*)::int from pg_constraint where connamespace = 'public'::regnamespace and contype = 'c') as checks,
        exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'orders_idempotency_unique') as idempotency_index,
        exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'stock_movements_adjustment_idempotency_idx') as adjustment_index,
        exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'adjust_inventory_stock') as adjustment_rpc`,
      [['distributors', 'profiles', 'memberships', 'retailers', 'products', 'inventory', 'stock_movements', 'orders', 'order_items']],
    );
    expect(catalog.migrations).toEqual(['0001_core_schema.sql', '0002_inventory_transactions.sql', '0003_order_idempotency.sql', '0004_distributor_stock_adjustment.sql', '0005_retailer_inventory_read.sql', '0006_delivery_lifecycle.sql', '0007_delivery_request_idempotency.sql', '0008_persistent_schemes.sql']);
    expect(catalog.rls).toBe(9);
    expect(catalog.foreign_keys).toBeGreaterThanOrEqual(20);
    expect(catalog.checks).toBeGreaterThanOrEqual(25);
    expect(catalog.idempotency_index).toBe(true);
    expect(catalog.adjustment_index).toBe(true);
    expect(catalog.adjustment_rpc).toBe(true);
    const { rows: [role] } = await adminPool.query<{ least_privilege: boolean }>(
      `select not rolsuper and not rolcreatedb and not rolcreaterole and not rolreplication and not rolbypassrls and rolcanlogin and rolinherit as least_privilege
       from pg_roles where rolname = 'sutr_app'`,
    );
    expect(role.least_privilege).toBe(true);
    const appIdentity = await appPool.query<{ current_user: string }>('select current_user');
    expect(appIdentity.rows[0].current_user).toBe('sutr_app');
  });

  it('registers, hashes, authenticates, creates and revokes secure server sessions', async () => {
    const email = emails.retailer;
    expect(await authenticateLocalUser({ email, password: 'incorrect-password' }, appPool)).toBeNull();
    const user = await authenticateLocalUser({ email, password: 'LocalTest-Password-2026!' }, appPool);
    expect(user?.id).toBe(ids.retailer);
    const stored = await adminPool.query<{ password_hash: string }>('select password_hash from public.users where id = $1', [ids.retailer]);
    expect(stored.rows[0].password_hash).toMatch(/^scrypt\$16384\$/);
    expect(stored.rows[0].password_hash).not.toContain('LocalTest-Password-2026!');
    const session = await createLocalSession(ids.retailer, appPool);
    const resolved = await resolveLocalSession(session.token, appPool);
    expect(resolved?.user.id).toBe(ids.retailer);
    expect(resolved?.memberships.map((membership) => membership.role)).toEqual(['retailer']);
    await revokeLocalSession(session.token, appPool);
    expect(await resolveLocalSession(session.token, appPool)).toBeNull();
  });

  it('protects the HTTP auth flow with strict input, same-origin checks and httpOnly session cookies', async () => {
    const email = `route-signup-${suffix}@sutr.invalid`;
    const makeRequest = (url: string, method: string, body?: unknown, cookie?: string, origin = 'http://localhost:3000') => new NextRequest(url, {
      method,
      headers: { origin, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const hostileOrigin = await signUpPost(makeRequest('http://localhost:3000/api/local/auth/sign-up', 'POST', { email, password: 'LocalTest-Password-2026!' }, undefined, 'https://attacker.invalid'));
    expect(hostileOrigin.status).toBe(403);
    const smuggledRole = await signUpPost(makeRequest('http://localhost:3000/api/local/auth/sign-up', 'POST', { email, password: 'LocalTest-Password-2026!', role: 'distributor' }));
    expect(smuggledRole.status).toBe(400);
    const created = await signUpPost(makeRequest('http://localhost:3000/api/local/auth/sign-up', 'POST', { email, password: 'LocalTest-Password-2026!', display_name: 'Route User' }));
    expect(created.status).toBe(201);
    const user = await created.json() as { user: { id: string } };
    ids.signup = user.user.id;
    const cookieValue = created.cookies.get('sutr_session')?.value;
    expect(cookieValue).toBeTruthy();
    expect(created.headers.get('set-cookie')).toContain('HttpOnly');
    const session = await localSessionGet(makeRequest('http://localhost:3000/api/local/session', 'GET', undefined, `sutr_session=${cookieValue}`));
    expect(session.status).toBe(200);
    expect((await session.json()).user.id).toBe(user.user.id);
    const signedIn = await signInPost(makeRequest('http://localhost:3000/api/local/auth/sign-in', 'POST', { email, password: 'LocalTest-Password-2026!' }));
    expect(signedIn.status).toBe(200);
    const denied = await signInPost(makeRequest('http://localhost:3000/api/local/auth/sign-in', 'POST', { email, password: 'wrong-password' }));
    expect(denied.status).toBe(401);
    const signedOut = await signOutPost(makeRequest('http://localhost:3000/api/local/auth/sign-out', 'POST', undefined, `sutr_session=${cookieValue}`));
    expect(signedOut.status).toBe(200);
    const ended = await localSessionGet(makeRequest('http://localhost:3000/api/local/session', 'GET', undefined, `sutr_session=${cookieValue}`));
    expect(ended.status).toBe(401);
  }, 30_000);

  it('enforces scoped product, retailer, and order visibility for distributor, salesman, retailer and delivery', async () => {
    const distributorRepo = createPostgresOrderRepository(ids.distributor, appPool);
    const salesmanRepo = createPostgresOrderRepository(ids.salesman, appPool);
    const retailerRepo = createPostgresOrderRepository(ids.retailer, appPool);
    const distributorOrder = await distributorRepo.confirm({ distributorId, retailerId: retailerTwo, requestId: crypto.randomUUID(), lines: [{ productId, quantity: 3 }] });
    const salesmanOrder = await salesmanRepo.confirm({ distributorId, retailerId: retailerOne, requestId: crypto.randomUUID(), lines: [{ productId, quantity: 4 }] });
    const retailerOrder = await retailerRepo.confirm({ distributorId, retailerId: retailerOne, requestId: crypto.randomUUID(), lines: [{ productId, quantity: 2 }] });
    expect(distributorOrder.ok && salesmanOrder.ok && retailerOrder.ok).toBe(true);

    const retailerSession = await createLocalSession(ids.retailer, appPool);
    const retailerRequestId = crypto.randomUUID();
    const routeRequest = (retailer: string, bodyRole?: string) => new NextRequest('http://localhost:3000/api/local/orders/confirm', {
      method: 'POST', headers: { origin: 'http://localhost:3000', cookie: `sutr_session=${retailerSession.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ distributor_id: distributorId, retailer_id: retailer, request_id: retailerRequestId, lines: [{ product_id: productId, quantity: 1 }], ...(bodyRole ? { role: bodyRole } : {}) }),
    });
    const forgedRole = await confirmOrderPost(routeRequest(retailerOne, 'distributor'));
    expect(forgedRole.status).toBe(400);
    const otherRetailer = await confirmOrderPost(routeRequest(retailerTwo));
    expect(otherRetailer.status).toBe(409);
    const allowedOrder = await confirmOrderPost(routeRequest(retailerOne));
    expect(allowedOrder.status).toBe(200);
    const allowedBody = await allowedOrder.json() as { order_id: string };
    const allowedRetry = await confirmOrderPost(routeRequest(retailerOne));
    expect((await allowedRetry.json() as { order_id: string }).order_id).toBe(allowedBody.order_id);

    const retailerInventory = await distributionDataGet(new NextRequest(`http://localhost:3000/api/local/distribution?resource=inventory&distributor_id=${distributorId}`, { headers: { cookie: `sutr_session=${retailerSession.token}` } }));
    expect(retailerInventory.status).toBe(200);
    const retailerInventoryRows = await retailerInventory.json() as { rows: Array<Record<string, unknown>> };
    expect(retailerInventoryRows.rows[0]).toHaveProperty('available');
    expect(retailerInventoryRows.rows[0].on_hand).toBeNull();
    expect(retailerInventoryRows.rows[0].reserved).toBeNull();
    const retailerOrderView = await distributionDataGet(new NextRequest(`http://localhost:3000/api/local/distribution?resource=orders&distributor_id=${distributorId}`, { headers: { cookie: `sutr_session=${retailerSession.token}` } }));
    expect(retailerOrderView.status).toBe(200);
    const retailerVisibleOrders = await retailerOrderView.json() as { rows: Array<{ id: string; retailer_id: string }> };
    expect(retailerVisibleOrders.rows.length).toBeGreaterThan(0);
    expect(retailerVisibleOrders.rows.every((order) => order.retailer_id === retailerOne)).toBe(true);

    const distributorReads = await withLocalUser(ids.distributor, (client) => client.query('select id from public.orders where distributor_id = $1', [distributorId]), appPool);
    const salesmanReads = await withLocalUser(ids.salesman, (client) => client.query('select id from public.orders where distributor_id = $1', [distributorId]), appPool);
    const retailerReads = await withLocalUser(ids.retailer, (client) => client.query('select id from public.orders where distributor_id = $1', [distributorId]), appPool);
    const deliveryReads = await withLocalUser(ids.delivery, (client) => client.query('select id from public.orders where distributor_id = $1', [distributorId]), appPool);
    expect(distributorReads.rowCount).toBe(4);
    expect(salesmanReads.rowCount).toBe(3);
    expect(retailerReads.rowCount).toBe(3);
    expect(deliveryReads.rowCount).toBe(0);

    const unauthenticated = await appPool.query('select id from public.orders where distributor_id = $1', [distributorId]);
    expect(unauthenticated.rowCount).toBe(0);

    const retailerDirectory = await withLocalUser(ids.retailer, (client) => client.query('select id from public.retailers where distributor_id = $1', [distributorId]), appPool);
    const salesmanDirectory = await withLocalUser(ids.salesman, (client) => client.query('select id from public.retailers where distributor_id = $1', [distributorId]), appPool);
    expect(retailerDirectory.rows.map((row) => row.id)).toEqual([retailerOne]);
    expect(salesmanDirectory.rows.map((row) => row.id)).toEqual([retailerOne]);
    const retailerProducts = await withLocalUser(ids.retailer, (client) => client.query('select id from public.products where distributor_id = $1', [distributorId]), appPool);
    expect(retailerProducts.rows.some((row) => row.id === productId)).toBe(true);
    const crossTenantProducts = await withLocalUser(ids.distributor, (client) => client.query('select id from public.products where id = $1', [foreignProductId]), appPool);
    expect(crossTenantProducts.rowCount).toBe(0);
    const foreignRetailerOrder = await distributorRepo.confirm({ distributorId, retailerId: retailerOne, requestId: crypto.randomUUID(), lines: [{ productId: foreignProductId, quantity: 1 }] });
    expect(foreignRetailerOrder.ok).toBe(false);
    await expect(adminPool.query(
      `insert into public.orders (distributor_id, retailer_id, channel, created_by)
       values ($1, $2, 'distributor', $3)`, [distributorId, foreignRetailerId, ids.distributor],
    )).rejects.toMatchObject({ code: '23503' });

    await expect(withLocalUser(ids.retailer, (client) => client.query('update public.memberships set role = \'distributor\' where user_id = $1', [ids.retailer]), appPool)).rejects.toMatchObject({ code: '42501' });
    await expect(withLocalUser(ids.delivery, (client) => client.query('update public.orders set subtotal = 0 where id = $1', [distributorOrder.ok ? distributorOrder.id : '']), appPool)).rejects.toMatchObject({ code: '42501' });
    const deliveryRepo = createPostgresOrderRepository(ids.delivery, appPool);
    const deliveryMutation = await deliveryRepo.dispatch(distributorOrder.ok ? distributorOrder.id : '');
    expect(deliveryMutation.ok).toBe(false);

    const canceled = await distributorRepo.cancel(distributorOrder.ok ? distributorOrder.id : '');
    expect(canceled.ok).toBe(true);
    const history = await withLocalUser(ids.distributor, (client) => client.query('select count(*)::int as count from public.order_items where order_id = $1', [distributorOrder.ok ? distributorOrder.id : '']), appPool);
    expect(history.rows[0].count).toBe(1);

    if (!salesmanOrder.ok) throw new Error('Salesman order fixture failed.');
    await distributorRepo.advance(salesmanOrder.id, 'packing');
    await distributorRepo.advance(salesmanOrder.id, 'ready');
    const assigned = await distributorRepo.assignDelivery(salesmanOrder.id, ids.delivery);
    expect(assigned.ok).toBe(true);
    const deliveryCanRead = await withLocalUser(ids.delivery, (client) => client.query('select id from public.orders where id = $1', [salesmanOrder.id]), appPool);
    expect(deliveryCanRead.rowCount).toBe(1);
    const deliverySession = await createLocalSession(ids.delivery, appPool);
    const deliveryOrderView = await distributionDataGet(new NextRequest(`http://localhost:3000/api/local/distribution?resource=orders&distributor_id=${distributorId}`, { headers: { cookie: `sutr_session=${deliverySession.token}` } }));
    expect(deliveryOrderView.status).toBe(200);
    const deliveryVisibleOrders = await deliveryOrderView.json() as { rows: Array<{ id: string; subtotal: number | null; retailer_id: string; lines: Array<{ unit_price: number | null }> }> };
    expect(deliveryVisibleOrders.rows.map((order) => order.id)).toEqual([salesmanOrder.id]);
    expect(deliveryVisibleOrders.rows[0].retailer_id).toBe(retailerOne);
    expect(deliveryVisibleOrders.rows[0].subtotal).toBeNull();
    expect(deliveryVisibleOrders.rows[0].lines[0].unit_price).toBeNull();
    const delivered = await distributorRepo.dispatch(salesmanOrder.id);
    expect(delivered.ok).toBe(true);
    const inventory = await adminPool.query<{ on_hand: number; reserved: number }>('select on_hand, reserved from public.inventory where product_id = $1', [productId]);
    expect(inventory.rows[0]).toMatchObject({ on_hand: 16, reserved: 3 });
    const movements = await adminPool.query<{ count: number }>("select count(*)::int as count from public.stock_movements where order_id = $1 and movement_type = 'dispatch'", [salesmanOrder.id]);
    expect(movements.rows[0].count).toBe(1);
    expect(retailerOrder.ok).toBe(true);
  }, 30_000);

  it('is idempotent on duplicate keys and prevents overselling under concurrent confirmations', async () => {
    const repository = createPostgresOrderRepository(ids.distributor, appPool);
    const requestId = crypto.randomUUID();
    const [first, retry] = await Promise.all([
      repository.confirm({ distributorId, retailerId: retailerTwo, requestId, lines: [{ productId: duplicateProductId, quantity: 1 }] }),
      repository.confirm({ distributorId, retailerId: retailerTwo, requestId, lines: [{ productId: duplicateProductId, quantity: 1 }] }),
    ]);
    expect(first.ok && retry.ok && first.id === retry.id).toBe(true);
    const changed = await repository.confirm({ distributorId, retailerId: retailerTwo, requestId, lines: [{ productId: duplicateProductId, quantity: 2 }] });
    expect(changed.ok).toBe(false);
    const duplicateInventory = await adminPool.query<{ reserved: number }>('select reserved from public.inventory where product_id = $1', [duplicateProductId]);
    expect(duplicateInventory.rows[0].reserved).toBe(1);

    const race = await Promise.all([
      repository.confirm({ distributorId, retailerId: retailerTwo, requestId: crypto.randomUUID(), lines: [{ productId: raceProductId, quantity: 1 }] }),
      repository.confirm({ distributorId, retailerId: retailerTwo, requestId: crypto.randomUUID(), lines: [{ productId: raceProductId, quantity: 1 }] }),
    ]);
    expect(race.filter((result) => result.ok)).toHaveLength(1);
    const raceInventory = await adminPool.query<{ on_hand: number; reserved: number }>('select on_hand, reserved from public.inventory where product_id = $1', [raceProductId]);
    expect(raceInventory.rows[0]).toMatchObject({ on_hand: 1, reserved: 1 });
    const failed = await repository.confirm({ distributorId, retailerId: retailerTwo, requestId: crypto.randomUUID(), lines: [{ productId: raceProductId, quantity: 1 }] });
    expect(failed.ok).toBe(false);
    const invalid = await repository.confirm({ distributorId, retailerId: retailerTwo, requestId: crypto.randomUUID(), lines: [{ productId: raceProductId, quantity: 0 }] });
    expect(invalid.ok).toBe(false);
  }, 30_000);

  it('completes the API workflow: salesman catalogue → retailer order → distributor order book', async () => {
    const salesmanSignIn = await signInPost(new NextRequest('http://localhost:3000/api/local/auth/sign-in', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify({ email: emails.salesman, password: 'LocalTest-Password-2026!' }),
    }));
    expect(salesmanSignIn.status).toBe(200);
    const salesmanSessionToken = salesmanSignIn.cookies.get('sutr_session')?.value;
    expect(salesmanSessionToken).toBeTruthy();
    const distributorSession = await createLocalSession(ids.distributor, appPool);
    const getData = (resource: string, token: string) => distributionDataGet(new NextRequest(
      `http://localhost:3000/api/local/distribution?resource=${resource}&distributor_id=${distributorId}`,
      { headers: { cookie: `sutr_session=${token}` } },
    ));
    const catalogueResponse = await getData('catalog', salesmanSessionToken!);
    expect(catalogueResponse.status).toBe(200);
    const catalogue = await catalogueResponse.json() as { rows: Array<{ id: string; available: number | null }> };
    expect(catalogue.rows.some((product) => product.id === productId && product.available !== null)).toBe(true);
    const retailerResponse = await getData('retailers', salesmanSessionToken!);
    expect(retailerResponse.status).toBe(200);
    const retailerData = await retailerResponse.json() as { rows: Array<{ id: string }> };
    expect(retailerData.rows.map((retailer) => retailer.id)).toEqual([retailerOne]);

    const requestId = crypto.randomUUID();
    const makeOrderRequest = () => new NextRequest('http://localhost:3000/api/local/orders/confirm', {
      method: 'POST', headers: { origin: 'http://localhost:3000', cookie: `sutr_session=${salesmanSessionToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ distributor_id: distributorId, retailer_id: retailerOne, request_id: requestId, lines: [{ product_id: productId, quantity: 2 }] }),
    });
    const placed = await confirmOrderPost(makeOrderRequest());
    expect(placed.status).toBe(200);
    const placedBody = await placed.json() as { order_id: string };
    const retry = await confirmOrderPost(makeOrderRequest());
    expect((await retry.json() as { order_id: string }).order_id).toBe(placedBody.order_id);

    const orderList = await distributionDataGet(new NextRequest(
      `http://localhost:3000/api/local/distribution?resource=orders&distributor_id=${distributorId}`,
      { headers: { cookie: `sutr_session=${distributorSession.token}` } },
    ));
    expect(orderList.status).toBe(200);
    const visibleOrders = await orderList.json() as { rows: Array<{ id: string; retailer_id: string; retailer_name: string; status: string; subtotal: number; lines: Array<{ product_id: string; quantity: number; unit_price: number }> }> };
    const persisted = visibleOrders.rows.find((order) => order.id === placedBody.order_id);
    expect(persisted).toMatchObject({ retailer_id: retailerOne, retailer_name: expect.any(String), status: 'confirmed', subtotal: 2400 });
    expect(persisted?.lines).toMatchObject([{ product_id: productId, quantity: 2, unit_price: 1200 }]);
    const stock = await adminPool.query<{ reserved: number }>('select reserved from public.inventory where product_id = $1', [productId]);
    const count = await adminPool.query<{ count: number }>('select count(*)::int as count from public.orders where idempotency_key = $1', [requestId]);
    expect(stock.rows[0].reserved).toBe(5);
    expect(count.rows[0].count).toBe(1);
  }, 30_000);

  it('adjusts stock only for distributors, preserves reservations, audits once and is idempotent', async () => {
    const distributorSession = await createLocalSession(ids.distributor, appPool);
    const salesmanSession = await createLocalSession(ids.salesman, appPool);
    const body = { distributor_id: distributorId, product_id: adjustProductId, delta: 3, reason: 'Counted new cartons at receiving', request_id: crypto.randomUUID() };
    const request = (token: string, payload: unknown) => new NextRequest('http://localhost:3000/api/local/inventory/adjust', {
      method: 'POST', headers: { origin: 'http://localhost:3000', cookie: `sutr_session=${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const adjusted = await adjustInventoryPost(request(distributorSession.token, body));
    expect(adjusted.status).toBe(200);
    expect(await adjusted.json()).toMatchObject({ on_hand: 13, reserved: 2, available: 11 });
    const retry = await adjustInventoryPost(request(distributorSession.token, body));
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ on_hand: 13, reserved: 2, available: 11 });
    const conflictingRetry = await adjustInventoryPost(request(distributorSession.token, { ...body, delta: 4 }));
    expect(conflictingRetry.status).toBe(409);

    const forbidden = await adjustInventoryPost(request(salesmanSession.token, { ...body, request_id: crypto.randomUUID() }));
    expect(forbidden.status).toBe(403);
    const belowReservation = await adjustInventoryPost(request(distributorSession.token, { ...body, delta: -12, request_id: crypto.randomUUID() }));
    expect(belowReservation.status).toBe(409);
    const invalid = await adjustInventoryPost(request(distributorSession.token, { ...body, delta: 0, request_id: crypto.randomUUID() }));
    expect(invalid.status).toBe(400);

    const inventory = await adminPool.query<{ on_hand: number; reserved: number }>('select on_hand, reserved from public.inventory where product_id = $1', [adjustProductId]);
    expect(inventory.rows[0]).toMatchObject({ on_hand: 13, reserved: 2 });
    const movement = await adminPool.query<{ count: number }>(
      "select count(*)::int as count from public.stock_movements where distributor_id = $1 and product_id = $2 and movement_type = 'adjustment' and idempotency_key = $3",
      [distributorId, adjustProductId, body.request_id],
    );
    expect(movement.rows[0].count).toBe(1);
  }, 30_000);
});
