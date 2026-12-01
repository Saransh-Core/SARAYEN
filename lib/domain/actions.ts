import { freeUnitsFor, priceCart } from './pricing';
import type {
  Cart,
  DeliveryLine,
  DemoState,
  Order,
  OrderChannel,
  OrderStatus,
  Payment,
  PaymentMethod,
  Product,
  Retailer,
  Scheme,
  ShortfallReason,
} from './types';

export type Result<T = DemoState> = { ok: true; state: T; id?: string } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const iso = (now: Date) => now.toISOString();
const isoDate = (now: Date) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** Allowed status moves. Cancellation is handled separately. */
export const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  placed: 'confirmed',
  confirmed: 'packing',
  packing: 'ready',
  ready: 'out_for_delivery',
  out_for_delivery: 'delivered',
};

export const STATUS_ORDER: OrderStatus[] = ['placed', 'confirmed', 'packing', 'ready', 'out_for_delivery', 'delivered'];

export function isOpenOrder(o: Order): boolean {
  return o.status !== 'delivered' && o.status !== 'cancelled';
}

function replaceOrder(state: DemoState, order: Order): DemoState {
  return { ...state, orders: state.orders.map((o) => (o.id === order.id ? order : o)) };
}

function findOrder(state: DemoState, id: string): Order | undefined {
  return state.orders.find((o) => o.id === id);
}

/* ------------------------------------------------------------------ orders */

export interface PlaceOrderInput {
  retailerId: string;
  cart: Cart;
  channel: OrderChannel;
  placedBy: string;
}

export function placeOrder(state: DemoState, input: PlaceOrderInput, now = new Date()): Result {
  if (!state.retailers.some((r) => r.id === input.retailerId)) return fail('Choose a retailer for this order.');
  const priced = priceCart(input.cart, state.products, state.schemes, isoDate(now));
  if (priced.lines.length === 0) return fail('Add at least one product to place an order.');
  for (const line of priced.lines) {
    if (!Number.isInteger(line.qty) || line.qty < 1) return fail(`Quantity for ${line.name} must be a whole number.`);
    if (line.qty > line.available) {
      return fail(`Only ${line.available} ${line.unit}${line.available === 1 ? '' : 's'} of ${line.name} are in stock.`);
    }
  }
  const number = state.counters.order + 1;
  const order: Order = {
    id: `ORD-${number}`,
    number,
    retailerId: input.retailerId,
    channel: input.channel,
    placedBy: input.placedBy,
    createdAt: iso(now),
    status: 'placed',
    lines: priced.lines.map(({ productId, qty, freeQty, schemeId, unitPrice }) => ({
      productId,
      qty,
      freeQty,
      schemeId,
      unitPrice,
    })),
    events: [{ at: iso(now), status: 'placed', by: input.placedBy }],
    stockDeducted: false,
  };
  return {
    ok: true,
    id: order.id,
    state: { ...state, orders: [order, ...state.orders], counters: { ...state.counters, order: number } },
  };
}

export function advanceOrder(state: DemoState, orderId: string, to: OrderStatus, by: string, now = new Date()): Result {
  const order = findOrder(state, orderId);
  if (!order) return fail('That order could not be found.');
  if (NEXT_STATUS[order.status] !== to) return fail(`An order that is ${order.status.replace(/_/g, ' ')} cannot move to ${to.replace(/_/g, ' ')}.`);
  if (to === 'out_for_delivery' || to === 'delivered') return fail('Use dispatch and delivery recording for this step.');
  return { ok: true, state: replaceOrder(state, { ...order, status: to, events: [...order.events, { at: iso(now), status: to, by }] }) };
}

export function assignDelivery(state: DemoState, orderId: string, personId: string, by: string, now = new Date()): Result {
  const order = findOrder(state, orderId);
  if (!order) return fail('That order could not be found.');
  if (order.status !== 'ready' && order.status !== 'packing') return fail('Orders can be assigned once packing has started.');
  const person = state.deliveryPeople.find((p) => p.id === personId);
  if (!person) return fail('Choose a delivery person.');
  return {
    ok: true,
    state: replaceOrder(state, {
      ...order,
      assignedToId: person.id,
      events: [...order.events, { at: iso(now), status: 'assigned', by, note: `Assigned to ${person.name}` }],
    }),
  };
}

