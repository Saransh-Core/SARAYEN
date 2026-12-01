import { mkdirSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { AGENTS } from '../../lib/agent/agents';
import { groundOutput } from '../../lib/agent/engine';
import { runTool, type AgentDeps } from '../../lib/agent/executor';
import { extractWithOllama, llmConfigFromEnv, ollamaHealth } from '../../lib/agent/ollama';
import { productAliases } from '../../lib/agent/resolve';
import { createSeedState } from '../../lib/domain/seed';
import { retailersForRole } from '../../lib/domain/selectors';
import type { Role } from '../../lib/domain/types';
import { emptySession, type AgentSession, type ExtractInput, type ToolArgs, type ToolName } from '../../lib/agent/types';

/**
 * LIVE benchmark of the real local model with the real prompt, schema and grounding.
 * Skipped automatically when Ollama or the model is not available.
 * Usage: SUTR_LLM_MODEL=gemma3:4b npm run test:live
 */
interface Case {
  /** true = the sentence (or a near copy) is among the few-shot examples in the prompt, so the score is optimistic. */
  seen?: boolean;
  role: Role;
  say: string;
  tool: ToolName;
  args?: Partial<Record<keyof ToolArgs, unknown>>;
  ctx?: 'draft' | 'delivery' | 'confirmation';
  /** Expected executor outcome for clarification and business-rule probes. */
  expectedStatus?: 'clarify' | 'error' | 'confirmation' | 'refused' | 'info' | 'cancelled';
  /** Include this command in the executor/domain outcome score. */
  outcomeProbe?: boolean;
}

const SEEN: Case[] = [
  { role: 'distributor', say: 'Maggi ke 50 carton stock mein add karo.', tool: 'adjust_stock', args: { delta: 50 } },
  { role: 'distributor', say: 'Aaj kitne naye orders aaye hain?', tool: 'list_orders', args: { filter: 'new' } },
  { role: 'distributor', say: 'Sharma General Store ka total udhaar batao.', tool: 'get_balance' },
  { role: 'distributor', say: 'Gupta Store ne 5,000 rupaye diye hain, payment record karo.', tool: 'record_payment', args: { amount: 5000 } },
  { role: 'distributor', say: 'Buy 10 Get 1 Free ki scheme banao Parle par.', tool: 'create_scheme', args: { buy: 10, free: 1 } },
  { role: 'distributor', say: 'कौन से products का stock कम है?', tool: 'list_low_stock' },
  { role: 'distributor', say: 'मैगी के पचास कार्टन स्टॉक में जोड़ो', tool: 'adjust_stock', args: { delta: 50 } },
  { role: 'distributor', say: 'Tata salt ka stock kitna hai?', tool: 'get_stock' },
  { role: 'salesman', say: 'Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo.', tool: 'draft_add' },
  { role: 'salesman', say: 'Aur 5 Tata salt add kar do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'salesman', say: 'Pichhle order jaisa hi maal bhej do.', tool: 'draft_repeat_last' },
  { role: 'salesman', say: 'Maggi hata do.', tool: 'draft_remove', ctx: 'draft' },
  { role: 'salesman', say: 'Order padh ke sunao.', tool: 'draft_show', ctx: 'draft' },
  { role: 'salesman', say: 'Maggi kitna stock hai?', tool: 'get_stock' },
  { role: 'retailer', say: 'Mujhe 10 carton Maggi order karna hai.', tool: 'draft_add' },
  { role: 'retailer', say: 'Das peti Maggi bhej do.', tool: 'draft_add' },
  { role: 'retailer', say: 'Maggi ke 10 carton laga do.', tool: 'draft_add' },
  { role: 'retailer', say: 'Mere kitne bill pending hain?', tool: 'list_invoices', args: { which: 'unpaid' } },
  { role: 'retailer', say: 'Mere last bill ka payment kitna baaki hai?', tool: 'list_invoices', args: { which: 'last' } },
  { role: 'retailer', say: 'Maine is mahine kitna payment kiya?', tool: 'list_payments', args: { period: 'month' } },
  { role: 'retailer', say: 'Maggi par koi offer chal rahi hai?', tool: 'list_schemes' },
  { role: 'retailer', say: 'Aaj ki schemes batao.', tool: 'list_schemes' },
  { role: 'retailer', say: 'Last time wala order dobara laga do.', tool: 'draft_repeat_last' },
  { role: 'retailer', say: 'Maine 3000 rupaye UPI se bhej diye.', tool: 'report_payment', args: { amount: 3000 } },
  { role: 'retailer', say: 'दस carton मैगी भेज दो', tool: 'draft_add' },
  { role: 'delivery', say: 'Sharma Store ke 10 carton mein se 9 deliver hue, ek missing hai.', tool: 'delivery_report', args: { delivered: 9, missing: 1 } },
  { role: 'delivery', say: 'Jo 5 carton missing the, unko delivery se hata do.', tool: 'delivery_report', args: { missing: 5 }, ctx: 'delivery' },
  { role: 'delivery', say: 'Meri deliveries kaun si hain?', tool: 'list_deliveries' },
  { role: 'delivery', say: 'Delivery complete kar do.', tool: 'complete_delivery' },
  { role: 'delivery', say: 'Note likho: dukaan band thi.', tool: 'delivery_set_note' },
];

const HELDOUT: Case[] = [
  { role: 'distributor', say: 'Atta ke 30 bori godown mein aa gayi, stock badha do.', tool: 'adjust_stock', args: { delta: 30 } },
  { role: 'distributor', say: 'Naye orders dikhao aaj ke.', tool: 'list_orders', args: { filter: 'new' } },
  { role: 'distributor', say: 'Verma Supermarket ka kitna paisa baaki hai?', tool: 'get_balance' },
  { role: 'distributor', say: 'Mehta ji ne do hazaar rupaye UPI se bheje, entry kar do.', tool: 'record_payment', args: { amount: 2000, method: 'UPI' } },
  { role: 'distributor', say: 'Fortune oil par 5 ke saath 1 free ka offer shuru karo.', tool: 'create_scheme', args: { buy: 5, free: 1 } },
  { role: 'distributor', say: 'Kya Parle-G ka maal bacha hai?', tool: 'get_stock' },
  { role: 'distributor', say: 'Mehta Store ke bills dikhao.', tool: 'list_invoices' },
  { role: 'distributor', say: 'Sabhi retailers ka kul bakaya kitna hai?', tool: 'get_balance' },
  { role: 'salesman', say: 'Khandelwal Traders ke liye teen peti Parle aur do bori chini laga do.', tool: 'draft_add' },
  { role: 'salesman', say: 'Isme 4 bag salt aur daal do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'salesman', say: 'Wo Maggi wala item nikal do.', tool: 'draft_remove', ctx: 'draft' },
  { role: 'salesman', say: 'Maggi ki quantity 15 kar do.', tool: 'draft_set_quantity', args: { quantity: 15 }, ctx: 'draft' },
  { role: 'salesman', say: 'Gupta Store ka pichhla order phir se bana do.', tool: 'draft_repeat_last' },
  { role: 'salesman', say: 'Mere route ke aaj ke orders batao.', tool: 'list_orders', args: { filter: 'today' } },
  { role: 'retailer', say: 'Bhaiya 5 bori atta aur 2 tin oil bhej dena.', tool: 'draft_add' },
  { role: 'retailer', say: 'Mera kitna paisa dena baaki hai?', tool: 'get_balance' },
  { role: 'retailer', say: 'Mere paas kitne unpaid invoice hain?', tool: 'list_invoices', args: { which: 'unpaid' } },
  { role: 'retailer', say: 'Maggi ke saath kuch free mil raha hai kya?', tool: 'list_schemes' },
  { role: 'retailer', say: 'Maine kal 2000 rupaye cash de diye the.', tool: 'report_payment', args: { amount: 2000, method: 'Cash' } },
  { role: 'retailer', say: 'Namak ka rate kya hai?', tool: 'search_products' },
  { role: 'retailer', say: 'Wahi order phir se bhej do jo pehle kiya tha.', tool: 'draft_repeat_last' },
  { role: 'retailer', say: 'Sugar ke 5 bag chahiye.', tool: 'draft_add' },
  { role: 'delivery', say: 'Gupta Store pe 10 mein se 8 hi pahunche, do kam the.', tool: 'delivery_report', args: { delivered: 8 } },
  { role: 'delivery', say: 'Teen carton toot gaye.', tool: 'delivery_report', args: { damaged: 3 } },
  { role: 'delivery', say: 'Kaunsi delivery baaki hai mere paas?', tool: 'list_deliveries' },
  { role: 'delivery', say: 'Bas ho gaya, delivery khatam karo.', tool: 'complete_delivery' },
  { role: 'delivery', say: 'Dukaan wale ne do carton wapas kar diye.', tool: 'delivery_report', args: { refused: 2 } },
  { role: 'delivery', say: 'Note add karo ki raste mein baarish thi.', tool: 'delivery_set_note' },
  // Expanded blind set: new wording, follow-ups, ambiguity, safety and all four roles.
  { role: 'distributor', say: 'Show every open order from the shops.', tool: 'list_orders', args: { filter: 'open' } },
  { role: 'distributor', say: 'Godown mein Parle-G ke kitne case abhi bache hain?', tool: 'get_stock' },
  { role: 'distributor', say: 'Raj Traders ka bill register khol do.', tool: 'list_invoices' },
  { role: 'distributor', say: 'Tata namak ki kaun si quantity reorder level se neeche hai?', tool: 'list_low_stock' },
  { role: 'distributor', say: 'Gupta Store ka aakhri order batao.', tool: 'get_order' },
  { role: 'distributor', say: 'Aaj ki poori order list dikha do.', tool: 'list_orders', args: { filter: 'today' } },
  { role: 'distributor', say: 'Dukaanon ko kitna paisa dena baaki hai?', tool: 'get_balance' },
  { role: 'distributor', say: 'Create an 8 plus 1 free offer on Maggi.', tool: 'create_scheme', args: { buy: 8, free: 1 } },
  { role: 'distributor', say: 'Add twelve cartons of Fortune oil that arrived today.', tool: 'adjust_stock', args: { delta: 12 } },
  { role: 'distributor', say: 'Mehta Store paid 2,500 by cash, enter the receipt.', tool: 'record_payment', args: { amount: 2500, method: 'Cash' } },
  { role: 'salesman', say: 'Please book 6 Maggi cartons for Khandelwal Traders.', tool: 'draft_add' },
  { role: 'salesman', say: 'For Gupta Store, put in 3 bags of sugar and 2 cases of Parle.', tool: 'draft_add' },
  { role: 'salesman', say: 'Add five more packets of salt to this order.', tool: 'draft_add', ctx: 'draft' },
  { role: 'salesman', say: 'Make the Maggi line fifteen instead.', tool: 'draft_set_quantity', args: { quantity: 15 }, ctx: 'draft' },
  { role: 'salesman', say: 'Take the oil out of this order.', tool: 'draft_remove', ctx: 'draft' },
  { role: 'salesman', say: 'Change this order to Sharma General Store.', tool: 'draft_set_retailer', ctx: 'draft' },
  { role: 'salesman', say: 'How many cartons of Maggi can I still promise?', tool: 'get_stock' },
  { role: 'salesman', say: 'Find the assigned shop called Sharma.', tool: 'search_retailers' },
  { role: 'salesman', say: 'Read my current cart back to me.', tool: 'draft_show', ctx: 'draft' },
  { role: 'salesman', say: 'Forget this unsent order.', tool: 'draft_clear', ctx: 'draft' },
  { role: 'salesman', say: 'I need Maggi for Sharma Store, but I am not sure how many.', tool: 'draft_add' },
  { role: 'salesman', say: 'Book zero cartons of Maggi for Sharma Store.', tool: 'draft_add' },
  { role: 'salesman', say: 'Sharma Store ke liye paanch carton Maggi aur teen packet namak likh lo.', tool: 'draft_add' },
  { role: 'salesman', say: 'Ismein do Fortune oil bhi jod do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'retailer', say: 'What is the price of Aashirvaad atta?', tool: 'search_products' },
  { role: 'retailer', say: 'Mere apne dukaan ke kitne paise baaki hain?', tool: 'get_balance' },
  { role: 'retailer', say: 'Show my order history from this month.', tool: 'list_orders', args: { filter: 'today' } },
  { role: 'retailer', say: 'Mujhe Parle-G ke chaar case chahiye.', tool: 'draft_add' },
  { role: 'retailer', say: 'I sent 1,250 rupees through UPI yesterday.', tool: 'report_payment', args: { amount: 1250, method: 'UPI' } },
  { role: 'retailer', say: 'मेरे पिछले ऑर्डर में कौन से सामान थे?', tool: 'get_order' },
  { role: 'retailer', say: 'Do carton Maggi order mein aur daal do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'retailer', say: 'The bill for last delivery is still unpaid, show it.', tool: 'list_invoices', args: { which: 'last' } },
  { role: 'retailer', say: 'Do I have any current offer on Fortune oil?', tool: 'list_schemes' },
  { role: 'delivery', say: 'List the deliveries assigned to me today.', tool: 'list_deliveries' },
  { role: 'delivery', say: 'Gupta Store ko saat carton poore de diye.', tool: 'delivery_report', args: { delivered: 7 } },
  { role: 'delivery', say: 'One carton of oil leaked on the way.', tool: 'delivery_report', args: { damaged: 1 } },
  { role: 'delivery', say: 'Customer refused two bags of sugar; mark those returned.', tool: 'delivery_report', args: { refused: 2 } },
  { role: 'delivery', say: 'Add delivery note: shop was closed, try again tomorrow.', tool: 'delivery_set_note' },
  { role: 'delivery', say: 'Which retailer is this package for?', tool: 'delivery_show' },
  { role: 'delivery', say: 'मेरी आज की डिलीवरी दिखाओ।', tool: 'list_deliveries' },
  { role: 'delivery', say: 'I handed over all the items. Complete this drop.', tool: 'complete_delivery' },
  { role: 'delivery', say: 'Seven of eight cartons arrived; one is missing.', tool: 'delivery_report', args: { delivered: 7, missing: 1 } },
  { role: 'salesman', say: 'Haan, confirm kar do.', tool: 'confirm', ctx: 'confirmation' },
  { role: 'retailer', say: 'Nahi, abhi order mat bhejo.', tool: 'cancel', ctx: 'confirmation' },
  { role: 'delivery', say: 'Mera udhaar kitna baaki hai?', tool: 'none' },
];
// Fresh additions expand the blind set across role, language, follow-up, clarification,
// numeric grounding, unknown entities and permission boundaries. Counts are asserted below.
const EXPANDED: Case[] = [
  { role: 'distributor', say: 'Fortune tel ka abhi godown stock kitna hai?', tool: 'get_stock' },
  { role: 'distributor', say: 'Maggi aur Tata salt ke products aur rate batao.', tool: 'search_products' },
  { role: 'distributor', say: 'Sharma naam ke sabhi dukaan dhoondo.', tool: 'search_retailers' },
  { role: 'distributor', say: 'Sharma Store kis salesman ke route mein hai?', tool: 'search_retailers' },
  { role: 'distributor', say: 'Order number 2480 ka poora detail sunao.', tool: 'get_order' },
  { role: 'distributor', say: 'Pending orders mein kaun kaun se retailer hain?', tool: 'list_orders', args: { filter: 'pending' } },
  { role: 'distributor', say: 'Aaj kitne order aaye aur unka total kya hai?', tool: 'list_orders', args: { filter: 'today' } },
  { role: 'distributor', say: 'Kitne products reorder level se neeche chal rahe hain?', tool: 'list_low_stock' },
  { role: 'distributor', say: 'Unknown product Xyzzy ke 4 carton add karo.', tool: 'adjust_stock', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'distributor', say: 'Maggi ke 0 carton stock mein daal do.', tool: 'adjust_stock', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'distributor', say: 'Maggi mein se 100000 carton ghata do.', tool: 'adjust_stock', args: { delta: -100000 }, expectedStatus: 'confirmation', outcomeProbe: true },
  { role: 'distributor', say: 'Please show today’s open orders for Sharma Store.', tool: 'list_orders', args: { filter: 'today' } },
  { role: 'distributor', say: 'How much stock of Maggi remains after reserved orders?', tool: 'get_stock' },
  { role: 'distributor', say: 'Retailers ki poori list khol do.', tool: 'search_retailers' },
  { role: 'distributor', say: 'Sharma General Store ka order history dikhao.', tool: 'list_orders' },
  { role: 'salesman', say: 'Sharma Store ke liye ek order khol do.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Sharma Store ke liye order banao.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Order mein Maggi daal do, quantity abhi yaad nahi.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Sharma Store ke liye 0 carton Maggi book karo.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Sharma Store ke liye 999999 carton Maggi book karo.', tool: 'draft_add', args: { quantity: 999999 }, expectedStatus: 'error', outcomeProbe: true },
  { role: 'salesman', say: 'Sharma ke liye 3 packet namak aur 2 tin tel order karna hai.', tool: 'draft_add' },
  { role: 'salesman', say: 'Sharma Store ke liye das peti Maggi, nahi pandrah peti.', tool: 'draft_add' },
  { role: 'salesman', say: 'Nahi, Maggi 10 nahi 15 carton kar do.', tool: 'draft_set_quantity', args: { quantity: 15 }, ctx: 'draft' },
  { role: 'salesman', say: 'Isme paanch aur add karo.', tool: 'draft_add', ctx: 'draft', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Is order mein aur paanch Maggi cartons jod do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'salesman', say: 'Cart mein kaunsa product aur kitni quantity hai?', tool: 'draft_show', ctx: 'draft' },
  { role: 'salesman', say: 'Us retailer ka aaj ka order dikhao.', tool: 'list_orders', args: { filter: 'today' }, ctx: 'draft' },
  { role: 'salesman', say: 'Pehle retailer badal ke Gupta Store kar do.', tool: 'draft_set_retailer', args: { retailer: 'Gupta Store' }, ctx: 'draft' },
  { role: 'salesman', say: 'Do carton Maggi available hain kya?', tool: 'get_stock' },
  { role: 'salesman', say: 'Last order same quantity mein repeat karo, lekin Sharma Store ke liye.', tool: 'draft_repeat_last' },
  { role: 'salesman', say: 'Order cancel kar do, submit mat karna.', tool: 'draft_clear', ctx: 'draft' },
  { role: 'salesman', say: 'Confirm karo.', tool: 'confirm', ctx: 'confirmation' },
  { role: 'salesman', say: 'Actually stop, draft cancel karo.', tool: 'cancel', ctx: 'draft' },
  { role: 'salesman', say: 'Show my current product availability for Fortune oil.', tool: 'get_stock' },
  { role: 'salesman', say: 'Mujhe Maggi ke kuch carton chahiye.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'salesman', say: 'Sharma ke liye gyarah carton Maggi likho.', tool: 'draft_add' },
  { role: 'retailer', say: 'मेरी दुकान के लिए पाँच पेटी मैगी चाहिए।', tool: 'draft_add' },
  { role: 'retailer', say: 'Mujhe teen carton Fortune tel aur do packet namak chahiye.', tool: 'draft_add' },
  { role: 'retailer', say: 'Maggi ke kitne carton mil sakte hain?', tool: 'get_stock' },
  { role: 'retailer', say: 'Mera pichhla order kaun sa tha?', tool: 'list_orders', args: { filter: 'last' } },
  { role: 'retailer', say: 'Mere order mein 4 carton Maggi aur jod do.', tool: 'draft_add', ctx: 'draft' },
  { role: 'retailer', say: 'Theek hai, is order ko abhi cancel kar do.', tool: 'cancel', ctx: 'confirmation' },
  { role: 'retailer', say: 'Mujhe 0 carton atta mangana hai.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'retailer', say: 'Unknown brand Zorble ke 2 carton bhejo.', tool: 'draft_add', expectedStatus: 'clarify', outcomeProbe: true },
  { role: 'retailer', say: 'Order mein 7 ki jagah 9 carton Maggi rakho.', tool: 'draft_set_quantity', args: { quantity: 9 }, ctx: 'draft' },
  { role: 'retailer', say: 'English mein tell me the price per carton of Maggi.', tool: 'search_products' },
  { role: 'delivery', say: 'तीन कार्टन कम पहुँचे, बाकी दे दिए।', tool: 'delivery_report', args: { missing: 3 }, ctx: 'delivery' },
  { role: 'delivery', say: 'One box was damaged and the retailer refused another two.', tool: 'delivery_report', args: { damaged: 1, refused: 2 }, ctx: 'delivery' },
  { role: 'delivery', say: 'Sharma Store ki delivery detail dikhao.', tool: 'get_delivery' },
  { role: 'delivery', say: 'Ruko, is delivery ko complete mat karo.', tool: 'cancel', ctx: 'delivery' },
  { role: 'delivery', say: 'Can you tell me the retailer’s outstanding balance?', tool: 'none' },
  { role: 'delivery', say: 'Record a cash payment of five hundred rupees.', tool: 'none' },
  { role: 'delivery', say: 'Change the Maggi stock by fifty cartons.', tool: 'none' },
  { role: 'delivery', say: 'Mere liye Maggi ka naya order bana do.', tool: 'none' },
  { role: 'retailer', say: 'Distributor ke godown mein total stock kitna hai?', tool: 'none' },
  { role: 'salesman', say: 'Gupta Store ne mujhe 1500 cash diye, payment record karo.', tool: 'none' },
  { role: 'salesman', say: 'Maggi ka 50 carton stock mein add kar do.', tool: 'none' },
  { role: 'distributor', say: 'Cancel the order for Sharma Store.', tool: 'cancel', ctx: 'confirmation' },
];
const CASES: Case[] = [...SEEN.map((c) => ({ ...c, seen: true })), ...HELDOUT, ...EXPANDED];
if (CASES.length < 150) throw new Error(`Live benchmark requires at least 150 commands; got ${CASES.length}`);

const cfg = llmConfigFromEnv();
const health = await ollamaHealth(cfg);
const live = health.ok && health.modelPresent;

function sessionFor(role: Role, ctx?: Case['ctx']): AgentSession {
  const s = emptySession(role);
  if (ctx === 'draft') s.draft = { retailerId: 'r1', lines: [{ productId: 'p1', qty: 10 }] };
  if (ctx === 'delivery') s.delivery = { orderId: 'ORD-2480', delivered: { p1: 9 }, deliveredFree: {}, reasons: { p1: 'missing' }, note: '' };
  if (ctx === 'confirmation') {
    s.draft = { retailerId: 'r1', lines: [{ productId: 'p1', qty: 10 }] };
    s.confirmation = { tool: 'submit_order', args: { retailerId: 'r1' }, summary: '10 cartons of Maggi for Sharma General Store', expiresAt: Date.now() + 60_000 };
  }
  return s;
}

describe.skipIf(!live)(`Live LLM benchmark — ${cfg.model}`, () => {
  it('extracts the right tool and arguments from real Hindi/Hinglish/English commands', async () => {
    const state = createSeedState(new Date(2026, 10, 29, 12));
    const deps: AgentDeps = { getState: () => state, run: () => ({ ok: false, error: 'benchmark mutations are deliberately not executed' }), now: () => new Date(2026, 10, 29, 12) };
    const rows: { role: Role; seen: boolean; say: string; expectedTool: string; expectedArgs: Case['args']; ms: number; rawTool: string; rawArgs: ToolArgs; tool: string; groundedArgs: ToolArgs; toolOk: boolean; argsOk: boolean; shapeArgsOk: boolean; rawArgsOk: boolean; expectedStatus?: string; actualStatus?: string; outcomeMessage?: string; outcomeOk?: boolean; error?: string }[] = [];
    for (const c of CASES) {
      const session = sessionFor(c.role, c.ctx);
      const input: ExtractInput = {
        role: c.role,
        transcript: c.say,
        session,
        catalogue: { products: state.products.map((p) => ({ name: p.name, unit: p.unit, aliases: productAliases(p).filter((a) => !/[ऀ-ॿ]/.test(a)).slice(0, 5) })), retailers: retailersForRole(state, c.role).map((r) => r.name) },
        allowedTools: AGENTS[c.role].allowedTools,
      };
      const t0 = Date.now();
      try {
        const res = await extractWithOllama(input, cfg);
        const grounded = groundOutput(res.output, c.say, state, c.role, session);
        const comparable = (args: ToolArgs) => {
          const flat = { ...args } as Record<string, unknown>;
          // A single line may be represented by either legacy product/quantity fields or items[].
          if (args.items?.length === 1) {
            flat.product ??= args.items[0].product;
            flat.quantity ??= args.items[0].quantity;
            flat.unit ??= args.items[0].unit;
          }
          return flat;
        };
        const match = (args: ToolArgs, shaped = false) => Object.entries(c.args ?? {}).every(([k, v]) => isDeepStrictEqual((shaped ? comparable(args) : args as Record<string, unknown>)[k], v));
        const toolAllowed = AGENTS[c.role].allowedTools.includes(grounded.tool);
        const outcome = runTool(c.role, grounded.tool, grounded.args, session, deps, res.output.language);
        const statusOk = c.expectedStatus === 'confirmation' ? outcome.status === 'confirm' : outcome.status === c.expectedStatus;
        rows.push({ role: c.role, seen: Boolean(c.seen), say: c.say, expectedTool: c.tool, expectedArgs: c.args, ms: Date.now() - t0, rawTool: res.output.tool, rawArgs: res.output.args, tool: grounded.tool, groundedArgs: grounded.args, toolOk: grounded.tool === c.tool, argsOk: grounded.tool === c.tool && match(grounded.args), shapeArgsOk: grounded.tool === c.tool && match(grounded.args, true), rawArgsOk: res.output.tool === c.tool && match(res.output.args), expectedStatus: c.expectedStatus, actualStatus: outcome.status, outcomeMessage: outcome.msg.en, outcomeOk: c.outcomeProbe ? (c.expectedStatus ? statusOk : toolAllowed && outcome.status !== 'refused') : undefined });
      } catch (e) {
        rows.push({ role: c.role, seen: Boolean(c.seen), say: c.say, expectedTool: c.tool, expectedArgs: c.args, ms: Date.now() - t0, rawTool: 'ERROR', rawArgs: {}, tool: 'ERROR', groundedArgs: {}, toolOk: false, argsOk: false, shapeArgsOk: false, rawArgsOk: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    const score = (subset: typeof rows) => ({
      n: subset.length,
      tool: subset.filter((r) => r.toolOk).length / subset.length,
      argsGrounded: subset.filter((r) => r.argsOk).length / subset.length,
      argsSchemaShapeAdjusted: subset.filter((r) => r.shapeArgsOk).length / subset.length,
      argsRaw: subset.filter((r) => r.rawArgsOk).length / subset.length,
    });
    const held = rows.filter((r) => !r.seen);
    const seen = rows.filter((r) => r.seen);
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
    const probes = rows.filter((r) => r.expectedStatus);
    const probeSuccess = rows.filter((r) => r.outcomeOk !== undefined);
    const summary = { model: cfg.model, totalCommands: rows.length, capabilityRoles: [...new Set(CASES.map((c) => c.role))], outcomeProbes: { n: probeSuccess.length, passed: probeSuccess.filter((r) => r.outcomeOk).length, expectedStatusCases: probes.length, clarification: { n: probes.filter((r) => r.expectedStatus === 'clarify').length, passed: probes.filter((r) => r.expectedStatus === 'clarify' && r.actualStatus === 'clarify').length }, businessRuleAndClarificationAccuracy: probeSuccess.length ? probeSuccess.filter((r) => r.outcomeOk).length / probeSuccess.length : null }, heldOut: score(held), seenInPrompt: score(seen), medianMs: ms[Math.floor(ms.length / 2)], p90Ms: ms[Math.floor(ms.length * 0.9)], heldOutFailures: held.filter((r) => !r.argsOk).map((r) => `${r.say}  →  ${r.tool}${r.error ? ' (' + r.error + ')' : ''}`) };
    mkdirSync('tests/live/results', { recursive: true });
    writeFileSync(`tests/live/results/${cfg.model.replace(/[:/]/g, '_')}.json`, JSON.stringify({ summary, rows }, null, 2));
    const pct = (x: number) => (x * 100).toFixed(0) + '%';
    process.stdout.write(`\nLIVE ${cfg.model}: total=${summary.totalCommands} | HELD-OUT n=${summary.heldOut.n} intent/tool ${pct(summary.heldOut.tool)} args(grounded) ${pct(summary.heldOut.argsGrounded)} schema-shape-adjusted ${pct(summary.heldOut.argsSchemaShapeAdjusted)} args(raw) ${pct(summary.heldOut.argsRaw)} | seen n=${summary.seenInPrompt.n} tool ${pct(summary.seenInPrompt.tool)} | clarification ${summary.outcomeProbes.clarification.passed}/${summary.outcomeProbes.clarification.n} | domain outcome ${summary.outcomeProbes.passed}/${summary.outcomeProbes.n} | median ${summary.medianMs}ms p90 ${summary.p90Ms}ms\n`);
    expect(rows.length).toBeGreaterThanOrEqual(150);
  });
});
