import type { Person, Role } from './domain/types';

/**
 * Demo personas. Choosing a role is a demonstration convenience, NOT authentication.
 * Backend integration replaces this with a signed-in user and row-level security.
 */
export interface Persona {
  role: Role;
  /** Name of the person shown in the profile card. */
  name: string;
  initials: string;
  /** Short descriptor, e.g. "Distributor". */
  title: string;
  /** Id used to scope data: retailer id, salesman id, delivery person id. */
  scopeId?: string;
  blurb: string;
}

export const BUSINESS = {
  name: 'Rajasthan Wholesale',
  legalName: 'Rajasthan Wholesale Distributors',
  initials: 'RW',
  location: 'Jaipur, Rajasthan',
};

export const SALESPEOPLE: Person[] = [
  { id: 's1', name: 'Vikram Shekhawat', initials: 'VS' },
  { id: 's2', name: 'Deepak Joshi', initials: 'DJ' },
];

export const PERSONAS: Record<Role, Persona> = {
  distributor: {
    role: 'distributor',
    name: 'Rajesh Kumar',
    initials: 'RK',
    title: 'Distributor',
    blurb: 'Receive orders, prepare stock, assign deliveries and track every rupee.',
  },
  salesman: {
    role: 'salesman',
    name: 'Vikram Shekhawat',
    initials: 'VS',
    title: 'Salesman',
    scopeId: 's1',
    blurb: 'Book orders for the retailers on your route, in the shop or by voice.',
  },
  retailer: {
    role: 'retailer',
    name: 'Anil Sharma',
    initials: 'AS',
    title: 'Retailer · Sharma General Store',
    scopeId: 'r1',
    blurb: 'Order stock, follow deliveries, check invoices and what you owe.',
  },
  delivery: {
    role: 'delivery',
    name: 'Mohan Lal',
    initials: 'ML',
    title: 'Delivery partner',
    scopeId: 'd1',
    blurb: 'See your stops, record what was actually delivered, flag discrepancies.',
  },
};

export const ROLES: Role[] = ['distributor', 'salesman', 'retailer', 'delivery'];

export function isRole(value: string): value is Role {
  return (ROLES as string[]).includes(value);
}

export const ROLE_LABEL: Record<Role, string> = {
  distributor: 'Distributor',
  salesman: 'Salesman',
  retailer: 'Retailer',
  delivery: 'Delivery',
};
