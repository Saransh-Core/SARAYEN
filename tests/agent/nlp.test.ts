import { describe, expect, it } from 'vitest';
import { createSeedState } from '../../lib/domain/seed';
import { hindiNumber, hindiSpeech } from '../../lib/agent/messages';
import { canonicalUnit, classifyAnswer, detectReplyLang, findNumbers, hasDevanagari, normaliseText, parseAmount, phoneticKey, tokenize, transliterate, wordSimilarity } from '../../lib/agent/nlp';
import { findProductMentions, resolveProduct, resolveRetailer } from '../../lib/agent/resolve';
import { NOW, createHarness } from './harness';

const state = createSeedState(NOW);
const values = (t: string) => findNumbers(tokenize(t)).map((n) => n.value);

describe('Numbers, amounts and units (Hindi, Hinglish, English)', () => {
  it('reads digits, Devanagari digits and number words', () => {
    expect(values('10 carton')).toEqual([10]);
    expect(values('१० carton')).toEqual([10]);
    expect(values('das peti maggi')).toEqual([10]);
    expect(values('पचास कार्टन')).toEqual([50]);
    expect(values('twenty five bags')).toEqual([25]);
    expect(values('pachchis bori')).toEqual([25]);
  });
  it('does not mistake the verb "do" (give) for the number two', () => {
    expect(values('bhej do')).toEqual([]);
    expect(values('Maggi 20 kar do')).toEqual([20]);
    expect(values('do carton damage ho gaye')).toEqual([2]);
    expect(values('ek missing hai')).toEqual([1]);
  });
  it('parses rupee amounts in every style', () => {
    expect(parseAmount('Gupta ne 5,000 rupaye diye')).toBe(5000);
    expect(parseAmount('paanch hazaar rupaye')).toBe(5000);
    expect(parseAmount('do lakh')).toBe(200000);
    expect(parseAmount('पाँच हज़ार रुपये')).toBe(5000);
    expect(parseAmount('five thousand rupees')).toBe(5000);
    expect(parseAmount('₹2,500 UPI')).toBe(2500);
    expect(parseAmount('hello')).toBeNull();
  });
  it('maps spoken units to canonical units', () => {
    expect(canonicalUnit('peti')).toBe('carton');
    expect(canonicalUnit('bori')).toBe('bag');
    expect(canonicalUnit('डिब्बा')).toBe('tin');
    expect(canonicalUnit('curtains')).toBe('carton'); // a common speech-recognition error
    expect(canonicalUnit('apple')).toBeNull();
  });
});

describe('Yes / no is deterministic', () => {
  it.each([['haan', 'yes'], ['हाँ', 'yes'], ['confirm', 'yes'], ['ji theek hai', 'yes'], ['nahi', 'no'], ['cancel', 'no'], ['नहीं', 'no'], ['ruko', 'no'], ['rehne do', 'no']])('%s → %s', (t, a) => {
    expect(classifyAnswer(t)).toBe(a);
  });
  it('a long sentence or unrelated words are never an answer', () => {
    expect(classifyAnswer('mausam kaisa hai aaj')).toBeNull();
    expect(classifyAnswer('haan to main keh raha tha ki kal bhi bhejna tha maal')).toBeNull();
  });
});