export function dispatchOrder(state: DemoState, orderId: string, by: string, now = new Date()): Result {
  const order = findOrder(state, orderId);
  if (!order) return fail('That order could not be found.');
  if (order.status !== 'ready') return fail('Only orders marked ready can be dispatched.');
  if (!order.assignedToId) return fail('Assign a delivery person before dispatch.');
  // Check stock for every line before changing anything.
  for (const line of order.lines) {
    const product = state.products.find((p) => p.id === line.productId);
    const need = line.qty + line.freeQty;
    if (!product || product.stock < need) {
      return fail(`Not enough ${product?.name ?? 'stock'} to dispatch (${product?.stock ?? 0} on hand, ${need} needed).`);
    }
  }
  const movements = order.lines.map((line, i) => ({
    id: `MOV-${order.id}-${i}`,
    productId: line.productId,
    delta: -(line.qty + line.freeQty),
    reason: `Dispatched on ${order.id}`,
    at: iso(now),
    by,
  }));
  const products = state.products.map((p) => {
    const line = order.lines.find((l) => l.productId === p.id);
    return line ? { ...p, stock: p.stock - line.qty - line.freeQty } : p;
  });
  return {
    ok: true,
    state: {
      ...replaceOrder(state, {
        ...order,
        status: 'out_for_delivery',
        stockDeducted: true,
        events: [...order.events, { at: iso(now), status: 'out_for_delivery', by }],
      }),
      products,
      movements: [...movements, ...state.movements],
    },
  };
}

export function cancelOrder(state: DemoState, orderId: string, by: string, now = new Date()): Result {
  const order = findOrder(state, orderId);
  if (!order) return fail('That order could not be found.');
  if (order.status === 'delivered' || order.status === 'cancelled' || order.status === 'out_for_delivery') {
    return fail('This order can no longer be cancelled.');
  }
  return {
    ok: true,
    state: replaceOrder(state, { ...order, status: 'cancelled', events: [...order.events, { at: iso(now), status: 'cancelled', by }] }),
  };
}

export interface DeliveryInputLine {
  productId: string;
  deliveredQty: number;
  deliveredFreeQty: number;
  reason?: ShortfallReason;
}

/** Validates actuals: for each line delivered + shortfall must equal what was ordered. */
export function validateDelivery(order: Order, input: DeliveryInputLine[]): string | null {
  for (const line of order.lines) {
    const d = input.find((l) => l.productId === line.productId);
    if (!d) return 'Enter delivered quantities for every product.';
    for (const n of [d.deliveredQty, d.deliveredFreeQty]) {
      if (!Number.isInteger(n) || n < 0) return 'Quantities must be whole numbers, zero or more.';
    }
    if (d.deliveredQty > line.qty) return `Delivered quantity cannot be more than ordered for this product (${line.qty}).`;
    if (d.deliveredFreeQty > line.freeQty) return `Free units delivered cannot exceed the ${line.freeQty} granted.`;
    const short = line.qty - d.deliveredQty + (line.freeQty - d.deliveredFreeQty);
    if (short > 0 && !d.reason) return 'Choose a reason for every shortfall.';
  }
  return null;
}

export function recordDelivery(
  state: DemoState,
  orderId: string,
  input: DeliveryInputLine[],
  note: string,
  by: string,
  byId: string,
  now = new Date(),
): Result {
  const order = findOrder(state, orderId);
  if (!order) return fail('That order could not be found.');
  if (order.status !== 'out_for_delivery') return fail('Only orders that are out for delivery can be completed.');
  const err = validateDelivery(order, input);
  if (err) return fail(err);
  const lines: DeliveryLine[] = order.lines.map((line) => {
    const d = input.find((l) => l.productId === line.productId)!;
    return {
      productId: line.productId,
      deliveredQty: d.deliveredQty,
      deliveredFreeQty: d.deliveredFreeQty,
      shortfallQty: line.qty - d.deliveredQty,
      shortfallFreeQty: line.freeQty - d.deliveredFreeQty,
      reason: line.qty - d.deliveredQty + (line.freeQty - d.deliveredFreeQty) > 0 ? d.reason : undefined,
    };
  });
  // Refused goods come back on the truck and return to stock. Missing/damaged do not.
  const returns = lines.filter((l) => l.reason === 'refused').map((l) => ({ productId: l.productId, qty: l.shortfallQty + l.shortfallFreeQty }));
  const products = state.products.map((p) => {
    const r = returns.find((x) => x.productId === p.id);
    return r && r.qty > 0 ? { ...p, stock: p.stock + r.qty } : p;
  });
  const movements = returns
    .filter((r) => r.qty > 0)
    .map((r, i) => ({
      id: `MOV-${order.id}-R${i}`,
      productId: r.productId,
      delta: r.qty,
      reason: `Refused goods returned from ${order.id}`,
      at: iso(now),
      by,
    }));
  const hasShortfall = lines.some((l) => l.shortfallQty + l.shortfallFreeQty > 0);
  return {
    ok: true,
    state: {
      ...replaceOrder(state, {
        ...order,
        status: 'delivered',
        delivery: { lines, note: note.trim(), recordedAt: iso(now), recordedById: byId },
        events: [
          ...order.events,
          { at: iso(now), status: 'delivered', by, note: hasShortfall ? 'Delivered with discrepancy' : undefined },
        ],
      }),
      products,
      movements: [...movements, ...state.movements],
    },
  };
}

