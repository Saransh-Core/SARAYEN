import { adjustStock, createScheme, placeOrder, recordDelivery, recordPayment, validateDelivery, validateScheme, type Result } from '../domain/actions';
import { buildInvoice, retailerLedger } from '../domain/invoice';
import { freeUnitsFor, isSchemeLive, liveSchemeFor, priceCart, schemeNudge } from '../domain/pricing';
import { invoicesFor, ordersForRole, retailerById, retailersForRole, STATUS_LABEL } from '../domain/selectors';
import type { DemoState, Order, Product, Retailer, Role, ShortfallReason } from '../domain/types';
import { formatINR, toISODate } from '../format';
import { PERSONAS } from '../personas';
import { AGENTS, isToolAllowed } from './agents';
import { join, m, same, type Msg } from './messages';
import { canonicalUnit, findNumbers, normaliseText, tokenize, type ReplyLang } from './nlp';
import { findProductMentions, resolveOrder, resolveProduct, resolveRetailer, unitConflict } from './resolve';
import {
  CONFIRMATION_TTL_MS,
  MUTATING_TOOLS,
  type AgentSession,
  type Clarification,
  type DeliveryDraft,
  type OrderDraft,
  type ReplyStatus,
  type ResolvedArgs,
  type ToolArgs,
  type ToolName,
} from './types';

export interface AgentDeps {
  getState(): DemoState;
  /** Authenticated retailer ID or delivery user ID in PostgreSQL mode; demo roles use PERSONAS. */
  scopeId?: string;
  /** Applies a validated domain action to the store. */
  run(fn: (s: DemoState) => Result): Result;
  now?(): Date;
}

export interface ToolOutcome {
  status: ReplyStatus;
  msg: Msg;
  session: AgentSession;
  href?: string;
  recordId?: string;
}

interface Ctx {
  role: Role;
  deps: AgentDeps;
  session: AgentSession;
  lang: ReplyLang;
}

/* ------------------------------------------------------------ small helpers */

const nowOf = (d: AgentDeps) => d.now?.() ?? new Date();
const todayISO = (d: AgentDeps) => toISODate(nowOf(d));
const actor = (role: Role) => PERSONAS[role].name;

const P = (p: Product): Msg => m(p.name, p.name, p.nameHi ?? p.name);
const R = (r: Retailer): Msg => m(r.name, r.name, r.nameHi ?? r.name);
const rs = (n: number): Msg => same(formatINR(n));
const UNIT_HI: Record<string, string> = { carton: 'कार्टन', bag: 'बोरी', tin: 'टिन', case: 'केस', packet: 'पैकेट', box: 'बॉक्स', kg: 'किलो' };
const Q = (n: number, unit: string): Msg => m(`${n} ${n === 1 ? unit : unit + 's'}`, `${n} ${unit}`, `${n} ${UNIT_HI[unit] ?? unit}`);
const orderLabel = (order: Order): string => /^ORD-/i.test(order.id) ? order.id : `ORD-${order.number}`;

function ok(ctx: Ctx, status: ReplyStatus, msg: Msg, extra: Partial<ToolOutcome> = {}): ToolOutcome {
  return { status, msg, session: ctx.session, ...extra };
}

function withSession(ctx: Ctx, patch: Partial<AgentSession>): Ctx {
  return { ...ctx, session: { ...ctx.session, ...patch } };
}

const REFUSE_ROLE = m(
  'I can’t do that from this account. That action isn’t available to your role.',
  'Ye kaam aapke role se allowed nahi hai, isliye main ye nahi kar sakta.',
  'यह काम आपके रोल से अनुमत नहीं है, इसलिए मैं यह नहीं कर सकता।',
);

function clarify(ctx: Ctx, c: Omit<Clarification, 'question'>, question: Msg, options?: Msg[]): ToolOutcome {
  const full: Clarification = { ...c, question: question[ctx.lang], options: options?.map((o) => o[ctx.lang]) };
  const msg = options?.length ? join([question, same(options.map((o) => o[ctx.lang]).join(' / '))], ' ') : question;
  return { status: 'clarify', msg, session: { ...ctx.session, clarification: full, confirmation: null } };
}

/* ------------------------------------------------------------------- scope */

/** Retailers this role may see/act on. A demonstration boundary, enforced here — not in the prompt. */
function scopeRetailers(ctx: Ctx): Retailer[] {
  return retailersForRole(ctx.deps.getState(), ctx.role, ctx.deps.scopeId);
}

type RetailerPick = { ok: true; retailer: Retailer } | { ok: false; outcome: ToolOutcome };

function pickRetailer(ctx: Ctx, tool: ToolName, args: ToolArgs, opts: { useContext?: boolean } = {}): RetailerPick {
  const state = ctx.deps.getState();
  if (ctx.role === 'retailer') {
    const self = retailersForRole(state, 'retailer', ctx.deps.scopeId)[0];
    if (!self) return { ok: false, outcome: ok(ctx, 'refused', m('This account has no retailer profile in the active distributor.', 'Is account ka active distributor mein retailer profile nahi hai.', 'इस खाते की सक्रिय डिस्ट्रीब्यूटर में रिटेलर प्रोफ़ाइल नहीं है।')) };
    if (args.retailer) {
      const named = resolveRetailer(args.retailer, state.retailers);
      if (named.kind === 'ok' && named.value.id !== self.id) {
        return {
          ok: false,
          outcome: ok(ctx, 'refused', m('You can only see your own shop’s account.', 'Aap sirf apni dukaan ka account dekh sakte hain.', 'आप सिर्फ़ अपनी दुकान का खाता देख सकते हैं।')),
        };
      }
    }
    return { ok: true, retailer: self };
  }
  const inScope = scopeRetailers(ctx);
  if (args.retailer) {
    const global = resolveRetailer(args.retailer, state.retailers);
    if (global.kind === 'ok' && !inScope.some((r) => r.id === global.value.id)) {
      return {
        ok: false,
        outcome: ok(ctx, 'refused', m(`${global.value.name} is not on your route.`, `${global.value.name} aapke route par nahi hai.`, `${global.value.nameHi ?? global.value.name} आपके रूट पर नहीं है।`)),
      };
    }
    const hit = resolveRetailer(args.retailer, inScope);
    if (hit.kind === 'ok') return { ok: true, retailer: hit.value };
    if (hit.kind === 'ambiguous') {
      return { ok: false, outcome: clarify(ctx, { tool, args, slot: 'retailer' }, m('Which shop do you mean?', 'Kaunsi dukaan? ', 'कौन सी दुकान?'), hit.options.map(R)) };
    }
    return {
      ok: false,
      outcome: clarify(ctx, { tool, args: { ...args, retailer: undefined }, slot: 'retailer' }, m(`I couldn’t find “${args.retailer}”. Which retailer?`, `“${args.retailer}” nahi mila. Kaunsi retailer?`, `“${args.retailer}” नहीं मिला। कौन सी रिटेलर?`), inScope.slice(0, 5).map(R)),
    };
  }
  if (opts.useContext !== false) {
    const id = ctx.session.draft?.retailerId ?? ctx.session.focus.retailerId;
    const known = id && inScope.find((r) => r.id === id);
    if (known) return { ok: true, retailer: known };
  }
  return {
    ok: false,
    outcome: clarify(ctx, { tool, args, slot: 'retailer' }, m('Which retailer is this for?', 'Kaunsi retailer ke liye?', 'किस रिटेलर के लिए?'), inScope.slice(0, 5).map(R)),
  };
}

/* ------------------------------------------------------------------ drafts */

function draftLines(state: DemoState, draft: OrderDraft, on: string) {
  return priceCart(draft.lines, state.products, state.schemes, on);
}

function describeDraft(ctx: Ctx, draft: OrderDraft): Msg {
  const state = ctx.deps.getState();
  const priced = draftLines(state, draft, todayISO(ctx.deps));
  if (!priced.lines.length) return m('The draft is empty.', 'Draft khali hai.', 'ड्राफ्ट खाली है।');
  const items = priced.lines.map((l) => {
    const p = state.products.find((x) => x.id === l.productId)!;
    const free: Msg = l.freeQty ? m(` (+${l.freeQty} free)`, ` (+${l.freeQty} free)`, ` (+${l.freeQty} मुफ़्त)`) : same('');
    return join([Q(l.qty, p.unit), P(p), free], ' ');
  });
  const retailer = draft.retailerId ? retailerById(state, draft.retailerId) : undefined;
  const parts: Msg[] = [];
  if (retailer && ctx.role !== 'retailer') parts.push(m(`For ${retailer.name}: `, `${retailer.name} ke liye: `, `${retailer.nameHi ?? retailer.name} के लिए: `));
  parts.push(join(items, ', '));
  parts.push(m(`. Total ${formatINR(priced.subtotal)}.`, `. Total ${formatINR(priced.subtotal)}.`, `। कुल ${formatINR(priced.subtotal)}।`));
  return join(parts, '');
}

const ASK_CONFIRM = m(' Shall I place the order? Say confirm.', ' Order laga dun? Confirm bolein.', ' क्या ऑर्डर लगा दूँ? कन्फर्म बोलिए।');

function proposeSubmit(ctx: Ctx): ToolOutcome {
  const state = ctx.deps.getState();
  const draft = ctx.session.draft;
  if (!draft || !draft.lines.length) {
    return ok(ctx, 'info', m('There is no draft yet. Tell me what to order.', 'Abhi koi draft nahi hai. Batayein kya order karna hai.', 'अभी कोई ड्राफ्ट नहीं है। बताइए क्या ऑर्डर करना है।'));
  }
  if (ctx.role !== 'retailer' && !draft.retailerId) {
    return clarify(ctx, { tool: 'submit_order', args: {}, slot: 'retailer' }, m('Which retailer is this order for?', 'Ye order kaunsi retailer ke liye hai?', 'यह ऑर्डर किस रिटेलर के लिए है?'), scopeRetailers(ctx).slice(0, 5).map(R));
  }
  const retailerId = ctx.role === 'retailer' ? ctx.deps.scopeId ?? PERSONAS.retailer.scopeId! : draft.retailerId!;
  // Validate now so problems are spoken before confirmation, not after.
  const priced = draftLines(state, draft, todayISO(ctx.deps));
  for (const l of priced.lines) {
    if (l.qty > l.available) {
      const p = state.products.find((x) => x.id === l.productId)!;
      return ok(ctx, 'error', m(`Only ${l.available} ${p.unit}s of ${p.name} are in stock; the draft has ${l.qty}.`, `${p.name} ke sirf ${l.available} ${p.unit} stock mein hain, draft mein ${l.qty} hain.`, `${p.nameHi ?? p.name} के सिर्फ़ ${l.available} ${UNIT_HI[p.unit] ?? p.unit} स्टॉक में हैं, ड्राफ्ट में ${l.qty} हैं।`));
    }
  }
  const summary = describeDraft(ctx, { ...draft, retailerId });
  return {
    status: 'confirm',
    msg: join([summary, ASK_CONFIRM], ''),
    session: { ...ctx.session, clarification: null, confirmation: { tool: 'submit_order', args: { retailerId }, summary: summary[ctx.lang], expiresAt: nowOf(ctx.deps).getTime() + CONFIRMATION_TTL_MS } },
  };
}

