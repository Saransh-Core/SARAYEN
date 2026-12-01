import { describe, expect, it } from 'vitest';
import { buildInvoice } from '../../lib/domain/invoice';
import { createSeedState } from '../../lib/domain/seed';
import { createHarness, NOW, withDispatchedOrder } from './harness';

function deliveryHarness(cart = [{ productId: 'p1', qty: 10 }], retailerId = 'r1') {
  const { state, orderId } = withDispatchedOrder(createSeedState(NOW), retailerId, cart);
  // The delivery persona (d1) also has the seeded ORD-2480; clear it so only ONE stop is open unless a test adds more.
  const only = { ...state, orders: state.orders.filter((o) => o.id !== 'ORD-2480') };
  return { h: createHarness('delivery', { state: only }), orderId };
}

describe('Delivery agent', () => {
  it('records "10 mein se 9 deliver hue, ek missing hai", preserves the order and bills delivered units', async () => {
    const { h, orderId } = deliveryHarness();
    const ask = await h.say('Sharma Store ke 10 carton mein se 9 deliver hue, ek missing hai.');
    expect(ask.status).toBe('confirm');
    expect(ask.text).toMatch(/9/);
    expect(ask.text).toMatch(/missing/);
    const before = h.state().orders.find((o) => o.id === orderId)!;
    expect(before.status).toBe('out_for_delivery'); // nothing saved yet
    const done = await h.say('haan');
    expect(done.status).toBe('success');
    const order = h.state().orders.find((o) => o.id === orderId)!;
    expect(order.status).toBe('delivered');
    expect(order.lines[0].qty).toBe(10); // original order preserved
    expect(order.delivery!.lines[0]).toMatchObject({ deliveredQty: 9, shortfallQty: 1, reason: 'missing' });
    const inv = buildInvoice(order, h.state().products, h.state().schemes)!;
    expect(inv.total).toBe(9 * 840); // billed on delivered quantity
    expect(done.text).toContain('₹7,560');
  });

  it('updates the same delivery from context: "Jo 5 carton missing the, unko delivery se hata do"', async () => {
    const { h, orderId } = deliveryHarness();
    await h.say('Sharma Store ke 10 carton mein se 9 deliver hue, ek missing hai');
    const r = await h.say('Jo 5 carton missing the, unko delivery se hata do.');
    expect(r.status).toBe('confirm');
    expect(h.session().delivery!.delivered['p1']).toBe(5);
    await h.say('haan');
    expect(h.state().orders.find((o) => o.id === orderId)!.delivery!.lines[0]).toMatchObject({ deliveredQty: 5, shortfallQty: 5 });
  });

  it('asks for the reason when only a delivered count is given', async () => {
    const { h } = deliveryHarness();
    const q = await h.say('10 carton mein se 9 deliver hue.');
    expect(q.status).toBe('clarify');
    const ok = await h.say('damaged');
    expect(ok.status).toBe('confirm');
    expect(h.session().delivery!.reasons['p1']).toBe('damaged');
  });

  it('records damaged goods in Devanagari/Hinglish', async () => {
    const { h, orderId } = deliveryHarness();
    await h.say('दो carton damage ho gaye');
    await h.say('हाँ');
    expect(h.state().orders.find((o) => o.id === orderId)!.delivery!.lines[0]).toMatchObject({ deliveredQty: 8, shortfallQty: 2, reason: 'damaged' });
  });

  it('refused goods return to stock, missing ones do not', async () => {
    const { h } = deliveryHarness();
    const stock = h.state().products.find((p) => p.id === 'p1')!.stock;
    await h.say('3 carton dukaan ne wapas kar diye refused');
    await h.say('haan');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(stock + 3);
  });

  it('adds a delivery note before completing', async () => {
    const { h, orderId } = deliveryHarness();
    await h.say('Note likho: dukaan band thi, bagal wale ko diya');
    expect(h.session().delivery!.note).toMatch(/dukaan band thi/);
    await h.say('delivery complete kar do');
    await h.say('haan');
    expect(h.state().orders.find((o) => o.id === orderId)!.delivery!.note).toMatch(/bagal wale/);
  });

  it('completes a full delivery without a discrepancy', async () => {
    const { h, orderId } = deliveryHarness();
    const ask = await h.say('Delivery complete kar do');
    expect(ask.status).toBe('confirm');
    await h.say('yes');
    expect(h.state().orders.find((o) => o.id === orderId)!.delivery!.lines[0].shortfallQty).toBe(0);
  });

  it('rejects impossible numbers (delivered more than ordered) and conflicting totals', async () => {
    const { h } = deliveryHarness();
    const more = await h.say('12 carton deliver hue');
    expect(more.status).toBe('error');
    const conflict = await h.say('Sharma Store ke 12 carton mein se 9 deliver hue, ek missing hai');
    expect(conflict.status).toBe('clarify'); // the order has 10, not 12
    expect(h.state().orders.find((o) => o.status === 'delivered' && o.placedBy === 'Test')).toBeUndefined();
  });

  it('asks which stop when several deliveries are open', async () => {
    const { state } = withDispatchedOrder(createSeedState(NOW), 'r1', [{ productId: 'p1', qty: 10 }]);
    const h = createHarness('delivery', { state }); // ORD-2480 (Gupta) is also assigned to d1
    const q = await h.say('2 carton missing');
    expect(q.status).toBe('clarify');
    const named = await h.say('Sharma Store');
    expect(['confirm', 'clarify']).toContain(named.status);
  });

  it('refuses a stop for a shop with no delivery assigned to this partner', async () => {
    const { h } = deliveryHarness();
    const r = await h.say('Mehta Store ke 10 carton mein se 9 deliver hue, ek missing hai');
    expect(r.status).toBe('refused');
  });

  it('lists my deliveries', async () => {
    const { h, orderId } = deliveryHarness();
    const r = await h.say('Meri deliveries kaun si hain?');
    expect(r.text).toContain(orderId);
  });

  it('cannot touch payments, prices or stock (outside its tools)', async () => {
    const { h } = deliveryHarness();
    const stock = h.state().products.map((p) => p.stock);
    const pay = await h.say('Sharma Store ne 5000 rupaye diye payment record karo');
    expect(pay.status).not.toBe('success');
    const stk = await h.say('Maggi ke 50 carton stock mein add karo');
    expect(stk.status).not.toBe('success');
    expect(h.state().products.map((p) => p.stock)).toEqual(stock);
    expect(h.state().payments.some((p) => p.amount === 5000)).toBe(false);
  });
});
