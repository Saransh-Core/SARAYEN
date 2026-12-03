'use client';

import { AnimatePresence, m } from 'motion/react';
import { ArrowRight, CheckCircle2, Mic, Package, Plus, ShoppingBag, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { placeOrder } from '../../lib/domain/actions';
import { cartQty, liveSchemeFor, priceCart, schemeNudge, setCartQty } from '../../lib/domain/pricing';
import { retailersForRole } from '../../lib/domain/selectors';
import type { Cart, Product } from '../../lib/domain/types';
import { formatINR, qtyLabel, toISODate } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { useRole } from '../shell/RoleContext';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, Stepper } from '../ui/Field';
import { Page, PageHeader } from '../ui/Layout';
import { OrderProgress } from '../ui/OrderProgress';
import { SearchBox } from '../ui/SearchBox';
import { useToast } from '../ui/Toast';

/** Maps seeded FMCG categories to real generated wholesale pack photography in /public/images. */
function productImageFor(p: Product): string | null {
  const cat = p.category.toLowerCase();
  const name = p.name.toLowerCase();
  if (cat.includes('instant') || name.includes('maggi') || name.includes('noodle')) return '/images/fmcg-instant-foods.jpg';
  if (cat.includes('oil') || name.includes('oil')) return '/images/fmcg-edible-oil.jpg';
  if (cat.includes('staple') || name.includes('atta') || name.includes('salt') || name.includes('sugar')) return '/images/fmcg-staples.jpg';
  if (cat.includes('biscuit') || name.includes('parle')) return '/images/fmcg-biscuits.jpg';
  return null;
}

function ProductPhoto({ product }: { product: Product }) {
  const src = productImageFor(product);
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="product-art" aria-hidden>
        <Package size={26} strokeWidth={1.5} />
      </div>
    );
  }
  return (
    <div className="product-art">
      <img src={src} alt={`${product.name} wholesale pack`} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </div>
  );
}