type ItemResult = { ok: true; productId: string; qty: number; note?: Msg } | { ok: false; outcome: ToolOutcome };

/** Everyday words for an outer pack. People say "carton" for a tin or case; those are adopted with a note. */
const GENERIC_PACK = new Set(['carton', 'case', 'box', 'packet']);

/** Resolves one spoken item. Asks instead of guessing. */
function resolveItem(ctx: Ctx, tool: ToolName, args: ToolArgs, index: number): ItemResult {
  const state = ctx.deps.getState();
  const item = args.items![index];
  const res = resolveProduct(item.product, state.products);
  const replaceItem = (patch: Partial<NonNullable<ToolArgs['items']>[number]>): ToolArgs => ({ ...args, items: args.items!.map((it, i) => (i === index ? { ...it, ...patch } : it)) });
  if (res.kind === 'none') {
    return { ok: false, outcome: clarify(ctx, { tool, args, slot: 'product', itemIndex: index }, m(`I don’t have “${item.product}” in the catalogue. Which product do you want?`, `“${item.product}” catalogue mein nahi hai. Kaunsa product chahiye?`, `“${item.product}” कैटलॉग में नहीं है। कौन सा प्रोडक्ट चाहिए?`), state.products.slice(0, 6).map(P)) };
  }
  if (res.kind === 'ambiguous') {
    return { ok: false, outcome: clarify(ctx, { tool, args, slot: 'product', itemIndex: index }, m(`“${item.product}” matches more than one product. Which one?`, `“${item.product}” kai products se match karta hai. Kaunsa?`, `“${item.product}” कई प्रोडक्ट से मेल खाता है। कौन सा?`), res.options.map(P)) };
  }
  const product = res.value;
  const generic = item.unit && GENERIC_PACK.has(canonicalUnit(item.unit) ?? '') && unitConflict(item.unit, product);
  if (unitConflict(item.unit, product) && !generic) {
    return {
      ok: false,
      outcome: clarify(
        ctx,
        { tool, args: replaceItem({ product: product.name, unit: undefined }), slot: 'unit', itemIndex: index },
        m(`${product.name} is sold by the ${product.unit}, not “${item.unit}”. How many ${product.unit}s?`, `${product.name} ${product.unit} mein bikta hai, “${item.unit}” mein nahi. Kitne ${product.unit}?`, `${product.nameHi ?? product.name} ${UNIT_HI[product.unit] ?? product.unit} में बिकता है, “${item.unit}” में नहीं। कितने ${UNIT_HI[product.unit] ?? product.unit}?`),
      ),
    };
  }
  if (!item.quantity || item.quantity < 1) {
    return { ok: false, outcome: clarify(ctx, { tool, args: replaceItem({ product: product.name }), slot: 'quantity', itemIndex: index }, m(`How many ${product.unit}s of ${product.name}?`, `${product.name} ke kitne ${product.unit}?`, `${product.nameHi ?? product.name} के कितने ${UNIT_HI[product.unit] ?? product.unit}?`)) };
  }
  const note = generic ? m(`${product.name} is sold by the ${product.unit}, so I counted ${item.quantity} ${product.unit}s. `, `${product.name} ${product.unit} mein bikta hai, isliye ${item.quantity} ${product.unit} ginta hoon. `, `${product.nameHi ?? product.name} ${UNIT_HI[product.unit] ?? product.unit} में बिकता है, इसलिए ${item.quantity} ${UNIT_HI[product.unit] ?? product.unit} गिन रहा हूँ। `) : undefined;
  return { ok: true, productId: product.id, qty: item.quantity, note };
}

function addToDraft(draft: OrderDraft, productId: string, qty: number): OrderDraft {
  const existing = draft.lines.find((l) => l.productId === productId);
  return { ...draft, lines: existing ? draft.lines.map((l) => (l.productId === productId ? { ...l, qty: l.qty + qty } : l)) : [...draft.lines, { productId, qty }] };
}

function stockProblem(ctx: Ctx, productId: string, wanted: number): Msg | null {
  const p = ctx.deps.getState().products.find((x) => x.id === productId)!;
  if (wanted <= p.stock) return null;
  return p.stock === 0
    ? m(`${p.name} is out of stock.`, `${p.name} stock mein nahi hai.`, `${p.nameHi ?? p.name} स्टॉक में नहीं है।`)
    : m(`Only ${p.stock} ${p.unit}s of ${p.name} are available, so I can’t add ${wanted}.`, `${p.name} ke sirf ${p.stock} ${p.unit} available hain, ${wanted} nahi laga sakta.`, `${p.nameHi ?? p.name} के सिर्फ़ ${p.stock} ${UNIT_HI[p.unit] ?? p.unit} उपलब्ध हैं, ${wanted} नहीं लगा सकता।`);
}

function toolDraftAdd(ctx: Ctx, tool: ToolName, args: ToolArgs): ToolOutcome {
  // Legacy single-product shape
  let a = args;
  if (!a.items?.length && a.product) a = { ...a, items: [{ product: a.product, quantity: a.quantity, unit: a.unit }] };
  if (!a.items?.length) {
    if (ctx.role !== 'retailer') {
      const pick = pickRetailer(ctx, tool, a);
      if (!pick.ok) return pick.outcome;
      const previous = ctx.session.draft;
      const draft: OrderDraft = previous?.retailerId === pick.retailer.id ? previous : { retailerId: pick.retailer.id, lines: [] };
      const next = withSession(ctx, { draft, confirmation: null, clarification: null, focus: { ...ctx.session.focus, retailerId: pick.retailer.id } });
      return clarify(next, { tool, args: { ...a, retailer: pick.retailer.name }, slot: 'product' }, m('Which product should I add to this order?', 'Is order mein kaunsa product jodun?', 'इस ऑर्डर में कौन सा प्रोडक्ट जोड़ूँ?'));
    }
    return clarify(ctx, { tool, args: a, slot: 'product' }, m('What would you like to order?', 'Kya order karna hai?', 'क्या ऑर्डर करना है?'));
  }
  // Retailer first (salesman needs to know who the order is for).
  let retailerId = ctx.session.draft?.retailerId;
  if (ctx.role !== 'retailer') {
    const pick = pickRetailer(ctx, tool, a);
    if (!pick.ok) return pick.outcome;
    retailerId = pick.retailer.id;
  }
  let draft: OrderDraft = { retailerId, lines: ctx.session.draft?.lines ?? [] };
  // If the retailer changed, the old lines belong to someone else: start fresh.
  if (ctx.session.draft?.retailerId && retailerId && ctx.session.draft.retailerId !== retailerId) draft = { retailerId, lines: [] };

  const problems: Msg[] = [];
  const notes: Msg[] = [];
  const added: string[] = [];
  for (let i = 0; i < a.items.length; i++) {
    const r = resolveItem({ ...ctx, session: { ...ctx.session, draft } }, tool, a, i);
    if (!r.ok) {
      // Keep anything already added and ask about the problem item.
      const out = r.outcome;
      return { ...out, session: { ...out.session, draft: draft.lines.length || draft.retailerId ? draft : ctx.session.draft } };
    }
    const have = draft.lines.find((l) => l.productId === r.productId)?.qty ?? 0;
    const prob = stockProblem(ctx, r.productId, have + r.qty);
    if (prob) {
      problems.push(prob);
      continue;
    }
    draft = addToDraft(draft, r.productId, r.qty);
    added.push(r.productId);
    if (r.note) notes.push(r.note);
  }
  const base: AgentSession = { ...ctx.session, draft: draft.lines.length || draft.retailerId ? draft : null, clarification: null, confirmation: null, focus: { ...ctx.session.focus, retailerId: retailerId ?? ctx.session.focus.retailerId, productId: added[added.length - 1] ?? ctx.session.focus.productId } };
  const nctx = { ...ctx, session: base };
  if (!added.length) {
    return { status: 'error', msg: join(problems, ' '), session: base };
  }
  const propose = proposeSubmit(nctx);
  const lead: Msg = m('Draft ready. ', 'Draft ban gaya. ', 'ड्राफ्ट तैयार है। ');
  return { ...propose, msg: join([lead, ...notes, ...(problems.length ? [join(problems, ' '), same(' ')] : []), propose.msg], '') };
}

function toolDraftRemove(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const draft = ctx.session.draft;
  if (!draft?.lines.length) return ok(ctx, 'info', m('There is no draft to change.', 'Badalne ke liye koi draft nahi hai.', 'बदलने के लिए कोई ड्राफ्ट नहीं है।'));
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? args.query ?? '', draft.lines.map((l) => state.products.find((p) => p.id === l.productId)!));
  if (res.kind !== 'ok') {
    return clarify(ctx, { tool: 'draft_remove', args, slot: 'product' }, m('Which product should I remove?', 'Kaunsa product hatana hai?', 'कौन सा प्रोडक्ट हटाना है?'), draft.lines.map((l) => P(state.products.find((p) => p.id === l.productId)!)));
  }
  const next: OrderDraft = { ...draft, lines: draft.lines.filter((l) => l.productId !== res.value.id) };
  const nctx = withSession(ctx, { draft: next, confirmation: null, clarification: null });
  const removed = m(`Removed ${res.value.name}. `, `${res.value.name} hata diya. `, `${res.value.nameHi ?? res.value.name} हटा दिया। `);
  if (!next.lines.length) return ok(nctx, 'info', join([removed, m('The draft is now empty.', 'Draft ab khali hai.', 'ड्राफ्ट अब खाली है।')], ''));
  const p = proposeSubmit(nctx);
  return { ...p, msg: join([removed, p.msg], '') };
}

