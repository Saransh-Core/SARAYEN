import { describe, expect, it } from 'vitest';
import { createHarness, scriptedProvider } from './harness';

const orderTools = ['draft_add', 'draft_remove', 'draft_set_quantity', 'draft_set_retailer', 'draft_show', 'draft_clear', 'search_products', 'get_stock', 'search_retailers', 'submit_order', 'confirm', 'cancel', 'help', 'none'] as const;
const retailerTools = ['search_products', 'get_stock', 'list_orders', 'get_order', 'draft_add', 'draft_remove', 'draft_set_quantity', 'draft_repeat_last', 'draft_show', 'draft_clear', 'submit_order', 'confirm', 'cancel', 'help', 'none'] as const;
const deliveryReadTools = ['list_deliveries', 'get_delivery', 'help', 'none'] as const;

describe('restricted PostgreSQL voice capability set', () => {
  it('keeps natural order drafting and follow-up edits available', async () => {
    const h = createHarness('salesman', { allowedTools: orderTools });
    const first = await h.say('Sharma General Store ke liye 10 carton Maggi book karo');
    expect(first.status).toBe('confirm');
    const followup = await h.say('Aur 5 Fortune oil add kar do');
    expect(followup.status).toBe('confirm');
    expect(h.session().draft?.lines.map((line) => [line.productId, line.qty])).toEqual([['p1', 10], ['p2', 5]]);
  });

  it('refuses a role-allowed tool that the PostgreSQL voice workflow does not support', async () => {
    const phrase = 'Aaj ke naye orders dikhao';
    const h = createHarness('salesman', {
      allowedTools: orderTools,
      provider: scriptedProvider({ [phrase]: { tool: 'list_orders', args: { filter: 'new' } } }),
    });
    const result = await h.say(phrase);
    expect(result.status).toBe('refused');
    expect(result.text).toMatch(/connected nahi/i);
    expect(result.recordId).toBeUndefined();
  });

  it('uses one-line draft context for “add five more” and asks when the reference is ambiguous', async () => {
    const oneLine = createHarness('salesman', { allowedTools: orderTools });
    await oneLine.say('Sharma General Store ke liye 10 carton Maggi book karo');
    const added = await oneLine.say('Isme 5 aur add karo');
    expect(added.status).toBe('confirm');
    expect(oneLine.session().draft?.lines).toEqual([{ productId: 'p1', qty: 15 }]);

    const multiple = createHarness('salesman', { allowedTools: orderTools });
    await multiple.say('Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo');
    const ambiguous = await multiple.say('Isme 5 aur add karo');
    expect(ambiguous.status).toBe('clarify');
    expect(multiple.session().draft?.lines.map((line) => line.qty)).toEqual([10, 5]);
  });

  it('corrects a single draft line from contextual numbers and reads its current total', async () => {
    const h = createHarness('salesman', { allowedTools: orderTools });
    await h.say('Sharma General Store ke liye 10 carton Maggi book karo');
    const correction = await h.say('Nahi, 10 ki jagah 15');
    expect(correction.status).toBe('confirm');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 15 }]);
    const total = await h.say('Total kitna hua?');
    expect(total.status).toBe('confirm');
    expect(total.text).toContain('15');
    expect(total.text).toContain('₹');
  });

  it('opens a retailer order with the named shop, then resolves its product and quantity clarification', async () => {
    const h = createHarness('salesman', { allowedTools: orderTools });
    const start = await h.say('Sharma Store ke liye ek order khol do');
    expect(start.status).toBe('clarify');
    expect(h.session().draft?.retailerId).toBe('r1');
    const item = await h.say('10 carton Maggi');
    expect(item.status).toBe('confirm');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 10 }]);
  });

  it('answers a retailer status question and keeps repeat-last in the retailer-only tool set', async () => {
    const h = createHarness('retailer', { allowedTools: retailerTools });
    const status = await h.say('Mera order kahan tak pahuncha?');
    expect(status.tool).toBe('get_order');
    expect(status.text).toMatch(/ORD-2481|new/i);
    const repeat = await h.say('Pichhla order repeat karo');
    expect(repeat.status).toBe('confirm');
    expect(repeat.session.draft?.lines.length).toBeGreaterThan(0);
  });

  it('reads previous-order details without creating a repeat-order draft', async () => {
    const h = createHarness('retailer', { allowedTools: retailerTools });
    const result = await h.say('मेरे पिछले ऑर्डर में कौन से सामान थे?');
    expect(result.tool).toBe('get_order');
    expect(result.status).toBe('info');
    expect(result.session.draft).toBeNull();
  });

  it('lists assigned deliveries for a Hindi plural/day query', async () => {
    const h = createHarness('delivery', { allowedTools: deliveryReadTools });
    const result = await h.say('मेरी आज की डिलीवरी दिखाओ।');
    expect(result.tool).toBe('list_deliveries');
    expect(result.status).toBe('info');
  });

  it('rejects an over-stock order quantity instead of asking for an already-grounded product', async () => {
    const phrase = 'Sharma Store ke liye 999999 carton Maggi book karo';
    const h = createHarness('salesman', {
      allowedTools: orderTools,
      provider: scriptedProvider({ [phrase]: { tool: 'draft_add', args: { retailer: 'Sharma General Store', amount: 999999, reason: 'Maggi', ordered: 999999, damaged: 0, free: 0, days: 0, delta: 0 } } }),
    });
    const result = await h.say(phrase);
    expect(result.status).toBe('error');
    expect(result.text).toMatch(/only 42|sirf.? 42/i);
    expect(h.session().draft?.lines ?? []).toEqual([]);
  });

  it('does not use demo delivery writes when the PostgreSQL workspace is read-only', async () => {
    const h = createHarness('delivery', { allowedTools: deliveryReadTools });
    const before = JSON.stringify(h.state());
    const missing = await h.say('Ek carton missing hai.');
    expect(missing.status).toBe('refused');
    expect(missing.text).toMatch(/connected nahi|not connected/i);
    const complete = await h.say('Ab complete kar do.');
    expect(complete.status).toBe('refused');
    expect(JSON.stringify(h.state())).toBe(before);
  });
});
