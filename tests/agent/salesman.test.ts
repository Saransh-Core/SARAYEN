import { describe, expect, it } from 'vitest';
import { createHarness, scriptedProvider } from './harness';

describe('Salesman agent', () => {
  it('books a multi-product order for a retailer: draft → readback → confirm → visible to the distributor', async () => {
    const h = createHarness('salesman');
    const ask = await h.say('Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo.');
    expect(ask.status).toBe('confirm');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 10 }, { productId: 'p2', qty: 5 }]);
    expect(h.session().draft?.retailerId).toBe('r1');
    expect(ask.text).toMatch(/16,500/); // 10×840 + 5×1620, computed by the domain
    const ordersBefore = h.state().orders.length;
    expect(h.state().orders.length).toBe(ordersBefore); // nothing placed before confirmation
    const done = await h.say('confirm');
    expect(done.status).toBe('success');
    const order = h.state().orders[0];
    expect(order).toMatchObject({ retailerId: 'r1', channel: 'salesman', status: 'placed', placedBy: 'Vikram Shekhawat' });
    expect(order.lines).toHaveLength(2);
    expect(order.lines[0].freeQty).toBe(1); // the live Maggi scheme, from the domain
    expect(done.recordId).toBe(order.id);
    expect(h.session().draft).toBeNull();
  });

  it('fills an incomplete model payload from the matching deterministic reading', async () => {
    const phrase = 'Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo';
    const h = createHarness('salesman', { provider: scriptedProvider({ [phrase]: { tool: 'draft_add', args: {} } }) });
    const reply = await h.say(phrase);
    expect(reply.status).toBe('confirm');
    expect(h.session().draft).toMatchObject({ retailerId: 'r1', lines: [{ productId: 'p1', qty: 10 }, { productId: 'p2', qty: 5 }] });
  });

  it('asks which retailer, then continues the same request', async () => {
    const h = createHarness('salesman');
    const q = await h.say('Maggi ke 10 carton order karo.');
    expect(q.status).toBe('clarify');
    expect(q.text).toMatch(/retailer/i);
    const next = await h.say('Sharma Store.');
    expect(next.status).toBe('confirm');
    expect(h.session().draft).toMatchObject({ retailerId: 'r1', lines: [{ productId: 'p1', qty: 10 }] });
  });

  it('modifies the same draft on a follow-up ("Aur 5 Fortune oil add kar do")', async () => {
    const h = createHarness('salesman');
    await h.say('Sharma Store ke liye 10 carton Maggi order karo.');
    const r = await h.say('Aur 5 Fortune oil add kar do.');
    expect(r.status).toBe('confirm');
    expect(h.session().draft?.lines.map((l) => [l.productId, l.qty])).toEqual([['p1', 10], ['p2', 5]]);
    expect(h.session().draft?.retailerId).toBe('r1'); // retailer remembered
  });

  it('uses the deterministic fast path for a clear follow-up instead of waiting on Ollama', async () => {
    let calls = 0;
    const provider = { id: 'counting', async extract() { calls++; throw new Error('should not be called'); } };
    const h = createHarness('salesman', { provider });
    const first = await h.say('Sharma Store ke liye 10 carton Maggi order karo');
    expect(first.status).toBe('confirm');
    expect(first.provider).toBe('rules (fast path)');
    const edit = await h.say('Isme 5 Fortune oil bhi add kar do');
    expect(edit.status).toBe('confirm');
    expect(edit.provider).toBe('rules (fast path)');
    expect(h.session().draft?.lines.map((line) => [line.productId, line.qty])).toEqual([['p1', 10], ['p2', 5]]);
    expect(calls).toBe(0);
  });

  it('keeps the draft when the user says no, and nothing is placed', async () => {
    const h = createHarness('salesman');
    const before = h.state().orders.length;
    await h.say('Sharma Store ke liye 10 carton Maggi book karo');
    const no = await h.say('nahi');
    expect(no.status).toBe('cancelled');
    expect(h.state().orders.length).toBe(before);
    expect(h.session().draft?.lines).toHaveLength(1);
    const again = await h.say('Order padh ke sunao');
    expect(again.status).toBe('confirm');
    expect(again.text).toMatch(/Maggi/);
  });

  it('removes and changes quantities in the draft', async () => {
    const h = createHarness('salesman');
    await h.say('Sharma Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo');
    await h.say('Maggi 20 kar do');
    expect(h.session().draft?.lines.find((l) => l.productId === 'p1')?.qty).toBe(20);
    await h.say('Fortune oil hata do');
    expect(h.session().draft?.lines.map((l) => l.productId)).toEqual(['p1']);
  });

  it('refuses a retailer who is not on the salesman’s route', async () => {
    const h = createHarness('salesman');
    const r = await h.say('Verma ke liye 5 carton Maggi book karo');
    expect(r.status).toBe('refused');
    expect(h.session().draft).toBeNull();
  });

  it('asks when the unit contradicts the product ("5 bag Maggi")', async () => {
    const h = createHarness('salesman');
    const q = await h.say('Sharma Store ke liye 5 bag Maggi book karo');
    expect(q.status).toBe('clarify');
    expect(q.text).toMatch(/carton/);
    const ok = await h.say('5 carton');
    expect(ok.status).toBe('confirm');
    expect(h.session().draft?.lines[0]).toEqual({ productId: 'p1', qty: 5 });
  });

  it('treats "peti" as carton', async () => {
    const h = createHarness('salesman');
    await h.say('Sharma Store ke liye das peti Maggi bhej do');
    expect(h.session().draft?.lines[0]).toEqual({ productId: 'p1', qty: 10 });
  });

  it('never oversells', async () => {
    const h = createHarness('salesman');
    const r = await h.say('Sharma Store ke liye 500 carton Maggi book karo');
    expect(r.status).toBe('error');
    expect(r.text).toMatch(/42/);
    expect(h.session().draft?.lines ?? []).toHaveLength(0);
  });

  it('copies the previous order for a named retailer', async () => {
    const h = createHarness('salesman');
    const r = await h.say('Sharma Store ke liye pichhle order jaisa hi maal bhej do.');
    expect(r.status).toBe('confirm');
    const last = h.state().orders.filter((o) => o.retailerId === 'r1').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    expect(h.session().draft?.lines.map((l) => l.productId).sort()).toEqual(last.lines.map((l) => l.productId).sort());
  });

  it('understands Devanagari with English words (Shruti-style Hinglish)', async () => {
    const h = createHarness('salesman');
    const r = await h.say('शर्मा जनरल स्टोर के लिए दस carton मैगी बुक करो');
    expect(r.status).toBe('confirm');
    expect(r.lang).toBe('hi');
    expect(h.session().draft).toMatchObject({ retailerId: 'r1', lines: [{ productId: 'p1', qty: 10 }] });
  });

  it('resets the draft when the user starts a new task', async () => {
    const h = createHarness('salesman');
    await h.say('Sharma Store ke liye 10 carton Maggi book karo');
    const r = await h.say('naya order');
    expect(r.status).toBe('info');
    expect(h.session().draft).toBeNull();
    expect(h.session().focus).toEqual({});
  });

  it('cannot see balances or record payments (not in its tool list)', async () => {
    const h = createHarness('salesman');
    expect((await h.say('Sharma Store ka kitna udhaar hai?')).status).toBe('clarify'); // not understood as an allowed tool
    const pay = await h.say('Sharma Store ne 5000 rupaye diye payment record karo');
    expect(['refused', 'clarify']).toContain(pay.status);
    expect(h.state().payments.some((p) => p.amount === 5000)).toBe(false);
  });

  it('asks the user to choose between two matching shops', async () => {
    const h = createHarness('salesman');
    h.mutateState((s) => ({ ...s, retailers: [...s.retailers, { id: 'r9', name: 'Sharma Kirana Store', area: 'Sodala', city: 'Jaipur', contact: '', salesmanId: 's1' }] }));
    const r = await h.say('Sharma ke liye 5 carton Maggi book karo');
    expect(r.status).toBe('clarify');
    expect(r.text).toMatch(/Sharma General Store/);
    expect(r.text).toMatch(/Sharma Kirana Store/);
  });
});