function toolDraftSetQty(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? '', state.products);
  if (res.kind !== 'ok') return clarify(ctx, { tool: 'draft_set_quantity', args, slot: 'product' }, m('Which product?', 'Kaunsa product?', 'कौन सा प्रोडक्ट?'), state.products.slice(0, 6).map(P));
  if (args.quantity === undefined) return clarify(ctx, { tool: 'draft_set_quantity', args: { ...args, product: res.value.name }, slot: 'quantity' }, m(`How many ${res.value.unit}s of ${res.value.name}?`, `${res.value.name} ke kitne ${res.value.unit}?`, `${res.value.nameHi ?? res.value.name} के कितने ${UNIT_HI[res.value.unit] ?? res.value.unit}?`));
  if (args.quantity === 0) return toolDraftRemove(ctx, { product: res.value.name });
  const prob = stockProblem(ctx, res.value.id, args.quantity);
  if (prob) return ok(ctx, 'error', prob);
  const draft = ctx.session.draft ?? { lines: [] };
  const lines = draft.lines.some((l) => l.productId === res.value.id) ? draft.lines.map((l) => (l.productId === res.value.id ? { ...l, qty: args.quantity! } : l)) : [...draft.lines, { productId: res.value.id, qty: args.quantity }];
  const next = { ...draft, lines };
  const nctx = withSession(ctx, { draft: next, confirmation: null, clarification: null, focus: { ...ctx.session.focus, productId: res.value.id } });
  const p = proposeSubmit(nctx);
  return { ...p, msg: join([m('Updated. ', 'Badal diya. ', 'बदल दिया। '), p.msg], '') };
}

function toolRepeatLast(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const pick = pickRetailer(ctx, 'draft_repeat_last', args);
  if (!pick.ok) return pick.outcome;
  const last = [...state.orders].filter((o) => o.retailerId === pick.retailer.id && o.status !== 'cancelled').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!last) return ok(ctx, 'info', m(`${pick.retailer.name} has no earlier orders to repeat.`, `${pick.retailer.name} ka koi purana order nahi hai.`, `${pick.retailer.nameHi ?? pick.retailer.name} का कोई पुराना ऑर्डर नहीं है।`));
  const skipped: Msg[] = [];
  const lines = [];
  for (const l of last.lines) {
    const p = state.products.find((x) => x.id === l.productId)!;
    if (l.qty > p.stock) {
      skipped.push(m(`${p.name}: only ${p.stock} in stock (was ${l.qty}).`, `${p.name}: sirf ${p.stock} stock mein (pehle ${l.qty} the).`, `${p.nameHi ?? p.name}: सिर्फ़ ${p.stock} स्टॉक में (पहले ${l.qty} थे)।`));
      if (p.stock > 0) lines.push({ productId: l.productId, qty: p.stock });
    } else lines.push({ productId: l.productId, qty: l.qty });
  }
  if (!lines.length) return ok(ctx, 'error', join(skipped, ' '));
  const draft: OrderDraft = { retailerId: ctx.role === 'retailer' ? undefined : pick.retailer.id, lines };
  const nctx = withSession(ctx, { draft, confirmation: null, clarification: null, focus: { ...ctx.session.focus, retailerId: pick.retailer.id } });
  const p = proposeSubmit(nctx);
  const lead = m(`Copied your last order ${last.id}. `, `Pichhla order ${last.id} copy kar diya. `, `पिछला ऑर्डर ${last.id} कॉपी कर दिया। `);
  return { ...p, msg: join([lead, ...(skipped.length ? [join(skipped, ' '), same(' ')] : []), p.msg], '') };
}

/* ------------------------------------------------------------ read-only tools */

function toolGetStock(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? args.query ?? '', state.products);
  if (res.kind === 'ambiguous') return clarify(ctx, { tool: 'get_stock', args, slot: 'product' }, m('Which product?', 'Kaunsa product?', 'कौन सा प्रोडक्ट?'), res.options.map(P));
  if (res.kind === 'none') return clarify(ctx, { tool: 'get_stock', args, slot: 'product' }, m('Which product’s stock?', 'Kis product ka stock?', 'किस प्रोडक्ट का स्टॉक?'), state.products.slice(0, 6).map(P));
  const p = res.value;
  const low = p.stock < p.reorderLevel;
  const ctx2 = withSession(ctx, { focus: { ...ctx.session.focus, productId: p.id }, clarification: null });
  if (ctx.role === 'distributor' && p.onHand !== undefined && p.reserved !== undefined) {
    const availability = p.onHand === 0
      ? m(' No physical stock is on hand.', ' Physical stock bilkul nahi hai.', ' कोई physical stock उपलब्ध नहीं है।')
      : m(` ${p.onHand} physically on hand; ${p.stock} available after ${p.reserved} reserved.`, ` ${p.onHand} physical stock; ${p.reserved} reserve ke baad ${p.stock} available.`, ` ${p.onHand} physical stock; ${p.reserved} आरक्षित के बाद ${p.stock} उपलब्ध।`);
    const reorder = low ? m(` Below the reorder level of ${p.reorderLevel}.`, ` Reorder level ${p.reorderLevel} se kam.`, ` रीऑर्डर स्तर ${p.reorderLevel} से कम।`) : same('');
    return ok(ctx2, 'info', join([m(`${p.name}:`, `${p.name}:`, `${p.nameHi ?? p.name}:`), availability, reorder], ''));
  }
  if (ctx.role === 'retailer') {
    return ok(ctx2, 'info', p.stock === 0
      ? m(`${p.name} is out of stock.`, `${p.name} abhi stock mein nahi hai.`, `${p.nameHi ?? p.name} अभी स्टॉक में नहीं है।`)
      : low
        ? m(`${p.name} is available, but only ${p.stock} ${p.unit}s are left.`, `${p.name} available hai, par sirf ${p.stock} ${p.unit} bache hain.`, `${p.nameHi ?? p.name} उपलब्ध है, पर सिर्फ़ ${p.stock} ${UNIT_HI[p.unit] ?? p.unit} बचे हैं।`)
        : m(`${p.name} is in stock at ${formatINR(p.price)} per ${p.unit}.`, `${p.name} stock mein hai, ${formatINR(p.price)} per ${p.unit}.`, `${p.nameHi ?? p.name} स्टॉक में है, ${formatINR(p.price)} प्रति ${UNIT_HI[p.unit] ?? p.unit}।`));
  }
  return ok(ctx2, 'info', join([m(`${p.name}: ${p.stock} ${p.unit}s in stock`, `${p.name}: ${p.stock} ${p.unit} stock mein hain`, `${p.nameHi ?? p.name}: ${p.stock} ${UNIT_HI[p.unit] ?? p.unit} स्टॉक में हैं`), low ? m(` — below the reorder level of ${p.reorderLevel}.`, ` — reorder level ${p.reorderLevel} se kam.`, ` — रीऑर्डर लेवल ${p.reorderLevel} से कम।`) : same('.')], ''));
}

function toolLowStock(ctx: Ctx): ToolOutcome {
  const low = ctx.deps.getState().products.filter((p) => p.stock < p.reorderLevel);
  if (!low.length) return ok(ctx, 'info', m('No product is below its reorder level.', 'Koi product reorder level se neeche nahi hai.', 'कोई प्रोडक्ट रीऑर्डर लेवल से नीचे नहीं है।'));
  const list = join(low.map((p) => m(`${p.name} (${p.stock} left)`, `${p.name} (${p.stock} bacha)`, `${p.nameHi ?? p.name} (${p.stock} बचा)`)), ', ');
  return ok(ctx, 'info', join([m(`${low.length} product(s) are low: `, `${low.length} product kam hain: `, `${low.length} प्रोडक्ट कम हैं: `), list, same('.')], ''));
}

function toolSearchProducts(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const q = args.query ?? args.product ?? '';
  const hits = q ? state.products.filter((p) => resolveProduct(q, [p]).kind === 'ok' || p.name.toLowerCase().includes(normaliseText(q))) : state.products;
  if (!hits.length) return ok(ctx, 'info', m(`No product matches “${q}”.`, `“${q}” se koi product match nahi hua.`, `“${q}” से कोई प्रोडक्ट मेल नहीं खाता।`));
  const list = join(hits.slice(0, 5).map((p) => m(`${p.name} ${formatINR(p.price)}/${p.unit}`, `${p.name} ${formatINR(p.price)}/${p.unit}`, `${p.nameHi ?? p.name} ${formatINR(p.price)}/${UNIT_HI[p.unit] ?? p.unit}`)), ', ');
  return ok(ctx, 'info', list);
}

function toolSearchRetailers(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const pool = scopeRetailers(ctx);
  const q = args.query ?? args.retailer ?? '';
  const hit = q ? resolveRetailer(q, pool) : { kind: 'none' as const };
  const list = hit.kind === 'ok' ? [hit.value] : hit.kind === 'ambiguous' ? hit.options : q ? [] : pool;
  if (!list.length) return ok(ctx, 'info', m(`No retailer matches “${q}”.`, `“${q}” naam ki koi retailer nahi mili.`, `“${q}” नाम की कोई रिटेलर नहीं मिली।`));
  const describe = (r: Retailer) => m(
    `${r.name}, ${r.area}${r.city ? `, ${r.city}` : ''}${r.salesmanName ? ` · assigned to ${r.salesmanName}` : ''}`,
    `${r.name}, ${r.area}${r.city ? `, ${r.city}` : ''}${r.salesmanName ? ` · ${r.salesmanName} ke route par` : ''}`,
    `${r.nameHi ?? r.name}, ${r.area}${r.city ? `, ${r.city}` : ''}${r.salesmanName ? ` · ${r.salesmanName} के रूट पर` : ''}`,
  );
  const header = !q ? m(`${pool.length} retailers: `, `${pool.length} retailers: `, `${pool.length} रिटेलर्स: `) : same('');
  const shown = list.slice(0, 5);
  const more = list.length > 5 ? m(`; and ${list.length - 5} more.`, `; aur ${list.length - 5} aur.`, `; और ${list.length - 5} और।`) : same('');
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, retailerId: list.length === 1 ? list[0].id : ctx.session.focus.retailerId } }), 'info', join([header, join(shown.map(describe), '; '), more], ''));
}