describe('Spelling and pronunciation variants', () => {
  it('Roman and Devanagari spellings of one word sound alike', () => {
    expect(transliterate('मैगी').startsWith('m')).toBe(true);
    expect(hasDevanagari('मैगी')).toBe(true);
    expect(phoneticKey('शर्मा')).toBe(phoneticKey('sharma'));
    expect(wordSimilarity('magi', 'maggi')).toBeGreaterThanOrEqual(0.8);
    expect(wordSimilarity('maggie', 'maggi')).toBeGreaterThanOrEqual(0.8);
    expect(wordSimilarity('मैगी', 'मैगी')).toBe(1);
  });
  it('resolves product aliases in all three scripts', () => {
    for (const phrase of ['Maggi', 'maggie', 'magi', 'noodles', 'मैगी', 'नूडल्स']) {
      const r = resolveProduct(phrase, state.products);
      expect(r.kind, phrase).toBe('ok');
      if (r.kind === 'ok') expect(r.value.id).toBe('p1');
    }
    expect((resolveProduct('namak', state.products) as { value: { id: string } }).value.id).toBe('p3');
    expect((resolveProduct('aata', state.products) as { value: { id: string } }).value.id).toBe('p4');
    expect((resolveProduct('chini', state.products) as { value: { id: string } }).value.id).toBe('p6');
    expect((resolveProduct('tel', state.products) as { value: { id: string } }).value.id).toBe('p2');
  });
  it('distinguishes similar products: "Tata salt" is not "Tata" anything else', () => {
    const m = findProductMentions('5 bag tata salt aur 2 bag atta', state.products);
    expect(m.map((x) => x.product.id)).toEqual(['p3', 'p4']);
  });
  it('never invents a product', () => {
    expect(resolveProduct('Surf Excel', state.products).kind).toBe('none');
    expect(resolveProduct('', state.products).kind).toBe('none');
  });
  it('resolves retailers from partial, Hindi and misspelt names, and reports ambiguity', () => {
    const id = (p: string) => { const r = resolveRetailer(p, state.retailers); return r.kind === 'ok' ? r.value.id : r.kind; };
    expect(id('Sharma')).toBe('r1');
    expect(id('Sharma General Store')).toBe('r1');
    expect(id('शर्मा जनरल स्टोर')).toBe('r1');
    expect(id('Khandelval traders')).toBe('r5');
    expect(id('store')).toBe('none');
    const dup = [...state.retailers, { ...state.retailers[0], id: 'r9', name: 'Sharma Kirana Store' }];
    expect(resolveRetailer('Sharma', dup).kind).toBe('ambiguous');
  });
});

describe('Spoken output', () => {
  it('writes Hindi numbers as words', () => {
    expect(hindiNumber(10)).toBe('दस');
    expect(hindiNumber(25)).toBe('पच्चीस');
    expect(hindiNumber(99)).toBe('निन्यानवे');
    expect(hindiNumber(12480)).toBe('बारह हज़ार चार सौ अस्सी');
    expect(hindiNumber(150000)).toBe('एक लाख पचास हज़ार');
  });
  it('replaces ids, rupees and digits so a Hindi voice can read them', () => {
    const s = hindiSpeech('ऑर्डर ORD-2484 लग गया, ₹16,500। 10 कार्टन');
    expect(s).not.toMatch(/\d/);
    expect(s).toContain('रुपये');
    expect(s).toContain('सोलह हज़ार पाँच सौ');
  });
  it('detects reply language from script and vocabulary', () => {
    expect(detectReplyLang('मेरा कितना उधार है')).toBe('hi');
    expect(detectReplyLang('mera kitna udhaar hai')).toBe('hl');
    expect(detectReplyLang('How much do I owe')).toBe('en');
    expect(normaliseText('₹5,000')).toContain('5000');
  });
});

describe('Voice confirmation policy', () => {
  it('a spoken yes is refused by default (tap or type to confirm)', async () => {
    const h = createHarness('retailer');
    await h.say('Das peti Maggi bhej do');
    const before = h.state().orders.length;
    const r = await h.say('haan', 'voice');
    expect(r.status).toBe('confirm');
    expect(h.state().orders.length).toBe(before);
  });
  it('can be enabled for hands-free use; the order is then placed on a spoken yes', async () => {
    const h = createHarness('retailer', { allowVoiceConfirm: true });
    await h.say('Das peti Maggi bhej do');
    const r = await h.say('haan', 'voice');
    expect(r.status).toBe('success');
  });
  it('a spoken NO always works', async () => {
    const h = createHarness('retailer');
    await h.say('Das peti Maggi bhej do');
    expect((await h.say('nahi', 'voice')).status).toBe('cancelled');
  });
});
