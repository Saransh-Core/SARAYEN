import { describe, expect, it } from 'vitest';
import {
  addProduct, adjustStock, advanceOrder, assignDelivery, cancelOrder, createScheme, dispatchOrder,
  placeOrder, recordDelivery, recordPayment, validateDelivery, verifyPayment,
} from '../lib/domain/actions';
import { allocatePayments, buildInvoice, retailerLedger } from '../lib/domain/invoice';
import { freeUnitsFor, priceCart, schemeNudge, setCartQty } from '../lib/domain/pricing';
import { createSeedState } from '../lib/domain/seed';
import { distributorMetrics, invoicesFor, notificationsFor, ordersForRole } from '../lib/domain/selectors';
import type { DemoState } from '../lib/domain/types';
import { formatINR, formatINRCompact } from '../lib/format';

const NOW = new Date(2026, 10, 29, 12, 0, 0);
const seed = () => createSeedState(NOW);
function ok(r: ReturnType<typeof placeOrder>): DemoState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe('formatting', () => {
  it('uses Indian digit grouping', () => {
    expect(formatINR(1248000)).toBe('₹12,48,000');
    expect(formatINR(12480)).toBe('₹12,480');
    expect(formatINR(-500)).toBe('−₹500');
  });
  it('compacts lakhs and crores', () => {
    expect(formatINRCompact(482000)).toBe('₹4.82L');
    expect(formatINRCompact(25000000)).toBe('₹2.5Cr');
    expect(formatINRCompact(86420)).toBe('₹86,420');
  });
});

describe('Buy X Get Y free', () => {
  const once = { buyQty: 10, freeQty: 1, repeating: false };
  const repeat = { buyQty: 10, freeQty: 1, repeating: true };
  it('grants nothing below the threshold', () => expect(freeUnitsFor(once, 9)).toBe(0));
  it('grants the free units at the threshold', () => expect(freeUnitsFor(once, 10)).toBe(1));
  it('does not repeat when repeating is off', () => expect(freeUnitsFor(once, 35)).toBe(1));
  it('repeats per full multiple when repeating is on', () => {
    expect(freeUnitsFor(repeat, 25)).toBe(2);
    expect(freeUnitsFor(repeat, 30)).toBe(3);
  });
  it('tells the retailer how many more to buy', () => {
    const s = { ...seed().schemes[0], buyQty: 10, freeQty: 1, repeating: false };
    expect(schemeNudge(s, 7)).toEqual({ needed: 3, free: 1 });
    expect(schemeNudge(s, 10)).toBeUndefined();
  });
  it('applies a live scheme when pricing a cart and ignores it outside the dates', () => {
    const s = seed();
    const cart = setCartQty([], 'p1', 10);
    const priced = priceCart(cart, s.products, s.schemes, '2026-11-29');
    expect(priced.subtotal).toBe(8400);
    expect(priced.freeUnits).toBe(1);
    expect(priced.freeValue).toBe(840);
    const expired = priceCart(cart, s.products, s.schemes, '2027-06-01');
    expect(expired.freeUnits).toBe(0);
  });
  it('does not apply a paused scheme', () => {
    const s = seed();
    s.schemes[0].status = 'paused';
    expect(priceCart(setCartQty([], 'p1', 10), s.products, s.schemes, '2026-11-29').freeUnits).toBe(0);
  });
});

describe('seed data is internally consistent', () => {
  it('has unique ids and every order references real retailers and products', () => {
    const s = seed();
    expect(new Set(s.orders.map((o) => o.id)).size).toBe(s.orders.length);
    for (const o of s.orders) {
      expect(s.retailers.some((r) => r.id === o.retailerId)).toBe(true);
      for (const l of o.lines) expect(s.products.some((p) => p.id === l.productId)).toBe(true);
    }
  });
  it('delivered orders have invoices and others do not', () => {
    const s = seed();
    const invoices = invoicesFor(s);
    expect(invoices.length).toBe(s.orders.filter((o) => o.status === 'delivered').length);
  });
  it('ledger balances equal invoices minus verified payments for every retailer', () => {
    const s = seed();
    const invoices = invoicesFor(s);
    for (const r of s.retailers) {
      const l = retailerLedger(r.id, invoices, s.payments);
      const inv = invoices.filter((i) => i.retailerId === r.id).reduce((a, i) => a + i.total, 0);
      const paid = s.payments.filter((p) => p.retailerId === r.id && p.status === 'verified').reduce((a, p) => a + p.amount, 0);
      expect(l.outstanding).toBe(Math.max(0, inv - paid));
      expect(l.invoices.reduce((a, i) => a + i.balance, 0)).toBe(l.outstanding);
    }
  });
  it('distributor outstanding equals the sum of retailer balances', () => {
    const s = seed();
    const sum = s.retailers.reduce((a, r) => a + retailerLedger(r.id, invoicesFor(s), s.payments).outstanding, 0);
    expect(distributorMetrics(s, NOW).outstanding).toBe(sum);
  });
});

