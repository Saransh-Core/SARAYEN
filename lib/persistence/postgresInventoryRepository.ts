import type { Pool } from 'pg';
import type { InventoryRepository } from './inventoryRepository';
import { getLocalPool } from '../localdb/pool';
import { withLocalUser } from '../local-auth/sessions';

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'The inventory operation failed.';
  return { ok: false as const, error: message };
}

/** Local PostgreSQL implementation. userId must come from the validated server session. */
export function createPostgresInventoryRepository(userId: string, pool?: Pool): InventoryRepository {
  const db = pool ?? getLocalPool();
  return {
    async adjustStock(input) {
      try {
        const { rows } = await withLocalUser(userId, (client) => client.query<{ on_hand: number; reserved: number }>(
          'select on_hand, reserved from public.adjust_inventory_stock($1::uuid, $2::uuid, $3::integer, $4::text, $5::uuid)',
          [input.distributorId, input.productId, input.delta, input.reason, input.requestId],
        ), db);
        return { ok: true, onHand: Number(rows[0].on_hand), reserved: Number(rows[0].reserved) };
      } catch (error) { return failure(error); }
    },
  };
}
