import type { Role } from './domain/types';

export type PageKey =
  | 'overview'
  | 'voice'
  | 'inventory'
  | 'catalog'
  | 'order-entry'
  | 'orders'
  | 'retailers'
  | 'deliveries'
  | 'invoices'
  | 'payments'
  | 'schemes'
  | 'offers'
  | 'settings';

export const PAGE_LABEL: Record<PageKey, string> = {
  overview: 'Overview',
  voice: 'Voice assistant',
  inventory: 'Inventory',
  catalog: 'Catalogue',
  'order-entry': 'Order entry',
  orders: 'Orders',
  retailers: 'Retailers',
  deliveries: 'Deliveries',
  invoices: 'Invoices',
  payments: 'Payments',
  schemes: 'Schemes',
  offers: 'Offers',
  settings: 'Settings',
};

export const NAV: Record<Role, PageKey[]> = {
  distributor: ['overview', 'voice', 'orders', 'deliveries', 'inventory', 'retailers', 'invoices', 'payments', 'schemes', 'settings'],
  salesman: ['overview', 'voice', 'order-entry', 'orders', 'retailers', 'settings'],
  retailer: ['overview', 'voice', 'catalog', 'offers', 'orders', 'invoices', 'payments', 'settings'],
  delivery: ['overview', 'voice', 'deliveries', 'settings'],
};

/** Primary mobile tab bar items per role. */
export const TAB_BAR: Record<Role, PageKey[]> = {
  distributor: ['overview', 'orders', 'voice', 'inventory', 'payments'],
  salesman: ['overview', 'order-entry', 'voice', 'orders', 'retailers'],
  retailer: ['overview', 'catalog', 'voice', 'orders', 'payments'],
  delivery: ['overview', 'deliveries', 'voice', 'settings'],
};

export function isPageKey(v: string): v is PageKey {
  return v in PAGE_LABEL;
}

/** Routes that exist for a role but are reached from a button rather than the menu. */
const HIDDEN: Partial<Record<Role, PageKey[]>> = { distributor: ['order-entry'] };

export function roleHasPage(role: Role, page: string): page is PageKey {
  return (NAV[role] as string[]).includes(page) || ((HIDDEN[role] ?? []) as string[]).includes(page);
}

export const href = (role: Role, page: PageKey): string => `/${role}/${page}`;
