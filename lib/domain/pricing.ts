import type { Cart, OrderLine, Product, Scheme } from './types';

/** A scheme can apply on `on` (yyyy-mm-dd) if it is active and inside its dates. */
export function isSchemeLive(scheme: Scheme, on: string): boolean {
  return scheme.status === 'active' && scheme.startsOn <= on && on <= scheme.endsOn;
}

/** Free units earned by buying `qty` under `scheme`. */
export function freeUnitsFor(scheme: Pick<Scheme, 'buyQty' | 'freeQty' | 'repeating'>, qty: number): number {
  if (scheme.buyQty < 1 || qty < scheme.buyQty) return 0;
  return scheme.repeating ? Math.floor(qty / scheme.buyQty) * scheme.freeQty : scheme.freeQty;
}

export function liveSchemeFor(schemes: Scheme[], productId: string, on: string): Scheme | undefined {
  return schemes.find((s) => s.productId === productId && isSchemeLive(s, on));
}

/** "Add 3 more to get 1 free" — undefined when already qualified or no scheme. */
export function schemeNudge(scheme: Scheme | undefined, qty: number): { needed: number; free: number } | undefined {
  if (!scheme || qty <= 0) return undefined;
  if (qty < scheme.buyQty) return { needed: scheme.buyQty - qty, free: freeUnitsFor(scheme, scheme.buyQty) };
  if (scheme.repeating) {
    const next = (Math.floor(qty / scheme.buyQty) + 1) * scheme.buyQty;
    return { needed: next - qty, free: scheme.freeQty };
  }
  return undefined;
}

export interface PricedLine extends OrderLine {
  name: string;
  unit: string;
  amount: number;
  available: number;
}

export interface PricedCart {
  lines: PricedLine[];
  subtotal: number;
  paidUnits: number;
  freeUnits: number;
  /** Retail value of free units — what the scheme saves the retailer. */
  freeValue: number;
}

/** Turns a cart into order lines with snapshotted prices and scheme free units. */
export function priceCart(cart: Cart, products: Product[], schemes: Scheme[], on: string): PricedCart {
  const lines: PricedLine[] = [];
  for (const item of cart) {
    const product = products.find((p) => p.id === item.productId);
    if (!product || item.qty <= 0) continue;
    const scheme = liveSchemeFor(schemes, product.id, on);
    const freeQty = scheme ? freeUnitsFor(scheme, item.qty) : 0;
    lines.push({
      productId: product.id,
      qty: item.qty,
      freeQty,
      schemeId: freeQty > 0 ? scheme?.id : undefined,
      unitPrice: product.price,
      name: product.name,
      unit: product.unit,
      amount: item.qty * product.price,
      available: product.stock,
    });
  }
  return {
    lines,
    subtotal: lines.reduce((s, l) => s + l.amount, 0),
    paidUnits: lines.reduce((s, l) => s + l.qty, 0),
    freeUnits: lines.reduce((s, l) => s + l.freeQty, 0),
    freeValue: lines.reduce((s, l) => s + l.freeQty * l.unitPrice, 0),
  };
}

export function orderLinesTotal(lines: OrderLine[]): number {
  return lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
}

export function setCartQty(cart: Cart, productId: string, qty: number): Cart {
  const clean = Math.max(0, Math.floor(Number.isFinite(qty) ? qty : 0));
  const rest = cart.filter((c) => c.productId !== productId);
  return clean > 0 ? [...rest, { productId, qty: clean }] : rest;
}

export function cartQty(cart: Cart, productId: string): number {
  return cart.find((c) => c.productId === productId)?.qty ?? 0;
}
