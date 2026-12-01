import type { Pool } from 'pg';
import type { OrderRepository } from './orderRepository';
import { getLocalPool } from '../localdb/pool';
import { withLocalUser } from '../local-auth/sessions';

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'The database operation failed.';
  return { ok: false as const, error: message };
}

/** Local PostgreSQL implementation. userId must come from a server-validated local session. */
export function createPostgresOrderRepository(userId: string, pool?: Pool): OrderRepository {
  const db = pool ?? getLocalPool();
  const asUser = <T>(work: Parameters<typeof withLocalUser<T>>[1]) => withLocalUser(userId, work, db);
  return {
    async confirm(input) {
      try {
        const { rows } = await asUser((client) => client.query<{ id: string }>(
          `select public.confirm_order($1::uuid, $2::uuid, $3::uuid, $4::jsonb) as id`,
          [input.distributorId, input.retailerId, input.requestId, JSON.stringify(input.lines.map(({ productId, quantity }) => ({ product_id: productId, quantity })))],
        ));
        return { ok: true, id: rows[0].id };
      } catch (error) { return failure(error); }
    },
    async advance(orderId, stage) {
      try { await asUser((client) => client.query('select public.advance_order_stage($1::uuid, $2::text)', [orderId, stage])); return { ok: true }; }
      catch (error) { return failure(error); }
    },
    async assignDelivery(orderId, deliveryUserId) {
      try { await asUser((client) => client.query('select public.assign_order_delivery($1::uuid, $2::uuid)', [orderId, deliveryUserId])); return { ok: true }; }
      catch (error) { return failure(error); }
    },
    async dispatch(orderId) {
      try { await asUser((client) => client.query('select public.dispatch_order($1::uuid)', [orderId])); return { ok: true }; }
      catch (error) { return failure(error); }
    },
    async cancel(orderId) {
      try { await asUser((client) => client.query('select public.cancel_order($1::uuid)', [orderId])); return { ok: true }; }
      catch (error) { return failure(error); }
    },
  };
}

