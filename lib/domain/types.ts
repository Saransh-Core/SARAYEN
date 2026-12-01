/**
 * Core domain types for SUTR.
 *
 * All money is stored as whole rupees (integers). Paise-level pricing and GST
 * are a backend milestone; see ARCHITECTURE.md.
 * Dates are ISO-8601 strings so the whole state is JSON-serialisable.
 */

export type Role = 'distributor' | 'salesman' | 'retailer' | 'delivery';

export interface Product {
  id: string;
  sku: string;
  name: string;
  /** Singular unit label, e.g. "carton". */
  unit: string;
  category: string;
  /** Selling price per unit, whole rupees. */
  price: number;
  stock: number;
  reorderLevel: number;
  /** Persistent inventory snapshot fields (stock is available-to-promise). */
  onHand?: number;
  reserved?: number;
  /** Devanagari name used when speaking Hindi responses. */
  nameHi?: string;
  /** Extra spoken names and spellings (Roman and Devanagari) for voice matching. */
  aliases?: string[];
}

export interface Retailer {
  id: string;
  name: string;
  nameHi?: string;
  aliases?: string[];
  area: string;
  city: string;
  contact: string;
  salesmanId: string;
  salesmanName?: string;
}

export interface Person {
  id: string;
  name: string;
  initials: string;
}

export type SchemeStatus = 'active' | 'paused' | 'ended';

/** "Buy X, get Y free" on a single product. */
export interface Scheme {
  id: string;
  productId: string;
  buyQty: number;
  freeQty: number;
  /** When true the offer repeats for every full multiple of buyQty. */
  repeating: boolean;
  startsOn: string; // yyyy-mm-dd
  endsOn: string; // yyyy-mm-dd
  status: SchemeStatus;
}

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'packing'
  | 'ready'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface OrderLine {
  productId: string;
  /** Quantity the retailer pays for. */
  qty: number;
  /** Free units granted by a scheme at order time. */
  freeQty: number;
  schemeId?: string;
  /** Price snapshot at order time. */
  unitPrice: number;
}

export type ShortfallReason = 'missing' | 'damaged' | 'refused';

export interface DeliveryLine {
  productId: string;
  deliveredQty: number;
  deliveredFreeQty: number;
  shortfallQty: number;
  shortfallFreeQty: number;
  reason?: ShortfallReason;
}

export interface DeliveryRecord {
  lines: DeliveryLine[];
  note: string;
  recordedAt: string;
  recordedById: string;
}

export interface OrderEvent {
  at: string;
  status: OrderStatus | 'assigned';
  by: string;
  note?: string;
}

export type OrderChannel = 'retailer' | 'salesman' | 'distributor';

export interface Order {
  id: string; // e.g. "ORD-2481"
  number: number;
  retailerId: string;
  channel: OrderChannel;
  placedBy: string;
  createdAt: string;
  status: OrderStatus;
  lines: OrderLine[];
  assignedToId?: string;
  delivery?: DeliveryRecord;
  events: OrderEvent[];
  /** Stock has been deducted at dispatch. */
  stockDeducted: boolean;
}

export type PaymentMethod = 'UPI' | 'Cash' | 'Cheque' | 'Bank transfer';
export type PaymentStatus = 'verified' | 'awaiting';

export interface Payment {
  id: string; // PAY-1042
  number: number;
  retailerId: string;
  amount: number;
  method: PaymentMethod;
  recordedAt: string;
  recordedBy: string;
  status: PaymentStatus;
  reference?: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  delta: number;
  reason: string;
  at: string;
  by: string;
}

export interface InvoiceLine {
  productId: string;
  name: string;
  unit: string;
  orderedQty: number;
  orderedFreeQty: number;
  billedQty: number;
  freeQty: number;
  unitPrice: number;
  amount: number;
  /** Units ordered but not billed (shortfall). */
  shortQty: number;
  note?: string;
}

export interface Invoice {
  id: string; // INV-2481
  orderId: string;
  retailerId: string;
  issuedAt: string;
  lines: InvoiceLine[];
  orderedTotal: number;
  total: number;
  /** orderedTotal - total: value removed because of delivery shortfalls. */
  adjustment: number;
  notes: string[];
}

export type InvoiceStatus = 'unpaid' | 'part_paid' | 'paid';

export interface InvoiceWithBalance extends Invoice {
  paid: number;
  balance: number;
  status: InvoiceStatus;
}

export interface VoiceActivity {
  id: string;
  at: string;
  role: Role;
  transcript: string;
  intent: string;
  outcome: string;
}

export interface DemoState {
  version: number;
  products: Product[];
  retailers: Retailer[];
  deliveryPeople: Person[];
  schemes: Scheme[];
  orders: Order[];
  payments: Payment[];
  movements: StockMovement[];
  voiceActivity: VoiceActivity[];
  counters: { order: number; payment: number; product: number; retailer: number; scheme: number };
}

export interface CartLine {
  productId: string;
  qty: number;
}

export type Cart = CartLine[];
