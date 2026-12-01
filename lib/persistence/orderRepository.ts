/** Persistence boundary for order commands. The current UI still uses DemoProvider. */
export interface OrderRepository {
  confirm(input: { distributorId: string; retailerId: string; requestId: string; lines: Array<{ productId: string; quantity: number }> }): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  advance(orderId: string, stage: 'packing' | 'ready'): Promise<{ ok: true } | { ok: false; error: string }>;
  assignDelivery(orderId: string, deliveryUserId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  dispatch(orderId: string): Promise<{ ok: true } | { ok: false; error: string }>;
  cancel(orderId: string): Promise<{ ok: true } | { ok: false; error: string }>;
}
