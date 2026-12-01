import type { DemoState, Order, Product, Retailer, Role } from '../domain/types';
import { ordersForRole, retailersForRole } from '../domain/selectors';
import { PERSONAS } from '../personas';
import { canonicalUnit, normaliseText, tokenize, wordSimilarity } from './nlp';

/**
 * Entity resolution. The model supplies spoken words; only this module turns them into
 * real records. It NEVER invents a product, retailer or order — no match means "none".
 */

export type Resolution<T> = { kind: 'ok'; value: T; score: number } | { kind: 'ambiguous'; options: T[] } | { kind: 'none' };

const MIN_SCORE = 0.8;
const TIE_MARGIN = 0.04;

/* ---------------------------------------------------------------- products */

const GENERIC_NAME_TOKENS = new Set(['2-minute', 'gold', 'sunflower', 'refined', 'general', 'store']);

export function productAliases(p: Product): string[] {
  const own = p.aliases ?? [];
  const fromName = p.name
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t));
  return [...new Set([p.name.toLowerCase(), ...own.map((a) => a.toLowerCase()), ...fromName, ...(p.nameHi ? [p.nameHi] : [])])];
}

/** Best similarity between a spoken phrase and any alias of the product. */
export function scoreProduct(phrase: string, p: Product): number {
  const tokens = tokenize(phrase);
  if (!tokens.length) return 0;
  let best = 0;
  for (const alias of productAliases(p)) {
    const aliasTokens = tokenize(alias);
    const size = aliasTokens.length;
    if (size === 0) continue;
    for (let i = 0; i + size <= tokens.length; i++) {
      const window = tokens.slice(i, i + size).join(' ');
      let s = wordSimilarity(window, aliasTokens.join(' '));
      // A multi-word alias should not be matched by just one of its words appearing alone.
      if (s > best) best = s;
    }
  }
  return best;
}

export function resolveProduct(phrase: string, products: Product[]): Resolution<Product> {
  const scored = products.map((p) => ({ p, s: scoreProduct(phrase, p) })).filter((x) => x.s >= MIN_SCORE).sort((a, b) => b.s - a.s);
  if (!scored.length) return { kind: 'none' };
  const top = scored[0];
  const close = scored.filter((x) => top.s - x.s < TIE_MARGIN);
  if (close.length > 1) return { kind: 'ambiguous', options: close.map((x) => x.p) };
  return { kind: 'ok', value: top.p, score: top.s };
}

/** Every product mentioned anywhere in a longer sentence, with the token span it matched. */
export interface ProductMention {
  product: Product;
  start: number;
  end: number;
  score: number;
}

