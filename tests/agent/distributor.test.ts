import { describe, expect, it } from 'vitest';
import { retailerLedger } from '../../lib/domain/invoice';
import { invoicesFor } from '../../lib/domain/selectors';
import { formatINR } from '../../lib/format';
import { createHarness } from './harness';

describe('Distributor agent', () => {
  it('adds stock after a spoken confirmation (Hinglish)', async () => {
    const h = createHarness('distributor');
    const before = h.state().products.find((p) => p.id === 'p1')!.stock;
    const ask = await h.say('Maggi ke 50 carton stock mein add karo.');
    expect(ask.status).toBe('confirm');
    expect(ask.text).toMatch(/92/);
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(before); // nothing changed yet
    const done = await h.say('haan');
    expect(done.status).toBe('success');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(before + 50);
    expect(h.state().movements[0]).toMatchObject({ productId: 'p1', delta: 50 });
  });

  it('understands Devanagari Hindi', async () => {
    const h = createHarness('distributor');
    const r = await h.say('मैगी के पचास कार्टन स्टॉक में जोड़ो');
    expect(r.status).toBe('confirm');
    expect(r.lang).toBe('hi');
    expect(r.text).toMatch(/मैगी|Maggi/);
    await h.say('हाँ');
    expect(h.state().products.find((p) => p.id === 'p1')!.stock).toBe(92);
  });

  it('copes with speech-recognition spellings ("stop", mixed script)', async () => {
    const h = createHarness('distributor');
    const r = await h.say('maggi के पचास carton stop में जोड़ो');
    expect(r.status).toBe('confirm');
  });

  it('understands English', async () => {
    const h = createHarness('distributor');
    const r = await h.say('Add 20 bags of Tata salt to stock');
    expect(r.status).toBe('confirm');
    expect(r.lang).toBe('en');
    await h.say('yes');
    expect(h.state().products.find((p) => p.id === 'p3')!.stock).toBe(106);
  });

  it('counts new orders from real data', async () => {
    const r = await createHarness('distributor').say('Aaj kitne naye orders aaye hain?');
    expect(r.status).toBe('info');
    expect(r.text).toMatch(/1 naye order/);
    expect(r.text).toMatch(/ORD-2481/);
  });

  it('reports a retailer’s outstanding balance from the ledger, never invented', async () => {
    const h = createHarness('distributor');
    const expected = retailerLedger('r1', invoicesFor(h.state()), h.state().payments).outstanding;
    const r = await h.say('Sharma General Store ka total udhaar batao.');
    expect(r.text).toContain(formatINR(expected));
  });

  it('records a verified payment only after confirmation', async () => {
    const h = createHarness('distributor');
    const before = h.state().payments.length;
    const ask = await h.say('Gupta Store ne 5,000 rupaye diye hain, payment record karo.');
    expect(ask.status).toBe('confirm');
    expect(ask.text).toMatch(/5,000/);
    expect(h.state().payments.length).toBe(before);
    const done = await h.say('haan kar do');
    expect(done.status).toBe('success');
    const p = h.state().payments[0];
    expect(p).toMatchObject({ retailerId: 'r2', amount: 5000, status: 'verified' });
    expect(done.recordId).toBe(p.id);
  });

  it('understands spoken amounts ("paanch hazaar")', async () => {
    const h = createHarness('distributor');
    await h.say('Gupta Store ne paanch hazaar rupaye diye, payment record karo');
    await h.say('haan');
    expect(h.state().payments[0].amount).toBe(5000);
  });

  it('asks for the missing product when creating a scheme, then creates it', async () => {
    const h = createHarness('distributor');
    const q = await h.say('Buy 10 Get 1 Free ki scheme banao');
    expect(q.status).toBe('clarify');
    const confirm = await h.say('Parle');
    expect(confirm.status).toBe('confirm');
    expect(confirm.text).toMatch(/Parle-G/);
    const done = await h.say('haan');
    expect(done.status).toBe('success');
    const s = h.state().schemes[0];
    expect(s).toMatchObject({ productId: 'p5', buyQty: 10, freeQty: 1, status: 'active' });
  });

  it('refuses an overlapping scheme instead of creating it', async () => {
    const h = createHarness('distributor');
    const r = await h.say('Maggi par Buy 5 Get 1 Free ki scheme banao');
    expect(r.status).toBe('error');
  });

  it('lists low stock and checks one product', async () => {
    const h = createHarness('distributor');
    expect((await h.say('Kaunse products ka stock kam hai?')).text).toMatch(/Aashirvaad/);
    expect((await h.say('Maggi kitna stock hai?')).text).toMatch(/42/);
  });

  it('refuses to remove more stock than exists', async () => {
    const h = createHarness('distributor');
    const r = await h.say('Atta ka stock 100 bori kam karo');
    expect(['error', 'confirm', 'clarify']).toContain(r.status);
    if (r.status === 'confirm') {
      await h.say('haan');
      expect(h.state().products.find((p) => p.id === 'p4')!.stock).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not let the distributor agent place orders (not in its tool list)', async () => {
    const r = await createHarness('distributor').say('Sharma ke liye 10 carton Maggi book karo');
    expect(r.status).toBe('refused');
  });
});
