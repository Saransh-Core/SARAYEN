import { retailersForRole } from '../domain/selectors';
import type { DemoState, Role } from '../domain/types';
import { AGENTS } from './agents';
import { executeConfirmed, runTool, type AgentDeps, type ToolOutcome } from './executor';
import { display, m, speech, type Msg } from './messages';
import { classifyAnswer, detectReplyLang, findNumbers, hasDevanagari, isResetPhrase, normaliseText, parseAmount, tokenize, type ReplyLang } from './nlp';
import { findProductMentions, findRetailerMentions, productAliases, resolveOrder, resolveProduct, resolveRetailer } from './resolve';
import { extractDeliveryNumbers, ruleExtract } from './rules';
import {
  MAX_TURNS,
  ProviderError,
  emptySession,
  type AgentReply,
  type AgentSession,
  type ExtractInput,
  type IntentProvider,
  type ModelOutput,
  type ToolArgs,
  type ToolName,
} from './types';

export interface EngineDeps extends AgentDeps {
  /** The AI model (e.g. local Ollama). May throw ProviderError. */
  provider: IntentProvider | null;
  /** The labelled rule parser used when the model is unavailable. */
  fallback: IntentProvider;
  /** Why there is no model right now (shown to the user as the fallback reason). */
  unavailableReason?: string;
  /** Optional stale-request guard (for example when the user switches roles mid-inference). */
  isCurrent?: () => boolean;
  /**
   * When false (the default) a spoken "yes" can never execute a change: the user must tap Confirm or type it.
   * Speech recognition mishears; this is the safe default. Opt in from Settings for hands-free use.
   */
  allowVoiceConfirm?: boolean;
  /** Optional capability subset for a persistence mode that supports fewer tools. */
  allowedTools?: readonly ToolName[];
}

export type TurnSource = 'typed' | 'voice' | 'tap';

const FAST_PATH_TOOLS = new Set<ToolName>([
  'draft_add', 'draft_remove', 'draft_set_quantity', 'draft_repeat_last', 'draft_show', 'draft_clear', 'cancel', 'help',
  'search_products', 'get_stock', 'list_low_stock', 'list_orders', 'get_order', 'search_retailers', 'get_balance',
  'list_invoices', 'list_payments', 'list_schemes', 'check_scheme', 'list_deliveries', 'get_delivery', 'delivery_show',
]);

/* --------------------------------------------------------------- grounding */

const NUMERIC_KEYS = ['quantity', 'amount', 'delta', 'buy', 'free', 'missing', 'damaged', 'refused', 'delivered', 'ordered', 'days'] as const;

function numbersIn(transcript: string): Set<number> {
  const tokens = tokenize(transcript);
  const set = new Set<number>(findNumbers(tokens).map((n) => n.value));
  const amt = parseAmount(transcript);
  if (amt) set.add(amt);
  for (const m of normaliseText(transcript).matchAll(/\d+/g)) set.add(Number(m[0]));
  return set;
}

/**
 * The model is a good reader but a careless counter ("das" → 1). Every number and name it
 * returns is cross-checked against the transcript. A value the user never said is replaced
 * by the deterministic reading, or dropped so the agent asks instead of guessing.
 */