describe('invoice reflects DELIVERED quantities', () => {
  it('bills the damaged-atta order for 9 bags, not 10', () => {
    const s = seed();
    const inv = invoicesFor(s).find((i) => i.orderId === 'ORD-2478')!;
    const atta = inv.lines.find((l) => l.productId === 'p4')!;
    expect(atta.orderedQty).toBe(10);
    expect(atta.billedQty).toBe(9);
    expect(atta.amount).toBe(9 * 425);
    expect(inv.orderedTotal).toBe(5 * 840 + 10 * 425);
    expect(inv.total).toBe(5 * 840 + 9 * 425);
    expect(inv.adjustment).toBe(425);
  });
  it('takes away the free carton when the scheme is no longer earned on delivered quantity', () => {
    let s = seed();
    // Order 10 + 1 free, then deliver only 9 paid + 1 free.
    s = ok(placeOrder(s, { retailerId: 'r1', cart: [{ productId: 'p1', qty: 10 }], channel: 'retailer', placedBy: 'Test' }, NOW));
    const id = s.orders[0].id;
    expect(s.orders[0].lines[0].freeQty).toBe(1);
    s = ok(advanceOrder(s, id, 'confirmed', 'D', NOW));
    s = ok(advanceOrder(s, id, 'packing', 'D', NOW));
    s = ok(advanceOrder(s, id, 'ready', 'D', NOW));
    s = ok(assignDelivery(s, id, 'd1', 'D', NOW));
    s = ok(dispatchOrder(s, id, 'D', NOW));
    s = ok(recordDelivery(s, id, [{ productId: 'p1', deliveredQty: 9, deliveredFreeQty: 1, reason: 'missing' }], '', 'Mohan', 'd1', NOW));
    const inv = buildInvoice(s.orders[0], s.products, s.schemes)!;
    const line = inv.lines[0];
    expect(line.freeQty).toBe(0);
    expect(line.billedQty).toBe(10); // 9 delivered + 1 former free unit billed
    expect(inv.notes.join(' ')).toMatch(/Scheme not earned/);
  });
  it('keeps the free carton when the full paid quantity is delivered', () => {
    const s = seed();
    const inv = invoicesFor(s).find((i) => i.orderId === 'ORD-2475')!;
    const maggi = inv.lines.find((l) => l.productId === 'p1')!;
    expect(maggi.freeQty).toBe(1);
    expect(maggi.billedQty).toBe(12);
    expect(maggi.amount).toBe(12 * 840);
  });
  it('has no invoice before delivery', () => {
    const s = seed();
    expect(buildInvoice(s.orders.find((o) => o.id === 'ORD-2480')!, s.products, s.schemes)).toBeNull();
  });
});

describe('payments and balances', () => {
  it('allocates verified payments oldest invoice first', () => {
    const s = seed();
    const gupta = invoicesFor(s).filter((i) => i.retailerId === 'r2');
    const out = allocatePayments(gupta, s.payments.filter((p) => p.retailerId === 'r2'));
    expect(out[0].paid).toBe(2000);
    expect(out[0].status).toBe('part_paid');
  });
  it('does not count payments awaiting verification until verified', () => {
    let s = seed();
    const before = retailerLedger('r1', invoicesFor(s), s.payments);
    expect(before.awaitingVerification).toBe(2000);
    s = ok(verifyPayment(s, 'PAY-1043'));
    const after = retailerLedger('r1', invoicesFor(s), s.payments);
    expect(after.outstanding).toBe(before.outstanding - 2000);
    expect(after.awaitingVerification).toBe(0);
  });
  it('records a payment with validation', () => {
    const s = seed();
    expect(recordPayment(s, { retailerId: 'r1', amount: 0, method: 'UPI', recordedBy: 'x', status: 'verified' }).ok).toBe(false);
    expect(recordPayment(s, { retailerId: 'r1', amount: 12.5, method: 'UPI', recordedBy: 'x', status: 'verified' }).ok).toBe(false);
    const r = recordPayment(s, { retailerId: 'r1', amount: 1000, method: 'Cash', recordedBy: 'x', status: 'verified' });
    expect(r.ok && r.id).toBe('PAY-1044');
  });
});

