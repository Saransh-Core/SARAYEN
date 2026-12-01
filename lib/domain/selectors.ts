import { isSameDay } from '../format';
import { PERSONAS } from '../personas';
import { isOpenOrder } from './actions';
import { allInvoices, retailerLedger } from './invoice';
import { orderLinesTotal } from './pricing';
import type { DemoState, Invoice, Order, OrderStatus, Role } from './types';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'New',
  confirmed: 'Confirmed',
  packing: 'Packing',
  ready: 'Ready to dispatch',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export type StatusTone = 'neutral' | 'info' | 'warn' | 'good' | 'bad';

export const STATUS_TONE: Record<OrderStatus, StatusTone> = {
  placed: 'warn',
  confirmed: 'neutral',
  packing: 'neutral',
  ready: 'info',
  out_for_delivery: 'info',
  delivered: 'good',
  cancelled: 'bad',
};

/** Orders a role is allowed to see. Frontend scoping only — backend RLS enforces it for real. */
export function ordersForRole(state: DemoState, role: Role, authenticatedScope?: string): Order[] {
  const scope = role === 'salesman' ? PERSONAS[role].scopeId : authenticatedScope ?? PERSONAS[role].scopeId;
  switch (role) {
    case 'distributor':
      return state.orders;
    case 'retailer':
      return state.orders.filter((o) => o.retailerId === scope);
    case 'salesman': {
      const mine = new Set(state.retailers.filter((r) => r.salesmanId === scope).map((r) => r.id));
      return state.orders.filter((o) => mine.has(o.retailerId));
    }
    case 'delivery':
      return state.orders.filter((o) => o.assignedToId === scope);
  }
}

export function retailersForRole(state: DemoState, role: Role, authenticatedScope?: string) {
  const scope = role === 'salesman' ? PERSONAS[role].scopeId : authenticatedScope ?? PERSONAS[role].scopeId;
  if (role === 'salesman') return state.retailers.filter((r) => r.salesmanId === scope);
  if (role === 'retailer') return state.retailers.filter((r) => r.id === scope);
  if (role === 'delivery') {
    const ids = new Set(ordersForRole(state, 'delivery', authenticatedScope).map((o) => o.retailerId));
    return state.retailers.filter((r) => ids.has(r.id));
  }
  return state.retailers;
}

export function invoicesFor(state: DemoState): Invoice[] {
  return allInvoices(state.orders, state.products, state.schemes);
}

export function invoicesForRole(state: DemoState, role: Role) {
  const all = invoicesFor(state);
  const scope = PERSONAS[role].scopeId;
  if (role === 'retailer') return all.filter((i) => i.retailerId === scope);
  if (role === 'salesman') {
    const mine = new Set(retailersForRole(state, 'salesman').map((r) => r.id));
    return all.filter((i) => mine.has(i.retailerId));
  }
  if (role === 'delivery') return [];
  return all;
}

export function paymentsForRole(state: DemoState, role: Role) {
  const scope = PERSONAS[role].scopeId;
  if (role === 'retailer') return state.payments.filter((p) => p.retailerId === scope);
  if (role === 'salesman') {
    const mine = new Set(retailersForRole(state, 'salesman').map((r) => r.id));
    return state.payments.filter((p) => mine.has(p.retailerId));
  }
  if (role === 'delivery') return [];
  return state.payments;
}

export function estimatedOrderTotal(order: Order): number {
  return orderLinesTotal(order.lines);
}

export interface DistributorMetrics {
  ordersToday: number;
  salesToday: number;
  toPrepare: number;
  toAssign: number;
  onTheRoad: number;
  outstanding: number;
  awaitingVerification: number;
  lowStock: number;
  newOrders: number;
}

export function distributorMetrics(state: DemoState, now = new Date()): DistributorMetrics {
  const today = state.orders.filter((o) => isSameDay(o.createdAt, now) && o.status !== 'cancelled');
  const invoices = invoicesFor(state);
  const outstanding = state.retailers.reduce((s, r) => s + retailerLedger(r.id, invoices, state.payments).outstanding, 0);
  return {
    ordersToday: today.length,
    salesToday: today.reduce((s, o) => s + estimatedOrderTotal(o), 0),
    toPrepare: state.orders.filter((o) => ['placed', 'confirmed', 'packing'].includes(o.status)).length,
    toAssign: state.orders.filter((o) => o.status === 'ready' && !o.assignedToId).length,
    onTheRoad: state.orders.filter((o) => o.status === 'out_for_delivery').length,
    outstanding,
    awaitingVerification: state.payments.filter((p) => p.status === 'awaiting').length,
    lowStock: state.products.filter((p) => p.stock < p.reorderLevel).length,
    newOrders: state.orders.filter((o) => o.status === 'placed').length,
  };
}

