import { z } from 'zod';
import type { Role, ShortfallReason } from '../domain/types';
import type { ReplyLang } from './nlp';

/* ------------------------------------------------------------------ tools */

export const TOOL_NAMES = [
  // read-only
  'search_products', 'get_stock', 'list_low_stock', 'list_orders', 'get_order', 'search_retailers',
  'get_balance', 'list_invoices', 'list_payments', 'list_schemes', 'check_scheme',
  'list_deliveries', 'get_delivery',
  // draft editing (nothing is saved)
  'draft_add', 'draft_remove', 'draft_set_quantity', 'draft_set_retailer', 'draft_repeat_last', 'draft_show', 'draft_clear',
  'delivery_report', 'delivery_set_note', 'delivery_show',
  // changes records — always confirmed first
  'submit_order', 'adjust_stock', 'record_payment', 'report_payment', 'create_scheme', 'complete_delivery',
  // control
  'confirm', 'cancel', 'help', 'none',
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

/** Tools that change business records. Each needs an explicit spoken or tapped confirmation. */
export const MUTATING_TOOLS: ReadonlySet<ToolName> = new Set<ToolName>([
  'submit_order', 'adjust_stock', 'record_payment', 'report_payment', 'create_scheme', 'complete_delivery',
]);

/* ------------------------------------------------------------- tool args */

const num = z.number().int().min(0).max(10_000_000);

/**
 * The model fills RAW spoken values (names, numbers). It never supplies database ids:
 * resolution to real records happens in lib/agent/resolve.ts.
 */
export const ItemSchema = z.object({
  product: z.string().max(80),
  quantity: num.optional(),
  unit: z.string().max(20).optional(),
});

export const ArgsSchema = z
  .object({
    query: z.string().max(80),
    product: z.string().max(80),
    quantity: num,
    unit: z.string().max(20),
    items: z.array(ItemSchema).max(8),
    retailer: z.string().max(80),
    order: z.string().max(40),
    filter: z.enum(['new', 'pending', 'today', 'open', 'delivered', 'all', 'last']),
    which: z.enum(['last', 'all', 'unpaid']),
    period: z.enum(['month', 'all', 'today']),
    amount: num,
    method: z.enum(['UPI', 'Cash', 'Cheque', 'Bank transfer']),
    reason: z.string().max(120),
    note: z.string().max(240),
    ordered: num,
    delivered: num,
    missing: num,
    damaged: num,
    refused: num,
    buy: num,
    free: num,
    repeating: z.boolean(),
    days: num,
    /** Signed stock change for adjust_stock (negative removes). */
    delta: z.number().int().min(-100000).max(100000),
  })
  .partial();

export type ToolArgs = z.infer<typeof ArgsSchema>;

export const ModelOutputSchema = z.object({
  tool: z.enum(TOOL_NAMES),
  args: ArgsSchema.default({}),
  language: z.enum(['en', 'hi', 'hl']).default('en'),
  confidence: z.number().min(0).max(1).default(0.5),
});

export type ModelOutput = z.infer<typeof ModelOutputSchema>;

/** The JSON Schema handed to the LLM for constrained decoding, limited to the role's tools. */
export function modelOutputJsonSchema(allowed: readonly ToolName[]): Record<string, unknown> {
  const full = z.toJSONSchema(ModelOutputSchema, { io: 'input' }) as { properties: Record<string, unknown> } & Record<string, unknown>;
  full.properties = { ...full.properties, tool: { type: 'string', enum: [...allowed] } };
  delete (full as Record<string, unknown>).$schema;
  return full;
}

/* ---------------------------------------------------------------- session */

export interface DraftLine {
  productId: string;
  qty: number;
}

export interface OrderDraft {
  retailerId?: string;
  lines: DraftLine[];
}

export interface DeliveryDraft {
  orderId: string;
  /** productId → delivered paid units. */
  delivered: Record<string, number>;
  /** productId → delivered free units. */
  deliveredFree: Record<string, number>;
  reasons: Record<string, ShortfallReason>;
  note: string;
}

export interface Clarification {
  /** The call we are trying to complete. */
  tool: ToolName;
  args: ToolArgs;
  slot: 'retailer' | 'product' | 'quantity' | 'unit' | 'order' | 'amount' | 'other';
  /** Which item of a multi-item call the question is about. */
  itemIndex?: number;
  question: string;
  options?: string[];
}

export interface PendingConfirmation {
  tool: ToolName;
  /** Resolved, validated arguments — what will actually run. */
  args: ResolvedArgs;
  summary: string;
  expiresAt: number;
}

export type ResolvedArgs = Record<string, unknown>;

export interface Turn {
  at: number;
  user: string;
  agent: string;
  tool: ToolName;
}

export interface AgentSession {
  role: Role;
  lastLang: ReplyLang;
  draft: OrderDraft | null;
  delivery: DeliveryDraft | null;
  focus: { retailerId?: string; productId?: string; orderId?: string };
  clarification: Clarification | null;
  confirmation: PendingConfirmation | null;
  turns: Turn[];
}

export const MAX_TURNS = 8;
export const CONFIRMATION_TTL_MS = 2 * 60_000;

export function emptySession(role: Role): AgentSession {
  return { role, lastLang: 'hl', draft: null, delivery: null, focus: {}, clarification: null, confirmation: null, turns: [] };
}

/* ------------------------------------------------------------------ reply */

export type ReplyStatus = 'info' | 'success' | 'clarify' | 'confirm' | 'refused' | 'error' | 'cancelled';

export interface AgentReply {
  status: ReplyStatus;
  /** Shown on screen, in the user's script (Roman Hinglish, Devanagari Hindi, or English). */
  text: string;
  /** Spoken aloud. Devanagari for Hindi/Hinglish so Hindi voices pronounce it properly. */
  speech: string;
  lang: ReplyLang;
  tool: ToolName;
  /** Which engine produced the intent. */
  provider: string;
  /** True when the AI model was unavailable and the labelled rule parser ran instead. */
  usedFallback: boolean;
  fallbackReason?: string;
  /** Link to the record the action touched, if any. */
  href?: string;
  /** Verified id of a record created or changed. */
  recordId?: string;
  /** Per-turn timings in milliseconds. LLM time is reported separately from tool execution. */
  timings: { inferenceMs: number; fallbackMs: number; toolMs: number; engineMs: number };
  session: AgentSession;
}

/* --------------------------------------------------------------- provider */

export interface ExtractInput {
  role: Role;
  transcript: string;
  session: AgentSession;
  catalogue: { products: { name: string; unit: string; aliases: string[] }[]; retailers: string[] };
  allowedTools: readonly ToolName[];
}

export interface ExtractResult {
  output: ModelOutput;
  provider: string;
  latencyMs?: number;
}

export interface IntentProvider {
  id: string;
  /** Throws ProviderError when the model is unavailable or returns invalid output. */
  extract(input: ExtractInput): Promise<ExtractResult>;
}

export class ProviderError extends Error {
  constructor(message: string, readonly kind: 'unavailable' | 'invalid' | 'timeout' = 'unavailable') {
    super(message);
    this.name = 'ProviderError';
  }
}