describe('order workflow', () => {
  it('rejects empty orders and over-stock quantities', () => {
    const s = seed();
    expect(placeOrder(s, { retailerId: 'r1', cart: [], channel: 'retailer', placedBy: 'x' }).ok).toBe(false);
    const r = placeOrder(s, { retailerId: 'r1', cart: [{ productId: 'p4', qty: 500 }], channel: 'retailer', placedBy: 'x' });
    expect(r.ok).toBe(false);
  });
  it('runs the full journey: place → prepare → assign → dispatch → deliver → invoice', () => {
    let s = seed();
    const stockBefore = s.products.find((p) => p.id === 'p3')!.stock;
    s = ok(placeOrder(s, { retailerId: 'r1', cart: [{ productId: 'p3', qty: 4 }], channel: 'retailer', placedBy: 'Anil' }, NOW));
    const id = s.orders[0].id;
    expect(id).toBe('ORD-2484');
    expect(s.products.find((p) => p.id === 'p3')!.stock).toBe(stockBefore); // no deduction at placing
    expect(dispatchOrder(s, id, 'D').ok).toBe(false); // cannot skip steps
    s = ok(advanceOrder(s, id, 'confirmed', 'D', NOW));
    s = ok(advanceOrder(s, id, 'packing', 'D', NOW));
    s = ok(advanceOrder(s, id, 'ready', 'D', NOW));
    expect(dispatchOrder(s, id, 'D').ok).toBe(false); // needs a delivery person
    s = ok(assignDelivery(s, id, 'd2', 'D', NOW));
    s = ok(dispatchOrder(s, id, 'D', NOW));
    expect(s.products.find((p) => p.id === 'p3')!.stock).toBe(stockBefore - 4); // deducted at dispatch
    s = ok(recordDelivery(s, id, [{ productId: 'p3', deliveredQty: 4, deliveredFreeQty: 0 }], '', 'Imran', 'd2', NOW));
    const inv = invoicesFor(s).find((i) => i.orderId === id)!;
    expect(inv.total).toBe(4 * 245);
    expect(s.orders[0].status).toBe('delivered');
  });
  it('blocks dispatch when stock is insufficient and leaves state untouched', () => {
    let s = seed();
    const id = 'ORD-2479';
    s = ok(assignDelivery(s, id, 'd1', 'D', NOW));
    s = { ...s, products: s.products.map((p) => (p.id === 'p6' ? { ...p, stock: 1 } : p)) };
    const r = dispatchOrder(s, id, 'D', NOW);
    expect(r.ok).toBe(false);
    expect(s.products.find((p) => p.id === 'p1')!.stock).toBe(42);
  });
  it('returns refused goods to stock but not damaged goods', () => {
    let s = seed();
    const stock = s.products.find((p) => p.id === 'p3')!.stock;
    s = ok(recordDelivery(s, 'ORD-2480', [
      { productId: 'p1', deliveredQty: 10, deliveredFreeQty: 1 },
      { productId: 'p3', deliveredQty: 2, deliveredFreeQty: 0, reason: 'refused' },
    ], 'Shop closed early', 'Mohan', 'd1', NOW));
    expect(s.products.find((p) => p.id === 'p3')!.stock).toBe(stock + 2);
    const inv = buildInvoice(s.orders.find((o) => o.id === 'ORD-2480')!, s.products, s.schemes)!;
    expect(inv.total).toBe(10 * 840 + 2 * 245);
  });
  it('requires a reason and valid quantities for delivery discrepancies', () => {
    const s = seed();
    const order = s.orders.find((o) => o.id === 'ORD-2480')!;
    expect(validateDelivery(order, [{ productId: 'p1', deliveredQty: 9, deliveredFreeQty: 1 }, { productId: 'p3', deliveredQty: 4, deliveredFreeQty: 0 }])).toMatch(/reason/);
    expect(validateDelivery(order, [{ productId: 'p1', deliveredQty: 11, deliveredFreeQty: 1 }, { productId: 'p3', deliveredQty: 4, deliveredFreeQty: 0 }])).toMatch(/more than ordered/);
    expect(validateDelivery(order, [{ productId: 'p1', deliveredQty: -1, deliveredFreeQty: 1 }, { productId: 'p3', deliveredQty: 4, deliveredFreeQty: 0 }])).toMatch(/zero or more/);
  });
  it('cancels only orders that have not left the warehouse', () => {
    const s = seed();
    expect(cancelOrder(s, 'ORD-2481', 'x').ok).toBe(true);
    expect(cancelOrder(s, 'ORD-2480', 'x').ok).toBe(false);
    expect(cancelOrder(s, 'ORD-2478', 'x').ok).toBe(false);
  });
});

