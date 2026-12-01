'use client';

import { AnimatePresence, m } from 'motion/react';
import { ArrowRight, CheckCircle2, Mic, Package, ShoppingBag, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { placeOrder } from '../../lib/domain/actions';
import { cartQty, liveSchemeFor, priceCart, schemeNudge, setCartQty } from '../../lib/domain/pricing';
import { retailersForRole } from '../../lib/domain/selectors';
import type { Cart } from '../../lib/domain/types';
import { formatINR, qtyLabel, toISODate } from '../../lib/format';
import { PERSONAS } from '../../lib/personas';
import { useDemo } from '../../lib/store/DemoProvider';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { EmptyState } from '../ui/EmptyState';
import { SelectField, Stepper } from '../ui/Field';
import { Page, PageHeader } from '../ui/Layout';
import { OrderProgress } from '../ui/OrderProgress';
import { SearchBox } from '../ui/SearchBox';
import { useToast } from '../ui/Toast';
import { useRole } from '../shell/RoleContext';

/** Shared by the retailer catalogue and the salesman's order entry. */
export function OrderBuilder() {
  const role = useRole();
  const salesman = role !== 'retailer'; // salesman and distributor both book on behalf of a retailer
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
    setFromDraft(draft.source === 'voice' ? 'Sutr prepared this draft from your voice request. Check every quantity before you place it.' : valid.length ? 'Quantities were filled in from your selection. Adjust them as you like.' : null);
    setDraft(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const today = toISODate(new Date());
  const priced = useMemo(() => priceCart(cart, state.products, state.schemes, today), [cart, state.products, state.schemes, today]);
  const categories = ['All', ...Array.from(new Set(state.products.map((p) => p.category)))];
  const products = state.products.filter((p) => (category === 'All' || p.category === category) && (p.name + p.sku).toLowerCase().includes(q.toLowerCase()));
  const retailer = state.retailers.find((r) => r.id === retailerId);
  const needsRetailer = salesman && !retailerId;

  const place = () => {
    setSubmitting(true);
    const r = run((s) => placeOrder(s, { retailerId, cart, channel: role === 'salesman' ? 'salesman' : role === 'distributor' ? 'distributor' : 'retailer', placedBy: persona.name }));
    setSubmitting(false);
    if (!r.ok) {
      toast.error('Order not placed', r.error);
      setReview(false);
      return;
    }
    setReview(false);
    setPlacedId(r.id!);
    setCart([]);
    toast.success('Order placed', `${r.id} is with the distributor for confirmation.`);
  };

  if (placedId) {
    return (
      <Page>
        <m.div className="success-card" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <span className="success-mark"><CheckCircle2 size={34} aria-hidden /></span>
          <div className="eyebrow">ORDER PLACED</div>
          <h1 className="display"><span className="mono-title">{placedId}</span> is on its way to the distributor.</h1>
          <p className="lede">{salesman ? `Booked for ${retailer?.name}. ` : ''}The distributor will confirm and prepare it. You can follow every step.</p>
          <OrderProgress status="placed" />
          <div className="action-row center">
            <Button variant="primary" href={`/${role}/orders/${placedId}`} iconAfter={<ArrowRight size={16} />}>Track this order</Button>
            <Button variant="secondary" onClick={() => setPlacedId(null)}>{salesman ? 'Book another' : 'Order more'}</Button>
          </div>
        </m.div>
      </Page>
    );
  }

  return (
    <Page className="builder-page">
      <PageHeader
        eyebrow={role === 'salesman' ? 'SALESMAN ORDER ENTRY' : salesman ? 'COUNTER ORDER ENTRY' : 'ORDER FOR YOUR STORE'}
        title={salesman ? 'Book an order' : <>Shop the <em>catalogue</em></>}
        detail={salesman ? 'Choose the shop, pick products, review, and place the order for the retailer.' : 'Choose products and quantities. Offers apply automatically.'}
        actions={<Button variant="secondary" icon={<Mic size={16} />} href={`/${role}/voice`}>Order by voice</Button>}
      />

      {fromDraft && (
        <div className="inline-alert info" role="status">
          <Sparkles size={15} aria-hidden /> {fromDraft}
        </div>
      )}

      <div className="builder">
        <div className="builder-main">
          {salesman && (
            <SelectField label="Order for" value={retailerId} onChange={(e) => setRetailerId(e.target.value)} hint={role === 'salesman' ? 'Only retailers on your route are listed.' : 'Choose the shop this order is for.'}>
              <option value="">Choose a retailer…</option>
              {route.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.area}</option>)}
            </SelectField>
          )}
          <div className="toolbar plain">
            <SearchBox value={q} onChange={setQ} label="Search products" placeholder="Search products or SKU" />
            <div className="chips" role="group" aria-label="Category">
              {categories.map((c) => (
                <button key={c} className={`chip ${category === c ? 'is-active' : ''}`} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </div>
          </div>

          {products.length === 0 ? (
            <EmptyState kind="search" title="No products found" detail="Try another name, SKU or category." action={<Button variant="secondary" onClick={() => { setQ(''); setCategory('All'); }}>Clear filters</Button>} />
          ) : (
            <ul className="product-grid">
              {products.map((p) => {
                const qty = cartQty(cart, p.id);
                const scheme = liveSchemeFor(state.schemes, p.id, today);
                const nudge = schemeNudge(scheme, qty);
                const out = p.stock === 0;
                return (
                  <li key={p.id} className={`product-card ${qty > 0 ? 'in-cart' : ''} ${out ? 'is-out' : ''}`}>
                    <div className="product-art" aria-hidden><Package size={26} strokeWidth={1.4} /></div>
                    <div className="product-info">
                      <small>{p.sku} · per {p.unit}</small>
                      <h2>{p.name}</h2>
                      <div className="product-price"><b className="num">{formatINR(p.price)}</b></div>
                      {scheme && <Badge tone="good" dot={false}>Buy {scheme.buyQty}, get {scheme.freeQty} free</Badge>}
                      <small className={p.stock < p.reorderLevel ? 'low' : ''}>{out ? 'Out of stock' : p.stock < p.reorderLevel ? `Only ${qtyLabel(p.stock, p.unit)} left` : 'In stock'}</small>
                    </div>
                    <div className="product-action">
                      <Stepper label={p.name} value={qty} min={0} max={p.stock} onChange={(n) => setCart(setCartQty(cart, p.id, n))} />
                      {nudge && <small className="nudge">Add {nudge.needed} more → {nudge.free} free</small>}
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
            <p className="muted cart-empty">Your order is empty. Add products to build it.</p>
          ) : (
            <ul className="cart-lines">
              <AnimatePresence initial={false}>
                {priced.lines.map((l) => (
                  <m.li key={l.productId} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }}>
                    <span>
                      <b>{l.name}</b>
                      <small>{qtyLabel(l.qty, l.unit)} × {formatINR(l.unitPrice)}{l.freeQty ? ` · +${l.freeQty} free` : ''}</small>
                    </span>
                    <b className="num">{formatINR(l.amount)}</b>
                  </m.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
          <dl className="cart-totals">
            <div><dt>Subtotal</dt><dd className="num">{formatINR(priced.subtotal)}</dd></div>
            {priced.freeUnits > 0 && <div className="saving"><dt>Free from offers</dt><dd className="num">{priced.freeUnits} {priced.freeUnits === 1 ? 'unit' : 'units'} · worth {formatINR(priced.freeValue)}</dd></div>}
            <div className="grand"><dt>Estimated total</dt><dd className="num">{formatINR(priced.subtotal)}</dd></div>
          </dl>
          <Button variant="primary" size="lg" className="block" disabled={priced.lines.length === 0 || needsRetailer} onClick={() => setReview(true)} iconAfter={<ArrowRight size={16} />}>
            Review order{priced.paidUnits ? ` · ${priced.paidUnits}` : ''}
          </Button>
          {needsRetailer && <small className="muted">Choose a retailer first.</small>}
          <small className="cart-foot">Final invoice follows quantities actually delivered.</small>
        </aside>
      </div>

      <MobileCartBar count={priced.paidUnits} total={priced.subtotal} disabled={priced.lines.length === 0 || needsRetailer} onReview={() => setReview(true)} />

      <Dialog
        open={review}
        onClose={() => setReview(false)}
        title={salesman ? `Order for ${retailer?.name ?? ''}` : 'Review your order'}
        eyebrow="REVIEW BEFORE PLACING"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReview(false)}>Keep editing</Button>
            <Button variant="primary" loading={submitting} onClick={place}>Place order</Button>
          </>
        }
      >
        <ul className="review-lines">
          {priced.lines.map((l) => (
            <li key={l.productId}>
              <span><b>{l.name}</b><small>{qtyLabel(l.qty, l.unit)} × {formatINR(l.unitPrice)}{l.freeQty ? ` + ${l.freeQty} free` : ''}</small></span>
              <b className="num">{formatINR(l.amount)}</b>
            </li>
          ))}
        </ul>
        <div className="review-total"><span>Estimated total</span><b className="num">{formatINR(priced.subtotal)}</b></div>
        <p className="muted">The distributor confirms this order. Your final invoice is based on what is actually delivered. This is a demo session: the order exists only in this browser tab.</p>
      </Dialog>
    </Page>
  );
}

function MobileCartBar({ count, total, disabled, onReview }: { count: number; total: number; disabled: boolean; onReview: () => void }) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <m.div className="cart-bar" initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          <span><b>{count} {count === 1 ? 'item' : 'items'}</b><small className="num">{formatINR(total)}</small></span>
          <Button variant="gold" disabled={disabled} onClick={onReview} iconAfter={<ArrowRight size={15} />}>Review</Button>
        </m.div>
      )}
    </AnimatePresence>
  );
}
