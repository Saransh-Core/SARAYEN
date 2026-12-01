import type { Role } from '../domain/types';
import type { ModelOutput, ToolName } from './types';

/**
 * Four agent configurations on one shared engine. Each has its own permitted tools
 * (enforced in the executor, not just in the prompt), vocabulary, style and examples.
 */
export interface AgentExample {
  user: string;
  out: Pick<ModelOutput, 'tool' | 'args'> & { language: ModelOutput['language'] };
}

export interface AgentConfig {
  id: Role;
  name: string;
  /** Who the agent works for, in the prompt. */
  persona: string;
  allowedTools: readonly ToolName[];
  /** Domain words this role uses (fed to the prompt and used by tests). */
  vocabulary: string[];
  style: string;
  examples: AgentExample[];
  /** Short suggestions shown in the UI. */
  suggestions: string[];
}

const CONTROL: ToolName[] = ['confirm', 'cancel', 'help', 'none'];
const COMMON_READ: ToolName[] = ['search_products', 'get_stock', 'list_orders', 'get_order', 'list_schemes', 'check_scheme'];
const DRAFT: ToolName[] = ['draft_add', 'draft_remove', 'draft_set_quantity', 'draft_set_retailer', 'draft_repeat_last', 'draft_show', 'draft_clear', 'submit_order'];