/* ---------------------------------------------------------------- payments */

export interface PaymentInput {
  retailerId: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  recordedBy: string;
  /** Retailers report payments for verification; distributors record verified ones. */
  status: Payment['status'];
}

export function recordPayment(state: DemoState, input: PaymentInput, now = new Date()): Result {
  if (!state.retailers.some((r) => r.id === input.retailerId)) return fail('Choose a retailer.');
  if (!Number.isFinite(input.amount) || !Number.isInteger(input.amount) || input.amount <= 0) {
    return fail('Enter a payment amount in whole rupees, greater than zero.');
  }
  if (input.amount > 10_000_000) return fail('That amount looks too large. Check it and try again.');
  const number = state.counters.payment + 1;
  const payment: Payment = {
    id: `PAY-${number}`,
    number,
    retailerId: input.retailerId,
    amount: input.amount,
    method: input.method,
    recordedAt: iso(now),
    recordedBy: input.recordedBy,
    status: input.status,
    reference: input.reference?.trim() || undefined,
  };
  return {
    ok: true,
    id: payment.id,
    state: { ...state, payments: [payment, ...state.payments], counters: { ...state.counters, payment: number } },
  };
}

export function verifyPayment(state: DemoState, paymentId: string): Result {
  const p = state.payments.find((x) => x.id === paymentId);
  if (!p) return fail('That payment could not be found.');
  if (p.status === 'verified') return fail('This payment is already verified.');
  return { ok: true, state: { ...state, payments: state.payments.map((x) => (x.id === paymentId ? { ...x, status: 'verified' } : x)) } };
}

/* --------------------------------------------------------------- inventory */

export function adjustStock(state: DemoState, productId: string, delta: number, reason: string, by: string, now = new Date()): Result {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return fail('That product could not be found.');
  if (!Number.isInteger(delta) || delta === 0) return fail('Enter a whole number other than zero.');
  if (!reason.trim()) return fail('Add a short reason for this stock change.');
  if (product.stock + delta < 0) return fail(`Stock cannot go below zero (${product.stock} on hand).`);
  return {
    ok: true,
    state: {
      ...state,
      products: state.products.map((p) => (p.id === productId ? { ...p, stock: p.stock + delta } : p)),
      movements: [
        { id: `MOV-${now.getTime()}`, productId, delta, reason: reason.trim(), at: iso(now), by },
        ...state.movements,
      ],
    },
  };
}

export interface ProductInput {
  name: string;
  sku: string;
  unit: string;
  category: string;
  price: number;
  stock: number;
  reorderLevel: number;
}

export function validateProduct(input: ProductInput, existing: Product[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name.trim().length < 2) errors.name = 'Enter the product name.';
  if (!/^[A-Za-z0-9-]{3,12}$/.test(input.sku.trim())) errors.sku = 'Use 3–12 letters, numbers or dashes.';
  else if (existing.some((p) => p.sku.toLowerCase() === input.sku.trim().toLowerCase())) errors.sku = 'This SKU already exists.';
  if (!input.unit.trim()) errors.unit = 'Enter a unit such as carton or bag.';
  if (!Number.isInteger(input.price) || input.price < 1) errors.price = 'Enter a price of ₹1 or more, in whole rupees.';
  if (!Number.isInteger(input.stock) || input.stock < 0) errors.stock = 'Opening stock must be zero or more.';
  if (!Number.isInteger(input.reorderLevel) || input.reorderLevel < 0) errors.reorderLevel = 'Reorder level must be zero or more.';
  return errors;
}

