import { describe, expect, it } from 'vitest';
import { createSeedState } from '../lib/domain/seed';
import { parseIntent, recogniseProducts, spokenResponse } from '../lib/voice/intent';

const NOW = new Date(2026, 10, 29, 12, 0, 0);
const state = createSeedState(NOW);
const run = (t: string, role: Parameters<typeof parseIntent>[1]['role'] = 'distributor') => parseIntent(t, { state, role, now: NOW });

describe('product recognition', () => {
  it('reads "5 carton Maggi" with quantity', () => {
    const [l] = recogniseProducts('5 carton maggi order karo', state.products);
    expect(l.productId).toBe('p1');
    expect(l.qty).toBe(5);
  });
  it('reads multiple products in one sentence', () => {
    const lines = recogniseProducts('10 carton maggi aur 4 bag tata salt', state.products);
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([['p1', 10], ['p3', 4]]);
  });
  it('understands Hindi number words', () => {
    const [l] = recogniseProducts('paanch bag atta chahiye', state.products);
    expect(l.productId).toBe('p4');
    expect(l.qty).toBe(5);
  });
  it('flags a missing quantity instead of guessing', () => {
    const [l] = recogniseProducts('maggi order karo', state.products);
    expect(l.qty).toBeNull();
  });
  it('shows scheme free units for the quantity heard', () => {
    const [l] = recogniseProducts('10 carton maggi', state.products, state, '2026-11-29');
    expect(l.freeQty).toBe(1);
  });
});

describe('intent classification', () => {
  it('treats "5 carton Maggi order karo" as an order and never mutates', () => {
    const r = run('5 carton Maggi order karo', 'retailer');
    expect(r.kind).toBe('place_order');
    expect(r.lines[0].qty).toBe(5);
    expect(r.disclosure).toMatch(/Preview only/);
  });
  it('treats "Aaj ke naye orders dikhao" as a read-only query', () => {
    const r = run('Aaj ke naye orders dikhao');
    expect(r.kind).toBe('query_orders');
    expect(r.mutates).toBe(false);
    expect(r.answer).toBeTruthy();
  });
  it('identifies the retailer for a salesman order', () => {
    const r = run('Sharma General Store 5 carton Maggi order karo', 'salesman');
    expect(r.kind).toBe('place_order');
    expect(r.retailer?.id).toBe('r1');
    expect(r.clarifications).toHaveLength(0);
  });
  it('asks which shop when none is named', () => {
    const r = run('5 carton Maggi order karo', 'salesman');
    expect(r.clarifications.map((c) => c.field)).toContain('retailer');
  });
  it('rejects a retailer who is not on the salesman route', () => {
    const r = run('Verma ke liye 5 carton Maggi order karo', 'salesman');
    expect(r.retailer).toBeUndefined();
    expect(r.clarifications.some((c) => c.id === 'route')).toBe(true);
  });
  it('asks for quantity when missing', () => {
    const r = run('Maggi order karo', 'retailer');
    expect(r.clarifications[0].field).toBe('quantity');
  });
  it('answers a retailer balance from real ledger numbers', () => {
    const r = run('Mera pending bill batao', 'retailer');
    expect(r.kind).toBe('query_balance');
    expect(r.answer).toMatch(/₹/);
  });
  it('answers offer questions from active schemes', () => {
    const r = run('Kaunsa offer chal raha hai?', 'retailer');
    expect(r.kind).toBe('query_offers');
    expect(r.answer).toMatch(/Maggi/);
  });
  it('previews stock additions without changing anything', () => {
    const r = run('Maggi ke 50 carton stock mein add karo');
    expect(r.kind).toBe('adjust_stock');
    expect(r.lines[0].qty).toBe(50);
    expect(r.mutates).toBe(true);
  });
  it('does not allow stock changes for a retailer', () => {
    expect(run('Maggi ke 50 carton stock mein add karo', 'retailer').kind).toBe('unsupported');
  });
  it('handles delivery discrepancy phrasing for delivery partners', () => {
    expect(run('9 carton deliver hue, ek missing hai', 'delivery').kind).toBe('delivery_report');
  });
  it('declines cancellation by voice', () => {
    expect(run('order cancel karo').kind).toBe('unsupported');
  });
  it('asks for rephrasing on gibberish and on empty input', () => {
    expect(run('blah blah').clarifications[0].field).toBe('intent');
    expect(run('   ').kind).toBe('unknown');
  });
  it('speaks an honest draft message for orders', () => {
    const r = run('10 carton maggi order karo', 'retailer');
    expect(spokenResponse(r, 'retailer')).toMatch(/draft/);
  });
});