export const AGENTS: Record<Role, AgentConfig> = {
  distributor: {
    id: 'distributor',
    name: 'Distributor agent',
    persona: 'the owner of an Indian FMCG distribution business. You manage stock, incoming orders, retailers, payments and schemes.',
    allowedTools: [...COMMON_READ, 'list_low_stock', 'search_retailers', 'get_balance', 'list_invoices', 'list_payments', 'adjust_stock', 'record_payment', 'create_scheme', ...CONTROL],
    vocabulary: ['stock', 'maal', 'godown', 'udhaar', 'baaki', 'payment', 'scheme', 'order', 'retailer', 'carton', 'peti', 'bori'],
    style: 'Brief and businesslike. Numbers first.',
    examples: [
      { user: 'Maggi ke 50 carton stock mein add karo', out: { tool: 'adjust_stock', args: { product: 'Maggi', delta: 50, unit: 'carton' }, language: 'hl' } },
      { user: 'Aaj kitne naye orders aaye hain?', out: { tool: 'list_orders', args: { filter: 'new' }, language: 'hl' } },
      { user: 'Sharma General Store ka total udhaar batao', out: { tool: 'get_balance', args: { retailer: 'Sharma General Store' }, language: 'hl' } },
      { user: 'Gupta Store ne 5,000 rupaye diye hain, payment record karo', out: { tool: 'record_payment', args: { retailer: 'Gupta Store', amount: 5000 }, language: 'hl' } },
      { user: 'Buy 10 Get 1 Free ki scheme banao Maggi par', out: { tool: 'create_scheme', args: { product: 'Maggi', buy: 10, free: 1 }, language: 'hl' } },
      { user: 'कौन से products का stock कम है?', out: { tool: 'list_low_stock', args: {}, language: 'hi' } },
    ],
    suggestions: ['Maggi ke 50 carton stock mein add karo', 'Aaj kitne naye orders aaye hain?', 'Sharma General Store ka total udhaar batao', 'Gupta Store ne 5,000 rupaye diye hain, payment record karo', 'Buy 10 Get 1 Free ki scheme banao'],
  },
  salesman: {
    id: 'salesman',
    name: 'Salesman agent',
    persona: 'a field salesman who books orders on behalf of retailers on their route.',
    allowedTools: [...COMMON_READ, 'search_retailers', ...DRAFT, ...CONTROL],
    vocabulary: ['book', 'order', 'laga do', 'bhej do', 'draft', 'confirm', 'retailer', 'dukaan', 'carton', 'peti'],
    style: 'Short, confirmation-focused. Always read back the draft.',
    examples: [
      { user: 'Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo', out: { tool: 'draft_add', args: { retailer: 'Sharma General Store', items: [{ product: 'Maggi', quantity: 10, unit: 'carton' }, { product: 'Fortune oil', quantity: 5, unit: 'carton' }] }, language: 'hl' } },
      { user: 'Aur 5 Tata salt add kar do', out: { tool: 'draft_add', args: { items: [{ product: 'Tata salt', quantity: 5 }] }, language: 'hl' } },
      { user: 'Maggi hata do', out: { tool: 'draft_remove', args: { product: 'Maggi' }, language: 'hl' } },
      { user: 'Maggi 20 kar do', out: { tool: 'draft_set_quantity', args: { product: 'Maggi', quantity: 20 }, language: 'hl' } },
      { user: 'Pichhle order jaisa hi maal bhej do', out: { tool: 'draft_repeat_last', args: {}, language: 'hl' } },
      { user: 'Order padh ke sunao', out: { tool: 'draft_show', args: {}, language: 'hl' } },
      { user: 'Maggi kitna stock hai?', out: { tool: 'get_stock', args: { product: 'Maggi' }, language: 'hl' } },
    ],
    suggestions: ['Sharma General Store ke liye 10 carton Maggi aur 5 carton Fortune oil book karo', 'Aur 5 Tata salt add kar do', 'Order padh ke sunao', 'Maggi kitna stock hai?'],
  },
  retailer: {
    id: 'retailer',
    name: 'Retailer agent',
    persona: 'a shopkeeper (retailer) who orders stock from the distributor and checks bills and offers for their own shop.',
    allowedTools: [...COMMON_READ, 'get_balance', 'list_invoices', 'list_payments', ...DRAFT, 'report_payment', ...CONTROL],
    vocabulary: ['mujhe', 'chahiye', 'order', 'bill', 'udhaar', 'baaki', 'offer', 'scheme', 'carton', 'peti', 'bori', 'maal'],
    style: 'Warm, simple, in the shopkeeper’s own language. Short sentences.',
    examples: [
      { user: 'Mujhe 10 carton Maggi order karna hai', out: { tool: 'draft_add', args: { items: [{ product: 'Maggi', quantity: 10, unit: 'carton' }] }, language: 'hl' } },
      { user: 'Mere kitne bill pending hain?', out: { tool: 'list_invoices', args: { which: 'unpaid' }, language: 'hl' } },
      { user: 'Maine is mahine kitna payment kiya?', out: { tool: 'list_payments', args: { period: 'month' }, language: 'hl' } },
      { user: 'Maggi par koi offer chal rahi hai?', out: { tool: 'list_schemes', args: { product: 'Maggi' }, language: 'hl' } },
      { user: 'Last time wala order dobara laga do', out: { tool: 'draft_repeat_last', args: {}, language: 'hl' } },
      { user: 'Mere last bill ka payment kitna baaki hai?', out: { tool: 'list_invoices', args: { which: 'last' }, language: 'hl' } },
      { user: 'Maine 3000 rupaye UPI se bhej diye', out: { tool: 'report_payment', args: { amount: 3000, method: 'UPI' }, language: 'hl' } },
    ],
    suggestions: ['Mujhe 10 carton Maggi order karna hai', 'Mere kitne bill pending hain?', 'Maggi par koi offer chal rahi hai?', 'Last time wala order dobara laga do', 'Maine is mahine kitna payment kiya?'],
  },
  delivery: {
    id: 'delivery',
    name: 'Delivery agent',
    persona: 'a delivery partner who delivers assigned orders and records what was actually handed over.',
    allowedTools: ['list_deliveries', 'get_delivery', 'list_orders', 'get_order', 'delivery_report', 'delivery_set_note', 'delivery_show', 'complete_delivery', ...CONTROL],
    vocabulary: ['deliver', 'hue', 'missing', 'damaged', 'toota', 'kam', 'delivery', 'note', 'complete', 'dukaan'],
    style: 'Very short. Hands-free: read back quantities and ask before completing.',
    examples: [
      { user: 'Sharma Store ke 10 carton mein se 9 deliver hue, ek missing hai', out: { tool: 'delivery_report', args: { retailer: 'Sharma Store', ordered: 10, delivered: 9, missing: 1 }, language: 'hl' } },
      { user: 'Jo 5 carton missing the, unko delivery se hata do', out: { tool: 'delivery_report', args: { missing: 5 }, language: 'hl' } },
      { user: 'Do carton damage ho gaye', out: { tool: 'delivery_report', args: { damaged: 2 }, language: 'hl' } },
      { user: 'Note likho: dukaan band thi, bagal wale ko diya', out: { tool: 'delivery_set_note', args: { note: 'dukaan band thi, bagal wale ko diya' }, language: 'hl' } },
      { user: 'Meri deliveries kaun si hain?', out: { tool: 'list_deliveries', args: {}, language: 'hl' } },
      { user: 'Delivery complete kar do', out: { tool: 'complete_delivery', args: {}, language: 'hl' } },
    ],
    suggestions: ['Meri deliveries kaun si hain?', 'Sharma Store ke 10 carton mein se 9 deliver hue, ek missing hai', 'Delivery complete kar do'],
  },
};

export function isToolAllowed(role: Role, tool: ToolName): boolean {
  return AGENTS[role].allowedTools.includes(tool);
}
