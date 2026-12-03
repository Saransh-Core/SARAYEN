'use client';

import { ArrowRight, Boxes, ClipboardList, Search, Store } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { getDataMode } from '../../lib/data/mode';
import { STATUS_LABEL, ordersForRole, productById, retailerById, retailersForRole } from '../../lib/domain/selectors';
import { formatINR } from '../../lib/format';
import { useDemo } from '../../lib/store/DemoProvider';
import { Dialog } from '../ui/Dialog';
import { useRole } from './RoleContext';

export function SmartSearch() {
  const role = useRole();
  const router = useRouter();
  const { state } = useDemo();
  const postgres = getDataMode() === 'postgres';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (postgres) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [postgres]);

  const trimmed = query.trim().toLowerCase();

  const orders = useMemo(() => {
    const scoped = ordersForRole(state, role);
    if (!trimmed) return scoped.slice(0, 4);
    return scoped
      .filter((o) => {
        const shop = retailerById(state, o.retailerId)?.name ?? '';
        return (
          o.id.toLowerCase().includes(trimmed) ||
          shop.toLowerCase().includes(trimmed) ||
          STATUS_LABEL[o.status].toLowerCase().includes(trimmed) ||
          o.lines.some((l) => (productById(state, l.productId)?.name ?? '').toLowerCase().includes(trimmed))
        );
      })
      .slice(0, 6);
  }, [state, role, trimmed]);

  const retailers = useMemo(() => {
    const scoped = retailersForRole(state, role);
    if (role === 'retailer') return [];
    if (!trimmed) return scoped.slice(0, 4);
    return scoped
      .filter((r) => `${r.name} ${r.area} ${r.city} ${r.contact}`.toLowerCase().includes(trimmed))
      .slice(0, 6);
  }, [state, role, trimmed]);

  const products = useMemo(() => {
    if (role === 'delivery') return [];
    if (!trimmed) return state.products.slice(0, 4);
    return state.products
      .filter((p) => `${p.name} ${p.sku} ${p.category} ${p.unit}`.toLowerCase().includes(trimmed))
      .slice(0, 6);
  }, [state.products, role, trimmed]);

  if (postgres) return null;

  const go = (href: string) => {
    setOpen(false);
    setQuery('');
    router.push(href);
  };

  const productHref = role === 'distributor' ? `/${role}/inventory` : role === 'salesman' ? `/${role}/order-entry` : `/${role}/catalog`;
  const hasAny = orders.length > 0 || retailers.length > 0 || products.length > 0;

  return (
    <>
      <button
        type="button"
        className="global-search-trigger"
        onClick={() => setOpen(true)}
        aria-label="Search orders, products, and shops"
      >
        <Search size={15} aria-hidden />
        <span>Search orders, shops, stock…</span>
        <kbd>Ctrl K</kbd>
      </button>

      <Dialog open={open} onClose={() => setOpen(false)} title="Find anything in SUTR" eyebrow="Quick search" size="md">
        <div className="search" style={{ width: '100%' }}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            data-autofocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type an order number, shop name, product, or SKU…"
            aria-label="Search across orders, shops, and stock"
          />
        </div>

        <div className="smart-search-results">
          {!hasAny && (
            <p className="muted" style={{ padding: '16px 4px', textAlign: 'center' }}>
              No matching orders, shops, or products for “{query}”.
            </p>
          )}

          {orders.length > 0 && (
            <section className="smart-search-group">
              <h3>Orders</h3>
              <ul>
                {orders.map((o) => {
                  const shop = retailerById(state, o.retailerId)?.name ?? 'Shop';
                  return (
                    <li key={o.id}>
                      <button type="button" className="smart-search-item" onClick={() => go(`/${role}/orders/${o.id}`)}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <ClipboardList size={16} aria-hidden />
                          <span>
                            <b>
                              {o.id} · {shop}
                            </b>
                            <small>
                              {STATUS_LABEL[o.status]} · {o.lines.length} items
                            </small>
                          </span>
                        </span>
                        <ArrowRight size={15} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {retailers.length > 0 && (
            <section className="smart-search-group">
              <h3>Retailers &amp; shops</h3>
              <ul>
                {retailers.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="smart-search-item"
                      onClick={() => go(role === 'delivery' ? `/${role}/deliveries` : `/${role}/retailers`)}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Store size={16} aria-hidden />
                        <span>
                          <b>{r.name}</b>
                          <small>
                            {r.area}, {r.city} · {r.contact}
                          </small>
                        </span>
                      </span>
                      <ArrowRight size={15} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {products.length > 0 && (
            <section className="smart-search-group">
              <h3>Products &amp; stock</h3>
              <ul>
                {products.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="smart-search-item" onClick={() => go(productHref)}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Boxes size={16} aria-hidden />
                        <span>
                          <b>{p.name}</b>
                          <small>
                            {p.sku} · {formatINR(p.price)} / {p.unit} · {p.stock} in stock
                          </small>
                        </span>
                      </span>
                      <ArrowRight size={15} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </Dialog>
    </>
  );
}
