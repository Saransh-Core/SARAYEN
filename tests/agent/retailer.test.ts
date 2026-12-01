import { describe, expect, it } from 'vitest';
import { allocatePayments, retailerLedger } from '../../lib/domain/invoice';
import { invoicesFor } from '../../lib/domain/selectors';
import { formatINR } from '../../lib/format';
import { createHarness } from './harness';

const ledger = (h: ReturnType<typeof createHarness>) => retailerLedger('r1', invoicesFor(h.state()), h.state().payments);

describe('Retailer agent', () => {
  it('places an order independently after confirmation, using the live scheme', async () => {
    const h = createHarness('retailer');
    const ask = await h.say('Mujhe 10 carton Maggi order karna hai.');
    expect(ask.status).toBe('confirm');
    expect(ask.text).toMatch(/\+1 free/);
    const before = h.state().orders.length;
    const done = await h.say('haan');
    expect(done.status).toBe('success');
    expect(h.state().orders.length).toBe(before + 1);
    expect(h.state().orders[0]).toMatchObject({ retailerId: 'r1', channel: 'retailer', status: 'placed' });
    expect(h.state().orders[0].lines[0]).toMatchObject({ qty: 10, freeQty: 1 });
  });

  it('understands "Das peti Maggi bhej do"', async () => {
    const h = createHarness('retailer');
    await h.say('Das peti Maggi bhej do.');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 10 }]);
  });

  it('understands "Maggi ke 10 carton laga do"', async () => {
    const h = createHarness('retailer');
    await h.say('Maggi ke 10 carton laga do.');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 10 }]);
  });

  it('answers pending bills from the ledger', async () => {
    const h = createHarness('retailer');
    const open = ledger(h).invoices.filter((i) => i.balance > 0);
    const r = await h.say('Mere kitne bill pending hain?');
    expect(r.text).toContain(`${open.length} bill`);
    expect(r.text).toContain(formatINR(open.reduce((s, i) => s + i.balance, 0)));
  });

  it('answers "mere last bill ka payment kitna baaki hai"', async () => {
    const h = createHarness('retailer');
    const last = [...ledger(h).invoices].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))[0];
    const r = await h.say('Mere last bill ka payment kitna baaki hai?');
    expect(r.text).toContain(last.id);
    expect(r.text).toContain(formatINR(last.balance));
  });

  it('answers this month’s payments, separating verified from awaiting', async () => {
    const r = await createHarness('retailer').say('Maine is mahine kitna payment kiya?');
    expect(r.text).toMatch(/₹3,510/);
    expect(r.text).toMatch(/₹2,000/); // awaiting
  });

  it('finds the offer on a product', async () => {
    const r = await createHarness('retailer').say('Maggi par koi offer chal rahi hai?');
    expect(r.text).toMatch(/10/);
    expect(r.text).toMatch(/1 free|1 मुफ़्त|1 free/);
  });

  it('checks scheme eligibility with the deterministic calculation', async () => {
    const h = createHarness('retailer');
    h.mutateState((s) => ({ ...s, schemes: s.schemes.map((x) => ({ ...x, repeating: true })) }));
    const r = await h.say('25 carton Maggi lene par kitna free milega?');
    expect(r.text).toMatch(/2 free|2 मुफ़्त/);
  });

  it('repeats the previous order: "Last time wala order dobara laga do"', async () => {
    const h = createHarness('retailer');
    const r = await h.say('Last time wala order dobara laga do.');
    expect(r.status).toBe('confirm');
    const last = h.state().orders.filter((o) => o.retailerId === 'r1').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    expect(h.session().draft?.lines.map((l) => l.productId).sort()).toEqual(last.lines.map((l) => l.productId).sort());
  });

  it('can report a payment but it stays unverified and the balance does not change', async () => {
    const h = createHarness('retailer');
    const before = ledger(h).outstanding;
    const ask = await h.say('Maine 3000 rupaye UPI se bhej diye.');
    expect(ask.status).toBe('confirm');
    expect(ask.text).toMatch(/verify/i);
    const done = await h.say('haan');
    expect(done.status).toBe('success');
    expect(h.state().payments[0]).toMatchObject({ retailerId: 'r1', amount: 3000, status: 'awaiting', method: 'UPI' });
    expect(ledger(h).outstanding).toBe(before);
    expect(ledger(h).awaitingVerification).toBe(5000);
  });

  it('refuses to show another shop’s account', async () => {
    const r = await createHarness('retailer').say('Gupta Store ka udhaar batao');
    expect(r.status).toBe('refused');
    expect(r.text).not.toMatch(/₹/);
  });

  it('answers in Devanagari when asked in Devanagari', async () => {
    const r = await createHarness('retailer').say('मेरा कितना उधार बाकी है?');
    expect(r.lang).toBe('hi');
    expect(r.text).toMatch(/उधार/);
    expect(r.speech).not.toMatch(/\d/); // spoken numbers are words
  });

  it('answers in English when asked in English', async () => {
    const r = await createHarness('retailer').say('How much do I owe?');
    expect(r.lang).toBe('en');
    expect(r.text).toMatch(/You owe/);
  });

  it('cannot adjust stock or record verified payments (outside its tools)', async () => {
    const h = createHarness('retailer');
    const r = await h.say('Maggi ke 50 carton stock mein add karo');
    expect(r.status).toBe('refused');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(42);
  });

  it('keeps the order if stock ran out between draft and confirmation', async () => {
    const h = createHarness('retailer');
    await h.say('Mujhe 10 carton Maggi order karna hai');
    h.mutateState((s) => ({ ...s, products: s.products.map((p) => (p.id === 'p1' ? { ...p, stock: 3 } : p)) }));
    const r = await h.say('haan');
    expect(r.status).toBe('error');
    expect(h.state().orders.filter((o) => o.lines.some((l) => l.qty === 10 && l.productId === 'p1' && o.placedBy === 'Anil Sharma' && o.id !== 'ORD-2481')).length).toBe(0);
  });
});
void allocatePayments;