type OrderFilter = NonNullable<ToolArgs['filter']>;

function toolListOrders(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  let orders = ordersForRole(state, ctx.role, ctx.deps.scopeId);
  let who: Retailer | undefined;
  if (args.retailer && ctx.role !== 'retailer') {
    const pick = pickRetailer(ctx, 'list_orders', args);
    if (!pick.ok) return pick.outcome;
    who = pick.retailer;
    orders = orders.filter((o) => o.retailerId === who!.id);
  }
  const filter: OrderFilter = args.filter ?? 'all';
  const now = nowOf(ctx.deps);
  const sameDay = (iso: string) => new Date(iso).toDateString() === now.toDateString();
  const rule: Record<OrderFilter, (o: Order) => boolean> = {
    new: (o) => o.status === 'placed',
    pending: (o) => o.status !== 'delivered' && o.status !== 'cancelled',
    open: (o) => o.status !== 'delivered' && o.status !== 'cancelled',
    today: (o) => sameDay(o.createdAt),
    delivered: (o) => o.status === 'delivered',
    all: () => true,
    last: () => true,
  };
  let list = orders.filter(rule[filter]);
  if (filter === 'last') list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 1);
  const label: Record<OrderFilter, Msg> = {
    new: m('new', 'naye', 'नए'), pending: m('pending', 'pending', 'पेंडिंग'), open: m('open', 'open', 'खुले'), today: m('today’s', 'aaj ke', 'आज के'),
    delivered: m('delivered', 'delivered', 'डिलीवर हुए'), all: m('', '', ''), last: m('latest', 'aakhri', 'आखिरी'),
  };
  const withWho = who ? m(` for ${who.name}`, ` ${who.name} ke`, ` ${who.nameHi ?? who.name} के`) : same('');
  if (!list.length) return ok(ctx, 'info', join([m('There are no ', 'Koi ', 'कोई '), label[filter], m(` orders${withWho.en}.`, ` order nahi hai${withWho.hl}.`, ` ऑर्डर नहीं है${withWho.hi}।`)], ''));
  const top = list.slice(0, 3).map((o) => {
    const r = retailerById(state, o.retailerId);
    const amt = ctx.role === 'delivery' ? '' : ` ${formatINR(o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}`;
    const label = orderLabel(o);
    return m(`${label} ${r?.name} ${STATUS_LABEL[o.status].toLowerCase()}${amt}`, `${label} ${r?.name} ${STATUS_LABEL[o.status].toLowerCase()}${amt}`, `${label} ${r?.nameHi ?? r?.name} ${STATUS_LABEL[o.status].toLowerCase()}${amt}`);
  });
  const head = m(`${list.length} ${label[filter].en} order${list.length === 1 ? '' : 's'}${withWho.en}: `, `${list.length} ${label[filter].hl} order${withWho.hl}: `, `${list.length} ${label[filter].hi} ऑर्डर${withWho.hi}: `);
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, orderId: list[0].id } }), 'info', join([head, join(top, '; '), list.length > 3 ? m(`; and ${list.length - 3} more.`, `; aur ${list.length - 3} aur.`, `; और ${list.length - 3} और।`) : same('.')], ''), { href: `/${ctx.role}/orders` });
}

function toolGetOrder(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  let retailerId: string | undefined;
  if (args.retailer && ctx.role !== 'retailer') {
    const pick = pickRetailer(ctx, 'get_order', args);
    if (!pick.ok) return pick.outcome;
    retailerId = pick.retailer.id;
  }
  const res = resolveOrder(args.order, state, ctx.role, retailerId, ctx.deps.scopeId);
  if (res.kind !== 'ok') return ok(ctx, 'info', m('I couldn’t find that order in your account.', 'Ye order aapke account mein nahi mila.', 'यह ऑर्डर आपके खाते में नहीं मिला।'));
  const o = res.value;
  const r = retailerById(state, o.retailerId)!;
  const lines = join(o.lines.map((l) => { const p = state.products.find((x) => x.id === l.productId)!; return join([Q(l.qty, p.unit), P(p)], ' '); }), ', ');
  const total = ctx.role === 'delivery' ? same('') : m(` Total ${formatINR(o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}.`, ` Total ${formatINR(o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}.`, ` कुल ${formatINR(o.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}।`);
  const label = orderLabel(o);
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, orderId: o.id, retailerId: r.id } }), 'info', join([m(`${label} for ${r.name} is ${STATUS_LABEL[o.status].toLowerCase()}: `, `${label} ${r.name} ka ${STATUS_LABEL[o.status].toLowerCase()} hai: `, `${label} ${r.nameHi ?? r.name} का ${STATUS_LABEL[o.status].toLowerCase()} है: `), lines, same('.'), total], ''), { href: `/${ctx.role}/orders/${o.id}` });
}

function toolBalance(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const invoices = invoicesFor(state);
  if (ctx.role === 'distributor' && !args.retailer && !ctx.session.focus.retailerId) {
    const total = state.retailers.reduce((s, r) => s + retailerLedger(r.id, invoices, state.payments).outstanding, 0);
    return ok(ctx, 'info', m(`Total outstanding across all retailers is ${formatINR(total)}. Name a shop for its balance.`, `Sabhi retailers ka kul udhaar ${formatINR(total)} hai. Kisi dukaan ka naam batayein.`, `सभी रिटेलर्स का कुल उधार ${formatINR(total)} है। किसी दुकान का नाम बताइए।`));
  }
  const pick = pickRetailer(ctx, 'get_balance', args);
  if (!pick.ok) return pick.outcome;
  const r = pick.retailer;
  const l = retailerLedger(r.id, invoices, state.payments);
  const open = l.invoices.filter((i) => i.balance > 0).length;
  const self = ctx.role === 'retailer';
  const extra = l.awaitingVerification ? m(` ${formatINR(l.awaitingVerification)} is awaiting verification.`, ` ${formatINR(l.awaitingVerification)} verify hona baaki hai.`, ` ${formatINR(l.awaitingVerification)} सत्यापन के लिए बाकी है।`) : same('');
  const ctx2 = withSession(ctx, { focus: { ...ctx.session.focus, retailerId: r.id }, clarification: null });
  if (l.outstanding === 0) return ok(ctx2, 'info', join([self ? m('You have no outstanding balance.', 'Aapka koi udhaar baaki nahi hai.', 'आपका कोई उधार बाकी नहीं है।') : m(`${r.name} has no outstanding balance.`, `${r.name} ka koi udhaar baaki nahi hai.`, `${r.nameHi ?? r.name} का कोई उधार बाकी नहीं है।`), extra], ''));
  return ok(ctx2, 'info', join([
    self ? m(`You owe ${formatINR(l.outstanding)} across ${open} open invoice${open === 1 ? '' : 's'}.`, `Aapka ${formatINR(l.outstanding)} udhaar baaki hai, ${open} bill mein.`, `आपका ${formatINR(l.outstanding)} उधार बाकी है, ${open} बिल में।`)
         : m(`${r.name} owes ${formatINR(l.outstanding)} across ${open} open invoice${open === 1 ? '' : 's'}.`, `${r.name} ka ${formatINR(l.outstanding)} udhaar baaki hai, ${open} bill mein.`, `${r.nameHi ?? r.name} का ${formatINR(l.outstanding)} उधार बाकी है, ${open} बिल में।`),
    extra,
  ], ''), { href: `/${ctx.role}/payments` });
}

function toolListInvoices(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const pick = pickRetailer(ctx, 'list_invoices', args);
  if (!pick.ok) return pick.outcome;
  const r = pick.retailer;
  const ledger = retailerLedger(r.id, invoicesFor(state), state.payments);
  const sorted = [...ledger.invoices].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  const who = ctx.role === 'retailer' ? m('', '', '') : m(`${r.name}: `, `${r.name}: `, `${r.nameHi ?? r.name}: `);
  const ctx2 = withSession(ctx, { focus: { ...ctx.session.focus, retailerId: r.id }, clarification: null });
  if (!sorted.length) return ok(ctx2, 'info', join([who, m('No invoices yet.', 'Abhi koi bill nahi hai.', 'अभी कोई बिल नहीं है।')], ''));
  if (args.which === 'last') {
    const i = sorted[0];
    return ok(ctx2, 'info', join([who, m(`Your latest bill ${i.id} is ${formatINR(i.total)}; paid ${formatINR(i.paid)}, balance ${formatINR(i.balance)}.`, `Aakhri bill ${i.id} ${formatINR(i.total)} ka hai; ${formatINR(i.paid)} diya, ${formatINR(i.balance)} baaki.`, `आखिरी बिल ${i.id} ${formatINR(i.total)} का है; ${formatINR(i.paid)} दिया, ${formatINR(i.balance)} बाकी।`)], ''), { href: `/${ctx.role}/invoices/${i.id}` });
  }
  const list = args.which === 'unpaid' || !args.which ? sorted.filter((i) => i.balance > 0) : sorted;
  if (!list.length) return ok(ctx2, 'info', join([who, m('No bills are pending.', 'Koi bill pending nahi hai.', 'कोई बिल पेंडिंग नहीं है।')], ''));
  const details = join(list.slice(0, 3).map((i) => m(`${i.id} ${formatINR(i.balance)}`, `${i.id} ${formatINR(i.balance)}`, `${i.id} ${formatINR(i.balance)}`)), ', ');
  return ok(ctx2, 'info', join([who, m(`${list.length} bill${list.length === 1 ? '' : 's'} pending, ${formatINR(list.reduce((s, i) => s + i.balance, 0))} in total: `, `${list.length} bill pending hain, kul ${formatINR(list.reduce((s, i) => s + i.balance, 0))}: `, `${list.length} बिल पेंडिंग हैं, कुल ${formatINR(list.reduce((s, i) => s + i.balance, 0))}: `), details, same('.')], ''), { href: `/${ctx.role}/invoices` });
}