export function addProduct(state: DemoState, input: ProductInput, by: string, now = new Date()): Result {
  const errors = validateProduct(input, state.products);
  const first = Object.values(errors)[0];
  if (first) return fail(first);
  const number = state.counters.product + 1;
  const product: Product = {
    id: `p${number}`,
    sku: input.sku.trim().toUpperCase(),
    name: input.name.trim(),
    unit: input.unit.trim().toLowerCase(),
    category: input.category.trim() || 'General',
    price: input.price,
    stock: input.stock,
    reorderLevel: input.reorderLevel,
  };
  const movements =
    input.stock > 0
      ? [{ id: `MOV-${now.getTime()}`, productId: product.id, delta: input.stock, reason: 'Opening stock', at: iso(now), by }]
      : [];
  return {
    ok: true,
    id: product.id,
    state: {
      ...state,
      products: [...state.products, product],
      movements: [...movements, ...state.movements],
      counters: { ...state.counters, product: number },
    },
  };
}

/* --------------------------------------------------------------- retailers */

export interface RetailerInput {
  name: string;
  area: string;
  city: string;
  contact: string;
  salesmanId: string;
}

export function validateRetailer(input: RetailerInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name.trim().length < 2) errors.name = 'Enter the shop name.';
  if (!input.area.trim()) errors.area = 'Enter the area or locality.';
  if (!input.city.trim()) errors.city = 'Enter the city.';
  if (input.contact.trim() && !/^[6-9]\d{9}$/.test(input.contact.replace(/[\s-]/g, ''))) {
    errors.contact = 'Enter a 10-digit Indian mobile number.';
  }
  return errors;
}

export function addRetailer(state: DemoState, input: RetailerInput): Result {
  const errors = validateRetailer(input);
  const first = Object.values(errors)[0];
  if (first) return fail(first);
  const number = state.counters.retailer + 1;
  const retailer: Retailer = {
    id: `r${number}`,
    name: input.name.trim(),
    area: input.area.trim(),
    city: input.city.trim(),
    contact: input.contact.replace(/[\s-]/g, ''),
    salesmanId: input.salesmanId,
  };
  return { ok: true, id: retailer.id, state: { ...state, retailers: [...state.retailers, retailer], counters: { ...state.counters, retailer: number } } };
}

/* ----------------------------------------------------------------- schemes */

export interface SchemeInput {
  productId: string;
  buyQty: number;
  freeQty: number;
  repeating: boolean;
  startsOn: string;
  endsOn: string;
}

export function validateScheme(input: SchemeInput, state: DemoState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!state.products.some((p) => p.id === input.productId)) errors.productId = 'Choose a product.';
  if (!Number.isInteger(input.buyQty) || input.buyQty < 1) errors.buyQty = 'Buy quantity must be 1 or more.';
  if (!Number.isInteger(input.freeQty) || input.freeQty < 1) errors.freeQty = 'Free quantity must be 1 or more.';
  if (Number.isInteger(input.buyQty) && Number.isInteger(input.freeQty) && input.freeQty > input.buyQty) {
    errors.freeQty = 'Free quantity should not be more than the buy quantity.';
  }
  if (!input.startsOn) errors.startsOn = 'Choose a start date.';
  if (!input.endsOn) errors.endsOn = 'Choose an end date.';
  if (input.startsOn && input.endsOn && input.endsOn < input.startsOn) errors.endsOn = 'End date must be on or after the start date.';
  const overlap = state.schemes.some(
    (s) =>
      s.productId === input.productId &&
      s.status !== 'ended' &&
      input.startsOn <= s.endsOn &&
      input.endsOn >= s.startsOn,
  );
  if (overlap && !errors.productId) errors.productId = 'This product already has an offer in these dates. End it first.';
  return errors;
}

export function createScheme(state: DemoState, input: SchemeInput): Result {
  const errors = validateScheme(input, state);
  const first = Object.values(errors)[0];
  if (first) return fail(first);
  const number = state.counters.scheme + 1;
  const scheme: Scheme = { id: `s${number}`, status: 'active', ...input };
  return { ok: true, id: scheme.id, state: { ...state, schemes: [scheme, ...state.schemes], counters: { ...state.counters, scheme: number } } };
}

export function setSchemeStatus(state: DemoState, schemeId: string, status: Scheme['status']): Result {
  if (!state.schemes.some((s) => s.id === schemeId)) return fail('That offer could not be found.');
  return { ok: true, state: { ...state, schemes: state.schemes.map((s) => (s.id === schemeId ? { ...s, status } : s)) } };
}

/** What a retailer would get for `qty` units under the scheme. Used by previews. */
export function previewScheme(scheme: Pick<Scheme, 'buyQty' | 'freeQty' | 'repeating'>, qty: number) {
  return { free: freeUnitsFor(scheme, qty), qualifies: qty >= scheme.buyQty };
}
