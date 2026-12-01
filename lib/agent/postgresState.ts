import type { DemoState, Role } from '../domain/types';
import { PERSONAS } from '../personas';

export type PostgresVoiceProduct = { id: string; sku: string; name: string; unit: string; category: string; price_per_unit: number; available: number | null; on_hand: number | null; reserved: number | null; reorder_level: number | null };
export type PostgresVoiceRetailer = { id: string; name: string; area: string; city: string; contact: string | null; salesman_user_id: string | null; salesman_name?: string | null };
export type PostgresVoiceOrder = { id: string; order_number: number; retailer_id: string; channel: 'distributor' | 'salesman' | 'retailer'; status: 'confirmed' | 'packing' | 'ready' | 'out_for_delivery' | 'delivered' | 'cancelled'; subtotal: number | null; created_at: string; assigned_delivery_user_id?: string | null; lines: Array<{ product_id: string; name?: string; unit?: string; quantity: number; free_quantity?: number; unit_price: number | null }> };

/** Convert only authenticated, RLS-scoped PostgreSQL rows into the shared agent's read model. */
export function postgresVoiceState(products: PostgresVoiceProduct[], retailers: PostgresVoiceRetailer[], orders: PostgresVoiceOrder[], role: 'distributor' | 'salesman' | 'retailer' | 'delivery'): DemoState {
  const allProducts = [...products];
  for (const order of orders) for (const line of order.lines) {
    if (allProducts.some((product) => product.id === line.product_id)) continue;
    if (!line.name || !line.unit) continue;
    allProducts.push({ id: line.product_id, sku: line.product_id, name: line.name, unit: line.unit, category: '', price_per_unit: line.unit_price ?? 0, available: null, on_hand: null, reserved: null, reorder_level: null });
  }
  return {
    version: 1,
    products: allProducts.map((product) => ({
      id: product.id, sku: product.sku, name: product.name, unit: product.unit, category: product.category,
      price: Number(product.price_per_unit),
      // Order drafts use available-to-promise; distributor adjustments show physical on-hand separately.
      stock: product.available === null ? 0 : Number(product.available),
      onHand: product.on_hand === null ? 0 : Number(product.on_hand),
      reserved: product.reserved === null ? 0 : Number(product.reserved),
      reorderLevel: product.reorder_level === null ? 0 : Number(product.reorder_level),
    })),
    retailers: retailers.map((retailer) => ({
      id: retailer.id, name: retailer.name, area: retailer.area, city: retailer.city, contact: retailer.contact ?? '',
      salesmanName: retailer.salesman_name ?? undefined,
      // The endpoint has already scoped this list to the authenticated salesman. The shared
      // domain selector still expects its legacy demo scope key for in-memory filtering.
      salesmanId: role === 'salesman' ? (PERSONAS.salesman.scopeId ?? 's1') : (retailer.salesman_user_id ?? ''),
    })),
    orders: orders.map((order) => ({
      id: order.id, number: Number(order.order_number), retailerId: order.retailer_id, channel: order.channel,
      placedBy: order.channel === 'salesman' ? 'Salesman' : order.channel === 'retailer' ? 'Retailer' : 'Distributor',
      createdAt: order.created_at, status: order.status,
      assignedToId: order.assigned_delivery_user_id ?? undefined,
      lines: order.lines.map((line) => ({ productId: line.product_id, qty: Number(line.quantity), freeQty: Number(line.free_quantity ?? 0), unitPrice: Number(line.unit_price ?? 0) })),
      events: [], stockDeducted: order.status === 'out_for_delivery' || order.status === 'delivered',
    })),
    deliveryPeople: [], schemes: [], payments: [], movements: [], voiceActivity: [],
    counters: { order: orders.length, payment: 0, product: allProducts.length, retailer: retailers.length, scheme: 0 },
  };
}