function toolListPayments(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const pick = pickRetailer(ctx, 'list_payments', args);
  if (!pick.ok) return pick.outcome;
  const r = pick.retailer;
  const now = nowOf(ctx.deps);
  let list = state.payments.filter((p) => p.retailerId === r.id);
  const monthOnly = args.period === 'month' || args.period === undefined;
  if (monthOnly) list = list.filter((p) => new Date(p.recordedAt).getMonth() === now.getMonth() && new Date(p.recordedAt).getFullYear() === now.getFullYear());
  if (args.period === 'today') list = list.filter((p) => new Date(p.recordedAt).toDateString() === now.toDateString());
  const verified = list.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amount, 0);
  const awaiting = list.filter((p) => p.status === 'awaiting').reduce((s, p) => s + p.amount, 0);
  const when = args.period === 'all' ? m('in total', 'ab tak', 'अब तक') : args.period === 'today' ? m('today', 'aaj', 'आज') : m('this month', 'is mahine', 'इस महीने');
  const ctx2 = withSession(ctx, { focus: { ...ctx.session.focus, retailerId: r.id }, clarification: null });
  const who = ctx.role === 'retailer' ? m('You', 'Aapne', 'आपने') : m(r.name, r.name, r.nameHi ?? r.name);
  if (!list.length) return ok(ctx2, 'info', join([who, m(` made no payments ${when.en}.`, ` ${when.hl} koi payment nahi diya.`, ` ${when.hi} कोई भुगतान नहीं किया।`)], ''));
  return ok(ctx2, 'info', join([who, m(` paid ${formatINR(verified)} ${when.en} (verified)`, ` ${when.hl} ${formatINR(verified)} diya (verified)`, ` ${when.hi} ${formatINR(verified)} दिया (सत्यापित)`), awaiting ? m(`, plus ${formatINR(awaiting)} awaiting verification.`, `, aur ${formatINR(awaiting)} verify hona baaki.`, `, और ${formatINR(awaiting)} सत्यापन बाकी।`) : same('.')], ''), { href: `/${ctx.role}/payments` });
}

function describeScheme(state: DemoState, s: DemoState['schemes'][number]): Msg {
  const p = state.products.find((x) => x.id === s.productId)!;
  return m(`Buy ${s.buyQty} ${p.name}, get ${s.freeQty} free${s.repeating ? ` on every ${s.buyQty}` : ''} (till ${s.endsOn})`, `${p.name} ke ${s.buyQty} ${p.unit} par ${s.freeQty} free${s.repeating ? ` (har ${s.buyQty} par)` : ''} (${s.endsOn} tak)`, `${p.nameHi ?? p.name} के ${s.buyQty} ${UNIT_HI[p.unit] ?? p.unit} पर ${s.freeQty} मुफ़्त${s.repeating ? ` (हर ${s.buyQty} पर)` : ''} (${s.endsOn} तक)`);
}

function toolListSchemes(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const today = todayISO(ctx.deps);
  let live = state.schemes.filter((s) => isSchemeLive(s, today));
  if (args.product) {
    const res = resolveProduct(args.product, state.products);
    if (res.kind === 'ok') live = live.filter((s) => s.productId === res.value.id);
  }
  if (!live.length) return ok(ctx, 'info', args.product ? m(`There is no active offer on ${args.product} right now.`, `${args.product} par abhi koi offer nahi chal raha.`, `${args.product} पर अभी कोई ऑफ़र नहीं चल रहा।`) : m('There are no active offers today.', 'Aaj koi scheme nahi chal rahi.', 'आज कोई स्कीम नहीं चल रही।'), { href: ctx.role === 'retailer' ? '/retailer/offers' : undefined });
  return ok(ctx, 'info', join([m(`${live.length} active offer${live.length === 1 ? '' : 's'}: `, `${live.length} scheme chal rahi hai: `, `${live.length} स्कीम चल रही है: `), join(live.map((s) => describeScheme(state, s)), '; '), same('.')], ''), { href: ctx.role === 'distributor' ? '/distributor/schemes' : ctx.role === 'retailer' ? '/retailer/offers' : undefined });
}

function toolCheckScheme(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? '', state.products);
  if (res.kind !== 'ok') return clarify(ctx, { tool: 'check_scheme', args, slot: 'product' }, m('Which product’s offer?', 'Kis product ka offer?', 'किस प्रोडक्ट का ऑफ़र?'), state.products.slice(0, 6).map(P));
  const p = res.value;
  const scheme = liveSchemeFor(state.schemes, p.id, todayISO(ctx.deps));
  if (!scheme) return ok(ctx, 'info', m(`No active offer on ${p.name}.`, `${p.name} par abhi koi offer nahi hai.`, `${p.nameHi ?? p.name} पर अभी कोई ऑफ़र नहीं है।`));
  // Deterministic: the free quantity comes from the domain calculation, never from the model.
  const qty = args.quantity ?? scheme.buyQty;
  const free = freeUnitsFor(scheme, qty);
  const nudge = schemeNudge(scheme, qty);
  const base = describeScheme(state, scheme);
  const outcome = free > 0
    ? m(` Ordering ${qty} gives ${free} free.`, ` ${qty} lene par ${free} free milenge.`, ` ${qty} लेने पर ${free} मुफ़्त मिलेंगे।`)
    : m(` ${qty} is not enough; you need ${scheme.buyQty}.`, ` ${qty} kaafi nahi hai; ${scheme.buyQty} chahiye.`, ` ${qty} काफ़ी नहीं है; ${scheme.buyQty} चाहिए।`);
  const more = nudge && free > 0 && scheme.repeating ? m(` Add ${nudge.needed} more for ${nudge.free} more free.`, ` ${nudge.needed} aur lein to ${nudge.free} aur free.`, ` ${nudge.needed} और लें तो ${nudge.free} और मुफ़्त।`) : same('');
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, productId: p.id } }), 'info', join([base, same('.'), outcome, more], ''));
}

/* ---------------------------------------------------------- mutating tools */

function confirmation(ctx: Ctx, tool: ToolName, args: ResolvedArgs, summary: Msg): ToolOutcome {
  return {
    status: 'confirm',
    msg: join([summary, m(' Confirm?', ' Confirm karun?', ' कन्फर्म करूँ?')], ''),
    session: { ...ctx.session, clarification: null, confirmation: { tool, args, summary: summary[ctx.lang], expiresAt: nowOf(ctx.deps).getTime() + CONFIRMATION_TTL_MS } },
  };
}

function toolAdjustStock(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? '', state.products);
  if (res.kind === 'ambiguous') return clarify(ctx, { tool: 'adjust_stock', args, slot: 'product' }, m('Which product?', 'Kaunsa product?', 'कौन सा प्रोडक्ट?'), res.options.map(P));
  if (res.kind === 'none') return clarify(ctx, { tool: 'adjust_stock', args, slot: 'product' }, m('Which product’s stock should I change?', 'Kis product ka stock badalna hai?', 'किस प्रोडक्ट का स्टॉक बदलना है?'), state.products.slice(0, 6).map(P));
  const p = res.value;
  if (unitConflict(args.unit, p) && !GENERIC_PACK.has(canonicalUnit(args.unit ?? '') ?? '')) return clarify(ctx, { tool: 'adjust_stock', args: { ...args, product: p.name, unit: undefined }, slot: 'unit' }, m(`${p.name} is counted in ${p.unit}s. How many ${p.unit}s?`, `${p.name} ${p.unit} mein ginta hai. Kitne ${p.unit}?`, `${p.nameHi ?? p.name} ${UNIT_HI[p.unit] ?? p.unit} में गिना जाता है। कितने ${UNIT_HI[p.unit] ?? p.unit}?`));
  const delta = args.delta ?? args.quantity;
  if (delta === undefined || delta === 0) return clarify(ctx, { tool: 'adjust_stock', args: { ...args, product: p.name }, slot: 'quantity' }, m(`How many ${p.unit}s should I add to ${p.name}?`, `${p.name} mein kitne ${p.unit} jodne hain?`, `${p.nameHi ?? p.name} में कितने ${UNIT_HI[p.unit] ?? p.unit} जोड़ने हैं?`));
  const before = p.onHand ?? p.stock;
  const reserved = p.reserved ?? 0;
  if (before + delta < reserved) return ok(ctx, 'error', m(`On-hand stock can’t go below the ${reserved} units already reserved (${before} on hand).`, `Jo ${reserved} unit reserve hain, stock unse neeche nahi ho sakta (${before} on-hand).`, `${reserved} यूनिट पहले से रिज़र्व हैं; ऑन-हैंड स्टॉक इससे नीचे नहीं जा सकता (${before} हैं)।`));
  const reason = args.reason?.trim() || 'Stock updated by voice';
  const summary = delta > 0
    ? m(`Add ${delta} ${p.unit}s to ${p.name} (${before} on hand → ${before + delta}; ${reserved} reserved).`, `${p.name} mein ${delta} ${p.unit} jodunga (${before} on-hand → ${before + delta}; ${reserved} reserved).`, `${p.nameHi ?? p.name} में ${delta} ${UNIT_HI[p.unit] ?? p.unit} जोड़ूँगा (${before} ऑन-हैंड → ${before + delta}; ${reserved} रिज़र्व)।`)
    : m(`Remove ${-delta} ${p.unit}s from ${p.name} (${before} on hand → ${before + delta}; ${reserved} reserved).`, `${p.name} se ${-delta} ${p.unit} ghatunga (${before} on-hand → ${before + delta}; ${reserved} reserved).`, `${p.nameHi ?? p.name} से ${-delta} ${UNIT_HI[p.unit] ?? p.unit} घटाऊँगा (${before} ऑन-हैंड → ${before + delta}; ${reserved} रिज़र्व)।`);
  return confirmation(ctx, 'adjust_stock', { productId: p.id, delta, reason, before }, summary);
}

function normaliseMethod(method: ToolArgs['method']): NonNullable<ToolArgs['method']> {
  return method ?? 'Cash';
}

function toolPayment(ctx: Ctx, tool: 'record_payment' | 'report_payment', args: ToolArgs): ToolOutcome {
  const pick = pickRetailer(ctx, tool, args, { useContext: tool === 'record_payment' });
  if (!pick.ok) return pick.outcome;
  const r = pick.retailer;
  if (!args.amount || args.amount < 1) return clarify(ctx, { tool, args: { ...args, retailer: r.name }, slot: 'amount' }, m('How much was paid?', 'Kitne rupaye diye?', 'कितने रुपये दिए?'));
  const method = normaliseMethod(args.method);
  const summary = tool === 'record_payment'
    ? m(`Record ${formatINR(args.amount)} received from ${r.name} by ${method}, as verified.`, `${r.name} se ${formatINR(args.amount)} mile (${method}), verified record karunga.`, `${r.nameHi ?? r.name} से ${formatINR(args.amount)} मिले (${method}), सत्यापित दर्ज करूँगा।`)
    : m(`Report a ${formatINR(args.amount)} payment by ${method}. The distributor must verify it before your balance changes.`, `${formatINR(args.amount)} ka payment (${method}) report karunga. Distributor verify karega tab balance badlega.`, `${formatINR(args.amount)} का भुगतान (${method}) रिपोर्ट करूँगा। डिस्ट्रीब्यूटर सत्यापित करेगा तब बैलेंस बदलेगा।`);
  return confirmation(ctx, tool, { retailerId: r.id, amount: args.amount, method, reference: args.note }, summary);
}