export function retailerOutstanding(state: DemoState, retailerId: string): number {
  return retailerLedger(retailerId, invoicesFor(state), state.payments).outstanding;
}

export interface Notice {
  id: string;
  tone: StatusTone;
  title: string;
  detail: string;
  href: string;
}

/** Notifications are derived from real state, so they never go stale or invent events. */
export function notificationsFor(state: DemoState, role: Role): Notice[] {
  const base = `/${role}`;
  const out: Notice[] = [];
  const mine = ordersForRole(state, role);
  const retailerName = (id: string) => state.retailers.find((r) => r.id === id)?.name ?? 'Retailer';
  if (role === 'distributor') {
    for (const o of state.orders.filter((x) => x.status === 'placed')) {
      out.push({ id: `new-${o.id}`, tone: 'warn', title: `New order ${o.id}`, detail: `${retailerName(o.retailerId)} · ${o.lines.length} products`, href: `${base}/orders/${o.id}` });
    }
    for (const o of state.orders.filter((x) => x.status === 'ready' && !x.assignedToId)) {
      out.push({ id: `assign-${o.id}`, tone: 'info', title: `${o.id} needs a delivery person`, detail: `Ready for ${retailerName(o.retailerId)}`, href: `${base}/orders/${o.id}` });
    }
    for (const p of state.payments.filter((x) => x.status === 'awaiting')) {
      out.push({ id: `pay-${p.id}`, tone: 'warn', title: `Payment to verify`, detail: `${retailerName(p.retailerId)} reported ₹${p.amount.toLocaleString('en-IN')}`, href: `${base}/payments` });
    }
    for (const p of state.products.filter((x) => x.stock < x.reorderLevel)) {
      out.push({ id: `stock-${p.id}`, tone: 'bad', title: `${p.name} is low`, detail: `${p.stock} left · reorder at ${p.reorderLevel}`, href: `${base}/inventory` });
    }
  } else if (role === 'delivery') {
    for (const o of mine.filter((x) => x.status === 'out_for_delivery')) {
      out.push({ id: `stop-${o.id}`, tone: 'info', title: `Deliver ${o.id}`, detail: retailerName(o.retailerId), href: `${base}/orders/${o.id}` });
    }
  } else if (role === 'retailer') {
    for (const o of mine.filter((x) => x.status === 'out_for_delivery')) {
      out.push({ id: `road-${o.id}`, tone: 'info', title: `${o.id} is on its way`, detail: 'Out for delivery today', href: `${base}/orders/${o.id}` });
    }
    for (const p of state.payments.filter((x) => x.retailerId === PERSONAS.retailer.scopeId && x.status === 'awaiting')) {
      out.push({ id: `await-${p.id}`, tone: 'neutral', title: 'Payment awaiting verification', detail: `₹${p.amount.toLocaleString('en-IN')} reported — distributor will confirm`, href: `${base}/payments` });
    }
    for (const s of state.schemes.filter((x) => x.status === 'active')) {
      const product = state.products.find((p) => p.id === s.productId);
      out.push({ id: `offer-${s.id}`, tone: 'good', title: 'Offer available', detail: `Buy ${s.buyQty} ${product?.name ?? ''}, get ${s.freeQty} free`, href: `${base}/offers` });
    }
  } else {
    for (const o of mine.filter(isOpenOrder).slice(0, 4)) {
      out.push({ id: `track-${o.id}`, tone: 'neutral', title: `${o.id} · ${STATUS_LABEL[o.status]}`, detail: retailerName(o.retailerId), href: `${base}/orders/${o.id}` });
    }
  }
  return out;
}

/** Final invoiced amount once delivered; estimate (at order-time prices) before that. */
export function orderAmount(state: DemoState, order: Order): { amount: number; final: boolean } {
  const inv = invoicesFor(state).find((i) => i.orderId === order.id);
  if (inv) return { amount: inv.total, final: true };
  return { amount: estimatedOrderTotal(order), final: false };
}

export function retailerById(state: DemoState, id: string) {
  return state.retailers.find((r) => r.id === id);
}

export function productById(state: DemoState, id: string) {
  return state.products.find((p) => p.id === id);
}
