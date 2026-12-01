import { describe, expect, it } from 'vitest';
import { createSeedState } from '../lib/domain/seed';
import { formatINR, formatQty, formatWhen, greetingFor, pluralUnit, qtyLabel, toISODate } from '../lib/format';
import { NAV, PAGE_LABEL, TAB_BAR, roleHasPage } from '../lib/nav';
import { PERSONAS, ROLES, isRole } from '../lib/personas';
import { validateProduct, validateRetailer } from '../lib/domain/actions';

const NOW = new Date(2026, 10, 29, 12, 0, 0);

describe('navigation config', () => {
  it('every nav entry has a label and every role starts at overview', () => {
    for (const role of ROLES) {
      expect(NAV[role][0]).toBe('overview');
      for (const page of NAV[role]) expect(PAGE_LABEL[page]).toBeTruthy();
    }
  });
  it('mobile tab bar only links to pages the role can open', () => {
    for (const role of ROLES) for (const page of TAB_BAR[role]) expect(roleHasPage(role, page)).toBe(true);
  });
  it('keeps the distributor order-entry route reachable but out of the menu', () => {
    expect(roleHasPage('distributor', 'order-entry')).toBe(true);
    expect(NAV.distributor).not.toContain('order-entry');
  });
  it('does not expose money pages to delivery partners', () => {
    expect(NAV.delivery).not.toContain('invoices');
    expect(NAV.delivery).not.toContain('payments');
  });
  it('validates role segments', () => {
    expect(isRole('retailer')).toBe(true);
    expect(isRole('admin')).toBe(false);
    for (const role of ROLES) expect(PERSONAS[role].role).toBe(role);
  });
});

describe('formatting helpers', () => {
  it('pluralises units', () => {
    expect(pluralUnit('carton', 1)).toBe('carton');
    expect(pluralUnit('carton', 2)).toBe('cartons');
    expect(qtyLabel(10, 'bag')).toBe('10 bags');
    expect(formatQty(1234567)).toBe('12,34,567');
  });
  it('describes dates relative to today', () => {
    expect(formatWhen(new Date(2026, 10, 29, 10, 42).toISOString(), NOW)).toMatch(/^Today, 10:42/);
    expect(formatWhen(new Date(2026, 10, 28, 10, 42).toISOString(), NOW)).toBe('Yesterday');
    expect(formatWhen(new Date(2026, 10, 20, 10, 42).toISOString(), NOW)).toMatch(/20/);
  });
  it('rounds and signs rupees consistently', () => {
    expect(formatINR(0)).toBe('₹0');
    expect(formatINR(99.6)).toBe('₹100');
    expect(toISODate(NOW)).toBe('2026-11-29');
    expect(greetingFor(new Date(2026, 0, 1, 9))).toBe('morning');
    expect(greetingFor(new Date(2026, 0, 1, 20))).toBe('evening');
  });
});

describe('form validation', () => {
  const products = createSeedState(NOW).products;
  it('rejects bad product input with field-level messages', () => {
    const errs = validateProduct({ name: '', sku: 'x', unit: '', category: '', price: 0, stock: -1, reorderLevel: 1.5 }, products);
    expect(Object.keys(errs).sort()).toEqual(['name', 'price', 'reorderLevel', 'sku', 'stock', 'unit']);
  });
  it('accepts a complete product', () => {
    expect(validateProduct({ name: 'Surf', sku: 'SUR-1K', unit: 'case', category: '', price: 900, stock: 0, reorderLevel: 0 }, products)).toEqual({});
  });
  it('validates retailer phone numbers as Indian mobiles', () => {
    expect(validateRetailer({ name: 'A Shop', area: 'X', city: 'Y', contact: '12345', salesmanId: 's1' }).contact).toBeTruthy();
    expect(validateRetailer({ name: 'A Shop', area: 'X', city: 'Y', contact: '98290 12345', salesmanId: 's1' })).toEqual({});
    expect(validateRetailer({ name: 'A Shop', area: 'X', city: 'Y', contact: '', salesmanId: 's1' })).toEqual({});
  });
});

describe('demo state persistence', () => {
  it('survives a JSON round trip unchanged (sessionStorage safe)', () => {
    const s = createSeedState(NOW);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
  it('seed is deterministic for a given date', () => {
    expect(createSeedState(NOW)).toEqual(createSeedState(NOW));
  });
});

describe('seed timestamps', () => {
  it('never places seeded events in the future, even early in the morning', () => {
    const early = new Date(2026, 10, 29, 7, 30, 0);
    const s = createSeedState(early);
    const all = s.orders.flatMap((o) => [o.createdAt, ...o.events.map((e) => e.at)]).concat(s.payments.map((p) => p.recordedAt));
    for (const t of all) expect(new Date(t).getTime()).toBeLessThanOrEqual(early.getTime());
  });
});
