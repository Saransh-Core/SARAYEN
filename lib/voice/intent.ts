import { formatINR, qtyLabel } from '../format';
import type { DemoState, Product, Retailer, Role } from '../domain/types';
import { retailerLedger } from '../domain/invoice';
import { liveSchemeFor, freeUnitsFor } from '../domain/pricing';
import { invoicesFor, ordersForRole, retailersForRole, STATUS_LABEL } from '../domain/selectors';
import { PERSONAS } from '../personas';
import {
  BALANCE_WORDS,
  CANCEL_WORDS,
  DELIVERY_WORDS,
  HINDI_NUMBERS,
  OFFER_WORDS,
  ORDER_WORDS,
  PRODUCT_ALIASES,
  QUERY_WORDS,
  STOCK_WORDS,
  UNIT_WORDS,
} from './lexicon';

export type IntentKind =
  | 'place_order'
  | 'adjust_stock'
  | 'query_balance'
  | 'query_orders'
  | 'query_offers'
  | 'delivery_report'
  | 'unsupported'
  | 'unknown';

export const INTENT_LABEL: Record<IntentKind, string> = {
  place_order: 'Place an order',
  adjust_stock: 'Add stock',
  query_balance: 'Check balance',
  query_orders: 'Check orders',
  query_offers: 'Check offers',
  delivery_report: 'Report a delivery',
  unsupported: 'Not supported yet',
  unknown: 'Not understood',
};

export interface RecognisedLine {
  productId: string;
  name: string;
  unit: string;
  qty: number | null;
  /** The words that triggered the match, shown to the user. */
  heard: string;
  freeQty: number;
  price: number;
}

export interface Clarification {
  id: string;
  question: string;
  field: 'product' | 'quantity' | 'retailer' | 'intent';
}

export interface IntentResult {
  kind: IntentKind;
  /** Heuristic confidence, 0–1. Never presented as a model score. */
  confidence: number;
  lines: RecognisedLine[];
  retailer?: Retailer;
  retailerCandidates: Retailer[];
  clarifications: Clarification[];
  /** Whether the request would change records if it were executed. */
  mutates: boolean;
  /** Truthful answer to a read-only request, computed from the demo data. */
  answer?: string;
  /** Truthful statement of what Sutr did and did not do with this request. */
  disclosure: string;
}

const wordRe = (w: string) => new RegExp(`(^|[^a-z0-9])${w.replace(/[-]/g, '[- ]?')}([^a-z0-9]|$)`, 'i');

