import { describe, expect, it } from 'vitest';
import { postgresVoiceState } from '../../lib/agent/postgresState';
import { ordersForRole, retailersForRole } from '../../lib/domain/selectors';
import { runTool, type AgentDeps } from '../../lib/agent/executor';
import { emptySession } from '../../lib/agent/types';

const product = {
  id: 'prod-1', sku: 'MAGGI', name: 'Maggi noodles', unit: 'carton', category: 'Noodles',
  price_per_unit: 250, available: 7, on_hand: 10, reserved: 3, reorder_level: 2,
};
const retailer = {
  id: 'ret-1', name: 'Sharma Store', area: 'Central', city: 'Jaipur', contact: null,
  salesman_user_id: 'authenticated-user-uuid', salesman_name: 'Asha Sharma',
};
const order = {
  id: 'order-uuid', order_number: 1234, retailer_id: 'ret-1', channel: 'salesman' as const,
  status: 'confirmed' as const, subtotal: 500, created_at: '2026-11-30T09:00:00.000Z',
  lines: [{ product_id: 'prod-1', quantity: 2, free_quantity: 0, unit_price: 250 }],
};

describe('PostgreSQL voice state adapter', () => {
  it('keeps physical, reserved and available inventory values distinct', () => {
    const state = postgresVoiceState([product], [retailer], [], 'distributor');
    expect(state.products[0]).toMatchObject({ stock: 7, onHand: 10, reserved: 3, reorderLevel: 2 });
  });

  it('speaks physical stock separately from reserved and orderable stock for distributors', () => {
    const state = postgresVoiceState([product], [retailer], [], 'distributor');
    const deps: AgentDeps = { getState: () => state, run: () => ({ ok: false, error: 'not used' }), now: () => new Date('2026-11-30T09:00:00.000Z') };
    const reply = runTool('distributor', 'get_stock', { product: 'Maggi noodles' }, emptySession('distributor'), deps, 'en');
    expect(reply.status).toBe('info');
    expect(reply.msg.en).toContain('10 physically on hand; 7 available after 3 reserved');
  });

  it('bridges only API-scoped salesman retailers and their orders into the shared selectors', () => {
    const state = postgresVoiceState([product], [retailer], [order], 'salesman');
    expect(retailersForRole(state, 'salesman').map((item) => item.id)).toEqual(['ret-1']);
    expect(ordersForRole(state, 'salesman').map((item) => item.id)).toEqual(['order-uuid']);
    expect(state.retailers[0].salesmanName).toBe('Asha Sharma');
    expect(state.orders[0].number).toBe(1234);
    expect(state.orders[0].lines[0]).toMatchObject({ productId: 'prod-1', qty: 2, unitPrice: 250 });
  });

  it('scopes retailer history, status and repeat-last to the authenticated retailer ID', () => {
    const otherRetailer = { ...retailer, id: 'ret-2', name: 'Other Store', salesman_user_id: null };
    const otherOrder = { ...order, id: 'other-order', order_number: 1240, retailer_id: 'ret-2' };
    const state = postgresVoiceState([product], [retailer, otherRetailer], [order, otherOrder], 'retailer');
    expect(retailersForRole(state, 'retailer', 'ret-1').map((item) => item.id)).toEqual(['ret-1']);
    expect(ordersForRole(state, 'retailer', 'ret-1').map((item) => item.id)).toEqual(['order-uuid']);
    const deps: AgentDeps = { getState: () => state, scopeId: 'ret-1', run: () => ({ ok: false, error: 'not used' }) };
    const latest = runTool('retailer', 'get_order', { order: 'last' }, emptySession('retailer'), deps, 'en');
    expect(latest.status).toBe('info');
    expect(latest.msg.en).toContain('ORD-1234');
    expect(latest.msg.en).not.toContain('ORD-1240');
    const repeat = runTool('retailer', 'draft_repeat_last', {}, emptySession('retailer'), deps, 'en');
    expect(repeat.status).toBe('confirm');
    expect(repeat.session.draft?.lines).toEqual([{ productId: 'prod-1', qty: 2 }]);
    expect(repeat.session.confirmation?.args.retailerId).toBe('ret-1');
  });

  it('exposes only assigned delivery rows and resolves product names from those rows', () => {
    const deliveryLines = [{ ...order.lines[0], name: 'Maggi noodles', unit: 'carton', unit_price: null }];
    const assigned = { ...order, lines: deliveryLines, status: 'out_for_delivery' as const, assigned_delivery_user_id: 'delivery-user' };
    const other = { ...order, id: 'other-order', order_number: 1240, retailer_id: 'ret-2', lines: deliveryLines, status: 'out_for_delivery' as const, assigned_delivery_user_id: 'other-user' };
    const otherRetailer = { ...retailer, id: 'ret-2', name: 'Other Store', salesman_user_id: null };
    const state = postgresVoiceState([], [retailer, otherRetailer], [assigned, other], 'delivery');
    expect(ordersForRole(state, 'delivery', 'delivery-user').map((item) => item.id)).toEqual(['order-uuid']);
    expect(state.products[0]).toMatchObject({ id: 'prod-1', name: 'Maggi noodles', price: 0 });
    const deps: AgentDeps = { getState: () => state, scopeId: 'delivery-user', run: () => ({ ok: false, error: 'not used' }) };
    const summary = runTool('delivery', 'get_delivery', {}, emptySession('delivery'), deps, 'en');
    expect(summary.status).toBe('info');
    expect(summary.msg.en).toContain('Sharma Store');
    expect(summary.msg.en).toContain('2 cartons Maggi noodles');
    expect(summary.msg.en).not.toContain('₹');
  });
});