function toolCreateScheme(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const res = resolveProduct(args.product ?? '', state.products);
  if (res.kind === 'ambiguous') return clarify(ctx, { tool: 'create_scheme', args, slot: 'product' }, m('Which product is the offer for?', 'Offer kis product par hai?', 'ऑफ़र किस प्रोडक्ट पर है?'), res.options.map(P));
  if (res.kind === 'none') return clarify(ctx, { tool: 'create_scheme', args, slot: 'product' }, m('Which product should the offer apply to?', 'Ye offer kis product par lagana hai?', 'यह ऑफ़र किस प्रोडक्ट पर लगाना है?'), state.products.slice(0, 6).map(P));
  const p = res.value;
  if (!args.buy || !args.free) return clarify(ctx, { tool: 'create_scheme', args: { ...args, product: p.name }, slot: 'other' }, m(`Buy how many, get how many free on ${p.name}?`, `${p.name} par kitne kharidne par kitna free?`, `${p.nameHi ?? p.name} पर कितने खरीदने पर कितना मुफ़्त?`));
  const start = nowOf(ctx.deps);
  const end = new Date(start.getTime() + (args.days ?? 14) * 86_400_000);
  const input = { productId: p.id, buyQty: args.buy, freeQty: args.free, repeating: args.repeating ?? false, startsOn: toISODate(start), endsOn: toISODate(end) };
  const errors = validateScheme(input, state);
  const first = Object.values(errors)[0];
  if (first) return ok(ctx, 'error', same(first));
  const summary = m(`Create offer: buy ${input.buyQty} ${p.name}, get ${input.freeQty} free${input.repeating ? ' on every ' + input.buyQty : ''}, ${input.startsOn} to ${input.endsOn}.`, `Offer banaunga: ${p.name} ke ${input.buyQty} par ${input.freeQty} free${input.repeating ? ` (har ${input.buyQty} par)` : ''}, ${input.startsOn} se ${input.endsOn} tak.`, `ऑफ़र बनाऊँगा: ${p.nameHi ?? p.name} के ${input.buyQty} पर ${input.freeQty} मुफ़्त${input.repeating ? ` (हर ${input.buyQty} पर)` : ''}, ${input.startsOn} से ${input.endsOn} तक।`);
  return confirmation(ctx, 'create_scheme', { ...input }, summary);
}

/* ---------------------------------------------------------------- delivery */

function assignedOpen(ctx: Ctx): Order[] {
  return ordersForRole(ctx.deps.getState(), 'delivery', ctx.deps.scopeId).filter((o) => o.status === 'out_for_delivery');
}

function toolListDeliveries(ctx: Ctx): ToolOutcome {
  const state = ctx.deps.getState();
  const open = assignedOpen(ctx);
  if (!open.length) return ok(ctx, 'info', m('You have no deliveries waiting.', 'Aapki koi delivery baaki nahi hai.', 'आपकी कोई डिलीवरी बाकी नहीं है।'));
  const list = join(open.map((o) => { const r = retailerById(state, o.retailerId)!; const label = orderLabel(o); return m(`${label} ${r.name} (${r.area})`, `${label} ${r.name} (${r.area})`, `${label} ${r.nameHi ?? r.name} (${r.area})`); }), '; ');
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, orderId: open[0].id } }), 'info', join([m(`${open.length} deliver${open.length === 1 ? 'y' : 'ies'} waiting: `, `${open.length} delivery baaki hain: `, `${open.length} डिलीवरी बाकी हैं: `), list, same('.')], ''), { href: '/delivery/deliveries' });
}

function pickDeliveryOrder(ctx: Ctx, tool: ToolName, args: ToolArgs): { ok: true; order: Order } | { ok: false; outcome: ToolOutcome } {
  const state = ctx.deps.getState();
  const open = assignedOpen(ctx);
  if (!open.length) return { ok: false, outcome: ok(ctx, 'info', m('You have no deliveries waiting.', 'Aapki koi delivery baaki nahi hai.', 'आपकी कोई डिलीवरी बाकी नहीं है।')) };
  if (args.order) {
    const res = resolveOrder(args.order, state, 'delivery', undefined, ctx.deps.scopeId);
    if (res.kind === 'ok' && open.some((o) => o.id === res.value.id)) return { ok: true, order: res.value };
  }
  if (args.retailer) {
    const hits = open.filter((o) => { const r = retailerById(state, o.retailerId)!; return resolveRetailer(args.retailer!, [r]).kind === 'ok'; });
    if (hits.length === 1) return { ok: true, order: hits[0] };
    if (hits.length === 0) {
      return { ok: false, outcome: ok(ctx, 'refused', m(`I don’t see a delivery for “${args.retailer}” assigned to you.`, `“${args.retailer}” ki koi delivery aapko assign nahi hai.`, `“${args.retailer}” की कोई डिलीवरी आपको असाइन नहीं है।`)) };
    }
  }
  const draftOrder = ctx.session.delivery && open.find((o) => o.id === ctx.session.delivery!.orderId);
  if (draftOrder) return { ok: true, order: draftOrder };
  const focus = ctx.session.focus.orderId && open.find((o) => o.id === ctx.session.focus.orderId);
  if (focus && open.length === 1) return { ok: true, order: focus };
  if (open.length === 1) return { ok: true, order: open[0] };
  return { ok: false, outcome: clarify(ctx, { tool, args, slot: 'order' }, m('Which delivery do you mean?', 'Kaunsi delivery?', 'कौन सी डिलीवरी?'), open.map((o) => m(`${orderLabel(o)} ${retailerById(state, o.retailerId)?.name}`, `${orderLabel(o)} ${retailerById(state, o.retailerId)?.name}`, `${orderLabel(o)} ${retailerById(state, o.retailerId)?.nameHi ?? retailerById(state, o.retailerId)?.name}`))) };
}

function freshDelivery(order: Order): DeliveryDraft {
  return {
    orderId: order.id,
    delivered: Object.fromEntries(order.lines.map((l) => [l.productId, l.qty])),
    deliveredFree: Object.fromEntries(order.lines.map((l) => [l.productId, l.freeQty])),
    reasons: {},
    note: '',
  };
}

function describeDelivery(ctx: Ctx, d: DeliveryDraft): Msg {
  const state = ctx.deps.getState();
  const order = state.orders.find((o) => o.id === d.orderId)!;
  const parts = order.lines.map((l) => {
    const p = state.products.find((x) => x.id === l.productId)!;
    const got = d.delivered[l.productId] ?? l.qty;
    const short = l.qty - got;
    const reason = d.reasons[l.productId];
    const reasonMsg: Record<ShortfallReason, Msg> = { missing: m('missing', 'missing', 'कम'), damaged: m('damaged', 'damaged', 'टूटे'), refused: m('refused', 'refused', 'लौटाए') };
    return short > 0
      ? m(`${p.name}: ${got} of ${l.qty} delivered, ${short} ${reasonMsg[reason ?? 'missing'].en}`, `${p.name}: ${l.qty} mein se ${got} deliver, ${short} ${reasonMsg[reason ?? 'missing'].hl}`, `${p.nameHi ?? p.name}: ${l.qty} में से ${got} डिलीवर, ${short} ${reasonMsg[reason ?? 'missing'].hi}`)
      : m(`${p.name}: all ${l.qty} delivered`, `${p.name}: poore ${l.qty} deliver`, `${p.nameHi ?? p.name}: पूरे ${l.qty} डिलीवर`);
  });
  return join(parts, '; ');
}

function deliveryInput(order: Order, d: DeliveryDraft) {
  return order.lines.map((l) => {
    const delivered = d.delivered[l.productId] ?? l.qty;
    const freeDelivered = d.deliveredFree[l.productId] ?? l.freeQty;
    const short = l.qty - delivered + (l.freeQty - freeDelivered);
    return { productId: l.productId, deliveredQty: delivered, deliveredFreeQty: freeDelivered, reason: short > 0 ? d.reasons[l.productId] ?? ('missing' as ShortfallReason) : undefined };
  });
}

function proposeComplete(ctx: Ctx): ToolOutcome {
  const state = ctx.deps.getState();
  const d = ctx.session.delivery;
  const order = d && state.orders.find((o) => o.id === d.orderId);
  if (!d || !order) return ok(ctx, 'info', m('Open a delivery first.', 'Pehle koi delivery chuniye.', 'पहले कोई डिलीवरी चुनिए।'));
  const err = validateDelivery(order, deliveryInput(order, d));
  if (err) return ok(ctx, 'error', same(err));
  const preview = buildInvoice({ ...order, status: 'delivered', delivery: { lines: deliveryInput(order, d).map((l) => ({ productId: l.productId, deliveredQty: l.deliveredQty, deliveredFreeQty: l.deliveredFreeQty, shortfallQty: 0, shortfallFreeQty: 0, reason: l.reason })), note: d.note, recordedAt: nowOf(ctx.deps).toISOString(), recordedById: 'preview' } }, state.products, state.schemes);
  // Shortfalls for the preview are derived from the delivered/ordered difference.
  const lines = deliveryInput(order, d).map((l) => {
    const o = order.lines.find((x) => x.productId === l.productId)!;
    return { productId: l.productId, deliveredQty: l.deliveredQty, deliveredFreeQty: l.deliveredFreeQty, shortfallQty: o.qty - l.deliveredQty, shortfallFreeQty: o.freeQty - l.deliveredFreeQty, reason: l.reason };
  });
  const inv = buildInvoice({ ...order, status: 'delivered', delivery: { lines, note: d.note, recordedAt: nowOf(ctx.deps).toISOString(), recordedById: 'preview' } }, state.products, state.schemes);
  void preview;
  const summary = join([describeDelivery(ctx, d), inv ? m(`. The invoice will be ${formatINR(inv.total)}.`, `. Invoice ${formatINR(inv.total)} ka banega.`, `। इनवॉइस ${formatINR(inv.total)} का बनेगा।`) : same('.')], '');
  return confirmation(ctx, 'complete_delivery', { orderId: order.id }, join([m('Complete delivery? ', 'Delivery complete karun? ', 'डिलीवरी पूरी करूँ? '), summary], ''));
}