export function normalise(text: string): string {
  return text.toLowerCase().replace(/[.,!?।]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Finds a quantity near a product mention: "10 carton maggi", "maggi 10", "do bag atta". */
function quantityNear(tokens: string[], index: number): number | null {
  const parse = (t?: string): number | null => {
    if (!t) return null;
    if (/^\d+$/.test(t)) return Number(t);
    if (t in HINDI_NUMBERS) return HINDI_NUMBERS[t];
    return null;
  };
  // Look back across an optional unit word, then forward.
  const back1 = tokens[index - 1];
  const back2 = tokens[index - 2];
  if (back1 && UNIT_WORDS.includes(back1)) {
    const n = parse(back2);
    if (n !== null) return n;
  }
  const direct = parse(back1);
  if (direct !== null) return direct;
  const fwd1 = tokens[index + 1];
  const fwd2 = tokens[index + 2];
  const f1 = parse(fwd1);
  if (f1 !== null) return f1;
  if (fwd1 && UNIT_WORDS.includes(fwd1)) return null;
  return parse(fwd2) !== null && fwd1 && UNIT_WORDS.includes(fwd1) ? parse(fwd2) : null;
}

export function recogniseProducts(text: string, products: Product[], state?: DemoState, on?: string): RecognisedLine[] {
  const t = normalise(text);
  const tokens = t.split(' ');
  const found = new Map<string, RecognisedLine>();
  for (const product of products) {
    const aliases = PRODUCT_ALIASES[product.id] ?? [product.name.toLowerCase().split(' ')[0]];
    // Also match any custom product by its first word or SKU.
    const extra = PRODUCT_ALIASES[product.id] ? [] : [product.sku.toLowerCase()];
    for (const alias of [...aliases, ...extra]) {
      if (!wordRe(alias).test(t)) continue;
      const aliasTokens = alias.split(/[- ]/);
      const idx = tokens.findIndex((tok, i) => aliasTokens.every((a, j) => tokens[i + j] === a) && tok === aliasTokens[0]);
      const qty = idx >= 0 ? quantityNear(tokens, idx) : null;
      const scheme = state && on ? liveSchemeFor(state.schemes, product.id, on) : undefined;
      const existing = found.get(product.id);
      if (!existing || (existing.qty === null && qty !== null)) {
        found.set(product.id, {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          qty,
          heard: alias,
          freeQty: scheme && qty ? freeUnitsFor(scheme, qty) : 0,
          price: product.price,
        });
      }
    }
  }
  // If exactly one product was found with no quantity but the sentence has exactly one number, assume it.
  const numbers = tokens.filter((tok) => /^\d+$/.test(tok) || tok in HINDI_NUMBERS);
  const lines = [...found.values()];
  if (lines.length === 1 && lines[0].qty === null && numbers.length === 1) {
    const n = /^\d+$/.test(numbers[0]) ? Number(numbers[0]) : HINDI_NUMBERS[numbers[0]];
    lines[0].qty = n;
    const scheme = state && on ? liveSchemeFor(state.schemes, lines[0].productId, on) : undefined;
    lines[0].freeQty = scheme ? freeUnitsFor(scheme, n) : 0;
  }
  return lines;
}

export function recogniseRetailers(text: string, retailers: Retailer[]): Retailer[] {
  const t = normalise(text);
  const hits = retailers.filter((r) => {
    const first = r.name.toLowerCase().split(' ')[0];
    return wordRe(first).test(t) || t.includes(r.name.toLowerCase());
  });
  return hits;
}

export interface ParseContext {
  state: DemoState;
  role: Role;
  now?: Date;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function parseIntent(transcript: string, ctx: ParseContext): IntentResult {
  const { state, role } = ctx;
  const on = iso(ctx.now ?? new Date());
  const text = normalise(transcript);
  const empty: IntentResult = {
    kind: 'unknown',
    confidence: 0,
    lines: [],
    retailerCandidates: [],
    clarifications: [],
    mutates: false,
    disclosure: 'Nothing was changed.',
  };
  if (!text) return empty;

  const lines = recogniseProducts(text, state.products, state, on);
  const scopeRetailers = retailersForRole(state, role);
  const retailerHits = role === 'retailer' ? [] : recogniseRetailers(text, state.retailers);
  const hasNumber = /\b\d+\b/.test(text) || text.split(' ').some((w) => w in HINDI_NUMBERS);

  // Classify.
  let kind: IntentKind = 'unknown';
  let confidence = 0.3;
  const isQuery = QUERY_WORDS.test(text) && !ORDER_WORDS.test(text.replace(/\border(s)?\b(?= dikhao| batao| show| list)/, ''));
  if (CANCEL_WORDS.test(text)) {
    kind = 'unsupported';
    confidence = 0.6;
  } else if (STOCK_WORDS.test(text) && lines.length > 0 && role === 'distributor') {
    kind = 'adjust_stock';
    confidence = 0.75;
  } else if (STOCK_WORDS.test(text) && role !== 'distributor') {
    kind = 'unsupported';
    confidence = 0.5;
  } else if (role === 'delivery' && DELIVERY_WORDS.test(text) && !/address|kahan|kahaan|agla|next/.test(text)) {
    kind = 'delivery_report';
    confidence = hasNumber ? 0.7 : 0.5;
  } else if (OFFER_WORDS.test(text) && QUERY_WORDS.test(text) && lines.length === 0) {
    kind = 'query_offers';
    confidence = 0.7;
  } else if (BALANCE_WORDS.test(text) && QUERY_WORDS.test(text)) {
    kind = 'query_balance';
    confidence = 0.7;
  } else if (/\border(s)?\b/.test(text) && isQuery && !ORDER_WORDS.test(text.replace(/orders?\s+(dikhao|batao|show|list)/, ''))) {
    kind = 'query_orders';
    confidence = 0.7;
  } else if ((ORDER_WORDS.test(text) || (lines.length > 0 && hasNumber)) && role !== 'delivery' && !isQuery) {
    kind = 'place_order';
    confidence = lines.length > 0 && hasNumber ? 0.8 : 0.55;
  } else if (/\b(orders?|status|dikhao|show)\b/.test(text)) {
    kind = 'query_orders';
    confidence = 0.5;
  }

  const result: IntentResult = { ...empty, kind, confidence, lines, retailerCandidates: retailerHits };

  // Resolve retailer.
  if (role === 'retailer') {
    result.retailer = state.retailers.find((r) => r.id === PERSONAS.retailer.scopeId);
  } else if (retailerHits.length === 1) {
    result.retailer = retailerHits[0];
  }

  const clar: Clarification[] = [];
  const lineMissingQty = lines.some((l) => !l.qty);
  switch (kind) {
    case 'place_order': {
      result.mutates = true;
      if (lines.length === 0) clar.push({ id: 'product', field: 'product', question: 'Which product would you like? For example “Maggi” or “Tata salt”.' });
      else if (lineMissingQty) clar.push({ id: 'qty', field: 'quantity', question: `How many ${lines.filter((l) => !l.qty).map((l) => l.name).join(' and ')}?` });
      if (role !== 'retailer') {
        if (retailerHits.length > 1) clar.push({ id: 'retailer', field: 'retailer', question: `Which shop is this for — ${retailerHits.map((r) => r.name).join(' or ')}?` });
        else if (!result.retailer) clar.push({ id: 'retailer', field: 'retailer', question: 'Which retailer is this order for?' });
        else if (role === 'salesman' && !scopeRetailers.some((r) => r.id === result.retailer!.id)) {
          clar.push({ id: 'route', field: 'retailer', question: `${result.retailer.name} is not on your route. Choose one of your retailers.` });
          result.retailer = undefined;
        }
      }
      result.disclosure = 'Preview only. Nothing is ordered until you review the draft and confirm it in the order screen.';
      break;
    }
    case 'adjust_stock': {
      result.mutates = true;
      if (lineMissingQty) clar.push({ id: 'qty', field: 'quantity', question: 'How many units should be added to stock?' });
      result.disclosure = 'Preview only. Voice cannot change stock yet — open Inventory to record the adjustment.';
      break;
    }
    case 'query_balance': {
      const invoices = invoicesFor(state);
      if (role === 'retailer' || result.retailer) {
        const r = result.retailer!;
        const ledger = retailerLedger(r.id, invoices, state.payments);
        result.answer =
          ledger.outstanding > 0
            ? `${role === 'retailer' ? 'You owe' : `${r.name} owes`} ${formatINR(ledger.outstanding)} across ${ledger.invoices.filter((i) => i.balance > 0).length} open ${ledger.invoices.filter((i) => i.balance > 0).length === 1 ? 'invoice' : 'invoices'}.${ledger.awaitingVerification ? ` ${formatINR(ledger.awaitingVerification)} is awaiting verification.` : ''}`
            : `${role === 'retailer' ? 'You have' : `${r.name} has`} no outstanding balance.`;
      } else if (role === 'distributor' || role === 'salesman') {
        const list = role === 'salesman' ? scopeRetailers : state.retailers;
        const total = list.reduce((s, r) => s + retailerLedger(r.id, invoices, state.payments).outstanding, 0);
        result.answer = `Total outstanding ${role === 'salesman' ? 'on your route' : 'across all retailers'} is ${formatINR(total)}. Name a shop to hear its balance.`;
      } else {
        result.answer = 'Balances are not shown to delivery partners.';
      }
      result.disclosure = 'Read-only. This answer was calculated from the demo records on this screen.';
      break;
    }
    case 'query_orders': {
      const mine = ordersForRole(state, role).filter((o) => !result.retailer || o.retailerId === result.retailer.id);
      const open = mine.filter((o) => !['delivered', 'cancelled'].includes(o.status));
      const first = open[0];
      result.answer = mine.length
        ? `${open.length} open ${open.length === 1 ? 'order' : 'orders'} of ${mine.length}.${first ? ` Latest: ${first.id}, ${STATUS_LABEL[first.status].toLowerCase()}.` : ''}`
        : 'There are no matching orders.';
      result.disclosure = 'Read-only. This answer was calculated from the demo records on this screen.';
      break;
    }
    case 'query_offers': {
      const live = state.schemes.filter((s) => s.status === 'active' && s.startsOn <= on && s.endsOn >= on);
      result.answer = live.length
        ? live
            .map((s) => {
              const p = state.products.find((x) => x.id === s.productId);
              return `Buy ${s.buyQty} ${p?.name ?? 'items'}, get ${s.freeQty} free${s.repeating ? ' on every ' + s.buyQty : ''}`;
            })
            .join('. ') + '.'
        : 'There are no active offers right now.';
      result.disclosure = 'Read-only. This answer was calculated from the demo records on this screen.';
      break;
    }
    case 'delivery_report': {
      result.mutates = true;
      result.disclosure = 'Preview only. Open your delivery and enter the actual quantities there — voice cannot save a delivery yet.';
      break;
    }
    case 'unsupported': {
      result.disclosure = CANCEL_WORDS.test(text)
        ? 'Cancelling by voice is not available. Open the order and use Cancel order.'
        : 'This action is not available for your role by voice.';
      break;
    }
    default: {
      clar.push({ id: 'intent', field: 'intent', question: 'I did not catch that. Try “10 carton Maggi order karo” or “mera balance batao”.' });
    }
  }
  result.clarifications = clar;
  return result;
}

/** The sentence Sutr speaks back. Always states preview/read-only status truthfully. */
export function spokenResponse(result: IntentResult, role: Role): string {
  if (result.clarifications.length) return result.clarifications[0].question;
  if (result.answer) return result.answer;
  switch (result.kind) {
    case 'place_order': {
      const parts = result.lines.map((l) => `${qtyLabel(l.qty ?? 0, l.unit)} of ${l.name}`);
      const who = role === 'retailer' ? '' : result.retailer ? ` for ${result.retailer.name}` : '';
      return `I understood an order of ${parts.join(' and ')}${who}. This is a draft. Please review it and confirm on screen.`;
    }
    case 'adjust_stock':
      return 'I understood a stock addition. Voice cannot change stock yet, so please record it in Inventory.';
    case 'delivery_report':
      return 'I understood a delivery report. Please enter the actual quantities on the delivery screen.';
    default:
      return result.disclosure;
  }
}
