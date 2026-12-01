import { buildInvoice } from './invoice';
import type { DemoState, DeliveryLine, Order, OrderEvent, OrderLine, OrderStatus, Payment, Product } from './types';

export const DEMO_STATE_VERSION = 4;

/**
 * Fictional, internally consistent starting data. Every invoice total and balance is
 * DERIVED from these orders and payments — nothing is typed in by hand — so the
 * numbers stay correct as the demo session changes them.
 */
export function createSeedState(now: Date = new Date()): DemoState {
  const at = (daysAgo: number, h: number, m: number): string => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m, 0, 0);
    // Early in the day, "today" times would be in the future; pull them back just before now, keeping their order.
    if (d.getTime() > now.getTime()) return new Date(now.getTime() - (24 * 60 - (h * 60 + m)) * 1000).toISOString();
    return d.toISOString();
  };
  const date = (daysFromNow: number): string => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromNow);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const products: Product[] = [
    { id: 'p1', sku: 'MAG-70', name: 'Maggi 2-Minute Noodles', unit: 'carton', category: 'Instant foods', price: 840, stock: 42, reorderLevel: 20, nameHi: 'मैगी नूडल्स', aliases: ['maggi', 'magi', 'maggie', 'maggy', 'noodles', 'noodle', 'nudles', 'मैगी', 'मैगि', 'नूडल्स', 'नूडल'] },
    { id: 'p2', sku: 'FOR-15', name: 'Fortune Sunflower Oil', unit: 'tin', category: 'Edible oil', price: 1620, stock: 18, reorderLevel: 12, nameHi: 'फॉर्च्यून तेल', aliases: ['fortune', 'fortun', 'fortune oil', 'sunflower oil', 'oil', 'tel', 'फॉर्च्यून', 'फार्च्यून', 'फॉरचून', 'तेल', 'ऑयल', 'ऑइल'] },
    { id: 'p3', sku: 'TAT-1K', name: 'Tata Salt', unit: 'bag', category: 'Staples', price: 245, stock: 86, reorderLevel: 30, nameHi: 'टाटा नमक', aliases: ['tata salt', 'tata namak', 'tata', 'salt', 'namak', 'नमक', 'टाटा', 'सॉल्ट', 'टाटा नमक'] },
    { id: 'p4', sku: 'AAS-10', name: 'Aashirvaad Atta', unit: 'bag', category: 'Staples', price: 425, stock: 9, reorderLevel: 15, nameHi: 'आशीर्वाद आटा', aliases: ['aashirvaad', 'ashirvad', 'ashirwad', 'aashirwad', 'atta', 'aata', 'flour', 'आटा', 'आटे', 'आशीर्वाद', 'अटा'] },
    { id: 'p5', sku: 'PAR-60', name: 'Parle-G Gold', unit: 'case', category: 'Biscuits', price: 510, stock: 31, reorderLevel: 12, nameHi: 'पारले जी', aliases: ['parle', 'parle g', 'parleg', 'parle-g', 'biscuit', 'biscuits', 'बिस्कुट', 'पारले', 'पार्ले'] },
    { id: 'p6', sku: 'SUG-50', name: 'Refined Sugar', unit: 'bag', category: 'Staples', price: 2080, stock: 24, reorderLevel: 10, nameHi: 'चीनी', aliases: ['sugar', 'chini', 'cheeni', 'shakkar', 'shakar', 'चीनी', 'शक्कर', 'शुगर', 'चिनी'] },
  ];

  const schemes = [
    { id: 's0', productId: 'p1', buyQty: 10, freeQty: 1, repeating: false, startsOn: date(-9), endsOn: date(14), status: 'active' as const },
  ];

  const line = (productId: string, qty: number, freeQty = 0): OrderLine => ({
    productId,
    qty,
    freeQty,
    schemeId: freeQty > 0 ? 's0' : undefined,
    unitPrice: products.find((p) => p.id === productId)!.price,
  });

  const events = (steps: [OrderStatus | 'assigned', string, string?][], day: number, h: number, m: number): OrderEvent[] =>
    steps.map(([status, by, note], i) => ({ at: at(day, h, m + i * 12), status, by, note }));

  const fullDelivery = (lines: OrderLine[], day: number, h: number, m: number, noteText = ''): Order['delivery'] => ({
    lines: lines.map<DeliveryLine>((l) => ({
      productId: l.productId,
      deliveredQty: l.qty,
      deliveredFreeQty: l.freeQty,
      shortfallQty: 0,
      shortfallFreeQty: 0,
    })),
    note: noteText,
    recordedAt: at(day, h, m),
    recordedById: 'd1',
  });

  const deliveredSteps = (day: number, h: number, placedBy: string): OrderEvent[] =>
    events(
      [
        ['placed', placedBy],
        ['confirmed', 'Rajesh Kumar'],
        ['packing', 'Rajesh Kumar'],
        ['ready', 'Rajesh Kumar'],
        ['assigned', 'Rajesh Kumar', 'Assigned to Mohan Lal'],
        ['out_for_delivery', 'Rajesh Kumar'],
        ['delivered', 'Mohan Lal'],
      ],
      day,
      h,
      0,
    );

  const l2474 = [line('p2', 6), line('p4', 20)];
  const l2475 = [line('p1', 12, 1), line('p5', 6)];
  const l2476 = [line('p6', 3), line('p3', 10)];
  const l2477 = [line('p5', 4), line('p3', 6)];
  const l2478 = [line('p1', 5), line('p4', 10)];

  const orders: Order[] = [
    {
      id: 'ORD-2483', number: 2483, retailerId: 'r4', channel: 'distributor', placedBy: 'Rajesh Kumar', createdAt: at(0, 11, 20),
      status: 'confirmed', lines: [line('p3', 12)], events: events([['placed', 'Rajesh Kumar'], ['confirmed', 'Rajesh Kumar']], 0, 11, 20), stockDeducted: false,
    },
    {
      id: 'ORD-2482', number: 2482, retailerId: 'r5', channel: 'salesman', placedBy: 'Vikram Shekhawat', createdAt: at(0, 11, 5),
      status: 'packing', lines: [line('p5', 8), line('p6', 2)], events: events([['placed', 'Vikram Shekhawat'], ['confirmed', 'Rajesh Kumar'], ['packing', 'Rajesh Kumar']], 0, 11, 5), stockDeducted: false,
    },
    {
      id: 'ORD-2481', number: 2481, retailerId: 'r1', channel: 'retailer', placedBy: 'Anil Sharma', createdAt: at(0, 10, 42),
      status: 'placed', lines: [line('p1', 10, 1), line('p4', 6), line('p2', 2)], events: events([['placed', 'Anil Sharma']], 0, 10, 42), stockDeducted: false,
    },
    {
      id: 'ORD-2480', number: 2480, retailerId: 'r2', channel: 'retailer', placedBy: 'Gupta Kirana Store', createdAt: at(0, 10, 18),
      status: 'out_for_delivery', lines: [line('p1', 10, 1), line('p3', 4)], assignedToId: 'd1',
      events: events([['placed', 'Gupta Kirana Store'], ['confirmed', 'Rajesh Kumar'], ['packing', 'Rajesh Kumar'], ['ready', 'Rajesh Kumar'], ['assigned', 'Rajesh Kumar', 'Assigned to Mohan Lal'], ['out_for_delivery', 'Rajesh Kumar']], 0, 8, 40),
      stockDeducted: true,
    },
    {
      id: 'ORD-2479', number: 2479, retailerId: 'r3', channel: 'salesman', placedBy: 'Deepak Joshi', createdAt: at(0, 9, 56),
      status: 'ready', lines: [line('p6', 5), line('p1', 10, 1)], events: events([['placed', 'Deepak Joshi'], ['confirmed', 'Rajesh Kumar'], ['packing', 'Rajesh Kumar'], ['ready', 'Rajesh Kumar']], 0, 8, 10), stockDeducted: false,
    },
    {
      id: 'ORD-2478', number: 2478, retailerId: 'r1', channel: 'retailer', placedBy: 'Anil Sharma', createdAt: at(1, 9, 30),
      status: 'delivered', lines: l2478, assignedToId: 'd1',
      delivery: {
        lines: [
          { productId: 'p1', deliveredQty: 5, deliveredFreeQty: 0, shortfallQty: 0, shortfallFreeQty: 0 },
          { productId: 'p4', deliveredQty: 9, deliveredFreeQty: 0, shortfallQty: 1, shortfallFreeQty: 0, reason: 'damaged' },
        ],
        note: 'One atta bag torn in transit.',
        recordedAt: at(1, 15, 20),
        recordedById: 'd1',
      },
      events: deliveredSteps(1, 9, 'Anil Sharma'), stockDeducted: true,
    },
    {
      id: 'ORD-2477', number: 2477, retailerId: 'r1', channel: 'salesman', placedBy: 'Vikram Shekhawat', createdAt: at(3, 12, 10),
      status: 'delivered', lines: l2477, assignedToId: 'd1', delivery: fullDelivery(l2477, 3, 17, 5),
      events: deliveredSteps(3, 12, 'Vikram Shekhawat'), stockDeducted: true,
    },
    {
      id: 'ORD-2476', number: 2476, retailerId: 'r3', channel: 'salesman', placedBy: 'Deepak Joshi', createdAt: at(4, 10, 0),
      status: 'delivered', lines: l2476, assignedToId: 'd2', delivery: fullDelivery(l2476, 4, 16, 30),
      events: deliveredSteps(4, 10, 'Deepak Joshi'), stockDeducted: true,
    },
    {
      id: 'ORD-2475', number: 2475, retailerId: 'r2', channel: 'retailer', placedBy: 'Gupta Kirana Store', createdAt: at(5, 11, 15),
      status: 'delivered', lines: l2475, assignedToId: 'd1', delivery: fullDelivery(l2475, 5, 16, 45),
      events: deliveredSteps(5, 11, 'Gupta Kirana Store'), stockDeducted: true,
    },
    {
      id: 'ORD-2474', number: 2474, retailerId: 'r4', channel: 'salesman', placedBy: 'Deepak Joshi', createdAt: at(6, 10, 30),
      status: 'delivered', lines: l2474, assignedToId: 'd2', delivery: fullDelivery(l2474, 6, 15, 10),
      events: deliveredSteps(6, 10, 'Deepak Joshi'), stockDeducted: true,
    },
  ];

  // Payments are chosen relative to derived invoice totals so ledgers always reconcile.
  const invoiceTotal = (id: string): number => {
    const o = orders.find((x) => x.id === id)!;
    return buildInvoice(o, products, schemes)!.total;
  };
  const payments: Payment[] = [
    { id: 'PAY-1043', number: 1043, retailerId: 'r1', amount: 2000, method: 'UPI', recordedAt: at(0, 9, 12), recordedBy: 'Anil Sharma', status: 'awaiting', reference: 'UPI ref ending 4471' },
    { id: 'PAY-1042', number: 1042, retailerId: 'r1', amount: invoiceTotal('ORD-2477'), method: 'UPI', recordedAt: at(2, 11, 0), recordedBy: 'Rajesh Kumar', status: 'verified' },
    { id: 'PAY-1041', number: 1041, retailerId: 'r2', amount: 2000, method: 'Cash', recordedAt: at(4, 17, 30), recordedBy: 'Rajesh Kumar', status: 'verified' },
    { id: 'PAY-1040', number: 1040, retailerId: 'r3', amount: invoiceTotal('ORD-2476'), method: 'Bank transfer', recordedAt: at(3, 10, 5), recordedBy: 'Rajesh Kumar', status: 'verified' },
    { id: 'PAY-1038', number: 1038, retailerId: 'r4', amount: 2000, method: 'UPI', recordedAt: at(5, 12, 0), recordedBy: 'Rajesh Kumar', status: 'verified' },
  ];

  return {
    version: DEMO_STATE_VERSION,
    products,
    retailers: [
      { id: 'r1', name: 'Sharma General Store', area: 'Mansarovar', city: 'Jaipur', contact: '9829012345', salesmanId: 's1', nameHi: 'शर्मा जनरल स्टोर', aliases: ['sharma', 'sharma ji', 'शर्मा'] },
      { id: 'r2', name: 'Gupta Kirana Store', area: 'Vaishali Nagar', city: 'Jaipur', contact: '9414098765', salesmanId: 's1', nameHi: 'गुप्ता किराना स्टोर', aliases: ['gupta', 'gupta ji', 'गुप्ता'] },
      { id: 'r3', name: 'Verma Supermarket', area: 'Civil Lines', city: 'Ajmer', contact: '9928011223', salesmanId: 's2', nameHi: 'वर्मा सुपरमार्केट', aliases: ['verma', 'verma ji', 'वर्मा'] },
      { id: 'r4', name: 'Mehta Provision Store', area: 'Malviya Nagar', city: 'Jaipur', contact: '9461055667', salesmanId: 's2', nameHi: 'मेहता प्रोविज़न स्टोर', aliases: ['mehta', 'mehta ji', 'मेहता'] },
      { id: 'r5', name: 'Khandelwal Traders', area: 'Sanganer', city: 'Jaipur', contact: '9887044556', salesmanId: 's1', nameHi: 'खंडेलवाल ट्रेडर्स', aliases: ['khandelwal', 'khandelval', 'खंडेलवाल'] },
    ],
    deliveryPeople: [
      { id: 'd1', name: 'Mohan Lal', initials: 'ML' },
      { id: 'd2', name: 'Imran Qureshi', initials: 'IQ' },
    ],
    schemes,
    orders,
    payments,
    movements: [
      { id: 'MOV-seed-1', productId: 'p1', delta: 60, reason: 'Purchase received', at: at(7, 9, 0), by: 'Rajesh Kumar' },
      { id: 'MOV-seed-2', productId: 'p4', delta: -6, reason: 'Counter sale adjustment', at: at(1, 18, 10), by: 'Rajesh Kumar' },
    ],
    voiceActivity: [],
    counters: { order: 2483, payment: 1043, product: 6, retailer: 5, scheme: 0 },
  };
}