export function groundOutput(output: ModelOutput, transcript: string, state: DemoState, role: Role, session: AgentSession): ModelOutput {
  const said = numbersIn(transcript);
  const rule = ruleExtract({ role, transcript, state, session });
  const args: ToolArgs = { ...output.args };

  for (const key of NUMERIC_KEYS) {
    const v = args[key];
    if (v === undefined) continue;
    if (!said.has(Math.abs(v))) {
      const alt = rule.args[key];
      if (alt !== undefined && said.has(Math.abs(alt))) args[key] = alt;
      else delete args[key];
    }
  }
  // Ground direction as well as magnitude. “Reduce/remove/ghata” must never become a stock add.
  if (output.tool === 'adjust_stock' && args.delta !== undefined) {
    const decreased = /\b(remove|remove stock|reduce|decrease|minus|subtract|ghata|ghatao|kam karo|kam kar)\b|घटा|घटाओ|कम करो/.test(normaliseText(transcript));
    const increased = /\b(add|increase|raise|badhao|jodo|jod do|restock)\b|जोड़ो|जोड़|बढ़ाओ|बढ़ा/.test(normaliseText(transcript));
    const negatedDirection = /\b(don't|do not|not|never)\s+(remove|reduce|decrease|subtract)\b|मत\s*(घटा|हटाओ)|नहीं\s*(घटाना|घटाओ)/.test(normaliseText(transcript));
    if (!negatedDirection && decreased !== increased && Math.abs(args.delta) > 0) {
      const signed = decreased ? -Math.abs(args.delta) : Math.abs(args.delta);
      if (numbersIn(transcript).has(Math.abs(signed))) args.delta = signed;
    } else if (rule.tool === 'adjust_stock' && rule.args.delta !== undefined
      && Math.abs(args.delta) === Math.abs(rule.args.delta) && Math.sign(args.delta) !== Math.sign(rule.args.delta)) {
      args.delta = rule.args.delta;
    }
  }
  if (args.items) {
    const ruleItems = rule.args.items ?? [];
    args.items = args.items.map((it) => {
      let quantity = it.quantity;
      if (quantity !== undefined && !said.has(quantity)) {
        const res = resolveProduct(it.product, state.products);
        const alt = res.kind === 'ok' ? ruleItems.find((r) => resolveProduct(r.product, state.products).kind === 'ok' && (resolveProduct(r.product, state.products) as { value: { id: string } }).value.id === res.value.id)?.quantity : undefined;
        quantity = alt !== undefined && said.has(alt) ? alt : undefined;
      }
      return { ...it, quantity };
    });
    // A model-invented product that was never spoken must not reach the draft.
    const mentioned = findProductMentions(transcript, state.products).map((x) => x.product.id);
    args.items = args.items.filter((it) => {
      const res = resolveProduct(it.product, state.products);
      return res.kind !== 'ok' || mentioned.includes(res.value.id) || (session.focus.productId === res.value.id && /\b(aur|iska|isko|uska|wahi|same|it|that)\b|इसका|उसका|वही/.test(normaliseText(transcript)));
    });
    if (!args.items.length) delete args.items;
  }
  if (args.product) {
    const res = resolveProduct(args.product, state.products);
    const mentioned = findProductMentions(transcript, state.products).map((x) => x.product.id);
    if (res.kind === 'ok' && !mentioned.includes(res.value.id) && session.focus.productId !== res.value.id) delete args.product;
  }
  if (args.retailer && role !== 'retailer') {
    const hits = findRetailerMentions(transcript, state.retailers).map((r) => r.id);
    const res = resolveRetailer(args.retailer, state.retailers);
    if (res.kind === 'ok' && !hits.includes(res.value.id) && session.focus.retailerId !== res.value.id && session.draft?.retailerId !== res.value.id) delete args.retailer;
  }
  return { ...output, args };
}

/**
 * Small local models sometimes choose the right tool but omit its payload (or put numbers in
 * unrelated slots). When the deterministic parser independently agrees on the tool, use its
 * parsed fields as the grounded source of truth and keep model fields only where the parser has
 * no reading. This turns an empty order into an explicit, reviewable draft instead of a vague
 * clarification, without letting the model invent entities or quantities.
 */
export function completeWithRuleArgs(output: ModelOutput, transcript: string, state: DemoState, role: Role, session: AgentSession): ModelOutput {
  const rule = ruleExtract({ role, transcript, state, session });
  if (rule.tool !== output.tool) return output;
  return { ...output, args: { ...output.args, ...rule.args } };
}

/* ------------------------------------------------------- clarification fill */

interface Filled {
  tool: ToolName;
  args: ToolArgs;
}

function fillClarification(role: Role, session: AgentSession, text: string, state: DemoState): Filled | null {
  const c = session.clarification;
  if (!c) return null;
  const args: ToolArgs = JSON.parse(JSON.stringify(c.args)) as ToolArgs;
  const nums = findNumbers(tokenize(text));
  const idx = c.itemIndex ?? 0;
  const setItem = (patch: Partial<NonNullable<ToolArgs['items']>[number]>) => {
    if (args.items) args.items = args.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
  };
  switch (c.slot) {
    case 'retailer': {
      const pool = role === 'retailer' ? state.retailers : state.retailers;
      const res = resolveRetailer(text, pool);
      if (res.kind !== 'ok') return null;
      args.retailer = res.value.name;
      return { tool: c.tool, args };
    }
    case 'product': {
      const options = c.options?.length ? state.products.filter((p) => c.options!.some((o) => o === p.name || o === (p.nameHi ?? ''))) : state.products;
      const res = resolveProduct(text, options.length ? options : state.products);
      if (res.kind !== 'ok') return null;
      if (args.items) setItem({ product: res.value.name, ...(nums[0] && !args.items[idx]?.quantity ? { quantity: nums[0].value } : {}) });
      else {
        args.product = res.value.name;
        if (nums[0] && args.quantity === undefined) args.quantity = nums[0].value;
      }
      return { tool: c.tool, args };
    }
    case 'quantity': {
      if (!nums.length) return null;
      if (args.items) setItem({ quantity: nums[0].value });
      else if (c.tool === 'adjust_stock') args.delta = nums[0].value;
      else if (c.tool === 'delivery_report') args.delivered = nums[0].value;
      else args.quantity = nums[0].value;
      return { tool: c.tool, args };
    }
    case 'unit': {
      if (args.items) setItem({ unit: undefined, ...(nums[0] ? { quantity: nums[0].value } : {}) });
      else {
        args.unit = undefined;
        if (nums[0]) {
          if (c.tool === 'adjust_stock') args.delta = nums[0].value;
          else args.quantity = nums[0].value;
        }
      }
      return nums.length || /carton|bag|tin|case|peti|bori|कार्टन|बोरी|टिन|केस|पेटी/.test(text.toLowerCase()) ? { tool: c.tool, args } : null;
    }
    case 'amount': {
      const a = parseAmount(text);
      if (!a) return null;
      args.amount = a;
      return { tool: c.tool, args };
    }
    case 'order': {
      const hit = resolveOrder(text, state, role);
      if (hit.kind === 'ok') {
        args.order = hit.value.id;
        return { tool: c.tool, args };
      }
      const r = resolveRetailer(text, state.retailers);
      if (r.kind === 'ok') {
        args.retailer = r.value.name;
        return { tool: c.tool, args };
      }
      return null;
    }
    case 'other': {
      if (c.tool === 'delivery_report') {
        const n = extractDeliveryNumbers(text);
        const lowered = normaliseText(text);
        if (Object.values(n).some((v) => v !== undefined)) {
          delete args.ordered;
          return { tool: c.tool, args: { ...args, ...Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined)) } };
        }
        if (/missing|kam|गायब|कम|gayab/.test(lowered)) return { tool: c.tool, args: { ...args, reason: 'missing' } };
        if (/damage|toot|tut|टूट|खराब|kharab|broken/.test(lowered)) return { tool: c.tool, args: { ...args, reason: 'damaged' } };
        if (/refus|wapas|vapas|लौटा|वापस|mana|मना|return/.test(lowered)) return { tool: c.tool, args: { ...args, reason: 'refused' } };
        return null;
      }
      if (c.tool === 'create_scheme') {
        const mt = normaliseText(text).match(/buy\s*(\d+)\s*get\s*(\d+)/);
        if (mt) return { tool: c.tool, args: { ...args, buy: Number(mt[1]), free: Number(mt[2]) } };
        if (nums.length >= 2) return { tool: c.tool, args: { ...args, buy: nums[0].value, free: nums[1].value } };
        return null;
      }
      if (c.tool === 'delivery_set_note') return text.trim() ? { tool: c.tool, args: { ...args, note: text.trim() } } : null;
      return null;
    }
  }
}

