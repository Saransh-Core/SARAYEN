import { describe, expect, it } from 'vitest';
import { retailerLedger } from '../../lib/domain/invoice';
import { invoicesFor } from '../../lib/domain/selectors';
import { formatINR } from '../../lib/format';
import { createHarness } from './harness';

/** The four demonstration scenarios from VOICE_ARCHITECTURE.md, run end to end through the engine and the real domain functions. */
describe('Demo scenario 1 — Distributor', () => {
  it('adds stock, inspects incoming orders and checks a retailer’s balance', async () => {
    const h = createHarness('distributor');
    expect((await h.say('Maggi ke 50 carton stock mein add karo.')).status).toBe('confirm');
    expect((await h.say('confirm', 'tap')).status).toBe('success');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(92);
    const orders = await h.say('Aaj kitne naye orders aaye hain?');
    expect(orders.text).toMatch(/ORD-2481/);
    const owed = retailerLedger('r1', invoicesFor(h.state()), h.state().payments).outstanding;
    expect((await h.say('Sharma General Store ka total udhaar batao.')).text).toContain(formatINR(owed));
  });
});

describe('Demo scenario 2 — Salesman', () => {
  it('selects a retailer, books a multi-product order by voice and confirms it', async () => {
    const h = createHarness('salesman');
    await h.say('Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo.');
    expect(h.session().draft?.lines).toHaveLength(2);
    await h.say('Aur 5 Tata salt add kar do.');
    expect(h.session().draft?.lines).toHaveLength(3);
    const done = await h.say('confirm', 'tap');
    expect(done.status).toBe('success');
    const o = h.state().orders[0];
    expect(o).toMatchObject({ retailerId: 'r1', channel: 'salesman', status: 'placed' });
    expect(o.lines.map((l) => l.productId).sort()).toEqual(['p1', 'p2', 'p3']);
  });
});

describe('Demo scenario 3 — Retailer', () => {
  it('discovers an eligible offer, places an order through it, and asks about the pending balance', async () => {
    const h = createHarness('retailer');
    expect((await h.say('Maggi par koi offer chal rahi hai?')).text).toMatch(/10/);
    await h.say('Mujhe 10 carton Maggi order karna hai.');
    expect((await h.say('confirm', 'tap')).status).toBe('success');
    expect(h.state().orders[0].lines[0]).toMatchObject({ qty: 10, freeQty: 1 });
    const owed = retailerLedger('r1', invoicesFor(h.state()), h.state().payments).outstanding;
    expect((await h.say('Mera kitna udhaar baaki hai?')).text).toContain(formatINR(owed));
  });
});

describe('Demo scenario 4 — Delivery', () => {
  it('opens an assigned order, records a missing item and completes the delivery', async () => {
    const h = createHarness('delivery');
    expect((await h.say('Meri deliveries kaun si hain?')).text).toMatch(/ORD-2480/);
    const ask = await h.say('Gupta Store ke 10 carton mein se 9 deliver hue, ek missing hai.');
    expect(ask.status).toBe('confirm');
    expect((await h.say('confirm', 'tap')).status).toBe('success');
    const o = h.state().orders.find((x) => x.id === 'ORD-2480')!;
    expect(o.status).toBe('delivered');
    expect(o.lines[0].qty).toBe(10); // the original order is preserved
    expect(o.delivery!.lines[0]).toMatchObject({ deliveredQty: 9, shortfallQty: 1, reason: 'missing' });
    expect(invoicesFor(h.state()).some((i) => i.orderId === 'ORD-2480')).toBe(true);
  });
});
