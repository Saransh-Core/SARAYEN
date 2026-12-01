import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../lib/domain/seed';
import { createHarness, NOW, withDispatchedOrder } from './harness';

/**
 * Real transcripts produced by the two local speech engines on the sample clips
 * (macOS-voice audio, not human speakers): the agent must cope with their spelling habits.
 */
describe('ASR spelling variants (Shruti and Whisper output)', () => {
  it('Whisper Devanagari: "मैगी के 50 कार्तन स्थॉप में जोडो" → stock +50', async () => {
    const r = await createHarness('distributor').say('मैगी के 50 कार्तन स्थॉप में जोडो।');
    expect(r.tool).toBe('adjust_stock');
    expect(r.status).toBe('confirm');
    expect(r.text).toMatch(/92/);
  });
  it('Whisper Devanagari: "10 कार्टन म्यागी भेज दो" → draft of 10 Maggi', async () => {
    const h = createHarness('retailer');
    await h.say('10 कार्टन म्यागी भेज दो.');
    expect(h.session().draft?.lines).toEqual([{ productId: 'p1', qty: 10 }]);
  });
  it('Whisper Devanagari: "शर्मा जन्रल स्थोर का कितना उधार है" → balance (retailer sees own)', async () => {
    const r = await createHarness('distributor').say('शर्मा जन्रल स्थोर का कितना उधार है।');
    expect(r.tool).toBe('get_balance');
    expect(r.text).toMatch(/उधार|₹/);
  });
  it('Shruti: "शर्मा स्तौर के दस कार्टन में से नौ डिलीवर हुए एक मेसिंग है" (rules only, no LLM)', async () => {
    const { state } = withDispatchedOrder(createSeedState(NOW), 'r1', [{ productId: 'p1', qty: 10 }]);
    const h = createHarness('delivery', { state: { ...state, orders: state.orders.filter((o) => o.id !== 'ORD-2480') } });
    const r = await h.say('शर्मा स्तौर के दस कार्टन में से नौ डिलीवर हुए एक मेसिंग है');
    expect(r.tool).toBe('delivery_report');
    expect(h.session().delivery?.delivered['p1']).toBe(9);
    expect(h.session().delivery?.reasons['p1']).toBe('missing');
  });
  it('Whisper: "शर्मा स्थोर के 10 कार्टन में से 9 डिलिवर हुए, एक मिसिंग है." (rules only)', async () => {
    const { state } = withDispatchedOrder(createSeedState(NOW), 'r1', [{ productId: 'p1', qty: 10 }]);
    const h = createHarness('delivery', { state: { ...state, orders: state.orders.filter((o) => o.id !== 'ORD-2480') } });
    await h.say('शर्मा स्थोर के 10 कार्टन में से 9 डिलिवर हुए, एक मिसिंग है.');
    expect(h.session().delivery?.delivered['p1']).toBe(9);
  });
  it('English transcript: "Gupta Store paid 5,000 rupees. Record the payment."', async () => {
    const r = await createHarness('distributor').say('Gupta Store paid 5,000 rupees. Record the payment.');
    expect(r.tool).toBe('record_payment');
    expect(r.text).toMatch(/5,000/);
  });
  it('Shruti English with errors: "ten curtains of maggie and five curtains of fortune" still makes a draft', async () => {
    const h = createHarness('salesman');
    await h.say('please book ten curtains of maggie and five curtains of fortune for Sharma General Store');
    expect(h.session().draft?.lines.map((l) => [l.productId, l.qty])).toEqual([['p1', 10], ['p2', 5]]);
  });
});