/** Shared by the retailer catalogue and the salesman's order entry. */
export function OrderBuilder() {
  const role = useRole();
  const salesman = role !== 'retailer';
  const { state, run, draft, setDraft } = useDemo();
  const toast = useToast();
  const persona = PERSONAS[role];
  const route = retailersForRole(state, role);

  const [cart, setCart] = useState<Cart>([]);
  const [retailerId, setRetailerId] = useState<string>(salesman ? '' : persona.scopeId!);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [review, setReview] = useState(false);
  const [placedId, setPlacedId] = useState<string | null>(null);
  const [fromDraft, setFromDraft] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Apply a draft handed over by voice or an offer, once. A draft is NOT an order.
  useEffect(() => {
    if (!draft) return;
    const valid = draft.cart.filter((c) => state.products.some((p) => p.id === c.productId));
    if (valid.length) setCart(valid.map((c) => ({ ...c, qty: Math.min(c.qty, state.products.find((p) => p.id === c.productId)!.stock) })));
    if (draft.retailerId && (salesman ? route.some((r) => r.id === draft.retailerId) : true)) setRetailerId(draft.retailerId);
    setFromDraft(
      draft.source === 'voice'
        ? 'SUTR prepared this draft from your voice request. Check every quantity before you place it.'
        : valid.length
          ? 'Quantities were filled in from your selection. Adjust them as you like.'
          : null,
    );
    setDraft(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const today = toISODate(new Date());
  const priced = useMemo(() => priceCart(cart, state.products, state.schemes, today), [cart, state.products, state.schemes, today]);
  const categories = ['All', ...Array.from(new Set(state.products.map((p) => p.category)))];
  const products = state.products.filter((p) => (category === 'All' || p.category === category) && (p.name + p.sku).toLowerCase().includes(q.toLowerCase()));
  const retailer = state.retailers.find((r) => r.id === retailerId);
  const needsRetailer = salesman && !retailerId;

  // Smart reorder suggestions derived strictly from this shop's real past orders
  const recommendations = useMemo(() => {
    if (!retailerId) return [];
    const past = state.orders.filter((o) => o.retailerId === retailerId && o.status !== 'cancelled');
    const freq = new Map<string, { count: number; totalQty: number }>();
    for (const o of past) {
      for (const l of o.lines) {
        const prev = freq.get(l.productId);
        if (prev) {
          prev.count += 1;
          prev.totalQty += l.qty;
        } else {
          freq.set(l.productId, { count: 1, totalQty: l.qty });
        }
      }
    }
    return Array.from(freq.entries())
      .map(([productId, stats]) => {
        const product = state.products.find((p) => p.id === productId);
        if (!product || product.stock <= 0) return null;
        const usualQty = Math.min(product.stock, Math.max(1, Math.round(stats.totalQty / stats.count)));
        return { product, usualQty, orderCount: stats.count };
      })
      .filter((x): x is { product: Product; usualQty: number; orderCount: number } => Boolean(x))
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 4);
  }, [retailerId, state.orders, state.products]);

  const place = () => {
    setSubmitting(true);
    const r = run((s) =>
      placeOrder(s, {
        retailerId,
        cart,
        channel: role === 'salesman' ? 'salesman' : role === 'distributor' ? 'distributor' : 'retailer',
        placedBy: persona.name,
      }),
    );
    setSubmitting(false);
    if (!r.ok) {
      toast.error('Order not placed', r.error);
      setReview(false);
      return;
    }
    setReview(false);
    setPlacedId(r.id!);
    setCart([]);
    toast.success('Order placed', `${r.id} has been sent to the distributor for approval.`);
  };

  if (placedId) {
    return (
      <Page>
        <m.div className="success-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
          <span className="success-mark">
            <CheckCircle2 size={34} aria-hidden />
          </span>
          <div className="eyebrow">Order placed</div>
          <h1 className="display">
            <span className="mono-title">{placedId}</span> is with the distributor.
          </h1>
          <p className="lede">
            {salesman ? `Booked for ${retailer?.name}. ` : ''}The distributor will confirm and pack it. You can follow every step live.
          </p>
          <OrderProgress status="placed" />
          <div className="action-row center">
            <Button variant="primary" href={`/${role}/orders/${placedId}`} iconAfter={<ArrowRight size={16} />}>
              Track this order
            </Button>
            <Button variant="secondary" onClick={() => setPlacedId(null)}>
              {salesman ? 'Book another order' : 'Order more stock'}
            </Button>
          </div>
        </m.div>
      </Page>
    );
  }

  return (
    <Page className="builder-page">
      <PageHeader
        eyebrow={role === 'salesman' ? 'Field order booking' : salesman ? 'Counter order entry' : 'Wholesale catalogue'}
        title={salesman ? 'Book an order' : 'Order stock for your shop'}
        detail={
          salesman
            ? 'Select the shop, add cartons, check free-unit offers, and submit.'
            : 'Browse wholesale packs, tap your usual items to reorder, and check offers automatically.'
        }
        actions={
          <Button variant="secondary" icon={<Mic size={16} />} href={`/${role}/voice`}>
            Order by voice
          </Button>
        }
      />

      {fromDraft && (
        <div className="inline-alert info" role="status">
          <Sparkles size={15} aria-hidden /> {fromDraft}
        </div>
      )}

      <div className="builder">
        <div className="builder-main">
          {salesman && (
            <SelectField
              label="Select shop"
              value={retailerId}
              onChange={(e) => setRetailerId(e.target.value)}
              hint={role === 'salesman' ? 'Shows shops assigned to your route.' : 'Choose which shop this order is for.'}
            >
              <option value="">Choose a shop…</option>
              {route.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.area}
                </option>
              ))}
            </SelectField>
          )}

          {/* Smart Reorder Recommendations based on real order history */}
          {recommendations.length > 0 && (
            <section className="recommend-strip" aria-label="Usual items based on past orders">
              <div className="recommend-strip-head">
                <div>
                  <b>Usually ordered by {retailer?.name ?? 'this shop'}</b>
                  <small> · Based on past orders — tap to add quickly</small>
                </div>
              </div>
              <div className="chips">
                {recommendations.map(({ product, usualQty }) => {
                  const inCart = cartQty(cart, product.id);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      className={`chip ${inCart > 0 ? 'is-active' : ''}`}
                      onClick={() => setCart(setCartQty(cart, product.id, inCart > 0 ? inCart : usualQty))}
                    >
                      <Plus size={13} aria-hidden />
                      <span>
                        {product.name.split('(')[0].trim()} ({usualQty} {product.unit}s)
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="toolbar plain">
            <SearchBox value={q} onChange={setQ} label="Search products" placeholder="Search product name or SKU" />
            <div className="chips" role="group" aria-label="Category">
              {categories.map((c) => (
                <button key={c} className={`chip ${category === c ? 'is-active' : ''}`} aria-pressed={category === c} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          {products.length === 0 ? (
            <EmptyState
              kind="search"
              title="No products found"
              detail="Try another product name, SKU, or category."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQ('');
                    setCategory('All');
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <ul className="product-grid">
              {products.map((p) => {
                const qty = cartQty(cart, p.id);
                const scheme = liveSchemeFor(state.schemes, p.id, today);
                const nudge = schemeNudge(scheme, qty);
                const out = p.stock === 0;
                return (
                  <li key={p.id} className={`product-card ${qty > 0 ? 'in-cart' : ''} ${out ? 'is-out' : ''}`}>
                    <ProductPhoto product={p} />
                    <div className="product-info">
                      <small>
                        {p.sku} · per {p.unit}
                      </small>
                      <h2>{p.name}</h2>
                      <div className="product-price">
                        <b className="num">{formatINR(p.price)}</b>
                      </div>
                      {scheme && (
                        <Badge tone="good">
                          Buy {scheme.buyQty}, get {scheme.freeQty} free
                        </Badge>
                      )}
                      <small className={p.stock < p.reorderLevel ? 'low' : ''}>
                        {out ? 'Out of stock' : p.stock < p.reorderLevel ? `Only ${qtyLabel(p.stock, p.unit)} left` : `${qtyLabel(p.stock, p.unit)} available`}
                      </small>
                    </div>
                    <div className="product-action">
                      <Stepper label={p.name} value={qty} min={0} max={p.stock} onChange={(n) => setCart(setCartQty(cart, p.id, n))} />
                      {nudge && (
                        <small className="nudge">
                          Add {nudge.needed} more → {nudge.free} free
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <aside className="cart" aria-label="Your order">
          <div className="cart-head">
            <ShoppingBag size={18} aria-hidden />
            <b>{salesman ? (retailer ? retailer.name : 'Order summary') : 'Your order'}</b>
          </div>
          {priced.lines.length === 0 ? (
            <p className="muted cart-empty">Your cart is empty. Add products from the list to build an order.</p>
          ) : (
            <ul className="cart-lines">
              <AnimatePresence initial={false}>
                {priced.lines.map((l) => (
                  <m.li key={l.productId} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }}>
                    <span>
                      <b>{l.name}</b>
                      <small>
                        {qtyLabel(l.qty, l.unit)} × {formatINR(l.unitPrice)}
                        {l.freeQty ? ` · +${l.freeQty} free` : ''}
                      </small>
                    </span>
                    <b className="num">{formatINR(l.amount)}</b>
                  </m.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
          <dl className="cart-totals">
            <div>
              <dt>Subtotal</dt>
              <dd className="num">{formatINR(priced.subtotal)}</dd>
            </div>
            {priced.freeUnits > 0 && (
              <div className="saving">
                <dt>Free from offers</dt>
                <dd className="num">
                  {priced.freeUnits} {priced.freeUnits === 1 ? 'unit' : 'units'} · worth {formatINR(priced.freeValue)}
                </dd>
              </div>
            )}
            <div className="grand">
              <dt>Estimated bill</dt>
              <dd className="num">{formatINR(priced.subtotal)}</dd>
            </div>
          </dl>
          <Button variant="primary" size="lg" className="block" disabled={priced.lines.length === 0 || needsRetailer} onClick={() => setReview(true)} iconAfter={<ArrowRight size={16} />}>
            Review order{priced.paidUnits ? ` · ${priced.paidUnits}` : ''}
          </Button>
          {needsRetailer && <small className="muted">Choose a shop first.</small>}
          <small className="cart-foot">Final invoice follows quantities actually delivered.</small>
        </aside>
      </div>

      <MobileCartBar count={priced.paidUnits} total={priced.subtotal} disabled={priced.lines.length === 0 || needsRetailer} onReview={() => setReview(true)} />

      <Dialog
        open={review}
        onClose={() => setReview(false)}
        title={salesman ? `Order for ${retailer?.name ?? ''}` : 'Review your order'}
        eyebrow="Confirm before placing"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(false)}>
              Keep editing
            </Button>
            <Button variant="primary" loading={submitting} onClick={place}>
              Place order
            </Button>
          </>
        }
      >
        <ul className="review-lines">
          {priced.lines.map((l) => (
            <li key={l.productId}>
              <span>
                <b>{l.name}</b>
                <small>
                  {qtyLabel(l.qty, l.unit)} × {formatINR(l.unitPrice)}
                  {l.freeQty ? ` + ${l.freeQty} free` : ''}
                </small>
              </span>
              <b className="num">{formatINR(l.amount)}</b>
            </li>
          ))}
        </ul>
        <div className="review-total">
          <span>Estimated bill</span>
          <b className="num">{formatINR(priced.subtotal)}</b>
        </div>
        <p className="muted">
          The distributor confirms this order. Your final invoice matches what is actually delivered at your shop. Demo session only.
        </p>
      </Dialog>
    </Page>
  );
}

function MobileCartBar({ count, total, disabled, onReview }: { count: number; total: number; disabled: boolean; onReview: () => void }) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <m.div className="cart-bar" initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ duration: 0.25 }}>
          <span>
            <b>
              {count} {count === 1 ? 'pack' : 'packs'}
            </b>
            <small className="num">{formatINR(total)}</small>
          </span>
          <Button variant="gold" disabled={disabled} onClick={onReview} iconAfter={<ArrowRight size={15} />}>
            Review
          </Button>
        </m.div>
      )}
    </AnimatePresence>
  );
}