describe('inventory and schemes', () => {
  it('adjusts stock with a reason, never below zero', () => {
    const s = seed();
    expect(adjustStock(s, 'p4', 10, '', 'x').ok).toBe(false);
    expect(adjustStock(s, 'p4', -100, 'Damaged', 'x').ok).toBe(false);
    const r = adjustStock(s, 'p4', 20, 'Purchase received', 'x', NOW);
    expect(r.ok && r.state.products.find((p) => p.id === 'p4')!.stock).toBe(29);
    expect(r.ok && r.state.movements[0].delta).toBe(20);
  });
  it('adds a product and rejects duplicate SKUs', () => {
    const s = seed();
    const input = { name: 'Surf Excel', sku: 'SUR-1K', unit: 'case', category: 'Home care', price: 900, stock: 5, reorderLevel: 2 };
    const r = addProduct(s, input, 'x', NOW);
    expect(r.ok).toBe(true);
    expect(r.ok && addProduct(r.state, input, 'x', NOW).ok).toBe(false);
  });
  it('creates a Buy X Get Y offer that retailers then order through', () => {
    let s = seed();
    const r = createScheme(s, { productId: 'p5', buyQty: 6, freeQty: 1, repeating: true, startsOn: '2026-11-01', endsOn: '2026-12-31' });
    expect(r.ok).toBe(true);
    s = ok(r);
    s = ok(placeOrder(s, { retailerId: 'r1', cart: [{ productId: 'p5', qty: 13 }], channel: 'retailer', placedBy: 'Anil' }, NOW));
    expect(s.orders[0].lines[0].freeQty).toBe(2);
    expect(s.orders[0].lines[0].schemeId).toBeDefined();
  });
  it('rejects overlapping or invalid offers', () => {
    const s = seed();
    const base = { productId: 'p1', buyQty: 5, freeQty: 1, repeating: false, startsOn: '2026-11-20', endsOn: '2026-12-05' };
    expect(createScheme(s, base).ok).toBe(false); // overlaps seed offer
    expect(createScheme(s, { ...base, productId: 'p2', endsOn: '2026-11-01' }).ok).toBe(false);
    expect(createScheme(s, { ...base, productId: 'p2', freeQty: 9 }).ok).toBe(false);
  });
});

describe('role scoping and notifications', () => {
  it('scopes orders per role', () => {
    const s = seed();
    expect(ordersForRole(s, 'retailer').every((o) => o.retailerId === 'r1')).toBe(true);
    expect(ordersForRole(s, 'delivery').every((o) => o.assignedToId === 'd1')).toBe(true);
    expect(ordersForRole(s, 'salesman').every((o) => ['r1', 'r2', 'r5'].includes(o.retailerId))).toBe(true);
    expect(ordersForRole(s, 'distributor').length).toBe(s.orders.length);
  });
  it('derives notifications from state', () => {
    const s = seed();
    const n = notificationsFor(s, 'distributor');
    expect(n.some((x) => x.id === 'new-ORD-2481')).toBe(true);
    expect(n.some((x) => x.id === 'assign-ORD-2479')).toBe(true);
    expect(n.some((x) => x.id.startsWith('stock-p4'))).toBe(true);
  });
});
