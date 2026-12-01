import { freeUnitsFor } from './pricing';
import type { Invoice, InvoiceLine, InvoiceWithBalance, Order, Payment, Product, Scheme } from './types';

/**
 * Builds the final invoice from the quantities actually delivered.
 *
 * Rules (documented in ARCHITECTURE.md):
 *  - Paid units are billed as delivered, never as ordered.
 *  - Free units are only free if the scheme is still earned on the DELIVERED paid
 *    quantity. Any delivered free unit beyond that entitlement is billed at the
 *    regular price.
 *  - Only delivered orders have an invoice.
 */
export function buildInvoice(order: Order, products: Product[], schemes: Scheme[]): Invoice | null {
  if (order.status !== 'delivered' || !order.delivery) return null;
  const delivery = order.delivery;
  const notes: string[] = [];
  const lines: InvoiceLine[] = order.lines.map((line) => {
    const product = products.find((p) => p.id === line.productId);
    const d = delivery.lines.find((l) => l.productId === line.productId);
    const deliveredQty = d?.deliveredQty ?? 0;
    const deliveredFree = d?.deliveredFreeQty ?? 0;
    const scheme = line.schemeId ? schemes.find((s) => s.id === line.schemeId) : undefined;
    const entitled = scheme ? freeUnitsFor(scheme, deliveredQty) : 0;
    const freeQty = Math.min(deliveredFree, entitled);
    const extraBilled = Math.max(0, deliveredFree - freeQty);
    const billedQty = deliveredQty + extraBilled;
    const name = product?.name ?? line.productId;
    const unit = product?.unit ?? 'unit';
    let note: string | undefined;
    if (deliveredQty < line.qty) {
      note = `${line.qty - deliveredQty} short${d?.reason ? ` (${d.reason})` : ''}`;
    }
    if (line.freeQty > 0 && freeQty < line.freeQty) {
      const msg =
        extraBilled > 0
          ? `Scheme not earned on ${deliveredQty} delivered — ${extraBilled} free ${extraBilled === 1 ? 'unit' : 'units'} billed at regular price`
          : `${line.freeQty - freeQty} free ${line.freeQty - freeQty === 1 ? 'unit' : 'units'} not delivered`;
      notes.push(`${name}: ${msg}.`);
      note = note ? `${note}; scheme adjusted` : 'scheme adjusted';
    }
    return {
      productId: line.productId,
      name,
      unit,
      orderedQty: line.qty,
      orderedFreeQty: line.freeQty,
      billedQty,
      freeQty,
      unitPrice: line.unitPrice,
      amount: billedQty * line.unitPrice,
      shortQty: Math.max(0, line.qty - deliveredQty),
      note,
    };
  });
  const orderedTotal = order.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const total = lines.reduce((s, l) => s + l.amount, 0);
  if (delivery.note) notes.push(`Delivery note: ${delivery.note}`);
  return {
    id: `INV-${order.number}`,
    orderId: order.id,
    retailerId: order.retailerId,
    issuedAt: delivery.recordedAt,
    lines,
    orderedTotal,
    total,
    adjustment: orderedTotal - total,
    notes,
  };
}

export function allInvoices(orders: Order[], products: Product[], schemes: Scheme[]): Invoice[] {
  const out: Invoice[] = [];
  for (const o of orders) {
    const inv = buildInvoice(o, products, schemes);
    if (inv) out.push(inv);
  }
  return out.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}

/**
 * Allocates VERIFIED payments to a retailer's invoices oldest-first.
 * Payments awaiting verification never reduce the balance.
 */
export function allocatePayments(invoices: Invoice[], payments: Payment[]): InvoiceWithBalance[] {
  const byRetailer = new Map<string, number>();
  for (const p of payments) {
    if (p.status !== 'verified') continue;
    byRetailer.set(p.retailerId, (byRetailer.get(p.retailerId) ?? 0) + p.amount);
  }
  const pool = new Map(byRetailer);
  const oldestFirst = [...invoices].sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
  const result = new Map<string, InvoiceWithBalance>();
  for (const inv of oldestFirst) {
    const available = pool.get(inv.retailerId) ?? 0;
    const paid = Math.min(inv.total, available);
    pool.set(inv.retailerId, available - paid);
    const balance = inv.total - paid;
    result.set(inv.id, {
      ...inv,
      paid,
      balance,
      status: balance === 0 ? 'paid' : paid === 0 ? 'unpaid' : 'part_paid',
    });
  }
  return invoices.map((i) => result.get(i.id)!);
}

export interface RetailerLedger {
  retailerId: string;
  invoiced: number;
  paid: number;
  awaitingVerification: number;
  /** Positive = retailer owes money. Negative = unapplied advance. */
  outstanding: number;
  advance: number;
  invoices: InvoiceWithBalance[];
}

export function retailerLedger(retailerId: string, invoices: Invoice[], payments: Payment[]): RetailerLedger {
  const mine = invoices.filter((i) => i.retailerId === retailerId);
  const myPayments = payments.filter((p) => p.retailerId === retailerId);
  const withBalance = allocatePayments(mine, myPayments);
  const invoiced = mine.reduce((s, i) => s + i.total, 0);
  const paid = myPayments.filter((p) => p.status === 'verified').reduce((s, p) => s + p.amount, 0);
  const awaitingVerification = myPayments.filter((p) => p.status === 'awaiting').reduce((s, p) => s + p.amount, 0);
  return {
    retailerId,
    invoiced,
    paid,
    awaitingVerification,
    outstanding: Math.max(0, invoiced - paid),
    advance: Math.max(0, paid - invoiced),
    invoices: withBalance,
  };
}
