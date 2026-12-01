import type { DemoState, Role } from '../domain/types';
import { detectReplyLang, findNumbers, isNumberToken, isUnitToken, canonicalUnit, normaliseText, numberFromToken, parseAmount, tokenize, type NumberSpan } from './nlp';
import { findProductMentions, findRetailerMentions } from './resolve';
import type { AgentSession, ExtractInput, ExtractResult, IntentProvider, ModelOutput, ToolArgs, ToolName } from './types';

/**
 * LABELLED FALLBACK PARSER. It is used (and shown in the UI as "Fallback parser") when the
 * local language model is unavailable, and as the grounding source that cross-checks numbers
 * and names returned by the model. It is a pattern/lexicon parser — not an AI model — and
 * the app never presents its output as an LLM result.
 */

const T = (re: RegExp, s: string) => re.test(s);

const CUE = {
  help: /\b(help|madad|kya kar sakte|what can you|kya kya kar)\b|मदद|हेल्प/,
  stock: /\b(stock|stok|stop|maal|godown|inventory)\b|स्टॉक|स्टाक|माल|स्थॉप|स्टॉप|स्थोक|स्टोक/,
  add: /\b(add|jod|jodo|jod do|badha|badhao|daal|dal do|restock|received|aaya|aayi|purchase)\b|जोड़|जोड|बढ़ा|बढा|डाल|आया/,
  remove: /\b(hata|hatao|hata do|hatado|remove|delete|nikal|nikalo|cancel kar|ghata|ghatao|minus|reduce|decrease|kam kar|kam karo)\b|हटा|निकाल|घटा/,
  low: /\b(low|kam|khatam|shortage|running out)\b.*\b(stock|maal)\b|\b(stock|maal)\b.*\b(kam|low|khatam)\b|कम.*स्टॉक|स्टॉक.*कम|low stock/,
  howmuch: /\b(kitna|kitne|kitni|how much|how many|available|bacha|bachi|hai kya|check)\b|कितना|कितने|कितनी|बचा/,
  balance: /\b(udhaar|udhar|baaki|baki|outstanding|balance|dues?|owe|owes|hisaab|hisab)\b|उधार|बाकी|हिसाब/,
  bill: /\b(bill|bills|invoice|invoices|billing)\b|बिल|इनवॉइस/,
  payment: /\b(payment|payments|paisa|paise|bhugtan|pay|paid|paisे)\b|पेमेंट|भुगतान|पैसे|पैसा/,
  paidVerb: /\b(diye|diya|de diye|dediye|bheje|bheja|bhej diye|paid|received|mile|mila|mil gaye|jama|deposit|transfer)\b|दिए|दिये|दिया|भेजे|भेजा|मिले|मिला|जमा/,
  record: /\b(record|likh|likho|darj|enter|entry|add)\b|दर्ज|लिख/,
  scheme: /\b(scheme|schemes|offer|offers|discount|free)\b|स्कीम|ऑफ़र|ऑफर|ऑफ़र्स|डिस्काउंट|मुफ्त|फ्री/,
  create: /\b(banao|bana do|banado|bana de|create|make|naya|nayi|new|launch|start)\b|बनाओ|बना दो|नई|नया/,
  order: /\b(order|orders|ordar)\b|ऑर्डर|आर्डर/,
  placeVerb: /\b(bhej|bhejo|bhej do|bhijwa|laga|lagao|laga do|lagado|mangwa|mangwao|mangao|mangwana|chahiye|chaiye|book|le aao|laao|de do|dedo|dena|place|send|want|need|get me|i'd like|order kar|order karo|order karna|order de)\b|भेज|लगा|मंगा|मंगवा|चाहिए|बुक|दे दो|ऑर्डर कर/,
  show: /\b(dikhao|dikha|batao|bata do|bataiye|show|list|tell|sunao|suna do|padh|dekho|dekhna|check|which|what|kaun sa|kaunse|kaun se|kya tha|kya the)\b|दिखाओ|बताओ|बताइए|सुनाओ|पढ़ो|कौन सा|कौनसे|कौन से|क्या था|क्या थे/,
  neworders: /\b(naye|naya|nayi|new|latest|fresh)\b|नए|नया/,
  today: /\b(aaj|today|abhi)\b|आज|अभी/,
  pending: /\b(pending|baaki|baki|open|bakaya|unpaid|due)\b|पेंडिंग|बाकी/,
  delivered: /\b(delivered|deliver ho|pahunch)\b|पहुँच|पहुंच/,
  last: /\b(last|latest|pichhla|pichhle|pichle|aakhri|akhri|previous|recent)\b|पिछला|पिछले|आखिरी|आख़िरी/,
  repeat: /\b(dobara|dubara|phir se|fir se|same|jaisa|jaise|waisa|repeat|again|once more|pehle jaisa|pehle wala|last time|pichhle jaisa)\b|दोबारा|फिर से|जैसा|वैसा|पहले जैसा/,
  month: /\b(mahine|mahina|month|monthly)\b|महीने|महीना/,
  all: /\b(total|sab|sabhi|all|overall|ab tak)\b|कुल|सभी|सब/,
  price: /\b(price|rate|bhav|bhaav|kimat|daam|cost)\b|दाम|रेट|कीमत|भाव/,
  deliver: /\b(deliver|delivered|delivery|deliveries|pahunch|diya gaya|de diya|de aaya)\b|डिलीवर|डिलिवर|डिलीवरी|डिलिवरी|पहुँच/,
  missing: /\b(missing|kam|gayab|nahi mile|nahi tha|nahin mile|short|less|lost)\b|गायब|कम|नहीं मिले|मिसिंग|मेसिंग|मिस्सिंग|मिसींग/,
  damaged: /\b(damage|damaged|damag|toot|tut|toota|tooti|tute|kharab|phat|phata|broken|leak)\b|टूट|खराब|ख़राब|फट|डैमेज|दैमेज/,
  refused: /\b(refus|refused|wapas|vapas|lautaya|lauta|return|returned|mana)\b|वापस|लौटा|मना/,
  complete: /\b(complete|completed|finish|done|poori|puri|pura|khatam|close|submit)\b|पूरी|पूरा|कम्प्लीट|खत्म/,
  note: /\b(note)\b|नोट/,
  deliveries: /\b(meri deliver|my deliver|deliveries|delivery list|kaun si delivery|kaunsi delivery)\b|डिलीवरीज़|डिलीवरियाँ/,
  clearDraft: /\b(draft|order)\b.*\b(clear|hata do|cancel|radd|delete)\b|\b(clear|cancel|radd)\b.*\b(draft|order)\b|ड्राफ्ट.*(हटा|कैंसिल)/,
  openOrder: /\b(open|khol|kholo|khol do|start)\b.*\border\b|\border\b.*\b(open|khol|kholo|khol do|start)\b|ऑर्डर.*(खोल|बनाओ)|ऑर्डर खोल/,
  readback: /\b(padh|sunao|suna do|read|readback|read back|summary|kya kya|draft dikha|draft batao|draft bata|total kitna|kitna hua|grand total|order total|total amount)\b|पढ़|सुनाओ|ड्राफ्ट|कुल कितना|कितना हुआ/,
  set: /\b(kar do|kardo|badlo|badal|change|set|rakho|rakh do|banao|bana do|kar dijiye|ko)\b|कर दो|बदल|रखो/,
};

const METHODS: [RegExp, NonNullable<ToolArgs['method']>][] = [
  [/\b(upi|gpay|google pay|phonepe|phone pe|paytm|bhim)\b|यूपीआई/, 'UPI'],
  [/\b(cash|nakad|naqad)\b|कैश|नकद/, 'Cash'],
  [/\b(cheque|check|chek)\b|चेक/, 'Cheque'],
  [/\b(neft|rtgs|imps|bank|transfer)\b|बैंक/, 'Bank transfer'],
];

function methodOf(text: string): ToolArgs['method'] {
  return METHODS.find(([re]) => re.test(text))?.[1];
}

interface ParsedItem {
  product: string;
  quantity?: number;
  unit?: string;
}

/** Pairs products with the nearest unused number; understands "10 carton Maggi" and "Maggi ke 10 carton". */
function extractItems(rawTokens: string[], state: DemoState): ParsedItem[] {
  const mentions = findProductMentions(rawTokens.join(' '), state.products);
  const numbers = findNumbers(rawTokens);
  const used = new Set<NumberSpan>();
  const items: ParsedItem[] = [];
  for (const mention of mentions) {
    // candidates: numbers adjacent to the mention (allowing a unit word / "ke" between)
    const cands = numbers
      .filter((n) => !used.has(n))
      .map((n) => {
        const before = mention.start - n.end; // tokens between number end and product start
        const after = n.start - mention.end;
        const gapOk = (from: number, to: number) => {
          for (let i = from; i < to; i++) {
            const t = rawTokens[i];
            if (!(isUnitToken(t) || ['ke', 'ka', 'ki', 'of', 'x', 'के', 'का', 'की', 'wale', 'wali', 'aur'].includes(t))) return false;
          }
          return true;
        };
        if (before >= 0 && before <= 3 && gapOk(n.end, mention.start)) return { n, dist: before, side: 'before' as const };
        if (after >= 0 && after <= 3 && gapOk(mention.end, n.start)) return { n, dist: after + 0.5, side: 'after' as const };
        return null;
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => a.dist - b.dist);
    const pick = cands[0];
    if (pick) used.add(pick.n);
    // unit adjacent to the chosen number
    let unit: string | undefined;
    if (pick) {
      const nearby = [rawTokens[pick.n.end], rawTokens[pick.n.start - 1]].filter(Boolean) as string[];
      unit = nearby.find((t) => isUnitToken(t));
      // For "Maggi ke 10 carton" the unit follows the number; for "10 carton Maggi" it also follows.
    }
    items.push({ product: mention.product.name, quantity: pick?.n.value, unit: unit ? canonicalUnit(unit) ?? unit : undefined });
  }
  return items;
}

interface DeliveryNumbers {
  ordered?: number;
  delivered?: number;
  missing?: number;
  damaged?: number;
  refused?: number;
}

/** Clause-by-clause reading of: "10 carton mein se 9 deliver hue, ek missing hai". */
export function extractDeliveryNumbers(raw: string): DeliveryNumbers {
  const out: DeliveryNumbers = {};
  const clauses = raw.split(/[,;।]|\baur\b|\bbut\b|\band\b|और/i).map((c) => normaliseText(c)).filter(Boolean);
  for (const clause of clauses) {
    const tokens = clause.split(' ');
    const spans = findNumbers(tokens);
    if (!spans.length) continue;
    // "N ... mein se M"
    const mein = clause.match(/(?:^| )(\S+)(?: \S+)? (?:mein se|me se|में से|out of|of) (\S+)/);
    if (mein) {
      const a = numberFromToken(mein[1]);
      const b = numberFromToken(mein[2]);
      if (a !== null && b !== null) {
        out.ordered = a;
        out.delivered = b;
      }
    }
    const m = clause;
    // The number NEAREST to the cue word, so "10 में से 9 डिलीवर हुए एक मिसिंग है" gives missing = 1, not 10.
    const nearest = (cue: RegExp): number | undefined => {
      const at = tokens.findIndex((t) => cue.test(t));
      if (at < 0) return undefined;
      const candidates = mein ? spans.filter((sp) => sp.value !== out.ordered && sp.value !== out.delivered || spans.length === 1) : spans;
      const pool = candidates.length ? candidates : spans;
      return pool.sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0].value;
    };
    const first = spans[0].value;
    if (T(CUE.damaged, m)) out.damaged = (out.damaged ?? 0) + (mein && spans.length <= 2 ? 0 : (nearest(/damag|toot|tut|टूट|खराब|ख़राब|फट|डैमेज|दैमेज|broken|kharab/) ?? first));
    else if (T(CUE.refused, m)) out.refused = (out.refused ?? 0) + (nearest(/refus|wapas|vapas|lautaya|मना|वापस|लौटा|return|mana/) ?? first);
    else if (T(CUE.missing, m) && !(T(CUE.deliver, m) && spans.length > 1 && !mein)) out.missing = (out.missing ?? 0) + (nearest(/missing|kam|gayab|short|गायब|कम|मिसिंग|मेसिंग|मिस्सिंग|मिसींग|lost|less/) ?? first);
    else if (T(CUE.deliver, m) && !mein) out.delivered = first;
    else if (mein) {
      /* already assigned */
    }
  }
  // "ek missing hai" has no digit but a number word — handled by findNumbers. A bare "missing" means 1? No: ask.
  return out;
}

function toolFor(input: { role: Role; text: string; raw: string; state: DemoState; session: AgentSession }): { tool: ToolName; args: ToolArgs; confidence: number } {
  const { role, text, raw, state, session } = input;
  const tokens = tokenize(raw);
  const has = (re: RegExp) => T(re, text);
  const items = extractItems(tokens, state);
  const retailers = findRetailerMentions(raw, state.retailers);
  const retailerName = retailers[0]?.name;
  const nums = findNumbers(tokens);
  const out = (tool: ToolName, args: ToolArgs = {}, confidence = 0.65) => ({ tool, args: retailerName && !('retailer' in args) && tool !== 'draft_add' ? { ...args } : args, confidence });

  if (has(CUE.help)) return out('help');

  // Route clear financial/inventory/order mutations to the role checker before any
  // similarly worded allowed tool can reinterpret them as a delivery or draft command.
  if (role === 'salesman' && has(CUE.payment)) return out('record_payment', {}, 0.95);
  if (role === 'distributor' && has(CUE.remove) && items.length && !has(CUE.order)) {
    const it = items[0];
    return out('adjust_stock', { product: it.product, delta: it.quantity === undefined ? undefined : -it.quantity, unit: it.unit }, 0.86);
  }
  if (has(CUE.stock) && has(CUE.add) && items.length) {
    const it = items[0];
    return out('adjust_stock', { product: it.product, delta: it.quantity, unit: it.unit }, 0.9);
  }
  if (has(CUE.stock) && has(CUE.remove) && items.length) {
    const it = items[0];
    return out('adjust_stock', { product: it.product, delta: it.quantity === undefined ? undefined : -it.quantity, unit: it.unit }, 0.9);
  }
  if (role === 'delivery' && has(CUE.balance)) return out('get_balance', {}, 0.95);
  if (role === 'delivery' && has(CUE.payment)) return out('record_payment', {}, 0.95);
  if (role === 'delivery' && has(CUE.stock)) return out('get_stock', { product: items[0]?.product }, 0.95);
  if (role === 'delivery' && has(CUE.order) && (has(CUE.placeVerb) || has(CUE.create))) return out('draft_add', { items: items.map((item) => ({ product: item.product, quantity: item.quantity, unit: item.unit })) }, 0.95);

  if (role === 'retailer' && has(CUE.order) && has(CUE.create) && items.length) {
    return out('draft_add', { items: items.map((item) => ({ product: item.product, quantity: item.quantity, unit: item.unit })) }, 0.82);
  }
  if ((role === 'retailer' || role === 'salesman') && has(CUE.order) && has(CUE.openOrder)) {
    return out('draft_add', { ...(retailerName && role === 'salesman' ? { retailer: retailerName } : {}) }, 0.82);
  }

  /* ----------------------------------------------------------- delivery */
  if (role === 'delivery') {
    const d = extractDeliveryNumbers(raw);
    const anyNum = Object.values(d).some((v) => v !== undefined);
    if (anyNum) {
      const args: ToolArgs = { ...d };
      if (retailerName) args.retailer = retailerName;
      if (items[0]) args.product = items[0].product;
      return out('delivery_report', args, 0.75);
    }
    if (has(CUE.note)) {
      const idx = raw.toLowerCase().search(/note|नोट/);
      const after = raw.slice(idx).replace(/^(note|नोट)\s*(likho|likh do|likh|add karo|add)?\s*[:\-]?\s*/i, '');
      return out('delivery_set_note', { note: after.trim() }, 0.7);
    }
    if (has(CUE.complete)) return out('complete_delivery', {}, 0.7);
    if (has(CUE.readback) && has(CUE.deliver)) return out('delivery_show');
    if (has(CUE.deliveries) || (has(CUE.deliver) && (has(CUE.show) || has(CUE.howmuch) || has(/\b(kaun|kaunsi|kya|which|what)\b|कौन|कौनसी/)))) {
      return out(retailerName ? 'get_delivery' : 'list_deliveries', retailerName ? { retailer: retailerName } : {}, 0.7);
    }
    if (has(CUE.order) && (has(CUE.show) || has(CUE.howmuch))) return out('list_orders', { filter: 'open' });
    return out('none', {}, 0.2);
  }

  /* --------------------------------------------------- distributor money */
  const amount = parseAmount(raw);
  const rupee = /\b(rupee|rupees|rupaye|rupaya|rupay|rs)\b|रुपय|रुपए|रुपये|₹/.test(raw.toLowerCase());
  if (has(CUE.create) && has(CUE.scheme)) {
    const m = text.match(/buy\s*(\d+)\s*get\s*(\d+)/) ?? text.match(/(\d+)\s*(?:par|pe|पर|ke upar|per)\s*(\d+)\s*(?:free|फ्री|मुफ्त)/);
    const args: ToolArgs = {};
    if (m) { args.buy = Number(m[1]); args.free = Number(m[2]); }
    else if (nums.length >= 2) { args.buy = nums[0].value; args.free = nums[1].value; }
    if (items[0]) args.product = items[0].product;
    if (/\b(repeat|every|har|हर)\b/.test(text)) args.repeating = true;
    return out('create_scheme', args, 0.75);
  }
  if ((role === 'distributor' || role === 'retailer') && amount && (rupee || has(CUE.paidVerb) || has(CUE.record)) && !has(CUE.stock) && (has(CUE.paidVerb) || has(CUE.payment) || rupee)) {
    const tool: ToolName = role === 'distributor' ? 'record_payment' : 'report_payment';
    const args: ToolArgs = { amount };
    if (retailerName && role === 'distributor') args.retailer = retailerName;
    const mth = methodOf(text);
    if (mth) args.method = mth;
    return out(tool, args, 0.78);
  }

  /* --------------------------------------------------------- stock/inv */
  {
    if (has(CUE.low) && !items.length) return out('list_low_stock', {}, 0.8);
    if (has(CUE.stock) && has(CUE.add) && items.length) {
      const it = items[0];
      return out('adjust_stock', { product: it.product, delta: it.quantity, unit: it.unit }, 0.8);
    }
    if (has(CUE.stock) && has(CUE.remove) && items.length) {
      const it = items[0];
      return out('adjust_stock', { product: it.product, delta: it.quantity ? -it.quantity : undefined, unit: it.unit }, 0.7);
    }
  }

  /* ------------------------------------------------------------ drafts */
  // A question about the previous order is a read, even when it mentions its items.
  // Keep this ahead of the repeat-last draft rule so “what was in my last order?”
  // cannot accidentally create a new order draft.
  if (has(CUE.order) && has(CUE.last) && has(CUE.show) && !has(CUE.placeVerb)) {
    if (retailerName) return out('get_order', { order: 'last', retailer: retailerName }, 0.82);
    if (role === 'retailer') return out('get_order', { order: 'last' }, 0.82);
  }

  // Every non-delivery role is parsed for order language; the executor refuses roles that may not place orders.
  const draftRole = true;
  if (draftRole) {
    if (has(CUE.clearDraft) && !items.length) return out('draft_clear', {}, 0.7);
    if (has(CUE.repeat) && (has(CUE.order) || has(/\b(maal|saaman|samaan|wahi|wahi maal|items)\b|माल|सामान/) || has(CUE.placeVerb))) {
      const args: ToolArgs = {};
      if (retailerName && role === 'salesman') args.retailer = retailerName;
      return out('draft_repeat_last', args, 0.8);
    }
    if (session.draft?.lines.length || session.confirmation?.tool === 'submit_order') {
      if (has(CUE.remove) && items.length) return out('draft_remove', { product: items[0].product }, 0.8);
      if (has(CUE.readback) && !items.length) return out('draft_show', {}, 0.75);
      if (!items.length && session.draft?.lines.length && has(CUE.add) && findNumbers(tokens).length) {
        // “Add five more to this” is only safe to resolve when the draft has one line.
        // With multiple lines the executor asks which product instead of guessing.
        if (session.draft.lines.length === 1) {
          const product = state.products.find((p) => p.id === session.draft!.lines[0].productId);
          const quantity = findNumbers(tokens)[0]?.value;
          if (product && quantity !== undefined) return out('draft_add', { items: [{ product: product.name, quantity }] }, 0.82);
        }
        return out('draft_add', {}, 0.65);
      }
      if (!items.length && session.draft?.lines.length && /\b(nahi|instead|ki jagah|not .* but|change to)\b|नहीं|की जगह/.test(text.toLowerCase()) && findNumbers(tokens).length) {
        // A single-line draft makes a quantity correction unambiguous. Otherwise ask which line.
        if (session.draft.lines.length === 1) {
          const product = state.products.find((p) => p.id === session.draft!.lines[0].productId);
          const quantity = findNumbers(tokens).at(-1)?.value;
          if (product && quantity !== undefined) return out('draft_set_quantity', { product: product.name, quantity }, 0.82);
        }
        return out('draft_set_quantity', {}, 0.65);
      }
      if (items.length === 1 && items[0].quantity !== undefined && has(CUE.set) && !has(CUE.placeVerb) && !has(/\b(aur|also|add)\b|और|जोड़/)) {
        return out('draft_set_quantity', { product: items[0].product, quantity: items[0].quantity }, 0.7);
      }
    }
    const placing = has(CUE.placeVerb) || (has(CUE.order) && has(/\b(karo|kar do|karna|kardo|kar dijiye|karni|de do)\b|करो|कर दो|करना/)) || has(/\b(aur|also)\b|और/);
    if (items.length && (placing || items.some((i) => i.quantity !== undefined)) && !has(CUE.scheme) && !(has(CUE.howmuch) && has(CUE.stock) && !has(CUE.placeVerb))) {
      const args: ToolArgs = { items: items.map((i) => ({ product: i.product, quantity: i.quantity, unit: i.unit })) };
      if (retailerName && role === 'salesman') args.retailer = retailerName;
      return out('draft_add', args, 0.78);
    }
    if (!items.length && has(CUE.placeVerb) && has(CUE.order) && role !== 'retailer' && retailerName) {
      return out('draft_set_retailer', { retailer: retailerName }, 0.5);
    }
  }

  /* ----------------------------------------------------------- reading */
  if (items.length && has(CUE.price)) return out('search_products', { query: items[0].product }, 0.7);
  if (items.length && has(CUE.scheme) && !has(CUE.create)) {
    return out(nums.length && !has(/\b(chal rahi|chal raha|chalu|active|kaun|kaunsi|konsi|koi)\b|चल रहा|चल रही|कोई|कौन/) ? 'check_scheme' : 'list_schemes', { product: items[0].product, quantity: items[0].quantity }, 0.72);
  }
  if (has(CUE.scheme)) return out('list_schemes', {}, 0.72);
  if (items.length && (has(CUE.stock) || has(CUE.howmuch))) return out('get_stock', { product: items[0].product }, 0.72);
  if (has(CUE.stock) && has(CUE.howmuch) && !items.length) return out('get_stock', {}, 0.4);

  if (role !== 'salesman') {
    if (has(CUE.bill)) {
      const which: ToolArgs['which'] = has(CUE.last) ? 'last' : has(CUE.pending) || has(CUE.howmuch) ? 'unpaid' : 'all';
      return out('list_invoices', { which, retailer: retailerName }, 0.75);
    }
    if (has(CUE.payment) && !has(CUE.balance)) {
      const period: ToolArgs['period'] = has(CUE.month) ? 'month' : has(CUE.today) ? 'today' : has(CUE.all) ? 'all' : 'month';
      return out('list_payments', { period, retailer: retailerName }, 0.72);
    }
    if (has(CUE.balance) || (has(CUE.payment) && has(CUE.pending))) return out('get_balance', { retailer: retailerName }, 0.75);
  }

  if (has(CUE.order) && has(CUE.last) && has(CUE.show)) {
    if (retailerName) return out('get_order', { order: 'last', retailer: retailerName }, 0.82);
    if (role === 'retailer') return out('get_order', { order: 'last' }, 0.82);
  }
  if (role === 'retailer' && has(CUE.order) && /\b(where|status|kahan|kahaan|pahunch|pahuncha|tracking|track)\b|कहाँ|कहां|पहुंच|पहुँच|स्टेटस/.test(text)) {
    return out('get_order', { order: 'last' }, 0.84);
  }
  if (has(CUE.order) && (has(CUE.show) || has(CUE.howmuch) || has(CUE.neworders) || has(CUE.pending) || has(CUE.today) || has(CUE.last))) {
    const ordId = raw.match(/ord[\s-]*(\d{4})/i)?.[1];
    if (ordId) return out('get_order', { order: ordId }, 0.8);
    if (has(CUE.last) && retailerName) return out('get_order', { order: 'last', retailer: retailerName }, 0.7);
    if (has(CUE.last) && role === 'retailer') return out('get_order', { order: 'last' }, 0.78);
    const filter: ToolArgs['filter'] = has(CUE.neworders) ? 'new' : has(CUE.pending) ? 'pending' : has(CUE.delivered) ? 'delivered' : has(CUE.today) ? 'today' : has(CUE.last) ? 'last' : 'all';
    return out('list_orders', { filter, retailer: retailerName }, 0.72);
  }
  if (retailerName && has(CUE.show)) return out('search_retailers', { query: retailerName }, 0.55);
  return out('none', {}, 0.2);
}

export function ruleExtract(input: { role: Role; transcript: string; state: DemoState; session: AgentSession }): ModelOutput {
  const raw = input.transcript.trim();
  const text = normaliseText(raw);
  const lang = detectReplyLang(raw, input.session.lastLang);
  const r = toolFor({ ...input, text, raw });
  return { tool: r.tool, args: JSON.parse(JSON.stringify(r.args)) as ToolArgs, language: lang, confidence: r.confidence };
}

/** Provider wrapper so the engine can treat the rule parser like any other provider. */
export function createRuleProvider(getState: () => DemoState): IntentProvider {
  return {
    id: 'rules',
    async extract(input: ExtractInput): Promise<ExtractResult> {
      // A tool outside the role's list is passed through on purpose: the executor refuses it
      // out loud ("not available for your role") instead of pretending it was not understood.
      return { output: ruleExtract({ role: input.role, transcript: input.transcript, state: getState(), session: input.session }), provider: 'rules' };
    },
  };
}

export { isNumberToken };