function toolDeliveryReport(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const pick = pickDeliveryOrder(ctx, 'delivery_report', args);
  if (!pick.ok) return pick.outcome;
  const order = pick.order;
  const draft0: DeliveryDraft = ctx.session.delivery?.orderId === order.id ? ctx.session.delivery : freshDelivery(order);
  // Which product?
  let line = order.lines.length === 1 ? order.lines[0] : undefined;
  if (args.product) {
    const res = resolveProduct(args.product, order.lines.map((l) => state.products.find((p) => p.id === l.productId)!));
    if (res.kind === 'ok') line = order.lines.find((l) => l.productId === res.value.id);
    else if (res.kind === 'none') return ok(ctx, 'error', m(`“${args.product}” is not on this order.`, `“${args.product}” is order mein nahi hai.`, `“${args.product}” इस ऑर्डर में नहीं है।`));
  } else if (!line && args.ordered !== undefined) {
    const same = order.lines.filter((l) => l.qty === args.ordered);
    if (same.length === 1) line = same[0];
  }
  if (!line && ctx.session.focus.productId) line = order.lines.find((l) => l.productId === ctx.session.focus.productId);
  if (!line) {
    return clarify(ctx, { tool: 'delivery_report', args, slot: 'product' }, m('Which product is this about?', 'Ye kaunse product ke baare mein hai?', 'यह कौन से प्रोडक्ट के बारे में है?'), order.lines.map((l) => P(state.products.find((p) => p.id === l.productId)!)));
  }
  const p = state.products.find((x) => x.id === line!.productId)!;
  // The original order stays authoritative; a conflicting spoken total is clarified, not trusted.
  if (args.ordered !== undefined && args.ordered !== line.qty) {
    return clarify(ctx, { tool: 'delivery_report', args: { ...args, ordered: undefined }, slot: 'other' }, m(`The order has ${line.qty} ${p.unit}s of ${p.name}, but you said ${args.ordered}. Tell me how many were delivered and how many were short.`, `Order mein ${p.name} ke ${line.qty} ${p.unit} hain, par aapne ${args.ordered} kaha. Kitne deliver hue aur kitne kam hain?`, `ऑर्डर में ${p.nameHi ?? p.name} के ${line.qty} ${UNIT_HI[p.unit] ?? p.unit} हैं, पर आपने ${args.ordered} कहा। कितने डिलीवर हुए और कितने कम हैं?`));
  }
  const reasonCounts: [ShortfallReason, number | undefined][] = [['missing', args.missing], ['damaged', args.damaged], ['refused', args.refused]];
  const shortSum = reasonCounts.reduce((s, [, n]) => s + (n ?? 0), 0);
  let delivered: number;
  if (args.delivered !== undefined) delivered = args.delivered;
  else if (shortSum > 0) delivered = line.qty - shortSum;
  else return clarify(ctx, { tool: 'delivery_report', args, slot: 'quantity' }, m(`How many ${p.unit}s of ${p.name} were delivered?`, `${p.name} ke kitne ${p.unit} deliver hue?`, `${p.nameHi ?? p.name} के कितने ${UNIT_HI[p.unit] ?? p.unit} डिलीवर हुए?`));
  if (delivered < 0 || delivered > line.qty) return ok(ctx, 'error', m(`Delivered can’t be more than the ${line.qty} ordered.`, `Deliver hue ${line.qty} se zyada nahi ho sakte.`, `डिलीवर हुए ${line.qty} से ज़्यादा नहीं हो सकते।`));
  const short = line.qty - delivered;
  if (shortSum > 0 && shortSum !== short) {
    return clarify(ctx, { tool: 'delivery_report', args, slot: 'other' }, m(`${delivered} delivered and ${shortSum} short doesn’t add up to the ${line.qty} ordered. Please repeat the numbers.`, `${delivered} deliver aur ${shortSum} kam, ${line.qty} order ke barabar nahi hai. Kripya numbers dobara batayein.`, `${delivered} डिलीवर और ${shortSum} कम, ${line.qty} ऑर्डर के बराबर नहीं है। कृपया नंबर दोबारा बताइए।`));
  }
  let reason: ShortfallReason | undefined;
  if (short > 0) {
    const spokenReason = (['missing', 'damaged', 'refused'] as const).find((r) => r === args.reason);
    reason = (reasonCounts.filter(([, n]) => (n ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0]?.[0]) ?? spokenReason ?? draft0.reasons[line.productId];
    if (!reason) {
      return clarify(ctx, { tool: 'delivery_report', args: { ...args, delivered, product: p.name }, slot: 'other' }, m(`${short} ${p.unit}${short === 1 ? '' : 's'} short — missing, damaged, or refused by the shop?`, `${short} ${p.unit} kam hain — missing, damaged ya dukaan ne wapas kiye?`, `${short} ${UNIT_HI[p.unit] ?? p.unit} कम हैं — कम, टूटे या दुकान ने लौटाए?`));
    }
  }
  const next: DeliveryDraft = {
    ...draft0,
    delivered: { ...draft0.delivered, [line.productId]: delivered },
    reasons: reason ? { ...draft0.reasons, [line.productId]: reason } : Object.fromEntries(Object.entries(draft0.reasons).filter(([k]) => k !== line!.productId)),
  };
  const nctx = withSession(ctx, { delivery: next, clarification: null, focus: { ...ctx.session.focus, orderId: order.id, productId: line.productId, retailerId: order.retailerId } });
  return proposeComplete(nctx);
}

function toolDeliveryNote(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const pick = pickDeliveryOrder(ctx, 'delivery_set_note', args);
  if (!pick.ok) return pick.outcome;
  const note = args.note?.trim();
  if (!note) return clarify(ctx, { tool: 'delivery_set_note', args, slot: 'other' }, m('What should the note say?', 'Note mein kya likhna hai?', 'नोट में क्या लिखना है?'));
  const d = ctx.session.delivery?.orderId === pick.order.id ? ctx.session.delivery : freshDelivery(pick.order);
  const nctx = withSession(ctx, { delivery: { ...d, note: note.slice(0, 240) }, clarification: null, focus: { ...ctx.session.focus, orderId: pick.order.id } });
  return ok(nctx, 'info', join([m(`Note saved to the draft: “${note}”. `, `Note draft mein likh diya: “${note}”. `, `नोट ड्राफ्ट में लिख दिया: “${note}”। `), m('Say complete when ready.', 'Taiyar hon to complete bolein.', 'तैयार हों तो कम्प्लीट बोलिए।')], ''));
}

function toolDeliveryShow(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const pick = pickDeliveryOrder(ctx, 'delivery_show', args);
  if (!pick.ok) return pick.outcome;
  const d = ctx.session.delivery?.orderId === pick.order.id ? ctx.session.delivery : freshDelivery(pick.order);
  return ok(withSession(ctx, { delivery: d, focus: { ...ctx.session.focus, orderId: pick.order.id } }), 'info', join([m(`${pick.order.id}: `, `${pick.order.id}: `, `${pick.order.id}: `), describeDelivery(ctx, d), same('.')], ''), { href: `/delivery/orders/${pick.order.id}` });
}

function toolCompleteDelivery(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const pick = pickDeliveryOrder(ctx, 'complete_delivery', args);
  if (!pick.ok) return pick.outcome;
  const d = ctx.session.delivery?.orderId === pick.order.id ? ctx.session.delivery : freshDelivery(pick.order);
  return proposeComplete(withSession(ctx, { delivery: d, focus: { ...ctx.session.focus, orderId: pick.order.id } }));
}

function toolGetDelivery(ctx: Ctx, args: ToolArgs): ToolOutcome {
  const state = ctx.deps.getState();
  const pick = pickDeliveryOrder(ctx, 'get_delivery', args);
  if (!pick.ok) return pick.outcome;
  const o = pick.order;
  const r = retailerById(state, o.retailerId)!;
  const lines = join(o.lines.map((l) => { const p = state.products.find((x) => x.id === l.productId)!; return join([Q(l.qty, p.unit), P(p), l.freeQty ? m(` (+${l.freeQty} free)`, ` (+${l.freeQty} free)`, ` (+${l.freeQty} मुफ़्त)`) : same('')], ' '); }), ', ');
  const label = orderLabel(o);
  return ok(withSession(ctx, { focus: { ...ctx.session.focus, orderId: o.id, retailerId: r.id } }), 'info', join([m(`${label} for ${r.name}, ${r.area}: `, `${label} ${r.name}, ${r.area}: `, `${label} ${r.nameHi ?? r.name}, ${r.area}: `), lines, same('.')], ''), { href: `/delivery/orders/${o.id}` });
}

/* ----------------------------------------------------------------- help etc */

function toolHelp(ctx: Ctx): ToolOutcome {
  const s = AGENTS[ctx.role].suggestions.slice(0, 3).map((x) => `“${x}”`).join(', ');
  return ok(ctx, 'info', m(`I’m your ${ctx.role} assistant. You can say, for example: ${s}.`, `Main aapka ${ctx.role} assistant hoon. Aap keh sakte hain, jaise: ${s}.`, `मैं आपका ${ctx.role} असिस्टेंट हूँ। आप कह सकते हैं, जैसे: ${s}।`));
}

export function toolNone(ctx: Ctx): ToolOutcome {
  return ok(ctx, 'clarify', m('Sorry, I didn’t understand that. Try saying it differently, or ask for help.', 'Maaf kijiye, samajh nahi aaya. Dobara thoda alag tarah se bolein, ya help bolein.', 'माफ़ कीजिए, समझ नहीं आया। दोबारा थोड़ा अलग तरह से बोलिए, या हेल्प बोलिए।'));
}

/* ------------------------------------------------------------------ public */

/**
 * Runs one tool call for the given role. Role permission is checked HERE, so a model that
 * returns a forbidden tool (or is talked into it) cannot execute it.
 */
export function runTool(role: Role, tool: ToolName, args: ToolArgs, session: AgentSession, deps: AgentDeps, lang: ReplyLang): ToolOutcome {
  const ctx: Ctx = { role, deps, session, lang };
  if (!isToolAllowed(role, tool)) return ok(ctx, 'refused', REFUSE_ROLE);
  switch (tool) {
    case 'search_products': return toolSearchProducts(ctx, args);
    case 'get_stock': return toolGetStock(ctx, args);
    case 'list_low_stock': return toolLowStock(ctx);
    case 'list_orders': return toolListOrders(ctx, args);
    case 'get_order': return toolGetOrder(ctx, args);
    case 'search_retailers': return toolSearchRetailers(ctx, args);
    case 'get_balance': return toolBalance(ctx, args);
    case 'list_invoices': return toolListInvoices(ctx, args);
    case 'list_payments': return toolListPayments(ctx, args);
    case 'list_schemes': return toolListSchemes(ctx, args);
    case 'check_scheme': return toolCheckScheme(ctx, args);
    case 'list_deliveries': return toolListDeliveries(ctx);
    case 'get_delivery': return toolGetDelivery(ctx, args);
    case 'draft_add': return toolDraftAdd(ctx, tool, args);
    case 'draft_remove': return toolDraftRemove(ctx, args);
    case 'draft_set_quantity': return toolDraftSetQty(ctx, args);
    case 'draft_set_retailer': {
      const pick = pickRetailer(ctx, tool, args, { useContext: false });
      if (!pick.ok) return pick.outcome;
      const draft: OrderDraft = { retailerId: pick.retailer.id, lines: ctx.session.draft?.retailerId === pick.retailer.id ? ctx.session.draft.lines : [] };
      const next = withSession(ctx, { draft, confirmation: null, clarification: null, focus: { ...ctx.session.focus, retailerId: pick.retailer.id } });
      return ok(next, 'info', m(`Order is now for ${pick.retailer.name}.`, `Order ab ${pick.retailer.name} ke liye hai.`, `ऑर्डर अब ${pick.retailer.nameHi ?? pick.retailer.name} के लिए है।`));
    }
    case 'draft_repeat_last': return toolRepeatLast(ctx, args);
    case 'draft_show': {
      const d = ctx.session.draft;
      if (!d?.lines.length) return ok(ctx, 'info', m('There is no draft yet.', 'Abhi koi draft nahi hai.', 'अभी कोई ड्राफ्ट नहीं है।'));
      const p = proposeSubmit(ctx);
      return p;
    }
    case 'draft_clear':
      return ok(withSession(ctx, { draft: null, confirmation: null, clarification: null }), 'cancelled', m('Draft cleared.', 'Draft hata diya.', 'ड्राफ्ट हटा दिया।'));
    case 'submit_order': return proposeSubmit(ctx);
    case 'adjust_stock': return toolAdjustStock(ctx, args);
    case 'record_payment':
    case 'report_payment': return toolPayment(ctx, tool, args);
    case 'create_scheme': return toolCreateScheme(ctx, args);
    case 'delivery_report': return toolDeliveryReport(ctx, args);
    case 'delivery_set_note': return toolDeliveryNote(ctx, args);
    case 'delivery_show': return toolDeliveryShow(ctx, args);
    case 'complete_delivery': return toolCompleteDelivery(ctx, args);
    case 'help': return toolHelp(ctx);
    case 'confirm':
    case 'cancel':
    case 'none':
      return toolNone(ctx);
  }
}

/**
 * Executes a previously confirmed mutating call via the existing validated domain functions,
 * then VERIFIES the store actually changed before reporting success.
 */
export function executeConfirmed(role: Role, session: AgentSession, deps: AgentDeps, lang: ReplyLang): ToolOutcome {
  const pending = session.confirmation!;
  const ctx: Ctx = { role, deps, session: { ...session, confirmation: null }, lang };
  const tool = pending.tool;
  if (!isToolAllowed(role, tool) || !MUTATING_TOOLS.has(tool)) return ok(ctx, 'refused', REFUSE_ROLE);
  const a = pending.args;
  const fail = (error: string): ToolOutcome => ok(ctx, 'error', join([m('That did not go through: ', 'Ye nahi ho paya: ', 'यह नहीं हो पाया: '), same(error)], ''));
  const by = actor(role);

  switch (tool) {
    case 'submit_order': {
      const draft = session.draft;
      if (!draft) return fail('The draft is gone.');
      const retailerId = String(a.retailerId);
      const r = deps.run((s) => placeOrder(s, { retailerId, cart: draft.lines, channel: role === 'salesman' ? 'salesman' : role === 'distributor' ? 'distributor' : 'retailer', placedBy: by }, nowOf(deps)));
      if (!r.ok) return fail(r.error);
      const order = deps.getState().orders.find((o) => o.id === r.id);
      if (!order || order.status !== 'placed' || order.lines.length !== draft.lines.length) return fail('The order could not be verified.');
      const total = order.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
      const next: AgentSession = { ...ctx.session, draft: null, focus: { ...ctx.session.focus, orderId: order.id } };
      return { status: 'success', session: next, recordId: order.id, href: `/${role}/orders/${order.id}`, msg: m(`Done. Order ${order.id} is placed, ${formatINR(total)}. The distributor can see it now.`, `Ho gaya. Order ${order.id} lag gaya, ${formatINR(total)}. Distributor ko ab dikh raha hai.`, `हो गया। ऑर्डर ${order.id} लग गया, ${formatINR(total)}। डिस्ट्रीब्यूटर को अब दिख रहा है।`) };
    }
    case 'adjust_stock': {
      const productId = String(a.productId);
      const delta = Number(a.delta);
      const before = deps.getState().products.find((p) => p.id === productId)?.stock ?? 0;
      const r = deps.run((s) => adjustStock(s, productId, delta, String(a.reason), by, nowOf(deps)));
      if (!r.ok) return fail(r.error);
      const p = deps.getState().products.find((x) => x.id === productId)!;
      if (p.stock !== before + delta) return fail('Stock did not change as expected.');
      return { status: 'success', session: ctx.session, recordId: p.id, href: '/distributor/inventory', msg: m(`Done. ${p.name} stock is now ${p.stock} ${p.unit}s.`, `Ho gaya. ${p.name} ka stock ab ${p.stock} ${p.unit} hai.`, `हो गया। ${p.nameHi ?? p.name} का स्टॉक अब ${p.stock} ${UNIT_HI[p.unit] ?? p.unit} है।`) };
    }
    case 'record_payment':
    case 'report_payment': {
      const retailerId = String(a.retailerId);
      const amount = Number(a.amount);
      const status = tool === 'record_payment' ? 'verified' : 'awaiting';
      const r = deps.run((s) => recordPayment(s, { retailerId, amount, method: a.method as 'UPI', reference: a.reference as string | undefined, recordedBy: by, status }, nowOf(deps)));
      if (!r.ok) return fail(r.error);
      const pay = deps.getState().payments.find((p) => p.id === r.id);
      if (!pay || pay.amount !== amount || pay.status !== status) return fail('The payment could not be verified.');
      const ret = retailerById(deps.getState(), retailerId)!;
      return { status: 'success', session: ctx.session, recordId: pay.id, href: `/${role}/payments`, msg: tool === 'record_payment' ? m(`Done. ${formatINR(amount)} from ${ret.name} is recorded as ${pay.id}.`, `Ho gaya. ${ret.name} ke ${formatINR(amount)} ${pay.id} ke naam se record ho gaye.`, `हो गया। ${ret.nameHi ?? ret.name} के ${formatINR(amount)} ${pay.id} के नाम से दर्ज हो गए।`) : m(`Reported as ${pay.id}. It counts only after the distributor verifies it.`, `${pay.id} ke naam se report ho gaya. Distributor verify karega tab hi ginega.`, `${pay.id} के नाम से रिपोर्ट हो गया। डिस्ट्रीब्यूटर सत्यापित करेगा तभी गिना जाएगा।`) };
    }
    case 'create_scheme': {
      const input = a as unknown as Parameters<typeof createScheme>[1];
      const r = deps.run((s) => createScheme(s, input));
      if (!r.ok) return fail(r.error);
      const sc = deps.getState().schemes.find((x) => x.id === r.id);
      if (!sc || sc.status !== 'active') return fail('The offer could not be verified.');
      return { status: 'success', session: ctx.session, recordId: sc.id, href: '/distributor/schemes', msg: m('Done. The offer is live; retailers can order through it now.', 'Ho gaya. Offer chalu hai; retailers ab isse order kar sakte hain.', 'हो गया। ऑफ़र चालू है; रिटेलर्स अब इससे ऑर्डर कर सकते हैं।') };
    }
    case 'complete_delivery': {
      const d = session.delivery;
      const orderId = String(a.orderId);
      const order = deps.getState().orders.find((o) => o.id === orderId);
      if (!d || !order) return fail('The delivery draft is gone.');
      const input = deliveryInput(order, d);
      const r = deps.run((s) => recordDelivery(s, orderId, input, d.note, by, PERSONAS.delivery.scopeId!, nowOf(deps)));
      if (!r.ok) return fail(r.error);
      const done = deps.getState().orders.find((o) => o.id === orderId);
      const inv = invoicesFor(deps.getState()).find((i) => i.orderId === orderId);
      if (!done || done.status !== 'delivered' || !inv) return fail('The delivery could not be verified.');
      const short = done.delivery!.lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
      return { status: 'success', session: { ...ctx.session, delivery: null }, recordId: orderId, href: `/delivery/orders/${orderId}`, msg: m(`Done. ${orderId} is delivered${short ? ' with the discrepancy recorded' : ''}. The invoice is ${formatINR(inv.total)}, based on what you delivered.`, `Ho gaya. ${orderId} deliver ho gaya${short ? ', discrepancy record ho gayi' : ''}. Invoice ${formatINR(inv.total)} ka bana, jo aapne deliver kiya uske hisaab se.`, `हो गया। ${orderId} डिलीवर हो गया${short ? ', अंतर दर्ज हो गया' : ''}। इनवॉइस ${formatINR(inv.total)} का बना, जो आपने डिलीवर किया उसके हिसाब से।`) };
    }
    default:
      return ok(ctx, 'refused', REFUSE_ROLE);
  }
}

/** Cheap check used by the engine to detect the product/number content of an utterance. */
export function utteranceHasQuantity(text: string, state: DemoState): boolean {
  return findNumbers(tokenize(text)).length > 0 && findProductMentions(text, state.products).length > 0;
}

export { canonicalUnit };