/* ------------------------------------------------------------------ the turn */

function catalogueFor(role: Role, state: DemoState, scopeId?: string): ExtractInput['catalogue'] {
  return {
    products: state.products.map((p) => ({ name: p.name, unit: p.unit, aliases: productAliases(p).filter((a) => !hasDevanagari(a) && a !== p.name.toLowerCase()).slice(0, 5) })),
    retailers: retailersForRole(state, role, scopeId).map((r) => r.name),
  };
}

interface ReplyMeta {
  provider: string;
  usedFallback: boolean;
  fallbackReason?: string;
  startedAt: number;
  inferenceMs: number;
  fallbackMs: number;
  toolMs: number;
}

function reply(role: Role, session: AgentSession, outcome: ToolOutcome, lang: ReplyLang, tool: ToolName, meta: ReplyMeta, transcript: string, now: number): AgentReply {
  const text = display(outcome.msg, lang);
  const turns = [...session.turns, { at: now, user: transcript, agent: text, tool }].slice(-MAX_TURNS);
  return {
    status: outcome.status,
    text,
    speech: speech(outcome.msg, lang),
    lang,
    tool,
    provider: meta.provider,
    usedFallback: meta.usedFallback,
    fallbackReason: meta.fallbackReason,
    href: outcome.href,
    recordId: outcome.recordId,
    timings: {
      inferenceMs: Math.round(meta.inferenceMs),
      fallbackMs: Math.round(meta.fallbackMs),
      toolMs: Math.round(meta.toolMs),
      engineMs: Math.round(performance.now() - meta.startedAt),
    },
    session: { ...outcome.session, lastLang: lang, turns },
  };
}