export function findProductMentions(text: string, products: Product[]): ProductMention[] {
  const tokens = tokenize(text);
  const found: ProductMention[] = [];
  for (const product of products) {
    let best: ProductMention | null = null;
    for (const alias of productAliases(product)) {
      const aliasTokens = tokenize(alias);
      const size = aliasTokens.length;
      if (!size) continue;
      for (let i = 0; i + size <= tokens.length; i++) {
        const s = wordSimilarity(tokens.slice(i, i + size).join(' '), aliasTokens.join(' '));
        if (s >= MIN_SCORE && (!best || s > best.score || (s === best.score && size > best.end - best.start))) {
          best = { product, start: i, end: i + size, score: s };
        }
      }
    }
    if (best) found.push(best);
  }
  // Remove overlapping weaker matches (e.g. "tata salt" matched by both "tata" and "salt").
  found.sort((a, b) => b.score - a.score || b.end - b.start - (a.end - a.start));
  const kept: ProductMention[] = [];
  for (const m of found) {
    if (!kept.some((k) => k.start < m.end && m.start < k.end)) kept.push(m);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** Does the user's unit word contradict the product's unit? Unknown words never contradict. */
export function unitConflict(spokenUnit: string | undefined, product: Product): boolean {
  if (!spokenUnit) return false;
  const said = canonicalUnit(spokenUnit);
  const real = canonicalUnit(product.unit) ?? product.unit.toLowerCase();
  return said !== null && said !== real;
}

/* --------------------------------------------------------------- retailers */

const GENERIC_RETAILER_TOKENS = new Set([
  'store', 'stores', 'general', 'kirana', 'shop', 'supermarket', 'provision', 'traders', 'trader', 'mart', 'ji', 'bhai', 'bhaiya', 'sahab',
  'ka', 'ke', 'ki', 'ko', 'se', 'ne', 'ye', 'wala', 'wale', 'and', 'the', 'of', 'for', 'liye', 'ke liye', 'for',
  'स्टोर', 'जनरल', 'किराना', 'दुकान', 'सुपरमार्केट', 'प्रोविज़न', 'ट्रेडर्स', 'जी', 'भाई', 'का', 'के', 'की', 'को', 'से', 'ने', 'वाले', 'वाला',
]);

function distinctiveTokens(text: string): string[] {
  return tokenize(text).filter((t) => !GENERIC_RETAILER_TOKENS.has(t) && !/^\d+$/.test(t));
}

export function retailerAliases(r: Retailer): string[] {
  const names = [r.name, r.nameHi ?? '', ...(r.aliases ?? [])];
  return [...new Set(names.flatMap((n) => distinctiveTokens(n)))];
}

export function scoreRetailer(phrase: string, r: Retailer): number {
  const spoken = distinctiveTokens(phrase);
  if (!spoken.length) return 0;
  const aliases = retailerAliases(r);
  let best = 0;
  for (const s of spoken) for (const a of aliases) best = Math.max(best, wordSimilarity(s, a));
  return best;
}

export function resolveRetailer(phrase: string, retailers: Retailer[]): Resolution<Retailer> {
  const scored = retailers.map((r) => ({ r, s: scoreRetailer(phrase, r) })).filter((x) => x.s >= MIN_SCORE).sort((a, b) => b.s - a.s);
  if (!scored.length) return { kind: 'none' };
  const close = scored.filter((x) => scored[0].s - x.s < TIE_MARGIN);
  if (close.length > 1) return { kind: 'ambiguous', options: close.map((x) => x.r) };
  return { kind: 'ok', value: scored[0].r, score: scored[0].s };
}

/** Retailers mentioned anywhere in a longer sentence. */
export function findRetailerMentions(text: string, retailers: Retailer[]): Retailer[] {
  const tokens = distinctiveTokens(text);
  const hits: { r: Retailer; s: number }[] = [];
  for (const r of retailers) {
    const aliases = retailerAliases(r);
    let best = 0;
    for (const t of tokens) for (const a of aliases) best = Math.max(best, wordSimilarity(t, a));
    if (best >= MIN_SCORE) hits.push({ r, s: best });
  }
  return hits.sort((a, b) => b.s - a.s).map((h) => h.r);
}

/** Retailers this role may name. Enforced again by the executor. */
export function nameableRetailers(state: DemoState, role: Role): Retailer[] {
  return retailersForRole(state, role);
}

/* ------------------------------------------------------------------ orders */

export function resolveOrder(text: string | undefined, state: DemoState, role: Role, retailerId?: string, authenticatedScope?: string): Resolution<Order> {
  const visible = ordersForRole(state, role, authenticatedScope).filter((o) => !retailerId || o.retailerId === retailerId);
  const raw = normaliseText(text ?? '');
  const m = raw.match(/(?:ord[\s-]*)?(\d{4,})/);
  if (m) {
    const found = visible.find((o) => String(o.number) === m[1]);
    return found ? { kind: 'ok', value: found, score: 1 } : { kind: 'none' };
  }
  if (!raw || /last|latest|pichhla|pichhle|pichle|aakhri|akhri|recent|पिछला|पिछले|आखिरी/.test(raw)) {
    const latest = [...visible].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return latest ? { kind: 'ok', value: latest, score: 0.9 } : { kind: 'none' };
  }
  return { kind: 'none' };
}

export function selfRetailerId(role: Role): string | undefined {
  return role === 'retailer' ? PERSONAS.retailer.scopeId : undefined;
}
