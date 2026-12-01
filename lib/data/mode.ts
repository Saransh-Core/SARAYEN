import type { Role } from '../domain/types';
import { NAV, TAB_BAR, type PageKey } from '../nav';

export function getDataMode(): 'demo' | 'postgres' {
  return process.env.NEXT_PUBLIC_DATA_MODE === 'postgres' ? 'postgres' : 'demo';
}

const POSTGRES_NAV: Record<Role, PageKey[]> = {
  distributor: ['overview', 'orders', 'inventory', 'retailers'],
  salesman: ['overview', 'voice', 'order-entry', 'orders', 'retailers'],
  retailer: ['overview', 'catalog', 'orders'],
  delivery: ['overview'],
};

export function pagesForMode(role: Role, mode = getDataMode()): PageKey[] {
  return mode === 'postgres' ? POSTGRES_NAV[role] : NAV[role];
}

export function tabsForMode(role: Role, mode = getDataMode()): PageKey[] {
  if (mode === 'demo') return TAB_BAR[role];
  return POSTGRES_NAV[role].slice(0, 5);
}