/**
 * One conversational turn:
 *   transcript → (answer to a pending confirmation / clarification) or
 *   intent extraction (AI model, else labelled fallback) → grounding → permission check →
 *   entity resolution → confirmation if it changes records → domain function → verification → reply.
 */
export async function runTurn(role: Role, transcript: string, session: AgentSession, deps: EngineDeps, source: TurnSource = 'typed'): Promise<AgentReply> {
  const startedAt = performance.now();
  const now = (deps.now?.() ?? new Date()).getTime();
  const text = transcript.trim();
  const lang = detectReplyLang(text || ' ', session.lastLang);
  const meta: ReplyMeta = { provider: 'engine', usedFallback: false, startedAt, inferenceMs: 0, fallbackMs: 0, toolMs: 0 };
  let s: AgentSession = { ...session, lastLang: lang };

  if (!text) {
    const msg = m('I did not catch anything. Please try again.', 'Kuch sunai nahi diya. Dobara bolein.', 'कुछ सुनाई नहीं दिया। दोबारा बोलिए।');
    return reply(role, s, { status: 'clarify', msg, session: s }, lang, 'none', meta, text, now);
  }

  // Confirmations expire.
  let expired = false;
  if (s.confirmation && now > s.confirmation.expiresAt) {
    s = { ...s, confirmation: null };
    expired = true;
  }

  // "New task" resets the working context.
  if (isResetPhrase(text)) {
    s = { ...s, draft: null, delivery: null, clarification: null, confirmation: null, focus: {} };
    if (!findProductMentions(text, deps.getState().products).length) {
      const msg = m('Okay, starting fresh. What would you like to do?', 'Theek hai, naye sire se shuru karte hain. Kya karna hai?', 'ठीक है, नए सिरे से शुरू करते हैं। क्या करना है?');
      return reply(role, s, { status: 'info', msg, session: s }, lang, 'none', meta, text, now);
    }
  }

  // Answer to a pending confirmation — decided deterministically, never by the model.
  if (s.confirmation) {
    // A sentence that carries content (a product, a shop or a number) is an instruction, not an answer:
    // "Maggi 20 kar do" must edit the draft, never confirm it.
    const st = deps.getState();
    const bare = !findNumbers(tokenize(text).filter((t) => t !== 'do' && t !== 'ek' && t !== 'दो' && t !== 'एक')).length && !findProductMentions(text, st.products).length && !findRetailerMentions(text, st.retailers).length;
    const ans = bare ? classifyAnswer(text) : null;
    if (ans === 'yes') {
      if (source === 'voice' && !deps.allowVoiceConfirm) {
        const msg = m('I heard “yes.” Review the order and tap Confirm; speech recognition alone will not place it.', '“Haan” suna. Order dekh kar Confirm dabayein; sirf voice se order place nahi hoga.', '“हाँ” सुना। ऑर्डर देखकर Confirm दबाएँ; सिर्फ़ आवाज़ से ऑर्डर नहीं लगेगा।');
        const out: ToolOutcome = { status: 'confirm', msg, session: s };
        return reply(role, s, out, lang, s.confirmation.tool, meta, text, now);
      }
      const t0 = performance.now();
      const out = executeConfirmed(role, s, deps, lang);
      meta.toolMs = performance.now() - t0;
      return reply(role, s, out, lang, s.confirmation.tool, meta, text, now);
    }
    if (ans === 'no') {
      const keep = s.confirmation.tool === 'submit_order' ? m(' I have kept the draft; tell me what to change.', ' Draft rakha hai; batayein kya badalna hai.', ' ड्राफ्ट रखा है; बताइए क्या बदलना है।') : m('', '', '');
      const msg = m('Okay, cancelled.', 'Theek hai, cancel kar diya.', 'ठीक है, रद्द कर दिया।');
      const next: AgentSession = { ...s, confirmation: null };
      return reply(role, next, { status: 'cancelled', msg: { en: msg.en + keep.en, hl: msg.hl + keep.hl, hi: msg.hi + keep.hi }, session: next }, lang, 'cancel', meta, text, now);
    }
    // Not a yes/no: a new instruction replaces the old question.
  }

  // Answer to a pending clarification.
  if (s.clarification) {
    const filled = fillClarification(role, s, text, deps.getState());
    if (filled) {
      const base: AgentSession = { ...s, clarification: null, confirmation: null };
      const t0 = performance.now();
      const out = runTool(role, filled.tool, filled.args, base, deps, lang);
      meta.provider = 'context';
      meta.toolMs = performance.now() - t0;
      return reply(role, base, out, lang, filled.tool, meta, text, now);
    }
  }

  // Intent extraction.
  const state = deps.getState();
  const allowed = deps.allowedTools ?? AGENTS[role].allowedTools;
  const extractInput: ExtractInput = { role, transcript: text, session: s, catalogue: catalogueFor(role, state, deps.scopeId), allowedTools: allowed };
  const deterministicStarted = performance.now();
  const deterministic = ruleExtract({ role, transcript: text, state, session: s });
  const useFastPath = deterministic.confidence >= 0.7 && FAST_PATH_TOOLS.has(deterministic.tool) && allowed.includes(deterministic.tool);
  let output: ModelOutput;
  const deterministicRoleViolation = deterministic.confidence >= 0.9 && !AGENTS[role].allowedTools.includes(deterministic.tool);
  const deterministicWorkspaceGap = Boolean(deps.allowedTools) && deterministic.confidence >= 0.7 && !allowed.includes(deterministic.tool);
  if (deterministicRoleViolation || deterministicWorkspaceGap) {
    // Do not let the model reinterpret a clearly forbidden payment, inventory or order mutation
    // as a different role-allowed action. The executor still supplies the authoritative refusal.
    output = deterministic;
    meta.provider = 'rules (role guard)';
    meta.fallbackMs = performance.now() - deterministicStarted;
  } else if (useFastPath) {
    output = deterministic;
    meta.provider = 'rules (fast path)';
    meta.fallbackMs = performance.now() - deterministicStarted;
  } else if (deps.provider) {
    const inferenceStarted = performance.now();
    try {
      const res = await deps.provider.extract(extractInput);
      output = res.output;
      meta.provider = res.provider;
      meta.inferenceMs = res.latencyMs ?? performance.now() - inferenceStarted;
    } catch (e) {
      meta.inferenceMs = performance.now() - inferenceStarted;
      const reason = e instanceof ProviderError ? e.message : 'The AI model failed.';
      const fallbackStarted = performance.now();
      const res = await deps.fallback.extract(extractInput);
      meta.fallbackMs = performance.now() - fallbackStarted;
      output = res.output;
      meta.provider = 'rules (fallback)';
      meta.usedFallback = true;
      meta.fallbackReason = reason;
    }
  } else {
    const fallbackStarted = performance.now();
    const res = await deps.fallback.extract(extractInput);
    meta.fallbackMs = performance.now() - fallbackStarted;
    output = res.output;
    meta.provider = 'rules (fallback)';
    meta.usedFallback = true;
    meta.fallbackReason = deps.unavailableReason ?? 'No AI model is configured.';
  }
  if (deps.isCurrent && !deps.isCurrent()) {
    const msg = m('That request was canceled because the active role changed. No action was taken.', 'Role badal gaya, isliye request rok di. Koi action nahi hua.', 'Role बदल गया, इसलिए request रोक दी। कोई action नहीं हुआ।');
    const out: ToolOutcome = { status: 'cancelled', msg, session: emptySession(role) };
    return reply(role, out.session, out, lang, 'none', meta, text, now);
  }
  output = completeWithRuleArgs(output, text, state, role, s);
  output = groundOutput(output, text, state, role, s);

  const base: AgentSession = { ...s, clarification: null, confirmation: null };
  const replyLang = output.language && /[ऀ-ॿ]/.test(text) ? 'hi' : lang;
  let outcome: ToolOutcome;
  const tool = output.tool;
  const toolStarted = performance.now();
  if (!allowed.includes(tool)) {
    outcome = { status: 'refused', session: base, msg: m(
      'That voice action is not connected to this workspace yet. I have not changed any records.',
      'Yeh voice action abhi is workspace se connected nahi hai. Koi record nahi badla.',
      'यह voice action अभी इस workspace से जुड़ा नहीं है। कोई रिकॉर्ड नहीं बदला।',
    ) };
  } else if (tool === 'confirm') {
    outcome = base.draft?.lines.length ? runTool(role, 'submit_order', {}, base, deps, replyLang) : runTool(role, 'none', {}, base, deps, replyLang);
    if (!base.draft?.lines.length) outcome = { ...outcome, msg: m('There is nothing waiting for confirmation.', 'Confirm karne ke liye abhi kuch nahi hai.', 'कन्फर्म करने के लिए अभी कुछ नहीं है।'), status: 'info' };
  } else if (tool === 'cancel') {
    outcome = { status: 'cancelled', session: base, msg: m('Okay.', 'Theek hai.', 'ठीक है।') };
  } else {
    outcome = runTool(role, tool, output.args, base, deps, replyLang);
  }
  meta.toolMs = performance.now() - toolStarted;
  if (expired && outcome.status !== 'confirm') {
    const note: Msg = m('The earlier confirmation expired. ', 'Pichhla confirmation expire ho gaya. ', 'पिछला कन्फर्मेशन समाप्त हो गया। ');
    outcome = { ...outcome, msg: { en: note.en + outcome.msg.en, hl: note.hl + outcome.msg.hl, hi: note.hi + outcome.msg.hi } };
  }
  return reply(role, base, outcome, replyLang, tool, meta, text, now);
}
