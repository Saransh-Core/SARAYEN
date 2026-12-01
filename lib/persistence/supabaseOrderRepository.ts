import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../supabase/database.types';
import type { Json } from '../supabase/database.types';
import type { OrderRepository } from './orderRepository';

function failure(error: { message: string }) {
  return { ok: false as const, error: error.message };
}

/** RPC-only adapter: no client-side inventory or order table writes. Not wired into demo UI yet. */
export function createSupabaseOrderRepository(client: SupabaseClient<Database>): OrderRepository {
  return {
    async confirm(input) {
      const { data, error } = await client.rpc('confirm_order', {
        p_distributor_id: input.distributorId,
        p_retailer_id: input.retailerId,
        p_request_id: input.requestId,
        p_lines: input.lines.map(({ productId, quantity }) => ({ product_id: productId, quantity })) as Json,
      });
      return error ? failure(error) : { ok: true, id: data };
    },
    async advance(orderId, stage) {
      const { error } = await client.rpc('advance_order_stage', { p_order_id: orderId, p_stage: stage });
      return error ? failure(error) : { ok: true };
    },
    async assignDelivery(orderId, deliveryUserId) {
      const { error } = await client.rpc('assign_order_delivery', { p_order_id: orderId, p_delivery_user_id: deliveryUserId });
      return error ? failure(error) : { ok: true };
    },
    async dispatch(orderId) {
      const { error } = await client.rpc('dispatch_order', { p_order_id: orderId });
      return error ? failure(error) : { ok: true };
    },
    async cancel(orderId) {
      const { error } = await client.rpc('cancel_order', { p_order_id: orderId });
      return error ? failure(error) : { ok: true };
    },
  };
}
